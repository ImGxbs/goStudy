/**
 * Support diagrams (Pilotos A+B 2026-12-27, Piloto D frente 1
 * 2026-12-28): original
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
  | "ciclo-trigonometrico"
  | "probabilidade"
  | "solidos-geometricos"
  | "calor-temperatura"
  | "media-mediana-moda";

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
const ORIGIN_D =
  "Arte original do goStudy (Piloto D, frente 1 — diagramas por " +
  "incidência, integrada 2026-12-28), desenhada por código local " +
  "(SVG em assets/diagrams-src/) e otimizada com " +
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
  {
    id: "probabilidade",
    file: "probabilidade.webp",
    width: 1080,
    height: 1332,
    title: { "pt-BR": "Probabilidade", "en-US": "Probability" },
    altText: {
      "pt-BR":
        "Diagrama simplificado de probabilidade sobre fundo escuro. Uma urna " +
        "transparente contém 10 bolas: 3 rosas e 7 violetas. A legenda diz: 3 " +
        "rosas são os casos favoráveis; 7 outras, 10 possíveis no total. Abaixo, " +
        "a fórmula geral: P de evento igual a casos favoráveis dividido por " +
        "casos possíveis. No exemplo, P de sair rosa igual a 3 décimos, igual a " +
        "0,3, igual a 30 por cento. Um cartão destacado mostra o complemento: " +
        "P de não sair rosa igual a 1 menos 3 décimos, igual a 7 décimos, igual " +
        "a 70 por cento; e lembra que P sempre fica entre 0, impossível, e 1, " +
        "certo. Rodapé: Diagrama de apoio do goStudy, simplificado, não é " +
        "figura oficial de prova.",
      "en-US":
        "Simplified diagram of probability on a dark background, with " +
        "Portuguese labels. A transparent urn holds 10 balls: 3 pink and 7 " +
        "violet. The legend says the 3 pink ones are the favorable cases " +
        "(“casos favoráveis”), out of 10 possible cases in total. Below, the " +
        "general formula: P of an event equals favorable cases divided by " +
        "possible cases. In the example, P of drawing pink equals 3 tenths, " +
        "equals 0.3, equals 30 percent. A highlighted card shows the " +
        "complement: P of not drawing pink equals 1 minus 3 tenths, equals " +
        "7 tenths, equals 70 percent; and notes that P always lies between " +
        "0, impossible, and 1, certain. Footer: goStudy support diagram, " +
        "simplified, not an official exam figure.",
    },
    subjects: ["matematica"],
    keywords: [
      "probabilidade",
      "casos favoráveis",
      "espaço amostral",
      "evento complementar",
      "urna",
    ],
    origin: ORIGIN_D,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Só probabilidade clássica com casos equiprováveis: sem probabilidade condicional, Bayes, distribuição binomial ou espaço amostral não equiprovável.",
      "Bolas idênticas exceto pela cor; sorteio sem reposição não discutido; frações com barra (3/10) em vez de fração empilhada.",
      "Exemplo com 10 bolas de propósito (porcentagem direta) — em prova os totais variam. Incidência no banco: 275 questões (auditoria Piloto D).",
    ],
  },
  {
    id: "solidos-geometricos",
    file: "solidos-geometricos.webp",
    width: 1080,
    height: 1404,
    title: { "pt-BR": "Sólidos geométricos", "en-US": "Geometric solids" },
    altText: {
      "pt-BR":
        "Diagrama simplificado dos sólidos geométricos e seus volumes sobre " +
        "fundo escuro, em cinco cartões. Prisma triangular violeta: V igual a " +
        "A b vezes h, onde A b é a área da base e h é a altura. Pirâmide " +
        "laranja de base quadrangular, com a altura h tracejada: V igual a A b " +
        "vezes h dividido por 3, um terço do prisma de mesma base e altura. " +
        "Cilindro azul com raio r marcado na base circular e altura h: V igual " +
        "a pi vezes r ao quadrado vezes h. Cone rosa com altura h e raio r " +
        "tracejados: V igual a pi vezes r ao quadrado vezes h dividido por 3, " +
        "um terço do cilindro de mesma base e altura. Esfera verde com raio r " +
        "do centro até a superfície: V igual a 4 vezes pi vezes r ao cubo " +
        "dividido por 3, só depende do raio. Rodapé: Diagrama de apoio do " +
        "goStudy, simplificado, não é figura oficial de prova.",
      "en-US":
        "Simplified diagram of geometric solids and their volumes on a dark " +
        "background, with Portuguese labels, in five cards. Violet triangular " +
        "prism (“prisma”): V equals A b times h, where A b is the base area " +
        "and h is the height. Orange pyramid (“pirâmide”) with a quadrilateral " +
        "base and dashed height h: V equals A b times h divided by 3, one " +
        "third of the prism with the same base and height. Blue cylinder " +
        "(“cilindro”) with radius r marked on the circular base and height " +
        "h: V equals pi times r squared times h. Pink cone (“cone”) with " +
        "dashed height h and radius r: V equals pi times r squared times h " +
        "divided by 3, one third of the cylinder with the same base and " +
        "height. Green sphere (“esfera”) with radius r from the center to " +
        "the surface: V equals 4 times pi times r cubed divided by 3, " +
        "depending only on the radius. Footer: goStudy support diagram, " +
        "simplified, not an official exam figure.",
    },
    subjects: ["matematica"],
    keywords: ["geometria espacial", "volume", "prisma", "pirâmide", "cilindro", "cone", "esfera"],
    origin: ORIGIN_D,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Só volume: sem área lateral/total, tronco de cone/pirâmide, esfera inscrita/circunscrita ou relações de Euler.",
      "Prisma triangular e pirâmide quadrangular como representantes — as fórmulas valem para qualquer base (só “Ab = área da base” está na arte).",
      "h é sempre a altura perpendicular à base (sólido oblíquo não desenhado); desenhos sem escala entre si; sem unidades nem valor de π. Incidência: 185 questões.",
    ],
  },
  {
    id: "calor-temperatura",
    file: "calor-temperatura.webp",
    width: 1080,
    height: 1404,
    title: { "pt-BR": "Calor × temperatura", "en-US": "Heat vs. temperature" },
    altText: {
      "pt-BR":
        "Diagrama simplificado comparando calor e temperatura sobre fundo " +
        "escuro. Dois cartões de definição: temperatura é a agitação média das " +
        "partículas; calor é a energia transferida do quente para o frio. " +
        "Abaixo, um corpo quente a 80 graus Celsius, laranja, com partículas " +
        "bem agitadas, e um corpo frio a 20 graus Celsius, azul, com partículas " +
        "quase paradas. Uma seta rosa rotulada calor, energia em trânsito, vai " +
        "do corpo quente para o corpo frio. Um cartão explica: o fluxo " +
        "continua até os dois ficarem na mesma temperatura, o equilíbrio " +
        "térmico. Um aviso final diz: não existe calor guardado no corpo; o " +
        "corpo tem energia interna, calor é só o nome da transferência. " +
        "Rodapé: Diagrama de apoio do goStudy, simplificado, não é figura " +
        "oficial de prova.",
      "en-US":
        "Simplified diagram comparing heat and temperature on a dark " +
        "background, with Portuguese labels. Two definition cards: " +
        "temperature (“temperatura”) is the average agitation of the " +
        "particles; heat (“calor”) is the energy transferred from hot to " +
        "cold. Below, a hot body at 80 degrees Celsius, in orange, with " +
        "very agitated particles, and a cold body at 20 degrees Celsius, " +
        "in blue, with almost still particles. A pink arrow labeled heat, " +
        "energy in transit (“energia em trânsito”), goes from the hot body " +
        "to the cold body. A card explains: the flow continues until both " +
        "reach the same temperature, thermal equilibrium (“equilíbrio " +
        "térmico”). A final note says: there is no heat stored in a body; " +
        "the body has internal energy, heat is only the name of the " +
        "transfer. Footer: goStudy support diagram, simplified, not an " +
        "official exam figure.",
    },
    subjects: ["fisica", "quimica", "ciencias", "ciencias da natureza"],
    keywords: [
      "calor",
      "temperatura",
      "equilíbrio térmico",
      "transferência de calor",
      "agitação das partículas",
    ],
    origin: ORIGIN_D,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "80 °C/20 °C são ilustrativos: não são resultado de cálculo nem a temperatura final do equilíbrio (dependeria de massas e calores específicos).",
      "Partículas como bolinhas com risquinhos de agitação — esquema, não modelo molecular real (sem vibração/rotação/translação distinguidas).",
      "Não cobre condução/convecção/radiação, calorimetria (Q = m·c·Δθ), mudanças de fase nem termodinâmica de gases; “energia interna” citada sem fórmula. Incidência: 178 questões.",
    ],
  },
  {
    id: "media-mediana-moda",
    file: "media-mediana-moda.webp",
    width: 1080,
    height: 1404,
    title: { "pt-BR": "Média, mediana e moda", "en-US": "Mean, median and mode" },
    altText: {
      "pt-BR":
        "Diagrama simplificado de média, mediana e moda sobre fundo escuro, " +
        "com o conjunto de dados 2, 3, 3, 5, 7 desenhado como cinco barras com " +
        "alturas proporcionais aos valores. As duas barras de valor 3 estão em " +
        "rosa, porque 3 é a moda, o valor que se repete; a barra do meio tem " +
        "contorno amarelo, porque é a mediana. Três cartões mostram os " +
        "cálculos: média igual a 2 mais 3 mais 3 mais 5 mais 7, tudo dividido " +
        "por 5, igual a 20 dividido por 5, igual a 4; mediana é o valor do " +
        "meio do conjunto ordenado 2, 3, 3, 5, 7, igual a 3; moda é o valor que " +
        "mais se repete, 3, que aparece 2 vezes, igual a 3. Um aviso final " +
        "mostra quando a média engana: trocando o 7 por 27, a média salta de 4 " +
        "para 8, enquanto mediana e moda continuam 3. Rodapé: Diagrama de " +
        "apoio do goStudy, simplificado, não é figura oficial de prova.",
      "en-US":
        "Simplified diagram of mean, median and mode on a dark background, " +
        "with Portuguese labels, showing the data set 2, 3, 3, 5, 7 as five " +
        "bars with heights proportional to the values. The two bars of value " +
        "3 are pink, because 3 is the mode (“moda”), the repeated value; the " +
        "middle bar has a yellow outline, because it is the median " +
        "(“mediana”). Three cards show the calculations: mean (“média”) " +
        "equals 2 plus 3 plus 3 plus 5 plus 7, all divided by 5, equals 20 " +
        "divided by 5, equals 4; the median is the middle value of the " +
        "ordered set 2, 3, 3, 5, 7, equal to 3; the mode is the value that " +
        "repeats most, 3, appearing twice, equal to 3. A final note shows " +
        "when the mean misleads: replacing 7 with 27, the mean jumps from 4 " +
        "to 8, while the median and mode stay at 3. Footer: goStudy support " +
        "diagram, simplified, not an official exam figure.",
    },
    subjects: ["matematica"],
    keywords: ["média aritmética", "mediana", "moda", "estatística", "conjunto de dados"],
    origin: ORIGIN_D,
    license: LICENSE,
    attribution: ATTRIBUTION,
    limits: [
      "Conjunto ímpar de 5 valores já ordenado: mediana de conjunto par (média dos dois centrais) não mostrada.",
      "Sem média ponderada, variância/desvio-padrão, frequência acumulada ou dados agrupados em classes; moda única (sem bimodal/amodal).",
      "Barras sem eixo de frequência — altura é o valor do dado, não contagem. Incidência: 166 questões.",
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

/** Word-boundary term check (avoids "dado" in "dados", "cone" in
 * "conexão", "media" inside "mediana", etc.). Prompt is already
 * normalized (lowercase, no accents). */
