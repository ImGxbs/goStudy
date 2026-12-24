/**
 * Pre-APK dead-video repair service. Small session budgets,
 * keyless oEmbed probes, suspect → dead confirmation across
 * sessions, silent in-place replacement preserving progress.
 * Offline-safe: unknown probes change nothing and stop the run
 * early instead of burning the budget. No prompts, no marking,
 * no progress loss — the student just finds a working lesson.
 */
import type { Lesson, Locale } from "@study-platform/core";
import {
  LessonRepository,
  MetaRepository,
  META_KEYS,
  lessonsDueVideoHealthProbe,
  videoHealthCounts,
  type VideoHealthCounts,
} from "@study-platform/db";
import { probeVideoAvailability } from "@study-platform/discovery";

import { loadStudyData } from "./content-service";
import { logBestEffortFailure, logDiagnostic } from "./diagnostics-service";
import { searchLessonsOnline } from "./discovery-service";
import { isNetworkFillBlocked } from "./data-saver-service";
import { NETWORK_BUDGETS, startNetworkOperation } from "./network-deadline";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "./profile-guard";
import { getAppDatabase } from "./profile-service";
import {
  applyReplacement,
  healthAfterEmbedUnavailable,
  nextVideoHealth,
  pickReplacementCandidate,
  VIDEO_HEALTH_OK_STALE_MS,
  VIDEO_HEALTH_PROBE_BUDGET,
  VIDEO_HEALTH_REPLACEMENT_BUDGET,
  VIDEO_HEALTH_SUSPECT_CONFIRM_MS,
} from "./video-health-logic";

export type { VideoHealthCounts };

export interface VideoHealthSummary {
  probed: number;
  ok: number;
  suspect: number;
  dead: number;
  replaced: number;
  unknown: number;
  counts: VideoHealthCounts | null;
  ranAt: string;
}

const REPLACED_NOTE = "Vídeo substituído automaticamente (o original saiu do ar).";

let ranThisSession = false;

async function context(token: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return {
    ...ctx,
    lessons: new LessonRepository(ctx.driver),
    meta: new MetaRepository(ctx.driver),
  };
}

export async function loadVideoHealthCounts(): Promise<VideoHealthCounts | null> {
  const ctx = await context(captureProfileToken());
  if (!ctx) return null;
  return videoHealthCounts(ctx.driver, ctx.profileId).catch((error) => {
    logBestEffortFailure("video_health_counts_failed", error);
    return null;
  });
}

async function replaceDeadLesson(
  ctx: NonNullable<Awaited<ReturnType<typeof context>>>,
  lesson: Lesson,
  locale: Locale,
  operation: ReturnType<typeof startNetworkOperation>,
): Promise<boolean> {
  const study = await loadStudyData();
  if (!study) return false;
  const topic = study.topics.find((entry) => entry.id === lesson.topicId);
  const subject = study.subjects.find((entry) => entry.id === lesson.subjectId);
  const excludeRefs = new Set(
    study.lessons
      .filter((entry) => entry.topicId === lesson.topicId && entry.providerRef)
      .map((entry) => entry.providerRef as string),
  );
  if (lesson.providerRef) excludeRefs.add(lesson.providerRef);
  const query = [subject?.name, topic?.name, lesson.title].filter(Boolean).join(" ");
  let candidates;
  try {
    const result = await searchLessonsOnline(query, locale, 10, null, operation.signal, undefined, {
      totalTimeoutMs: Math.min(operation.remainingMs(), NETWORK_BUDGETS.search),
    });
    candidates = result.candidates;
  } catch (error) {
    logBestEffortFailure("video_replacement_search_failed", error);
    return false;
  }
  const picked = pickReplacementCandidate(
    candidates.map((candidate) => ({
      providerRef: candidate.externalId,
      title: candidate.title,
      url: candidate.url,
      thumbnailUrl: candidate.thumbnailUrl,
      durationSeconds: candidate.durationSeconds,
      channelTitle: candidate.channelTitle,
      viewCount: candidate.viewCount ?? null,
    })),
    {
      lessonTitle: lesson.title,
      moduleName: topic?.name ?? "",
      subjectName: subject?.name ?? "",
      excludeRefs,
    },
  );
  if (!picked) return false;
  assertProfileTokenCurrent(operation.token);
  await ctx.lessons.upsert(
    applyReplacement(lesson, picked, {
      nowIso: new Date().toISOString(),
      replacedNote: REPLACED_NOTE,
    }),
  );
  logDiagnostic("info", "video_replaced", undefined, `lesson ${lesson.id} replaced`);
  return true;
}

/**
 * One repair run. Session-once unless forced (Settings manual
 * refresh / embed-unavailable trigger). Returns null when there
 * is no profile or the session budget was already spent.
 */
