import { describe, expect, it } from "vitest";

import {
  accuracyGroups,
  achievements,
  computeXp,
  evolutionBuckets,
  examTrend,
  levelState,
  moduleCoverage,
  overallAccuracy,
  performancePeriod,
  rankAccuracyGroups,
  subjectReading,
  pickRecommendation,
  recommendations,
  retentionStats,
  studyStreak,
  syncAchievements,
  weakPoints,
  xpForLevel,
  type AttemptFact8,
  type PerformanceFacts,
} from "./performance-logic";

const NOW = new Date("2026-12-22T15:00:00.000Z");
const TZ = "America/Sao_Paulo";

function attempt(partial: Partial<AttemptFact8>): AttemptFact8 {
  return {
    answeredAt: "2026-12-22T12:00:00.000Z",
    isCorrect: true,
    score: 1,
    subjectId: "math",
    moduleId: "algebra",
    difficulty: "medium",
    origin: "FUVEST",
    ...partial,
  };
}

function facts(partial: Partial<PerformanceFacts> = {}): PerformanceFacts {
  return {
    attempts: [],
    exams: [],
    reviews: [],
    sessions: [],
    lessons: [],
    dailyCompletedKeys: [],
    modules: [],
    ...partial,
  };
}

describe("accuracy groupings", () => {
  it("groups by subject with graded-only accuracy and skips null keys", () => {
    const groups = accuracyGroups(
      [
        attempt({}),
        attempt({ isCorrect: false, score: 0 }),
        attempt({ subjectId: "bio", isCorrect: null, score: null }),
        attempt({ subjectId: null }),
      ],
      (a) => a.subjectId,
    );
    expect(groups).toHaveLength(2);
    const math = groups.find((g) => g.key === "math");
    expect(math).toMatchObject({ answered: 2, graded: 2, correct: 1, accuracy: 0.5 });
    const bio = groups.find((g) => g.key === "bio");
    expect(bio?.accuracy).toBeNull();
  });

  it("overall accuracy is honest on empty data", () => {
    expect(overallAccuracy([])).toMatchObject({ answered: 0, accuracy: null });
  });
});

describe("evolution buckets", () => {
  it("covers the full 7-day window with honest zero buckets", () => {
    const buckets = evolutionBuckets(
      {
        attempts: [
          attempt({}),
          attempt({ answeredAt: "2026-12-16T12:00:00.000Z", isCorrect: false, score: 0 }),
        ],
        sessions: [
          {
            startedAt: "2026-12-22T12:00:00.000Z",
            durationSeconds: 3600,
            kind: "pomodoro",
            subjectId: null,
          },
        ],
      },
      7,
      NOW,
      TZ,
    );
    expect(buckets).toHaveLength(7);
    expect(buckets[6]).toMatchObject({ answered: 1, accuracy: 1, studyMinutes: 60 });
    expect(buckets[0]).toMatchObject({ answered: 1, accuracy: 0 });
    expect(buckets[3]).toMatchObject({ answered: 0, accuracy: null, studyMinutes: 0 });
  });

  it("buckets 30 and 90 days into chart-sized windows", () => {
    expect(evolutionBuckets(facts(), 30, NOW, TZ)).toHaveLength(10);
    expect(evolutionBuckets(facts(), 90, NOW, TZ)).toHaveLength(13);
  });
});

describe("weak points", () => {
  it("ranks by error rate weighted by volume; low evidence last", () => {
    const attempts: AttemptFact8[] = [
      // math: 2/10 correct, strong evidence
      ...Array.from({ length: 10 }, (_, i) => attempt({ isCorrect: i < 2, score: i < 2 ? 1 : 0 })),
      // bio: 0/2 correct, low evidence
      ...Array.from({ length: 2 }, () =>
        attempt({ subjectId: "bio", moduleId: "cells", isCorrect: false, score: 0 }),
      ),
      // hist: 9/10, not weak
      ...Array.from({ length: 10 }, (_, i) =>
        attempt({ subjectId: "hist", moduleId: "ww2", isCorrect: i < 9, score: i < 9 ? 1 : 0 }),
      ),
    ];
    const points = weakPoints(attempts, "subject", NOW);
    expect(points.map((p) => p.key)).toEqual(["math", "bio"]);
    expect(points[0]?.lowEvidence).toBe(false);
    expect(points[1]?.lowEvidence).toBe(true);
  });

  it("reports improvement versus the previous period", () => {
    const attempts: AttemptFact8[] = [
      // previous 14d window: 0/4
      ...Array.from({ length: 4 }, () =>
        attempt({ answeredAt: "2026-12-01T12:00:00.000Z", isCorrect: false, score: 0 }),
      ),
      // last 14d: 3/4
      ...Array.from({ length: 4 }, (_, i) =>
        attempt({ answeredAt: "2026-12-20T12:00:00.000Z", isCorrect: i < 3, score: i < 3 ? 1 : 0 }),
      ),
    ];
    const [point] = weakPoints(attempts, "subject", NOW);
    expect(point?.improvement).toBeCloseTo(0.75);
  });
});