function hasWord(text: string, pattern: string): boolean {
  return new RegExp(`\\b(?:${pattern})\\b`).test(text);
}

function countGroups(text: string, groups: readonly (() => boolean)[]): number {
  return groups.filter((group) => group()).length;
}

/**
 * Piloto D matchers (diagramas.md): strong phrase OR >=2 topic
 * terms, always with a compatible subject (enforced by the meta
 * subjects list in matchSupportDiagram). Exclusions are explicit:
 * a wrong diagram teaches wrong, a missing one is fine.
 */
function matchesProbability(prompt: string): boolean {
  const drawContext =
    hasWord(prompt, "sorteio|sortear|sorteado|sorteada") ||
    has(prompt, "retirar ao acaso") ||
    has(prompt, "retirada ao acaso") ||
    has(prompt, "escolhido ao acaso") ||
    has(prompt, "escolhida ao acaso");
  // Pure combinatorics (arranjo/combinação/permutação) without
  // probability or a draw context: the diagram teaches no counting.
  if (
    (hasWord(prompt, "arranjo|arranjos|combinacao|combinacoes|permutacao|permutacoes") ||
      has(prompt, "analise combinatoria")) &&
    !has(prompt, "probabilidade") &&
    !drawContext
  ) {
    return false;
  }
  if (
    has(prompt, "probabilidade de") ||
    has(prompt, "probabilidade do evento") ||
    has(prompt, "espaco amostral") ||
    has(prompt, "casos favoraveis") ||
    has(prompt, "evento complementar")
  ) {
    return true;
  }
  // "Provável"/"chance" alone never count as terms.
  return (
    countGroups(prompt, [
      () => has(prompt, "probabilidade"),
      () => hasWord(prompt, "urna|urnas"),
      () => drawContext,
      () => hasWord(prompt, "dado|dados") && hasWord(prompt, "lancamento|lancar|face|faces"),
      () => hasWord(prompt, "moeda|moedas") && hasWord(prompt, "lancamento|lancar|cara|coroa"),
      () => hasWord(prompt, "baralho|cartas|carta"),
      () => has(prompt, "favoraveis"),
      () => has(prompt, "casos possiveis"),
      () => has(prompt, "complementar"),
    ]) >= 2
  );
}

