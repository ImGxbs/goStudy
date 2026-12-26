/**
 * Online discovery application service: YouTube lesson search
 * keyless by default (InnerTube + community instances, no key, no
 * server), official BYOK optional (key in SecureStore only), and
 * ENEM/OpenTDB question search (no key). Saving goes through the
 * existing Lesson/Question creation paths, only for user-confirmed
 * preview items, with provenance preserved. Keys never reach
 * SQLite, preferences, .studyprofile, or logs.
 */
import * as SecureStore from "expo-secure-store";

import { planIncomingDedup, type Locale, type Question } from "@study-platform/core";
import {
  DiscoveryError,
  getQuestionProvider,
  keylessYoutubeProvider,
  youtubeProvider,
  type LessonCandidate,
  type LessonSearchResult,
  type QuestionCandidate,
  type QuestionSearchRequest,
  type QuestionSearchResult,
} from "@study-platform/discovery";

import { MetaRepository, META_KEYS } from "@study-platform/db";

import { loadApiKey, maskApiKey, removeApiKey, saveApiKey, type SecureKeyStore } from "./ai-logic";
import {
  candidateDedupView,
  candidateProvenance,
  candidateProvenanceLines,
  existingExternalIds,
} from "./discovery-logic";
import { logBestEffortFailure } from "./diagnostics-service";
import { mergeProfileSignal, NETWORK_BUDGETS } from "./network-deadline";
import { assertProfileTokenCurrent, captureProfileToken } from "./profile-guard";
import { getAppDatabase } from "./profile-service";
import { resolveSaveTarget, type SaveTarget } from "./ai-service";
import {
  addLessonToPlaylist,
  createLesson,
  createLessonsBulk,
  loadStudyData,
} from "./content-service";
import { encodePathMeta, type PlannedLesson } from "../catalog/lesson-path-logic";
import { createQuestion, listQuestions, replaceQuestionContent } from "./learning-service";

export const YOUTUBE_KEY_PROVIDER_ID = "youtube";

const secureKeyStore: SecureKeyStore = {
  get: (key) => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value),
  remove: (key) => SecureStore.deleteItemAsync(key),
};

export interface KeyStatus {
  configured: boolean;
  masked: string | null;
}

export async function getYouTubeKeyStatus(): Promise<KeyStatus> {
  try {
    const key = await loadApiKey(secureKeyStore, YOUTUBE_KEY_PROVIDER_ID);
    return { configured: key !== null, masked: key ? maskApiKey(key) : null };
  } catch {
    return { configured: false, masked: null };
  }
}

export async function storeYouTubeKey(rawKey: string): Promise<boolean> {
  return saveApiKey(secureKeyStore, YOUTUBE_KEY_PROVIDER_ID, rawKey);
}

export async function deleteYouTubeKey(): Promise<void> {
  await removeApiKey(secureKeyStore, YOUTUBE_KEY_PROVIDER_ID);
}

async function youtubeKey(): Promise<string> {
  const key = await loadApiKey(secureKeyStore, YOUTUBE_KEY_PROVIDER_ID);
  if (!key) throw new DiscoveryError("missing_key", "No YouTube API key configured.");
  return key;
}

/** Test the saved key (consumes one daily search call). Throws typed. */
export async function testYouTubeConnection(signal?: AbortSignal): Promise<void> {
  const scoped = mergeProfileSignal(signal);
  try {
    await youtubeProvider.testConnection({
      apiKey: await youtubeKey(),
      signal: scoped.signal,
      totalTimeoutMs: NETWORK_BUDGETS.connectionTest,
    });
  } finally {
    scoped.dispose();
  }
}

export type LessonSearchSource = "keyless" | "official";

/** Persisted lesson-search source; keyless unless user chose official. */
export async function getLessonSearchSource(): Promise<LessonSearchSource> {
  try {
    const meta = new MetaRepository(await getAppDatabase());
    return (await meta.get(META_KEYS.lessonSearchSource)) === "official" ? "official" : "keyless";
  } catch (error) {
    logBestEffortFailure("discovery_source_read_failed", error);
    return "keyless";
  }
}

