/**
 * Slice 7 product logic (pre-APK improvements, product wave):
 * saved question-bank filter presets, capacity-aware hours/day plan
 * with honest re-scope of the reverse schedule, TTS "Ouvir revisão"
 * queue composition, accessibility presets, school-hours mode,
 * widget data contract + deep links, Anki txt/csv import/export,
 * cloze + typed-answer cards, and mind maps from summaries.
 *
 * Pure: no Expo/SQLite/React/network imports, unit-testable.
 *
 * Standing principles enforced here:
 * - automation-first: presets/day pack/queue are composed for the
 *   student; the only inputs are choices the app cannot make
 *   (hours available, school window, accessibility needs);
 * - answers hidden pre-attempt: flashcard backs and cloze answers
 *   only ever ride `revealText` (spoken/shown after an explicit
 *   reveal), error items exist only for already-attempted questions;
 * - offline/keyless: TTS is the device voice over on-device text,
 *   no YouTube audio extraction anywhere;
 * - guilt-free: capacity verdicts re-scope the plan, never blame;
 * - honesty: the widget contract is data + deep links for the
 *   standalone APK; nothing here pretends a widget exists in Expo Go.
 */
import {
  addDaysToDateKey,
  localDateKey,
  normalizeSearchText,
  weekdayOfDateKey,
  type Attempt,
  type Flashcard,
  type Lesson,
  type Note,
  type Question,
  type Subject,
  type Topic,
} from "@study-platform/core";

import { correctAnswerText, type AnswerLabels } from "../refinement/ai-tools-logic";
import {
  commentaryText,
  EMPTY_BANK_FILTERS,
  type BankFilters,
} from "../refinement/refinement2a-logic";
import { inlineFormattingToHtml, richTextPlain } from "../services/rich-text-logic";

/* ------------------------------------------------------------------ */
/* Settings (portable preference `slice7Settings`, additive)           */
/* ------------------------------------------------------------------ */

export interface FilterPreset {
  id: string;
  name: string;
  filters: BankFilters;
  createdAt: string;
}

export interface AccessibilityPresets {
  /** Leitura fácil: larger type + taller line height. */
  easyReading: boolean;
  /** Alto contraste: maximal text/background contrast override. */
  highContrast: boolean;
  /** Ler para mim: question statements read aloud automatically. */
  readForMe: boolean;
  /** Tempo extra no simulado: 0 | 25 | 50 (percent). */
  extraTimePercent: number;
}

export interface SchoolHours {
  enabled: boolean;
  /** Minutes from local midnight, e.g. 7*60 = 07:00. */
  startMinutes: number;
  endMinutes: number;
  /** Weekdays silenced, 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
}

export interface Slice7Settings {
  filterPresets: FilterPreset[];
  /** "Quantas horas por dia?" — null until the student answers. */
  hoursPerDay: number | null;
  accessibility: AccessibilityPresets;
  schoolHours: SchoolHours;
}

export const EXTRA_TIME_OPTIONS = [0, 25, 50] as const;
export const HOURS_PER_DAY_OPTIONS = [0.5, 1, 1.5, 2, 3, 4] as const;

/**
 * School-window presets (minutes from local midnight). Two presets
 * share the 07:00 start (420) with different ends, so a window's
 * identity is start+end — keying a list by `start` alone produced
 * React's duplicate-key `420` console error on device (2026-12-27).
 */
export const SCHOOL_WINDOWS = [
  { start: 7 * 60, end: 12 * 60 + 30 },
  { start: 13 * 60, end: 18 * 60 },
  { start: 7 * 60, end: 17 * 60 },
] as const;

export function schoolWindowKey(window: { start: number; end: number }): string {
  return `${window.start}-${window.end}`;
}
export const MAX_FILTER_PRESETS = 12;

