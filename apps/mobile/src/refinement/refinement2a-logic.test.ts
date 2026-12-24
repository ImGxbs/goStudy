import { describe, expect, it } from "vitest";

import {
  QUESTION_FIELD_DEFAULTS,
  type Attempt,
  type Question,
  type TagAssignment,
} from "@study-platform/core";

import {
  bankFilterOptions,
  commentaryText,
  diagnoseEmptyBank,
  editedExplanation,
  EMPTY_BANK_FILTERS,
  filterBankQuestions,
  hasCommentary,
  parseTagInput,
  provenanceBlock,
  questionMetadata,
  type BankFilters,
} from "./refinement2a-logic";

const NOW = "2026-12-22T10:00:00.000Z";
const base = {
  profileId: "p1",
  subjectId: "s1",
  topicId: null,
  prompt: "Quanto é 2+2?",
  explanation: null,
  difficulty: "easy" as const,
  source: "manual" as const,
  aiProvider: null,
  aiModel: null,
  sortOrder: 0,
  ...QUESTION_FIELD_DEFAULTS,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: "d1",
};

function question(partial: Partial<Question> & { id: string }): Question {
  return {
    ...base,
    type: "multiple_choice",
    payload: { options: ["3", "4"], correctIndex: 1 },
    ...partial,
  } as Question;
}

const PROVENANCE =
  "FUVEST 2023 · Banco de Questões (bsvaz) · prova oficial\nFonte: https://example.org/prova.pdf\nref:ext-1";
const official = question({
  id: "q-official",
  source: "imported",
  aiProvider: "expanded-bank",
  aiModel: "license",
  explanation: `Some porque 2+2=4.\n\n${PROVENANCE}`,
  banca: "FUVEST",
  examYear: 2023,
  area: "matematica",
  difficulty: "hard",
});
const legacyOfficial = question({
  id: "q-legacy",
  source: "imported",
  aiProvider: "expanded-bank",
  explanation: PROVENANCE,
});
const manual = question({ id: "q-manual", bookmarked: true, personalNote: "revisar" });
const aiQuestion = question({
  id: "q-ai",
  source: "ai",
  aiProvider: "pollinations",
  explanation: "Explicação da IA.",
  difficulty: "medium",
});
const concurso = question({
  id: "q-concurso",
  source: "imported",
  aiProvider: "expanded-bank",
  orgao: "Banco do Brasil",
  cargo: "Escriturário",
  area: "bancaria",
  banca: "CESGRANRIO",
  examYear: 2021,
});
const unofficial = question({
  id: "q-unofficial",
  source: "imported",
  aiProvider: "opentdb",
  provenanceTier: "unofficial",
  sourceName: "Open Trivia DB",
});
const questions = [official, legacyOfficial, manual, aiQuestion, concurso];

function attempt(questionId: string, isCorrect: boolean | null): Attempt {
  return {
    id: `a-${questionId}-${String(isCorrect)}`,
    profileId: "p1",
    questionId,
    examId: null,
    answer: { type: "multiple_choice", selectedIndex: 0 },
    isCorrect,
    score: isCorrect === null ? null : isCorrect ? 1 : 0,
    answeredAt: NOW,
    durationMs: null,
    confidence: null,
    context: "practice",
    hintLevel: 0,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: "d1",
  };
}
const attempts = [attempt("q-official", false), attempt("q-manual", true)];

const tagAssignment: TagAssignment = {
  id: "ta1",
  profileId: "p1",
  tagId: "tag1",
  entityType: "question",
  entityId: "q-manual",
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: "d1",
};

const filters = (patch: Partial<BankFilters>): BankFilters => ({
  ...EMPTY_BANK_FILTERS,
  ...patch,
});
const ids = (list: Question[]) => list.map((q) => q.id);

describe("R2.10 provenance-preserving edit", () => {
  it("extracts the provenance block and commentary separately", () => {
    expect(provenanceBlock(official.explanation)).toBe(PROVENANCE);
    expect(commentaryText(official)).toBe("Some porque 2+2=4.");
    expect(commentaryText(legacyOfficial)).toBeNull();
    expect(provenanceBlock("sem proveniência")).toBeNull();
  });

  it("re-appends attribution when an official edit removes it", () => {
    expect(editedExplanation(official, "Nova explicação.")).toBe(
      `Nova explicação.\n\n${PROVENANCE}`,
    );
    expect(editedExplanation(official, "")).toBe(PROVENANCE);
    expect(editedExplanation(official, `Texto.\n\n${PROVENANCE}`)).toBe(`Texto.\n\n${PROVENANCE}`);
  });

  it("leaves non-official explanations untouched", () => {
    expect(editedExplanation(manual, "  texto  ")).toBe("texto");
    expect(editedExplanation(aiQuestion, "")).toBeNull();
  });
});

