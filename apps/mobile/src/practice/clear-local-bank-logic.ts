/**
 * Clear-local-bank summary logic (Gabriel, 2026-12-31): pure
 * decisions for "Limpar banco local" — what counts as downloaded
 * (content packs + figure cache + untouched pack-fetched DB
 * questions), when the device is already at the factory bank,
 * and how much space clearing frees. No native/DB imports: the
 * service feeds real counts in, the card renders what this
 * module decides.
 *
 * Fetched/cached questions are exactly the offline pack's
 * clearable partition (pack-downloaded, untouched): attempted,
 * favorited, noted, edited, listed, tagged, manual, AI-saved
 * and user-imported questions are never clearable here.
 */

export interface LocalBankClearInput {
  /** Installed content-pack version (0 = embedded only). */
  packVersion: number;
  /** Merged bank total with packs applied (seed count when none). */
  packTotalQuestions: number;
  /** Embedded factory bank size. */
  seedCount: number;
  /** Bytes of pack/staging directories + active pointer on disk. */
  packBytes: number;
  /** pack/staging directories present (incl. stale leftovers). */
  packDirectories: number;
  figureCount: number;
  figureBytes: number;
  /** Untouched pack-fetched DB questions clearing would remove. */
  fetchedClearable: number;
  /** Pack-fetched questions preserved because the student touched them. */
  fetchedPreserved: number;
  /** Stored text bytes of the clearable fetched questions. */
  fetchedClearableBytes: number;
}

export interface LocalBankClearSummary extends LocalBankClearInput {
  /** Questions the packs add over the embedded seed (>= 0). */
  packQuestionCount: number;
  /** An active pack or leftover pack files exist on disk. */
  hasPacks: boolean;
  /** Nothing downloaded left to clear: already the factory bank. */
  isFactory: boolean;
  canClear: boolean;
  /** Bytes clearing frees (packs + figures + fetched text). */
  removableBytes: number;
  /** Which count lines the card/sheet show. */
  lines: {
    packs: boolean;
    stalePackFiles: boolean;
    figures: boolean;
    fetched: boolean;
    preserved: boolean;
  };
}

function safeCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

export function summarizeLocalBankClear(input: LocalBankClearInput): LocalBankClearSummary {
  const clean: LocalBankClearInput = {
    packVersion: safeCount(input.packVersion),
    packTotalQuestions: safeCount(input.packTotalQuestions),
    seedCount: safeCount(input.seedCount),
    packBytes: safeCount(input.packBytes),
    packDirectories: safeCount(input.packDirectories),
    figureCount: safeCount(input.figureCount),
    figureBytes: safeCount(input.figureBytes),
    fetchedClearable: safeCount(input.fetchedClearable),
    fetchedPreserved: safeCount(input.fetchedPreserved),
    fetchedClearableBytes: safeCount(input.fetchedClearableBytes),
  };
  // A pack can also shrink the bank (tombstones), so the delta is
  // floored at 0: the version line still names the installed pack.
  const packQuestionCount =
    clean.packVersion > 0 ? Math.max(0, clean.packTotalQuestions - clean.seedCount) : 0;
  const hasPacks = clean.packVersion > 0 || clean.packDirectories > 0 || clean.packBytes > 0;
  const isFactory = !hasPacks && clean.figureCount === 0 && clean.fetchedClearable === 0;
  return {
    ...clean,
    packQuestionCount,
    hasPacks,
    isFactory,
    canClear: !isFactory,
    removableBytes: clean.packBytes + clean.figureBytes + clean.fetchedClearableBytes,
    lines: {
      packs: clean.packVersion > 0,
      stalePackFiles: clean.packVersion === 0 && hasPacks,
      figures: clean.figureCount > 0,
      fetched: clean.fetchedClearable > 0,
      preserved: clean.fetchedPreserved > 0,
    },
  };
}

export interface ClearLocalBankResult {
  /** Content-pack version that was installed before (0 = none). */
  packVersionRemoved: number;
  /** Pack questions over the seed that left the bank. */
  packQuestionsRemoved: number;
  packBytesFreed: number;
  figuresRemoved: number;
  figureBytesFreed: number;
  /** Untouched fetched questions soft-deleted. */
  fetchedRemoved: number;
  /** Stored text bytes of the removed fetched questions. */
  fetchedBytesFreed: number;
  /** Touched fetched questions kept. */
  fetchedPreserved: number;
  /** Embedded factory bank size the device returns to. */
  seedCount: number;
  /** Steps that failed ("packs" | "figures" | "fetched"); the
   * bank stays readable either way and clearing can be retried. */
  failures: string[];
}

export function clearResultBytesFreed(result: ClearLocalBankResult): number {
  return (
    safeCount(result.packBytesFreed) +
    safeCount(result.figureBytesFreed) +
    safeCount(result.fetchedBytesFreed)
  );
}
