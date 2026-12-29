/** Catálogo A logic: back unwinds one level, CTA label only
 * "Completar" on the current goal, explore excludes the goal,
 * readiness is honest, track search matches names. */
import { describe, expect, it } from "vitest";

import { CATALOG_TRACKS } from "../../catalog/catalog-data";
import {
  catalogBackView,
  catalogBarKind,
  exploreTracks,
  gradeRows,
  searchTracks,
  subjectReadiness,
  trackCtaKind,
} from "./catalog-home-logic";

describe("catalogBackView", () => {
  it("unwinds exactly one level", () => {
    expect(catalogBackView("track", "explore")).toBe("explore");
    expect(catalogBackView("track", "home")).toBe("home");
    expect(catalogBackView("choose", "home")).toBe("home");
    expect(catalogBackView("explore", "home")).toBe("home");
    expect(catalogBackView("home", "home")).toBeNull();
  });
});

describe("trackCtaKind", () => {
  it("completes only the current goal track", () => {
    expect(trackCtaKind("vestibulinho-etec", "vestibulinho-etec")).toBe("complete");
    // Regression: subjects existing used to force "Completar minha
    // trilha" even on a different track.
    expect(trackCtaKind("vestibulinho-etec", "enem")).toBe("useAsGoal");
    expect(trackCtaKind(null, "enem")).toBe("useAsGoal");
  });
});

describe("exploreTracks / searchTracks", () => {
  it("explore excludes the goal, keeps vestibulinhos grouped data", () => {
    const explored = exploreTracks(CATALOG_TRACKS, "vestibulinho-etec");
    expect(explored.some((track) => track.id === "vestibulinho-etec")).toBe(false);
    expect(explored).toHaveLength(CATALOG_TRACKS.length - 1);
    expect(exploreTracks(CATALOG_TRACKS, null)).toHaveLength(CATALOG_TRACKS.length);
  });

  it("search matches track names diacritics-insensitively", () => {
    expect(searchTracks(CATALOG_TRACKS, "etec", "pt-BR").map((t) => t.id)).toContain(
      "vestibulinho-etec",
    );
    expect(searchTracks(CATALOG_TRACKS, "", "pt-BR")).toEqual([]);
    expect(searchTracks(CATALOG_TRACKS, "xyzzy", "pt-BR")).toEqual([]);
  });
});

describe("subjectReadiness", () => {
  const base = {
    existing: true,
    presentModules: 4,
    totalModules: 4,
    readyModules: 0,
    preparingModules: 0,
  };
  it("ready only when all modules present and ready", () => {
    expect(subjectReadiness({ ...base, readyModules: 4 })).toBe("ready");
    expect(subjectReadiness({ ...base, readyModules: 3 })).toBe("preparing");
  });
  it("preparing when partial or records preparing", () => {
    expect(subjectReadiness({ ...base, presentModules: 2 })).toBe("preparing");
    expect(subjectReadiness({ ...base, preparingModules: 1 })).toBe("preparing");
  });
  it("inProfile with no prep records, notAdded when absent", () => {
    expect(subjectReadiness(base)).toBe("inProfile");
    expect(subjectReadiness({ ...base, existing: false, presentModules: 0 })).toBe("notAdded");
  });
});

describe("gradeRows / catalogBarKind", () => {
  it("chunks pairs, last row single", () => {
    expect(gradeRows([1, 2, 3, 4, 5])).toEqual([[1, 2], [3, 4], [5]]);
    expect(gradeRows([])).toEqual([]);
  });
  it("bar kind follows goal presence", () => {
    expect(catalogBarKind(true)).toBe("modulesReady");
    expect(catalogBarKind(false)).toBe("tracksReady");
  });
});
