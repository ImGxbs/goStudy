/**
 * Micro-animations (Piloto B — Manim, integrated 2026-12-27):
 * original goStudy motion artwork, simplified, NEVER an official
 * exam figure. Same usage rule as the Piloto A support diagrams:
 * only AFTER the attempt (inside AnswerKeyView), never before
 * answering, never in past-exam booklet rendering.
 *
 * Delivery decision (docs/MICROANIMATIONS.md): the poster +
 * storyboard + final frame (193,354 bytes of WebP) are bundled in
 * the APK so the card and its static alternative work offline
 * from first open. The MP4 (1,282,490 bytes) is NOT bundled:
 * without expo-asset as a direct dependency there is no reliable
 * way to turn a bundled asset id into a file:// URI a WebView can
 * play in a release build (Expo resolves embedded Android assets
 * to file:///android_res/…, which is not directly accessible;
 * the http:// dev-server URI only exists in Expo Go). Instead the
 * MP4 lives in this public repo under content/assets/manim/ —
 * next to the hosted figures/content packs — and downloads on an
 * explicit tap (size shown first), is verified against the
 * pinned SHA-256 below, cached permanently in the document
 * directory, and played from that local file in a WebView
 * (react-native-webview is already a dependency; no new native
 * module, no expo-video). Extending the question content-pack
 * system for one video would be far bigger than this.
 *
 * This module is pure logic + metadata (no asset requires, no
 * file system) so it is unit-testable on vitest. Bundled WebP
 * requires: ./microanimations.ts. Download/cache:
 * ../services/microanimation-cache.ts. Provenance record:
 * apps/mobile/assets/microanimations/assets.json. Manim source:
 * assets/manim-src/funcao-quadratica.py (repo root, not bundled).
 */

export type MicroAnimationId = "funcao-quadratica-coeficientes";

export interface MicroAnimationImageMeta {
  /** Bundled file name under apps/mobile/assets/microanimations/. */
  file: string;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
}

export interface MicroAnimationMeta {
  id: MicroAnimationId;
  /** Support diagram (diagrams-logic) this animation belongs to.
   * The card only appears when that diagram matched the question,
   * reusing the conservative keyword+subject matcher as-is. */
  diagramId: string;
  title: { "pt-BR": string; "en-US": string };
  durationSeconds: number;
  width: number;
  height: number;
  video: {
    file: string;
    /** Path inside this public repo, served on demand. */
    repoPath: string;
    bytes: number;
    sha256: string;
    captionFile: string;
  };
  poster: MicroAnimationImageMeta;
  storyboard: MicroAnimationImageMeta;
  finalFrame: MicroAnimationImageMeta;
  /** Poster alt text; the burned-in labels are pt-BR in both locales. */
  altText: { "pt-BR": string; "en-US": string };
  storyboardAltText: { "pt-BR": string; "en-US": string };
  /** Descriptive transcript (burned captions + visual description). */
  transcript: { "pt-BR": string; "en-US": string };
  origin: string;
  license: string;
  attribution: string;
  limits: readonly string[];
}

const ORIGIN =
  "Animação original do goStudy (Piloto B — Manim, 2026-12-27), " +
  "gerada por código local (Manim Community 0.22.1; fonte em " +
  "assets/manim-src/funcao-quadratica.py) e otimizada com " +
  "tools/optimize-asset.py. Nenhum material de terceiros.";
const LICENSE = "produção própria — animação simplificada, não é figura oficial de prova";
const ATTRIBUTION = "Diagrama original goStudy · simplificado — não é figura oficial de prova";

