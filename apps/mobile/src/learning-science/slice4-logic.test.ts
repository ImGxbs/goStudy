import { describe, expect, it } from "vitest";

import {
  bancaPriorOffset,
  calibrationKind,
  canShowTutor,
  computeSubjectElo,
  conceptConsolidations,
  confusablePairs,
  discriminationSet,
  difficultyAdjustedFraction,
  drawPretest,
  expectedSuccess,
  hintLadderInstruction,
  isLikelyGuess,
  modeSuccessBand,
  prerequisiteRemediation,
  pretestState,
  questionPriorRating,
  recallOmissions,
  topicIncidence,
  type AttemptFact4,
  type QuestionFact,
  type TopicFact,
} from "./slice4-logic";

const fact = (partial: Partial<AttemptFact4>): AttemptFact4 => ({
  questionId: "q1",
  subjectId: "mat",
  topicId: "sub1",
  difficulty: "medium",
  banca: null,
  isCorrect: true,
  score: 1,
  answeredAt: "2026-12-01T10:00:00.000Z",
  durationMs: 60_000,
  confidence: null,
  context: "practice",
  hintLevel: 0,
  examId: null,
  ...partial,
});

const question = (partial: Partial<QuestionFact>): QuestionFact => ({
  id: "q1",
  subjectId: "mat",
  topicId: "sub1",
  difficulty: "medium",
  banca: null,
  source: "manual",
  aiProvider: null,
  qualityFlaggedAt: null,
  ...partial,
});

const topics: TopicFact[] = [
  { id: "mod1", subjectId: "mat", parentTopicId: null, name: "Funções", sortOrder: 0 },
  { id: "sub1", subjectId: "mat", parentTopicId: "mod1", name: "Função afim", sortOrder: 0 },
  { id: "sub2", subjectId: "mat", parentTopicId: "mod1", name: "Função quadrática", sortOrder: 1 },
  { id: "mod2", subjectId: "mat", parentTopicId: null, name: "Geometria", sortOrder: 1 },
];

describe("confidence + hypercorrection", () => {
  it("classifies calibration kinds", () => {
    expect(calibrationKind("sure", false)).toBe("hypercorrection");
    expect(calibrationKind("guess", true)).toBe("luckyGuess");
    expect(calibrationKind("sure", true)).toBe("calibratedSure");
    expect(calibrationKind("guess", false)).toBe("knownGap");
    expect(calibrationKind(null, true)).toBe("none");
  });
});

describe("guess detector", () => {
  it("flags fast + hard + correct, exempts declared certainty", () => {
    expect(
      isLikelyGuess({ isCorrect: true, difficulty: "hard", durationMs: 4_000, confidence: null }),
    ).toBe(true);
    expect(
      isLikelyGuess({ isCorrect: true, difficulty: "hard", durationMs: 4_000, confidence: "sure" }),
    ).toBe(false);
    expect(
      isLikelyGuess({ isCorrect: true, difficulty: "hard", durationMs: 90_000, confidence: null }),
    ).toBe(false);
    expect(
      isLikelyGuess({ isCorrect: true, difficulty: "easy", durationMs: 2_000, confidence: null }),
    ).toBe(false);
    expect(
      isLikelyGuess({ isCorrect: false, difficulty: "hard", durationMs: 2_000, confidence: null }),
    ).toBe(false);
    expect(
      isLikelyGuess({
        isCorrect: true,
        difficulty: "hard",
        durationMs: 15_000,
        confidence: "guess",
      }),
    ).toBe(true);
  });
});

describe("successive relearning consolidation", () => {
  it("needs 3 spaced sessions + variant + interleaved occurrence", () => {
    const facts = [
      fact({ questionId: "q1", answeredAt: "2026-12-01T10:00:00.000Z" }),
      fact({ questionId: "q1", answeredAt: "2026-12-03T10:00:00.000Z" }),
      // Same-day repeats do not add sessions.
      fact({ questionId: "q2", answeredAt: "2026-12-03T11:00:00.000Z" }),
    ];
    let consolidation = conceptConsolidations(facts).get("sub1");
    expect(consolidation).toMatchObject({ sessions: 2, hasVariant: true, consolidated: false });

    facts.push(
      // Third spaced session, interleaved with another concept.
      fact({ questionId: "q2", answeredAt: "2026-12-06T10:00:00.000Z" }),
      fact({
        questionId: "q9",
        topicId: "sub2",
        isCorrect: false,
        score: 0,
        answeredAt: "2026-12-06T10:05:00.000Z",
      }),
    );
    consolidation = conceptConsolidations(facts).get("sub1");
    expect(consolidation).toMatchObject({
      sessions: 3,
      hasVariant: true,
      hasInterleaved: true,
      consolidated: true,
    });
  });

  it("assisted (hint>=2) and pretest correct answers are not evidence", () => {
    const facts = [
      fact({ answeredAt: "2026-12-01T10:00:00.000Z", hintLevel: 3 }),
      fact({ answeredAt: "2026-12-02T10:00:00.000Z", context: "pretest" }),
      fact({ answeredAt: "2026-12-03T10:00:00.000Z" }),
    ];
    expect(conceptConsolidations(facts).get("sub1")?.sessions).toBe(1);
  });
});