function matchesSolids(prompt: string): boolean {
  // Scenario-only mentions, even under matemática.
  if (
    has(prompt, "piramide alimentar") ||
    has(prompt, "cone de transito") ||
    has(prompt, "cones de transito")
  ) {
    return false;
  }
  if (
    has(prompt, "geometria espacial") ||
    has(prompt, "volume do cilindro") ||
    has(prompt, "volume do cone") ||
    has(prompt, "volume da esfera") ||
    has(prompt, "volume do prisma") ||
    has(prompt, "volume da piramide")
  ) {
    return true;
  }
  const hasVolumeOrArea = hasWord(prompt, "volume|volumes") || has(prompt, "area da base");
  // A solid cited only as scenery (no volume/base-area) gets none;
  // plane-figure area alone (triângulo/círculo) has no solid term.
  if (!hasVolumeOrArea) return false;
  return (
    countGroups(prompt, [
      () => hasWord(prompt, "volume|volumes"),
      () => hasWord(prompt, "prisma|prismas"),
      () => hasWord(prompt, "piramide|piramides"),
      () => hasWord(prompt, "cilindro|cilindros"),
      () => hasWord(prompt, "cone|cones"),
      () => hasWord(prompt, "esfera|esferas"),
      () => hasWord(prompt, "raio|raios"),
      () => has(prompt, "altura do solido"),
      () => has(prompt, "area da base"),
    ]) >= 2
  );
}