export async function runVideoHealthRepair(
  locale: Locale,
  options?: { force?: boolean; signal?: AbortSignal },
): Promise<VideoHealthSummary | null> {
  if (ranThisSession && !options?.force) return null;
  // Slice 3 data saver: background probes wait for Wi-Fi; a forced
  // run is an explicit user tap and is never gated. Not marked as
  // ran, so a later Wi-Fi foreground run still happens.
  if (!options?.force && (await isNetworkFillBlocked())) return null;
  ranThisSession = true;
  const token = captureProfileToken();
  const ctx = await context(token);
  if (!ctx) return null;
  const operation = startNetworkOperation({
    totalMs: NETWORK_BUDGETS.videoHealthRun,
    token,
    parentSignal: options?.signal,
  });
  const summary: VideoHealthSummary = {
    probed: 0,
    ok: 0,
    suspect: 0,
    dead: 0,
    replaced: 0,
    unknown: 0,
    counts: null,
    ranAt: new Date().toISOString(),
  };
  try {
    const now = Date.now();
    const due = await lessonsDueVideoHealthProbe(ctx.driver, ctx.profileId, {
      suspectBeforeIso: new Date(now - VIDEO_HEALTH_SUSPECT_CONFIRM_MS).toISOString(),
      okBeforeIso: new Date(now - VIDEO_HEALTH_OK_STALE_MS).toISOString(),
      cap: VIDEO_HEALTH_PROBE_BUDGET,
    });
    let consecutiveUnknown = 0;
    const deadQueue: Lesson[] = [];
    // Polite concurrency: 4 oEmbed probes at a time.
    for (let index = 0; index < due.length; index += 4) {
      if (operation.expired() || consecutiveUnknown >= 4) break;
      const batch = due.slice(index, index + 4);
      const results = await Promise.all(
        batch.map(async (lesson) => {
          if (!lesson.providerRef)
            return { lesson, availability: "unknown" as const, metadata: null };
          try {
            const probe = await probeVideoAvailability(lesson.providerRef, {
              signal: operation.signal,
              totalTimeoutMs: Math.min(operation.remainingMs(), 10_000),
            });
            return { lesson, ...probe };
          } catch (error) {
            logBestEffortFailure("video_health_probe_failed", error);
            return { lesson, availability: "unknown" as const, metadata: null };
          }
        }),
      );
      for (const { lesson, availability, metadata } of results) {
        summary.probed += 1;
        if (availability === "unknown") {
          summary.unknown += 1;
          consecutiveUnknown += 1;
          continue; // offline-safe: no state change at all
        }
        consecutiveUnknown = 0;
        const transition = nextVideoHealth(lesson, availability);
        const nowIso = new Date().toISOString();
        const updated: Lesson = {
          ...lesson,
          videoHealth: transition.videoHealth,
          videoHealthFailures: transition.videoHealthFailures,
          videoHealthCheckedAt: nowIso,
          ...(availability === "available" && metadata
            ? {
                title: metadata.title ?? lesson.title,
                thumbnailUrl: metadata.thumbnailUrl ?? lesson.thumbnailUrl,
              }
            : {}),
          updatedAt: nowIso,
        };
        assertProfileTokenCurrent(token);
        await ctx.lessons
          .upsert(updated)
          .catch((error) => logBestEffortFailure("video_health_write_failed", error));
        if (transition.videoHealth === "ok") summary.ok += 1;
        if (transition.videoHealth === "suspect") summary.suspect += 1;
        if (transition.videoHealth === "dead") {
          summary.dead += 1;
          if (transition.replaceNow) deadQueue.push(updated);
        }
      }
    }
    // Dead lessons that were already dead before this run (probe
    // budget may not have reached them) also queue for repair.
    if (deadQueue.length < VIDEO_HEALTH_REPLACEMENT_BUDGET && !operation.expired()) {
      const study = await loadStudyData();
      for (const lesson of study?.lessons ?? []) {
        if (deadQueue.length >= VIDEO_HEALTH_REPLACEMENT_BUDGET) break;
        if (
          lesson.provider === "youtube" &&
          lesson.videoHealth === "dead" &&
          !deadQueue.some((entry) => entry.id === lesson.id)
        ) {
          deadQueue.push(lesson);
        }
      }
    }
    for (const lesson of deadQueue.slice(0, VIDEO_HEALTH_REPLACEMENT_BUDGET)) {
      if (operation.expired()) break;
      if (await replaceDeadLesson(ctx, lesson, locale, operation)) summary.replaced += 1;
    }
    summary.counts = await videoHealthCounts(ctx.driver, ctx.profileId).catch(() => null);
    await ctx.meta
      .set(`${META_KEYS.videoHealthPrefix}${ctx.profileId}`, JSON.stringify(summary))
      .catch((error) => logBestEffortFailure("video_health_summary_write_failed", error));
    return summary;
  } catch (error) {
    logBestEffortFailure("video_health_run_failed", error);
    return summary;
  } finally {
    operation.dispose();
  }
}

/**
 * Player embed error 100: one definitive unavailable signal.
 * Marks suspect (or dead + immediate repair attempt) and kicks a
 * forced repair run in the background. Embed-disabled never
 * calls this — that video is alive, just not embeddable.
 */
export async function markLessonEmbedUnavailable(lessonId: string, locale: Locale): Promise<void> {
  const token = captureProfileToken();
  const ctx = await context(token);
  if (!ctx) return;
  const lesson = await ctx.lessons.get(lessonId).catch((error) => {
    logBestEffortFailure("video_health_lesson_read_failed", error);
    return null;
  });
  if (!lesson || lesson.provider !== "youtube") return;
  const transition = healthAfterEmbedUnavailable(lesson);
  const nowIso = new Date().toISOString();
  assertProfileTokenCurrent(token);
  await ctx.lessons
    .upsert({
      ...lesson,
      videoHealth: transition.videoHealth,
      videoHealthFailures: transition.videoHealthFailures,
      videoHealthCheckedAt: nowIso,
      updatedAt: nowIso,
    })
    .catch((error) => logBestEffortFailure("video_health_embed_write_failed", error));
  void runVideoHealthRepair(locale, { force: true }).catch((error) =>
    logBestEffortFailure("video_health_embed_repair_failed", error),
  );
}
