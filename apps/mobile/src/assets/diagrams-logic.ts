/**
 * Support diagrams (Piloto A, integrated 2026-12-27): original
 * goStudy artwork, simplified, NEVER an official exam figure.
 *
 * Usage rule (inviolable, from the pilot): a diagram may only be
 * shown AFTER the attempt (answer-key/explanation area), on a
 * flashcard back, or as lesson support. Never before answering,
 * never inside past-exam booklet rendering as if it were the
 * official figure. The only surface wired today is AnswerKeyView,
 * which itself only renders post-answer.
 *
 * This module is pure logic + metadata (no image requires) so the
 * matcher is unit-testable on vitest; the bundled WebP requires
 * live in ./diagrams.ts. Provenance/license records live in
 * apps/mobile/assets/diagrams/assets.json (validated against
 * tools/assets.schema.json by diagrams.test.ts) and the SVG
 * sources in assets/diagrams-src/ (repo root, not bundled).
 * Pipeline/budgets/guardrails: docs/ASSET-PIPELINE.md.
 */

export type SupportDiagramId = "celula-eucarionte" | "circuito-eletrico" | "funcao-quadratica";

export interface SupportDiagramMeta {
  id: SupportDiagramId;
  /** Bundled file name under apps/mobile/assets/diagrams/. */
  file: string;
  /** Intrinsic size of the bundled WebP (aspect for layout). */
  width: number;
  height: number;
  title: { "pt-BR": string; "en-US": string };
  /** Full alt text; the image labels are pt-BR in both locales. */
  altText: { "pt-BR": string; "en-US": string };
  /** Subject names (normalized) this diagram may appear under. */
  subjects: readonly string[];
  /** Topic keywords, for documentation/search; matcher rules below. */
  keywords: readonly string[];
  origin: string;
  license: string;
  attribution: string;
  /** Declared simplifications/limits (pilot diagramas.md). */
  limits: readonly string[];
}

const ORIGIN =
  "Arte original do goStudy (Piloto A, 2026-12-27), desenhada por " +
  "código local (SVG em assets/diagrams-src/) e otimizada com " +
  "tools/optimize-asset.py. Nenhum material de terceiros.";
const LICENSE = "produção própria — diagrama simplificado, não é figura oficial de prova";
const ATTRIBUTION = "Diagrama original goStudy · simplificado — não é figura oficial de prova";