export const MICRO_ANIMATION_META: readonly MicroAnimationMeta[] = [
  {
    id: "funcao-quadratica-coeficientes",
    diagramId: "funcao-quadratica",
    title: {
      "pt-BR": "Função quadrática: o que cada coeficiente faz?",
      "en-US": "Quadratic function: what does each coefficient do?",
    },
    durationSeconds: 33.9,
    width: 720,
    height: 1280,
    video: {
      file: "funcao-quadratica-coeficientes.mp4",
      repoPath: "content/assets/manim/funcao-quadratica-coeficientes.mp4",
      bytes: 1_282_490,
      sha256: "5387f30d838122ce83d06e48b55cfb5a3e5a168d4e8d69b50adf55702c75a2bb",
      captionFile: "funcao-quadratica-coeficientes.pt-BR.vtt",
    },
    poster: {
      file: "funcao-quadratica-coeficientes.webp",
      width: 720,
      height: 1280,
      bytes: 35_178,
      sha256: "c12062d1f302d9bbf988ee9aca478f9be5f376a4d55d6869f7ee71e47b353981",
    },
    storyboard: {
      file: "funcao-quadratica-storyboard.webp",
      width: 720,
      height: 3840,
      bytes: 113_490,
      sha256: "2447ecb1b509951feb367b121fc4cde9f536fd8a77d982c6bb200a93a3ea6020",
    },
    finalFrame: {
      file: "funcao-quadratica-frame-final.webp",
      width: 720,
      height: 1280,
      bytes: 44_686,
      sha256: "d25a8211aedc5d945534c1145344502b036aac541ebc6b916c6b198fcfe910d1",
    },
    altText: {
      "pt-BR":
        "Parábola rosa de concavidade para cima em fundo escuro, com a " +
        "fórmula f(x) = a·x² + b·x + c e os valores a = 1,0, b = 0,0 e " +
        "c = 0,5. Título: O que cada coeficiente faz?",
      "en-US":
        "Pink upward-opening parabola on a dark background, with " +
        "Portuguese labels, the formula f(x) = a·x² + b·x + c and the " +
        "values a = 1.0, b = 0.0 and c = 0.5. Title: what does each " +
        "coefficient do?",
    },
    storyboardAltText: {
      "pt-BR":
        "Três quadros: com a negativo a concavidade vira para baixo; " +
        "com b = −2,0 o vértice se desloca para a direita; com c = 2,5 " +
        "a parábola cruza o eixo y em 2,5.",
      "en-US":
        "Three frames with Portuguese labels: with negative a the " +
        "parabola opens downward; with b = −2.0 the vertex moves " +
        "right; with c = 2.5 the parabola crosses the y axis at 2.5.",
    },
    transcript: {
      "pt-BR":
        "[Título: “Função quadrática — O que cada coeficiente faz?”. " +
        "Fórmula f(x) = a·x² + b·x + c, com a em rosa, b em laranja e c " +
        "em violeta. Gráfico de uma parábola rosa de concavidade para " +
        "cima, vértice marcado em laranja.] A parábola vem de " +
        "f(x) = a·x² + b·x + c. [O coeficiente a aumenta para 1,8 e a " +
        "parábola fica mais estreita.] a manda na abertura: maior |a|, " +
        "mais estreita. [a diminui para 0,4 e a parábola abre.] a " +
        "menor: a parábola abre mais. [a fica negativo, −0,8, e a " +
        "parábola vira de cabeça para baixo.] a negativo: a " +
        "concavidade vira para baixo. [b vai de 0 a 2 e depois a −2; o " +
        "vértice se desloca para a esquerda e depois para a direita, " +
        "mudando também de altura.] b desloca o vértice para o lado e " +
        "também muda a altura dele. [c sobe para 2,5 e desce para " +
        "−1,5; um ponto violeta marca onde a curva cruza o eixo y.] c " +
        "é o cruzamento com o eixo y: f(0) = c. [Exemplo com a = 1, " +
        "b = −2, c = 1.] Exemplo: f(x) = x² − 2x + 1, vértice em " +
        "(1, 0). [Resumo final.] a: abertura e concavidade. b: posição " +
        "do vértice. c: cruza o eixo y em f(0) = c.",
      "en-US":
        "[Title in Portuguese: “Quadratic function — what does each " +
        "coefficient do?”. Formula f(x) = a·x² + b·x + c, with a in " +
        "pink, b in orange and c in violet. Graph of a pink " +
        "upward-opening parabola, vertex marked in orange.] The " +
        "parabola comes from f(x) = a·x² + b·x + c. [Coefficient a " +
        "rises to 1.8 and the parabola narrows.] a controls the " +
        "opening: larger |a|, narrower. [a falls to 0.4 and the " +
        "parabola widens.] Smaller a: the parabola opens more. [a " +
        "turns negative, −0.8, and the parabola flips upside down.] " +
        "Negative a: it opens downward. [b goes from 0 to 2 and then " +
        "to −2; the vertex moves left and then right, also changing " +
        "height.] b moves the vertex sideways and also changes its " +
        "height. [c rises to 2.5 and falls to −1.5; a violet point " +
        "marks where the curve crosses the y axis.] c is the y-axis " +
        "crossing: f(0) = c. [Example with a = 1, b = −2, c = 1.] " +
        "Example: f(x) = x² − 2x + 1, vertex at (1, 0). [Final " +
        "summary.] a: opening and concavity. b: vertex position. c: " +
        "crosses the y axis at f(0) = c.",
    },
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Rótulos e legendas queimados em pt-BR nas duas línguas da UI; versão en-US exige re-render da cena Manim.",
      "Eixos não isométricos (escalas x/y diferentes para caber no retrato): a abertura é comparativa, não medida angular fiel.",
      "Sem narração e sem LaTeX: fórmula em Unicode; chips mostram o valor-alvo de cada fase, não um contador contínuo.",
    ],
  },
];

