import { describe, expect, it } from "vitest";

import {
  accountNotificationOutcome,
  dismissIfThenOffer,
  IF_THEN_CONTINGENCY,
  IF_THEN_PLANS,
  anchorForSettings,
  clampAnchor,
  composeRetentionSession,
  dayPart,
  decayIntervalDays,
  EMPTY_NOTIFICATION_STATE,
  healRetentionSession,
  isGenericSimuladoResume,
  loadBudget,
  parseNotificationState,
  parseRetentionSession,
  parseRetentionSettings,
  planRetentionNotification,
  presenceState,
  redistributeBacklog,
  resumeClaimsHomeHero,
  returnMode,
  shouldOfferIfThenPlan,
  timedOffers,
  usualStudyAnchor,
  weeklyClosing,
  weeklyConsistency,
  withIfThenPlan,
  withoutRestDate,
  withRestDate,
  type CompositionPools,
  type RetentionSession,
} from "./slice5-logic";

// 2026-12-21 is a Monday; 2026-12-22 Tuesday; 2026-12-27 Sunday.
const TUE = "2026-12-22";

describe("presence-minimum separated from daily goal", () => {
  it("one question/card/lesson or 2 minutes keeps presence", () => {
    expect(presenceState({ questions: 1, cards: 0, lessons: 0, minutes: 0 }).kept).toBe(true);
    expect(presenceState({ questions: 0, cards: 1, lessons: 0, minutes: 0 }).kept).toBe(true);
    expect(presenceState({ questions: 0, cards: 0, lessons: 1, minutes: 0 }).kept).toBe(true);
    expect(presenceState({ questions: 0, cards: 0, lessons: 0, minutes: 2 }).kept).toBe(true);
    expect(presenceState({ questions: 0, cards: 0, lessons: 0, minutes: 1 }).kept).toBe(false);
    expect(presenceState({ questions: 0, cards: 0, lessons: 0, minutes: 0 }).kept).toBe(false);
  });
});

describe("weekly consistency headline", () => {
  it("counts active days Mon–today against the planned target, rest excluded", () => {
    const active = new Set(["2026-12-21", "2026-12-22"]);
    const weekly = weeklyConsistency(active, TUE, { targetDays: 5, restWeekdays: [0] });
    expect(weekly.weekStartKey).toBe("2026-12-21");
    expect(weekly.activeDays).toBe(2);
    expect(weekly.targetDays).toBe(5);
    expect(weekly.fraction).toBeCloseTo(0.4);
    expect(weekly.targetMet).toBe(false);
    expect(weekly.days[6]?.isRest).toBe(true); // Sunday planned rest
    expect(weekly.days[1]?.isToday).toBe(true);
  });

  it("target met caps fraction; completed weeks counted guilt-free", () => {
    const active = new Set<string>();
    // Previous week (Dec 14–20): 5 active days.
    for (const day of [14, 15, 16, 17, 18]) active.add(`2026-12-${day}`);
    // This week: 6 active by Sunday.
    for (const day of [21, 22, 23, 24, 25, 26]) active.add(`2026-12-${day}`);
    const weekly = weeklyConsistency(active, "2026-12-27", { targetDays: 5 });
    expect(weekly.targetMet).toBe(true);
    expect(weekly.fraction).toBe(1);
    expect(weekly.completedWeeksMet).toBe(1);
    expect(weekly.last7Active).toBe(6);
  });

  it("a light prior week breaks the completed-weeks count without penalty state", () => {
    const weekly = weeklyConsistency(new Set(["2026-12-21"]), TUE);
    expect(weekly.completedWeeksMet).toBe(0);
    expect(weekly.activeDays).toBe(1);
  });
});

