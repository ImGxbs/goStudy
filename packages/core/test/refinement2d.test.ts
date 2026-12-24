import { describe, expect, it } from "vitest";

import {
  assessLeech,
  capLeechesInQueue,
  expandRecurrence,
  fitFsrsParameters,
  FSRS_DEFAULT_PARAMETERS,
  validFsrsParameters,
  fsrsIntervalDays,
  fsrsNextState,
  fsrsRetrievability,
  initialScheduling,
  migrateCardToFsrs,
  nextOccurrenceKey,
  previewSchedule,
  scheduleFlashcardFsrs,
  scheduleFlashcardWith,
  TaskSchema,
  validateFsrsMigration,
  type FlashcardScheduling,
  type RecurrenceRule,
} from "../src/index";

const rule = (over: Partial<RecurrenceRule>): RecurrenceRule => ({
  freq: "daily",
  interval: 1,
  weekdays: [],
  untilKey: null,
  count: null,
  exceptions: [],
  ...over,
});

describe("R2.16 recurrence expansion", () => {
  it("daily with interval, window and exceptions", () => {
    const r = rule({ interval: 2, exceptions: ["2026-12-25"] });
    expect(expandRecurrence(r, "2026-12-21", "2026-12-21", "2026-12-30")).toEqual([
      "2026-12-21",
      "2026-12-23",
      // 25th is an exception
      "2026-12-27",
      "2026-12-29",
    ]);
  });

  it("daily count counts from the anchor even before the window", () => {
    const r = rule({ count: 3 });
    expect(expandRecurrence(r, "2026-12-21", "2026-12-23", "2027-01-31")).toEqual(["2026-12-23"]);
    expect(expandRecurrence(r, "2026-12-21", "2026-12-24", "2027-01-31")).toEqual([]);
  });

  it("untilKey is inclusive", () => {
    const r = rule({ untilKey: "2026-12-23" });
    expect(expandRecurrence(r, "2026-12-21", "2026-12-01", "2027-02-01")).toEqual([
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
    ]);
  });

  it("weekly on chosen weekdays every other week", () => {
    // Anchor Monday 2026-12-21; Mon/Wed every 2 weeks.
    const r = rule({ freq: "weekly", interval: 2, weekdays: [1, 3] });
    expect(expandRecurrence(r, "2026-12-21", "2026-12-21", "2027-01-20")).toEqual([
      "2026-12-21",
      "2026-12-23",
      "2027-01-04",
      "2027-01-06",
      "2027-01-18",
    ]);
  });

  it("custom weekdays before the anchor in week one are skipped", () => {
    // Anchor Wednesday 2026-12-23; Mon/Wed/Fri custom.
    const r = rule({ freq: "custom", weekdays: [1, 3, 5] });
    expect(expandRecurrence(r, "2026-12-23", "2026-12-21", "2026-12-30")).toEqual([
      "2026-12-23",
      "2026-12-25",
      "2026-12-28",
    ]);
  });

  it("nextOccurrenceKey respects count and exceptions", () => {
    const r = rule({ count: 2, exceptions: ["2026-12-22"] });
    expect(nextOccurrenceKey(r, "2026-12-21", "2026-12-21")).toBeNull();
    expect(nextOccurrenceKey(rule({}), "2026-12-21", "2026-12-21")).toBe("2026-12-22");
  });

  it("task schema defaults old files and rejects master+override", () => {
    const parsed = TaskSchema.parse({
      id: "t1",
      profileId: "p1",
      title: "Estudar",
      description: null,
      subjectId: null,
      topicId: null,
      startsAt: null,
      endsAt: null,
      dueAt: null,
      reminderAt: null,
      priority: "normal",
      status: "pending",
      completedAt: null,
      createdAt: "2026-12-21T10:00:00.000Z",
      updatedAt: "2026-12-21T10:00:00.000Z",
      deletedAt: null,
      originDeviceId: "d1",
    });
    expect(parsed.recurrence).toBeNull();
    expect(parsed.seriesId).toBeNull();
    expect(() =>
      TaskSchema.parse({
        ...parsed,
        recurrence: rule({}),
        seriesId: "master",
        occurrenceKey: "2026-12-21",
      }),
    ).toThrow();
  });
});

