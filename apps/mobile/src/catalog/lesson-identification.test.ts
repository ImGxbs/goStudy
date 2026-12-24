import { describe, expect, it, vi } from "vitest";

import type { LessonCandidate } from "@study-platform/discovery";

import {
  adaptiveBonus,
  assignLessons,
  identifyLesson,
  retryQueriesFor,
  CONFIDENCE_THRESHOLD,
} from "./lesson-identification";
import { assembleLessonPathWithAssessment } from "./lesson-path-logic";
import {
  prepareModules,
  MAX_LESSON_SEARCHES_PER_MODULE,
  type ModulePrepDeps,
  type ModuleTarget,
} from "./module-prep-logic";

let counter = 0;
function lesson(partial: Partial<LessonCandidate>): LessonCandidate {
  counter += 1;
  return {
    providerId: "keyless-youtube",
    externalId: `vid-${counter}`,
    title: "Função afim aula",
    description: null,
    channelTitle: "Canal A",
    url: "https://youtube.com/watch?v=x",
    thumbnailUrl: "https://img/x.jpg",
    durationSeconds: 1200,
    publishedAt: null,
    attribution: "YouTube",
    ...partial,
  };
}

const funcoes = {
  subjectName: "Matemática",
  moduleName: "Funções",
  subtopics: ["Função afim", "Função quadrática", "Função exponencial e logaritmos"],
  level: "medio" as const,
};

const cinematica = {
  subjectName: "Física",
  moduleName: "Cinemática",
  subtopics: ["Vetores e grandezas", "Movimento uniforme", "Movimento uniformemente variado"],
  level: "medio" as const,
};

describe("candidate understanding", () => {
  it("identifies synonyms and abbreviations with high confidence", () => {
    const afim = identifyLesson(lesson({ title: "Função do 1º grau - aula completa" }), funcoes);
    expect(afim.rejected).toBe(false);
    expect(afim.submoduleName).toBe("Função afim");
    expect(afim.confidence).toBeGreaterThanOrEqual(0.8);

    const mru = identifyLesson(lesson({ title: "MRU - velocidade constante" }), cinematica);
    expect(mru.submoduleName).toBe("Movimento uniforme");
    expect(mru.confidence).toBeGreaterThanOrEqual(0.85);

    const sequencias = {
      subjectName: "Matemática",
      moduleName: "Sequências",
      subtopics: ["Progressão aritmética", "Progressão geométrica"],
      level: "medio" as const,
    };
    expect(
      identifyLesson(lesson({ title: "Termo geral da PA e soma" }), sequencias).submoduleName,
    ).toBe("Progressão aritmética");
    expect(
      identifyLesson(lesson({ title: "Progressão geométrica - razão da PG" }), sequencias)
        .submoduleName,
    ).toBe("Progressão geométrica");
  });

  it("parses role, format, level, banca and series position", () => {
    const identified = identifyLesson(
      lesson({ title: "Funções exercícios resolvidos ENEM FUVEST - Aula 3" }),
      funcoes,
    );
    expect(identified.role).toBe("exercises");
    expect(identified.format).toBe("resolucao");
    expect(identified.bancas).toEqual(expect.arrayContaining(["enem", "fuvest"]));
    expect(identified.levels).toContain("enem");
    expect(identified.sequence).toBe(3);
    expect(identified.channel.tier).toBeNull();
  });

  it("identifies concurso lessons by article/banca signals", () => {
    const dc = {
      subjectName: "Direito Constitucional",
      moduleName: "Princípios e direitos fundamentais",
      subtopics: [
        "Princípios fundamentais",
        "Direitos e garantias individuais",
        "Direitos sociais",
      ],
      level: "concurso" as const,
    };
    const article = identifyLesson(
      lesson({ title: "Direitos fundamentais artigo 5 CF 88 concurso" }),
      dc,
    );
    expect(article.submoduleName).toBe("Direitos e garantias individuais");
    const practice = identifyLesson(
      lesson({ title: "Direito Constitucional questões Cebraspe" }),
      dc,
    );
    expect(practice.rejected).toBe(false);
    expect(practice.role).toBe("exercises");
    expect(practice.submoduleIndex).toBe(-1);
  });

  it("rejects homonyms for the concept and subject", () => {
    const cases: [string, typeof funcoes][] = [
      ["Função SE no Excel planilha", funcoes],
      ["Funções orgânicas - álcool e cetona", funcoes],
      ["Funções da linguagem - Jakobson", funcoes],
    ];
    for (const [title, target] of cases) {
      const identified = identifyLesson(lesson({ title }), target);
      expect(identified.rejected, title).toBe(true);
      expect(identified.rejectReason).toContain("homônimo");
    }
    const dinamica = {
      subjectName: "Física",
      moduleName: "Dinâmica",
      subtopics: ["Leis de Newton", "Trabalho e energia"],
      level: "medio" as const,
    };
    expect(
      identifyLesson(lesson({ title: "Força - treino de força na academia" }), dinamica).rejected,
    ).toBe(true);
    expect(
      identifyLesson(lesson({ title: "Trabalho - como montar currículo para emprego" }), dinamica)
        .rejected,
    ).toBe(true);
  });

  it("rejects below the confidence threshold and wrong formats/levels", () => {
    const vague = identifyLesson(
      lesson({ title: "Matemática divertida para iniciantes" }),
      funcoes,
    );
    expect(vague.rejected).toBe(true);
    expect(vague.confidence).toBeLessThan(CONFIDENCE_THRESHOLD);
    expect(
      identifyLesson(lesson({ title: "Função afim ao vivo - live de revisão" }), funcoes).rejected,
    ).toBe(true);
    expect(
      identifyLesson(lesson({ title: "Função afim ensino fundamental 9o ano" }), funcoes).rejected,
    ).toBe(true);
    expect(
      identifyLesson(lesson({ title: "Função afim compilado curso completo" }), funcoes).rejected,
    ).toBe(true);
  });
});