describe("intention presets + anchor", () => {
  it("presets anchor inside waking hours; before-bed never late", () => {
    const settings = parseRetentionSettings({ intentionId: "before-bed" });
    expect(anchorForSettings(settings, { hour: 19, minute: 0 })).toEqual({
      hour: 20,
      minute: 30,
    });
    expect(
      anchorForSettings(parseRetentionSettings({ intentionId: "after-dinner" }), {
        hour: 8,
        minute: 0,
      }),
    ).toEqual({ hour: 19, minute: 30 });
  });

  it("clamps any anchor to 07:00–20:45 (no late notifications)", () => {
    expect(clampAnchor(23, 30)).toEqual({ hour: 20, minute: 45 });
    expect(clampAnchor(3, 0)).toEqual({ hour: 7, minute: 0 });
    expect(clampAnchor(19, 15)).toEqual({ hour: 19, minute: 15 });
  });

  it("usual anchor is the median study hour, clamped, with fallback", () => {
    expect(usualStudyAnchor([18, 19, 19, 20, 7])).toEqual({ hour: 19, minute: 0 });
    expect(usualStudyAnchor([23, 23, 22])).toEqual({ hour: 20, minute: 45 });
    expect(usualStudyAnchor([19])).toEqual({ hour: 19, minute: 0 });
    expect(usualStudyAnchor([])).toEqual({ hour: 19, minute: 0 });
  });

  it("parses settings tolerantly with defaults", () => {
    expect(parseRetentionSettings(null)).toEqual({
      intentionId: null,
      restWeekdays: [0],
      weeklyTargetDays: 5,
      ifThenPlanId: null,
      ifThenOfferDismissed: false,
      restDateKeys: [],
    });
    expect(
      parseRetentionSettings({
        intentionId: "nope",
        restWeekdays: [0, 0, 9, 3],
        weeklyTargetDays: 99,
      }),
    ).toEqual({
      intentionId: null,
      restWeekdays: [0, 3],
      weeklyTargetDays: 7,
      ifThenPlanId: null,
      ifThenOfferDismissed: false,
      restDateKeys: [],
    });
  });
});

describe("notification budget", () => {
  const settings = parseRetentionSettings({ intentionId: "after-dinner", restWeekdays: [0] });
  const base = {
    timeZone: "America/Sao_Paulo",
    todayKey: TUE,
    settings,
    usualAnchor: { hour: 19, minute: 0 },
    state: { ...EMPTY_NOTIFICATION_STATE },
  };

  it("schedules at most one, at the anchor, identifier unique per day", () => {
    const planned = planRetentionNotification({
      ...base,
      now: new Date("2026-12-22T15:00:00.000Z"), // 12:00 BRT
      studiedToday: false,
    });
    expect(planned?.dateKey).toBe(TUE);
    expect(planned?.identifier).toBe("retention-2026-12-22");
    // 19:30 BRT = 22:30 UTC.
    expect(new Date(planned?.fireAtMs ?? 0).toISOString()).toBe("2026-12-22T22:30:00.000Z");
  });

  it("none today if already studied; next eligible day instead", () => {
    const planned = planRetentionNotification({
      ...base,
      now: new Date("2026-12-22T15:00:00.000Z"),
      studiedToday: true,
    });
    expect(planned?.dateKey).toBe("2026-12-23");
  });

  it("skips planned rest days and never fires late catch-up", () => {
    // Saturday Dec 26 after anchor: Sunday is rest, so Monday Dec 28.
    const planned = planRetentionNotification({
      ...base,
      todayKey: "2026-12-26",
      now: new Date("2026-12-27T01:00:00.000Z"), // Sat 22:00 BRT
      studiedToday: false,
    });
    expect(planned?.dateKey).toBe("2026-12-28");
  });

  it("decay gate pushes the next nudge out", () => {
    const planned = planRetentionNotification({
      ...base,
      now: new Date("2026-12-22T15:00:00.000Z"),
      studiedToday: false,
      state: { ...EMPTY_NOTIFICATION_STATE, nextEligibleKey: "2026-12-26" },
    });
    expect(planned?.dateKey).toBe("2026-12-26");
  });

  it("decay intervals grow 1→2→4→7 and cap", () => {
    expect([0, 1, 2, 3, 9].map(decayIntervalDays)).toEqual([1, 2, 4, 7, 7]);
  });

  it("ignored nudge decays once; studying resets decay", () => {
    const state = {
      ...EMPTY_NOTIFICATION_STATE,
      lastNotificationKey: "2026-12-21",
    };
    const ignored = accountNotificationOutcome(state, {
      todayKey: TUE,
      activeDays: new Set<string>(),
    });
    expect(ignored.consecutiveIgnored).toBe(1);
    expect(ignored.nextEligibleKey).toBe("2026-12-23");
    // Accounting again is a no-op (exactly once).
    expect(accountNotificationOutcome(ignored, { todayKey: TUE, activeDays: new Set() })).toEqual(
      ignored,
    );
    const responded = accountNotificationOutcome(
      { ...state, consecutiveIgnored: 3, nextEligibleKey: "2026-12-28" },
      { todayKey: TUE, activeDays: new Set(["2026-12-22"]) },
    );
    expect(responded.consecutiveIgnored).toBe(0);
    expect(responded.nextEligibleKey).toBeNull();
  });

  it("parses notification state tolerantly", () => {
    expect(parseNotificationState("junk")).toEqual(EMPTY_NOTIFICATION_STATE);
    expect(parseNotificationState({ lastNotificationKey: "x", consecutiveIgnored: -2 })).toEqual(
      EMPTY_NOTIFICATION_STATE,
    );
  });
});

