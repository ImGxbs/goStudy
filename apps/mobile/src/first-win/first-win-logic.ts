/**
 * "Primeira vitória" (first win) pure logic — Gabriel chose this
 * front on 2026-12-23 (docs/NEXT-FRONT-PROPOSALS.md front 1,
 * docs/FIRST-WIN.md). No Expo/SQLite/React imports: services and
 * components feed plain values, this module decides which starter
 * pack a track gets, whether a profile may be armed, how the
 * first-week arc reads, and how the 3 warm-up answers calibrate
 * tomorrow (invisibly — never labeled a test).
 *
 * Safety rules encoded here:
 * - First win is armed ONLY at the moment of a fresh goal choice
 *   made after this update (`canArmFirstWin`): a profile that
 *   already has subjects or a goal, or whose onboarding is
 *   preparing/ready/done (including an imported "preparing"
 *   profile with no local track), is never armed retroactively.
 * - Starter questions/flashcards are original goStudy warm-up
 *   content (`aiProvider: "gostudy-starter"`), never banca/official
 *   material, and must not count toward module completeness or
 *   enter Desafie-se/Simulado (`isStarterContent`).
 * - Three correct answers mean "começou" (started/learning),
 *   never "mastered": Elo/mastery derive from the real attempts.
 */
import { addDaysToDateKey } from "@study-platform/core";

import { trackById, trackSubjects } from "../catalog/catalog-logic";
import { prebuiltModule } from "../catalog/prebuilt-logic";
import { dateKeyDiff, ifThenPlanById, type IfThenPlanId } from "../retention/slice5-logic";
import {
  STARTER_AI_MODEL,
  STARTER_AI_PROVIDER,
  starterPackById,
  type FirstWinPackId,
  type StarterPack,
} from "./first-win-content";

export type { FirstWinPackId, StarterPack };
export { starterPackById };

export { STARTER_AI_MODEL, STARTER_AI_PROVIDER };

/** True for seeded first-win questions/flashcards. */
export function isStarterContent(entry: { aiProvider?: string | null }): boolean {
  return entry.aiProvider === STARTER_AI_PROVIDER;
}

/* Pack selection ------------------------------------------------------- */

/**
 * The 13 tracks collapse to 3 starter packs, keyed by each track's
 * first module: ENEM/vestibulares/ensino-médio start at Matemática
 * básica, concursos at Interpretação de texto, ensino fundamental
 * and the 8 vestibulinhos at Leitura e interpretação (age-
 * appropriate). Unknown tracks get no pack (never guess).
 */
export function packIdForTrack(trackId: string): FirstWinPackId | null {
  switch (trackId) {
    case "enem":
    case "vestibulares":
    case "ensino-medio":
      return "mat-operacoes";
    case "concursos":
      return "por-ideia-central";
    case "ensino-fundamental":
      return "pef-inferencia";
    default:
      return trackId.startsWith("vestibulinho-") && trackById(trackId) ? "pef-inferencia" : null;
  }
}

export function packForTrack(trackId: string): StarterPack | null {
  const packId = packIdForTrack(trackId);
  return packId ? starterPackById(packId) : null;
}

/**
 * Title of the track's first prebuilt lesson (first subject, first
 * module, first lesson of the shipped line), shown on the goal
 * card so the choice already names where studying starts. Null
 * when the catalog has no line for it.
 */
export function firstLessonTitleForTrack(trackId: string): string | null {
  const track = trackById(trackId);
  if (!track) return null;
  const subject = trackSubjects(track)[0];
  const catalogModule = subject?.modules[0];
  if (!subject || !catalogModule) return null;
  const line = prebuiltModule(subject.id, catalogModule.id);
  return line?.l[0]?.[1] ?? null;
}

/* Arming (existing-profile safety) ------------------------------------- */

export type OnboardingStepLike = "goal" | "preparing" | "ready" | "done" | "skipped" | null;

/**
 * Whether a goal choice happening RIGHT NOW may arm first win.
 * Fresh means: no subjects yet, no goal yet, and onboarding has
 * not already moved past the choice (preparing/ready/done are
 * existing profiles — including imported ones — and are never
 * armed retroactively). A student who chose "só explorar"
 * (skipped) with still no subjects/goal is still fresh when they
 * later pick a goal.
 */
export function canArmFirstWin(input: {
  onboardingStep: OnboardingStepLike;
  hasSubjects: boolean;
  hasGoal: boolean;
}): boolean {
  if (input.hasSubjects || input.hasGoal) return false;
  return (
    input.onboardingStep === null ||
    input.onboardingStep === "goal" ||
    input.onboardingStep === "skipped"
  );
}

/* Persisted state (rides the portable onboarding preference) ----------- */