function matchesHeat(prompt: string): boolean {
  // Gas thermodynamics / thermal machines: not covered, even if a
  // generic term rides along.
  if (
    has(prompt, "gas ideal") ||
    has(prompt, "gases ideais") ||
    has(prompt, "ciclo de carnot") ||
    hasWord(prompt, "carnot") ||
    has(prompt, "maquina termica") ||
    has(prompt, "maquinas termicas")
  ) {
    return false;
  }
  const strong =
    has(prompt, "equilibrio termico") ||
    has(prompt, "calor e temperatura") ||
    has(prompt, "transferencia de calor") ||
    has(prompt, "energia em transito") ||
    has(prompt, "agitacao das particulas") ||
    has(prompt, "agitacao das moleculas") ||
    has(prompt, "agitacao media das particulas") ||
    has(prompt, "agitacao media das moleculas");
  // Metaphorical/meteorological heat, unless a strong phrase says
  // this really is the physics concept.
  if (
    !strong &&
    (has(prompt, "calor humano") || has(prompt, "onda de calor") || has(prompt, "calor do momento"))
  ) {
    return false;
  }
  if (strong) return true;
  // Pure thermometric-scale conversion, no conceptual discussion.
  if (
    has(prompt, "escala termometrica") ||
    has(prompt, "escalas termometricas") ||
    (hasWord(prompt, "celsius|fahrenheit|kelvin") &&
      hasWord(prompt, "converta|conversao|transforme|equivalente") &&
      !has(prompt, "calor"))
  ) {
    return false;
  }
  return (
    countGroups(prompt, [
      () => hasWord(prompt, "calor"),
      () => hasWord(prompt, "temperatura|temperaturas"),
      () => hasWord(prompt, "termico|termica|termicos|termicas"),
      () => has(prompt, "agitacao"),
      () => hasWord(prompt, "particulas|particula|moleculas|molecula"),
      () => has(prompt, "corpo quente") || has(prompt, "corpo frio"),
      () => has(prompt, "fluxo de calor"),
    ]) >= 2
  );
}

