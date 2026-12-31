import { describe, expect, it } from "vitest";

import {
  IMAGE_CACHE_MAX_BYTES,
  SESSION_PREFETCH_MAX_IMAGES,
  canonicalImageUrl,
  decideImageLoad,
  planSessionPrefetchUrls,
  shouldPrefetchSessionImages,
  estimateLightBankBytes,
  hasImageMagicBytes,
  hostedFigureB64Urls,
  hostedFigureMirrorUrl,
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

describe("hosted figure mirror + magic bytes", () => {
  // Regression (CEFET-MG content pack, 2026-12-30): pack rows name
  // figures as main/figures/<sha>.webp while seed rows use the root
  // form main/<sha>.webp. Both must get the mirror + b64 fallback;
  // before the fix the figures/ form got neither, so a failed
  // primary download had no second attempt.
  it("mirrors goStudy figures to jsDelivr in both URL forms", () => {
    const sha = "a".repeat(64);
    expect(
      hostedFigureMirrorUrl(`https://raw.githubusercontent.com/ImGxbs/goStudy/main/${sha}.webp`),
    ).toBe(`https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/${sha}.webp`);
    expect(
      hostedFigureMirrorUrl(
        `https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/${sha}.webp`,
      ),
    ).toBe(`https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/figures/${sha}.webp`);
  });

  it("falls back to base64-text hosting for goStudy figures in both URL forms", () => {
    const sha = "b".repeat(64);
    const b64 = [
      `https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/${sha}.webp.b64.txt`,
      `https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/figures/${sha}.webp.b64.txt`,
    ];
    expect(
      hostedFigureB64Urls(`https://raw.githubusercontent.com/ImGxbs/goStudy/main/${sha}.webp`),
    ).toEqual(b64);
    expect(
      hostedFigureB64Urls(
        `https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/${sha}.webp`,
      ),
    ).toEqual(b64);
  });

  it("leaves non-hosted and malformed URLs unchanged (no mirror, no b64)", () => {
    const sha = "c".repeat(64);
    const nonHosted = [
      "https://banca.example/fig.png",
      `https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/${sha}.webp.b64.txt`,
      `https://raw.githubusercontent.com/ImGxbs/goStudy/main/other/${sha}.webp`,
      `https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/figures/${sha}.webp`,
      `https://raw.githubusercontent.com/ImGxbs/goStudy/main/${sha}.png`,
      `https://raw.githubusercontent.com/ImGxbs/goStudy/main/${"c".repeat(63)}.webp`,
      `https://raw.githubusercontent.com/Other/goStudy/main/figures/${sha}.webp`,
      `https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/figures/${sha}.webp`,
    ];
    for (const url of nonHosted) {
      expect(hostedFigureMirrorUrl(url)).toBeNull();
      expect(hostedFigureB64Urls(url)).toEqual([]);
    }
  });

  it("accepts raster magic, rejects HTML error pages", () => {
    expect(hasImageMagicBytes([0x89, 0x50, 0x4e, 0x47, 0x0d])).toBe(true);
    expect(hasImageMagicBytes([0xff, 0xd8, 0xff, 0xe0])).toBe(true);
    expect(
      hasImageMagicBytes([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
    ).toBe(true);
    expect(hasImageMagicBytes([0x3c, 0x21, 0x44, 0x4f])).toBe(false); // <!DO
    expect(hasImageMagicBytes([])).toBe(false);
  });
});

describe("on-demand load + session prefetch decisions", () => {
  it("cached renders locally; data saver defers to tap-to-load", () => {
    expect(decideImageLoad({ cached: true, dataSaverBlocked: true })).toBe("cached");
    expect(decideImageLoad({ cached: false, dataSaverBlocked: true })).toBe("tap-to-load");
    expect(
      decideImageLoad({ cached: false, dataSaverBlocked: true, userRequested: true }),
    ).toBe("download");
    expect(decideImageLoad({ cached: false, dataSaverBlocked: false })).toBe("download");
  });

  it("session prefetch needs unmetered network and no data-saver block", () => {
    expect(shouldPrefetchSessionImages({ dataSaverBlocked: false, unmetered: true })).toBe(true);
    expect(shouldPrefetchSessionImages({ dataSaverBlocked: false, unmetered: false })).toBe(false);
    expect(shouldPrefetchSessionImages({ dataSaverBlocked: true, unmetered: true })).toBe(false);
    expect(
      shouldPrefetchSessionImages({
        dataSaverBlocked: false,
        unmetered: false,
        allowMetered: true,
      }),
    ).toBe(true);
    // Explicit metered opt-in never overrides the data-saver block.
    expect(
      shouldPrefetchSessionImages({ dataSaverBlocked: true, unmetered: false, allowMetered: true }),
    ).toBe(false);
  });

  it("plans deduped, uncached, renderable session figures with a cap", () => {
    const texts = [
      "Veja ![a](https://x.example/1.png) e https://x.example/1.png?utm_a=1",
      "alt ![b](https://x.example/2.jpg) http://x.example/3.png https://x.example/4.svg",
      null,
      undefined,
    ];
    expect(planSessionPrefetchUrls(texts, () => false)).toEqual([
      "https://x.example/1.png",
      "https://x.example/2.jpg",
    ]);
    expect(planSessionPrefetchUrls(texts, (url) => url.endsWith("1.png"))).toEqual([
      "https://x.example/2.jpg",
    ]);
    const many = Array.from({ length: 80 }, (_, i) => `https://x.example/${i}.png`);
    expect(planSessionPrefetchUrls(many, () => false)).toHaveLength(SESSION_PREFETCH_MAX_IMAGES);
    expect(planSessionPrefetchUrls(many, () => false, 5)).toHaveLength(5);
    expect(planSessionPrefetchUrls(many, () => false, 0)).toEqual([]);
  });
});