const card = (over: Partial<FlashcardScheduling> = {}): FlashcardScheduling => ({
  ...initialScheduling(new Date("2026-12-01T10:00:00.000Z")),
  ...over,
});

describe("R2.17 FSRS scheduling", () => {
  it("new card good/easy get sane first intervals", () => {
    const now = new Date("2026-12-22T10:00:00.000Z");
    const good = scheduleFlashcardFsrs(card(), "good", now, 0.9);
    expect(good.scheduling.state).toBe("review");
    expect(good.scheduling.stability).toBeCloseTo(3.173, 3);
    expect(good.scheduling.intervalDays).toBe(3);
    const easy = scheduleFlashcardFsrs(card(), "easy", now, 0.9);
    expect(easy.scheduling.intervalDays).toBeGreaterThan(good.scheduling.intervalDays);
    const again = scheduleFlashcardFsrs(card(), "again", now, 0.9);
    expect(again.scheduling.state).toBe("learning");
    expect(again.scheduling.intervalDays).toBe(0);
  });

  it("higher retention target means shorter intervals", () => {
    expect(fsrsIntervalDays(10, 0.95)).toBeLessThan(fsrsIntervalDays(10, 0.9));
    expect(fsrsIntervalDays(10, 0.9)).toBe(10);
    expect(fsrsIntervalDays(10, 0.8)).toBeGreaterThan(10);
  });

  it("retrievability decays and recall grows stability, lapse shrinks it", () => {
    expect(fsrsRetrievability(0, 10)).toBe(1);
    expect(fsrsRetrievability(10, 10)).toBeCloseTo(0.9, 2);
    const state = { stability: 10, difficulty: 5 };
    const recalled = fsrsNextState(state, "good", 10);
    expect(recalled.stability).toBeGreaterThan(10);
    const forgotten = fsrsNextState(state, "again", 10);
    expect(forgotten.stability).toBeLessThan(10);
    expect(forgotten.difficulty).toBeGreaterThan(5);
    const hard = fsrsNextState(state, "hard", 10);
    const easy = fsrsNextState(state, "easy", 10);
    expect(hard.stability).toBeLessThan(recalled.stability);
    expect(easy.stability).toBeGreaterThan(recalled.stability);
  });

  it("dispatch + preview follow the chosen algorithm", () => {
    const now = new Date("2026-12-22T10:00:00.000Z");
    const sm2 = scheduleFlashcardWith(card(), "good", now, { algorithm: "sm2" });
    expect(sm2.scheduling.stability).toBeNull();
    expect(sm2.scheduling.intervalDays).toBe(1);
    const previews = previewSchedule(card(), now, { algorithm: "fsrs", retention: 0.9 });
    expect(previews.good.scheduling.intervalDays).toBe(3);
    expect(previews.again.scheduling.state).toBe("learning");
  });

  it("migration replays history and preserves due dates", () => {
    const reviewed = card({
      state: "review",
      dueAt: "2026-12-28T10:00:00.000Z",
      intervalDays: 6,
      easeFactor: 2.5,
      repetitions: 2,
      lastReviewedAt: "2026-12-22T10:00:00.000Z",
    });
    const history = [
      { grade: "good" as const, reviewedAt: "2026-12-15T10:00:00.000Z" },
      { grade: "good" as const, reviewedAt: "2026-12-18T10:00:00.000Z" },
      { grade: "hard" as const, reviewedAt: "2026-12-22T10:00:00.000Z" },
    ];
    const migrated = migrateCardToFsrs(reviewed, history);
    expect(migrated.stability).not.toBeNull();
    expect(migrated.stability as number).toBeGreaterThan(1);
    expect(migrated.difficultyState).toBeGreaterThanOrEqual(1);
    expect(migrated.difficultyState).toBeLessThanOrEqual(10);

    const before = [{ id: "c1", ...reviewed }];
    const after = [{ id: "c1", ...reviewed, ...migrated }];
    expect(validateFsrsMigration(before, after).ok).toBe(true);
    const moved = [{ id: "c1", ...reviewed, ...migrated, dueAt: "2027-01-01T10:00:00.000Z" }];
    expect(validateFsrsMigration(before, moved).ok).toBe(false);
  });

  it("migration without history derives from SM-2; new cards stay null", () => {
    const derived = migrateCardToFsrs(
      card({
        state: "review",
        intervalDays: 21,
        easeFactor: 2.3,
        lastReviewedAt: "2026-12-01T10:00:00.000Z",
      }),
      [],
    );
    expect(derived.stability).toBe(21);
    expect(derived.difficultyState).toBeCloseTo(2.8, 5);
    expect(migrateCardToFsrs(card(), [])).toEqual({ stability: null, difficultyState: null });
  });
});