describe("Desempenho A+ period summary", () => {
  it("period numbers only count attempts inside the window; trend needs evidence on both sides", () => {
    const attempts: AttemptFact8[] = [
      // Previous 30d window (before 2026-11-22): 2/10 correct.
      ...Array.from({ length: 10 }, (_, i) =>
        attempt({
          answeredAt: "2026-11-10T12:00:00.000Z",
          isCorrect: i < 2,
          score: i < 2 ? 1 : 0,
        }),
      ),
      // Current 30d window: 8/10 correct.
      ...Array.from({ length: 10 }, (_, i) => attempt({ isCorrect: i < 8, score: i < 8 ? 1 : 0 })),
      // Outside both windows: never counted.
      attempt({ answeredAt: "2026-01-10T12:00:00.000Z", isCorrect: false, score: 0 }),
    ];
    const period = performancePeriod(attempts, NOW, 30, {
      exams: [
        {
          finishedAt: "2026-12-20T12:00:00.000Z",
          score: 0.7,
          correctCount: 7,
          totalQuestions: 10,
          name: "Simulado",
        },
        {
          finishedAt: "2026-10-01T12:00:00.000Z",
          score: 0.4,
          correctCount: 4,
          totalQuestions: 10,
          name: "Antigo",
        },
      ],
      reviews: [
        { reviewedAt: "2026-12-21T12:00:00.000Z", grade: "good" },
        { reviewedAt: "2026-10-01T12:00:00.000Z", grade: "again" },
      ],
    });
    expect(period.examTrend).toMatchObject({ finished: 1, averageScore: 0.7 });
    expect(period.retention).toMatchObject({ reviews: 1, retention: 1 });
    expect(period.overall).toMatchObject({ answered: 10, correct: 8, accuracy: 0.8 });
    expect(period.trend).toBeCloseTo(0.6);
    expect(period.bySubject[0]).toMatchObject({ key: "math", answered: 10 });

    // 7d window has current answers but no previous-window evidence.
    const week = performancePeriod(attempts, NOW, 7);
    expect(week.overall.answered).toBe(10);
    expect(week.trend).toBeNull();
  });

  it("ranking keeps low-evidence groups out; reading names strongest/weakest only with evidence", () => {
    const attempts: AttemptFact8[] = [
      ...Array.from({ length: 10 }, (_, i) =>
        attempt({ subjectId: "port", moduleId: "interp", isCorrect: i < 9, score: i < 9 ? 1 : 0 }),
      ),
      ...Array.from({ length: 10 }, (_, i) => attempt({ isCorrect: i < 4, score: i < 4 ? 1 : 0 })),
      ...Array.from({ length: 3 }, () =>
        attempt({ subjectId: "bio", moduleId: "cells", isCorrect: false, score: 0 }),
      ),
    ];
    const period = performancePeriod(attempts, NOW, 30, {
      exams: [
        {
          finishedAt: "2026-12-20T12:00:00.000Z",
          score: 0.7,
          correctCount: 7,
          totalQuestions: 10,
          name: "Simulado",
        },
        {
          finishedAt: "2026-10-01T12:00:00.000Z",
          score: 0.4,
          correctCount: 4,
          totalQuestions: 10,
          name: "Antigo",
        },
      ],
      reviews: [
        { reviewedAt: "2026-12-21T12:00:00.000Z", grade: "good" },
        { reviewedAt: "2026-10-01T12:00:00.000Z", grade: "again" },
      ],
    });
    expect(period.examTrend).toMatchObject({ finished: 1, averageScore: 0.7 });
    expect(period.retention).toMatchObject({ reviews: 1, retention: 1 });
    const { ranked, lowEvidence } = rankAccuracyGroups(period.bySubject, NOW);
    expect(ranked.map((group) => group.key)).toEqual(["math", "port"]);
    expect(lowEvidence.map((group) => group.key)).toEqual(["bio"]);
    const reading = subjectReading(period.bySubject);
    expect(reading.strongest?.key).toBe("port");
    expect(reading.weakest?.key).toBe("math");
    expect(subjectReading([])).toEqual({ strongest: null, weakest: null });
  });

  it("module coverage counts started/completed honestly", () => {
    expect(
      moduleCoverage([
        { lessonsTotal: 8, lessonsCompleted: 8 },
        { lessonsTotal: 5, lessonsCompleted: 2 },
        { lessonsTotal: 4, lessonsCompleted: 0 },
        { lessonsTotal: 0, lessonsCompleted: 0 },
      ]),
    ).toEqual({ total: 3, started: 2, completed: 1, inProgress: 1, notStarted: 1 });
  });
});

