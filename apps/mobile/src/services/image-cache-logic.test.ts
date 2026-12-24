import { describe, expect, it } from "vitest";

import {
  IMAGE_CACHE_MAX_BYTES,
  canonicalImageUrl,
  estimateLightBankBytes,
  extractImageUrls,
  imageCacheFileName,
  imageCacheKey,
  imageVariantUrl,
  packPrefetchRoom,
  planImageEviction,
  selectPreinstalledImages,
  seedBudgetCheck,
} from "./image-cache-logic";

describe("image cache logic", () => {
  it("dedupes the same figure across tracking params and fragments", () => {
    const a = "https://banca.example/fig1.png?utm_source=x#top";
    const b = "https://banca.example/fig1.png";
    expect(canonicalImageUrl(a)).toBe(b);
    expect(imageCacheKey(a)).toBe(imageCacheKey(b));
    expect(imageCacheKey(b)).not.toBe(imageCacheKey("https://banca.example/fig2.png"));
  });

  it("names cache files by hash + variant, normalizing jpeg", () => {
    expect(imageCacheFileName("https://x.example/a.JPEG", "full")).toMatch(/^[0-9a-f]{16}-full\.jpg$/);
    expect(imageCacheFileName("https://x.example/a.png", "thumb")).toMatch(/-thumb\.png$/);
  });

  it("only rewrites thumbnail URLs for hosts with native resizing", () => {
    const wiki = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Mapa.png";
    expect(imageVariantUrl(wiki, "thumb")).toContain("/thumb/a/ab/Mapa.png/480px-Mapa.png");
    expect(imageVariantUrl(wiki, "full")).toBe(wiki);
    const banca = "https://banca.example/fig.png";
    expect(imageVariantUrl(banca, "thumb")).toBe(banca);
  });

  it("extracts deduped figure URLs from question texts", () => {
    const urls = extractImageUrls([
      "Veja ![figura](https://x.example/1.png) e https://x.example/1.png?utm_a=1",
      "outra https://x.example/2.jpg fim",
      null,
    ]);
    expect(urls).toEqual(["https://x.example/1.png", "https://x.example/2.jpg"]);
  });

  it("evicts oldest first until under cap, protecting the on-screen figure", () => {
    const entries = [
      { fileName: "old-full.png", bytes: 100, lastUsedAt: 1 },
      { fileName: "mid-full.png", bytes: 100, lastUsedAt: 2 },
      { fileName: "new-full.png", bytes: 100, lastUsedAt: 3 },
    ];
    expect(planImageEviction(entries, 150)).toEqual(["old-full.png", "mid-full.png"]);
    expect(planImageEviction(entries, 150, "old-full.png")).toEqual(["mid-full.png", "new-full.png"]);
    expect(planImageEviction(entries, 1000)).toEqual([]);
  });

  it("keeps the light design far below embedding images", () => {
    const estimate = estimateLightBankBytes({ packQuestions: 600, packFigures: 150, cachedFigures: 300 });
    expect(estimate.textBytes).toBeLessThan(1024 * 1024);
    expect(estimate.packFigureBytes).toBeLessThanOrEqual(6 * 1024 * 1024);
    expect(estimate.totalBytes).toBeLessThan(25 * 1024 * 1024);
    expect(packPrefetchRoom(0)).toBe(100);
    expect(packPrefetchRoom(0, 100)).toBe(0);
    expect(IMAGE_CACHE_MAX_BYTES).toBe(150 * 1024 * 1024);
  });

  it("selects at most 100 preinstalled images, official first, deduped", () => {
    const candidates = Array.from({ length: 150 }, (_, i) => ({
      url: `https://x.example/${i}.png`,
      official: i >= 50,
      trackRank: i,
    }));
    candidates.push({ url: "https://x.example/60.png?utm_a=1", official: true, trackRank: 0 });
    const selected = selectPreinstalledImages(candidates);
    expect(selected).toHaveLength(100);
    expect(selected[0]).toBe("https://x.example/50.png");
    expect(seedBudgetCheck({ textSeedBytes: 13_500_000, preinstalledImageCount: 100, preinstalledImageBytes: 1_200_000 }).ok).toBe(true);
    expect(seedBudgetCheck({ textSeedBytes: 1, preinstalledImageCount: 101, preinstalledImageBytes: 1 }).ok).toBe(false);
  });
});
