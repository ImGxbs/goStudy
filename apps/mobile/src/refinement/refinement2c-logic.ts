/**
 * Refinement 2 Slice C pure logic (R2.2 in-app lesson playback,
 * R2.3 read-aloud, R2.4 total focus mode, R2.9 guided first
 * opening, R2.11 streak + daily goal completion). No Expo/SQLite/
 * React imports: services and components feed plain values, this
 * module decides embed eligibility, completion, spoken text, focus
 * phases, onboarding state and daily-goal progress.
 *
 * Honesty rules encoded here:
 * - Playback is the OFFICIAL YouTube embed player only
 *   (youtube-nocookie iframe + IFrame Player API). No stream
 *   extraction, no download, no ad skipping: ads/terms of the
 *   embed are respected exactly as YouTube serves them.
 * - Completion comes from embed progress (>=90% or ENDED) when the
 *   embed reports it; otherwise from accumulated playing time vs
 *   the known duration (a stated heuristic), else manual marking.
 *   Owner-disabled embeds (error 101/150) fall back to external
 *   open, never to a workaround.
 * - Read-aloud text never includes answers: callers pass statement
 *   text pre-attempt and explanation text only post-answer; this
 *   module only strips markup/URLs and speaks math in school form.
 * - Focus mode is in-app only. It cannot block other apps and
 *   never traps the user: an emergency exit is always available.
 * - Streak forgiveness is the Stage 8 rule (one freeze day per
 *   calendar week, Q5 approved); no punitive mechanics anywhere.
 */
import {
  addDaysToDateKey,
  parseLessonUrl,
  weekdayOfDateKey,
  type Lesson,
  type Question,
} from "@study-platform/core";

import { parseFirstWinState, type FirstWinState } from "../first-win/first-win-logic";
import { spokenMathText } from "../services/math-logic";
import { richTextPlain } from "../services/rich-text-logic";

/* ------------------------------------------------------------------ */
/* R2.2 In-app lesson playback (official embed only)                   */
/* ------------------------------------------------------------------ */

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

/**
 * YouTube video id for a lesson, from its provider reference first
 * and its URL second. Null for non-YouTube lessons (those keep the
 * external-open behavior).
 */
export function youtubeVideoId(
  lesson: Pick<Lesson, "provider" | "providerRef" | "url">,
): string | null {
  if (
    lesson.provider === "youtube" &&
    lesson.providerRef &&
    YOUTUBE_ID_RE.test(lesson.providerRef)
  ) {
    return lesson.providerRef;
  }
  if (lesson.url) {
    const info = parseLessonUrl(lesson.url);
    if (info?.provider === "youtube" && info.providerRef && YOUTUBE_ID_RE.test(info.providerRef)) {
      return info.providerRef;
    }
  }
  return null;
}

