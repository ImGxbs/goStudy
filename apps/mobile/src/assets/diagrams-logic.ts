/**
 * Support diagrams (Pilotos A+B, integrated 2026-12-27): original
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

export type SupportDiagramId =
  | "celula-eucarionte"
  | "circuito-eletrico"
  | "funcao-quadratica"
  | "celula-vegetal"
  | "vetores"
  | "escala-ph"
  | "ciclo-trigonometrico";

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
const ORIGIN_B =
  "Arte original do goStudy (Piloto B, 2026-12-27), desenhada por " +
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
  {
    id: "celula-vegetal",
    file: "celula-vegetal.webp",
    width: 1080,
    height: 1260,
    title: { "pt-BR": "Célula vegetal", "en-US": "Plant cell" },
    altText: {
      "pt-BR":
        "Diagrama simplificado de uma célula vegetal sobre fundo escuro. A " +
        "célula tem formato arredondado e é envolvida por uma parede celular " +
        "verde espessa, com a membrana plasmática logo dentro dela. No centro, " +
        "um grande vacúolo central azul ocupa a maior parte do interior. Ao " +
        "redor dele há quatro cloroplastos verdes ovais, um núcleo violeta com " +
        "centro rosa no canto inferior esquerdo, uma mitocôndria laranja no " +
        "canto inferior direito e pequenos pontos rosa representando " +
        "ribossomos. Rótulos ligam cada estrutura ao seu nome: parede celular, " +
        "membrana plasmática, cloroplasto, vacúolo central, núcleo, " +
        "mitocôndria e ribossomos. Rodapé: Diagrama de apoio do goStudy, " +
        "simplificado, não é figura oficial de prova.",
      "en-US":
        "Simplified diagram of a plant cell on a dark background, with " +
        "Portuguese labels. The rounded cell is surrounded by a thick green " +
        "cell wall (“parede celular”), with the plasma membrane (“membrana " +
        "plasmática”) just inside it. In the center, a large blue central " +
        "vacuole (“vacúolo central”) takes up most of the interior. Around " +
        "it are four oval green chloroplasts (“cloroplasto”), a violet " +
        "nucleus (“núcleo”) with a pink center in the lower left corner, an " +
        "orange mitochondrion (“mitocôndria”) in the lower right corner, " +
        "and small pink dots for ribosomes (“ribossomos”). Labels link each " +
        "structure to its name. Footer: goStudy support diagram, " +
        "simplified, not an official exam figure.",
    },
    subjects: ["biologia", "ciencias", "ciencias da natureza"],
    keywords: ["célula vegetal", "cloroplasto", "parede celular", "vacúolo central"],
    origin: ORIGIN_B,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Forma e proporções esquemáticas; vacúolo grande é típico de célula vegetal adulta, não de todas.",
      "Omitidos retículo endoplasmático, complexo golgiense, citoesqueleto, plasmodesmos e tonoplasto; cloroplastos sem tilacoides/grana detalhados.",
      "Núcleo deslocado para a periferia pelo vacúolo; cores não são as reais (identidade gS + verde didático).",
    ],
  },
  {
    id: "vetores",
    file: "vetores.webp",
    width: 1080,
    height: 1306,
    title: { "pt-BR": "Vetores", "en-US": "Vectors" },
    altText: {
      "pt-BR":
        "Diagrama simplificado de vetores em dois painéis sobre fundo escuro. " +
        "Painel 1, soma: dois vetores partem da mesma origem, o vetor a rosa, " +
        "mais horizontal, e o vetor b laranja, mais inclinado; linhas " +
        "tracejadas completam o paralelogramo e a resultante r, em branco, é a " +
        "diagonal do paralelogramo, com r igual a a mais b. Painel 2, " +
        "decomposição: um vetor força F rosa forma um ângulo teta com o eixo x; " +
        "sua componente horizontal, em azul, vale Fx igual a F vezes cosseno de " +
        "teta, e sua componente vertical, em amarelo, vale Fy igual a F vezes " +
        "seno de teta, com linhas tracejadas ligando a ponta de F aos eixos. " +
        "Rodapé: Diagrama de apoio do goStudy, simplificado, não é figura " +
        "oficial de prova.",
      "en-US":
        "Simplified diagram of vectors in two panels on a dark background, " +
        "with Portuguese labels. Panel 1, addition (“soma”): two vectors " +
        "start from the same origin, vector a in pink, more horizontal, and " +
        "vector b in orange, more slanted; dashed lines complete the " +
        "parallelogram and the resultant r, in white, is its diagonal, with " +
        "r equal to a plus b. Panel 2, decomposition (“decomposição”): a " +
        "force vector F in pink makes an angle theta with the x axis; its " +
        "horizontal component, in blue, is Fx equal to F times cosine of " +
        "theta, and its vertical component, in yellow, is Fy equal to F " +
        "times sine of theta, with dashed lines from the tip of F to the " +
        "axes. Footer: goStudy support diagram, simplified, not an " +
        "official exam figure.",
    },
    subjects: ["fisica", "matematica", "ciencias", "ciencias da natureza"],
    keywords: ["vetores", "soma de vetores", "vetor resultante", "decomposição de força"],
    origin: ORIGIN_B,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Vetores sem seta sobre a letra (a, b, r, F em negrito colorido); a convenção de seta/sobrescrito fica para o texto da explicação.",
      "Um único ângulo genérico θ, sem valores numéricos, escala nem unidades.",
      "Soma só pelo paralelogramo (sem regra do polígono/ponta-cauda); decomposição só em eixos perpendiculares x/y.",
    ],
  },
  {
    id: "escala-ph",
    file: "escala-ph.webp",
    width: 1080,
    height: 972,
    title: { "pt-BR": "Escala de pH", "en-US": "pH scale" },
    altText: {
      "pt-BR":
        "Diagrama simplificado da escala de pH de 0 a 14 sobre fundo escuro, " +
        "com a fórmula pH igual a menos log da concentração de H mais. Uma " +
        "barra horizontal em degradê vai do vermelho, no 0, ao violeta, no 14, " +
        "passando por laranja, amarelo, verde e azul. Acima da barra, três " +
        "faixas: ácido, à esquerda; neutro, no 7; e básico ou alcalino, à " +
        "direita. Exemplos com valores aproximados marcados na barra: suco " +
        "gástrico, pH de 1 a 2; limão, aproximadamente 2; café, aproximadamente " +
        "5; água pura, 7; sangue, aproximadamente 7,4; sabão, aproximadamente " +
        "9 a 10; e água sanitária, aproximadamente 12. Abaixo, um aviso: cada " +
        "unidade a menos no pH significa 10 vezes mais H mais, ou seja, mais " +
        "ácido; pH 3 é 100 vezes mais ácido que pH 5. Rodapé: Diagrama de " +
        "apoio do goStudy, simplificado, não é figura oficial de prova.",
      "en-US":
        "Simplified diagram of the pH scale from 0 to 14 on a dark " +
        "background, with Portuguese labels and the formula pH equals minus " +
        "log of the H plus concentration. A horizontal gradient bar runs " +
        "from red at 0 to violet at 14, through orange, yellow, green and " +
        "blue. Above the bar, three bands: acidic (“ácido”) on the left; " +
        "neutral (“neutro”) at 7; and basic or alkaline (“básico/alcalino”) " +
        "on the right. Examples with approximate values marked on the bar: " +
        "gastric juice, pH 1 to 2; lemon, about 2; coffee, about 5; pure " +
        "water, 7; blood, about 7.4; soap, about 9 to 10; and bleach, " +
        "about 12. Below, a note: each unit lower in pH means 10 times " +
        "more H plus, that is, more acidic; pH 3 is 100 times more acidic " +
        "than pH 5. Footer: goStudy support diagram, simplified, not an " +
        "official exam figure.",
    },
    subjects: ["quimica", "ciencias", "ciencias da natureza"],
    keywords: ["escala de pH", "pH", "ácido", "base", "alcalino"],
    origin: ORIGIN_B,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Escala truncada em 0–14 (existem pH negativos e acima de 14 em soluções concentradas).",
      "Valores dos exemplos são aproximados e variam com concentração/temperatura; neutralidade em 7 vale a 25 °C.",
      "Cores do degradê são convenção didática, não cor real das substâncias; [H⁺] em mol/L implícito, sem atividade/coeficiente.",
    ],
  },
  {
    id: "ciclo-trigonometrico",
    file: "ciclo-trigonometrico.webp",
    width: 1080,
    height: 1306,
    title: { "pt-BR": "Ciclo trigonométrico", "en-US": "Trigonometric cycle (unit circle)" },
    altText: {
      "pt-BR":
        "Diagrama simplificado do ciclo trigonométrico sobre fundo escuro: um " +
        "círculo de raio 1 centrado na origem, cortado pelos eixos x e y, com " +
        "os ângulos 0 grau à direita, 90 graus no topo, 180 graus à esquerda e " +
        "270 graus embaixo. Um ponto laranja sobre o círculo no primeiro " +
        "quadrante marca o ângulo teta de 30 graus a partir do eixo x; linhas " +
        "tracejadas mostram suas projeções: no eixo x, cosseno de 30 graus " +
        "igual a raiz de 3 sobre 2, em azul; no eixo y, seno de 30 graus igual " +
        "a um meio, em rosa. Em cada quadrante, os sinais: primeiro quadrante, " +
        "seno e cosseno positivos; segundo, seno positivo e cosseno negativo; " +
        "terceiro, ambos negativos; quarto, seno negativo e cosseno positivo. " +
        "Rodapé: Diagrama de apoio do goStudy, simplificado, não é figura " +
        "oficial de prova.",
      "en-US":
        "Simplified diagram of the trigonometric cycle (unit circle) on a " +
        "dark background, with Portuguese labels: a circle of radius 1 " +
        "centered at the origin, cut by the x and y axes, with angles " +
        "0 degrees on the right, 90 degrees at the top, 180 degrees on the " +
        "left and 270 degrees at the bottom. An orange point on the circle " +
        "in the first quadrant marks angle theta of 30 degrees from the " +
        "x axis; dashed lines show its projections: on the x axis, cosine " +
        "of 30 degrees equals square root of 3 over 2, in blue; on the " +
        "y axis, sine of 30 degrees equals one half, in pink. In each " +
        "quadrant, the signs: first quadrant, sine and cosine positive; " +
        "second, sine positive and cosine negative; third, both negative; " +
        "fourth, sine negative and cosine positive. Footer: goStudy " +
        "support diagram, simplified, not an official exam figure.",
    },
    subjects: ["matematica"],
    keywords: ["ciclo trigonométrico", "seno", "cosseno", "quadrantes", "ângulos notáveis"],
    origin: ORIGIN_B,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Só o exemplo de 30° desenhado (45°/60° e os demais notáveis não marcados, para não poluir).",
      "Sem tangente nem eixo das tangentes; ângulos só em graus (sem radianos); sinais só de seno/cosseno.",
      "Ponto P = (cos θ, sen θ) descrito no subtítulo/alt text, sem rótulo na arte.",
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

function matchesPlantCell(prompt: string): boolean {
  // Comparison animal x vegetal: neither single diagram suffices.
  if (has(prompt, "celula animal")) return false;
  // "Fotossíntese" alone is not enough (ecology/biochemistry may
  // not be about plant-cell structure); it needs a plant marker.
  return (
    has(prompt, "celula vegetal") ||
    has(prompt, "cloroplasto") ||
    has(prompt, "parede celular") ||
    has(prompt, "vacuolo central")
  );
}

/** Biological/programming "vetor" must never get the physics one. */
const VECTOR_EXCLUSIONS = [
  "mosquito",
  "dengue",
  "doenca",
  "transmissor",
  "malaria",
  "zika",
  "chikungunya",
  "febre amarela",
  "hospedeiro",
  "parasita",
  "programacao",
  "codigo",
  "algoritmo",
  "array",
  "python",
  "javascript",
] as const;

