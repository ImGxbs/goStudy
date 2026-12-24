/**
 * Offline question pack — pure planning/state logic.
 *
 * Gabriel's direction (2026-12-23): the app should proactively keep
 * a useful quantity of the official question bank downloaded on the
 * device, so Praticar/Simulado/bank work offline without a slow
 * first fetch. This module decides, without any native/network/DB
 * import:
 * - how many questions to keep (target + hard storage cap);
 * - how the target is balanced across the goal track's subjects,
 *   difficulties and bancas;
 * - when an automatic download may spend data (Wi-Fi/Ethernet
 *   only — mobile data is never burned silently; a manual tap with
 *   a size estimate is the only cellular path);
 * - the persisted, resumable pack state (survives app kills; a
 *   persisted "downloading" found on cold start means the run was
 *   interrupted and resumes as pending);
 * - which pack questions may be cleared (only pack-downloaded,
 *   unattempted, unbookmarked, unannotated, unedited, unlisted,
 *   untagged ones — everything the student touched is preserved).
 *
 * Pack content is official only (expanded bank + official-archive
 * vestibulinho extraction, runtime fetch, attribution preserved by
 * the existing save path).
 * No AI questions ever enter the pack, so the official-first draw
 * and the 10% AI share cap are untouched.
 */
import type { Difficulty, Question } from "@study-platform/core";
import type { QuestionCandidate } from "@study-platform/discovery";

import type { FillNetworkType } from "../services/device-profile-logic";

/* Target + caps ------------------------------------------------------ */

/**
 * Usable (official, unattempted, in-track) questions to keep ready.
 * 600 ≈ 10 full 60-question simulados or ~2 months of daily sets
 * without repeats, balanced across the track's subjects. At the
 * estimated stored size below that is roughly 1 MB of text — small
 * even on entry Android phones — while the upstream gated pool
 * (thousands per track, 2,401 for vestibulinho similar pool) can
 * actually supply it.
 */
export const OFFLINE_PACK_TARGET = 600;
/** Refill automatically once usable drops below this (80% of target). */
export const OFFLINE_PACK_LOW_WATER = 480;
/** Hard cap on live pack-downloaded questions, whatever the target math says. */
export const OFFLINE_PACK_MAX_QUESTIONS = 800;
/** Hard cap on stored pack text (prompt+explanation+payload bytes). */
export const OFFLINE_PACK_MAX_BYTES = 12 * 1024 * 1024;
/** Candidates requested per foreground chunk (provider max is 60). */
export const OFFLINE_PACK_CHUNK_REQUEST = 60;
/** Automatic run wall-clock cap; the next foreground run resumes. */
export const OFFLINE_PACK_RUN_BUDGET_MS = 10 * 60_000;

/**
 * Size estimates. Stored: prompt + options + provenance explanation
 * of a typical official multiple-choice question. Download: the
 * datasets-server batch carries full rows (including rejected
 * ones), so per kept question the wire cost is several times the
 * stored text. Both are shown to the student as "≈" before any
 * large/manual download; the stored estimate switches to the
 * observed average once the pack has enough questions to measure.
 */
export const OFFLINE_PACK_EST_STORED_BYTES_PER_QUESTION = 1536;
export const OFFLINE_PACK_EST_DOWNLOAD_BYTES_PER_QUESTION = 4096;

export function estimatePackBytes(
  questionCount: number,
  observedBytesPerQuestion?: number | null,
): { storedBytes: number; downloadBytes: number } {
  const count = Math.max(0, Math.trunc(questionCount) || 0);
  const storedPer =
    observedBytesPerQuestion && observedBytesPerQuestion > 0
      ? observedBytesPerQuestion
      : OFFLINE_PACK_EST_STORED_BYTES_PER_QUESTION;
  return {
    storedBytes: Math.round(count * storedPer),
    downloadBytes: count * OFFLINE_PACK_EST_DOWNLOAD_BYTES_PER_QUESTION,
  };
}

