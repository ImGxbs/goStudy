/**
 * "Limpar banco local" orchestration (Gabriel, 2026-12-31):
 * downloaded content packs + figure cache + untouched
 * pack-fetched DB questions go; progress, attempts, favorites,
 * notes, flashcards, user-created/imported/AI questions and the
 * embedded factory bank stay. Everything removed is
 * re-downloadable (content-pack check + offline-pack resume).
 *
 * Safe order, each step leaving a readable bank:
 * 1. content packs — active pointer deleted first, subscribers
 *    notified, decoded seed memory released (readers fall back
 *    to the embedded seed, never a half-applied bank);
 * 2. figure cache files;
 * 3. untouched fetched/materialized questions via
 *    clearOfflinePack (fix C: materialized official ref rows
 *    included), which re-partitions fresh, preserves touched, and
 *    leaves the offline pack paused so it does not refill
 *    until the student resumes/downloads it in its card.
 * A failed step is reported and the rest still run; clearing is
 * idempotent, so retrying finishes whatever remained. Attempts
 * and favorites keyed by question id are never touched, and
 * the exposure store is left exactly as it was.
 */
import { logBestEffortFailure } from "../services/diagnostics-service";
import { clearImageCache, imageCacheUsage } from "../services/image-cache-service";
import {
  summarizeLocalBankClear,
  type ClearLocalBankResult,
  type LocalBankClearSummary,
} from "./clear-local-bank-logic";
import { clearInstalledContentPacks, loadContentPackSnapshot } from "./content-pack-service";
import { contentPackStorageUsage } from "./content-pack-store";
import { clearOfflinePack } from "./offline-pack-service";
import { QUESTION_SEED_COUNT } from "./question-seed-logic";

export type { ClearLocalBankResult, LocalBankClearSummary };

/** Fetched-question counts from the offline pack's own snapshot
 * (already computed by its card — no second bank scan here). */
export interface FetchedBankCounts {
  fetchedClearable: number;
  fetchedPreserved: number;
  fetchedClearableBytes: number;
}

/** Real counts/sizes shown before clearing. Synchronous reads. */
export function loadLocalBankClearSummary(fetched: FetchedBankCounts): LocalBankClearSummary {
  const snapshot = loadContentPackSnapshot();
  const packs = contentPackStorageUsage();
  const figures = imageCacheUsage();
  return summarizeLocalBankClear({
    packVersion: snapshot.version,
    packTotalQuestions: snapshot.totalQuestions,
    seedCount: QUESTION_SEED_COUNT,
    packBytes: packs.bytes,
    packDirectories: packs.directories,
    figureCount: figures.count,
    figureBytes: figures.bytes,
    fetchedClearable: fetched.fetchedClearable,
    fetchedPreserved: fetched.fetchedPreserved,
    fetchedClearableBytes: fetched.fetchedClearableBytes,
  });
}

export async function clearLocalBank(fetched: FetchedBankCounts): Promise<ClearLocalBankResult> {
  const before = loadLocalBankClearSummary(fetched);
  const failures: string[] = [];

  let packBytesFreed = 0;
  let packsCleared = false;
  try {
    const packs = await clearInstalledContentPacks();
    packBytesFreed = packs.bytesFreed;
    packsCleared = true;
    if (packs.failures > 0) failures.push("packs");
    // The Praticar fill cache may hold merged pack candidates;
    // drop it too (dynamic: keep the heavy practice graph out
    // of this module's static imports).
    const { releaseSeedFillMemory } = await import("./practice-service");
    releaseSeedFillMemory();
  } catch (error) {
    failures.push("packs");
    logBestEffortFailure("clear_local_bank_packs_failed", error);
  }

  let figuresRemoved = 0;
  let figureBytesFreed = 0;
  try {
    const figures = clearImageCache();
    figuresRemoved = figures.removed;
    figureBytesFreed = figures.bytesFreed;
    if (figures.failures > 0) failures.push("figures");
  } catch (error) {
    failures.push("figures");
    logBestEffortFailure("clear_local_bank_figures_failed", error);
  }

  let fetchedRemoved = 0;
  let fetchedPreserved = before.fetchedPreserved;
  let fetchedBytesFreed = 0;
  try {
    const fetchedResult = await clearOfflinePack();
    fetchedRemoved = fetchedResult.removed;
    fetchedPreserved = fetchedResult.preserved;
    // Text bytes of what was removed, from the pre-clear
    // partition (the clear itself re-partitions authoritatively).
    fetchedBytesFreed =
      before.fetchedClearable > 0
        ? Math.round((before.fetchedClearableBytes * fetchedRemoved) / before.fetchedClearable)
        : 0;
  } catch (error) {
    failures.push("fetched");
    logBestEffortFailure("clear_local_bank_fetched_failed", error);
  }

  return {
    packVersionRemoved: packsCleared ? before.packVersion : 0,
    packQuestionsRemoved: packsCleared ? before.packQuestionCount : 0,
    packBytesFreed,
    figuresRemoved,
    figureBytesFreed,
    fetchedRemoved,
    fetchedPreserved,
    fetchedBytesFreed,
    seedCount: QUESTION_SEED_COUNT,
    failures,
  };
}