describe("load budget + redistribution", () => {
  it("caps reviews and pauses new content when backlog is high", () => {
    expect(loadBudget({ dueCards: 5, dueWrong: 2 }).level).toBe(0);
    expect(loadBudget({ dueCards: 40, dueWrong: 2 }).level).toBe(1);
    const backlog = loadBudget({ dueCards: 200, dueWrong: 2 });
    expect(backlog.level).toBe(2);
    expect(backlog.pauseNewContent).toBe(true);
    expect(backlog.reviewCardCap).toBeLessThan(
      loadBudget({ dueCards: 5, dueWrong: 0 }).reviewCardCap,
    );
    expect(loadBudget({ dueCards: 0, dueWrong: 30 }).pauseNewContent).toBe(true);
  });

  it("redistributes overdue under the daily cap (no debt wall)", () => {
    const budget = loadBudget({ dueCards: 200, dueWrong: 40 });
    const plan = redistributeBacklog({ dueCards: 200, dueWrong: 40, budget });
    expect(plan.todayCards).toBe(budget.reviewCardCap);
    expect(plan.todayWrong).toBe(budget.reviewWrongCap);
    expect(plan.daysToClear).toBeGreaterThan(1);
    expect(plan.cardDays).toBe(Math.ceil(200 / budget.reviewCardCap));
  });
});

describe("return after absence", () => {
  it("gap of 3+ full days triggers light first session", () => {
    const mode = returnMode(new Set(["2026-12-17"]), TUE);
    expect(mode.active).toBe(true);
    expect(mode.gapDays).toBe(4);
    expect(mode.lightFirstSession).toBe(true);
    // After studying today the card can stay, session no longer light.
    expect(returnMode(new Set(["2026-12-17"]), TUE, { studiedToday: true }).lightFirstSession).toBe(
      false,
    );
  });

  it("recent activity or no history is not return mode", () => {
    expect(returnMode(new Set(["2026-12-21"]), TUE).active).toBe(false);
    expect(returnMode(new Set(), TUE).active).toBe(false);
    expect(returnMode(new Set([TUE]), TUE).active).toBe(false);
  });
});

describe("weekly closing + replan suggestions", () => {
  it("Sunday/Monday are closing moments; rest suggestion keeps Sunday", () => {
    const closing = weeklyClosing({
      activeDays: new Set(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"]),
      todayKey: "2026-12-27",
      settings: parseRetentionSettings(null),
    });
    expect(closing.isClosingMoment).toBe(true);
    expect(closing.targetMet).toBe(true);
    expect(closing.suggestedRestWeekdays).toContain(0);
    expect(closing.suggestedTargetDays).toBe(5);
  });

  it("a very light week gently lowers the suggested target", () => {
    const closing = weeklyClosing({
      activeDays: new Set(["2026-12-21"]),
      todayKey: "2026-12-27",
      settings: parseRetentionSettings(null),
    });
    expect(closing.suggestedTargetDays).toBe(4);
  });
});

const pools: CompositionPools = {
  dueCardIds: ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "c10"],
  errorQuestionIds: ["e1", "e2", "e3", "e4", "e5", "e6"],
  currentQuestionIds: ["q1", "q2", "q3", "q4", "q5", "q6"],
  easyQuestionIds: ["s1", "s2", "s3", "s4"],
  retestQuestionIds: ["r1", "r2", "r3"],
  weakQuestionIds: ["w1", "w2", "w3", "w4", "w5"],
};
const calm = loadBudget({ dueCards: 10, dueWrong: 6 });