export async function setLessonSearchSource(source: LessonSearchSource): Promise<void> {
  const meta = new MetaRepository(await getAppDatabase());
  await meta.set(META_KEYS.lessonSearchSource, source);
}

/**
 * Search lessons. Default keyless (InnerTube + community-instance
 * fallback, last-good instance cached device-locally); official
 * BYOK only when the user selected it and saved a key.
 */
export async function searchLessonsOnline(
  query: string,
  locale: Locale,
  count: number,
  pageToken?: string | null,
  signal?: AbortSignal,
  source?: LessonSearchSource,
  options?: { totalTimeoutMs?: number },
): Promise<LessonSearchResult> {
  // M4: profile switch / caller exit aborts the fetch chain; the
  // provider package enforces the total budget across sources.
  const scoped = mergeProfileSignal(signal);
  const totalTimeoutMs = options?.totalTimeoutMs ?? NETWORK_BUDGETS.search;
  try {
    const effective = source ?? (await getLessonSearchSource());
    if (effective === "official") {
      return await youtubeProvider.searchLessons(
        { query, locale, count, pageToken: pageToken ?? null },
        { apiKey: await youtubeKey(), signal: scoped.signal, totalTimeoutMs },
      );
    }
    let meta: MetaRepository | null = null;
    let preferredInstance: string | null = null;
    try {
      meta = new MetaRepository(await getAppDatabase());
      preferredInstance = await meta.get(META_KEYS.keylessInstance);
    } catch (error) {
      logBestEffortFailure("keyless_instance_read_failed", error);
      meta = null;
    }
    return await keylessYoutubeProvider.searchLessons(
      { query, locale, count, pageToken: pageToken ?? null },
      {
        signal: scoped.signal,
        totalTimeoutMs,
        preferredInstance,
        onInstanceSuccess: (baseUrl) => {
          if (meta) {
            void meta
              .set(META_KEYS.keylessInstance, baseUrl)
              .catch((error) => logBestEffortFailure("keyless_instance_write_failed", error));
          }
        },
      },
    );
  } finally {
    scoped.dispose();
  }
}

export async function searchQuestionsOnline(
  providerId: string,
  request: QuestionSearchRequest,
  signal?: AbortSignal,
  options?: { totalTimeoutMs?: number },
): Promise<QuestionSearchResult> {
  const provider = getQuestionProvider(providerId);
  if (!provider) throw new DiscoveryError("unavailable", `Unknown provider ${providerId}.`);
  const scoped = mergeProfileSignal(signal);
  try {
    return await provider.searchQuestions(request, {
      signal: scoped.signal,
      ...(options?.totalTimeoutMs !== undefined ? { totalTimeoutMs: options.totalTimeoutMs } : {}),
    });
  } finally {
    scoped.dispose();
  }
}

/* Saving confirmed preview items -------------------------------------- */

export interface LessonSaveTarget {
  subjectId: string | null;
  topicId: string | null;
  playlistId: string | null;
}

/**
 * Save confirmed lesson candidates as normal Lesson entities
 * (provider "youtube", providerRef = video id). Returns saved count.
 * Duplicates were already deselected in preview; the caller passes
 * only confirmed items.
 */
export async function saveLessonCandidates(
  candidates: readonly LessonCandidate[],
  target: LessonSaveTarget,
): Promise<number> {
  const token = captureProfileToken();
  let saved = 0;
  for (const candidate of candidates) {
    assertProfileTokenCurrent(token);
    const lessonId = await createLesson({
      title: candidate.title,
      url: candidate.url,
      kind: "video",
      subjectId: target.subjectId,
      topicId: target.topicId,
      description: candidate.description ?? "",
      provider: "youtube",
      providerRef: candidate.externalId,
      thumbnailUrl: candidate.thumbnailUrl,
      durationSeconds: candidate.durationSeconds,
    });
    if (target.playlistId) {
      await addLessonToPlaylist(target.playlistId, lessonId, saved);
    }
    saved += 1;
  }
  return saved;
}

/**
 * Save planned learning-line lessons: step becomes sortOrder and
 * role/submodule metadata rides the description header (decoded by
 * the module home for role chips; stripped before display).
 */