/** Official privacy-enhanced embed URL (no autoplay, inline play). */
export function youtubeEmbedUrl(videoId: string): string {
  const params = new URLSearchParams({
    rel: "0",
    playsinline: "1",
    enablejsapi: "1",
    modestbranding: "1",
  });
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

/**
 * HTML hosting the official embed via the YouTube IFrame Player API.
 * The API script and the player are served by YouTube; ads, captions
 * and controls are YouTube's own. Progress/state/error events are
 * posted to React Native as JSON messages. No media URL is ever
 * extracted or exposed.
 */
export function youtubeEmbedHtml(videoId: string): string {
  const safeId = JSON.stringify(videoId);
  return `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>html,body{margin:0;padding:0;background:#000;height:100%}#player{width:100%;height:100%}</style>
</head><body><div id="player"></div>
<script src="https://www.youtube.com/iframe_api"></script>
<script>
var player = null;
function post(payload) {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(payload));
}
function onYouTubeIframeAPIReady() {
  player = new YT.Player('player', {
    host: 'https://www.youtube-nocookie.com',
    videoId: ${safeId},
    playerVars: { rel: 0, playsinline: 1, modestbranding: 1 },
    events: {
      onReady: function () { post({ type: 'ready', duration: player.getDuration() || 0 }); },
      onStateChange: function (event) {
        post({ type: 'state', state: event.data, currentTime: player.getCurrentTime() || 0, duration: player.getDuration() || 0 });
      },
      onError: function (event) { post({ type: 'error', code: event.data }); }
    }
  });
  setInterval(function () {
    if (!player || !player.getCurrentTime) return;
    var state = player.getPlayerState ? player.getPlayerState() : -1;
    if (state === 1) {
      post({ type: 'progress', currentTime: player.getCurrentTime() || 0, duration: player.getDuration() || 0 });
    }
  }, 5000);
}
</script></body></html>`;
}

export type EmbedMessage =
  | { type: "ready"; duration: number }
  | { type: "state"; state: number; currentTime: number; duration: number }
  | { type: "progress"; currentTime: number; duration: number }
  | { type: "error"; code: number };

/** Parse a WebView message; junk returns null (never throws). */
export function parseEmbedMessage(raw: string): EmbedMessage | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const num = (value: unknown) =>
      typeof value === "number" && Number.isFinite(value) ? value : 0;
    switch (parsed.type) {
      case "ready":
        return { type: "ready", duration: num(parsed.duration) };
      case "state":
        return {
          type: "state",
          state: num(parsed.state),
          currentTime: num(parsed.currentTime),
          duration: num(parsed.duration),
        };
      case "progress":
        return {
          type: "progress",
          currentTime: num(parsed.currentTime),
          duration: num(parsed.duration),
        };
      case "error":
        return { type: "error", code: num(parsed.code) };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** YT.PlayerState values used by the completion rule. */
export const YT_STATE = { ended: 0, playing: 1, paused: 2 } as const;

/**
 * Embed error classification. 101/150 = owner disabled embedding;
 * 100 = not found/private; 5 = HTML5 player error; 2 = bad id.
 * Every error falls back gracefully to external open.
 */
export function embedErrorKind(code: number): "disabled" | "unavailable" | "other" {
  if (code === 101 || code === 150) return "disabled";
  if (code === 100 || code === 2) return "unavailable";
  return "other";
}

/** Fraction of the video that counts as watched-to-the-end. */
export const COMPLETION_FRACTION = 0.9;

export interface WatchProgress {
  /** Furthest embed-reported position, seconds. */
  furthestSeconds: number;
  /** Accumulated seconds actually in the playing state (heuristic). */
  playedSeconds: number;
  /** Best known duration, seconds (embed first, lesson metadata). */
  durationSeconds: number | null;
  completed: boolean;
  updatedAt: string;
}

export function emptyWatchProgress(durationSeconds: number | null, nowIso: string): WatchProgress {
  return {
    furthestSeconds: 0,
    playedSeconds: 0,
    durationSeconds: durationSeconds && durationSeconds > 0 ? durationSeconds : null,
    completed: false,
    updatedAt: nowIso,
  };
}

/**
 * Fold one embed message (plus elapsed playing time since the last
 * tick) into watch progress. Completion: ENDED, or furthest position
 * >= 90% of duration, or — when the embed never reports position —
 * accumulated playing time >= 90% of the known duration. Without a
 * duration there is no automatic completion (manual mark only).
 */
export function applyWatchMessage(
  progress: WatchProgress,
  message: EmbedMessage,
  playedDeltaSeconds: number,
  nowIso: string,
): WatchProgress {
  const next: WatchProgress = {
    ...progress,
    playedSeconds: progress.playedSeconds + Math.max(0, playedDeltaSeconds),
    updatedAt: nowIso,
  };
  if (message.type === "ready" || message.type === "progress" || message.type === "state") {
    if (message.duration > 0) next.durationSeconds = Math.round(message.duration);
  }
  if (message.type === "progress" || message.type === "state") {
    next.furthestSeconds = Math.max(next.furthestSeconds, Math.floor(message.currentTime));
  }
  const duration = next.durationSeconds;
  const ended = message.type === "state" && message.state === YT_STATE.ended;
  if (ended) next.completed = true;
  if (duration && duration > 0) {
    if (next.furthestSeconds >= duration * COMPLETION_FRACTION) next.completed = true;
    if (next.furthestSeconds === 0 && next.playedSeconds >= duration * COMPLETION_FRACTION) {
      next.completed = true;
    }
  }
  return next;
}

/** 0..1 watched fraction for UI, or null when duration is unknown. */
export function watchFraction(progress: WatchProgress): number | null {
  if (progress.completed) return 1;
  if (!progress.durationSeconds || progress.durationSeconds <= 0) return null;
  const seen = Math.max(progress.furthestSeconds, progress.playedSeconds);
  return Math.min(1, seen / progress.durationSeconds);
}

/** Parse the portable watch-progress preference (tolerant, capped). */
export function parseWatchProgressMap(value: unknown): Record<string, WatchProgress> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, WatchProgress> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const num = (field: unknown) =>
      typeof field === "number" && Number.isFinite(field) && field >= 0 ? field : 0;
    out[key] = {
      furthestSeconds: num(record.furthestSeconds),
      playedSeconds: num(record.playedSeconds),
      durationSeconds:
        typeof record.durationSeconds === "number" && record.durationSeconds > 0
          ? record.durationSeconds
          : null,
      completed: record.completed === true,
      updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
    };
  }
  // Cap growth: keep the 300 most recently updated lessons.
  const keys = Object.keys(out);
  if (keys.length > 300) {
    keys
      .sort((a, b) => (out[b]?.updatedAt ?? "").localeCompare(out[a]?.updatedAt ?? ""))
      .slice(300)
      .forEach((key) => delete out[key]);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* R2.3 Read-aloud (device TTS)                                        */
/* ------------------------------------------------------------------ */

export const READ_ALOUD_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const DEFAULT_READ_ALOUD_RATE = 1;

export function parseReadAloudRate(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_READ_ALOUD_RATE;
  return READ_ALOUD_RATES.reduce((best, rate) =>
    Math.abs(rate - parsed) < Math.abs(best - parsed) ? rate : best,
  );
}

export function nextReadAloudRate(rate: number): number {
  const current = parseReadAloudRate(rate);
  const at = READ_ALOUD_RATES.indexOf(current as (typeof READ_ALOUD_RATES)[number]);
  return READ_ALOUD_RATES[(at + 1) % READ_ALOUD_RATES.length] ?? DEFAULT_READ_ALOUD_RATE;
}

/**
 * Prepare text for device TTS: strip markdown/images/URLs (never
 * read a raw link aloud), speak math in its school form via the
 * existing spoken-math labels, collapse whitespace. The caller is
 * responsible for answer safety: statements pre-attempt,
 * explanations only post-answer.
 */
export function spokenText(input: string, locale: string): string {
  const plain = richTextPlain(input)
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return "";
  return spokenMathText(plain, locale).replace(/\s+/g, " ").trim();
}

/**
 * Spoken question statement for pre-attempt read-aloud: prompt plus
 * multiple-choice options labeled A, B, C… — never the correct
 * option, explanation or any answer material.
 */
export function spokenQuestionText(question: Question, locale: string): string {
  const parts = [spokenText(question.prompt, locale)];
  if (question.type === "multiple_choice") {
    question.payload.options.forEach((option, index) => {
      const spoken = spokenText(option, locale);
      if (spoken) parts.push(`${String.fromCharCode(65 + index)}. ${spoken}`);
    });
  }
  return parts.filter(Boolean).join(". ");
}

/**
 * Split spoken text into utterance chunks (device TTS engines cap
 * utterance length). Splits on sentence boundaries first, then on
 * word boundaries; never drops content.
 */
export function chunkSpokenText(text: string, maxChars = 900): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];
  const sentences = trimmed.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [trimmed];
  const chunks: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      push();
      let rest = sentence.trim();
      while (rest.length > maxChars) {
        const cut = rest.lastIndexOf(" ", maxChars);
        const at = cut > maxChars * 0.4 ? cut : maxChars;
        chunks.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      current = rest;
      continue;
    }
    if ((current + sentence).length > maxChars) push();
    current += sentence;
  }
  push();
  return chunks.filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* R2.4 Total focus mode                                               */