describe("micro-session compositions (offline pools only)", () => {
  it("5 minutes: due cards + 1 error + current module, honest estimate", () => {
    const session = composeRetentionSession("micro5", pools, calm);
    expect(session.flashcardIds).toEqual(["c1", "c2", "c3"]);
    expect(session.questionIds).toEqual(["e1", "q1", "q2"]);
    expect(session.estimatedMinutes).toBeGreaterThanOrEqual(4);
    expect(session.estimatedMinutes).toBeLessThanOrEqual(6);
  });

  it("10 minutes doubles the draw", () => {
    const session = composeRetentionSession("micro10", pools, calm);
    expect(session.flashcardIds).toHaveLength(6);
    expect(session.questionIds).toEqual(["e1", "e2", "q1", "q2", "q3", "q4"]);
    expect(session.estimatedMinutes).toBeGreaterThanOrEqual(9);
    expect(session.estimatedMinutes).toBeLessThanOrEqual(11);
  });

  it("backlog pauses new content: errors/cards only, capped", () => {
    const backlog = loadBudget({ dueCards: 200, dueWrong: 40 });
    const session = composeRetentionSession("micro10", pools, backlog);
    expect(session.questionIds.every((id) => id.startsWith("e"))).toBe(true);
    expect(session.flashcardIds.length).toBeLessThanOrEqual(backlog.reviewCardCap);
    expect(session.questionIds.length).toBeLessThanOrEqual(backlog.reviewWrongCap);
  });

  it("return-light is presence-sized and familiar", () => {
    const session = composeRetentionSession("return-light", pools, calm);
    expect(session.flashcardIds).toHaveLength(3);
    expect(session.questionIds).toEqual(["e1", "s1"]);
  });

  it("fills from other pools when one pool is empty", () => {
    const session = composeRetentionSession(
      "micro5",
      { ...pools, dueCardIds: [], errorQuestionIds: [] },
      calm,
    );
    expect(session.questionIds.length).toBeGreaterThanOrEqual(3);
    expect(session.estimatedMinutes).toBeGreaterThanOrEqual(4);
  });

  it("empty pools compose empty (caller guides, never dead-ends silently)", () => {
    const empty: CompositionPools = {
      dueCardIds: [],
      errorQuestionIds: [],
      currentQuestionIds: [],
      easyQuestionIds: [],
      retestQuestionIds: [],
      weakQuestionIds: [],
    };
    expect(composeRetentionSession("micro5", empty, calm)).toEqual({
      flashcardIds: [],
      questionIds: [],
      estimatedMinutes: 1,
    });
  });
});

describe("night / morning / exam-eve / Sunday compositions", () => {
  it("night review is light errors + cards", () => {
    const session = composeRetentionSession("night", pools, calm);
    expect(session.flashcardIds).toHaveLength(5);
    expect(session.questionIds).toEqual(["e1", "e2", "e3"]);
  });

  it("morning retest leads with last night's questions", () => {
    const session = composeRetentionSession("morning", pools, calm);
    expect(session.questionIds.slice(0, 3)).toEqual(["r1", "r2", "r3"]);
  });

  it("exam eve: errors + easy confidence, no current-module new content", () => {
    const session = composeRetentionSession("exam-eve", pools, calm);
    expect(session.questionIds).toEqual(["e1", "e2", "e3", "s1", "s2", "s3"]);
    expect(session.flashcardIds).toHaveLength(8);
  });

  it("Sunday: week errors + weak topics", () => {
    const session = composeRetentionSession("sunday", pools, calm);
    expect(session.questionIds).toEqual(["e1", "e2", "e3", "e4", "w1", "w2", "w3", "w4"]);
  });

  it("timed offers follow day part, exam date and weekday", () => {
    expect(dayPart(19)).toBe("evening");
    expect(dayPart(7)).toBe("morning");
    expect(dayPart(23)).toBe("night");
    const evening = timedOffers({
      todayKey: TUE,
      localHour: 19,
      examDateKey: "2026-12-23",
      hasRetestMaterial: false,
    });
    expect(evening).toEqual({
      nightReview: true,
      morningRetest: false,
      examEve: true,
      sundayReview: false,
    });
    const sundayMorning = timedOffers({
      todayKey: "2026-12-27",
      localHour: 8,
      examDateKey: null,
      hasRetestMaterial: true,
    });
    expect(sundayMorning.morningRetest).toBe(true);
    expect(sundayMorning.sundayReview).toBe(true);
    expect(sundayMorning.nightReview).toBe(false);
    // No retest material, no morning offer.
    expect(
      timedOffers({ todayKey: TUE, localHour: 8, examDateKey: null, hasRetestMaterial: false })
        .morningRetest,
    ).toBe(false);
  });
});