export const DEFAULT_SLICE7_SETTINGS: Slice7Settings = {
  filterPresets: [],
  hoursPerDay: null,
  accessibility: {
    easyReading: false,
    highContrast: false,
    readForMe: false,
    extraTimePercent: 0,
  },
  schoolHours: {
    enabled: false,
    startMinutes: 7 * 60,
    endMinutes: 12 * 60 + 30,
    weekdays: [1, 2, 3, 4, 5],
  },
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function clampMinutes(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(23 * 60 + 59, Math.max(0, Math.round(value)))
    : fallback;
}

const DIFFICULTIES = new Set(["easy", "medium", "hard"]);
const QUESTION_TYPES = new Set([
  "multiple_choice",
  "true_false",
  "essay",
  "matching",
  "fill_blank",
]);
const BANK_STATES = new Set(["any", "answered", "unanswered", "wrong"]);
const COMMENTARY_FILTERS = new Set(["any", "with", "without"]);
const PROVENANCE_TIERS = new Set(["official", "unofficial", "own", "ai"]);

/** Sanitize untrusted stored filters; unknown values fall to empty. */
export function parseBankFilters(value: unknown): BankFilters {
  const raw = asRecord(value);
  const text = (field: unknown, max = 200) =>
    typeof field === "string" && field.trim() ? field.trim().slice(0, max) : null;
  const year =
    typeof raw.examYear === "number" &&
    Number.isInteger(raw.examYear) &&
    raw.examYear >= 1900 &&
    raw.examYear <= 2100
      ? raw.examYear
      : null;
  return {
    search: typeof raw.search === "string" ? raw.search.slice(0, 200) : "",
    subjectId: text(raw.subjectId),
    topicId: text(raw.topicId),
    difficulty:
      typeof raw.difficulty === "string" && DIFFICULTIES.has(raw.difficulty)
        ? (raw.difficulty as BankFilters["difficulty"])
        : null,
    type:
      typeof raw.type === "string" && QUESTION_TYPES.has(raw.type)
        ? (raw.type as BankFilters["type"])
        : null,
    banca: text(raw.banca),
    provenanceTier:
      typeof raw.provenanceTier === "string" && PROVENANCE_TIERS.has(raw.provenanceTier)
        ? (raw.provenanceTier as BankFilters["provenanceTier"])
        : null,
    examYear: year,
    orgao: text(raw.orgao),
    cargo: text(raw.cargo),
    area: text(raw.area),
    state:
      typeof raw.state === "string" && BANK_STATES.has(raw.state)
        ? (raw.state as BankFilters["state"])
        : "any",
    bookmarkedOnly: raw.bookmarkedOnly === true,
    commentary:
      typeof raw.commentary === "string" && COMMENTARY_FILTERS.has(raw.commentary)
        ? (raw.commentary as BankFilters["commentary"])
        : "any",
    tagId: text(raw.tagId),
  };
}

export function filtersAreEmpty(filters: BankFilters): boolean {
  return JSON.stringify(filters) === JSON.stringify(EMPTY_BANK_FILTERS);
}

export function parseSlice7Settings(value: unknown): Slice7Settings {
  const raw = asRecord(value);
  const accessibility = asRecord(raw.accessibility);
  const school = asRecord(raw.schoolHours);
  const extra = accessibility.extraTimePercent;
  const hours = raw.hoursPerDay;
  const presetsRaw = Array.isArray(raw.filterPresets) ? raw.filterPresets : [];
  const presets: FilterPreset[] = [];
  for (const entry of presetsRaw) {
    const preset = asRecord(entry);
    if (typeof preset.id !== "string" || !preset.id) continue;
    if (typeof preset.name !== "string" || !preset.name.trim()) continue;
    presets.push({
      id: preset.id,
      name: preset.name.trim().slice(0, 60),
      filters: parseBankFilters(preset.filters),
      createdAt: typeof preset.createdAt === "string" ? preset.createdAt : "",
    });
    if (presets.length >= MAX_FILTER_PRESETS) break;
  }
  const weekdays = Array.isArray(school.weekdays)
    ? [
        ...new Set(
          school.weekdays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6),
        ),
      ]
    : [...DEFAULT_SLICE7_SETTINGS.schoolHours.weekdays];
  const startMinutes = clampMinutes(
    school.startMinutes,
    DEFAULT_SLICE7_SETTINGS.schoolHours.startMinutes,
  );
  let endMinutes = clampMinutes(school.endMinutes, DEFAULT_SLICE7_SETTINGS.schoolHours.endMinutes);
  if (endMinutes <= startMinutes) endMinutes = Math.min(23 * 60 + 59, startMinutes + 60);
  return {
    filterPresets: presets,
    hoursPerDay:
      typeof hours === "number" && Number.isFinite(hours) && hours > 0
        ? Math.min(12, Math.max(0.25, hours))
        : null,
    accessibility: {
      easyReading: bool(accessibility.easyReading, false),
      highContrast: bool(accessibility.highContrast, false),
      readForMe: bool(accessibility.readForMe, false),
      extraTimePercent:
        typeof extra === "number" && (EXTRA_TIME_OPTIONS as readonly number[]).includes(extra)
          ? extra
          : 0,
    },
    schoolHours: {
      enabled: bool(school.enabled, false),
      startMinutes,
      endMinutes,
      weekdays: weekdays.length > 0 ? weekdays : [1, 2, 3, 4, 5],
    },
  };
}

/** Save/replace a preset (same name replaces); newest first, capped. */
export function upsertFilterPreset(
  presets: readonly FilterPreset[],
  preset: FilterPreset,
): FilterPreset[] {
  const nameKey = normalizeSearchText(preset.name);
  const rest = presets.filter(
    (entry) => entry.id !== preset.id && normalizeSearchText(entry.name) !== nameKey,
  );
  return [preset, ...rest].slice(0, MAX_FILTER_PRESETS);
}