describe("recommendations", () => {
  it("prioritizes daily, due flashcards, then weakest subject", () => {
    const list = recommendations({
      dailyDoneToday: false,
      dueFlashcards: 12,
      subjects: 3,
      questionsAnswered: 40,
      weakestSubject: {
        key: "math",
        kind: "subject",
        answered: 20,
        accuracy: 0.4,
        score: 1,
        improvement: null,
        lowEvidence: false,
      },
      weakestModule: null,
      unfinishedModuleId: null,
    });
    expect(list.map((r) => r.action)).toEqual([
      "daily",
      "flashcards",
      "fixation",
      "exam",
      "review",
    ]);
    expect(list[2]).toMatchObject({ targetId: "math", accuracy: 0.4, count: 20 });
  });

  it("empty profile recommends the catalog only", () => {
    const list = recommendations({
      dailyDoneToday: false,
      dueFlashcards: 0,
      subjects: 0,
      questionsAnswered: 0,
      weakestSubject: null,
      weakestModule: null,
      unfinishedModuleId: null,
    });
    expect(list).toHaveLength(1);
    expect(list[0]?.action).toBe("catalog");
  });

  it("featured pick rotates with the top in every other slot", () => {
    const list = recommendations({
      dailyDoneToday: false,
      dueFlashcards: 5,
      subjects: 2,
      questionsAnswered: 0,
      weakestSubject: null,
      weakestModule: null,
      unfinishedModuleId: null,
    });
    const picks = [1, 2, 3, 4].map((launch) => pickRecommendation(list, launch)?.action);
    expect(picks).toEqual(["flashcards", "daily", "review", "daily"]);
  });
});

describe("XP and levels", () => {
  it("derives XP deterministically from records, each counted once", () => {
    const xp = computeXp(
      facts({
        attempts: [attempt({}), attempt({ isCorrect: false, score: 0 })],
        lessons: [
          { completedAt: "2026-12-22T10:00:00.000Z", subjectId: "math", moduleId: "algebra" },
        ],
        reviews: [
          { reviewedAt: "2026-12-22T10:00:00.000Z", grade: "good" },
          { reviewedAt: "2026-12-22T10:05:00.000Z", grade: "again" },
        ],
        sessions: [
          {
            startedAt: "2026-12-22T09:00:00.000Z",
            durationSeconds: 1500,
            kind: "pomodoro",
            subjectId: null,
          },
        ],
        exams: [
          {
            finishedAt: "2026-12-21T10:00:00.000Z",
            score: 0.8,
            correctCount: 32,
            totalQuestions: 40,
            name: "Simulado",
          },
          { finishedAt: null, score: null, correctCount: null, totalQuestions: 40, name: "Aberto" },
        ],
        dailyCompletedKeys: ["2026-12-22", "2026-12-22"],
      }),
    );
    expect(xp.fromAnswers).toBe(12);
    expect(xp.fromLessons).toBe(15);
    expect(xp.fromReviews).toBe(4);
    expect(xp.fromSessions).toBe(5);
    expect(xp.fromExams).toBe(90);
    expect(xp.fromDaily).toBe(25);
    expect(xp.total).toBe(151);
  });

  it("levels follow triangular thresholds with progress", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(300);
    expect(levelState(0)).toMatchObject({ level: 1, progress: 0 });
    expect(levelState(150)).toMatchObject({ level: 2, xpInLevel: 50, xpForNextLevel: 200 });
    expect(levelState(300).level).toBe(3);
  });
});

