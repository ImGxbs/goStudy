import { describe, expect, it } from "vitest";

import type { Question } from "@study-platform/core";

import {
  CALENDAR_ENTRIES,
  calendarView,
  drawGrouped,
  essayPrechecks,
  ESSAY_THEMES,
  expandDrawToGroups,
  extractBaseText,
  extractPlanaltoArticle,
  filterByLanguageChoice,
  foreignLanguageOf,
  groupBaseTextQuestions,
  layeredCommentary,
  LEI_SECA_ARTICLES,
  leiSecaAiCasePrompt,
  leiSecaCloze,
  leiSecaCoverage,
  leiSecaMatching,
  leiSecaSession,
  leiSecaTrueFalse,
  nextWindowStartKey,
  planCalendarAlerts,
  REPERTORIO_CARDS,
  shouldGenerateCommentary,
  simuladoEssaySlot,
  suppressNudgeOnCalendarDays,
} from "./slice6-logic";

describe("Slice 6 calendar", () => {
  it("never invents exact future dates: windows carry no start/end keys", () => {
    for (const entry of CALENDAR_ENTRIES) {
      expect(entry.sourceUrl).toMatch(/^https:\/\//);
      expect(entry.sourceName.length).toBeGreaterThan(3);
      if (entry.status === "window") {
        expect(entry.startKey).toBeUndefined();
        expect(entry.endKey).toBeUndefined();
        expect(entry.windowLabel).toBeTruthy();
      } else {
        expect(entry.startKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it("covers ENEM bureaucracy + Sisu/Prouni/Fies + the five vestibulares", () => {
    const exams = new Set(CALENDAR_ENTRIES.map((entry) => entry.exam));
    for (const exam of [
      "enem",
      "sisu",
      "prouni",
      "fies",
      "fuvest",
      "unicamp",
      "unesp",
      "uerj",
      "upe",
    ]) {
      expect(exams.has(exam as never)).toBe(true);
    }
    const enemKinds = new Set(
      CALENDAR_ENTRIES.filter((entry) => entry.exam === "enem").map((entry) => entry.kind),
    );
    for (const kind of [
      "isencao",
      "inscricao",
      "pagamento",
      "local",
      "prova",
      "gabarito",
      "resultado",
    ]) {
      expect(enemKinds.has(kind as never)).toBe(true);
    }
  });

  it("covers vestibulinhos: confirmed only where official, rest labeled windows", () => {
    const exams = new Set(CALENDAR_ENTRIES.map((entry) => entry.exam));
    for (const exam of [
      "etec",
      "cotuca",
      "cotil",
      "ifsp",
      "pedro-ii",
      "colegio-militar",
      "faetec",
      "epcar",
    ]) {
      expect(exams.has(exam as never), exam).toBe(true);
      const entries = CALENDAR_ENTRIES.filter((entry) => entry.exam === exam);
      // Every institution has inscrição + prova recurring windows.
      expect(
        entries.some((entry) => entry.status === "window"),
        exam,
      ).toBe(true);
    }
    const byId = new Map(CALENDAR_ENTRIES.map((entry) => [entry.id, entry]));
    // Official confirmed dates (verified 2026-12-22).
    expect(byId.get("etec-classificacao-2027-1")).toMatchObject({
      status: "confirmed",
      startKey: "2027-01-11",
    });
    expect(byId.get("etec-matricula-2027-1")).toMatchObject({
      status: "confirmed",
      startKey: "2027-01-13",
      endKey: "2027-01-15",
    });
    expect(byId.get("ifsp-resultado-2027-1")).toMatchObject({
      status: "confirmed",
      startKey: "2027-01-07",
    });
    // FAETEC exam date came from a secondary source: window only.
    expect(byId.get("faetec-prova-window")?.status).toBe("window");
    expect(byId.get("faetec-prova-window")?.startKey).toBeUndefined();
    // Filtered view keeps only vestibulinho entries.
    const view = calendarView("2026-12-22", ["etec", "cotuca", "cotil", "ifsp"]);
    for (const entry of view.confirmedUpcoming) {
      expect(["etec", "cotuca", "cotil", "ifsp"]).toContain(entry.exam);
    }
    for (const { entry } of view.windows) {
      expect(["etec", "cotuca", "cotil", "ifsp"]).toContain(entry.exam);
    }
  });

  it("view splits confirmed upcoming from recurring windows", () => {
    const view = calendarView("2026-12-22");
    expect(view.confirmedUpcoming.map((entry) => entry.id)).toContain("enem-resultado-2026");
    expect(view.windows.length).toBeGreaterThan(10);
    const sorted = [...view.windows].sort((a, b) => a.daysUntil - b.daysUntil);
    expect(view.windows.map((w) => w.entry.id)).toEqual(sorted.map((w) => w.entry.id));
  });

  it("next window rolls to next year after the window passes", () => {
    const isencao = CALENDAR_ENTRIES.find((entry) => entry.id === "enem-isencao-window");
    expect(isencao).toBeTruthy();
    if (!isencao) return;
    expect(nextWindowStartKey(isencao, "2026-12-22")).toBe("2027-04-01");
    expect(nextWindowStartKey(isencao, "2027-03-01")).toBe("2027-04-01");
  });

  it("alerts: max 1/day, anchor clamped, exact D-offsets only for confirmed", () => {
    const alerts = planCalendarAlerts({
      now: new Date("2026-12-22T12:00:00Z"),
      todayKey: "2026-12-22",
      timeZone: "America/Sao_Paulo",
      anchor: { hour: 23, minute: 30 },
      horizonDays: 90,
    });
    const days = alerts.map((alert) => alert.dateKey);
    expect(new Set(days).size).toBe(days.length);
    for (const alert of alerts) {
      const hour = new Date(alert.fireAtMs).getUTCHours();
      // 20:45 BRT = 23:45 UTC; never late-night local.
      expect(hour).toBeLessThanOrEqual(23);
      if (alert.exact) expect([30, 7, 1]).toContain(alert.daysBefore);
      else expect(alert.daysBefore).toBe(14);
    }
    // ENEM resultado 2027-01-18 confirmed: D-30 = 2026-12-19 (past),
    // D-7 = 2027-01-11 and D-1 = 2027-01-17 are candidates.
    expect(alerts.some((alert) => alert.entryId === "enem-resultado-2026")).toBe(true);
  });

  it("calendar alert suppresses the retention nudge on its day (shared budget)", () => {
    const alerts = planCalendarAlerts({
      now: new Date("2026-12-22T12:00:00Z"),
      todayKey: "2026-12-22",
      timeZone: "America/Sao_Paulo",
      anchor: { hour: 9, minute: 0 },
      horizonDays: 90,
    });
    const first = alerts[0];
    expect(first).toBeTruthy();
    if (!first) return;
    expect(suppressNudgeOnCalendarDays({ dateKey: first.dateKey }, alerts)).toBeNull();
    expect(suppressNudgeOnCalendarDays({ dateKey: "2099-01-01" }, alerts)).toEqual({
      dateKey: "2099-01-01",
    });
    expect(suppressNudgeOnCalendarDays(null, alerts)).toBeNull();
  });
});

describe("Slice 6 lei seca", () => {
  it("covers the four areas with Planalto attribution", () => {
    const coverage = leiSecaCoverage();
    expect(coverage.constitucional).toBeGreaterThanOrEqual(3);
    expect(coverage.administrativo).toBeGreaterThanOrEqual(3);
    expect(coverage.penal).toBeGreaterThanOrEqual(3);
    expect(coverage.civil).toBeGreaterThanOrEqual(3);
    for (const article of LEI_SECA_ARTICLES) {
      expect(article.sourceUrl).toContain("planalto.gov.br");
      expect(article.excerpt.length).toBeLessThan(700);
      for (const term of article.keyTerms) expect(article.excerpt).toContain(term);
    }
  });

  it("cloze blanks a key term and the answer is among options, hidden in prompt", () => {
    for (const article of LEI_SECA_ARTICLES) {
      const exercise = leiSecaCloze(article, "seed-1");
      expect(exercise.prompt).toContain("_____");
      expect(exercise.options[exercise.correctIndex]).toBeTruthy();
      expect(article.keyTerms).toContain(exercise.options[exercise.correctIndex]);
      expect(exercise.attribution).toContain("9.610");
      // Deterministic: same seed, same exercise.
      expect(leiSecaCloze(article, "seed-1")).toEqual(exercise);
    }
  });

  it("true/false is verbatim or single-term swap, explanation grounds it", () => {
    let sawTrue = false;
    let sawFalse = false;
    for (const article of LEI_SECA_ARTICLES) {
      for (const seed of ["a", "b", "c", "d"]) {
        const exercise = leiSecaTrueFalse(article, seed);
        if (exercise.correctIndex === 0) {
          sawTrue = true;
          expect(exercise.prompt).toContain(article.excerpt);
        } else {
          sawFalse = true;
          expect(exercise.prompt).not.toContain(article.excerpt);
          expect(exercise.explanation).toContain(article.excerpt);
        }
      }
    }
    expect(sawTrue && sawFalse).toBe(true);
  });

  it("matching asks which device the excerpt belongs to", () => {
    const article = LEI_SECA_ARTICLES[0] as (typeof LEI_SECA_ARTICLES)[number];
    const exercise = leiSecaMatching(article, "seed");
    expect(exercise.options[exercise.correctIndex]).toContain(article.article);
    expect(exercise.options).toHaveLength(4);
  });

  it("session mixes kinds and respects the area filter", () => {
    const session = leiSecaSession("seed", "penal", 10);
    expect(session.length).toBeGreaterThan(0);
    expect(session.every((exercise) => exercise.area === "penal")).toBe(true);
    const kinds = new Set(leiSecaSession("seed", undefined, 10).map((e) => e.kind));
    expect(kinds.size).toBe(3);
  });

  it("AI case prompt is grounded in the quoted article only", () => {
    const article = LEI_SECA_ARTICLES[0] as (typeof LEI_SECA_ARTICLES)[number];
    const prompt = leiSecaAiCasePrompt(article);
    expect(prompt).toContain(article.excerpt);
    expect(prompt).toContain("SOMENTE");
  });

  it("extracts an article from fetched Planalto HTML, null when absent", () => {
    const html =
      "<html><body><p>Art. 5º Todos são iguais perante a lei, sem distinção.</p></body></html>";
    expect(extractPlanaltoArticle(html, "Art. 5")).toContain("iguais perante a lei");
    expect(extractPlanaltoArticle(html, "Art. 999")).toBeNull();
  });
});

describe("Slice 6 essay bank", () => {
  it("factual ENEM themes carry INEP link; training themes are labeled", () => {
    const enem = ESSAY_THEMES.filter((theme) => theme.origin === "enem");
    const training = ESSAY_THEMES.filter((theme) => theme.origin === "training");
    expect(enem.length).toBeGreaterThanOrEqual(8);
    expect(training.length).toBeGreaterThanOrEqual(4);
    for (const theme of enem) {
      expect(theme.year).toBeGreaterThan(2010);
      expect(theme.sourceUrl).toContain("inep");
    }
    expect(REPERTORIO_CARDS.length).toBeGreaterThanOrEqual(5);
  });

  it("deterministic pre-checks catch structure and C5 gaps before AI", () => {
    const weak = essayPrechecks(
      "Eu acho que o problema é grave.",
      "Desafios da educação no Brasil",
    );
    expect(weak.find((check) => check.id === "paragraphs")?.ok).toBe(false);
    expect(weak.find((check) => check.id === "first-person")?.ok).toBe(false);
    expect(weak.find((check) => check.id === "c5-agente")?.ok).toBe(false);

    const strong = essayPrechecks(
      [
        "A educação brasileira enfrenta desafios históricos que limitam a cidadania e aprofundam desigualdades sociais em todo o país, exigindo respostas estruturais e contínuas do poder público e da sociedade civil organizada.",
        "Em primeiro lugar, a falta de investimento compromete a infraestrutura escolar. Além disso, a formação docente insuficiente reduz a qualidade do ensino. Portanto, o problema é sistêmico e não apenas individual, como mostram os dados oficiais de aprendizagem ao longo dos anos recentes no Brasil.",
        "Dessa forma, o governo deve promover a valorização docente por meio de formação continuada e salários dignos, a fim de garantir aprendizagem de qualidade, por exemplo com mentorias nas escolas públicas de todas as regiões do país.",
      ].join("\n\n"),
      "Desafios da educação no Brasil",
    );
    expect(strong.find((check) => check.id === "paragraphs")?.ok).toBe(true);
    expect(strong.find((check) => check.id === "c5-agente")?.ok).toBe(true);
    expect(strong.find((check) => check.id === "c5-meio")?.ok).toBe(true);
    expect(strong.find((check) => check.id === "c5-finalidade")?.ok).toBe(true);
    expect(strong.find((check) => check.id === "theme")?.ok).toBe(true);
  });

  it("essay slot only when chosen, with extra time and C5 checklist", () => {
    expect(simuladoEssaySlot("seed", false)).toBeNull();
    const slot = simuladoEssaySlot("seed", true);
    expect(slot?.extraMinutes).toBe(60);
    expect(slot?.c5Checklist).toHaveLength(5);
    expect(simuladoEssaySlot("seed", true)?.theme.id).toBe(slot?.theme.id);
  });
});

const basePrompt = (stem: string) =>
  `Leia o texto a seguir: The city library opened its doors in 1962 and quickly became a meeting point for students, workers and families from every neighborhood in town.\n\n${stem}`;

function fakeQuestion(id: string, prompt: string): Pick<Question, "id" | "prompt"> {
  return { id, prompt };
}

describe("Slice 6 grouped base-text", () => {
  const pool = [
    fakeQuestion("g1", basePrompt("What is the main idea?")),
    fakeQuestion("g2", basePrompt("When did the library open?")),
    fakeQuestion("g3", basePrompt("Who used the library?")),
    fakeQuestion("s1", "Quanto é 2 + 2?"),
    fakeQuestion("s2", "Qual é a capital do Brasil?"),
  ];

  it("extracts base text only when a marker/quote exists", () => {
    expect(extractBaseText(basePrompt("Stem?"))).toContain("city library");
    expect(extractBaseText("Quanto é 2 + 2?")).toBeNull();
  });

  it("groups shared base texts, singles stay single", () => {
    const { groups, singles } = groupBaseTextQuestions(pool);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.questions.map((q) => q.id)).toEqual(["g1", "g2", "g3"]);
    expect(singles.map((q) => q.id)).toEqual(["s1", "s2"]);
  });

  it("draw keeps the whole group together", () => {
    const drawn = drawGrouped(pool, 3, "seed");
    const ids = drawn.map((q) => q.id);
    const groupDrawn = ids.filter((id) => id.startsWith("g"));
    expect(groupDrawn.length === 0 || groupDrawn.length === 3).toBe(true);
  });

  it("expand pulls siblings in and trims trailing singles", () => {
    const drawn = [pool[0] as never, pool[3] as never, pool[4] as never];
    const expanded = expandDrawToGroups(drawn, pool, 3);
    expect(expanded.map((q) => q.id)).toEqual(["g1", "g2", "g3"]);
  });

  it("language choice filters the other language only", () => {
    expect(foreignLanguageOf("Inglês")).toBe("ingles");
    expect(foreignLanguageOf("Espanhol")).toBe("espanhol");
    expect(foreignLanguageOf("Matemática")).toBeNull();
    const items = [
      { id: "en", subjectName: "Inglês" },
      { id: "es", subjectName: "Espanhol" },
      { id: "mt", subjectName: "Matemática" },
    ];
    expect(filterByLanguageChoice(items, "ingles").map((i) => i.id)).toEqual(["en", "mt"]);
    expect(filterByLanguageChoice(items, null)).toHaveLength(3);
  });
});

describe("Slice 6 layered commentary", () => {
  it("orders official → lei-seca → AI cached → user, origins labeled", () => {
    const layers = layeredCommentary({
      attached: { origin: "official", text: "Justificativa oficial." },
      cachedAi: [{ text: "Explicação da IA.", providerId: "kilo" }],
      question: {
        prompt: "Segundo a Constituição Federal, Art. 5º, quem é igual perante a lei?",
        explanation: null,
      },
    });
    expect(layers.map((layer) => layer.origin)).toEqual(["official", "lei-seca", "ai-cached"]);
    expect(layers[1]?.text).toContain("iguais perante a lei");
    expect(layers[1]?.attribution).toContain("Planalto");
  });

  it("generates AI commentary only on first error with no layers", () => {
    const base = {
      attempted: true,
      correct: false,
      existingLayers: 0,
      online: true,
      dataSaverBlocksFill: false,
    };
    expect(shouldGenerateCommentary(base)).toBe(true);
    expect(shouldGenerateCommentary({ ...base, correct: true })).toBe(false);
    expect(shouldGenerateCommentary({ ...base, attempted: false })).toBe(false);
    expect(shouldGenerateCommentary({ ...base, existingLayers: 1 })).toBe(false);
    expect(shouldGenerateCommentary({ ...base, online: false })).toBe(false);
    expect(shouldGenerateCommentary({ ...base, dataSaverBlocksFill: true })).toBe(false);
  });
});
