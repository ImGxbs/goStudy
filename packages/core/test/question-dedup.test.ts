import { describe, expect, it } from "vitest";

import {
  areDuplicateQuestions,
  dedupeQuestions,
  isOfficialQuestion,
  isUnofficialQuestion,
  normalizeQuestionStem,
  planIncomingDedup,
  questionFingerprint,
  questionProvenanceTier,
  questionSourceName,
  type DedupQuestionLike,
} from "../src/index";

const mc = (
  prompt: string,
  options: string[],
  extra: Partial<DedupQuestionLike> = {},
): DedupQuestionLike => ({
  prompt,
  type: "multiple_choice",
  payload: { options, correctIndex: 0 },
  ...extra,
});

const OFFICIAL = { source: "imported", aiProvider: "expanded-bank" } as const;
const UNOFFICIAL = {
  source: "imported",
  aiProvider: "opentdb",
  provenanceTier: "unofficial",
  sourceName: "Open Trivia DB",
} as const;

const STEM =
  "Um trem percorre uma distância de 240 quilômetros em 3 horas mantendo velocidade constante durante todo o trajeto realizado. Qual é a velocidade média desse trem em quilômetros por hora?";
const OPTIONS = ["60 km/h", "70 km/h", "80 km/h", "90 km/h", "100 km/h"];

describe("provenance tier derivation", () => {
  it("explicit tier wins; legacy providers derive conservatively", () => {
    expect(questionProvenanceTier({ provenanceTier: "unofficial", source: "manual" })).toBe(
      "unofficial",
    );
    expect(questionProvenanceTier(OFFICIAL)).toBe("official");
    expect(questionProvenanceTier({ source: "imported", aiProvider: "enem" })).toBe("official");
    expect(questionProvenanceTier({ source: "imported", aiProvider: "official-pdf-fgv" })).toBe(
      "official",
    );
    // Open Trivia DB is an unofficial bank, never official.
    expect(questionProvenanceTier({ source: "imported", aiProvider: "opentdb" })).toBe(
      "unofficial",
    );
    expect(isOfficialQuestion({ source: "imported", aiProvider: "opentdb" })).toBe(false);
    expect(isUnofficialQuestion({ source: "imported", aiProvider: "opentdb" })).toBe(true);
    // Unknown imported providers are unofficial until declared otherwise.
    expect(questionProvenanceTier({ source: "imported", aiProvider: "banco-x" })).toBe(
      "unofficial",
    );
    expect(questionProvenanceTier({ source: "manual", aiProvider: null })).toBe("own");
    expect(questionProvenanceTier({ source: "imported", aiProvider: "anki" })).toBe("own");
    expect(questionProvenanceTier({ source: "ai", aiProvider: "gostudy-starter" })).toBe("own");
    expect(questionProvenanceTier({ source: "ai", aiProvider: "pollinations" })).toBe("ai");
  });

  it("source name is preserved for labeling", () => {
    expect(questionSourceName(UNOFFICIAL)).toBe("Open Trivia DB");
    expect(questionSourceName({ aiProvider: "opentdb" })).toBe("Open Trivia DB");
    expect(questionSourceName({ banca: "FUVEST", aiProvider: "expanded-bank" })).toBe("FUVEST");
    expect(questionSourceName({ source: "manual", aiProvider: null })).toBeNull();
  });
});

describe("stem normalization + fingerprint", () => {
  it("folds diacritics, case, punctuation, numbering and banca header", () => {
    const a = mc(`Questão 12. ${STEM}`, OPTIONS);
    const b = mc(`(FUVEST 2023) ${STEM.toUpperCase().replace("É", "E")}`, [...OPTIONS].reverse());
    expect(normalizeQuestionStem(a.prompt)).toBe(normalizeQuestionStem(b.prompt));
    expect(questionFingerprint(a)).toBe(questionFingerprint(b));
  });

  it("folds math glyphs: sqrt, fractions, superscripts, Indic digits", () => {
    const a = mc("Qual é o valor de √5⁄5 + x² quando x vale 3 neste cálculo?", ["1", "2"]);
    const b = mc("qual e o valor de sqrt(5)/5 + x^2 quando x vale ٣ neste calculo", ["2", "1"]);
    expect(areDuplicateQuestions(a, b).duplicate).toBe(true);
    const latex = mc(
      "Qual é o valor de $\\frac{\\sqrt{5}}{5} + x^{2}$ quando x vale 3 neste cálculo?",
      ["1", "2"],
    );
    expect(areDuplicateQuestions(a, latex).duplicate).toBe(true);
  });

  it("does not truncate stems that start with a year or quantity", () => {
    expect(normalizeQuestionStem("2023 foi o ano da prova.")).toContain("2023");
    expect(normalizeQuestionStem("12 alunos participaram da feira.")).toContain("12");
  });
});

