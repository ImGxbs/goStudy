import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  MICRO_ANIMATION_META,
  chooseMicroAnimationPresentation,
  formatMicroAnimationSize,
  isPlayableLocalVideoUri,
  matchMicroAnimation,
  microAnimationCacheFileName,
  microAnimationDownloadUrls,
  microAnimationForDiagram,
  microAnimationPlayerHtml,
} from "./microanimations-logic";

/**
 * Piloto B/D micro-animations: when each may show (quadratic via
 * the support-diagram match; MRU × MRUV via its own conservative
 * keyword+subject matcher, suppressed by a competing diagram),
 * reduced-motion/data-saver static choice, download/cache
 * identity, player HTML (no autoplay), and the assets.json
 * provenance record checked against the real bundled/hosted
 * files (hash + bytes).
 */

const mobileRoot = join(__dirname, "..", "..");
const repoRoot = join(mobileRoot, "..", "..");
const meta = MICRO_ANIMATION_META[0]!;
const mru = MICRO_ANIMATION_META.find((entry) => entry.id === "mru-mruv-graficos")!;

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

describe("matchMicroAnimation — MRU × MRUV conservative matcher", () => {
  it("matches MRU/MRUV tokens and full names under Física", () => {
    for (const prompt of [
      "Um móvel em MRU percorre 40 m em 5 s. Qual é a velocidade?",
      "No MRUV, a aceleração é constante. Determine o deslocamento.",
      "Um corpo em movimento retilíneo uniforme parte da origem.",
      "Em movimento uniformemente variado, calcule a velocidade final.",
      "Compare o movimento uniforme com o movimento uniformemente variado nos gráficos.",
    ]) {
      expect(matchMicroAnimation({ prompt, subjectName: "Física" })?.id).toBe("mru-mruv-graficos");
    }
  });

  it("matches with Ciências da Natureza area fallback or unknown subject", () => {
    const prompt = "Um móvel em MRUV parte do repouso com a = 2 m/s².";
    expect(
      matchMicroAnimation({ prompt, area: "Ciências da Natureza e suas Tecnologias" })?.id,
    ).toBe("mru-mruv-graficos");
    expect(matchMicroAnimation({ prompt })?.id).toBe("mru-mruv-graficos");
  });

  it("never matches on graph mentions alone (s × t / v × t / parábola)", () => {
    for (const prompt of [
      "O gráfico s × t de um móvel é uma parábola. O que a inclinação representa?",
      "A área sob a curva no gráfico v × t representa qual grandeza?",
      "Analise os gráficos de posição e velocidade em função do tempo.",
    ]) {
      expect(matchMicroAnimation({ prompt, subjectName: "Física" })).toBeNull();
    }
  });

  it("never matches circular motion (MCU) or the wrong subject", () => {
    expect(
      matchMicroAnimation({
        prompt: "No movimento circular uniforme, qual é o período?",
        subjectName: "Física",
      }),
    ).toBeNull();
    expect(
      matchMicroAnimation({
        prompt: "Um móvel em MRUV parte do repouso.",
        subjectName: "Matemática",
      }),
    ).toBeNull();
    expect(
      matchMicroAnimation({
        prompt: "Um móvel em MRU percorre 40 m.",
        area: "Matemática e suas Tecnologias",
      }),
    ).toBeNull();
  });

  it("a competing diagram match suppresses the MRU card (ambiguity)", () => {
    const prompt = "Relacione o MRUV com a função quadrática e o vértice da parábola.";
    // Diagram matcher picked the quadratic diagram: its own
    // animation wins, MRU × MRUV never competes with it.
    expect(
      matchMicroAnimation({ prompt, subjectName: "Matemática", diagramId: "funcao-quadratica" })
        ?.id,
    ).toBe("funcao-quadratica-coeficientes");
    expect(
      matchMicroAnimation({
        prompt: "No MRUV, decomponha o vetor velocidade e ache a resultante.",
        subjectName: "Física",
        diagramId: "vetores",
      }),
    ).toBeNull();
  });

  it("quadratic still shows only via its diagram match", () => {
    const prompt = "Dada a função quadrática f(x) = x² − 4x + 3, quais são as raízes?";
    expect(
      matchMicroAnimation({ prompt, subjectName: "Matemática", diagramId: "funcao-quadratica" })
        ?.id,
    ).toBe("funcao-quadratica-coeficientes");
    expect(matchMicroAnimation({ prompt, subjectName: "Matemática" })).toBeNull();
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
    expect(formatMicroAnimationSize(mru.video.bytes, "pt-BR")).toBe("0,8 MB");
    expect(formatMicroAnimationSize(mru.video.bytes, "en-US")).toBe("0.8 MB");
  });

  it("MRU × MRUV downloads from its hosted repo path with mirror", () => {
    expect(microAnimationDownloadUrls(mru)).toEqual([
      "https://raw.githubusercontent.com/ImGxbs/goStudy/main/content/assets/manim/mru-mruv-graficos.mp4",
      "https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/content/assets/manim/mru-mruv-graficos.mp4",
    ]);
    expect(microAnimationCacheFileName(mru)).toBe(`${mru.video.sha256}.mp4`);
    expect(mru.durationSeconds).toBe(32.5);
    expect(mru.title["pt-BR"]).toContain("MRU × MRUV");
    expect(mru.transcript["en-US"].length).toBeGreaterThan(100);
    expect(mru.altText["en-US"].length).toBeGreaterThan(10);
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
    for (const entry of MICRO_ANIMATION_META) {
      for (const image of [entry.poster, entry.storyboard, entry.finalFrame]) {
        checkFile(
          join(mobileRoot, "assets", "microanimations", image.file),
          image.bytes,
          image.sha256,
        );
      }
    }
    expect(meta.poster.bytes + meta.storyboard.bytes + meta.finalFrame.bytes).toBe(193_354);
    expect(mru.poster.bytes + mru.storyboard.bytes + mru.finalFrame.bytes).toBe(196_842);
  });

  it("hosted MP4 + caption file in content/assets/manim/", () => {
    for (const entry of MICRO_ANIMATION_META) {
      checkFile(join(repoRoot, entry.video.repoPath), entry.video.bytes, entry.video.sha256);
      const vtt = readFileSync(
        join(repoRoot, "content", "assets", "manim", entry.video.captionFile),
        "utf8",
      );
      expect(vtt.startsWith("WEBVTT")).toBe(true);
    }
    const quadraticVtt = readFileSync(
      join(repoRoot, "content", "assets", "manim", meta.video.captionFile),
      "utf8",
    );
    expect(quadraticVtt).toContain("f(x) = a·x² + b·x + c");
    const mruVtt = readFileSync(
      join(repoRoot, "content", "assets", "manim", mru.video.captionFile),
      "utf8",
    );
    expect(mruVtt).toContain("MRU: velocidade constante");
    expect(mruVtt).toContain("área sob a curva é o deslocamento Δs");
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
    expect(record.assets).toHaveLength(8);
    for (const entry of MICRO_ANIMATION_META) {
      const video = record.assets.find((asset) => asset.arquivo === entry.video.repoPath)!;
      expect(video.tipo).toBe("video");
      expect(video.bytes).toBe(entry.video.bytes);
      expect(video.sha256).toBe(entry.video.sha256);
      expect(video.alt_text).toBe(entry.altText["pt-BR"]);
      expect(video.transcricao).toBe(entry.transcript["pt-BR"]);
      expect(video.legenda_arquivo).toContain(entry.video.captionFile);
      expect(video.alternativa_estatica).toBe(entry.storyboard.file);
      expect(video.licenca).toBe(entry.license);
      expect(video.atribuicao).toBe(entry.attribution);
      for (const image of [entry.poster, entry.storyboard, entry.finalFrame]) {
        const recorded = record.assets.find((asset) => asset.arquivo === image.file)!;
        expect(recorded.bytes).toBe(image.bytes);
        expect(recorded.sha256).toBe(image.sha256);
      }
    }
    for (const asset of record.assets) {
      expect(asset.alt_text.length).toBeGreaterThanOrEqual(10);
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("Manim sources are kept in the repo, outside the APK", () => {
    const quadratic = readFileSync(
      join(repoRoot, "assets", "manim-src", "funcao-quadratica.py"),
      "utf8",
    );
    expect(quadratic).toContain("FuncaoQuadratica");
    const mruSource = readFileSync(
      join(repoRoot, "assets", "manim-src", "mru-mruv-graficos.py"),
      "utf8",
    );
    expect(mruSource).toContain("MruMruvGraficos");
  });
});