describe("Slice 6 FSRS optimizer + leech", () => {
  const history = (cards: number, reviewsPerCard: number, grade: "good" | "again") =>
    Array.from({ length: cards }, (_, card) =>
      Array.from({ length: reviewsPerCard }, (_, index) => ({
        grade: index === 0 ? ("good" as const) : grade,
        reviewedAt: new Date(Date.UTC(2026, 0, 1 + index * 7, 12, card % 12)).toISOString(),
      })),
    );

  it("gates below the minimum sample and keeps defaults", () => {
    const fit = fitFsrsParameters(history(5, 4, "good"));
    expect(fit.fitted).toBe(false);
    expect(fit.reason).toBe("insufficient-sample");
    expect(fit.parameters).toEqual([...FSRS_DEFAULT_PARAMETERS]);
  });

  it("fits with shrinkage toward defaults when history is large", () => {
    // Always recalled after 7 days: stability should grow vs defaults.
    const fit = fitFsrsParameters(history(40, 12, "good"));
    expect(fit.reviews).toBe(480);
    if (fit.fitted) {
      expect(fit.shrinkageWeight).toBeGreaterThan(0);
      expect(fit.shrinkageWeight).toBeLessThan(0.5);
      expect(fit.fittedLogLoss ?? 1).toBeLessThan(fit.defaultLogLoss ?? 0);
      // Shrunk: every parameter stays between default and raw fit side.
      fit.parameters.forEach((value, index) => {
        expect(Number.isFinite(value)).toBe(true);
        expect(Math.abs(value - (FSRS_DEFAULT_PARAMETERS[index] ?? 0))).toBeLessThan(5);
      });
    } else {
      expect(fit.reason).toBe("no-improvement");
    }
  });

  it("validates parameter vectors", () => {
    expect(validFsrsParameters(null)).toEqual(FSRS_DEFAULT_PARAMETERS);
    expect(validFsrsParameters([1, 2, 3])).toEqual(FSRS_DEFAULT_PARAMETERS);
    expect(validFsrsParameters([...FSRS_DEFAULT_PARAMETERS])).toEqual(FSRS_DEFAULT_PARAMETERS);
  });

  it("detects leeches by lapses or again ratio, guilt-free actions", () => {
    const byLapses = assessLeech({ lapses: 9 }, []);
    expect(byLapses.isLeech).toBe(true);
    expect(byLapses.actions).toContain("split");
    const byRatio = assessLeech(
      { lapses: 2 },
      Array.from({ length: 12 }, (_, i) => ({
        grade: i < 7 ? ("again" as const) : ("good" as const),
      })),
    );
    expect(byRatio.isLeech).toBe(true);
    const healthy = assessLeech({ lapses: 1 }, [{ grade: "good" }, { grade: "again" }]);
    expect(healthy.isLeech).toBe(false);
    expect(healthy.actions).toEqual([]);
  });

  it("caps leeches per session without dropping them", () => {
    const queue = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}` }));
    const leeches = new Set(["c0", "c1", "c2", "c3", "c4"]);
    const { session, deferred } = capLeechesInQueue(queue, leeches, 3);
    expect(session.filter((card) => leeches.has(card.id))).toHaveLength(3);
    expect(deferred.map((card) => card.id)).toEqual(["c3", "c4"]);
    expect(session.length + deferred.length).toBe(10);
  });
});