export type FirstWinStatus = "armed" | "in-progress" | "won" | "skipped";
export type FirstWinStep = "concept" | "questions" | "victory";
/**
 * End-of-victory choice (theory item 2): one of the 3 ready
 * if–then plans. "wake" is the legacy morning preset from
 * before the plans existed — still parsed so an already-won
 * profile's stored choice/reminder never breaks.
 */
export type FirstWinIntentionId = IfThenPlanId | "wake";

export interface FirstWinTomorrowLesson {
  lessonId: string;
  title: string;
  subjectName: string;
  moduleName: string | null;
}

export interface FirstWinReminder {
  /** Local date key the reminder fires on (tomorrow at choice time). */
  dateKey: string;
  hour: number;
  minute: number;
  /** Exact notification copy the student previewed before opting in. */
  title: string;
  body: string;
  lessonTitle: string;
}

export interface FirstWinFunnelEvent {
  event: string;
  at: string;
}

export interface FirstWinState {
  version: 1;
  status: FirstWinStatus;
  trackId: string;
  packId: FirstWinPackId;
  /** ISO instant of the fresh goal choice that armed this. */
  chosenAt: string;
  /** Local date key of day 0 (the choice day). */
  chosenDateKey: string;
  step: FirstWinStep;
  /** Day-0 answers in order (length <= 3); true = correct. */
  answered: boolean[];
  /** Optional reserve-variant answers, in the order attempted. */
  reserveAnswered: boolean[];
  /** Seeded question ids: 3 day-0 first, then 3 reserve variants. */
  questionIds: string[];
  flashcardIds: string[];
  tomorrowLesson: FirstWinTomorrowLesson | null;
  intentionId: FirstWinIntentionId | null;
  reminder: FirstWinReminder | null;
  wonAt: string | null;
  /** Device-local funnel log; exported only on explicit tap. */
  funnel: FirstWinFunnelEvent[];
}

const FUNNEL_CAP = 40;

export function appendFunnel(
  funnel: readonly FirstWinFunnelEvent[],
  event: string,
  atIso: string,
): FirstWinFunnelEvent[] {
  if (funnel.some((entry) => entry.event === event)) return [...funnel];
  return [...funnel, { event, at: atIso }].slice(-FUNNEL_CAP);
}

function boolArray(value: unknown, cap: number): boolean[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is boolean => typeof entry === "boolean").slice(0, cap);
}

function stringArray(value: unknown, cap: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
    .slice(0, cap);
}

/** Tolerant parse of the versioned first-win field; junk -> null. */
export function parseFirstWinState(value: unknown): FirstWinState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.version !== 1) return null;
  const statuses: FirstWinStatus[] = ["armed", "in-progress", "won", "skipped"];
  const steps: FirstWinStep[] = ["concept", "questions", "victory"];
  if (!statuses.includes(record.status as FirstWinStatus)) return null;
  if (!steps.includes(record.step as FirstWinStep)) return null;
  if (typeof record.trackId !== "string" || !record.trackId) return null;
  const pack = typeof record.packId === "string" ? starterPackById(record.packId) : null;
  if (!pack) return null;
  if (
    typeof record.chosenDateKey !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(record.chosenDateKey)
  ) {
    return null;
  }
  const tomorrow = record.tomorrowLesson as Record<string, unknown> | null;
  const reminder = record.reminder as Record<string, unknown> | null;
  const funnelRaw = Array.isArray(record.funnel) ? record.funnel : [];
  return {
    version: 1,
    status: record.status as FirstWinStatus,
    trackId: record.trackId,
    packId: pack.id,
    chosenAt: typeof record.chosenAt === "string" ? record.chosenAt : "",
    chosenDateKey: record.chosenDateKey,
    step: record.step as FirstWinStep,
    answered: boolArray(record.answered, 3),
    reserveAnswered: boolArray(record.reserveAnswered, 3),
    questionIds: stringArray(record.questionIds, 6),
    flashcardIds: stringArray(record.flashcardIds, 3),
    tomorrowLesson:
      tomorrow &&
      typeof tomorrow === "object" &&
      typeof tomorrow.lessonId === "string" &&
      typeof tomorrow.title === "string"
        ? {
            lessonId: tomorrow.lessonId,
            title: tomorrow.title,
            subjectName: typeof tomorrow.subjectName === "string" ? tomorrow.subjectName : "",
            moduleName: typeof tomorrow.moduleName === "string" ? tomorrow.moduleName : null,
          }
        : null,
    intentionId:
      record.intentionId === "wake" || ifThenPlanById(record.intentionId)
        ? (record.intentionId as FirstWinIntentionId)
        : null,
    reminder:
      reminder &&
      typeof reminder === "object" &&
      typeof reminder.dateKey === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(reminder.dateKey) &&
      typeof reminder.title === "string" &&
      typeof reminder.body === "string"
        ? {
            dateKey: reminder.dateKey,
            hour:
              typeof reminder.hour === "number"
                ? Math.min(23, Math.max(0, Math.floor(reminder.hour)))
                : 19,
            minute:
              typeof reminder.minute === "number"
                ? Math.min(59, Math.max(0, Math.floor(reminder.minute)))
                : 30,
            title: reminder.title,
            body: reminder.body,
            lessonTitle: typeof reminder.lessonTitle === "string" ? reminder.lessonTitle : "",
          }
        : null,
    wonAt: typeof record.wonAt === "string" ? record.wonAt : null,
    funnel: funnelRaw
      .filter(
        (entry): entry is FirstWinFunnelEvent =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as FirstWinFunnelEvent).event === "string" &&
          typeof (entry as FirstWinFunnelEvent).at === "string",
      )
      .slice(-FUNNEL_CAP),
  };
}

