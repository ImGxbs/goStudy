/**
 * Mais B (grade de destinos, Gabriel 2026-12-29): pure tile
 * descriptors for the Estudar › Mais hub. Counts are real data
 * counts; an empty organize destination keeps its "0" seal and an
 * honest invite subtitle instead of pretending importance.
 */
export type MoreDestinationId = "catalog" | "search" | "playlists" | "tags";

export interface MoreCounts {
  subjects: number;
  lessons: number;
  notes: number;
  playlists: number;
  tags: number;
}

export interface MoreTile {
  id: MoreDestinationId;
  /** Count seal shown top-right; null = no seal (catalog/search). */
  seal: number | null;
  empty: boolean;
}

export function moreTiles(counts: MoreCounts): MoreTile[] {
  return [
    { id: "catalog", seal: null, empty: false },
    { id: "search", seal: null, empty: false },
    { id: "playlists", seal: counts.playlists, empty: counts.playlists === 0 },
    { id: "tags", seal: counts.tags, empty: counts.tags === 0 },
  ];
}