export async function savePlannedLessons(
  planned: readonly PlannedLesson[],
  target: LessonSaveTarget,
): Promise<number> {
  const token = captureProfileToken();
  let saved = 0;
  for (const entry of planned) {
    assertProfileTokenCurrent(token);
    const candidate = entry.candidate;
    await createLesson({
      title: candidate.title,
      url: candidate.url,
      kind: "video",
      subjectId: target.subjectId,
      topicId: target.topicId,
      description: `${encodePathMeta(entry)}${candidate.description ? `\n${candidate.description}` : ""}`,
      provider: "youtube",
      providerRef: candidate.externalId,
      thumbnailUrl: candidate.thumbnailUrl,
      durationSeconds: candidate.durationSeconds,
      sortOrder: entry.step,
    });
    saved += 1;
  }
  return saved;
}

/**
 * Bulk variant for prebuilt seeding: many modules' planned lessons
 * in one transaction, so choosing a goal makes every subject's
 * learning line instantly watchable.
 */
export async function savePlannedLessonsBulk(
  entries: readonly { planned: readonly PlannedLesson[]; target: LessonSaveTarget }[],
): Promise<number> {
  const token = captureProfileToken();
  /* Dedup guard: concurrent seeding with a stale snapshot must
     never duplicate a module's line. */
  const study = await loadStudyData().catch((error) => {
    logBestEffortFailure("planned_lessons_dedup_read_failed", error);
    return null;
  });
  const existing = new Set(
    (study?.lessons ?? [])
      .filter((lesson) => lesson.topicId && lesson.providerRef)
      .map((lesson) => `${lesson.topicId}:${lesson.providerRef}`),
  );
  const freshEntries = entries.map(({ planned, target }) => ({
    target,
    planned: planned.filter(
      (entry) => !existing.has(`${target.topicId}:${entry.candidate.externalId}`),
    ),
  }));
  const inputs = freshEntries.flatMap(({ planned, target }) =>
    planned.map((entry) => ({
      title: entry.candidate.title,
      url: entry.candidate.url,
      kind: "video" as const,
      subjectId: target.subjectId,
      topicId: target.topicId,
      description: `${encodePathMeta(entry)}${
        entry.candidate.description ? `\n${entry.candidate.description}` : ""
      }`,
      provider: "youtube",
      providerRef: entry.candidate.externalId,
      thumbnailUrl: entry.candidate.thumbnailUrl,
      durationSeconds: entry.candidate.durationSeconds,
      sortOrder: entry.step,
    })),
  );
  assertProfileTokenCurrent(token);
  return createLessonsBulk(inputs);
}

/**
 * Save question candidates into the bank with provenance: source
 * "imported", provider id in aiProvider and license in aiModel (the
 * existing provenance columns), explicit provenanceTier/sourceName
 * (official vs "banco não oficial"), and attribution + source URL +
 * external-id ref appended to the explanation so credit and dedup
 * survive export.
 *
 * Cross-source dedup (Gabriel, 2026-12-23) runs here, the single
 * save path for manual search, Praticar fill, module prep and the
 * offline pack: a candidate duplicating a banked question is
 * blocked, unless it is a better tier — an official copy replaces
 * an unofficial/AI banked copy in place, preserving its id,
 * attempts, bookmark and note. The database never holds the same
 * question twice from two sources.
 */
export async function saveQuestionCandidates(
  candidates: readonly QuestionCandidate[],
  target: SaveTarget,
): Promise<number> {
  return (await saveQuestionCandidatesReturning(candidates, target)).length;
}

export interface SaveQuestionCandidatesReport {
  /** Questions created or replaced in place (the usable copies). */
  questions: Question[];
  /** Candidates blocked as duplicates (batch + bank). */
  duplicatesRemoved: number;
  /** Banked copies replaced by a better-tier incoming copy. */
  replaced: number;
  blocked: number;
  saved: number;
  /**
   * Blocked candidates with the banked copy that blocked them
   * (past exams, 2026-12-26): a question repeated across years
   * still occupies its booklet slot through the banked copy
   * instead of silently dropping the slot. Null when blocked
   * inside the batch (the kept batch copy was saved instead).
   */
  blockedDuplicates: { candidate: QuestionCandidate; existing: Question | null }[];
}

