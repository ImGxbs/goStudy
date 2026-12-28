import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  MICRO_ANIMATION_META,
  chooseMicroAnimationPresentation,
  formatMicroAnimationSize,
  isPlayableLocalVideoUri,
  microAnimationCacheFileName,
  microAnimationDownloadUrls,
  microAnimationForDiagram,
  microAnimationPlayerHtml,
} from "./microanimations-logic";

/**
 * Piloto B micro-animation: when it may show (only via the
 * support-diagram match), reduced-motion/data-saver static
 * choice, download/cache identity, player HTML (no autoplay),
 * and the assets.json provenance record checked against the
 * real bundled/hosted files (hash + bytes).
 */

const mobileRoot = join(__dirname, "..", "..");
const repoRoot = join(mobileRoot, "..", "..");
const meta = MICRO_ANIMATION_META[0]!;

describe("microAnimationForDiagram — when to show", () => {
  it("shows only for the quadratic-function diagram match", () => {
    expect(microAnimationForDiagram("funcao-quadratica")?.id).toBe(
      "funcao-quadratica-coeficientes",
    );
  });

  it("never shows for other diagrams or no match", () => {
    expect(microAnimationForDiagram("celula-eucarionte")).toBeNull();
    expect(microAnimationForDiagram("circuito-eletrico")).toBeNull();
    expect(microAnimationForDiagram(null)).toBeNull();
    expect(microAnimationForDiagram(undefined)).toBeNull();
    expect(microAnimationForDiagram("")).toBeNull();
  });
});

describe("chooseMicroAnimationPresentation — static vs poster", () => {
  it("reduced motion always starts static, cached or not", () => {
    expect(
      chooseMicroAnimationPresentation({ reducedMotion: true, dataSaver: false, cached: false }),
    ).toBe("static");
    expect(
      chooseMicroAnimationPresentation({ reducedMotion: true, dataSaver: false, cached: true }),
    ).toBe("static");
  });

  it("data-saver starts static only while the video is not cached", () => {
    expect(
      chooseMicroAnimationPresentation({ reducedMotion: false, dataSaver: true, cached: false }),
    ).toBe("static");
    expect(
      chooseMicroAnimationPresentation({ reducedMotion: false, dataSaver: true, cached: true }),
    ).toBe("video-poster");
  });

  it("default is poster first (tap to play, never autoplay)", () => {
    expect(
      chooseMicroAnimationPresentation({ reducedMotion: false, dataSaver: false, cached: false }),
    ).toBe("video-poster");
  });
});

describe("download/cache identity", () => {
  it("downloads from the hosted repo path with a jsDelivr mirror", () => {
    expect(microAnimationDownloadUrls(meta)).toEqual([
      "https://raw.githubusercontent.com/ImGxbs/goStudy/main/content/assets/manim/funcao-quadratica-coeficientes.mp4",
      "https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/content/assets/manim/funcao-quadratica-coeficientes.mp4",
    ]);
  });

  it("cache file is keyed by the pinned content hash", () => {
    expect(microAnimationCacheFileName(meta)).toBe(`${meta.video.sha256}.mp4`);
  });

  it("only a real local mp4 file may reach the player", () => {
    expect(isPlayableLocalVideoUri("file:///data/user/0/app/files/microanimations/x.mp4")).toBe(
      true,
    );
    // Embedded Android asset URI: not directly accessible in release.
    expect(isPlayableLocalVideoUri("file:///android_res/raw/x.mp4")).toBe(false);
    expect(isPlayableLocalVideoUri("https://example.com/x.mp4")).toBe(false);
    expect(isPlayableLocalVideoUri("file:///data/x.webp")).toBe(false);
    expect(isPlayableLocalVideoUri(null)).toBe(false);
    expect(isPlayableLocalVideoUri(undefined)).toBe(false);
  });

  it("formats the download size shown before downloading", () => {
    expect(formatMicroAnimationSize(meta.video.bytes, "pt-BR")).toBe("1,3 MB");
    expect(formatMicroAnimationSize(meta.video.bytes, "en-US")).toBe("1.3 MB");
  });
});

describe("microAnimationPlayerHtml", () => {
  const html = microAnimationPlayerHtml({
    videoUri: "file:///data/files/microanimations/abc.mp4",
    title: 'Função "quadrática" <teste>',
  });

  it("has native controls and no autoplay", () => {
    expect(html).toContain("controls");
    expect(html).toContain('preload="metadata"');
    expect(html).not.toContain("autoplay");
  });

  it("escapes the title and points at the local file", () => {
    expect(html).toContain('src="file:///data/files/microanimations/abc.mp4"');
    expect(html).not.toContain("<teste>");
    expect(html).toContain("&lt;teste&gt;");
  });
});

describe("bundled/hosted files match the pinned record", () => {
  function checkFile(path: string, bytes: number, sha256: string) {
    const data = readFileSync(path);
    expect(data.length).toBe(bytes);
    expect(createHash("sha256").update(data).digest("hex")).toBe(sha256);
  }

  it("bundled WebP images (poster/storyboard/final frame)", () => {
    for (const image of [meta.poster, meta.storyboard, meta.finalFrame]) {
      checkFile(
        join(mobileRoot, "assets", "microanimations", image.file),
        image.bytes,
        image.sha256,
      );
    }
    const bundled = meta.poster.bytes + meta.storyboard.bytes + meta.finalFrame.bytes;
    expect(bundled).toBe(193_354);
  });

  it("hosted MP4 + caption file in content/assets/manim/", () => {
    checkFile(join(repoRoot, meta.video.repoPath), meta.video.bytes, meta.video.sha256);
    const vtt = readFileSync(
      join(repoRoot, "content", "assets", "manim", meta.video.captionFile),
      "utf8",
    );
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(vtt).toContain("f(x) = a·x² + b·x + c");
  });

  it("assets.json provenance agrees with the metadata", () => {
    const record = JSON.parse(
      readFileSync(join(mobileRoot, "assets", "microanimations", "assets.json"), "utf8"),
    ) as {
      versao: number;
      assets: {
        id: string;
        arquivo: string;
        tipo: string;
        bytes: number;
        sha256: string;
        alt_text: string;
        transcricao: string | null;
        legenda_arquivo: string | null;
        alternativa_estatica: string | null;
        licenca: string;
        atribuicao: string;
      }[];
    };
    expect(record.versao).toBe(1);
    expect(record.assets).toHaveLength(4);
    const video = record.assets.find((asset) => asset.tipo === "video")!;
    expect(video.arquivo).toBe(meta.video.repoPath);
    expect(video.bytes).toBe(meta.video.bytes);
    expect(video.sha256).toBe(meta.video.sha256);
    expect(video.alt_text).toBe(meta.altText["pt-BR"]);
    expect(video.transcricao).toBe(meta.transcript["pt-BR"]);
    expect(video.legenda_arquivo).toContain(meta.video.captionFile);
    expect(video.alternativa_estatica).toBe(meta.storyboard.file);
    expect(video.licenca).toBe(meta.license);
    expect(video.atribuicao).toBe(meta.attribution);
    for (const asset of record.assets) {
      expect(asset.alt_text.length).toBeGreaterThanOrEqual(10);
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("Manim source is kept in the repo, outside the APK", () => {
    const source = readFileSync(
      join(repoRoot, "assets", "manim-src", "funcao-quadratica.py"),
      "utf8",
    );
    expect(source).toContain("FuncaoQuadratica");
  });
});