function matchesVectors(prompt: string): boolean {
  if (VECTOR_EXCLUSIONS.some((term) => has(prompt, term))) return false;
  if (has(prompt, "regra do paralelogramo")) return true;
  if (has(prompt, "decomposicao de forca") || has(prompt, "componentes da forca")) return true;
  // "Vetor" alone is not enough: require sum/decomposition terms.
  if (!has(prompt, "vetor")) return false;
  return (
    countTerms(prompt, [
      "soma",
      "resultante",
      "decomposicao",
      "componente",
      "paralelogramo",
      "modulo",
    ]) >= 1
  );
}

function matchesPh(prompt: string): boolean {
  if (has(prompt, "escala de ph") || has(prompt, "potencial hidrogenionico")) return true;
  // Word-boundary pH (normalized lowercase) + acid/base context or
  // a numeric value; "ácido/base" without pH gets no diagram.
  if (!/\bph\b/.test(prompt)) return false;
  if (/\bph\s*(de\s*)?[-=]?\s*\d/.test(prompt)) return true;
  return (
    countTerms(prompt, [
      "acido",
      "acidez",
      "base",
      "alcalin",
      "neutro",
      "neutralidade",
      "escala",
      "indicador",
      "concentracao",
      "hidrogenio",
    ]) >= 1
  );
}

