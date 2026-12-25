import { describe, expect, it, vi } from "vitest";

import {
  FSRS_DEFAULT_PARAMETERS,
  fsrsIntervalDays,
  fsrsNextState,
  fsrsRetrievability,
  initialScheduling,
  previewSchedule,
  scheduleFlashcardFsrs,
  type FlashcardGrade,
  type FlashcardScheduling,
} from "../src/index";

/**
 * ts-fsrs spike parity (docs/TS-FSRS-SPIKE.md): golden values are
 * what the previous in-repo FSRS-5 implementation produced for the
 * same inputs. Delegating the formulas to ts-fsrs 5.4.2 (configured
 * with the 19 FSRS-5 parameters) must reproduce them, so existing
 * cards' stored stability/difficulty keep their meaning and no
 * migration is needed. The single deliberate difference is
 * same-day `hard` (see below).
 */
const close = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 4);

describe("ts-fsrs parity: new card, all grades", () => {
  const expected: Record<FlashcardGrade, { s: number; d: number; interval: number }> = {
    again: { s: 0.40255, d: 7.1949, interval: 1 },
    hard: { s: 1.18385, d: 6.4883, interval: 1 },
    good: { s: 3.173, d: 5.2824, interval: 3 },
    easy: { s: 15.69105, d: 3.2245, interval: 16 },
  };
  for (const grade of ["again", "hard", "good", "easy"] as const) {
    it(`new + ${grade}`, () => {
      const next = fsrsNextState(null, grade, 0);
      close(next.stability, expected[grade].s);
      close(next.difficulty, expected[grade].d);
      expect(fsrsIntervalDays(next.stability, 0.9)).toBe(expected[grade].interval);
    });
  }
});

describe("ts-fsrs parity: review at due / overdue / lapse (s=10, d=5)", () => {
  const state = { stability: 10, difficulty: 5 };
  const cases: [string, FlashcardGrade, number, number, number, number][] = [
    // label, grade, elapsed, stability, difficulty, interval@0.9
    ["at due again (lapse)", "again", 10, 2.1077, 6.607, 2],
    ["at due hard", "hard", 10, 15.3139, 5.7994, 15],
    ["at due good", "good", 10, 32.9543, 4.9918, 33],
    ["at due easy", "easy", 10, 78.6287, 4.1842, 79],
    ["overdue 30d again (lapse)", "again", 30, 2.8561, 6.607, 3],
    ["overdue 30d hard", "hard", 30, 23.3308, 5.7994, 23],
    ["overdue 30d good", "good", 30, 67.5844, 4.9918, 68],
    ["overdue 30d easy", "easy", 30, 182.1659, 4.1842, 182],
    ["early 3d good", "good", 3, 17.415, 4.9918, 17],
  ];
  for (const [label, grade, elapsed, s, d, interval] of cases) {
    it(label, () => {
      const next = fsrsNextState(state, grade, elapsed);
      close(next.stability, s);
      close(next.difficulty, d);
      expect(fsrsIntervalDays(next.stability, 0.9)).toBe(interval);
    });
  }

  it("mature and hard cards", () => {
    close(fsrsNextState({ stability: 100, difficulty: 3 }, "good", 100).stability, 332.5959);
    close(fsrsNextState({ stability: 100, difficulty: 3 }, "again", 100).stability, 6.2993);
    close(fsrsNextState({ stability: 2, difficulty: 9.5 }, "good", 2).stability, 3.3904);
    close(fsrsNextState({ stability: 2, difficulty: 9.5 }, "again", 2).stability, 0.7302);
  });
});

describe("ts-fsrs parity: desired retention variations", () => {
  it("interval(s=10) by retention, and retrievability curve", () => {
    expect(fsrsIntervalDays(10, 0.8)).toBe(24);
    expect(fsrsIntervalDays(10, 0.85)).toBe(16);
    expect(fsrsIntervalDays(10, 0.9)).toBe(10);
    expect(fsrsIntervalDays(10, 0.95)).toBe(5);
    expect(fsrsIntervalDays(3.173, 0.8)).toBe(8);
    expect(fsrsIntervalDays(50, 0.95)).toBe(23);
    close(fsrsRetrievability(10, 10), 0.9);
    close(fsrsRetrievability(30, 10), 0.7661);
    close(fsrsRetrievability(0, 10), 1);
    expect(fsrsRetrievability(5, 0)).toBe(0);
  });
});

