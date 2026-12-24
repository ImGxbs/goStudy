/**
 * Pre-APK dead-video detection + automatic replacement — pure
 * logic. The 866 prebuilt lessons (and every other YouTube
 * lesson) are probed keylessly via oEmbed in small session
 * budgets; a definitive "gone" twice (suspect → dead, confirmed
 * on a later session) triggers a silent in-place replacement
 * that preserves the lesson row, progress, order and topic.
 * Network failure is "unknown" and changes NOTHING — offline is
 * never evidence a video died.
 */
import { normalizeSearchText, type Lesson } from "@study-platform/core";

export type VideoAvailability = "available" | "gone" | "unknown";

/** Probe budget per app session (oEmbed is one tiny request). */
export const VIDEO_HEALTH_PROBE_BUDGET = 24;
/** Replacement searches per session (keyless search is slow). */
export const VIDEO_HEALTH_REPLACEMENT_BUDGET = 2;
/** A suspect is re-probed only after this gap (next session). */
export const VIDEO_HEALTH_SUSPECT_CONFIRM_MS = 6 * 60 * 60 * 1000;
/** An "ok" video is re-probed after this long. */
export const VIDEO_HEALTH_OK_STALE_MS = 30 * 24 * 60 * 60 * 1000;

export interface HealthTransition {
  videoHealth: Lesson["videoHealth"];
  videoHealthFailures: number;
  /** True when the row should be persisted (state or stamp). */
  changed: boolean;
  /** True when this transition makes the lesson replaceable now. */
  replaceNow: boolean;
}

/**
 * State machine. `unknown` (offline/timeout/5xx) never moves the
 * state — not even the checked stamp, so an offline session does
 * not consume the lesson's turn. First definitive gone →
 * suspect; second → dead + replace. Available resets to ok.
 */
export function nextVideoHealth(
  lesson: Pick<Lesson, "videoHealth" | "videoHealthFailures">,
  availability: VideoAvailability,
): HealthTransition {
  if (availability === "unknown") {
    return {
      videoHealth: lesson.videoHealth,
      videoHealthFailures: lesson.videoHealthFailures,
      changed: false,
      replaceNow: false,
    };
  }
  if (availability === "available") {
    return { videoHealth: "ok", videoHealthFailures: 0, changed: true, replaceNow: false };
  }
  // gone
  if (lesson.videoHealth === "dead" || lesson.videoHealth === "suspect") {
    return {
      videoHealth: "dead",
      videoHealthFailures: lesson.videoHealthFailures + 1,
      changed: true,
      replaceNow: true,
    };
  }
  return {
    videoHealth: "suspect",
    videoHealthFailures: lesson.videoHealthFailures + 1,
    changed: true,
    replaceNow: false,
  };
}

/**
 * In-player embed error 100 (video unavailable/private/deleted)
 * is one definitive signal from the official player itself —
 * same transition as a gone probe. Embed-disabled (101/150) is
 * NOT death and never calls this.
 */
export function healthAfterEmbedUnavailable(
  lesson: Pick<Lesson, "videoHealth" | "videoHealthFailures">,
): HealthTransition {
  return nextVideoHealth(lesson, "gone");
}

export interface ReplacementCandidate {
  providerRef: string;
  title: string;
  url: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  channelTitle: string | null;
  viewCount: number | null;
}

function tokens(text: string): Set<string> {
  return new Set(
    normalizeSearchText(text)
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3),
  );
}

/**
 * Pick the best replacement: excludes refs already in the topic
 * and the dead ref, requires a sane lesson duration (3min–2h
 * when known), ranks by title/module token overlap then views.
 * Null when nothing qualifies — the dead lesson stays flagged
 * and a later session retries; nothing fake is substituted.
 */
export function pickReplacementCandidate(
  candidates: readonly ReplacementCandidate[],
  input: {
    lessonTitle: string;
    moduleName: string;
    subjectName: string;
    excludeRefs: ReadonlySet<string>;
  },
): ReplacementCandidate | null {
  const wanted = tokens(`${input.lessonTitle} ${input.moduleName} ${input.subjectName}`);
  let best: { candidate: ReplacementCandidate; score: number } | null = null;
  for (const candidate of candidates) {
    if (!candidate.providerRef || input.excludeRefs.has(candidate.providerRef)) continue;
    if (
      candidate.durationSeconds !== null &&
      (candidate.durationSeconds < 180 || candidate.durationSeconds > 7200)
    ) {
      continue;
    }
    const candidateTokens = tokens(candidate.title);
    let overlap = 0;
    for (const token of candidateTokens) if (wanted.has(token)) overlap += 1;
    if (overlap === 0) continue;
    const views = candidate.viewCount ?? 0;
    const score = overlap * 1_000_000 + Math.min(views, 999_999);
    if (!best || score > best.score) best = { candidate, score };
  }
  return best?.candidate ?? null;
}

/**
 * Attribution line for the replacement: description/path meta is
 * preserved, the old channel credit line is swapped for the new
 * one so credit always matches the video actually shown.
 */
export function replacementAttribution(
  description: string | null,
  channelTitle: string | null,
  replacedNote: string,
): string {
  const lines = (description ?? "").split("\n");
  const kept = lines.filter(
    (line) =>
      !/^Canal:/i.test(line.trim()) &&
      !/^Channel:/i.test(line.trim()) &&
      !line.includes(replacedNote),
  );
  const credit = channelTitle ? `Canal: ${channelTitle} · YouTube` : "YouTube";
  return [...kept.filter((line) => line.trim().length > 0), credit, replacedNote].join("\n");
}

/**
 * Apply a replacement in place: same id/topic/order/progress
 * fields (completedAt, lastOpenedAt, favorite, sortOrder are
 * untouched), new video identity, health reset, provenance of
 * the swap recorded for the "substituída automaticamente" chip.
 */
export function applyReplacement(
  lesson: Lesson,
  candidate: ReplacementCandidate,
  input: { nowIso: string; replacedNote: string },
): Lesson {
  return {
    ...lesson,
    title: candidate.title,
    url: candidate.url,
    providerRef: candidate.providerRef,
    thumbnailUrl: candidate.thumbnailUrl ?? lesson.thumbnailUrl,
    durationSeconds: candidate.durationSeconds ?? lesson.durationSeconds,
    description: replacementAttribution(
      lesson.description,
      candidate.channelTitle,
      input.replacedNote,
    ),
    videoHealth: "ok",
    videoHealthFailures: 0,
    videoHealthCheckedAt: input.nowIso,
    videoReplacedFromRef: lesson.providerRef,
    videoReplacedAt: input.nowIso,
    updatedAt: input.nowIso,
  };
}