describe("assignment: coverage, redundancy, mega-lessons, series", () => {
  it("covers every submodule with exactly one theory each (no redundancy)", () => {
    const pool = [
      ...Array.from({ length: 6 }, (_, i) =>
        lesson({ title: `Função afim aula ${i + 1}`, channelTitle: `Canal ${i}` }),
      ),
      lesson({ title: "Função quadrática aula" }),
      lesson({ title: "Logaritmos e função exponencial aula" }),
      lesson({ title: "Funções exercícios resolvidos" }),
    ];
    const { lessons, assessment } = assignLessons(pool, funcoes, { cap: 7 });
    const theoryAfim = lessons.filter(
      (entry) => entry.role === "theory" && entry.submoduleIndex === 0,
    );
    expect(theoryAfim).toHaveLength(1);
    expect(assessment.coverage.ratio).toBe(1);
    expect(assessment.coverage.uncoveredNames).toEqual([]);
    expect(assessment.score).toBeGreaterThanOrEqual(80);
  });

  it("allows numbered series continuations of the same submodule", () => {
    const pool = [
      lesson({ title: "Função afim - Aula 1", channelTitle: "Série", channelId: "UC1" }),
      lesson({ title: "Função afim - Aula 2", channelTitle: "Série", channelId: "UC1" }),
      lesson({ title: "Função quadrática - Aula 3", channelTitle: "Série", channelId: "UC1" }),
      lesson({ title: "Função exponencial - Aula 4", channelTitle: "Série", channelId: "UC1" }),
    ];
    const { lessons } = assignLessons(pool, funcoes, { cap: 4 });
    expect(lessons).toHaveLength(4);
    expect(lessons.map((entry) => entry.sequence)).toEqual([1, 2, 3, 4]);
  });

  it("penalizes combined mega-lessons against focused singles", () => {
    const mega = lesson({
      title: "Função afim e função quadrática - aula completa",
      durationSeconds: 5400,
      viewCount: 2_000_000,
    });
    const identified = identifyLesson(mega, funcoes);
    expect(identified.isMegaLesson).toBe(true);
    expect(identified.coveredSubmoduleIndices).toEqual([0, 1]);

    const { lessons } = assignLessons(
      [mega, lesson({ title: "Função afim aula" }), lesson({ title: "Função quadrática aula" })],
      funcoes,
      { cap: 2 },
    );
    expect(lessons.map((entry) => entry.candidate.externalId)).not.toContain(mega.externalId);
    expect(lessons.map((entry) => entry.submoduleIndex).sort()).toEqual([0, 1]);
  });

  it("keeps numbered series monotonic with submodule order", () => {
    const pool = [
      lesson({ title: "Função afim - Aula 2", channelTitle: "Série", channelId: "UC1" }),
      lesson({
        title: "Função quadrática - Aula 1",
        channelTitle: "Série",
        channelId: "UC1",
        viewCount: 5_000_000,
      }),
      lesson({ title: "Função quadrática - Aula 3", channelTitle: "Série", channelId: "UC1" }),
    ];
    const { lessons } = assignLessons(pool, funcoes, { cap: 2 });
    expect(lessons.map((entry) => entry.sequence)).toEqual([2, 3]);
  });

  it("quality score reflects coverage, roles and redundancy", () => {
    const full = assembleLessonPathWithAssessment(
      [
        lesson({ title: "Introdução às funções o que é" }),
        lesson({ title: "Função afim aula" }),
        lesson({ title: "Função quadrática aula" }),
        lesson({ title: "Função exponencial e logaritmos aula" }),
        lesson({ title: "Função quadrática exemplos passo a passo" }),
        lesson({ title: "Funções exercícios resolvidos" }),
        lesson({ title: "Revisão de funções resumo" }),
      ],
      funcoes,
    );
    expect(full.assessment.score).toBeGreaterThanOrEqual(90);
    expect(full.lessons[0]!.confidence).toBeGreaterThan(0);
    expect(full.lessons[0]!.reasons?.length).toBeGreaterThan(0);

    const thin = assembleLessonPathWithAssessment([lesson({ title: "Função afim aula" })], funcoes);
    expect(thin.assessment.score).toBeLessThan(full.assessment.score);
    expect(thin.assessment.coverage.uncoveredNames).toEqual([
      "Função quadrática",
      "Função exponencial e logaritmos",
    ]);
    expect(assembleLessonPathWithAssessment([], funcoes).assessment.score).toBe(0);
  });

  it("generates widened retry queries from aliases for uncovered submodules", () => {
    const { assessment } = assignLessons([lesson({ title: "Função afim aula" })], funcoes);
    const tried = ["Matemática Função quadrática aula"];
    const queries = retryQueriesFor(funcoes, assessment, tried, 4);
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.length).toBeLessThanOrEqual(4);
    expect(queries).not.toContain(tried[0]);
    const joined = queries.join(" | ").toLowerCase();
    expect(
      joined.includes("2 grau") || joined.includes("parabola") || joined.includes("logaritmo"),
    ).toBe(true);
  });

  it("adaptive bonuses are small, bounded and explainable", () => {
    const { bonus, reasons } = adaptiveBonus(
      { channelId: null, channelTitle: "Ferretto", role: "theory", submoduleName: "Função afim" },
      {
        completedChannels: { ferretto: 50 },
        completedRoles: { theory: 50 },
        submoduleAccuracy: { "Função afim": 0.4 },
      },
    );
    expect(bonus).toBeLessThanOrEqual(1);
    expect(bonus).toBeGreaterThan(0);
    expect(reasons.join(" ")).toContain("canal que você já concluiu");
    const negative = adaptiveBonus(
      { channelId: null, channelTitle: "Chato", role: "review", submoduleName: null },
      { skippedChannels: { chato: 50 }, skippedRoles: { review: 50 } },
    );
    expect(negative.bonus).toBeGreaterThanOrEqual(-0.8);
  });
});