describe("pretest before theory", () => {
  const pool = [
    question({ id: "a", topicId: "sub1", difficulty: "easy" }),
    question({ id: "b", topicId: "sub2", difficulty: "medium" }),
    question({ id: "c", topicId: "sub1", difficulty: "hard" }),
    question({ id: "d", topicId: "sub2", difficulty: "easy" }),
    question({ id: "e", topicId: "mod2", difficulty: "easy" }),
  ];

  it("draws 2-3 unseen easy/medium items varied by subtopic", () => {
    const drawn = drawPretest(pool, {
      topicIds: new Set(["mod1", "sub1", "sub2"]),
      attemptedQuestionIds: new Set(["d"]),
      seed: "pretest:mod1",
    });
    expect(drawn).toHaveLength(3);
    expect(drawn.map((q) => q.id)).not.toContain("d");
    expect(drawn.map((q) => q.id)).not.toContain("e");
    expect(new Set(drawn.map((q) => q.topicId)).size).toBeGreaterThanOrEqual(2);
  });

  it("variant returns on a later day until re-asked or consolidated", () => {
    const facts = [
      fact({
        questionId: "a",
        topicId: "sub1",
        context: "pretest",
        isCorrect: false,
        score: 0,
        answeredAt: "2026-12-01T10:00:00.000Z",
      }),
    ];
    const sameDay = pretestState({
      facts,
      questions: pool,
      topics,
      nowIso: "2026-12-01T12:00:00.000Z",
    });
    expect(sameDay.doneModuleIds.has("mod1")).toBe(true);
    expect(sameDay.variantDueQuestionIds).toEqual([]);

    const later = pretestState({
      facts,
      questions: pool,
      topics,
      nowIso: "2026-12-03T12:00:00.000Z",
    });
    expect(later.variantDueQuestionIds).toEqual(["c"]);

    const reasked = pretestState({
      facts: [
        ...facts,
        fact({ questionId: "c", topicId: "sub1", answeredAt: "2026-12-02T10:00:00.000Z" }),
      ],
      questions: pool,
      topics,
      nowIso: "2026-12-03T12:00:00.000Z",
    });
    expect(reasked.variantDueQuestionIds).toEqual([]);
  });
});

describe("interleaving confusable types", () => {
  it("finds sibling pairs by taxonomy + errors, seen topics only", () => {
    const facts = [
      fact({ questionId: "a", topicId: "sub1", isCorrect: false, score: 0 }),
      fact({ questionId: "b", topicId: "sub2", isCorrect: false, score: 0 }),
    ];
    const pairs = confusablePairs({ topics, facts });
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ topicA: "sub1", topicB: "sub2", reason: "both" });
    // First exposure never discriminates: no attempts, no pairs.
    expect(confusablePairs({ topics, facts: [] })).toEqual([]);
  });

  it("alternates A B A B in the discrimination set", () => {
    const pool = [
      question({ id: "a1", topicId: "sub1" }),
      question({ id: "a2", topicId: "sub1" }),
      question({ id: "b1", topicId: "sub2" }),
      question({ id: "b2", topicId: "sub2" }),
    ];
    const set = discriminationSet(pool, {
      pairs: [{ topicA: "sub1", topicB: "sub2", reason: "both", strength: 2 }],
      seed: "s",
    });
    expect(set).toHaveLength(4);
    expect(set[0]?.topicId).toBe("sub1");
    expect(set[1]?.topicId).toBe("sub2");
    expect(set[2]?.topicId).toBe("sub1");
    expect(set[3]?.topicId).toBe("sub2");
  });
});

