/**
 * Catálogo A "Pronto p/ seu objetivo" (Gabriel chose A, 2026-12-29):
 * pure view/state decisions for the catalog home. The goal is
 * pre-selected in the hero, its subjects are the 2xN grade (tap =
 * lessons), and exploring other tracks never changes the goal —
 * switching is the explicit Trocar list or the button inside a
 * track. Zero marking everywhere.
 */
import { normalizeSearchText } from "@study-platform/core";

import type { CatalogTrack } from "../../catalog/catalog-data";
import { catalogName } from "../../catalog/catalog-logic";
import type { Locale } from "@study-platform/i18n";

/** Catalog internal levels; back unwinds exactly one. */
export type CatalogView = "home" | "choose" | "explore" | "track";

/** Where a track detail returns to (the level that opened it). */
export type CatalogTrackReturn = "home" | "explore";

/**
 * Back target for a view, or null when the section itself should
 * pop (home). Track returns to its opener; choose/explore to home.
 */
export function catalogBackView(
  view: CatalogView,
  trackReturn: CatalogTrackReturn,
): CatalogView | null {
  if (view === "track") return trackReturn;
  if (view === "choose" || view === "explore") return "home";
  return null;
}

/**
 * Track-detail CTA kind. "Completar minha trilha" ONLY when the
 * track already is the goal — the old label also fired whenever
 * any subjects existed, misleading on a different track.
 */
export function trackCtaKind(
  chosenTrackId: string | null,
  trackId: string,
): "complete" | "useAsGoal" {
  return chosenTrackId !== null && chosenTrackId === trackId ? "complete" : "useAsGoal";
}

/** Exploration list: every track except the current goal. */
export function exploreTracks(
  tracks: readonly CatalogTrack[],
  chosenTrackId: string | null,
): CatalogTrack[] {
  return tracks.filter((track) => track.id !== chosenTrackId);
}

/** Tracks whose name matches the search (open track detail). */
export function searchTracks(
  tracks: readonly CatalogTrack[],
  query: string,
  locale: Locale,
): CatalogTrack[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  return tracks.filter(
    (track) =>
      normalizeSearchText(catalogName(track.name, locale)).includes(normalized) ||
      normalizeSearchText(track.name["pt-BR"]).includes(normalized) ||
      normalizeSearchText(track.name["en-US"]).includes(normalized),
  );
}

export type SubjectReadiness = "ready" | "preparing" | "inProfile" | "notAdded";

/**
 * Honest per-subject state for the grade meta line, from real
 * profile/prep data: ready only when every module is present AND
 * its prep record says ready; preparing when present-but-unfinished
 * (or partially present); inProfile when present with no prep
 * records (manual subjects); notAdded when absent (tap
 * materializes it on the way to the lessons).
 */
export function subjectReadiness(input: {
  existing: boolean;
  presentModules: number;
  totalModules: number;
  readyModules: number;
  preparingModules: number;
}): SubjectReadiness {
  if (!input.existing || input.presentModules === 0) return "notAdded";
  if (
    input.presentModules >= input.totalModules &&
    input.totalModules > 0 &&
    input.readyModules >= input.totalModules
  ) {
    return "ready";
  }
  if (input.preparingModules > 0 || input.presentModules < input.totalModules) {
    return "preparing";
  }
  if (input.readyModules > 0) return "preparing";
  return "inProfile";
}

/** Chunk a list into 2-column grade rows (last row may be single). */
export function gradeRows<T>(items: readonly T[]): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += 2) {
    rows.push(items.slice(index, index + 2));
  }
  return rows;
}

/**
 * Fixed-bar summary kind: with a goal, the real watchable-module
 * count ("M módulos prontos"); without one, the track count and a
 * "Ver trilhas" action instead of pretending subjects exist.
 */
export function catalogBarKind(hasGoal: boolean): "modulesReady" | "tracksReady" {
  return hasGoal ? "modulesReady" : "tracksReady";
}