function matchesMeanMedianMode(prompt: string): boolean {
  // Kinematics "média" never counts (even if misclassified as
  // matemática); strip it so a real mediana/moda can still match.
  const text = prompt
    .replace(/\bvelocidade media\b/g, "velocidade")
    .replace(/\baceleracao media\b/g, "aceleracao");
  const hasMedian = hasWord(text, "mediana|medianas");
  const hasMean = hasWord(text, "media|medias");
  const hasMode = hasWord(text, "moda|modas");
  // Weighted mean alone: the diagram does not cover weighting.
  if (has(text, "media ponderada") && !hasMedian && !hasMode) return false;
  // Clothing/behaviour "moda" without statistical terms.
  if (
    hasMode &&
    !hasMedian &&
    !hasMean &&
    (has(text, "vestuario") ||
      has(text, "roupa") ||
      has(text, "industria da moda") ||
      has(text, "mundo da moda") ||
      has(text, "desfile") ||
      has(text, "tendencia de moda") ||
      has(text, "saiu de moda") ||
      has(text, "esta na moda"))
  ) {
    return false;
  }
  if (
    hasMedian ||
    has(text, "media aritmetica") ||
    has(text, "moda dos valores") ||
    has(text, "moda dos dados") ||
    has(text, "moda do conjunto")
  ) {
    return true;
  }
  return (
    countGroups(text, [
      () => hasMean,
      () => hasMedian,
      () => hasMode,
      () =>
        has(text, "conjunto de dados") ||
        has(text, "conjunto de valores") ||
        has(text, "conjunto de numeros"),
      () => has(text, "frequencia"),
      () =>
        has(text, "valor extremo") ||
        has(text, "valor discrepante") ||
        has(text, "valores extremos"),
    ]) >= 2
  );
}

const MATCHERS: Record<SupportDiagramId, (prompt: string) => boolean> = {
  "celula-eucarionte": matchesCell,
  "circuito-eletrico": matchesCircuit,
  "funcao-quadratica": matchesQuadratic,
  "celula-vegetal": matchesPlantCell,
  vetores: matchesVectors,
  "escala-ph": matchesPh,
  "ciclo-trigonometrico": matchesTrigCycle,
  probabilidade: matchesProbability,
  "solidos-geometricos": matchesSolids,
  "calor-temperatura": matchesHeat,
  "media-mediana-moda": matchesMeanMedianMode,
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
  // "Ciências Humanas"/Linguagens contain "ciencias" as a substring
  // but are never a support-diagram subject.
  if (subject !== null && (subject.includes("humanas") || subject.includes("linguagens"))) {
    return null;
  }
  const matches = SUPPORT_DIAGRAM_META.filter((meta) => {
    if (subject !== null && !meta.subjects.some((s) => subject.includes(s))) {
      return false;
    }
    return MATCHERS[meta.id](prompt);
  });
  return matches.length === 1 ? matches[0]!.id : null;
}