/* ------------------------------------------------------------------ */

export type FocusPhase = "focus" | "break" | "longBreak";

/** Hold duration for the deliberate exit (emergency exit is instant). */
export const FOCUS_EXIT_HOLD_MS = 1200;

/**
 * Whether a hold gesture counts as the deliberate exit. A plain tap
 * never exits; the separate emergency-exit button always does.
 */
export function isDeliberateExit(heldMs: number): boolean {
  return heldMs >= FOCUS_EXIT_HOLD_MS;
}

export interface FocusSnapshot {
  phase: FocusPhase;
  /** 0..1 through the current phase, or null when untimed. */
  fraction: number | null;
  remainingSeconds: number | null;
}

/** Focus overlay snapshot from the shared Pomodoro timer state. */
export function focusSnapshot(input: {
  phase: string;
  remainingMs: number | null;
  phaseDurationMs: number;
}): FocusSnapshot {
  const phase: FocusPhase =
    input.phase === "break" ? "break" : input.phase === "longBreak" ? "longBreak" : "focus";
  if (input.remainingMs === null || input.phaseDurationMs <= 0) {
    return { phase, fraction: null, remainingSeconds: null };
  }
  const remaining = Math.max(0, input.remainingMs);
  return {
    phase,
    fraction: Math.min(1, Math.max(0, 1 - remaining / input.phaseDurationMs)),
    remainingSeconds: Math.ceil(remaining / 1000),
  };
}