/** True when adding `addCount`/`addBytes` would breach a hard cap. */
export function packCapReached(input: {
  packCount: number;
  packBytes: number;
  addCount?: number;
  addBytes?: number;
}): boolean {
  return (
    input.packCount + (input.addCount ?? 0) > OFFLINE_PACK_MAX_QUESTIONS ||
    input.packBytes + (input.addBytes ?? 0) > OFFLINE_PACK_MAX_BYTES
  );
}

/** How many more questions may be added before a cap binds (>= 0). */
export function packRoom(input: { packCount: number; packBytes: number }): number {
  const byCount = OFFLINE_PACK_MAX_QUESTIONS - input.packCount;
  const byBytes = Math.floor(
    (OFFLINE_PACK_MAX_BYTES - input.packBytes) / OFFLINE_PACK_EST_STORED_BYTES_PER_QUESTION,
  );
  return Math.max(0, Math.min(byCount, byBytes));
}

/**
 * Providers whose questions count as pack-usable official content:
 * the expanded bank, ENEM, and Slice 3 official-archive extraction
 * (vestibulinho cadernos downloaded from the banca's own site).
 */
export const OFFLINE_PACK_OFFICIAL_PROVIDERS: readonly string[] = [
  "expanded-bank",
  "enem",
  "official-archive",
];

export function isPackOfficialProvider(aiProvider: string | null | undefined): boolean {
  return (
    aiProvider !== null &&
    aiProvider !== undefined &&
    OFFLINE_PACK_OFFICIAL_PROVIDERS.includes(aiProvider)
  );
}

/** Manifest edition key recorded once extraction was attempted. */
export function extractionEditionKey(banca: string, edition: string): string {
  return `${banca}:${edition}`;
}

export interface PackExtractionSummary {
  banca: string;
  edition: string;
  checked: number;
  alreadyPresent: number;
  newlyExtractable: number;
  blocker: string | null;
  at: string;
}

/* Difficulty mix ----------------------------------------------------- */

/**
 * Desired difficulty share of the usable pool. Vestibulinho /
 * ensino-fundamental official pools are easy-tier bancas, so the
 * mix asks mostly easy with some medium and no hard (the same
 * relaxation Fixação uses there); other tracks keep a ladder with
 * a real hard slice for Desafie-se/Simulado.
 */
export function desiredDifficultyMix(trackId: string | null): Record<Difficulty, number> {
  if (trackId && (trackId.startsWith("vestibulinho-") || trackId === "ensino-fundamental")) {
    return { easy: 0.7, medium: 0.3, hard: 0 };
  }
  return { easy: 0.35, medium: 0.45, hard: 0.2 };
}

/** Difficulty with the largest deficit vs the desired mix (null = none wanted). */
export function mostWantedDifficulty(
  current: Record<Difficulty, number>,
  trackId: string | null,
  subjectTarget: number,
): Difficulty | null {
  const mix = desiredDifficultyMix(trackId);
  let best: Difficulty | null = null;
  let bestDeficit = 0;
  for (const difficulty of ["easy", "medium", "hard"] as Difficulty[]) {
    const deficit = mix[difficulty] * subjectTarget - current[difficulty];
    if (deficit > bestDeficit) {
      bestDeficit = deficit;
      best = difficulty;
    }
  }
  return best;
}

/* Subject balance ---------------------------------------------------- */

export interface PackSubjectPlan {
  /** Profile subject row the questions are saved under. */
  profileSubjectId: string;
  /** Catalog subject id (drives the materia mapping). */
  catalogSubjectId: string;
  /** Dataset materia to query (primary mapping; never empty here). */
  materia: string;
  /** Official unattempted questions already usable in this subject. */
  usable: number;
  usableByDifficulty: Record<Difficulty, number>;
  /** This subject's share of the target. */
  subjectTarget: number;
  /** subjectTarget - usable, floored at 0. */
  deficit: number;
}