describe("session parse/heal exact resume", () => {
  const session: RetentionSession = {
    version: 1,
    id: "s1",
    kind: "micro5",
    dateKey: TUE,
    createdAt: "2026-12-22T12:00:00.000Z",
    updatedAt: "2026-12-22T12:01:00.000Z",
    estimatedMinutes: 5,
    moduleName: "Funções",
    flashcardIds: ["c1", "c2"],
    questionIds: ["q1", "q2"],
    phase: "questions",
    cardIndex: 1,
    cardRevealed: false,
    cardQueueIds: ["c1", "c2"],
    questionIndex: 1,
    drafts: { q1: { selected: 0 } },
    attemptIds: { q1: "a1" },
    completedAt: null,
    recordedSessionId: null,
  };

  it("round-trips and rejects corrupt state", () => {
    expect(parseRetentionSession(JSON.stringify(session))).toEqual(session);
    expect(parseRetentionSession("{broken")).toBeNull();
    expect(parseRetentionSession(JSON.stringify({ ...session, kind: "nope" }))).toBeNull();
    expect(parseRetentionSession(null)).toBeNull();
  });

  it("heals deleted ids, clamps indices, keeps unfinished across days", () => {
    const healed = healRetentionSession(
      session,
      { flashcardIds: new Set(["c1"]), questionIds: new Set(["q1"]) },
      "2026-12-23",
    );
    expect(healed?.questionIds).toEqual(["q1"]);
    expect(healed?.questionIndex).toBe(0);
    expect(healed?.drafts).toEqual({ q1: { selected: 0 } });
  });

  it("completed session from a previous day clears", () => {
    const done = { ...session, phase: "done" as const, completedAt: "2026-12-22T12:05:00.000Z" };
    expect(
      healRetentionSession(
        done,
        { flashcardIds: new Set(["c1"]), questionIds: new Set(["q1"]) },
        "2026-12-23",
      ),
    ).toBeNull();
  });
});

describe("generic simulado resume slot decision", () => {
  it("generic simulado does not claim Home hero; ENEM/Praticar do", () => {
    expect(resumeClaimsHomeHero({ kind: "practice", mode: "simulado" })).toBe(false);
    expect(isGenericSimuladoResume({ kind: "practice", mode: "simulado" })).toBe(true);
    expect(resumeClaimsHomeHero({ kind: "practice", mode: "enem-mock" })).toBe(true);
    expect(resumeClaimsHomeHero({ kind: "practice", mode: "quick-mock" })).toBe(true);
    expect(resumeClaimsHomeHero({ kind: "practice", mode: "daily" })).toBe(true);
    expect(resumeClaimsHomeHero({ kind: "lesson" })).toBe(true);
    expect(resumeClaimsHomeHero(null)).toBe(false);
  });
});

describe("theory item 2: if–then plans", () => {
  it("ships exactly 3 ready plans (cue → 5 questions) + 1-question contingency", () => {
    expect(IF_THEN_PLANS.map((plan) => plan.id)).toEqual([
      "after-lunch",
      "after-school-work",
      "after-dinner",
    ]);
    expect(IF_THEN_PLANS.every((plan) => plan.questions === 5)).toBe(true);
    expect(IF_THEN_CONTINGENCY.questions).toBe(1);
    // Cue anchors stay inside the notification window.
    for (const plan of IF_THEN_PLANS) {
      expect(plan.hour * 60 + plan.minute).toBeGreaterThanOrEqual(7 * 60);
      expect(plan.hour * 60 + plan.minute).toBeLessThanOrEqual(20 * 60 + 45);
    }
  });

  it("choosing a plan syncs the nudge anchor to its cue and ends the offer", () => {
    const base = parseRetentionSettings(null);
    expect(shouldOfferIfThenPlan(base)).toBe(true);
    const chosen = withIfThenPlan(base, "after-lunch");
    expect(chosen.ifThenPlanId).toBe("after-lunch");
    expect(chosen.intentionId).toBe("after-lunch");
    expect(shouldOfferIfThenPlan(chosen)).toBe(false);
    expect(anchorForSettings(chosen, { hour: 19, minute: 0 })).toEqual({
      hour: 13,
      minute: 0,
    });
    // Plan alone (imported/legacy) still anchors; explicit moment wins.
    const planOnly = parseRetentionSettings({ ifThenPlanId: "after-dinner" });
    expect(anchorForSettings(planOnly, { hour: 8, minute: 0 })).toEqual({
      hour: 19,
      minute: 30,
    });
    expect(anchorForSettings({ ...planOnly, intentionId: "wake" }, { hour: 8, minute: 0 })).toEqual(
      { hour: 7, minute: 30 },
    );
    // Clearing keeps the reminder moment and never re-offers.
    const cleared = withIfThenPlan(chosen, null);
    expect(cleared.ifThenPlanId).toBeNull();
    expect(cleared.intentionId).toBe("after-lunch");
    expect(shouldOfferIfThenPlan(cleared)).toBe(false);
  });

  it("offer is once and dismissible; junk plan ids parse to null", () => {
    const dismissed = dismissIfThenOffer(parseRetentionSettings(null));
    expect(shouldOfferIfThenPlan(dismissed)).toBe(false);
    expect(parseRetentionSettings({ ifThenPlanId: "whenever" }).ifThenPlanId).toBeNull();
    expect(parseRetentionSettings({ ifThenOfferDismissed: "yes" }).ifThenOfferDismissed).toBe(
      false,
    );
  });
});