describe("difficulty calibration: banca priors + local Elo", () => {
  it("banca priors raise question rating; unknown banca is neutral", () => {
    expect(bancaPriorOffset("FUVEST")).toBe(150);
    expect(bancaPriorOffset("ENEM")).toBe(0);
    expect(bancaPriorOffset("Banca Inventada")).toBe(0);
    expect(questionPriorRating({ difficulty: "hard", banca: "Fuvest" })).toBe(1850);
    expect(questionPriorRating({ difficulty: "easy", banca: null })).toBe(1300);
  });

  it("Elo rises with correct answers, falls with wrong, ignores pretest", () => {
    const correct = Array.from({ length: 10 }, (_, i) =>
      fact({
        questionId: `q${i}`,
        answeredAt: `2026-12-${String(i + 1).padStart(2, "0")}T10:00:00.000Z`,
      }),
    );
    const ratings = computeSubjectElo(correct);
    expect(ratings.get("mat")?.rating).toBeGreaterThan(1500);
    expect(ratings.get("mat")?.attempts).toBe(10);

    const wrong = computeSubjectElo([
      fact({ isCorrect: false, score: 0 }),
      fact({ context: "pretest", answeredAt: "2026-12-02T10:00:00.000Z" }),
    ]);
    expect(wrong.get("mat")?.rating).toBeLessThan(1500);
    expect(wrong.get("mat")?.attempts).toBe(1);

    // Stronger student => higher expected success on the same item.
    const hard = question({ difficulty: "hard", banca: "ENEM" });
    expect(expectedSuccess(ratings, hard)).toBeGreaterThan(expectedSuccess(new Map(), hard));
  });

  it("mode success bands are ordered friendly -> challenge", () => {
    expect(modeSuccessBand("daily")!.center).toBeGreaterThan(modeSuccessBand("fixation")!.center);
    expect(modeSuccessBand("fixation")!.center).toBeGreaterThan(
      modeSuccessBand("challenge")!.center,
    );
    expect(modeSuccessBand("simulado")).toBeNull();
  });

  it("difficulty-adjusted fraction rewards harder sets", () => {
    expect(difficultyAdjustedFraction(0.6, 1500)).toBeCloseTo(0.6, 5);
    expect(difficultyAdjustedFraction(0.6, 1800)).toBeGreaterThan(0.6);
    expect(difficultyAdjustedFraction(0.6, 1200)).toBeLessThan(0.6);
    expect(difficultyAdjustedFraction(0.6, null)).toBe(0.6);
  });
});

describe("prerequisite remediation", () => {
  it("repeated submodule errors suggest the previous sibling + lesson + easy", () => {
    const facts = [
      fact({ questionId: "x1", topicId: "sub2", isCorrect: false, score: 0 }),
      fact({ questionId: "x2", topicId: "sub2", isCorrect: false, score: 0 }),
      fact({ questionId: "x3", topicId: "sub2", isCorrect: false, score: 0 }),
      fact({ questionId: "x4", topicId: "sub2", isCorrect: true }),
    ];
    const suggestions = prerequisiteRemediation({
      facts,
      topics,
      lessons: [
        {
          id: "l1",
          topicId: "sub1",
          title: "Função afim — intro",
          completedAt: null,
          sortOrder: 0,
        },
      ],
      questions: [question({ id: "easy1", topicId: "sub1", difficulty: "easy" })],
    });
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({
      topicId: "sub2",
      prerequisiteTopicId: "sub1",
      lessonId: "l1",
      easyQuestionIds: ["easy1"],
    });
    // One-off errors never trigger remediation.
    expect(
      prerequisiteRemediation({ facts: facts.slice(0, 1), topics, lessons: [], questions: [] }),
    ).toEqual([]);
  });
});

describe("incidence prioritization", () => {
  it("bank frequency x weakness, official bank only", () => {
    const questions = [
      ...Array.from({ length: 8 }, (_, i) =>
        question({
          id: `off${i}`,
          topicId: "sub1",
          source: "imported",
          banca: "ENEM",
          aiProvider: "expanded-bank",
        }),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        question({
          id: `offb${i}`,
          topicId: "sub2",
          source: "imported",
          banca: "ENEM",
          aiProvider: "expanded-bank",
        }),
      ),
      // Manual/AI questions never count as bank frequency.
      question({ id: "manual1", topicId: "sub2", source: "manual" }),
    ];
    const facts = [
      fact({ questionId: "off0", topicId: "sub1", isCorrect: false, score: 0 }),
      fact({ questionId: "off1", topicId: "sub1", isCorrect: false, score: 0 }),
    ];
    const incidence = topicIncidence({ questions, facts, topics });
    expect(incidence.get("sub1")).toMatchObject({ bankCount: 8, bankTotal: 10, share: 0.8 });
    expect(incidence.get("sub2")?.share).toBe(0.2);
    expect(incidence.get("sub1")!.priority).toBeGreaterThan(incidence.get("sub2")!.priority);
  });
});

describe("AI guardrails", () => {
  it("hint ladder escalates concept -> strategy -> parallel example", () => {
    expect(hintLadderInstruction(1)).toContain("LEVEL 1");
    expect(hintLadderInstruction(2)).toContain("LEVEL 2");
    expect(hintLadderInstruction(3)).toContain("parallel example");
    expect(hintLadderInstruction(99)).toContain("LEVEL 3");
  });

  it("tutor only after an attempt", () => {
    expect(canShowTutor(null)).toBe(false);
    expect(canShowTutor({ isCorrect: false })).toBe(true);
  });

  it("recall omissions list key points absent from the recall", () => {
    const keyPoints = [
      "Função afim tem gráfico de reta",
      "O coeficiente angular indica a inclinação",
      "A raiz é onde o gráfico cruza o eixo x",
    ];
    const omissions = recallOmissions("Lembro que função afim é uma reta no gráfico", keyPoints);
    expect(omissions).toContain("O coeficiente angular indica a inclinação");
    expect(omissions).not.toContain("Função afim tem gráfico de reta");
    expect(recallOmissions("", keyPoints)).toEqual([]);
  });
});