/**
 * Split the target evenly across the track subjects that have
 * honest official coverage (a materia mapping). Subjects without
 * coverage (redação, direito, …) are excluded by the caller and
 * simply get no pack share — never filled with wrong content.
 * Remainder goes to the earliest subjects in track order.
 */
export function subjectTargets(subjectCount: number, target = OFFLINE_PACK_TARGET): number[] {
  if (subjectCount <= 0) return [];
  const base = Math.floor(target / subjectCount);
  const remainder = target - base * subjectCount;
  return Array.from({ length: subjectCount }, (_, index) => base + (index < remainder ? 1 : 0));
}

/**
 * Next subject to fetch for: largest deficit first, track order on
 * ties, skipping subjects already proven exhausted this cycle and
 * subjects already tried in this run (a zero-yield chunk must not
 * loop). Null when every subject is at target/exhausted/tried.
 */
export function nextPackSubject(
  plans: readonly PackSubjectPlan[],
  options: {
    exhaustedSubjectIds?: ReadonlySet<string>;
    triedSubjectIds?: ReadonlySet<string>;
  } = {},
): PackSubjectPlan | null {
  let best: PackSubjectPlan | null = null;
  for (const plan of plans) {
    if (plan.deficit <= 0) continue;
    if (options.exhaustedSubjectIds?.has(plan.catalogSubjectId)) continue;
    if (options.triedSubjectIds?.has(plan.catalogSubjectId)) continue;
    if (!best || plan.deficit > best.deficit) best = plan;
  }
  return best;
}

/** Total usable across plans (the number the target is measured against). */
export function usableTotal(plans: readonly PackSubjectPlan[]): number {
  return plans.reduce((sum, plan) => sum + plan.usable, 0);
}

/**
 * Should an automatic top-up run? Only when the pack is meaningfully
 * consumed (below low water) or a previous fill never completed.
 * A ready pack at/above low water is left alone — no network churn
 * for a handful of questions on every app open.
 */
export function shouldAutoTopUp(input: {
  usable: number;
  status: OfflinePackStatus;
  paused: boolean;
  hasGoal: boolean;
}): boolean {
  if (!input.hasGoal || input.paused) return false;
  if (input.usable >= OFFLINE_PACK_TARGET) return false;
  if (input.status === "ready" || input.status === "exhausted") {
    // Exhausted reopens once consumption drops usable below low
    // water: subjects that were at target may have room again, and
    // if every subject is still exhausted the run ends without
    // spending any data. Capped stays manual (clear frees room).
    return input.usable < OFFLINE_PACK_LOW_WATER;
  }
  if (input.status === "capped") return false;
  return true;
}

/* Candidate selection (difficulty + banca balance) ------------------- */

/**
 * Pick up to `limit` candidates balancing difficulty (toward the
 * desired mix for this subject) and banca (spread across bancas,
 * institution's own banca first when `preferredBancas` is given).
 * Deterministic: score, then externalId. Candidates are official
 * bank rows only — the caller never passes AI/manual content.
 */