describe("study streak with weekly freeze", () => {
  it("counts consecutive days and stays alive before today's study", () => {
    const days = new Set(["2026-12-20", "2026-12-21"]);
    expect(studyStreak(days, "2026-12-22")).toMatchObject({ current: 2, activeToday: false });
    days.add("2026-12-22");
    expect(studyStreak(days, "2026-12-22")).toMatchObject({ current: 3, activeToday: true });
  });

  it("one missed day per week is frozen, the second breaks", () => {
    // Mon 2026-12-14 .. Sun 2026-12-20 week; miss Wed only.
    const frozen = new Set([
      "2026-12-14",
      "2026-12-15",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    const state = studyStreak(frozen, "2026-12-20");
    expect(state.current).toBe(6);
    expect(state.freezesUsed).toBe(1);
    // Miss Wed and Fri in the same week: the freeze bridges Fri, but
    // Wed is a second miss in that week, so the streak stops at Thu.
    const broken = new Set(["2026-12-14", "2026-12-15", "2026-12-17", "2026-12-19", "2026-12-20"]);
    expect(studyStreak(broken, "2026-12-20").current).toBe(3);
  });

  it("empty history is a zero streak, longest tracked", () => {
    expect(studyStreak(new Set(), "2026-12-22")).toMatchObject({ current: 0, longest: 0 });
    const days = new Set(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-22"]);
    expect(studyStreak(days, "2026-12-22")).toMatchObject({ current: 1, longest: 3 });
  });
});

describe("achievements", () => {
  it("unlocks from real milestones with progress", () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      attempt({ isCorrect: i < 85, score: i < 85 ? 1 : 0 }),
    );
    const states = achievements(
      facts({
        attempts: many,
        exams: [
          {
            finishedAt: "2026-12-21T10:00:00.000Z",
            score: 0.85,
            correctCount: 34,
            totalQuestions: 40,
            name: "S",
          },
        ],
        modules: [{ moduleId: "algebra", subjectId: "math", lessonsTotal: 4, lessonsCompleted: 4 }],
      }),
      { current: 7, longest: 7, activeToday: true, freezesUsed: 0 },
      levelState(1000),
    );
    const byId = new Map(states.map((s) => [s.id, s]));
    expect(byId.get("questions-100")?.unlocked).toBe(true);
    expect(byId.get("accuracy-80")?.unlocked).toBe(true);
    expect(byId.get("exam-80")?.unlocked).toBe(true);
    expect(byId.get("streak-7")?.unlocked).toBe(true);
    expect(byId.get("module-completed")?.unlocked).toBe(true);
    expect(byId.get("questions-500")).toMatchObject({
      unlocked: false,
      progress: 100,
      target: 500,
    });
  });

  it("sync celebrates only newly unlocked and never revokes", () => {
    const states = achievements(
      facts({ attempts: [attempt({})] }),
      { current: 1, longest: 1, activeToday: true, freezesUsed: 0 },
      levelState(10),
    );
    const first = syncAchievements(states, {}, "2026-12-22T12:00:00.000Z");
    expect(first.newlyUnlocked).toContain("first-question");
    const second = syncAchievements(states, first.merged, "2026-12-23T12:00:00.000Z");
    expect(second.newlyUnlocked).toEqual([]);
    expect(second.merged["first-question"]).toBe("2026-12-22T12:00:00.000Z");
  });
});

describe("retention and exam trend", () => {
  it("retention from grades, honest when empty", () => {
    expect(retentionStats([])).toMatchObject({ retention: null });
    const stats = retentionStats([
      { reviewedAt: "2026-12-22T10:00:00.000Z", grade: "good" },
      { reviewedAt: "2026-12-22T10:01:00.000Z", grade: "easy" },
      { reviewedAt: "2026-12-22T10:02:00.000Z", grade: "again" },
      { reviewedAt: "2026-12-22T10:03:00.000Z", grade: "hard" },
    ]);
    expect(stats.retention).toBe(0.5);
    expect(stats.againRate).toBe(0.25);
  });

  it("exam trend compares recent versus previous", () => {
    const exams = [0.5, 0.6, 0.7, 0.8].map((score, i) => ({
      finishedAt: `2026-12-${10 + i}T10:00:00.000Z`,
      score,
      correctCount: null,
      totalQuestions: 40,
      name: `S${i}`,
    }));
    const trend = examTrend(exams);
    expect(trend.finished).toBe(4);
    expect(trend.averageScore).toBeCloseTo(0.65);
    expect(trend.bestScore).toBe(0.8);
    expect(trend.trend).toBeCloseTo(0.2);
    expect(examTrend([])).toMatchObject({ finished: 0, trend: null });
  });
});