describe("R2.14 commentary + metadata", () => {
  it("has-commentary means explanation beyond provenance", () => {
    expect(hasCommentary(official)).toBe(true);
    expect(hasCommentary(legacyOfficial)).toBe(false);
    expect(hasCommentary(manual)).toBe(false);
    expect(hasCommentary(aiQuestion)).toBe(true);
  });

  it("falls back to legacy attribution banca/year, never invents órgão/cargo", () => {
    expect(questionMetadata(legacyOfficial)).toEqual({
      banca: "FUVEST",
      examYear: 2023,
      orgao: null,
      cargo: null,
      area: null,
    });
    expect(questionMetadata(manual).banca).toBeNull();
    expect(questionMetadata(concurso).orgao).toBe("Banco do Brasil");
  });

  it("filter options only include metadata actually present", () => {
    const options = bankFilterOptions([official, manual]);
    expect(options.bancas).toEqual(["FUVEST"]);
    expect(options.examYears).toEqual([2023]);
    expect(options.orgaos).toEqual([]);
    expect(options.cargos).toEqual([]);
    expect(bankFilterOptions(questions).orgaos).toEqual(["Banco do Brasil"]);
  });
});

describe("provenance tier bank filter (official vs unofficial)", () => {
  it("filters official/unofficial/own/ai, deriving legacy tiers", () => {
    const all = [...questions, unofficial];
    expect(
      ids(filterBankQuestions(all, attempts, [], filters({ provenanceTier: "official" }))),
    ).toEqual(["q-official", "q-legacy", "q-concurso"]);
    expect(
      ids(filterBankQuestions(all, attempts, [], filters({ provenanceTier: "unofficial" }))),
    ).toEqual(["q-unofficial"]);
    expect(ids(filterBankQuestions(all, attempts, [], filters({ provenanceTier: "own" })))).toEqual(
      ["q-manual"],
    );
    expect(ids(filterBankQuestions(all, attempts, [], filters({ provenanceTier: "ai" })))).toEqual([
      "q-ai",
    ]);
  });
});

describe("R2.14 combined bank filters", () => {
  it("filters by banca/year/área/órgão/cargo", () => {
    expect(ids(filterBankQuestions(questions, attempts, [], filters({ banca: "FUVEST" })))).toEqual(
      ["q-official", "q-legacy"],
    );
    expect(ids(filterBankQuestions(questions, attempts, [], filters({ examYear: 2021 })))).toEqual([
      "q-concurso",
    ]);
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ orgao: "Banco do Brasil" }))),
    ).toEqual(["q-concurso"]);
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ cargo: "Escriturário" }))),
    ).toEqual(["q-concurso"]);
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ area: "matematica" }))),
    ).toEqual(["q-official"]);
  });

  it("filters by difficulty, state, bookmark, commentary and tag, combined", () => {
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ difficulty: "hard" }))),
    ).toEqual(["q-official"]);
    expect(ids(filterBankQuestions(questions, attempts, [], filters({ state: "wrong" })))).toEqual([
      "q-official",
    ]);
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ state: "answered" }))),
    ).toEqual(["q-official", "q-manual"]);
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ state: "unanswered" }))),
    ).toEqual(["q-legacy", "q-ai", "q-concurso"]);
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ bookmarkedOnly: true }))),
    ).toEqual(["q-manual"]);
    expect(
      ids(filterBankQuestions(questions, attempts, [], filters({ commentary: "with" }))),
    ).toEqual(["q-official", "q-ai"]);
    expect(
      ids(filterBankQuestions(questions, attempts, [tagAssignment], filters({ tagId: "tag1" }))),
    ).toEqual(["q-manual"]);
    // Combined: banca + wrong + commentary narrows to the official one.
    expect(
      ids(
        filterBankQuestions(
          questions,
          attempts,
          [],
          filters({ banca: "FUVEST", state: "wrong", commentary: "with" }),
        ),
      ),
    ).toEqual(["q-official"]);
  });

  it("diagnoses which filter emptied the results", () => {
    const diagnosis = diagnoseEmptyBank(
      questions,
      attempts,
      [],
      filters({ banca: "FUVEST", bookmarkedOnly: true }),
    );
    expect(diagnosis.culprit).toBe("bookmarkedOnly");
    expect(diagnosis.active).toEqual(["banca", "bookmarkedOnly"]);
    expect(diagnoseEmptyBank([], attempts, [], filters({ banca: "FUVEST" })).culprit).toBeNull();
  });
});

describe("R2.18 tag input parsing", () => {
  it("trims, dedups diacritics-insensitively and caps", () => {
    expect(parseTagInput(" Funções, funcoes, revisão ,, prova ")).toEqual([
      "Funções",
      "revisão",
      "prova",
    ]);
    expect(parseTagInput("a,b,c", 2)).toEqual(["a", "b"]);
    expect(parseTagInput("")).toEqual([]);
  });
});
