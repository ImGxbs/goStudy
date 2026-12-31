/**
 * Meus dados A+B (Gabriel, 2026-12-31): pure storage math for
 * the merged sketch — hero segments (Banco/Figuras/Offline/
 * Cache) from real measured bytes, largest-first category
 * rows, and the factory/empty verdict. No native/DB imports:
 * the section feeds real counts in, this module decides.
 *
 * Segment sources (no double counting):
 * - bank: content-pack files on disk (packBytes);
 * - figures: figure image cache on disk (figureBytes);
 * - offline: stored text bytes of live offline-pack questions
 *   (offlinePackBytes — includes preserved/touched ones, they
 *   still occupy space);
 * - cache: regenerable cache categories only (clearable rows
 *   of the cache inventory). Study-content inventory rows
 *   (downloaded bank text, lesson metadata, notes/cards) are
 *   informational and overlap the segments above, so they
 *   never enter the hero total.
 */

export type StorageSegmentId = "bank" | "figures" | "offline" | "cache";

export interface StorageSegment {
  id: StorageSegmentId;
  bytes: number;
  /** 0..1 share of the hero total (0 when total is 0). */
  share: number;
}

export interface StorageInput {
  packBytes: number;
  figureBytes: number;
  offlinePackBytes: number;
  /** Bytes of regenerable (clearable) cache categories. */
  cacheBytes: number;
}

export interface StorageSummary {
  segments: StorageSegment[];
  totalBytes: number;
  /** Nothing downloaded measured: hero shows the factory bank. */
  isEmpty: boolean;
}

function safeBytes(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

const SEGMENT_ORDER: readonly StorageSegmentId[] = ["bank", "figures", "offline", "cache"];

export function summarizeStorage(input: StorageInput): StorageSummary {
  const bytes: Record<StorageSegmentId, number> = {
    bank: safeBytes(input.packBytes),
    figures: safeBytes(input.figureBytes),
    offline: safeBytes(input.offlinePackBytes),
    cache: safeBytes(input.cacheBytes),
  };
  const totalBytes = SEGMENT_ORDER.reduce((sum, id) => sum + bytes[id], 0);
  return {
    segments: SEGMENT_ORDER.map((id) => ({
      id,
      bytes: bytes[id],
      share: totalBytes > 0 ? bytes[id] / totalBytes : 0,
    })),
    totalBytes,
    isEmpty: totalBytes === 0,
  };
}

/** Regenerable-cache bytes from inventory rows (clearable only). */
export function clearableCacheBytes(
  inventory: readonly { bytes: number; clearable: boolean }[],
): number {
  return inventory.reduce(
    (sum, category) => (category.clearable ? sum + safeBytes(category.bytes) : sum),
    0,
  );
}

/**
 * Cache-detail rows, largest first (sketch: "maior primeiro").
 * Stable for ties so equal rows keep the caller's order.
 */
export function sortLargestFirst<T extends { bytes: number }>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => safeBytes(b.row.bytes) - safeBytes(a.row.bytes) || a.index - b.index)
    .map((entry) => entry.row);
}
