/** Modo escola A · Pacote pronto: relógio real, dias reais (nunca
 * "seg a sex" fixo), silenciados da agenda de hoje, CTA honesto
 * p/ o primeiro fluxo real, steppers que nunca invertem a janela
 * e seleção da folha com teto de 3. */
import { describe, expect, it } from "vitest";

import type { DayPack, SchoolHours } from "../../product/slice7-logic";
import {
  applySchoolWindow,
  defaultSheetSummaryIds,
  minutesLabel,
  packCounts,
  packPrimaryAction,
  schoolClockState,
  silencedAgendaTodayCount,
  stepSchoolWindow,
  toggleSchoolWeekday,
  toggleSheetSummary,
  weekdaysKind,
  windowLabel,
} from "./school-logic";

const TZ = "America/Sao_Paulo";
// 2026-12-29 is a Tuesday; São Paulo is UTC-3 (no DST).
const school: SchoolHours = {
  enabled: true,
  startMinutes: 7 * 60,
  endMinutes: 12 * 60 + 30,
  weekdays: [1, 2, 3, 4, 5],
};
const at = (iso: string) => new Date(iso);

describe("school window + days labels", () => {
  it("formats the real window", () => {
    expect(minutesLabel(7 * 60)).toBe("07:00");
    expect(minutesLabel(12 * 60 + 30)).toBe("12:30");
    expect(windowLabel(school)).toBe("07:00–12:30");
  });

  it("only calls Mon–Fri exactly 'weekdays' (Saturday class is custom)", () => {
    expect(weekdaysKind([1, 2, 3, 4, 5])).toBe("weekdays");
    expect(weekdaysKind([5, 4, 3, 2, 1])).toBe("weekdays");
    expect(weekdaysKind([1, 2, 3, 4, 6])).toBe("custom");
    expect(weekdaysKind([0, 1, 2, 3, 4, 5, 6])).toBe("everyDay");
    expect(weekdaysKind([])).toBe("none");
  });
});

describe("schoolClockState", () => {
  it("before today's window: starts in X (Tue 06:40 local = 09:40Z)", () => {
    expect(schoolClockState(school, at("2026-12-29T09:40:00Z"), TZ)).toEqual({
      kind: "startsToday",
      startsInMinutes: 20,
    });
  });

  it("inside the window: ends in X (Tue 09:00 local)", () => {
    expect(schoolClockState(school, at("2026-12-29T12:00:00Z"), TZ)).toEqual({
      kind: "active",
      endsInMinutes: 210,
    });
  });

  it("after the window on Friday: next is Monday", () => {
    // 2027-01-01 is a Friday; 13:00 local = 16:00Z.
    const state = schoolClockState(school, at("2027-01-01T16:00:00Z"), TZ);
    expect(state.kind).toBe("startsLater");
    if (state.kind === "startsLater") expect(state.weekday).toBe(1);
  });

  it("off and no-days are their own honest states", () => {
    expect(schoolClockState({ ...school, enabled: false }, at("2026-12-29T12:00:00Z"), TZ)).toEqual(
      { kind: "off" },
    );
    expect(schoolClockState({ ...school, weekdays: [] }, at("2026-12-29T12:00:00Z"), TZ)).toEqual({
      kind: "noDays",
    });
  });

  it("a custom Saturday window starts on Saturday, not 'seg a sex'", () => {
    const saturday = { ...school, weekdays: [6] };
    // Tue 06:40 local; next start is Saturday 07:00.
    const state = schoolClockState(saturday, at("2026-12-29T09:40:00Z"), TZ);
    expect(state.kind).toBe("startsLater");
    if (state.kind === "startsLater") {
      expect(state.weekday).toBe(6);
      expect(state.startsInMinutes).toBe(4 * 1440 + 20);
    }
  });
});

describe("silencedAgendaTodayCount", () => {
  it("counts only today's agenda reminders inside the window", () => {
    const now = at("2026-12-29T09:40:00Z"); // Tue 06:40 local
    const desired = [
      Date.parse("2026-12-29T11:00:00Z"), // today 08:00 local — silenced
      Date.parse("2026-12-29T14:00:00Z"), // today 11:00 local — silenced
      Date.parse("2026-12-29T19:00:00Z"), // today 16:00 local — rings
      Date.parse("2026-12-30T11:00:00Z"), // tomorrow — not today
    ];
    expect(silencedAgendaTodayCount(desired, school, now, TZ)).toBe(2);
    expect(silencedAgendaTodayCount(desired, { ...school, enabled: false }, now, TZ)).toBe(0);
    expect(silencedAgendaTodayCount([], school, now, TZ)).toBe(0);
  });
});