export function selectPackCandidates(
  candidates: readonly QuestionCandidate[],
  options: {
    limit: number;
    trackId: string | null;
    subjectTarget: number;
    currentByDifficulty: Record<Difficulty, number>;
    currentBancaCounts: ReadonlyMap<string, number>;
    preferredBancas?: readonly string[];
  },
): QuestionCandidate[] {
  const mix = desiredDifficultyMix(options.trackId);
  const difficultyCounts = { ...options.currentByDifficulty };
  const bancaCounts = new Map(options.currentBancaCounts);
  const preferred = options.preferredBancas ?? [];
  const remaining = [...candidates];
  const picked: QuestionCandidate[] = [];
  while (picked.length < options.limit && remaining.length > 0) {
    let bestIndex = 0;
    let bestScore = -Infinity;
    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index]!;
      const difficultyDeficit =
        mix[candidate.difficulty] * options.subjectTarget - difficultyCounts[candidate.difficulty];
      const banca = candidate.banca ?? "";
      const bancaCount = bancaCounts.get(banca) ?? 0;
      const preferredRank = preferred.indexOf(banca);
      const ownBonus = preferredRank === 0 ? 6 : preferredRank > 0 ? 2 : 0;
      // Difficulty balance dominates; banca spread + own-banca
      // preference break the broad ties a single batch creates. A
      // difficulty outside the desired mix (hard at vestibulinho
      // level) is a last resort, never a balance pick.
      const score =
        difficultyDeficit * 2 -
        Math.min(bancaCount, 15) +
        ownBonus -
        (mix[candidate.difficulty] === 0 ? 500 : 0);
      if (
        score > bestScore ||
        (score === bestScore && candidate.externalId < remaining[bestIndex]!.externalId)
      ) {
        bestScore = score;
        bestIndex = index;
      }
    }
    const [chosen] = remaining.splice(bestIndex, 1);
    picked.push(chosen!);
    difficultyCounts[chosen!.difficulty] += 1;
    const banca = chosen!.banca ?? "";
    bancaCounts.set(banca, (bancaCounts.get(banca) ?? 0) + 1);
  }
  return picked;
}

/* Data-saver gating ---------------------------------------------------- */

export type PackGateDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: "paused" | "no-goal" | "waiting-wifi" | "offline" | "backoff" | "at-target";
    };

/**
 * May a pack download spend data right now?
 *
 * Automatic runs are stricter than ordinary fills: Wi-Fi/Ethernet
 * only, whatever the Wi-Fi-only-fills toggle says, because the pack
 * is a large proactive download — mobile data is never burned
 * silently. A manual "download now" tap is the student's explicit
 * choice (the UI shows the estimated size and asks first on
 * cellular/unknown), so `manualConsent` allows cellular; offline
 * still blocks (nothing to download from) and pause still wins
 * over automatic runs (a manual tap clears pause in the service).
 */
export function packGateDecision(input: {
  hasGoal: boolean;
  paused: boolean;
  usable: number;
  networkType: FillNetworkType;
  isConnected: boolean | null;
  manualConsent: boolean;
  nextRetryAt: string | null;
  nowMs: number;
}): PackGateDecision {
  if (!input.hasGoal) return { allowed: false, reason: "no-goal" };
  if (input.usable >= OFFLINE_PACK_TARGET) return { allowed: false, reason: "at-target" };
  if (input.paused && !input.manualConsent) return { allowed: false, reason: "paused" };
  if (input.isConnected === false || input.networkType === "none") {
    return { allowed: false, reason: "offline" };
  }
  const unmetered = input.networkType === "wifi" || input.networkType === "ethernet";
  if (!unmetered && !input.manualConsent) return { allowed: false, reason: "waiting-wifi" };
  if (!input.manualConsent && input.nextRetryAt) {
    const retryMs = Date.parse(input.nextRetryAt);
    if (Number.isFinite(retryMs) && retryMs > input.nowMs) {
      return { allowed: false, reason: "backoff" };
    }
  }
  return { allowed: true };
}

/** Exponential failure backoff: 1m, 2m, 4m … capped at 30m. */
export function packRetryDelayMs(consecutiveFailures: number): number {
  const failures = Math.max(1, Math.trunc(consecutiveFailures) || 1);
  return Math.min(30 * 60_000, 60_000 * 2 ** (failures - 1));
}

/* Persisted state ------------------------------------------------------ */

export type OfflinePackStatus =
  "idle" | "pending" | "downloading" | "paused" | "ready" | "error" | "exhausted" | "capped";