/* Calibration (invisible diagnostic) ----------------------------------- */

export type FirstWinCalibration = "steady" | "building" | "supported";

/**
 * How tomorrow is pitched from the 3 warm-up answers. This only
 * chooses copy/next-step emphasis (lesson first vs. flashcards
 * first, gentle vs. confident) — difficulty itself is calibrated
 * by the existing Elo/mastery derivation from the real attempts.
 * Never shown to the student as a score or a test result.
 */
export function calibrationFor(answered: readonly boolean[]): FirstWinCalibration {
  const correct = answered.filter(Boolean).length;
  if (answered.length >= 3 && correct === 3) return "steady";
  if (correct >= 2) return "building";
  return "supported";
}

/* First-week arc -------------------------------------------------------- */

export type FirstWeekMilestoneId = "win" | "flashcards" | "milestone" | "recap";

export interface FirstWeekMilestone {
  id: FirstWeekMilestoneId;
  /** Days after day 0 (0, 1, 3, 7). */
  dayOffset: number;
  dateKey: string;
  state: "done" | "today" | "upcoming" | "past";
}

export interface FirstWeekArc {
  /** 0 on the choice day; negative before it (clock skew), >7 after. */
  dayOffset: number;
  /** Endowed progress: day 1 of 7 is pre-checked on day 0. */
  dayOfSeven: number;
  milestones: FirstWeekMilestone[];
  /** What today asks for, if anything (reading only, no new tasks). */
  todayKind: FirstWeekMilestoneId | "lesson" | null;
}

/**
 * The first-week arc as a pure reading of chosenAt + what already
 * happened (win, flashcard review). It creates no tasks and no
 * duplicates: D1 points at the seeded flashcards' review, D3 is a
 * short-session milestone, D7 is a recap of the starter attempts.
 */
export function firstWeekArc(input: {
  chosenDateKey: string;
  todayKey: string;
  won: boolean;
  flashcardsReviewed: boolean;
}): FirstWeekArc {
  const dayOffset = dateKeyDiff(input.chosenDateKey, input.todayKey);
  const defs: { id: FirstWeekMilestoneId; dayOffset: number; done: boolean }[] = [
    { id: "win", dayOffset: 0, done: input.won },
    { id: "flashcards", dayOffset: 1, done: input.flashcardsReviewed },
    { id: "milestone", dayOffset: 3, done: false },
    { id: "recap", dayOffset: 7, done: false },
  ];
  const milestones = defs.map((def) => ({
    id: def.id,
    dayOffset: def.dayOffset,
    dateKey: addDaysToDateKey(input.chosenDateKey, def.dayOffset),
    state: def.done
      ? ("done" as const)
      : def.dayOffset === dayOffset
        ? ("today" as const)
        : def.dayOffset > dayOffset
          ? ("upcoming" as const)
          : ("past" as const),
  }));
  const todayKind: FirstWeekArc["todayKind"] =
    dayOffset < 0 || dayOffset > 7
      ? null
      : dayOffset === 0
        ? input.won
          ? "lesson"
          : "win"
        : dayOffset === 1
          ? "flashcards"
          : dayOffset === 3
            ? "milestone"
            : dayOffset === 7
              ? "recap"
              : "lesson";
  return {
    dayOffset,
    dayOfSeven: Math.min(7, Math.max(1, dayOffset + 1)),
    milestones,
    todayKind,
  };
}

/* Home surface ---------------------------------------------------------- */

/**
 * Session-1 Home (armed/in-progress): one hero CTA into the
 * session, secondaries suppressed until the win. After the win,
 * the first-week arc card rides Home through day 7. Skipped
 * ("só explorar") releases Home back to normal immediately.
 */
export function firstWinHomeMode(
  state: FirstWinState | null,
  todayKey: string,
): "session1" | "week" | "none" {
  if (!state) return "none";
  if (state.status === "armed" || state.status === "in-progress") return "session1";
  if (state.status === "won") {
    const offset = dateKeyDiff(state.chosenDateKey, todayKey);
    return offset >= 0 && offset <= 7 ? "week" : "none";
  }
  return "none";
}