describe("duplicate decision", () => {
  it("exact duplicate across official and unofficial sources", () => {
    const official = mc(STEM, OPTIONS, OFFICIAL);
    const unofficial = mc(
      STEM.replace("distância", "distancia"),
      [...OPTIONS].reverse(),
      UNOFFICIAL,
    );
    const verdict = areDuplicateQuestions(official, unofficial);
    expect(verdict.duplicate).toBe(true);
    expect(verdict.reason).toBe("exact");
  });

  it("near duplicate with OCR variation", () => {
    const official = mc(STEM, OPTIONS, OFFICIAL);
    const ocr = mc(
      STEM.replace("percorre", "percorro")
        .replace("mantendo", "mantenda")
        .replace("trajeto", "trajeta"),
      OPTIONS,
      UNOFFICIAL,
    );
    const verdict = areDuplicateQuestions(official, ocr);
    expect(verdict.duplicate).toBe(true);
    expect(verdict.reason).toBe("near");
  });

  it("copy that dropped the texto-base merges only with matching alternatives", () => {
    const base =
      "Leia o texto a seguir sobre a história da ferrovia no Brasil durante o século dezenove e sua importância econômica regional.";
    const ask =
      "De acordo com o texto, qual foi o principal impacto econômico da ferrovia na região descrita pelo autor?";
    const options = ["Escoamento do café", "Turismo rural", "Mineração de ouro", "Pesca artesanal"];
    const withBase = mc(`${base} ${ask}`, options, OFFICIAL);
    const withoutBase = mc(ask, options, UNOFFICIAL);
    expect(areDuplicateQuestions(withBase, withoutBase).reason).toBe("containment");
    // Sibling: same base text, different ask + alternatives.
    const sibling = mc(
      `${base} Segundo o texto, em que século a ferrovia foi construída na região mencionada pelo autor?`,
      ["Século dezoito", "Século dezenove", "Século vinte", "Século dezessete"],
      OFFICIAL,
    );
    expect(areDuplicateQuestions(withBase, sibling).duplicate).toBe(false);
  });

  it("false-positive guards: short stems, different values, different alternatives", () => {
    // Short stems only match exactly.
    expect(
      areDuplicateQuestions(
        mc("Qual é a capital da França?", ["Paris", "Londres"]),
        mc("Qual é a capital da Espanha?", ["Madri", "Lisboa"]),
      ).duplicate,
    ).toBe(false);
    // Same stem shape, different numbers = different question.
    expect(
      areDuplicateQuestions(
        mc(STEM, OPTIONS),
        mc(STEM.replace("240", "300").replace("3 horas", "4 horas"), OPTIONS),
      ).duplicate,
    ).toBe(false);
    // Same stem, clearly different alternatives = different item.
    expect(
      areDuplicateQuestions(
        mc("Assinale a alternativa correta sobre o tema estudado na aula de hoje.", OPTIONS),
        mc("Assinale a alternativa correta sobre o tema estudado na aula de hoje.", [
          "Alfa",
          "Beta",
          "Gama",
          "Delta",
          "Épsilon",
        ]),
      ).duplicate,
    ).toBe(false);
    // Different year in the stem stays distinct.
    expect(
      areDuplicateQuestions(
        mc(
          "Em 2022, qual foi a taxa de inflação registrada no país durante o período analisado pelos economistas?",
          OPTIONS,
        ),
        mc(
          "Em 2023, qual foi a taxa de inflação registrada no país durante o período analisado pelos economistas?",
          OPTIONS,
        ),
      ).duplicate,
    ).toBe(false);
  });
});