export interface OfflinePackState {
  version: 1;
  /** Goal track the pack is balanced for (null = no goal yet). */
  trackId: string | null;
  status: OfflinePackStatus;
  /** Student paused the pack; automatic runs stay off until resumed. */
  paused: boolean;
  /**
   * Ids of questions this pack downloaded. The ONLY questions clear
   * may ever touch, and only while untouched (see clear safety).
   * Device-local meta: never exported; the questions themselves
   * travel in .studyprofile as normal imported entities, and an
   * imported profile simply has no pack ownership record, so its
   * questions are never pack-cleared.
   */
  packQuestionIds: string[];
  /** Monotonic chunk counter; rotates the sampling seed per chunk. */
  chunkIndex: number;
  /** Catalog subjects whose upstream pool yielded nothing new. */
  exhaustedSubjectIds: string[];
  /**
   * Vestibulinho editions already extracted (or permanently
   * blocked, e.g. image-only gabarito) on this device, as
   * `banca:edition`. Prevents re-downloading the same caderno PDF
   * every run; dedup-before-save would block everything anyway.
   */
  extractedEditionKeys: string[];
  /** Last extraction checked/present/new accounting (diagnostics). */
  lastExtraction: PackExtractionSummary | null;
  consecutiveFailures: number;
  nextRetryAt: string | null;
  lastRunAt: string | null;
  lastCompletedAt: string | null;
  lastErrorCode: string | null;
  updatedAt: string;
}

export function emptyPackState(nowIso: string): OfflinePackState {
  return {
    version: 1,
    trackId: null,
    status: "idle",
    paused: false,
    packQuestionIds: [],
    chunkIndex: 0,
    exhaustedSubjectIds: [],
    extractedEditionKeys: [],
    lastExtraction: null,
    consecutiveFailures: 0,
    nextRetryAt: null,
    lastRunAt: null,
    lastCompletedAt: null,
    lastErrorCode: null,
    updatedAt: nowIso,
  };
}

const STATUSES: readonly OfflinePackStatus[] = [
  "idle",
  "pending",
  "downloading",
  "paused",
  "ready",
  "error",
  "exhausted",
  "capped",
];

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((entry): entry is string => typeof entry === "string" && !!entry))]
    : [];
}

/**
 * Parse persisted state defensively (corrupt/old JSON = fresh
 * state, never a crash). A persisted "downloading" means the app
 * was killed mid-run: it normalizes to "pending" so the next
 * foreground run resumes from the recorded chunk/ids instead of
 * claiming a background download that does not exist.
 */
export function parsePackState(raw: string | null, nowIso: string): OfflinePackState {
  if (!raw) return emptyPackState(nowIso);
  try {
    const parsed = JSON.parse(raw) as Partial<OfflinePackState>;
    if (parsed.version !== 1) return emptyPackState(nowIso);
    const status =
      typeof parsed.status === "string" && STATUSES.includes(parsed.status as OfflinePackStatus)
        ? (parsed.status as OfflinePackStatus)
        : "idle";
    return {
      version: 1,
      trackId: typeof parsed.trackId === "string" && parsed.trackId ? parsed.trackId : null,
      status: status === "downloading" ? "pending" : status,
      paused: parsed.paused === true,
      packQuestionIds: stringArray(parsed.packQuestionIds),
      chunkIndex:
        typeof parsed.chunkIndex === "number" && Number.isFinite(parsed.chunkIndex)
          ? Math.max(0, Math.trunc(parsed.chunkIndex))
          : 0,
      exhaustedSubjectIds: stringArray(parsed.exhaustedSubjectIds),
      extractedEditionKeys: stringArray(parsed.extractedEditionKeys),
      lastExtraction:
        parsed.lastExtraction &&
        typeof parsed.lastExtraction === "object" &&
        typeof parsed.lastExtraction.banca === "string" &&
        typeof parsed.lastExtraction.edition === "string"
          ? {
              banca: parsed.lastExtraction.banca,
              edition: parsed.lastExtraction.edition,
              checked: Math.max(0, Math.trunc(parsed.lastExtraction.checked) || 0),
              alreadyPresent: Math.max(0, Math.trunc(parsed.lastExtraction.alreadyPresent) || 0),
              newlyExtractable: Math.max(
                0,
                Math.trunc(parsed.lastExtraction.newlyExtractable) || 0,
              ),
              blocker:
                typeof parsed.lastExtraction.blocker === "string"
                  ? parsed.lastExtraction.blocker
                  : null,
              at: typeof parsed.lastExtraction.at === "string" ? parsed.lastExtraction.at : nowIso,
            }
          : null,
      consecutiveFailures:
        typeof parsed.consecutiveFailures === "number" &&
        Number.isFinite(parsed.consecutiveFailures)
          ? Math.max(0, Math.trunc(parsed.consecutiveFailures))
          : 0,
      nextRetryAt: typeof parsed.nextRetryAt === "string" ? parsed.nextRetryAt : null,
      lastRunAt: typeof parsed.lastRunAt === "string" ? parsed.lastRunAt : null,
      lastCompletedAt: typeof parsed.lastCompletedAt === "string" ? parsed.lastCompletedAt : null,
      lastErrorCode: typeof parsed.lastErrorCode === "string" ? parsed.lastErrorCode : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : nowIso,
    };
  } catch {
    return emptyPackState(nowIso);
  }
}