export function removeFilterPreset(presets: readonly FilterPreset[], id: string): FilterPreset[] {
  return presets.filter((entry) => entry.id !== id);
}

/**
 * Automatic preset name from the active filters, so saving is one
 * tap with no typing (automation-first). Labels are injected
 * localized strings / entity names.
 */
export function autoPresetName(
  filters: BankFilters,
  labels: {
    subjectName?: string | null;
    topicName?: string | null;
    difficultyLabel?: string | null;
    wrong: string;
    unanswered: string;
    bookmarked: string;
    fallback: string;
  },
): string {
  const parts = [
    labels.subjectName,
    labels.topicName,
    filters.banca,
    filters.examYear ? String(filters.examYear) : null,
    labels.difficultyLabel,
    filters.state === "wrong" ? labels.wrong : null,
    filters.state === "unanswered" ? labels.unanswered : null,
    filters.bookmarkedOnly ? labels.bookmarked : null,
    filters.search.trim() ? `“${filters.search.trim().slice(0, 24)}”` : null,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ").slice(0, 60) : labels.fallback;
}

/* ------------------------------------------------------------------ */
/* Capacity-aware plan: "quantas horas por dia?" + honest re-scope     */
/* ------------------------------------------------------------------ */

export interface CapacityPlan {
  modulesTotal: number;
  studyDays: number;
  minutesPerModule: number;
  /** Minutes/day the full plan needs on study days. */
  requiredMinutesPerDay: number;
  /** Minutes/day the student said they have. */
  capacityMinutesPerDay: number;
  fits: boolean;
  /** Modules that honestly fit before the exam at this capacity. */
  modulesFit: number;
  /** Modules re-scoped out (deferred, not debt). */
  modulesDeferred: number;
  /** Hours/day that would fit everything (rounded up to 0.5h). */
  suggestedHoursPerDay: number;
  /** Study days the full plan would take at this capacity. */
  studyDaysNeeded: number;
}

export function capacityPlan(input: {
  modulesTotal: number;
  studyDays: number;
  hoursPerDay: number;
  minutesPerModule?: number;
}): CapacityPlan {
  const minutesPerModule = input.minutesPerModule ?? 40;
  const modulesTotal = Math.max(0, Math.floor(input.modulesTotal));
  const studyDays = Math.max(0, Math.floor(input.studyDays));
  const capacityMinutesPerDay = Math.max(1, Math.round(input.hoursPerDay * 60));
  const totalMinutes = modulesTotal * minutesPerModule;
  const requiredMinutesPerDay = studyDays > 0 ? Math.ceil(totalMinutes / studyDays) : totalMinutes;
  const modulesFit =
    studyDays > 0
      ? Math.min(modulesTotal, Math.floor((capacityMinutesPerDay * studyDays) / minutesPerModule))
      : 0;
  return {
    modulesTotal,
    studyDays,
    minutesPerModule,
    requiredMinutesPerDay,
    capacityMinutesPerDay,
    fits: modulesFit >= modulesTotal,
    modulesFit,
    modulesDeferred: modulesTotal - modulesFit,
    suggestedHoursPerDay: Math.ceil((requiredMinutesPerDay / 60) * 2) / 2,
    studyDaysNeeded: totalMinutes === 0 ? 0 : Math.ceil(totalMinutes / capacityMinutesPerDay),
  };
}

export interface RescopableAssignment {
  dateKey: string;
  slot: number;
  minutes: number;
}

/**
 * Honest re-scope of reverse-schedule assignments to the student's
 * capacity: keep the highest-priority modules that fit (assignments
 * arrive in priority/interleave order), defer the rest (returned,
 * never silently dropped from the report), and redistribute the
 * kept modules evenly across the plan's study days so no day asks
 * for more than the capacity the student declared.
 */
export function rescopeAssignments<T extends RescopableAssignment>(
  assignments: readonly T[],
  capacityMinutesPerDay: number,
): { kept: T[]; deferred: T[] } {
  if (assignments.length === 0) return { kept: [], deferred: [] };
  const studyDayKeys = [...new Set(assignments.map((entry) => entry.dateKey))].sort();
  const minutesPerModule = assignments[0]?.minutes ?? 40;
  const fit = Math.min(
    assignments.length,
    Math.floor((capacityMinutesPerDay * studyDayKeys.length) / Math.max(1, minutesPerModule)),
  );
  const keptSource = assignments.slice(0, fit);
  const deferred = assignments.slice(fit);
  const slots = new Map<string, number>();
  const kept = keptSource.map((assignment, index) => {
    const dayIndex = Math.min(
      studyDayKeys.length - 1,
      Math.floor((index * studyDayKeys.length) / Math.max(1, keptSource.length)),
    );
    const dateKey = studyDayKeys[dayIndex] ?? assignment.dateKey;
    const slot = slots.get(dateKey) ?? 0;
    slots.set(dateKey, slot + 1);
    return { ...assignment, dateKey, slot };
  });
  return { kept, deferred };
}

/** Extra-time multiplier for simulado timers (accessibility preset). */
export function applyExtraTime(baseSeconds: number, extraTimePercent: number): number {
  const percent = (EXTRA_TIME_OPTIONS as readonly number[]).includes(extraTimePercent)
    ? extraTimePercent
    : 0;
  return Math.round(baseSeconds * (1 + percent / 100));
}

/* ------------------------------------------------------------------ */
/* School-hours mode                                                   */
/* ------------------------------------------------------------------ */

/** Local minutes-from-midnight + weekday for an instant in a zone. */
export function localMinutesAndWeekday(
  instant: Date,
  timeZone: string,
): { dateKey: string; minutes: number; weekday: number } {
  const dateKey = localDateKey(instant, timeZone);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return { dateKey, minutes: hour * 60 + minute, weekday: weekdayOfDateKey(dateKey) };
}

export function isSchoolHoursAt(school: SchoolHours, instant: Date, timeZone: string): boolean {
  if (!school.enabled) return false;
  const { minutes, weekday } = localMinutesAndWeekday(instant, timeZone);
  return (
    school.weekdays.includes(weekday) &&
    minutes >= school.startMinutes &&
    minutes < school.endMinutes
  );
}

/**
 * Silence reminders that would fire during school hours (Lei
 * 15.100/2025 reality: the phone is away anyway). The notification
 * is dropped for that slot — never moved into a guilt catch-up.
 * Timer phase-end alerts are the student's active session and are
 * deliberately not filtered by callers.
 */
export function silenceDuringSchoolHours<T extends { fireAtMs: number }>(
  desired: readonly T[],
  school: SchoolHours,
  timeZone: string,
): T[] {
  if (!school.enabled) return [...desired];
  return desired.filter((entry) => !isSchoolHoursAt(school, new Date(entry.fireAtMs), timeZone));
}

/* ------------------------------------------------------------------ */
/* Day pack + printable one-page summary                               */
/* ------------------------------------------------------------------ */

export interface DayPack {
  dateKey: string;
  dueCardIds: string[];
  errorQuestionIds: string[];
  nextLessonIds: string[];
  /** Human lines for the pack card / printable sheet. */
  lines: string[];
}

export function composeDayPack(input: {
  dateKey: string;
  flashcards: readonly Flashcard[];
  questions: readonly Question[];
  attempts: readonly Attempt[];
  lessons: readonly Lesson[];
  subjects: readonly Subject[];
  nowIso: string;
  labels: {
    dueCards: (count: number) => string;
    errors: (count: number) => string;
    lesson: (title: string, subject: string) => string;
    empty: string;
  };
}): DayPack {
  const subjectName = new Map(input.subjects.map((subject) => [subject.id, subject.name]));
  const dueCards = input.flashcards
    .filter((card) => !card.deletedAt && card.dueAt <= input.nowIso)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .slice(0, 30);
  // Error = the LATEST graded attempt was wrong (Modo escola A):
  // answering right later removes it, and erring again after a
  // right answer brings it back — "errou alguma vez" and "acertou
  // alguma vez" both lie. Most recent error first.
  const latestByQuestion = new Map<string, { isCorrect: boolean; answeredAt: string }>();
  for (const attempt of input.attempts) {
    if (attempt.deletedAt || attempt.isCorrect === null) continue;
    const answeredAt = attempt.answeredAt;
    const current = latestByQuestion.get(attempt.questionId);
    if (!current || answeredAt >= current.answeredAt) {
      latestByQuestion.set(attempt.questionId, { isCorrect: attempt.isCorrect, answeredAt });
    }
  }
  const errorIds = [...latestByQuestion.entries()]
    .filter(([, latest]) => !latest.isCorrect)
    .sort((a, b) => b[1].answeredAt.localeCompare(a[1].answeredAt))
    .map(([questionId]) => questionId);
  const questionById = new Map(input.questions.map((question) => [question.id, question]));
  const errors = errorIds
    .map((questionId) => questionById.get(questionId))
    .filter((question): question is Question => Boolean(question))
    .slice(0, 10);
  const nextLessons = input.lessons
    .filter((lesson) => !lesson.deletedAt && !lesson.completedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .slice(0, 3);
  const lines: string[] = [];
  if (dueCards.length > 0) lines.push(input.labels.dueCards(dueCards.length));
  if (errors.length > 0) lines.push(input.labels.errors(errors.length));
  for (const lesson of nextLessons) {
    lines.push(
      input.labels.lesson(
        lesson.title,
        lesson.subjectId ? (subjectName.get(lesson.subjectId) ?? "") : "",
      ),
    );
  }
  if (lines.length === 0) lines.push(input.labels.empty);
  return {
    dateKey: input.dateKey,
    dueCardIds: dueCards.map((card) => card.id),
    errorQuestionIds: errors.map((question) => question.id),
    nextLessonIds: nextLessons.map((lesson) => lesson.id),
    lines,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Printable one-page summary (HTML the student can open/print/share
 * before school). Hard-capped so it stays one page: title, day pack
 * lines, then summary key lines truncated. No answers: summaries
 * and pack lines only, never flashcard backs or answer keys.
 */
export function printableOnePageHtml(input: {
  title: string;
  dateLabel: string;
  packLines: readonly string[];
  summaries: readonly { title: string; body: string }[];
  footer: string;
}): string {
  const pack = input.packLines.slice(0, 8);
  const sections: string[] = [];
  let budget = 42; // ~lines that fit one A4 page at readable size
  for (const summary of input.summaries.slice(0, 3)) {
    if (budget <= 0) break;
    const lines = summary.body
      .split("\n")
      .map((line) => richTextPlain(line).trim())
      .filter(Boolean)
      .slice(0, Math.max(0, budget));
    budget -= lines.length + 1;
    if (lines.length === 0) continue;
    sections.push(
      `<h2>${escapeHtml(summary.title)}</h2>` +
        lines.map((line) => `<p>${escapeHtml(line.slice(0, 220))}</p>`).join(""),
    );
  }
  return [
    "<!DOCTYPE html>",
    '<html lang="pt-BR"><head><meta charset="utf-8">',
    `<title>${escapeHtml(input.title)}</title>`,
    "<style>@page{size:A4;margin:14mm}body{font-family:sans-serif;color:#111;" +
      "font-size:13px;line-height:1.45}h1{font-size:19px;margin:0 0 2mm}" +
      "h2{font-size:15px;margin:5mm 0 1mm}p{margin:0 0 1.2mm}" +
      "ul{margin:0 0 2mm;padding-left:6mm}footer{margin-top:6mm;color:#555;" +
      "font-size:11px}</style></head><body>",
    `<h1>${escapeHtml(input.title)}</h1>`,
    `<p>${escapeHtml(input.dateLabel)}</p>`,
    `<ul>${pack.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`,
    sections.join(""),
    `<footer>${escapeHtml(input.footer)}</footer>`,
    "</body></html>",
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* TTS queue — "Ouvir revisão"                                         */
/* ------------------------------------------------------------------ */

export type ListenItemKind = "summary" | "error" | "flashcard";

export interface ListenItem {
  id: string;
  kind: ListenItemKind;
  title: string;
  /** Spoken immediately when the item starts. Never an answer. */
  promptText: string;
  /**
   * Spoken only after the student's explicit reveal tap (flashcard
   * back / cloze answer, or an error's correction — Ouvir A
   * 2026-12-29: the error speaks the question first, pauses for
   * recall, and the correction waits for the reveal). Null only
   * when the item is fully speakable (summary).
   */
  revealText: string | null;
}

/**
 * Compose the offline listening queue from on-device content only:
 * saved summaries (notes), errors whose LATEST graded attempt was
 * wrong (answering right later removes the question from the
 * queue; most recent error first), and due flashcards (front
 * spoken, back behind reveal). Interleaved so a walk/commute
 * mixes kinds instead of 30 cards in a row.
 */
export function composeListenQueue(input: {
  notes: readonly Note[];
  questions: readonly Question[];
  attempts: readonly Attempt[];
  flashcards: readonly Flashcard[];
  subjects: readonly Subject[];
  nowIso: string;
  labels: AnswerLabels & {
    summaryTitle: (title: string) => string;
    errorTitle: (subject: string) => string;
    errorIntro: string;
    correctAnswerIntro: string;
    cardTitle: (subject: string) => string;
  };
  limit?: number;
}): ListenItem[] {
  const limit = input.limit ?? 30;
  const subjectName = new Map(input.subjects.map((subject) => [subject.id, subject.name]));
  const summaries: ListenItem[] = input.notes
    .filter((note) => !note.deletedAt && note.body.trim().length > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 8)
    .map((note) => ({
      id: `summary:${note.id}`,
      kind: "summary" as const,
      title: richTextPlain(note.title) || note.title,
      promptText: `${input.labels.summaryTitle(richTextPlain(note.title) || note.title)}. ${richTextPlain(note.body)}`,
      revealText: null,
    }));
  // Latest graded attempt per question decides (Ouvir A): a
  // question answered right after the error leaves the queue, and
  // errors order by recency of that last wrong attempt.
  const latestByQuestion = new Map<string, Attempt>();
  for (const attempt of input.attempts) {
    if (attempt.deletedAt || attempt.isCorrect === null) continue;
    const current = latestByQuestion.get(attempt.questionId);
    const at = attempt.answeredAt ?? attempt.createdAt;
    if (!current || at >= (current.answeredAt ?? current.createdAt)) {
      latestByQuestion.set(attempt.questionId, attempt);
    }
  }
  const errors: ListenItem[] = input.questions
    .filter((question) => {
      const latest = latestByQuestion.get(question.id);
      return latest?.isCorrect === false && !question.qualityFlaggedAt;
    })
    .sort((a, b) => {
      const atA = latestByQuestion.get(a.id);
      const atB = latestByQuestion.get(b.id);
      return (atB?.answeredAt ?? atB?.createdAt ?? "").localeCompare(
        atA?.answeredAt ?? atA?.createdAt ?? "",
      );
    })
    .slice(0, 12)
    .map((question) => {
      const commentary = commentaryText(question);
      const answer = correctAnswerText(question, input.labels);
      return {
        id: `error:${question.id}`,
        kind: "error" as const,
        title: input.labels.errorTitle(subjectName.get(question.subjectId) ?? ""),
        // Two parts (Ouvir A): question first, pause to think,
        // correction only on the explicit reveal — post-attempt by
        // construction, but recall comes before the answer.
        promptText: [input.labels.errorIntro, richTextPlain(question.prompt)]
          .filter(Boolean)
          .join(" "),
        revealText: [
          `${input.labels.correctAnswerIntro} ${answer}.`,
          commentary ? richTextPlain(commentary) : "",
        ]
          .filter(Boolean)
          .join(" "),
      };
    });
  const cards: ListenItem[] = input.flashcards
    .filter((card) => !card.deletedAt && card.dueAt <= input.nowIso)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .slice(0, 20)
    .map((card) => {
      const cloze = parseCloze(card.front);
      return {
        id: `card:${card.id}`,
        kind: "flashcard" as const,
        title: input.labels.cardTitle(subjectName.get(card.subjectId) ?? ""),
        promptText: cloze ? cloze.blankedText : richTextPlain(card.front),
        revealText: cloze
          ? cloze.answers.map((answer) => richTextPlain(answer)).join(". ")
          : richTextPlain(card.back),
      };
    });
  const pools = [summaries, errors, cards];
  const queue: ListenItem[] = [];
  let progressed = true;
  while (queue.length < limit && progressed) {
    progressed = false;
    for (const pool of pools) {
      const next = pool.shift();
      if (next) {
        queue.push(next);
        progressed = true;
        if (queue.length >= limit) break;
      }
    }
  }
  return queue;
}

/* ------------------------------------------------------------------ */
/* Cloze + typed-answer cards                                          */
/* ------------------------------------------------------------------ */

export interface ClozeParse {
  /** Front with each {{cN::answer(::hint)}} replaced by a blank. */
  blankedText: string;
  answers: string[];
  hints: (string | null)[];
}

const CLOZE_PATTERN = /\{\{c\d+::([^}:]+?)(?:::([^}]+?))?\}\}/g;

export function parseCloze(front: string): ClozeParse | null {
  const answers: string[] = [];
  const hints: (string | null)[] = [];
  const blanked = front.replace(CLOZE_PATTERN, (_match, answer: string, hint?: string) => {
    answers.push(answer.trim());
    hints.push(hint?.trim() ? hint.trim() : null);
    return hint?.trim() ? `[… ${hint.trim()}]` : "[…]";
  });
  if (answers.length === 0) return null;
  return { blankedText: richTextPlain(blanked), answers, hints };
}

/** Front with cloze answers filled in — only after the reveal. */
export function clozeFilledText(front: string): string {
  return richTextPlain(front.replace(CLOZE_PATTERN, (_match, answer: string) => answer.trim()));
}

/** Build a cloze front from a sentence + the term to blank (one tap). */
export function makeClozeFront(sentence: string, term: string): string | null {
  const cleanSentence = sentence.trim();
  const cleanTerm = term.trim();
  if (!cleanSentence || !cleanTerm) return null;
  const index = cleanSentence.toLowerCase().indexOf(cleanTerm.toLowerCase());
  if (index === -1) return null;
  const actual = cleanSentence.slice(index, index + cleanTerm.length);
  return `${cleanSentence.slice(0, index)}{{c1::${actual}}}${cleanSentence.slice(index + cleanTerm.length)}`;
}

/**
 * Typed-answer check: diacritics/case/punctuation-insensitive, so
 * "fotossintese" matches "Fotossíntese". Never reveals the answer —
 * the caller shows only right/try-again until the reveal tap.
 */
export function typedAnswerMatches(typed: string, expected: string): boolean {
  const normalize = (value: string) =>
    normalizeSearchText(richTextPlain(value)).replace(/\s+/g, " ").trim();
  const a = normalize(typed);
  const b = normalize(expected);
  return a.length > 0 && a === b;
}

/** Short backs / cloze answers can be typed; long explanations can't. */
export function typedAnswerExpected(card: Pick<Flashcard, "front" | "back">): string | null {
  const cloze = parseCloze(card.front);
  if (cloze) return cloze.answers[0] ?? null;
  const back = richTextPlain(card.back).trim();
  return back.length > 0 && back.length <= 80 && !back.includes("\n") ? back : null;
}

/* ------------------------------------------------------------------ */
/* Anki txt/csv import + export (.apkg lives in src/anki)              */
/* ------------------------------------------------------------------ */

export interface AnkiCard {
  front: string;
  back: string;
  tags: string[];
}

function ankiField(text: string): string {
  // Anki text import with #html:true — emphasis becomes real
  // <b>/<i>/<u> HTML, the rest is escaped, newlines become <br>.
  return inlineFormattingToHtml(text);
}

/**
 * Export flashcards as an Anki-importable text file (tab-separated,
 * Anki header directives). Cloze fronts travel verbatim so Anki's
 * Cloze note type picks them up on import there.
 */
export function exportAnkiText(
  cards: readonly Pick<Flashcard, "front" | "back">[],
  tagsByIndex?: readonly (readonly string[])[],
): string {
  const lines = ["#separator:tab", "#html:true", "#columns:Front\tBack\tTags", "#tags column:3"];
  cards.forEach((card, index) => {
    const tags = (tagsByIndex?.[index] ?? []).join(" ").replace(/\s+/g, "_");
    lines.push(`${ankiField(card.front)}\t${ankiField(card.back)}\t${tags}`);
  });
  return lines.join("\n");
}

function unescapeAnkiField(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .trim();
}

/** Split one CSV line honoring double quotes (RFC 4180 subset). */
export function splitCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i] ?? "";
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else quoted = false;
      } else current += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      fields.push(current);
      current = "";
    } else current += char;
  }
  fields.push(current);
  return fields;
}