describe("pack counts + honest primary action", () => {
  const pack = (cards: number, errors: number, lessons: number): DayPack => ({
    dateKey: "2026-12-29",
    dueCardIds: Array.from({ length: cards }, (_, i) => `c${i}`),
    errorQuestionIds: Array.from({ length: errors }, (_, i) => `q${i}`),
    nextLessonIds: Array.from({ length: lessons }, (_, i) => `l${i}`),
    lines: [],
  });

  it("counts real composition", () => {
    expect(packCounts(pack(12, 4, 2))).toEqual({ cards: 12, errors: 4, lessons: 2, total: 18 });
    expect(packCounts(pack(0, 0, 0)).total).toBe(0);
  });

  it("CTA opens the first real flow, never a promised mixed session", () => {
    expect(packPrimaryAction(packCounts(pack(12, 4, 2)))).toBe("cards");
    expect(packPrimaryAction(packCounts(pack(0, 4, 2)))).toBe("errors");
    expect(packPrimaryAction(packCounts(pack(0, 0, 2)))).toBe("lesson");
    expect(packPrimaryAction(packCounts(pack(0, 0, 0)))).toBe("practice");
  });
});

describe("edit drawer arithmetic", () => {
  it("applying a preset enables in 1 tap and keeps the days", () => {
    const next = applySchoolWindow(
      { ...school, enabled: false, weekdays: [6] },
      { start: 780, end: 1080 },
    );
    expect(next).toEqual({ enabled: true, startMinutes: 780, endMinutes: 1080, weekdays: [6] });
  });

  it("weekday toggle adds sorted and removes", () => {
    expect(toggleSchoolWeekday(school, 6).weekdays).toEqual([1, 2, 3, 4, 5, 6]);
    expect(toggleSchoolWeekday(school, 5).weekdays).toEqual([1, 2, 3, 4]);
  });

  it("steppers move 15 min and never invert or leave the day", () => {
    expect(stepSchoolWindow(school, "start", 1).startMinutes).toBe(7 * 60 + 15);
    expect(stepSchoolWindow(school, "end", -1).endMinutes).toBe(12 * 60 + 15);
    const tight = { ...school, startMinutes: 7 * 60, endMinutes: 7 * 60 + 15 };
    expect(stepSchoolWindow(tight, "start", 1).startMinutes).toBe(7 * 60);
    expect(stepSchoolWindow(tight, "end", -1).endMinutes).toBe(7 * 60 + 15);
    const dawn = { ...school, startMinutes: 0, endMinutes: 60 };
    expect(stepSchoolWindow(dawn, "start", -1).startMinutes).toBe(0);
    const late = { ...school, startMinutes: 23 * 60, endMinutes: 23 * 60 + 59 };
    expect(stepSchoolWindow(late, "end", 1).endMinutes).toBe(23 * 60 + 59);
  });
});

describe("sheet summary selection", () => {
  it("toggles with a hard cap of 3, never a silent swap", () => {
    expect(toggleSheetSummary([], "a")).toEqual(["a"]);
    expect(toggleSheetSummary(["a", "b", "c"], "d")).toEqual(["a", "b", "c"]);
    expect(toggleSheetSummary(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });

  it("defaults to the 3 most recently updated, skipping deleted/empty", () => {
    const notes = [
      { id: "old", updatedAt: "2026-12-01T00:00:00Z", deletedAt: null, body: "x" },
      { id: "new", updatedAt: "2026-12-28T00:00:00Z", deletedAt: null, body: "x" },
      { id: "mid", updatedAt: "2026-12-20T00:00:00Z", deletedAt: null, body: "x" },
      {
        id: "gone",
        updatedAt: "2026-12-29T00:00:00Z",
        deletedAt: "2026-12-29T01:00:00Z",
        body: "x",
      },
      { id: "blank", updatedAt: "2026-12-29T00:00:00Z", deletedAt: null, body: "  " },
      { id: "fourth", updatedAt: "2026-12-10T00:00:00Z", deletedAt: null, body: "x" },
    ];
    expect(defaultSheetSummaryIds(notes)).toEqual(["new", "mid", "fourth"]);
  });
});
