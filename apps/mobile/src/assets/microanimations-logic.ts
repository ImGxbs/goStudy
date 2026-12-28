/**
 * Micro-animations (Piloto B — Manim, integrated 2026-12-27;
 * Piloto D front 3 added MRU × MRUV on 2026-12-28): original
 * goStudy motion artwork, simplified, NEVER an official exam
 * figure. Same usage rule as the Piloto A support diagrams: only
 * AFTER the attempt (inside AnswerKeyView), never before
 * answering, never in past-exam booklet rendering.
 *
 * Delivery decision (docs/MICROANIMATIONS.md): the poster +
 * storyboard + final frame (193,354 bytes of WebP for the
 * quadratic function, 196,842 for MRU × MRUV) are bundled in the
 * APK so the card and its static alternative work offline from
 * first open. The MP4s (1,282,490 and 805,148 bytes) are NOT bundled:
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
 * apps/mobile/assets/microanimations/assets.json. Manim sources:
 * assets/manim-src/*.py (repo root, not bundled).
 *
 * Matching: the quadratic animation rides its support diagram's
 * conservative matcher (diagramId below). MRU × MRUV has no
 * support diagram, so it has its own conservative matcher here
 * (matchMicroAnimation) — same rules as diagrams-logic: keyword
 * + subject, prompt only, and ambiguity (a competing diagram
 * match) means no card at all.
 */
import { normalizeDiagramText, type SupportDiagramQuery } from "./diagrams-logic";

export type MicroAnimationId = "funcao-quadratica-coeficientes" | "mru-mruv-graficos";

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
  /** Support diagram (diagrams-logic) this animation belongs to,
   * or null when it has none (MRU × MRUV) and matches through
   * matchMicroAnimation's own conservative rules instead. */
  diagramId: string | null;
  /** Subject names (normalized) this animation may appear under. */
  subjects: readonly string[];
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
const ORIGIN_MRU =
  "Animação original do goStudy (Piloto D — Manim, 2026-12-28), " +
  "gerada por código local (Manim Community 0.22.1; fonte em " +
  "assets/manim-src/mru-mruv-graficos.py). Nenhum material de terceiros.";
const LICENSE = "produção própria — animação simplificada, não é figura oficial de prova";
const ATTRIBUTION = "Diagrama original goStudy · simplificado — não é figura oficial de prova";