export interface AnkiImportResult {
  cards: AnkiCard[];
  skipped: number;
  delimiter: string;
}

/**
 * Parse an Anki text export (or plain txt/csv with front/back[/tags]
 * columns). Header directives (#…) are honored for the separator
 * and skipped; malformed/empty rows are counted, never fatal.
 * Capped so a huge file cannot freeze the phone.
 */
export function parseAnkiText(raw: string, cap = 2000): AnkiImportResult {
  const text = raw.replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/);
  let delimiter: string | null = null;
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith("#")) {
      const separator = line
        .match(/^#separator:(.+)$/i)?.[1]
        ?.trim()
        .toLowerCase();
      if (separator === "tab") delimiter = "\t";
      else if (separator === "comma") delimiter = ",";
      else if (separator === "semicolon") delimiter = ";";
      continue;
    }
    if (line.trim()) dataLines.push(line);
  }
  if (!delimiter) {
    const first = dataLines[0] ?? "";
    delimiter = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  }
  const cards: AnkiCard[] = [];
  let skipped = 0;
  for (const [index, line] of dataLines.entries()) {
    // A spreadsheet header row (Front/Back, Frente/Verso…) is not a card.
    if (index === 0) {
      const head = splitCsvLine(line, delimiter).map((field) =>
        normalizeSearchText(unescapeAnkiField(field)),
      );
      const frontHeads = new Set(["front", "frente", "question"]);
      const backHeads = new Set(["back", "verso", "answer"]);
      if (frontHeads.has(head[0] ?? "") && backHeads.has(head[1] ?? "")) continue;
    }
    if (cards.length >= cap) {
      skipped++;
      continue;
    }
    const fields = splitCsvLine(line, delimiter).map(unescapeAnkiField);
    const front = fields[0] ?? "";
    const back = fields[1] ?? "";
    if (!front || !back || front.length > 10_000 || back.length > 20_000) {
      skipped++;
      continue;
    }
    const tags = (fields[2] ?? "")
      .split(/\s+/)
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 10);
    cards.push({ front, back, tags });
  }
  return { cards, skipped, delimiter };
}

