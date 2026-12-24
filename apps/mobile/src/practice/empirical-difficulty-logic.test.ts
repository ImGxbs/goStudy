import { describe, expect, it } from "vitest";

import {
  applyEmpiricalDifficulty,
  empiricalDifficulty,
  empiricalDifficultyByQuestion,
  type EmpiricalAttemptFact,
} from "./empirical-difficulty-logic";
import { drawFixation, FIXATION_QUOTA, type PoolQuestion } from "./practice-logic";

const fact = (
  questionId: string,
  isCorrect: boolean,
  extra: Partial<EmpiricalAttemptFact> = {},
): EmpiricalAttemptFact => ({
  questionId,
  isCorrect,
  score: isCorrect ? 1 : 0,
  hintLevel: 0,
  context: "practice",
  ...extra,
});

describe("empirical local difficulty re-tiering", () => {
  it("never-attempted questions keep the stored tier (ENEM medium prior)", () => {
    expect(empiricalDifficulty("medium", [])).toMatchObject({
      difficulty: "medium",
      attempts: 0,
      retiered: false,
    });
    expect(empiricalDifficulty("easy", []).difficulty).toBe("easy");
    expect(empiricalDifficulty("hard", []).difficulty).toBe("hard");
  });

  it("one attempt never flips a tier; consistent evidence does", () => {
    // ENEM-style stored medium: 1 correct/wrong stays medium,
    // 2 correct -> easy for this student, 2 wrong -> hard.
    expect(empiricalDifficulty("medium", [fact("q", true)]).difficulty).toBe("medium");
    expect(empiricalDifficulty("medium", [fact("q", false)]).difficulty).toBe("medium");
    expect(empiricalDifficulty("medium", [fact("q", true), fact("q", true)])).toMatchObject({
      difficulty: "easy",
      retiered: true,
      attempts: 2,
    });
    expect(empiricalDifficulty("medium", [fact("q", false), fact("q", false)])).toMatchObject({
      difficulty: "hard",
      retiered: true,
    });
    // Extracted vestibulinho stored easy: repeated misses demote it.
    expect(empiricalDifficulty("easy", [fact("q", false), fact("q", false)]).difficulty).toBe(
      "medium",
    );
    expect(
      empiricalDifficulty("easy", [fact("q", false), fact("q", false), fact("q", false)])
        .difficulty,
    ).toBe("hard");
    // Stored hard answered correctly twice becomes medium.
    expect(empiricalDifficulty("hard", [fact("q", true), fact("q", true)]).difficulty).toBe(
      "medium",
    );
  });

  it("hinted/repaired correct is half credit; pretest/deleted/ungraded excluded", () => {
    const repaired = empiricalDifficulty("medium", [
      fact("q", false),
      fact("q", true, { hintLevel: 1 }),
    ]);
    expect(repaired.difficulty).toBe("medium");
    expect(repaired.attempts).toBe(2);
    const ignored = empiricalDifficulty("medium", [
      fact("q", false, { context: "pretest" }),
      fact("q", false, { deletedAt: "2026-12-24T00:00:00.000Z" }),
      { questionId: "q", isCorrect: null, score: null },
    ]);
    expect(ignored).toMatchObject({ difficulty: "medium", attempts: 0, retiered: false });
  });

  it("Fixação quota uses empirical tiers: ENEM pool stops being all-medium", () => {
    // 14 ENEM-style questions, all stored medium. Attempts re-tier
    // 6 easy (2 correct each), 2 hard (2 wrong each), 6 stay medium.
    const pool: PoolQuestion[] = Array.from({ length: 14 }, (_, i) => ({
      id: `enem-${i}`,
      subjectId: "mat",
      topicId: null,
      difficulty: "medium",
      aiProvider: "enem",
      prompt: `Questão ENEM sintética número ${i} sobre funções e gráficos distintos ${i}`,
    }));
    const attempts: EmpiricalAttemptFact[] = [];
    for (let i = 0; i < 6; i++) attempts.push(fact(`enem-${i}`, true), fact(`enem-${i}`, true));
    for (let i = 6; i < 8; i++) attempts.push(fact(`enem-${i}`, false), fact(`enem-${i}`, false));
    const empirical = empiricalDifficultyByQuestion(pool, attempts);
    expect([...empirical.values()].filter((r) => r.difficulty === "easy")).toHaveLength(6);
    expect([...empirical.values()].filter((r) => r.difficulty === "hard")).toHaveLength(2);

    const retiered = applyEmpiricalDifficulty(pool, empirical);
    // Stored tier preserved for honest labeling; untouched pass through.
    expect(retiered[0]).toMatchObject({ difficulty: "easy", storedDifficulty: "medium" });
    expect(retiered[10]?.difficulty).toBe("medium");

    const drawn = drawFixation(retiered, "mat", "empirical-seed");
    expect(drawn).toHaveLength(10);
    const counts = { easy: 0, medium: 0, hard: 0 };
    for (const q of drawn) counts[q.difficulty] += 1;
    expect(counts).toEqual(FIXATION_QUOTA);
    // Easy->hard ladder, exactly one hard, last.
    expect(drawn[drawn.length - 1]?.difficulty).toBe("hard");
  });
});