describe("ts-fsrs parity: same-day reviews", () => {
  const state = { stability: 10, difficulty: 5 };
  it("again/good/easy match the previous implementation", () => {
    close(fsrsNextState(state, "again", 0).stability, 5.0103);
    close(fsrsNextState(state, "good", 0).stability, 14.0777);
    close(fsrsNextState(state, "easy", 0).stability, 23.5975);
  });

  it("hard no longer loses stability same-day (deliberate, interval unchanged)", () => {
    // Previous in-repo formula: 10 -> 8.3984. ts-fsrs floors the
    // short-term multiplier at 1 for hard-or-better.
    const next = fsrsNextState(state, "hard", 0);
    close(next.stability, 10);
    close(next.difficulty, 5.7994);
    expect(fsrsIntervalDays(next.stability, 0.9)).toBe(10);
  });

  it("10-minute relearning pass after again", () => {
    const lapsed = { stability: 0.40255, difficulty: 7.1949 };
    close(fsrsNextState(lapsed, "good", 10 / 1440).stability, 0.5667);
    close(fsrsNextState(lapsed, "easy", 10 / 1440).stability, 0.9499);
    // hard: previously 0.3381, now stability is kept; interval 1d either way.
    const hard = fsrsNextState(lapsed, "hard", 10 / 1440);
    close(hard.stability, 0.40255);
    expect(fsrsIntervalDays(hard.stability, 0.9)).toBe(1);
  });
});

describe("ts-fsrs parity: sequence replay (migration/optimizer path)", () => {
  it("good, good, hard, lapse, 10min good, good, easy", () => {
    const sequence: [FlashcardGrade, number, number, number][] = [
      // grade, elapsed, stability, interval@0.9
      ["good", 0, 3.173, 3],
      ["good", 3, 10.7389, 11],
      ["hard", 10, 15.8033, 16],
      ["again", 17, 2.6459, 3],
      ["good", 10 / 1440, 3.7248, 4],
      ["good", 1, 5.4552, 5],
      ["easy", 9, 44.3198, 44],
    ];
    let state: { stability: number; difficulty: number } | null = null;
    for (const [grade, elapsed, s, interval] of sequence) {
      state = fsrsNextState(state, grade, elapsed);
      close(state.stability, s);
      expect(fsrsIntervalDays(state.stability, 0.9)).toBe(interval);
    }
  });
});

describe("ts-fsrs adoption: stored-state and parameter safety", () => {
  const card = (over: Partial<FlashcardScheduling> = {}): FlashcardScheduling => ({
    ...initialScheduling(new Date("2026-12-01T10:00:00.000Z")),
    ...over,
  });

  it("existing FSRS card schedules from stored s/d with no migration", () => {
    const existing = card({
      state: "review",
      dueAt: "2026-12-22T10:00:00.000Z",
      intervalDays: 10,
      repetitions: 4,
      lastReviewedAt: "2026-12-12T10:00:00.000Z",
      stability: 10,
      difficultyState: 5,
    });
    const good = scheduleFlashcardFsrs(existing, "good", new Date("2026-12-22T10:00:00.000Z"), 0.9);
    close(good.scheduling.stability ?? 0, 32.9543);
    expect(good.scheduling.intervalDays).toBe(33);
    expect(good.scheduling.dueAt).toBe("2027-01-24T10:00:00.000Z");
    const previews = previewSchedule(existing, new Date("2026-12-22T10:00:00.000Z"), {
      algorithm: "fsrs",
      retention: 0.9,
    });
    expect(previews.again.scheduling.state).toBe("relearning");
    expect(previews.again.scheduling.intervalDays).toBe(0);
    expect(previews.easy.scheduling.intervalDays).toBe(79);
  });

  it("legacy/imported out-of-box state stays schedulable instead of throwing", () => {
    // ts-fsrs throws on stability < 0.001 or difficulty < 1 raw.
    const tiny = fsrsNextState({ stability: 0.0005, difficulty: 0.5 }, "good", 5);
    expect(Number.isFinite(tiny.stability)).toBe(true);
    expect(tiny.difficulty).toBeGreaterThanOrEqual(1);
    const huge = fsrsNextState({ stability: 40_000, difficulty: 5 }, "good", 10);
    expect(huge.stability).toBeLessThanOrEqual(36_500);
  });

  it("fitted 19-parameter vectors still work; extreme values are clipped to FSRS bounds", () => {
    const fitted = FSRS_DEFAULT_PARAMETERS.map((value, index) => (index < 4 ? value * 1.2 : value));
    close(fsrsNextState(null, "good", 0, fitted).stability, 3.8076);
    close(fsrsNextState({ stability: 10, difficulty: 5 }, "good", 10, fitted).stability, 32.9543);
    const extreme = [...FSRS_DEFAULT_PARAMETERS];
    extreme[3] = 500; // valid per goStudy's 0..100 gate? no: >100 falls back to defaults
    close(fsrsNextState(null, "easy", 0, extreme).stability, 15.69105);
    const withinGate = [...FSRS_DEFAULT_PARAMETERS];
    withinGate[3] = 100; // upstream INIT_S_MAX clips initial stability at 100
    close(fsrsNextState(null, "easy", 0, withinGate).stability, 100);
  });

  it("does not log the upstream parameter-migration notice", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    try {
      const fresh = [...FSRS_DEFAULT_PARAMETERS];
      fsrsNextState({ stability: 10, difficulty: 5 }, "good", 10, fresh);
      expect(debug).not.toHaveBeenCalled();
    } finally {
      debug.mockRestore();
    }
  });
});