describe("batch dedup + incoming plan (official wins)", () => {
  it("dedupeQuestions keeps the official copy wherever it sits", () => {
    const unofficial = mc(STEM, OPTIONS, UNOFFICIAL);
    const official = mc(STEM, OPTIONS, OFFICIAL);
    const other = mc("Qual é o resultado da soma de dois números pares consecutivos quaisquer?", [
      "Par",
      "Ímpar",
    ]);
    const result = dedupeQuestions([unofficial, other, official]);
    expect(result.kept).toEqual([other, official]);
    expect(result.duplicatesRemoved).toBe(1);
    expect(result.removed[0]?.item).toBe(unofficial);
    expect(result.removed[0]?.kept).toBe(official);
  });

  it("planIncomingDedup: official replaces unofficial, unofficial is blocked by official", () => {
    const existingUnofficial = mc(STEM, OPTIONS, UNOFFICIAL);
    const incomingOfficial = mc(STEM, OPTIONS, OFFICIAL);
    const plan = planIncomingDedup([incomingOfficial], [existingUnofficial]);
    expect(plan.replaced).toBe(1);
    expect(plan.actions[0]?.kind).toBe("replace");

    const existingOfficial = mc(STEM, OPTIONS, OFFICIAL);
    const incomingUnofficial = mc(STEM, OPTIONS, UNOFFICIAL);
    const blocked = planIncomingDedup([incomingUnofficial], [existingOfficial]);
    expect(blocked.blocked).toBe(1);
    expect(blocked.duplicatesRemoved).toBe(1);
    expect(blocked.actions[0]?.kind).toBe("block");

    // Equal tier never replaces the banked copy (history stays).
    const equal = planIncomingDedup([mc(STEM, OPTIONS, OFFICIAL)], [existingOfficial]);
    expect(equal.actions[0]?.kind).toBe("block");

    // Fresh question saves; batch-internal duplicate collapses.
    const fresh = mc(
      "Como se chama o processo de passagem da água do estado líquido para o gasoso?",
      ["Evaporação", "Condensação"],
    );
    const batch = planIncomingDedup([fresh, { ...fresh }], [existingOfficial]);
    expect(batch.saved).toBe(1);
    expect(batch.duplicatesRemoved).toBe(1);
  });
});

describe("audit 2026-12-24 regressions", () => {
  it("unofficial/AI providers can never be relabeled official by stored tier", () => {
    for (const aiProvider of ["opentdb", "mmmlu", "oab", "poscomp", "trivia-api", "banco-x"]) {
      expect(
        questionProvenanceTier({ source: "imported", aiProvider, provenanceTier: "official" }),
      ).toBe("unofficial");
    }
    expect(
      questionProvenanceTier({
        source: "ai",
        aiProvider: "pollinations",
        provenanceTier: "official",
      }),
    ).toBe("ai");
    expect(questionProvenanceTier({ source: "manual", provenanceTier: "official" })).toBe("own");
    expect(
      questionProvenanceTier({
        source: "imported",
        aiProvider: "enem",
        provenanceTier: "official",
      }),
    ).toBe("official");
    // Downgrade claims stay respected.
    expect(
      questionProvenanceTier({
        source: "imported",
        aiProvider: "enem",
        provenanceTier: "unofficial",
      }),
    ).toBe("unofficial");
  });

  it("stem normalization preserves sign, inequality and decimal meaning", () => {
    expect(normalizeQuestionStem("O valor é -2")).not.toBe(normalizeQuestionStem("O valor é 2"));
    expect(normalizeQuestionStem("x < -1")).not.toBe(normalizeQuestionStem("x 1"));
    expect(normalizeQuestionStem("mede 1,5 m")).toBe(normalizeQuestionStem("mede 1.5 m"));
    expect(normalizeQuestionStem("mede 1,5 m")).not.toBe(normalizeQuestionStem("mede 15 m"));
    expect(
      areDuplicateQuestions(
        mc("Quanto vale -2 + 5 neste cálculo simples?", ["3", "7"]),
        mc("Quanto vale 2 + 5 neste cálculo simples?", ["3", "7"]),
      ).duplicate,
    ).toBe(false);
  });
});