/**
 * The micro-animation for a matched support diagram, or null.
 * Callers pass the id returned by matchSupportDiagram (the
 * conservative matcher in diagrams-logic.ts); this never matches
 * on its own, so a question the diagram matcher rejected can
 * never gain an animation.
 */
export function microAnimationForDiagram(
  diagramId: string | null | undefined,
): MicroAnimationMeta | null {
  if (!diagramId) return null;
  return MICRO_ANIMATION_META.find((meta) => meta.diagramId === diagramId) ?? null;
}

export type MicroAnimationPresentation = "video-poster" | "static";

/**
 * What the card shows first. Reduced motion always starts from
 * the static alternative (final frame + storyboard + transcript).
 * Data-saver (wifi-only fills) also starts static while the MP4
 * is not cached yet — nothing downloads without an explicit tap
 * that shows the size first. Once cached, data-saver no longer
 * blocks playback (no data is spent). The student can always
 * explicitly opt into the video from the static presentation;
 * there is never autoplay in either presentation.
 */
export function chooseMicroAnimationPresentation(options: {
  reducedMotion: boolean;
  dataSaver: boolean;
  cached: boolean;
}): MicroAnimationPresentation {
  if (options.reducedMotion) return "static";
  if (options.dataSaver && !options.cached) return "static";
  return "video-poster";
}

/** On-demand download URLs: raw GitHub first, jsDelivr mirror
 * second (same pattern as hosted figures — raw rate-limits). */
export function microAnimationDownloadUrls(meta: MicroAnimationMeta): string[] {
  return [
    `https://raw.githubusercontent.com/ImGxbs/goStudy/main/${meta.video.repoPath}`,
    `https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/${meta.video.repoPath}`,
  ];
}

/** Permanent cache file name, keyed by content hash: a changed
 * video is a new file, never a silent overwrite. */
export function microAnimationCacheFileName(meta: MicroAnimationMeta): string {
  return `${meta.video.sha256}.mp4`;
}

/**
 * Only a real local file may reach the WebView player. This
 * rejects the file:///android_res/… embedded-asset URI (not
 * directly accessible in release builds) and any remote URI —
 * playback is from the verified cache file or not at all.
 */
export function isPlayableLocalVideoUri(uri: string | null | undefined): uri is string {
  return (
    typeof uri === "string" &&
    uri.startsWith("file://") &&
    !uri.startsWith("file:///android_res/") &&
    uri.toLowerCase().endsWith(".mp4")
  );
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Minimal HTML5 player for the cached MP4. Native controls,
 * preload="metadata", playsinline, and deliberately NO autoplay
 * attribute: the student taps play inside the player too.
 * Captions are burned into the video (pt-BR); the transcript is
 * rendered natively next to the card, so no <track> file needs
 * to be downloaded for playback.
 */
export function microAnimationPlayerHtml(options: { videoUri: string; title: string }): string {
  const src = escapeHtmlAttribute(options.videoUri);
  const title = escapeHtmlAttribute(options.title);
  return [
    "<!DOCTYPE html>",
    '<html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<style>html,body{margin:0;padding:0;background:#0B0714;height:100%}" +
      "video{display:block;width:100%;height:100%;object-fit:contain;background:#0B0714}</style>",
    "</head><body>",
    `<video controls preload="metadata" playsinline title="${title}" src="${src}"></video>`,
    "</body></html>",
  ].join("");
}

/** Human size for the download button, shown before any download. */
export function formatMicroAnimationSize(bytes: number, locale: string): string {
  const megabytes = bytes / 1_000_000;
  const text = megabytes.toFixed(1);
  return `${locale.startsWith("pt") ? text.replace(".", ",") : text} MB`;
}