/** Drop imported cards whose front already exists (idempotent import). */
export function dedupeAnkiCards(
  cards: readonly AnkiCard[],
  existingFronts: ReadonlySet<string>,
): { fresh: AnkiCard[]; duplicates: number } {
  const seen = new Set([...existingFronts].map((front) => normalizeSearchText(front)));
  const fresh: AnkiCard[] = [];
  let duplicates = 0;
  for (const card of cards) {
    const key = normalizeSearchText(card.front);
    if (seen.has(key)) duplicates++;
    else {
      seen.add(key);
      fresh.push(card);
    }
  }
  return { fresh, duplicates };
}

/* ------------------------------------------------------------------ */
/* Mind maps from summaries                                            */
/* ------------------------------------------------------------------ */

export interface MindMapNode {
  label: string;
  children: string[];
}

export interface MindMap {
  center: string;
  branches: MindMapNode[];
}

/**
 * Simple visual mind map from a summary note: headings / bold lines
 * / "Termo:" lines become branches, following bullets become leaves.
 * Deterministic, offline, capped for a phone screen; the caller
 * renders center + branches and an accessible text equivalent.
 */
export function mindMapFromSummary(note: Pick<Note, "title" | "body">): MindMap {
  const branches: MindMapNode[] = [];
  let current: MindMapNode | null = null;
  const pushBranch = (label: string): MindMapNode => {
    const node: MindMapNode = { label: label.slice(0, 80), children: [] };
    branches.push(node);
    return node;
  };
  for (const rawLine of note.body.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^#{1,3}\s+(.+)$/)?.[1];
    const bold = line.match(/^\*\*(.+?)\*\*:?\s*(.*)$/);
    const term = line.match(/^([^:]{3,60}):\s+(.+)$/);
    const bullet = line.match(/^[-*•]\s+(.+)$/)?.[1];
    if (heading) {
      current = pushBranch(richTextPlain(heading));
    } else if (bold && branches.length < 8) {
      current = pushBranch(richTextPlain(bold[1] ?? ""));
      const rest = richTextPlain(bold[2] ?? "").trim();
      if (rest && current) current.children.push(rest.slice(0, 120));
    } else if (bullet) {
      if (!current) current = pushBranch(note.title);
      if (current && current.children.length < 5) {
        current.children.push(richTextPlain(bullet).slice(0, 120));
      }
    } else if (term && branches.length < 8) {
      current = pushBranch(richTextPlain(term[1] ?? ""));
      if (current) current.children.push(richTextPlain(term[2] ?? "").slice(0, 120));
    } else if (current && current.children.length < 5) {
      current.children.push(richTextPlain(line).slice(0, 120));
    } else if (branches.length < 8) {
      current = pushBranch(richTextPlain(line).slice(0, 80));
    }
    if (branches.length >= 8 && current && current.children.length >= 5) break;
  }
  return { center: note.title.slice(0, 80), branches: branches.slice(0, 8) };
}