/**
 * Same save path with the dedup report. The offline question pack
 * records exactly which ids it downloaded via the Returning
 * variant, so clear can only ever touch pack-owned questions;
 * replaced copies keep their pre-existing id (not pack-owned
 * creation, but the pack still records it as downloaded content).
 */
export async function saveQuestionCandidatesWithReport(
  candidates: readonly QuestionCandidate[],
  target: SaveTarget,
  options?: {
    /**
     * Bank snapshot the caller already holds (past-exam booklet
     * materialization saves subject group by subject group):
     * re-listing + re-normalizing the whole bank per group was
     * the delay before the first question. The caller must fold
     * each report's questions back into the snapshot.
     */
    existingQuestions?: readonly Question[];
  },
): Promise<SaveQuestionCandidatesReport> {
  const token = captureProfileToken();
  const { subjectId, topicId } = await resolveSaveTarget(target);
  // Fail closed (audit 2026-12-24): without the bank snapshot
  // dedup cannot run, and saving anyway would duplicate the bank.
  // Callers treat this as a fill failure / save error.
  const existing = options?.existingQuestions
    ? [...options.existingQuestions]
    : await listQuestions({ includeQualityFlagged: true });
  const externalIds = existingExternalIds(existing);
  const wrappers = candidates.map((candidate) => ({
    ...candidateDedupView(candidate),
    candidate,
  }));
  const plan = planIncomingDedup(wrappers, existing);
  const questions: Question[] = [];
  const blockedDuplicates: SaveQuestionCandidatesReport["blockedDuplicates"] = [];
  let duplicatesRemoved = plan.duplicatesRemoved;
  let replaced = 0;
  let saved = 0;
  let blocked = plan.blocked;
  for (const action of plan.actions) {
    assertProfileTokenCurrent(token);
    const candidate = action.item.candidate;
    if (action.kind === "block") {
      blockedDuplicates.push({ candidate, existing: action.existing });
      continue;
    }
    // Same external id already banked (prompt may have been edited
    // after import): never save a second copy of the same ref.
    if (externalIds.has(candidate.externalId)) {
      duplicatesRemoved += 1;
      blocked += 1;
      blockedDuplicates.push({
        candidate,
        existing:
          existing.find((question) =>
            question.explanation?.includes(`ref:${candidate.externalId}`),
          ) ?? null,
      });
      continue;
    }
    externalIds.add(candidate.externalId);
    const { provenanceTier, sourceName } = candidateProvenance(candidate);
    const provenance = candidateProvenanceLines(candidate);
    const input = {
      subjectId,
      topicId,
      type: candidate.type,
      prompt: candidate.prompt,
      explanation: candidate.explanation ? `${candidate.explanation}\n\n${provenance}` : provenance,
      difficulty: candidate.difficulty,
      payload: candidate.payload,
      source: "imported" as const,
      aiProvider: candidate.providerId,
      aiModel: candidate.license,
      // R2.14: structured metadata only where the source declares
      // it (expanded banca/year/area, ENEM year/area). Órgão/cargo
      // stay null until a source actually provides them.
      banca: candidate.bancaNome ?? candidate.banca ?? null,
      examYear: candidate.year ?? null,
      orgao: candidate.orgao ?? null,
      cargo: candidate.cargo ?? null,
      area: candidate.area ?? null,
      provenanceTier,
      sourceName,
    };
    if (action.kind === "replace") replaced += 1;
    else saved += 1;
    questions.push(
      action.kind === "replace"
        ? await replaceQuestionContent(action.existing.id, input)
        : await createQuestion(input),
    );
  }
  return { questions, duplicatesRemoved, replaced, blocked, saved, blockedDuplicates };
}

export async function saveQuestionCandidatesReturning(
  candidates: readonly QuestionCandidate[],
  target: SaveTarget,
): Promise<Question[]> {
  return (await saveQuestionCandidatesWithReport(candidates, target)).questions;
}