/* Pipeline retry ------------------------------------------------------- */

function target(partial: Partial<ModuleTarget> = {}): ModuleTarget {
  return {
    // Null catalog ids: these tests exercise the live fallback /
    // refresh path (catalog modules ship a prebuilt line in v3 and
    // skip live search entirely).
    catalogSubjectId: null,
    catalogModuleId: null,
    subjectName: "Matemática",
    moduleName: "Funções",
    subtopics: ["Função afim", "Função quadrática"],
    enemDiscipline: "matematica",
    level: "medio",
    profileSubjectId: "subject-1",
    profileTopicId: "topic-1",
    existing: {
      lessonExternalIds: new Set(),
      lessonTitles: new Set(),
      questionPrompts: new Set(),
      flashcardFronts: new Set(),
      lessons: 0,
      questions: 0,
      flashcards: 0,
    },
    ...partial,
  };
}

function pipelineDeps(searchLessons: ModulePrepDeps["searchLessons"]): ModulePrepDeps {
  return {
    searchLessons,
    saveLessons: vi.fn(async (_t, lessons) => lessons.length),
    searchEnemQuestions: vi.fn(async () => []),
    saveEnemQuestions: vi.fn(async () => 0),
    generateQuestions: vi.fn(async () => []),
    saveAiQuestions: vi.fn(async () => 0),
    generateFlashcards: vi.fn(async () => [{ front: "f", back: "b" }]),
    saveFlashcards: vi.fn(async (_t, drafts) => drafts.length),
  };
}