/* ------------------------------------------------------------------ */
/* Widget preparation (standalone-only data contract + deep links)     */
/* ------------------------------------------------------------------ */

/**
 * Deep links the future Android AppWidget will open. The scheme
 * (`gostudy`) and routes already exist; a widget tap lands on the
 * exact section. Documented in docs/WIDGET.md.
 */
export const WIDGET_DEEP_LINKS = {
  daily: "gostudy://practice?section=daily",
  flashcards: "gostudy://practice?section=flashcards&start=1",
  listen: "gostudy://practice?section=listen",
  home: "gostudy://",
} as const;

export interface WidgetSnapshot {
  version: 1;
  updatedAt: string;
  dateKey: string;
  dueCards: number;
  dailyDone: boolean;
  nextLessonTitle: string | null;
  deepLinks: typeof WIDGET_DEEP_LINKS;
}

/**
 * The exact payload a standalone AppWidget provider will read
 * (persisted per profile in schema_meta by the service, refreshed
 * on Home focus). Expo Go cannot host AppWidgets — this prepares
 * the data + links without faking a widget in Expo Go.
 */
export function buildWidgetSnapshot(input: {
  nowIso: string;
  dateKey: string;
  flashcards: readonly Flashcard[];
  lessons: readonly Lesson[];
  dailyDone: boolean;
}): WidgetSnapshot {
  const nextLesson = input.lessons
    .filter((lesson) => !lesson.deletedAt && !lesson.completedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder)[0];
  return {
    version: 1,
    updatedAt: input.nowIso,
    dateKey: input.dateKey,
    dueCards: input.flashcards.filter((card) => !card.deletedAt && card.dueAt <= input.nowIso)
      .length,
    dailyDone: input.dailyDone,
    nextLessonTitle: nextLesson?.title ?? null,
    deepLinks: WIDGET_DEEP_LINKS,
  };
}

export function parseWidgetSnapshot(value: unknown): WidgetSnapshot | null {
  const raw = asRecord(value);
  if (raw.version !== 1 || typeof raw.dateKey !== "string") return null;
  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
    dateKey: raw.dateKey,
    dueCards: typeof raw.dueCards === "number" ? Math.max(0, Math.floor(raw.dueCards)) : 0,
    dailyDone: raw.dailyDone === true,
    nextLessonTitle: typeof raw.nextLessonTitle === "string" ? raw.nextLessonTitle : null,
    deepLinks: WIDGET_DEEP_LINKS,
  };
}

/** Tomorrow's date key helper for day-pack preparation. */
export function nextDateKey(dateKey: string): string {
  return addDaysToDateKey(dateKey, 1);
}

export type { BankFilters, Subject, Topic };
