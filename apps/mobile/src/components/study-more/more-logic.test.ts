import { describe, expect, it } from "vitest";

import { moreTiles } from "./more-logic";

describe("moreTiles (Mais B)", () => {
  it("seals only the organize destinations, empty at zero", () => {
    expect(moreTiles({ subjects: 17, lessons: 146, notes: 0, playlists: 0, tags: 0 })).toEqual([
      { id: "catalog", seal: null, empty: false },
      { id: "search", seal: null, empty: false },
      { id: "playlists", seal: 0, empty: true },
      { id: "tags", seal: 0, empty: true },
    ]);
  });

  it("shows real counts once playlists/tags exist", () => {
    const tiles = moreTiles({ subjects: 3, lessons: 9, notes: 2, playlists: 4, tags: 1 });
    expect(tiles[2]).toEqual({ id: "playlists", seal: 4, empty: false });
    expect(tiles[3]).toEqual({ id: "tags", seal: 1, empty: false });
  });
});