export const SUPPORT_DIAGRAM_META: readonly SupportDiagramMeta[] = [
  {
    id: "celula-eucarionte",
    file: "celula-eucarionte.webp",
    width: 1080,
    height: 1216,
    title: { "pt-BR": "Célula eucarionte", "en-US": "Eukaryotic cell" },
    altText: {
      "pt-BR":
        "Diagrama esquemático de uma célula animal sobre fundo escuro. " +
        "Uma elipse grande com borda em gradiente violeta-rosa-laranja " +
        "representa a célula, rotulada “Membrana plasmática” na borda e " +
        "“Citoplasma” no interior. À esquerda, um círculo violeta com um " +
        "círculo rosa no centro é o “Núcleo”. Arcos azuis ao redor do " +
        "núcleo são o “Retículo endoplasmático”. Duas estruturas ovais " +
        "laranjas com uma linha ondulada interna são as “Mitocôndria”. " +
        "Três arcos amarelos empilhados são o “Complexo golgiense”. " +
        "Pontinhos rosa espalhados são os “Ribossomos”. Rodapé: " +
        "“Diagrama original goStudy · simplificado — não é figura " +
        "oficial de prova”.",
      "en-US":
        "Schematic diagram of an animal cell on a dark background, " +
        "with Portuguese labels. A large ellipse with a " +
        "violet-pink-orange gradient border is the cell, labeled " +
        "“Membrana plasmática” (plasma membrane) at the border and " +
        "“Citoplasma” (cytoplasm) inside. On the left, a violet " +
        "circle with a pink center is the “Núcleo” (nucleus). Blue " +
        "arcs around it are the “Retículo endoplasmático” " +
        "(endoplasmic reticulum). Two orange oval structures with a " +
        "wavy inner line are the “Mitocôndria” (mitochondria). Three " +
        "stacked yellow arcs are the “Complexo golgiense” (Golgi " +
        "complex). Small pink dots are the “Ribossomos” (ribosomes). " +
        "Footer: original goStudy diagram, simplified — not an " +
        "official exam figure.",
    },
    subjects: ["biologia", "ciencias", "ciencias da natureza"],
    keywords: ["citologia", "célula eucarionte", "célula animal", "organelas"],
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Célula animal genérica: sem parede celular, cloroplastos nem vacúolo central — não serve para célula vegetal.",
      "Fora de escala; retículo rugoso/liso não diferenciados; citoesqueleto, lisossomos, centríolos e carioteca omitidos.",
      "Nucléolo desenhado mas não rotulado; cores são código visual do goStudy.",
    ],
  },
  {
    id: "circuito-eletrico",
    file: "circuito-eletrico.webp",
    width: 1080,
    height: 1216,
    title: { "pt-BR": "Circuito elétrico simples", "en-US": "Simple electric circuit" },
    altText: {
      "pt-BR":
        "Diagrama de um circuito elétrico em série sobre fundo escuro, " +
        "desenhado como um retângulo de fios. À esquerda, a “Bateria”, " +
        "com a placa longa rosa marcada “+” em cima e a placa curta " +
        "azul marcada “−” embaixo. No topo, um zigue-zague laranja é o " +
        "“Resistor”, que limita a corrente. À direita, um círculo " +
        "laranja com o símbolo de diodo e raios amarelos é o “LED”, " +
        "que emite luz. Embaixo, uma barra violeta é o “Interruptor " +
        "fechado”, que fecha o caminho da corrente. Setas rosas " +
        "indicam a corrente no sentido convencional, do polo positivo " +
        "pelo resistor e pelo LED de volta pelo interruptor. Rodapé: " +
        "“Diagrama original goStudy · simplificado — não é figura " +
        "oficial de prova”.",
      "en-US":
        "Diagram of a series electric circuit on a dark background, " +
        "with Portuguese labels, drawn as a rectangle of wires. On " +
        "the left, the “Bateria” (battery), long pink plate marked " +
        "“+” on top and short blue plate marked “−” below. At the " +
        "top, an orange zigzag is the “Resistor”, which limits the " +
        "current. On the right, an orange circle with a diode symbol " +
        "and yellow rays is the “LED”, which emits light. At the " +
        "bottom, a violet bar is the “Interruptor fechado” (closed " +
        "switch). Pink arrows show conventional current, from the " +
        "positive pole through the resistor and LED back through the " +
        "switch. Footer: original goStudy diagram, simplified — not " +
        "an official exam figure.",
    },
    subjects: ["fisica", "ciencias", "ciencias da natureza"],
    keywords: ["circuito elétrico", "resistor", "LED", "corrente elétrica"],
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Sem valores (tensão, resistência, corrente): qualitativo, não serve para cálculo.",
      "Fios e bateria ideais; sentido convencional da corrente (elétrons fluem ao contrário).",
      "Interruptor fechado (LED aceso); símbolo do LED simplificado.",
    ],
  },
  {
    id: "funcao-quadratica",
    file: "funcao-quadratica.webp",
    width: 1080,
    height: 1216,
    title: { "pt-BR": "Função quadrática", "en-US": "Quadratic function" },
    altText: {
      "pt-BR":
        "Gráfico da função f(x) = x² − 4x + 3 sobre fundo escuro, com " +
        "eixos x e y e grade suave. A parábola, em gradiente " +
        "violeta-rosa-laranja com concavidade para cima, corta o eixo " +
        "y em 3 e o eixo x em dois pontos laranja rotulados “Raízes: " +
        "x = 1 e x = 3”. O ponto mais baixo, em rosa, é rotulado " +
        "“Vértice V(2, −1)”. Uma linha vertical tracejada azul pelo " +
        "vértice é rotulada “Eixo de simetria: x = 2”. Rodapé: " +
        "“Diagrama original goStudy · simplificado — não é figura " +
        "oficial de prova”.",
      "en-US":
        "Graph of f(x) = x² − 4x + 3 on a dark background, with " +
        "Portuguese labels, x and y axes and a soft grid. The " +
        "parabola, in a violet-pink-orange gradient opening upward, " +
        "crosses the y axis at 3 and the x axis at two orange points " +
        "labeled “Raízes: x = 1 e x = 3” (roots). Its lowest point, " +
        "in pink, is labeled “Vértice V(2, −1)” (vertex). A dashed " +
        "blue vertical line through the vertex is labeled “Eixo de " +
        "simetria: x = 2” (axis of symmetry). Footer: original " +
        "goStudy diagram, simplified — not an official exam figure.",
    },
    subjects: ["matematica"],
    keywords: ["função quadrática", "função do 2º grau", "parábola", "vértice"],
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Um único exemplo (a = 1 > 0, Δ > 0, duas raízes reais distintas); sem Δ = 0, Δ < 0 nem concavidade para baixo.",
      "Janela recortada (x de −0,8 a 4,8; y de −2 a 6): a parábola continua fora da área desenhada.",
      "Mostra onde cada elemento fica, não como calculá-lo (sem Bhaskara).",
    ],
  },
];