/* ------------------------------------------------------------------ */
/* R2.9 Guided first opening                                           */
/* ------------------------------------------------------------------ */

export type OnboardingStep = "goal" | "preparing" | "ready" | "done" | "skipped";

export interface OnboardingState {
  step: OnboardingStep;
  trackId: string | null;
  /** Decisions the student made inside the flow (budget: <= 3). */
  decisions: number;
  updatedAt: string;
  /**
   * "Primeira vitória" (2026-12-23): versioned field armed ONLY at
   * the moment of a fresh goal choice after that update. Absent on
   * every pre-existing/imported profile, which is exactly how
   * existing users stay unaffected — never inferred retroactively.
   */
  firstWin?: FirstWinState | null;
}

export const ONBOARDING_DECISION_BUDGET = 3;

export function parseOnboardingState(value: unknown): OnboardingState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const steps: OnboardingStep[] = ["goal", "preparing", "ready", "done", "skipped"];
  if (!steps.includes(record.step as OnboardingStep)) return null;
  return {
    step: record.step as OnboardingStep,
    trackId: typeof record.trackId === "string" && record.trackId ? record.trackId : null,
    decisions:
      typeof record.decisions === "number" && Number.isFinite(record.decisions)
        ? Math.max(0, Math.floor(record.decisions))
        : 0,
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
    firstWin: parseFirstWinState(record.firstWin),
  };
}

/**
 * What Home should show for the first opening. Never a wall: the
 * flow is a card, skippable and resumable; a profile that already
 * has a goal/subjects is never dragged back into it, and the
 * featured hero always has content (goal picker, continue, or the
 * ready card) in every state.
 */
export function onboardingSurface(input: {
  state: OnboardingState | null;
  hasGoal: boolean;
  hasSubjects: boolean;
  hasContinueEntry: boolean;
}): "goal" | "preparing" | "ready" | "none" {
  const { state, hasGoal, hasSubjects, hasContinueEntry } = input;
  if (state?.step === "done" || state?.step === "skipped") {
    // Skipped/done never reappears; the normal hero carries Home.
    return "none";
  }
  if (state?.step === "preparing") return hasContinueEntry ? "ready" : "preparing";
  if (state?.step === "ready") return "ready";
  if (state?.step === "goal") return hasGoal ? "preparing" : "goal";
  // No recorded state: brand-new profile gets the guided card;
  // an existing profile (goal or subjects) is left alone.
  if (!hasGoal && !hasSubjects) return "goal";
  return "none";
}

export function nextOnboardingState(
  current: OnboardingState | null,
  action: "choose-goal" | "modules-ready" | "finish" | "skip" | "resume",
  trackId: string | null,
  nowIso: string,
): OnboardingState {
  const decisions = current?.decisions ?? 0;
  const firstWin = current?.firstWin ?? null;
  switch (action) {
    case "choose-goal":
      return { step: "preparing", trackId, decisions: decisions + 1, updatedAt: nowIso, firstWin };
    case "modules-ready":
      return {
        step: "ready",
        trackId: trackId ?? current?.trackId ?? null,
        decisions,
        updatedAt: nowIso,
        firstWin,
      };
    case "finish":
      return {
        step: "done",
        trackId: trackId ?? current?.trackId ?? null,
        decisions: decisions + 1,
        updatedAt: nowIso,
        firstWin,
      };
    case "skip":
      return {
        step: "skipped",
        trackId: trackId ?? current?.trackId ?? null,
        decisions,
        updatedAt: nowIso,
        firstWin,
      };
    case "resume":
      return {
        step: current?.trackId ? "preparing" : "goal",
        trackId: current?.trackId ?? null,
        decisions,
        updatedAt: nowIso,
        firstWin,
      };
  }
}