describe("theory item 3: flexible consistency", () => {
  it("hero metric counts study + planned rest over the last 7 days, plus total", () => {
    // Today Tue 2026-12-22; studied Mon+Tue and 3 older days,
    // Sunday Dec 20 is weekly rest, Fri Dec 18 marked rest.
    const active = new Set([
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-21",
      "2026-12-22",
      "2026-12-25", // future: never counts
    ]);
    const weekly = weeklyConsistency(active, TUE, {
      targetDays: 5,
      restWeekdays: [0],
      restDateKeys: ["2026-12-18"],
    });
    expect(weekly.last7Active).toBe(2);
    expect(weekly.last7RestDays).toBe(2); // Sun 20 + marked Fri 18
    expect(weekly.last7PlanKeptDays).toBe(4); // "4 de 7 dias"
    expect(weekly.totalActiveDays).toBe(5);
    expect(weekly.todayPlanKept).toBe(true);
    expect(weekly.todayIsRest).toBe(false);
  });

  it("marking today as rest counts as plan kept and silences the nudge", () => {
    const settings = withRestDate(parseRetentionSettings({ intentionId: "after-dinner" }), TUE);
    expect(settings.restDateKeys).toEqual([TUE]);
    // Idempotent + undoable in one tap.
    expect(withRestDate(settings, TUE)).toBe(settings);
    expect(withoutRestDate(settings, TUE).restDateKeys).toEqual([]);
    const weekly = weeklyConsistency(new Set(["2026-12-21"]), TUE, {
      restWeekdays: settings.restWeekdays,
      restDateKeys: settings.restDateKeys,
    });
    expect(weekly.todayIsRest).toBe(true);
    expect(weekly.todayIsMarkedRest).toBe(true);
    expect(weekly.todayPlanKept).toBe(true);
    expect(weekly.planKeptDaysThisWeek).toBe(2); // Mon studied + Tue rest
    expect(weekly.days[1]?.isRest).toBe(true);
    // No nudge on the marked rest day; next eligible day instead.
    const planned = planRetentionNotification({
      now: new Date("2026-12-22T15:00:00.000Z"), // 12:00 BRT
      timeZone: "America/Sao_Paulo",
      todayKey: TUE,
      studiedToday: false,
      settings,
      usualAnchor: { hour: 19, minute: 0 },
      state: { ...EMPTY_NOTIFICATION_STATE },
    });
    expect(planned?.dateKey).toBe("2026-12-23");
  });

  it("rest dates parse tolerantly, dedupe/sort, and stay bounded", () => {
    const parsed = parseRetentionSettings({
      restDateKeys: ["2026-12-22", "junk", "2026-12-21", "2026-12-22", 42],
    });
    expect(parsed.restDateKeys).toEqual(["2026-12-21", "2026-12-22"]);
    let settings = parseRetentionSettings(null);
    for (let day = 1; day <= 70; day += 1) {
      settings = withRestDate(
        settings,
        `2026-${String(1 + Math.floor((day - 1) / 28)).padStart(2, "0")}-${String(
          ((day - 1) % 28) + 1,
        ).padStart(2, "0")}`,
      );
    }
    expect(settings.restDateKeys.length).toBeLessThanOrEqual(60);
    expect(withRestDate(settings, "not-a-date")).toBe(settings);
  });

  it("studying on a rest day counts once, never double", () => {
    const weekly = weeklyConsistency(new Set(["2026-12-20", "2026-12-22"]), TUE, {
      restWeekdays: [0], // Sunday Dec 20 studied anyway
    });
    expect(weekly.last7Active).toBe(2);
    expect(weekly.last7RestDays).toBe(0);
    expect(weekly.last7PlanKeptDays).toBe(2);
  });
});