function matchesTrigCycle(prompt: string): boolean {
  if (has(prompt, "ciclo trigonometrico") || has(prompt, "circulo trigonometrico")) return true;
  const hasSine = has(prompt, "seno");
  const hasCosine = has(prompt, "cosseno");
  // Right-triangle trig is not the cycle (unless cycle/quadrant).
  if (has(prompt, "triangulo retangulo") && !has(prompt, "quadrante") && !has(prompt, "ciclo")) {
    return false;
  }
  if (has(prompt, "angulos notaveis") && (hasSine || hasCosine || has(prompt, "trigonometr"))) {
    return true;
  }
  // "Seno" (or "cosseno") alone is not enough.
  if (!hasSine || !hasCosine) return false;
  if (has(prompt, "quadrante") || has(prompt, "sinal") || has(prompt, "notave")) return true;
  // Notable-angle values, e.g. "seno e cosseno de 30 graus".
  return /\b(30|45|60|90|180|270|360)\s*(graus|°)/.test(prompt);
}

const MATCHERS: Record<SupportDiagramId, (prompt: string) => boolean> = {
  "celula-eucarionte": matchesCell,
  "circuito-eletrico": matchesCircuit,
  "funcao-quadratica": matchesQuadratic,
  "celula-vegetal": matchesPlantCell,
  vetores: matchesVectors,
  "escala-ph": matchesPh,
  "ciclo-trigonometrico": matchesTrigCycle,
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