/* ------------------------------------------------------------------ */
/* R2.11 Streak + daily goal                                           */
/* ------------------------------------------------------------------ */

export interface DailyGoal {
  minutes: number;
  questions: number;
}

export const DEFAULT_DAILY_GOAL: DailyGoal = { minutes: 25, questions: 10 };
export const DAILY_GOAL_MINUTES_OPTIONS = [10, 15, 25, 40, 60] as const;
export const DAILY_GOAL_QUESTIONS_OPTIONS = [5, 10, 15, 20, 30] as const;

export function parseDailyGoal(value: unknown): DailyGoal {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_DAILY_GOAL };
  const record = value as Record<string, unknown>;
  const pick = (field: unknown, options: readonly number[], fallback: number) => {
    const parsed = typeof field === "number" ? field : Number(field);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
    return options.reduce((best, option) =>
      Math.abs(option - parsed) < Math.abs(best - parsed) ? option : best,
    );
  };
  return {
    minutes: pick(record.minutes, DAILY_GOAL_MINUTES_OPTIONS, DEFAULT_DAILY_GOAL.minutes),
    questions: pick(record.questions, DAILY_GOAL_QUESTIONS_OPTIONS, DEFAULT_DAILY_GOAL.questions),
  };
}

export interface DailyGoalProgress {
  minutes: number;
  questions: number;
  minutesFraction: number;
  questionsFraction: number;
  /** Ring fraction: the fuller of the two gentle paths. */
  fraction: number;
  /** Met when EITHER path reaches its target (never punitive). */
  met: boolean;
}

export function dailyGoalProgress(
  goal: DailyGoal,
  today: { minutes: number; questions: number },
): DailyGoalProgress {
  const minutes = Math.max(0, Math.floor(today.minutes));
  const questions = Math.max(0, Math.floor(today.questions));
  const minutesFraction = goal.minutes > 0 ? Math.min(1, minutes / goal.minutes) : 1;
  const questionsFraction = goal.questions > 0 ? Math.min(1, questions / goal.questions) : 1;
  return {
    minutes,
    questions,
    minutesFraction,
    questionsFraction,
    fraction: Math.max(minutesFraction, questionsFraction),
    met: minutesFraction >= 1 || questionsFraction >= 1,
  };
}

/**
 * Freeze allowance for the current calendar week (Stage 8 rule:
 * one freeze day per week). Reports whether this week's freeze is
 * still available given the active days, so the UI can state it
 * honestly instead of implying a strict streak.
 */
export function freezeAvailableThisWeek(
  activeDays: ReadonlySet<string>,
  todayKey: string,
): boolean {
  const sinceMonday = (weekdayOfDateKey(todayKey) + 6) % 7;
  const monday = addDaysToDateKey(todayKey, -sinceMonday);
  // A freeze is consumed only when it bridges two active days; a
  // simple missed day at the edge of the week consumes nothing yet.
  for (let offset = 0; offset < sinceMonday; offset += 1) {
    const day = addDaysToDateKey(monday, offset);
    const bridged =
      !activeDays.has(day) &&
      activeDays.has(addDaysToDateKey(day, -1)) &&
      activeDays.has(addDaysToDateKey(day, 1));
    if (bridged) return false;
  }
  return true;
}

/**
 * Gentle celebration trigger: goal met today and not yet celebrated
 * today. Reduced-motion callers render it statically (no animation
 * is ever required to understand it).
 */
export function shouldCelebrateDailyGoal(input: {
  met: boolean;
  todayKey: string;
  lastCelebratedKey: string | null;
}): boolean {
  return input.met && input.lastCelebratedKey !== input.todayKey;
}
