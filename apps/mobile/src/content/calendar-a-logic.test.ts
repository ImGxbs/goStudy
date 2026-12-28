import { describe, expect, it } from "vitest";

import {
  calendarAView,
  calendarEntryAlertOn,
  calendarGoalForTrack,
  countdownDays,
  dateBlockLabel,
  filterCalendarAlertsByPrefs,
  humanDateLabel,
  humanShortDateLabel,
  parseCalendarAlertPrefs,
  toggleCalendarEntryAlert,
  windowMonthLabel,
} from "./calendar-a-logic";
import { CALENDAR_ENTRIES } from "./slice6-logic";

const TODAY = "2026-12-28";

describe("calendar A: next deadline for the goal", () => {
  it("UPE goal hero is the gabarito definitivo in 7 days (sketch state)", () => {
    const goal = calendarGoalForTrack("vestibulares", null);
    expect(goal?.id).toBe("vestibulares");
    const view = calendarAView(TODAY, { id: "upe", exams: ["upe"] });
    expect(view.hero?.entry.id).toBe("upe-ssa-gabarito-definitivo-2026");
    expect(view.hero?.daysUntil).toBe(7);
    expect(view.hero?.fromGoal).toBe(true);
  });

  it("ENEM goal brings Sisu/Prouni/Fies family; hero is ENEM resultado", () => {
    const goal = calendarGoalForTrack("enem", null);
    expect(goal?.exams).toEqual(["enem", "sisu", "prouni", "fies"]);
    const view = calendarAView(TODAY, goal);
    expect(view.hero?.entry.id).toBe("enem-resultado-2026");
    expect(view.hero?.daysUntil).toBe(21);
  });

  it("vestibulinho track resolves through the institution calendar exam", () => {
    const goal = calendarGoalForTrack("vestibulinho-etec", "etec");
    expect(goal).toEqual({ id: "etec", exams: ["etec"] });
    const view = calendarAView(TODAY, goal);
    expect(view.hero?.entry.id).toBe("etec-classificacao-2027-1");
    expect(view.hero?.daysUntil).toBe(14);
  });

  it("no goal: hero is the next general confirmed deadline", () => {
    expect(calendarGoalForTrack("ensino-medio", null)).toBeNull();
    expect(calendarGoalForTrack(null, null)).toBeNull();
    const view = calendarAView(TODAY, null);
    expect(view.hero?.entry.id).toBe("upe-ssa-gabarito-definitivo-2026");
    expect(view.hero?.fromGoal).toBe(false);
  });
});

describe("calendar A: window-as-hero honesty", () => {
  it("goal without future confirmed shows its next window, no countdown", () => {
    // Fuvest has only recurring windows in the embedded calendar.
    const view = calendarAView(TODAY, { id: "fuvest", exams: ["fuvest"] });
    expect(view.hero?.entry.status).toBe("window");
    expect(view.hero?.entry.exam).toBe("fuvest");
    expect(view.hero?.daysUntil).toBeNull();
    expect(view.hero?.entry.startKey).toBeUndefined();
    expect(view.hero?.entry.windowLabel).toBeTruthy();
    // The hero window does not repeat in the windows list.
    expect(view.windows.some(({ entry }) => entry.id === view.hero?.entry.id)).toBe(false);
  });

  it("countdown is null for windows and 0 inside an ongoing range", () => {
    const window = CALENDAR_ENTRIES.find((entry) => entry.status === "window")!;
    expect(countdownDays(window, TODAY)).toBeNull();
    const matricula = CALENDAR_ENTRIES.find((entry) => entry.id === "etec-matricula-2027-1")!;
    expect(countdownDays(matricula, "2027-01-14")).toBe(0);
    expect(countdownDays(matricula, TODAY)).toBe(16);
  });
});

describe("calendar A: ordering", () => {
  it("after-confirmed is date-ordered, hero excluded, nothing hidden", () => {
    const view = calendarAView(TODAY, { id: "upe", exams: ["upe"] });
    const ids = view.afterConfirmed.map(({ entry }) => entry.id);
    expect(ids).toEqual([
      "ifsp-resultado-2027-1",
      "etec-classificacao-2027-1",
      "etec-matricula-2027-1",
      "enem-resultado-2026",
      "upe-ssa-desempenho-2026",
    ]);
    const days = view.afterConfirmed.map(({ daysUntil }) => daysUntil);
    expect(days).toEqual([...days].sort((a, b) => a - b));
  });

  it("windows are ordered by next occurrence", () => {
    const view = calendarAView(TODAY, null);
    const days = view.windows.map(({ daysUntil }) => daysUntil);
    expect(days.length).toBeGreaterThan(20);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect(view.windows.every(({ entry }) => entry.status === "window")).toBe(true);
  });
});

describe("calendar A: human dates", () => {
  it("pt-BR long date matches the sketch", () => {
    expect(humanDateLabel("2027-01-04", "pt-BR")).toBe("segunda, 4 de janeiro de 2027");
    expect(humanShortDateLabel("2026-12-22", "pt-BR")).toBe("22 dez 2026");
  });

  it("en-US long and short dates", () => {
    expect(humanDateLabel("2027-01-04", "en-US")).toBe("Monday, January 4, 2027");
    expect(humanShortDateLabel("2026-12-22", "en-US")).toBe("Dec 22, 2026");
  });

  it("date blocks and window months are locale-aware, never ISO", () => {
    expect(dateBlockLabel("2027-01-18", "pt-BR")).toEqual({ day: "18", month: "JAN" });
    expect(dateBlockLabel("2027-03-05", "en-US")).toEqual({ day: "5", month: "MAR" });
    expect(windowMonthLabel("04-01", "pt-BR")).toBe("ABR");
    expect(windowMonthLabel("04-01", "en-US")).toBe("APR");
  });
});

describe("calendar A: alert preferences filter the unchanged plan", () => {
  const alerts = [
    { entryId: "enem-resultado-2026", dateKey: "2027-01-11" },
    { entryId: "upe-ssa-gabarito-definitivo-2026", dateKey: "2026-12-28" },
  ];

  it("defaults on; per-entry opt-out drops only that entry", () => {
    const prefs = parseCalendarAlertPrefs(null);
    expect(prefs.enabled).toBe(true);
    expect(filterCalendarAlertsByPrefs(alerts, prefs)).toHaveLength(2);
    const off = toggleCalendarEntryAlert(prefs, "enem-resultado-2026", false);
    expect(calendarEntryAlertOn(off, "enem-resultado-2026")).toBe(false);
    expect(filterCalendarAlertsByPrefs(alerts, off).map((a) => a.entryId)).toEqual([
      "upe-ssa-gabarito-definitivo-2026",
    ]);
    const backOn = toggleCalendarEntryAlert(off, "enem-resultado-2026", true);
    expect(calendarEntryAlertOn(backOn, "enem-resultado-2026")).toBe(true);
  });

  it("master switch off drops everything; corrupt prefs read as defaults", () => {
    expect(filterCalendarAlertsByPrefs(alerts, { enabled: false, disabledEntryIds: [] })).toEqual(
      [],
    );
    expect(parseCalendarAlertPrefs("{oops").enabled).toBe(true);
    expect(parseCalendarAlertPrefs('{"enabled":false,"disabledEntryIds":["x",3]}')).toEqual({
      enabled: false,
      disabledEntryIds: ["x"],
    });
  });
});