describe("module-prep self-check + retry", () => {
  it("retries with widened alias queries until coverage is complete", async () => {
    const queries: string[] = [];
    const searchLessons = vi.fn(async (query: string) => {
      queries.push(query);
      const normalized = query.toLowerCase();
      if (
        normalized.includes("2 grau") ||
        normalized.includes("parábola") ||
        normalized.includes("parabola")
      ) {
        return [lesson({ externalId: "quad-1", title: "Função do 2º grau - parábola" })];
      }
      return [lesson({ externalId: "afim-1", title: "Função afim aula" })];
    });
    const [outcome] = await prepareModules([target()], pipelineDeps(searchLessons));
    expect(outcome?.lessonsAdded).toBe(2);
    expect(outcome?.lessonCoverage).toEqual({ covered: 2, total: 2 });
    expect(outcome?.lessonQuality).toBeGreaterThanOrEqual(75);
    expect(outcome?.lessonSearches).toBeLessThanOrEqual(MAX_LESSON_SEARCHES_PER_MODULE);
    expect(queries.length).toBeGreaterThan(4); // initial 4 + retry
    expect(queries.some((query) => query.includes("2 grau"))).toBe(true);
  });

  it("caps total searches and reports honest partial coverage", async () => {
    const searchLessons = vi.fn(async () => [
      lesson({ externalId: "afim-only", title: "Função afim aula" }),
    ]);
    const [outcome] = await prepareModules([target()], pipelineDeps(searchLessons));
    expect(searchLessons.mock.calls.length).toBeLessThanOrEqual(MAX_LESSON_SEARCHES_PER_MODULE);
    expect(outcome?.lessonsAdded).toBe(1);
    expect(outcome?.lessonCoverage).toEqual({ covered: 1, total: 2 });
    expect(outcome?.missing).not.toContain("lessons");
  });

  it("does not retry when the first assembly already clears the bar", async () => {
    const searchLessons = vi.fn(async () => [
      lesson({ externalId: "a", title: "Introdução às funções o que é" }),
      lesson({ externalId: "b", title: "Função afim aula" }),
      lesson({ externalId: "c", title: "Função quadrática aula" }),
      lesson({ externalId: "d", title: "Funções exercícios resolvidos" }),
      lesson({ externalId: "e", title: "Revisão de funções resumo" }),
    ]);
    const [outcome] = await prepareModules([target()], pipelineDeps(searchLessons));
    expect(searchLessons.mock.calls.length).toBe(4);
    expect(outcome?.lessonQuality).toBeGreaterThanOrEqual(75);
  });

  it("adaptive signals steer ranking toward completed channels", async () => {
    const pool = [
      lesson({ externalId: "x", title: "Função afim aula", channelTitle: "Canal X" }),
      lesson({ externalId: "y", title: "Função afim aula completa", channelTitle: "Canal Y" }),
    ];
    const plain = assignLessons(pool, funcoes, { cap: 1 });
    const adapted = assignLessons(pool, funcoes, {
      cap: 1,
      adaptiveSignals: { completedChannels: { "canal x": 3 } },
    });
    expect(adapted.lessons[0]!.candidate.externalId).toBe("x");
    expect(adapted.lessons[0]!.reasons.join(" ")).toContain("concluiu");
    expect(plain.lessons).toHaveLength(1);
  });
});