/** Lowercase + strip accents, for keyword/subject comparison. */
export function normalizeDiagramText(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
}

function has(text: string, phrase: string): boolean {
  return text.includes(phrase);
}

function countTerms(text: string, terms: readonly string[]): number {
  return terms.filter((term) => text.includes(term)).length;
}

const ORGANELLES = [
  "mitocondria",
  "ribossomo",
  "complexo golgiense",
  "aparelho de golgi",
  "reticulo endoplasmatico",
  "membrana plasmatica",
  "citoplasma",
  "organela",
] as const;

/** Plant-cell markers: the animal-cell diagram must not appear. */
const PLANT_MARKERS = [
  "celula vegetal",
  "cloroplasto",
  "parede celular",
  "fotossintese",
  "vacuolo",
] as const;

function matchesCell(prompt: string): boolean {
  if (PLANT_MARKERS.some((marker) => has(prompt, marker))) return false;
  // "célula" alone is not enough (planilha, combustível, solar…).
  if (has(prompt, "celula-tronco") || has(prompt, "celula tronco")) return false;
  if (
    has(prompt, "citologia") ||
    has(prompt, "celula eucarionte") ||
    has(prompt, "celula animal") ||
    has(prompt, "eucarionte")
  ) {
    return true;
  }
  const organelles = countTerms(prompt, ORGANELLES);
  if (organelles >= 2) return true;
  return organelles >= 1 && has(prompt, "celula");
}

function matchesCircuit(prompt: string): boolean {
  // The diagram is a series circuit; a parallel-only question gets
  // no diagram rather than a misleading one.
  if (has(prompt, "paralelo") && !has(prompt, "serie")) return false;
  const components = countTerms(prompt, [
    "resistor",
    "led",
    "bateria",
    "interruptor",
    "corrente eletrica",
    "tensao eletrica",
    "lei de ohm",
  ]);
  if (has(prompt, "circuito eletrico")) return true;
  if (has(prompt, "circuito") && components >= 1) return true;
  return components >= 2 && (has(prompt, "corrente") || has(prompt, "ohm"));
}

function matchesQuadratic(prompt: string): boolean {
  if (
    has(prompt, "funcao quadratica") ||
    has(prompt, "funcao do 2") ||
    has(prompt, "funcao do segundo grau")
  ) {
    return true;
  }
  // "Parábola" alone may be an antenna/conic; require function terms.
  if (!has(prompt, "parabola")) return false;
  return (
    countTerms(prompt, [
      "vertice",
      "raiz",
      "raizes",
      "eixo de simetria",
      "concavidade",
      "funcao",
      "grafico",
    ]) >= 1
  );
}

const MATCHERS: Record<SupportDiagramId, (prompt: string) => boolean> = {
  "celula-eucarionte": matchesCell,
  "circuito-eletrico": matchesCircuit,
  "funcao-quadratica": matchesQuadratic,
};

export interface SupportDiagramQuery {
  /** Question prompt (stem). Explanation is deliberately NOT used:
   * provenance/other-topic mentions there would false-positive. */
  prompt: string;
  /** Display subject name when the caller knows it. When present
   * and not in the diagram's subject list, the diagram is blocked
   * even if keywords match (keyword + subject, conservative). */
  subjectName?: string | null | undefined;
  /** Exam area label when known; only used as a subject fallback. */
  area?: string | null | undefined;
}

/**
 * Conservative matcher: returns a diagram id only when exactly one
 * diagram matches the prompt keywords and the subject (when known)
 * agrees. Ambiguous (2+) or subject-mismatched prompts get none —
 * a missing diagram is fine, a wrong one teaches wrong.
 */
export function matchSupportDiagram(query: SupportDiagramQuery): SupportDiagramId | null {
  const prompt = normalizeDiagramText(query.prompt);
  let subject = query.subjectName ? normalizeDiagramText(query.subjectName) : null;
  if (subject === null && query.area) {
    // Area fallback only when it maps unambiguously; other areas
    // (linguagens, humanas…) never block on their own.
    const area = normalizeDiagramText(query.area);
    if (area.includes("natureza")) subject = "ciencias da natureza";
    else if (area.includes("matematica")) subject = "matematica";
  }
  const matches = SUPPORT_DIAGRAM_META.filter((meta) => {
    if (subject !== null && !meta.subjects.some((s) => subject.includes(s))) {
      return false;
    }
    return MATCHERS[meta.id](prompt);
  });
  return matches.length === 1 ? matches[0]!.id : null;
}