export const MICRO_ANIMATION_META: readonly MicroAnimationMeta[] = [
  {
    id: "funcao-quadratica-coeficientes",
    diagramId: "funcao-quadratica",
    subjects: ["matematica"],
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
  {
    id: "mru-mruv-graficos",
    diagramId: null,
    subjects: ["fisica", "ciencias", "ciencias da natureza"],
    title: {
      "pt-BR": "MRU × MRUV: lendo os gráficos",
      "en-US": "Uniform vs uniformly accelerated motion: reading the graphs",
    },
    durationSeconds: 32.5,
    width: 720,
    height: 1280,
    video: {
      file: "mru-mruv-graficos.mp4",
      repoPath: "content/assets/manim/mru-mruv-graficos.mp4",
      bytes: 805_148,
      sha256: "e4441124cc09cc1d6e6b221ec90530752840f344b8b0dde56cee1b1fd6a7608b",
      captionFile: "mru-mruv-graficos.pt-BR.vtt",
    },
    poster: {
      file: "mru-mruv-graficos.webp",
      width: 720,
      height: 1280,
      bytes: 39_590,
      sha256: "fcf1d2938aa42e23c2753625d2eb4e4ca02fe8e21c5f84a5fc235b0401618066",
    },
    storyboard: {
      file: "mru-mruv-storyboard.webp",
      width: 720,
      height: 3840,
      bytes: 114_564,
      sha256: "947f63f0d74ea76380eeaf041e8e798438b1a7ebeb610940bf3a2fa7fa2e3911",
    },
    finalFrame: {
      file: "mru-mruv-frame-final.webp",
      width: 720,
      height: 1280,
      bytes: 42_688,
      sha256: "63d951bcb00a8fe1906f7114d937ffecd0c2ad2781e3c90c681d032f2524b91d",
    },
    altText: {
      "pt-BR":
        "Dois gráficos em fundo escuro. Em cima, posição × tempo: " +
        "reta violeta s = 2t e parábola laranja s = t²/2 chegando " +
        "juntas a 8 m em 4 s. Embaixo, velocidade × tempo: " +
        "horizontal violeta v = 2 e reta laranja v = t chegando a " +
        "4 m/s. Título: MRU × MRUV: lendo os gráficos.",
      "en-US":
        "Two graphs on a dark background, with Portuguese labels. " +
        "On top, position × time: violet line s = 2t and orange " +
        "parabola s = t²/2 reaching 8 m together at 4 s. Below, " +
        "velocity × time: violet horizontal v = 2 and orange line " +
        "v = t reaching 4 m/s. Title: MRU × MRUV, reading the graphs.",
    },
    storyboardAltText: {
      "pt-BR":
        "Três quadros: os quatro gráficos completos; as áreas sob " +
        "v × t sombreadas valendo 8 m nos dois movimentos; o resumo " +
        "final com inclinação e área.",
      "en-US":
        "Three frames with Portuguese labels: the four complete " +
        "graphs; the shaded areas under v × t worth 8 m in both " +
        "motions; the final summary with slope and area.",
    },
    transcript: {
      "pt-BR":
        "[Título: “MRU × MRUV: lendo os gráficos”. Dois painéis " +
        "empilhados: posição × tempo (s × t) em cima, velocidade × " +
        "tempo (v × t) embaixo. MRU em violeta, v = 2 m/s; MRUV em " +
        "laranja, a = 1 m/s².] Dois movimentos, dois gráficos: " +
        "posição e velocidade no tempo. [As curvas violetas são " +
        "desenhadas: reta s = 2t e horizontal v = 2.] MRU: " +
        "velocidade constante. s × t é reta; v × t é horizontal. " +
        "[As curvas laranjas são desenhadas: parábola s = t²/2 e " +
        "reta v = t, que cruza a horizontal em t = 2 s.] MRUV: " +
        "aceleração constante. s × t: parábola · v × t: reta " +
        "inclinada. [Uma tangente tracejada rosa toca a parábola " +
        "em t = 3 s.] Em s × t, a inclinação da curva é a " +
        "velocidade. [As áreas sob as curvas de v × t são " +
        "sombreadas: retângulo de 2 × 4 = 8 m e triângulo de " +
        "(4 × 4) ÷ 2 = 8 m.] Em v × t, a área sob a curva é o " +
        "deslocamento Δs. [Quatro pontos avançam juntos nos dois " +
        "painéis, de t = 0 a t = 4 s.] Acompanhe os pontos nos " +
        "dois gráficos ao mesmo tempo. [Os pontos de posição se " +
        "encontram em 8 m; os de velocidade estão em 2 e 4 m/s.] " +
        "Em t = 4 s, ambos estão em 8 m, mas v = 2 m/s (MRU) e " +
        "4 m/s (MRUV). [Resumo final.] MRU: v constante, s × t é " +
        "reta. MRUV: a constante, s × t é parábola. s × t: " +
        "inclinação = v. v × t: inclinação = a, área = Δs.",
      "en-US":
        "[Title in Portuguese: “MRU × MRUV: reading the graphs”. " +
        "Two stacked panels: position × time (s × t) on top, " +
        "velocity × time (v × t) below. Uniform motion (MRU) in " +
        "violet, v = 2 m/s; uniformly accelerated motion (MRUV) " +
        "in orange, a = 1 m/s².] Two motions, two graphs: " +
        "position and velocity over time. [The violet curves are " +
        "drawn: line s = 2t and horizontal v = 2.] MRU: constant " +
        "velocity. s × t is a line; v × t is horizontal. [The " +
        "orange curves are drawn: parabola s = t²/2 and line " +
        "v = t, crossing the horizontal at t = 2 s.] MRUV: " +
        "constant acceleration. s × t: parabola · v × t: slanted " +
        "line. [A pink dashed tangent touches the parabola at " +
        "t = 3 s.] In s × t, the slope of the curve is the " +
        "velocity. [The areas under the v × t curves are shaded: " +
        "rectangle 2 × 4 = 8 m and triangle (4 × 4) ÷ 2 = 8 m.] " +
        "In v × t, the area under the curve is the displacement " +
        "Δs. [Four points move together across both panels, from " +
        "t = 0 to t = 4 s.] Follow the points in both graphs at " +
        "the same time. [The position points meet at 8 m; the " +
        "velocity points are at 2 and 4 m/s.] At t = 4 s, both " +
        "are at 8 m, but v = 2 m/s (MRU) and 4 m/s (MRUV). " +
        "[Final summary.] MRU: constant v, s × t is a line. " +
        "MRUV: constant a, s × t is a parabola. s × t: slope = v. " +
        "v × t: slope = a, area = Δs.",
    },
    origin: ORIGIN_MRU,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Rótulos e legendas queimados em pt-BR nas duas línguas da UI; versão en-US exige re-render da cena Manim.",
      "Um exemplo só, valores redondos: MRU v = 2 m/s × MRUV a = 1 m/s² com v₀ = 0, encontro exato em t = 4 s; sem v₀ ≠ 0 nem frenagem (a < 0).",
      "Eixos não isométricos (escalas de s, v e t diferentes para caber no retrato): a inclinação é comparativa, não medida angular fiel.",
      "Sem narração e sem LaTeX: fórmulas em Unicode (t², Δs, ×, →).",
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

/**
 * MRU × MRUV keyword rule (Piloto D, conservative): the prompt
 * must name the motion — MRU/MRUV token or the full pt-BR name.
 * Graph mentions alone ("gráfico s × t", "v × t", "parábola",
 * "inclinação", "área sob a curva") never match: they occur in
 * quadratic-function, work/energy and other questions where this
 * card would teach the wrong topic. "Movimento circular
 * uniforme" (MCU) contains neither the token nor the phrases
 * below, so it cannot match on its own.
 */
const MRU_MRUV_PHRASES = [
  "movimento retilineo uniforme",
  "movimento retilineo uniformemente variado",
  "movimento uniformemente variado",
  "movimento uniforme",
] as const;

function matchesMruMruv(prompt: string): boolean {
  if (/\bmruv?\b/.test(prompt)) return true;
  return MRU_MRUV_PHRASES.some((phrase) => prompt.includes(phrase));
}

export interface MicroAnimationQuery extends SupportDiagramQuery {
  /** Id returned by matchSupportDiagram for the same question, so
   * ambiguity with a support diagram can suppress the card. */
  diagramId?: string | null | undefined;
}

/**
 * Which micro-animation (if any) may show for a question, under
 * the same conservative rules as matchSupportDiagram: prompt
 * keywords only (never the explanation), subject must agree when
 * known (area fallback as in diagrams-logic), and ambiguity
 * means none — if a support diagram matched and it is not this
 * animation's own diagram (e.g. a prompt naming both MRUV and
 * the quadratic function, or MRU next to the vectors diagram),
 * no card shows rather than a possibly wrong one. A missing
 * card is fine; a wrong one teaches wrong.
 */
export function matchMicroAnimation(query: MicroAnimationQuery): MicroAnimationMeta | null {
  const prompt = normalizeDiagramText(query.prompt);
  let subject = query.subjectName ? normalizeDiagramText(query.subjectName) : null;
  if (subject === null && query.area) {
    const area = normalizeDiagramText(query.area);
    if (area.includes("natureza")) subject = "ciencias da natureza";
    else if (area.includes("matematica")) subject = "matematica";
  }
  const subjectAgrees = (meta: MicroAnimationMeta): boolean =>
    subject === null || meta.subjects.some((s) => subject!.includes(s));

  const candidates = MICRO_ANIMATION_META.filter((meta) => {
    if (!subjectAgrees(meta)) return false;
    if (meta.diagramId !== null) return query.diagramId === meta.diagramId;
    // No own diagram: any competing diagram match is ambiguity.
    if (query.diagramId) return false;
    return meta.id === "mru-mruv-graficos" && matchesMruMruv(prompt);
  });
  return candidates.length === 1 ? candidates[0]! : null;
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