describe("lesson-quality audit hardening (2026-12-22)", () => {
  const espanhol = {
    subjectName: "Espanhol",
    moduleName: "Leitura e interpretação",
    subtopics: ["Estratégias de leitura", "Heterossemânticos"],
    level: "medio" as const,
  };
  const civil = {
    subjectName: "Direito Civil",
    moduleName: "Responsabilidade civil",
    subtopics: ["Elementos e excludentes"],
    level: "concurso" as const,
  };

  it("rejects cross-language and generic lessons in foreign-language modules", () => {
    expect(
      identifyLesson(
        lesson({ title: "Técnicas de Leitura para Interpretação de Textos em Inglês" }),
        espanhol,
      ).rejected,
    ).toBe(true);
    expect(
      identifyLesson(
        lesson({ title: "Introdução: Leitura, interpretação de textos e estratégias de leitura" }),
        espanhol,
      ).rejected,
    ).toBe(true);
    expect(
      identifyLesson(
        lesson({ title: "Espanhol ENEM: estratégias de leitura e heterossemânticos" }),
        espanhol,
      ).rejected,
    ).toBe(false);
  });

  it("rejects cross-discipline lessons matched by shared keywords", () => {
    expect(
      identifyLesson(
        lesson({ title: "Direito Penal: culpabilidade, elementos e excludentes" }),
        civil,
      ).rejected,
    ).toBe(true);
    expect(
      identifyLesson(
        lesson({ title: "Responsabilidade civil: elementos e excludentes" }),
        civil,
      ).rejected,
    ).toBe(false);
  });

  it("classifies aulão as review and a single exam question as exercises", () => {
    const aulao = identifyLesson(lesson({ title: "Aulão de Brasil República para o ENEM" }), {
      subjectName: "História",
      moduleName: "Brasil República",
      subtopics: ["República Velha"],
      level: "medio" as const,
    });
    expect(aulao.role).toBe("review");
    const questao = identifyLesson(
      lesson({ title: "ENEM 2019 - Questão 2 - Ligações químicas" }),
      {
        subjectName: "Química",
        moduleName: "Ligações químicas",
        subtopics: ["Ligação iônica"],
        level: "medio" as const,
      },
    );
    expect(questao.role).toBe("exercises");
  });

  it("penalizes marathons and edital-specific recortes", () => {
    const normal = identifyLesson(lesson({ title: "Função afim aula", durationSeconds: 1200 }), funcoes);
    const marathon = identifyLesson(
      lesson({ title: "Função afim aula", durationSeconds: 7200 }),
      funcoes,
    );
    expect(marathon.score).toBeLessThan(normal.score - 1);
    const edital = identifyLesson(
      lesson({ title: "Função afim para Escrevente TJSP" }),
      funcoes,
    );
    expect(edital.score).toBeLessThan(normal.score - 1);
  });

  it("coverage requires teaching, not only exercises", () => {
    const { assessment } = assignLessons(
      [lesson({ title: "Função afim exercícios resolvidos" })],
      funcoes,
      { cap: 7 },
    );
    expect(assessment.coverage.coveredIndices).toEqual([]);
    expect(assessment.coverage.uncoveredIndices).toContain(0);
  });

  it("practice tail slots come before module-wide theory", () => {
    const pool = [
      lesson({ externalId: "i", title: "Introdução às funções o que é" }),
      lesson({ externalId: "t0", title: "Função afim aula" }),
      lesson({ externalId: "t1", title: "Função quadrática aula" }),
      lesson({ externalId: "t2", title: "Função exponencial aula" }),
      lesson({ externalId: "wide", title: "Funções aula completa teoria" }),
      lesson({ externalId: "e", title: "Funções exemplos passo a passo" }),
      lesson({ externalId: "x", title: "Funções exercícios resolvidos" }),
      lesson({ externalId: "r", title: "Revisão de funções resumo" }),
    ];
    const { lessons } = assignLessons(pool, funcoes, { cap: 7 });
    const ids = lessons.map((entry) => entry.candidate.externalId);
    expect(ids).toContain("e");
    expect(ids).toContain("x");
    expect(ids).toContain("r");
    expect(ids).not.toContain("wide");
  });
});