/**
 * Reconcile state with a (possibly new) goal track. Pack ownership
 * survives a goal change (those questions are still pack-downloaded
 * and clearable while untouched); exhaustion marks do not (the new
 * track draws from different bancas/subjects).
 */
export function reconcilePackTrack(
  state: OfflinePackState,
  trackId: string | null,
  nowIso: string,
): OfflinePackState {
  if (state.trackId === trackId) return state;
  return {
    ...state,
    trackId,
    exhaustedSubjectIds: [],
    consecutiveFailures: 0,
    nextRetryAt: null,
    status: trackId ? (state.paused ? "paused" : "pending") : "idle",
    updatedAt: nowIso,
  };
}

/* Clear safety --------------------------------------------------------- */

export interface PackClearPartition {
  /** Pack questions safe to delete now. */
  clearableIds: string[];
  /** Pack questions preserved because the student touched them. */
  preservedIds: string[];
  /** Recorded ids no longer live (already deleted elsewhere). */
  missingIds: string[];
}

/**
 * Partition recorded pack ids for clearing. A question is clearable
 * only when ALL hold: it is still live, official/imported (never a
 * manual/AI/starter question that somehow got recorded), never
 * attempted, not bookmarked, no personal note, never edited, not
 * quality-flagged, and in no question list and carrying no tag.
 * Anything else is preserved — clearing the pack can never delete
 * study history or the student's own content.
 */
export function partitionPackClear(input: {
  packQuestionIds: readonly string[];
  questions: readonly Question[];
  attemptedQuestionIds: ReadonlySet<string>;
  listedQuestionIds: ReadonlySet<string>;
  taggedQuestionIds: ReadonlySet<string>;
}): PackClearPartition {
  const byId = new Map(input.questions.map((question) => [question.id, question]));
  const clearableIds: string[] = [];
  const preservedIds: string[] = [];
  const missingIds: string[] = [];
  for (const id of input.packQuestionIds) {
    const question = byId.get(id);
    if (!question || question.deletedAt) {
      missingIds.push(id);
      continue;
    }
    const untouched =
      question.source === "imported" &&
      (question.aiProvider === "expanded-bank" || question.aiProvider === "official-archive") &&
      !input.attemptedQuestionIds.has(id) &&
      !input.listedQuestionIds.has(id) &&
      !input.taggedQuestionIds.has(id) &&
      !question.bookmarked &&
      !question.personalNote &&
      !question.editedAt &&
      !question.qualityFlaggedAt;
    (untouched ? clearableIds : preservedIds).push(id);
  }
  return { clearableIds, preservedIds, missingIds };
}
