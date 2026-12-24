/**
 * Concept graph: the app's own knowledge base for identifying which
 * lesson teaches what, derived in code from the built-in catalog
 * (every subject / module / submodule becomes a concept node) plus a
 * curated pt-BR dictionary of synonyms, abbreviations, title
 * variants and homonym traps ("função afim" = "função do 1º grau",
 * "MRU", "PA/PG", "sorvete"...). No server, no API key: when the
 * user taps a subject, this graph is what lets the app offer the
 * right lessons instead of raw search results.
 *
 * Pure data + pure helpers. Lesson parsing/assignment lives in
 * lesson-identification.ts; path assembly in lesson-path-logic.ts.
 */
import { normalizeSearchText } from "@study-platform/core";

import { CATALOG_SUBJECTS, type CatalogSubject } from "./catalog-data";

export type ConceptKind = "subject" | "module" | "submodule";

export interface ConceptAlias {
  /** Normalized phrase as it appears in lesson titles. */
  phrase: string;
  /** 0..1 identification strength of this phrase on its own. */
  weight: number;
}

export interface ConceptNode {
  id: string;
  kind: ConceptKind;
  /** Display name (pt-BR catalog name, or the name given by caller). */
  name: string;
  subjectId: string | null;
  subjectName: string;
  moduleId: string | null;
  moduleName: string | null;
  /** Index inside the module for submodules, else -1. */
  submoduleIndex: number;
  /** Significant tokens of the name (generic + distinctive). */
  tokens: string[];
  /** Tokens that distinguish this node from its siblings. */
  distinctiveTokens: string[];
  aliases: ConceptAlias[];
  /** Phrases that mark a title as a homonym / off-topic for this node. */
  negativeKeywords: string[];
  /** Concept ids that should be learned before this one. */
  prerequisiteIds: string[];
}

export interface ConceptGraph {
  nodes: ConceptNode[];
  byId: Map<string, ConceptNode>;
  subjects: ConceptNode[];
}

const STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "a",
  "o",
  "as",
  "os",
  "para",
  "com",
  "por",
  "ao",
  "aos",
  "um",
  "uma",
  "the",
  "of",
  "and",
  "to",
  "in",
  "for",
]);

export function significantTokens(text: string): string[] {
  return normalizeSearchText(text)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

/** Light pt-BR stem: plural -s/-es and common suffix noise. */
export function stemToken(token: string): string {
  return token.replace(/(oes|aes)$/, "ao").replace(/s$/, "");
}

/**
 * Token-level synonyms: catalog token -> title tokens that count as
 * the same concept. Used by conceptScore and token matching.
 */
export const TOKEN_SYNONYMS: Record<string, string[]> = {
  funcao: ["funcao", "funcoes"],
  funcoes: ["funcao", "funcoes"],
  equacao: ["equacao", "equacoes"],
  equacoes: ["equacao", "equacoes"],
  grafico: ["grafico", "graficos"],
  graficos: ["grafico", "graficos"],
  movimento: ["movimento", "cinematica", "mru", "muv", "mruv", "mcu"],
  uniforme: ["uniforme", "mru", "mcu"],
  variado: ["variado", "muv", "mruv", "acelerado"],
  queda: ["queda", "lancamento"],
  lancamento: ["lancamento", "queda", "projetil"],
  interpretacao: ["interpretacao", "compreensao", "leitura"],
  texto: ["texto", "textual", "textos"],
  celula: ["celula", "celulas", "citologia"],
  celulas: ["celula", "celulas", "citologia"],
  forca: ["forca", "forcas", "newton"],
  energia: ["energia", "trabalho"],
  razao: ["razao", "proporcao"],
  porcentagem: ["porcentagem", "percentual", "juros"],
  angulo: ["angulo", "angulos"],
  angulos: ["angulo", "angulos"],
  triangulo: ["triangulo", "triangulos"],
  triangulos: ["triangulo", "triangulos"],
  fracao: ["fracao", "fracoes"],
  fracoes: ["fracao", "fracoes"],
  potencia: ["potencia", "potenciacao", "expoente"],
  potenciacao: ["potenciacao", "potencia", "expoente"],
  raiz: ["raiz", "radiciacao", "raizes"],
  radiciacao: ["radiciacao", "raiz"],
  area: ["area", "areas"],
  areas: ["area", "areas"],
  volume: ["volume", "volumes"],
  probabilidade: ["probabilidade", "chance"],
  media: ["media", "medias"],
  onda: ["onda", "ondas", "ondulatoria"],
  ondas: ["onda", "ondas", "ondulatoria"],
  som: ["som", "acustica", "sonora"],
  luz: ["luz", "optica"],
  calor: ["calor", "calorimetria", "termologia"],
  temperatura: ["temperatura", "termometro", "dilatacao"],
  pressao: ["pressao", "hidrostatica"],
  corrente: ["corrente", "eletricidade", "circuito"],
  circuito: ["circuito", "circuitos"],
  circuitos: ["circuito", "circuitos"],
  atomo: ["atomo", "atomico", "atomica"],
  atomos: ["atomo", "atomico", "atomica"],
  ligacao: ["ligacao", "ligacoes"],
  ligacoes: ["ligacao", "ligacoes"],
  reacao: ["reacao", "reacoes"],
  reacoes: ["reacao", "reacoes"],
  acido: ["acido", "acidos"],
  acidos: ["acido", "acidos"],
  base: ["base", "bases"],
  bases: ["base", "bases"],
  gene: ["gene", "genetica", "heranca"],
  genetica: ["genetica", "gene", "mendel", "heranca"],
  evolucao: ["evolucao", "darwin", "selecao natural"],
  ecologia: ["ecologia", "ecossistema", "meio ambiente"],
  verbo: ["verbo", "verbos"],
  verbos: ["verbo", "verbos"],
  oracao: ["oracao", "oracoes", "sintaxe"],
  guerra: ["guerra", "guerras"],
  guerras: ["guerra", "guerras"],
  mapa: ["mapa", "mapas", "cartografia"],
  mapas: ["mapa", "mapas", "cartografia"],
  clima: ["clima", "climatico", "climaticos"],
  populacao: ["populacao", "demografia", "demografico"],
  direito: ["direito", "juridico"],
  crime: ["crime", "crimes", "penal"],
  contrato: ["contrato", "contratos"],
  contratos: ["contrato", "contratos"],
  licitacao: ["licitacao", "licitacoes", "pregao"],
  licitacoes: ["licitacao", "licitacoes", "pregao"],
  logica: ["logica", "proposicional"],
  conjunto: ["conjunto", "conjuntos", "venn"],
  conjuntos: ["conjunto", "conjuntos", "venn"],
  planilha: ["planilha", "excel", "calc"],
  planilhas: ["planilha", "planilhas", "excel", "calc"],
  ingles: ["ingles", "english"],
  espanhol: ["espanhol", "espanol"],
  redacao: ["redacao", "dissertativo", "argumentativo"],
  literatura: ["literatura", "literario"],
  historia: ["historia", "historico"],
  geografia: ["geografia", "geografico"],
  filosofia: ["filosofia", "filosofico"],
  sociologia: ["sociologia", "sociologico"],
  matematica: ["matematica", "matematico"],
  fisica: ["fisica", "fisico"],
  quimica: ["quimica", "quimico"],
  biologia: ["biologia", "biologico"],
  portugues: ["portugues", "lingua portuguesa", "gramatica"],
};

/**
 * Relevance with synonyms: share of wanted concepts present in a
 * title. Kept compatible with the original lesson-path export.
 */
export function conceptScore(title: string, wantedTokens: readonly string[]): number {
  if (wantedTokens.length === 0) return 0;
  const titleTokens = new Set(significantTokens(title).map(stemToken));
  const normalizedTitle = ` ${normalizeSearchText(title)} `;
  let hits = 0;
  for (const token of wantedTokens) {
    const accepted = TOKEN_SYNONYMS[token] ?? [token];
    const hit = accepted.some((word) =>
      word.includes(" ") ? normalizedTitle.includes(` ${word} `) : titleTokens.has(stemToken(word)),
    );
    if (hit) hits += 1;
  }
  return hits / wantedTokens.length;
}

/* Curated dictionary --------------------------------------------------- */

type AliasSpec = string | readonly [string, number];

interface CuratedEntry {
  aliases?: AliasSpec[];
  negatives?: string[];
}

/**
 * Keyed by a normalized fragment of the concept name (longest match
 * contributes most). Aliases are how real pt-BR lesson titles name
 * the concept: abbreviations, school nicknames, equivalent forms.
 * Negatives are homonym traps for that concept.
 */
const CURATED: Record<string, CuratedEntry> = {
  /* Matemática */
  "funcao afim": {
    aliases: [
      "funcao do 1 grau",
      "funcao do primeiro grau",
      "funcao de 1 grau",
      "equacao do 1 grau",
      ["funcao linear", 0.8],
      "grafico da funcao afim",
      "f x ax b",
    ],
    negatives: ["excel", "planilha", "funcao organica", "funcoes da linguagem"],
  },
  "funcao quadratica": {
    aliases: [
      "funcao do 2 grau",
      "funcao do segundo grau",
      "equacao do 2 grau",
      "parabola",
      "bhaskara",
      "vertice da parabola",
      "grafico da funcao quadratica",
    ],
    negatives: ["excel", "planilha"],
  },
  "funcao exponencial": {
    aliases: [
      "logaritmo",
      "logaritmos",
      "equacao exponencial",
      "crescimento exponencial",
      ["log", 0.6],
    ],
  },
  funcoes: {
    aliases: ["funcao", "dominio e imagem", "lei de formacao"],
    negatives: [
      "excel",
      "planilha",
      "funcao se",
      "funcao organica",
      "funcoes organicas",
      "funcoes inorganicas",
      "funcoes da linguagem",
      "funcao social",
    ],
  },
  "progressao aritmetica": {
    aliases: [["pa", 0.55], "termo geral da pa", "soma da pa", "razao da pa"],
  },
  "progressao geometrica": {
    aliases: [["pg", 0.55], "termo geral da pg", "soma da pg", "razao da pg"],
  },
  sequencias: { aliases: ["sequencia numerica", "progressoes", "pa e pg"] },
  "regra de tres": { aliases: ["regra de 3", "grandezas proporcionais", "proporcionalidade"] },
  porcentagem: {
    aliases: ["percentual", "juros simples", "juros compostos", "aumento e desconto"],
    negatives: ["cartao de credito", "financiamento imobiliario", "emprestimo consignado"],
  },
  "razao proporcao": { aliases: ["razao e proporcao", "proporcao", "escala"] },
  "equacoes do 1o": {
    aliases: [
      "equacao do 1 grau",
      "equacao do primeiro grau",
      "equacao do 2 grau",
      "equacao do segundo grau",
      "bhaskara",
      "incognita",
    ],
  },
  fracoes: { aliases: ["fracao", "numeros decimais", "operacoes com fracoes", "mmc e mdc"] },
  potenciacao: { aliases: ["potencia", "propriedades da potencia", "radiciacao", "raiz quadrada"] },
  operacoes: { aliases: ["expressoes numericas", "ordem das operacoes", "numeros inteiros"] },
  "geometria plana": { aliases: ["figuras planas", "poligonos", "pitagoras"] },
  angulos: { aliases: ["angulo", "triangulo", "triangulos", "soma dos angulos internos"] },
  "areas de figuras": {
    aliases: ["area do triangulo", "area do quadrado", "area do circulo", "perimetro"],
  },
  circunferencia: { aliases: ["circulo", "comprimento da circunferencia", "arco"] },
  semelhanca: { aliases: ["teorema de tales", "triangulos semelhantes", "razao de semelhanca"] },
  trigonometria: { aliases: ["seno cosseno tangente", "razoes trigonometricas"] },
  "razoes trigonometricas": { aliases: ["seno", "cosseno", "tangente", "soh cah toa"] },
  "lei dos senos": { aliases: ["lei dos cossenos", "lei dos senos e cossenos"] },
  "ciclo trigonometrico": { aliases: ["circulo trigonometrico", "arcos e angulos", "radiano"] },
  prismas: { aliases: ["prisma", "cilindro", "volume do prisma", "volume do cilindro"] },
  piramides: { aliases: ["piramide", "cone", "volume da piramide", "volume do cone"] },
  esfera: { aliases: ["volume da esfera", "area da esfera"] },
  "ponto e reta": { aliases: ["distancia entre pontos", "equacao da reta", "coeficiente angular"] },
  conicas: { aliases: ["elipse", "hiperbole", "parabola analitica"] },
  contagem: { aliases: ["principio fundamental da contagem", "pfc", "analise combinatoria"] },
  arranjos: { aliases: ["arranjo", "permutacao", "combinacao", "fatorial"] },
  probabilidade: {
    aliases: ["probabilidade condicional", "espaco amostral", "evento"],
    negatives: ["loteria", "mega sena", "aposta esportiva", "cassino"],
  },
  estatistica: { aliases: ["media mediana moda", "desvio padrao", "variancia"] },
  "media mediana": {
    aliases: ["medidas de tendencia central", "media aritmetica", "moda e mediana"],
  },
  variancia: { aliases: ["variancia", "desvio padrao", "medidas de dispersao"] },
  "graficos e tabelas": { aliases: ["leitura de graficos", "grafico de barras", "histograma"] },
  "leitura de graficos": {
    aliases: ["interpretacao de graficos", "grafico da funcao", ["grafico", 0.7]],
    // Statistics charts belong to Estatística, not to Funções.
    negatives: [
      "estatistica",
      "grafico de setores",
      "grafico de pizza",
      "histograma",
      "grafico de barras",
    ],
  },
  algebra: { aliases: ["expressoes algebricas", "equacoes", "incognita"] },
  pitagoras: { aliases: ["teorema de pitagoras", "hipotenusa", "catetos"] },

  /* Física */
  cinematica: { aliases: ["movimento", "velocidade media", "mru e muv"] },
  vetores: { aliases: ["vetor", "grandezas vetoriais", "soma de vetores"] },
  "movimento uniforme": {
    aliases: [["mru", 0.9], "velocidade constante", "funcao horaria do espaco", ["sorvete", 0.7]],
  },
  "movimento uniformemente variado": {
    aliases: [
      ["muv", 0.9],
      ["mruv", 0.9],
      "aceleracao constante",
      "equacao de torricelli",
      "funcao horaria da velocidade",
    ],
  },
  "queda livre": {
    aliases: ["lancamento vertical", "lancamento obliquo", "lancamento horizontal", "gravidade"],
  },
  "movimento circular": {
    aliases: [["mcu", 0.9], "velocidade angular", "frequencia e periodo", "aceleracao centripeta"],
  },
  dinamica: { aliases: ["leis de newton", "forca resultante"] },
  "leis de newton": {
    aliases: [
      "primeira lei de newton",
      "segunda lei de newton",
      "terceira lei de newton",
      "inercia",
      "acao e reacao",
      "f ma",
    ],
    negatives: ["academia", "musculacao", "treino de forca"],
  },
  atrito: { aliases: ["forca de atrito", "atrito estatico", "atrito cinetico"] },
  "trabalho e energia": {
    aliases: [
      "energia cinetica",
      "energia potencial",
      "conservacao da energia",
      "potencia mecanica",
    ],
    negatives: ["emprego", "curriculo", "entrevista de emprego", "trabalho remoto"],
  },
  impulso: { aliases: ["quantidade de movimento", "colisoes", "momento linear"] },
  gravitacao: { aliases: ["leis de kepler", "gravitacao universal", "orbitas"] },
  kepler: { aliases: ["leis de kepler", "orbitas planetarias"] },
  hidrostatica: { aliases: ["pressao", "empuxo", "arquimedes", "densidade"] },
  empuxo: { aliases: ["principio de arquimedes", "empuxo e flutuacao"] },
  termologia: { aliases: ["temperatura", "dilatacao termica", "calorimetria"] },
  calorimetria: {
    aliases: ["calor sensivel", "calor latente", "equilibrio termico", "mudanca de estado"],
  },
  "gases ideais": { aliases: ["equacao de clapeyron", "lei dos gases", "transformacoes gasosas"] },
  termodinamica: {
    aliases: ["maquinas termicas", "ciclo de carnot", "entropia", "primeira lei da termodinamica"],
  },
  ondulatoria: { aliases: ["ondas", "fenomenos ondulatorios", "comprimento de onda"] },
  acustica: { aliases: ["som", "qualidades do som", "intensidade sonora"] },
  doppler: { aliases: ["efeito doppler"] },
  optica: { aliases: ["espelhos", "lentes", "reflexao e refracao"] },
  reflexao: { aliases: ["espelhos planos", "espelhos esfericos", "formacao de imagens"] },
  refracao: { aliases: ["lentes esfericas", "lei de snell", "indice de refracao"] },
  eletricidade: { aliases: ["circuitos eletricos", "lei de ohm", "corrente eletrica"] },
  "campo eletrico": {
    aliases: ["carga eletrica", "lei de coulomb", "forca eletrica", "potencial eletrico"],
  },
  circuitos: { aliases: ["lei de ohm", "resistores", "associacao de resistores", "geradores"] },
  "potencia e energia eletrica": {
    aliases: ["consumo de energia", "kwh", "potencia eletrica"],
    negatives: ["conta de luz", "tarifa de energia"],
  },
  magnetismo: { aliases: ["campo magnetico", "inducao eletromagnetica", "lei de faraday"] },
  fotoeletrico: { aliases: ["efeito fotoeletrico", "quantizacao", "foton"] },
  relatividade: { aliases: ["relatividade restrita", "einstein", "dilatacao do tempo"] },

  /* Química */
  "quimica geral": { aliases: ["materia e energia", "modelos atomicos", "tabela periodica"] },
  materia: { aliases: ["estados fisicos", "misturas", "separacao de misturas", "substancias"] },
  "modelos atomicos": {
    aliases: ["dalton", "thomson", "rutherford", "bohr", "estrutura do atomo"],
  },
  "tabela periodica": {
    aliases: ["propriedades periodicas", "familias da tabela", "elementos quimicos"],
  },
  radioatividade: { aliases: ["decaimento radioativo", "meia vida", "radiacao alfa beta gama"] },
  ligacoes: { aliases: ["ligacao ionica", "ligacao covalente", "ligacao metalica"] },
  ionica: { aliases: ["ligacao ionica", "compostos ionicos"] },
  covalente: { aliases: ["ligacao covalente", "geometria molecular", "polaridade"] },
  metalica: { aliases: ["ligacao metalica", "ligas metalicas"] },
  intermoleculares: { aliases: ["forcas intermoleculares", "ligacao de hidrogenio", "dipolo"] },
  "funcoes inorganicas": { aliases: ["acidos e bases", "sais e oxidos", "ph"] },
  "acidos e bases": { aliases: ["acidos", "bases", "neutralizacao", "indicadores"] },
  "sais e oxidos": { aliases: ["sais", "oxidos", "reacao de neutralizacao"] },
  ph: { aliases: [["ph e poh", 0.9], "escala de ph", "acidez"] },
  estequiometria: { aliases: ["mol", "massa molar", "calculos estequiometricos", "balanceamento"] },
  mol: { aliases: ["numero de avogadro", "massa molar", "quantidade de materia"] },
  solucoes: { aliases: ["concentracao", "molaridade", "diluicao", "titulo"] },
  termoquimica: { aliases: ["entalpia", "lei de hess", "endotermico e exotermico"] },
  entalpia: { aliases: ["lei de hess", "variacao de entalpia", "calor de reacao"] },
  cinetica: {
    aliases: ["velocidade das reacoes", "fatores que afetam a velocidade", "catalisador"],
  },
  equilibrio: { aliases: ["equilibrio quimico", "constante de equilibrio", "le chatelier"] },
  "le chatelier": { aliases: ["principio de le chatelier", "deslocamento do equilibrio"] },
  eletroquimica: { aliases: ["pilhas", "eletrolise", "oxirreducao", "nox"] },
  pilhas: { aliases: ["pilha de daniell", "potencial de reducao", "baterias"] },
  eletrolise: { aliases: ["eletrolise ignea", "eletrolise aquosa", "lei de faraday"] },
  "quimica organica": { aliases: ["hidrocarbonetos", "funcoes organicas", "cadeias carbonicas"] },
  hidrocarbonetos: {
    aliases: ["alcanos", "alcenos", "alcinos", "aromaticos", "nomenclatura organica"],
  },
  "funcoes organicas": {
    aliases: ["alcool", "aldeido", "cetona", "acido carboxilico", "ester", "amina"],
  },
  isomeria: { aliases: ["isomeria plana", "isomeria espacial", "enantiomeros"] },
  "reacoes organicas": { aliases: ["esterificacao", "saponificacao", "oxidacao organica"] },
  ambiental: { aliases: ["poluicao", "tratamento de agua", "efeito estufa", "chuva acida"] },

  /* Biologia */
  citologia: {
    aliases: ["celula", "organelas", "membrana plasmatica"],
    negatives: ["celular", "smartphone", "planilha"],
  },
  membrana: {
    aliases: ["membrana plasmatica", "transporte passivo", "transporte ativo", "osmose", "difusao"],
  },
  organelas: {
    aliases: [
      "mitocondria",
      "ribossomo",
      "complexo golgiense",
      "reticulo endoplasmatico",
      "lisossomo",
    ],
  },
  "respiracao celular": { aliases: ["respiracao celular", "fotossintese", "fermentacao", "atp"] },
  fotossintese: { aliases: ["fase clara e escura", "clorofila"] },
  genetica: { aliases: ["leis de mendel", "heranca", "dna e rna", "cruzamentos"] },
  mendel: { aliases: ["primeira lei de mendel", "segunda lei de mendel", "quadro de punnett"] },
  heranca: { aliases: ["heranca ligada ao sexo", "grupos sanguineos", "sistema abo", "fator rh"] },
  dna: {
    aliases: [
      "replicacao do dna",
      "transcricao",
      "traducao",
      "sintese de proteinas",
      "codigo genetico",
    ],
  },
  biotecnologia: { aliases: ["transgenicos", "clonagem", "pcr", "engenharia genetica"] },
  evolucao: { aliases: ["darwin", "lamarck", "selecao natural", "especiacao"] },
  ecologia: {
    aliases: ["cadeia alimentar", "teia alimentar", "ciclos biogeoquimicos", "relacoes ecologicas"],
  },
  "cadeias e teias": { aliases: ["cadeia alimentar", "teia alimentar", "niveis troficos"] },
  ciclos: { aliases: ["ciclo do carbono", "ciclo do nitrogenio", "ciclo da agua"] },
  "relacoes ecologicas": {
    aliases: ["mutualismo", "comensalismo", "predacao", "parasitismo", "competicao"],
  },
  fisiologia: { aliases: ["sistema digestorio", "sistema circulatorio", "sistema nervoso"] },
  digestorio: { aliases: ["sistema digestorio", "digestao", "enzimas digestivas"] },
  circulatorio: { aliases: ["sistema cardiovascular", "coracao", "circulacao sanguinea"] },
  nervoso: { aliases: ["sistema nervoso", "neuronio", "sistema endocrino", "hormonios"] },
  imunologico: { aliases: ["sistema imune", "anticorpos", "imunidade"] },
  virus: { aliases: ["virus e bacterias", "viroses", "bacterioses"] },
  vacinas: { aliases: ["vacina e soro", "imunizacao ativa e passiva"] },
  zoologia: { aliases: ["grupos animais", "vertebrados", "invertebrados"] },
  botanica: { aliases: ["grupos vegetais", "fisiologia vegetal", "angiospermas"] },

  /* Português / literatura / redação */
  interpretacao: {
    aliases: ["compreensao de texto", "interpretacao textual", "leitura e interpretacao"],
  },
  "ideia central": { aliases: ["ideia principal", "inferencia", "tese do texto"] },
  "generos textuais": { aliases: ["generos do discurso", "tipologia textual", "tipos de texto"] },
  multimodais: { aliases: ["charge", "cartum", "tirinha", "textos multimodais"] },
  morfologia: { aliases: ["classes de palavras", "classes gramaticais", "formacao de palavras"] },
  "classes de palavras": {
    aliases: ["substantivo", "adjetivo", "pronome", "adverbio", "classes gramaticais"],
  },
  "formacao de palavras": { aliases: ["derivacao", "composicao", "prefixo e sufixo"] },
  verbos: { aliases: ["tempos verbais", "modos verbais", "conjugacao verbal", "vozes verbais"] },
  sintaxe: { aliases: ["termos da oracao", "periodo composto", "analise sintatica"] },
  "termos da oracao": { aliases: ["sujeito e predicado", "objeto direto e indireto", "adjunto"] },
  "periodo composto": { aliases: ["oracoes coordenadas", "oracoes subordinadas", "conjuncoes"] },
  concordancia: { aliases: ["concordancia verbal", "concordancia nominal"] },
  regencia: { aliases: ["regencia verbal", "crase", "regencia nominal"] },
  semantica: { aliases: ["figuras de linguagem", "variacao linguistica", "funcoes da linguagem"] },
  "figuras de linguagem": {
    aliases: ["metafora", "metonimia", "ironia", "hiperbole", "eufemismo"],
  },
  "variacao linguistica": {
    aliases: ["variedades linguisticas", "preconceito linguistico", "norma padrao"],
  },
  "funcoes da linguagem": {
    aliases: ["funcao poetica", "funcao fatica", "funcao conativa", "jakobson"],
  },
  ortografia: { aliases: ["acentuacao", "pontuacao", "uso da virgula"] },
  acentuacao: { aliases: ["regras de acentuacao", "oxitonas paroxitonas proparoxitonas"] },
  pontuacao: { aliases: ["uso da virgula", "ponto e virgula", "sinais de pontuacao"] },
  literatura: {
    aliases: ["escolas literarias", "movimentos literarios"],
    negatives: ["audiobook gratis", "resumo do livro gratis"],
  },
  romantismo: { aliases: ["poesia romantica", "romance romantico", "jose de alencar"] },
  realismo: { aliases: ["machado de assis", "realismo e naturalismo"] },
  modernismo: {
    aliases: ["semana de arte moderna", "primeira fase modernista", "segunda fase modernista"],
  },
  barroco: { aliases: ["gregorio de matos", "padre antonio vieira"] },
  arcadismo: { aliases: ["arcadismo brasileiro", "inconfidencia mineira literatura"] },
  redacao: {
    aliases: ["texto dissertativo argumentativo", "redacao enem", "proposta de intervencao"],
  },
  dissertativo: {
    aliases: ["estrutura da redacao", "tese e argumentos", "competencias da redacao"],
  },
  argumentacao: {
    aliases: ["repertorio sociocultural", "estrategias argumentativas", "coesao e coerencia"],
  },
  repertorio: {
    aliases: ["repertorio sociocultural", "citacoes para redacao", "alusoes historicas"],
  },
  coesao: { aliases: ["coesao e coerencia", "conectivos", "operadores argumentativos"] },

  /* História / geografia / filosofia / sociologia */
  "historia antiga": { aliases: ["grecia antiga", "roma antiga", "civilizacoes orientais"] },
  grecia: { aliases: ["grecia antiga", "democracia ateniense", "polis"] },
  roma: { aliases: ["roma antiga", "imperio romano", "republica romana"] },
  feudalismo: { aliases: ["idade media", "senhor feudal", "servidao"] },
  "idade moderna": {
    aliases: ["expansao maritima", "renascimento", "reforma protestante", "absolutismo"],
  },
  "expansao maritima": { aliases: ["grandes navegacoes", "descobrimento do brasil"] },
  renascimento: { aliases: ["renascimento cultural", "humanismo", "reforma e contrarreforma"] },
  iluminismo: { aliases: ["absolutismo", "filosofos iluministas", "revolucao francesa causas"] },
  "brasil colonial": { aliases: ["colonizacao do brasil", "ciclo do acucar", "ciclo do ouro"] },
  acucareira: { aliases: ["economia acucareira", "escravidao no brasil colonial", "engenhos"] },
  ouro: { aliases: ["ciclo do ouro", "mineracao colonial", "inconfidencia mineira"] },
  imperio: { aliases: ["brasil imperio", "segundo reinado", "dom pedro"] },
  independencia: { aliases: ["independencia do brasil", "primeiro reinado", "periodo regencial"] },
  abolicao: { aliases: ["abolicao da escravatura", "proclamacao da republica", "lei aurea"] },
  republica: { aliases: ["republica velha", "era vargas", "ditadura militar", "redemocratizacao"] },
  "republica velha": {
    aliases: ["primeira republica", "politica do cafe com leite", "coronelismo"],
  },
  vargas: { aliases: ["era vargas", "estado novo", "getulio vargas"] },
  ditadura: { aliases: ["ditadura militar", "regime militar", "ai 5", "anos de chumbo"] },
  redemocratizacao: { aliases: ["nova republica", "constituicao de 1988", "diretas ja"] },
  "historia contemporanea": { aliases: ["guerras mundiais", "guerra fria", "globalizacao"] },
  guerras: { aliases: ["primeira guerra mundial", "segunda guerra mundial", "nazismo e fascismo"] },
  "guerra fria": { aliases: ["bipolaridade", "muro de berlim", "corrida espacial"] },
  cartografia: {
    aliases: ["mapas e escalas", "coordenadas geograficas", "fusos horarios", "projecoes"],
  },
  relevo: { aliases: ["relevo brasileiro", "geologia", "placas tectonicas"] },
  clima: { aliases: ["clima e vegetacao", "massas de ar", "climas do brasil"] },
  hidrografia: { aliases: ["bacias hidrograficas", "rios do brasil"] },
  biomas: { aliases: ["biomas brasileiros", "amazonia", "cerrado", "caatinga", "mata atlantica"] },
  populacao: { aliases: ["dinamica demografica", "transicao demografica", "piramide etaria"] },
  migracoes: { aliases: ["migracoes internas", "fluxos migratorios", "refugiados"] },
  urbanizacao: { aliases: ["urbanizacao brasileira", "metropolizacao", "problemas urbanos"] },
  agricultura: { aliases: ["agronegocio", "estrutura fundiaria", "reforma agraria"] },
  "industria e energia": {
    aliases: ["industrializacao", "matriz energetica", "fontes de energia"],
  },
  globalizacao: { aliases: ["comercio mundial", "blocos economicos", "nova ordem mundial"] },
  filosofia: { aliases: ["filosofia antiga", "etica", "teoria do conhecimento"] },
  socrates: { aliases: ["socrates platao aristoteles", "filosofia grega"] },
  etica: { aliases: ["etica e moral", "kant", "utilitarismo"] },
  kant: { aliases: ["imperativo categorico", "etica kantiana"] },
  "contrato social": { aliases: ["contrato social", "hobbes locke rousseau"] },
  existencialismo: { aliases: ["sartre", "existencia precede essencia"] },
  sociologia: { aliases: ["durkheim weber marx", "classicos da sociologia"] },
  durkheim: { aliases: ["fato social", "coesao social"] },
  weber: { aliases: ["acao social", "tipos de dominacao"] },
  marx: { aliases: ["classes sociais", "mais valia", "materialismo historico"] },
  cultura: { aliases: ["industria cultural", "identidade cultural", "diversidade cultural"] },
  cidadania: { aliases: ["direitos e cidadania", "estado e democracia"] },

  /* Línguas / artes */
  ingles: { aliases: ["english", "ingles para enem", "reading comprehension"] },
  espanhol: { aliases: ["espanol", "espanhol para enem", "heterossemanticos"] },
  cognatos: { aliases: ["false friends", "falsos cognatos", "cognates"] },
  "tempos verbais": {
    aliases: ["verb tenses", "present simple", "past simple", "present perfect"],
  },
  modais: { aliases: ["modal verbs", "can could must should"] },
  conectores: { aliases: ["linking words", "connectors", "conectivos"] },
  artes: { aliases: ["historia da arte", "movimentos artisticos", "arte brasileira"] },

  /* Concursos: direito, lógica, informática, administração */
  constitucional: { aliases: ["direito constitucional", "constituicao federal", "cf 88"] },
  "direitos e garantias": {
    aliases: [
      "direitos fundamentais",
      "direitos individuais",
      "artigo 5",
      "direitos e garantias fundamentais",
    ],
  },
  "direitos fundamentais": {
    aliases: ["direitos e garantias fundamentais", "artigo 5", "direitos individuais"],
  },
  "organizacao do estado": {
    aliases: ["federacao", "competencias constitucionais", "entes federativos"],
  },
  poderes: {
    aliases: ["poder legislativo", "poder executivo", "poder judiciario", "separacao de poderes"],
  },
  "controle de constitucionalidade": {
    aliases: ["controle difuso", "controle concentrado", "adi", "adpf"],
  },
  administrativo: { aliases: ["direito administrativo", "administracao publica"] },
  "atos administrativos": {
    aliases: ["requisitos do ato administrativo", "atributos do ato", "anulacao e revogacao"],
  },
  licitacoes: {
    aliases: [
      "lei de licitacoes",
      "nova lei de licitacoes",
      "pregao eletronico",
      "modalidades de licitacao",
    ],
  },
  "agentes publicos": { aliases: ["servidores publicos", "cargo publico", "provimento"] },
  "responsabilidade do estado": {
    aliases: ["responsabilidade civil do estado", "teoria do risco administrativo"],
  },
  penal: { aliases: ["direito penal", "codigo penal", "teoria do crime"] },
  "teoria do crime": { aliases: ["fato tipico", "ilicitude", "culpabilidade", "excludentes"] },
  penas: { aliases: ["aplicacao da pena", "dosimetria da pena", "extincao da punibilidade"] },
  crimes: {
    aliases: [
      "crimes contra a pessoa",
      "crimes contra o patrimonio",
      "crimes contra a administracao",
    ],
  },
  civil: { aliases: ["direito civil", "codigo civil"] },
  obrigacoes: {
    aliases: ["modalidades das obrigacoes", "contratos em geral", "responsabilidade civil"],
  },
  "responsabilidade civil": {
    aliases: ["dano moral e material", "nexo causal", "excludentes de responsabilidade"],
  },
  "raciocinio logico": {
    aliases: ["logica proposicional", "tabelas verdade", "diagramas de venn"],
  },
  proposicional: {
    aliases: [
      "conectivos logicos",
      "tabela verdade",
      "equivalencias logicas",
      "negacao de proposicoes",
    ],
  },
  argumentos: { aliases: ["validade de argumentos", "diagramas logicos", "silogismo"] },
  conjuntos: { aliases: ["teoria dos conjuntos", "diagramas de venn", "uniao e intersecao"] },
  informatica: {
    aliases: ["informatica para concursos", "hardware e software", "sistemas operacionais"],
    negatives: ["montar pc gamer", "setup gamer"],
  },
  hardware: { aliases: ["componentes do computador", "processador memoria", "perifericos"] },
  planilhas: { aliases: ["excel para concursos", "formulas do excel", "libreoffice calc"] },
  "editor de texto": {
    aliases: ["word para concursos", "libreoffice writer", "formatacao de texto"],
  },
  internet: {
    aliases: ["navegadores", "correio eletronico", "computacao em nuvem", "redes de computadores"],
  },
  seguranca: { aliases: ["seguranca da informacao", "malware", "phishing", "backup"] },
  atualidades: { aliases: ["atualidades para concursos", "geopolitica atual", "brasil atual"] },
  administracao: {
    aliases: ["administracao geral", "teorias administrativas", "gestao de pessoas"],
  },
  "gestao de pessoas": {
    aliases: ["lideranca", "motivacao", "cultura organizacional", "gestao por competencias"],
  },
  contabilidade: {
    aliases: ["contabilidade geral", "balanco patrimonial", "demonstracoes contabeis"],
  },
  "patrimonio e contas": {
    aliases: ["patrimonio liquido", "ativo e passivo", "contas patrimoniais"],
  },
  demonstracoes: { aliases: ["balanco patrimonial", "dre", "demonstracao do resultado"] },
};

/** Homonym traps that apply regardless of concept (subject-exemptible). */
export const GLOBAL_HOMONYM_TRAPS: { phrase: string; unlessSubject: RegExp }[] = [
  { phrase: "excel", unlessSubject: /informatica/ },
  { phrase: "planilha", unlessSubject: /informatica|contabilidade/ },
  { phrase: "powerpoint", unlessSubject: /informatica/ },
  { phrase: "minecraft", unlessSubject: /$^/ },
  { phrase: "roblox", unlessSubject: /$^/ },
  { phrase: "fortnite", unlessSubject: /$^/ },
  { phrase: "gameplay", unlessSubject: /$^/ },
  { phrase: "futebol", unlessSubject: /$^/ },
  { phrase: "campeonato brasileiro", unlessSubject: /$^/ },
  { phrase: "copa do mundo", unlessSubject: /$^/ },
  { phrase: "receita culinaria", unlessSubject: /$^/ },
  { phrase: "horoscopo", unlessSubject: /$^/ },
  { phrase: "astrologia", unlessSubject: /$^/ },
  { phrase: "tarot", unlessSubject: /$^/ },
  { phrase: "criptomoeda", unlessSubject: /administracao|contabilidade/ },
  { phrase: "bitcoin", unlessSubject: /administracao|contabilidade/ },
  { phrase: "bolsa de valores", unlessSubject: /administracao|contabilidade/ },
  { phrase: "unboxing", unlessSubject: /$^/ },
  { phrase: "vlog", unlessSubject: /$^/ },
  { phrase: "pegadinha", unlessSubject: /$^/ },
  { phrase: "asmr", unlessSubject: /$^/ },
  { phrase: "celular", unlessSubject: /informatica/ },
  { phrase: "smartphone", unlessSubject: /informatica/ },
  { phrase: "iphone", unlessSubject: /informatica/ },
  // Cross-language contamination (2026-12-22 lesson-quality audit):
  // Portuguese grammar filled Inglês/Espanhol modules and an
  // English-reading lesson sat inside Espanhol, because generic
  // "leitura/gramática" keywords match every language subject.
  { phrase: "em ingles", unlessSubject: /ingles/ },
  { phrase: "de ingles", unlessSubject: /ingles/ },
  { phrase: "ingles para", unlessSubject: /ingles/ },
  { phrase: "aula de ingles", unlessSubject: /ingles/ },
  { phrase: "english", unlessSubject: /ingles/ },
  { phrase: "em espanhol", unlessSubject: /espanhol/ },
  { phrase: "de espanhol", unlessSubject: /espanhol/ },
  { phrase: "espanhol para", unlessSubject: /espanhol/ },
  { phrase: "aula de espanhol", unlessSubject: /espanhol/ },
  { phrase: "espanol", unlessSubject: /espanhol/ },
  { phrase: "lingua portuguesa", unlessSubject: /portugues|redacao|literatura/ },
  { phrase: "gramatica portuguesa", unlessSubject: /portugues|redacao|literatura/ },
  { phrase: "aula de portugues", unlessSubject: /portugues|redacao|literatura/ },
  // Cross-discipline contamination: a Responsabilidade Civil module
  // was filled with Direito Penal/Administrativo lessons matched by
  // shared keywords ("elementos", "excludentes", "nexo causal").
  { phrase: "direito penal", unlessSubject: /penal/ },
  { phrase: "direito civil", unlessSubject: /civil/ },
  { phrase: "direito administrativo", unlessSubject: /administrativo/ },
  { phrase: "direito constitucional", unlessSubject: /constitucional/ },
  { phrase: "direito tributario", unlessSubject: /$^/ },
  { phrase: "direito do trabalho", unlessSubject: /$^/ },
  { phrase: "processo penal", unlessSubject: /$^/ },
  { phrase: "contabilidade publica", unlessSubject: /$^/ },
  // Penal/administrative terms sharing Civil vocabulary:
  // "excludentes de ilicitude"/"fato típico"/"culpabilidade" are
  // Penal; "responsabilidade civil do Estado" is Administrativo.
  { phrase: "excludentes de ilicitude", unlessSubject: /penal/ },
  { phrase: "excludente de ilicitude", unlessSubject: /penal/ },
  { phrase: "fato tipico", unlessSubject: /penal/ },
  { phrase: "culpabilidade", unlessSubject: /penal/ },
  { phrase: "tipicidade", unlessSubject: /penal/ },
  { phrase: "responsabilidade civil do estado", unlessSubject: /administrativo/ },
];

/* Level / banca / course markers --------------------------------------- */

export type LevelMarker = "fundamental" | "medio" | "enem" | "vestibular" | "concurso";

export const LEVEL_MARKERS: Record<LevelMarker, string[]> = {
  fundamental: [
    "ensino fundamental",
    "fundamental ii",
    "anos finais",
    "6 ano",
    "7 ano",
    "8 ano",
    "9 ano",
    "6o ano",
    "7o ano",
    "8o ano",
    "9o ano",
  ],
  medio: ["ensino medio", "1 ano do medio", "2 ano do medio", "3 ano do medio", "terceirao"],
  enem: ["enem", "exame nacional do ensino medio"],
  vestibular: [
    "vestibular",
    "vestibulares",
    "fuvest",
    "unicamp",
    "uerj",
    "unesp",
    "ufmg",
    "ufrgs",
    "ufpr",
  ],
  concurso: ["concurso", "concursos", "edital", "concurseiro", "carreira policial", "tribunais"],
};

/** Exam boards (bancas) named in titles — strong level/course signal. */
export const BANCA_MARKERS = [
  "enem",
  "fuvest",
  "unicamp",
  "uerj",
  "unesp",
  "ufmg",
  "ufrgs",
  "ufpr",
  "cebraspe",
  "cespe",
  "fgv",
  "fcc",
  "vunesp",
  "ibade",
  "quadrix",
  "fundatec",
  "aocp",
  "idecan",
  "consulplan",
  "obmep",
  "obm",
];

/** Course/platform names that appear in titles/channels. */
export const COURSE_MARKERS = [
  "descomplica",
  "estrategia concursos",
  "gran cursos",
  "proenem",
  "curso enem gratuito",
  "kuadro",
  "stoodi",
  "me salva",
  "ferretto",
  "noslen",
  "biologia total",
  "parabolica",
  "brasil escola",
];

/* Graph construction ----------------------------------------------------- */

function aliasSpecsFor(name: string): { aliases: ConceptAlias[]; negatives: string[] } {
  const normalized = normalizeSearchText(name);
  const aliases = new Map<string, number>();
  const negatives = new Set<string>();
  // The name itself is always an alias; specificity scales with tokens.
  const nameTokens = significantTokens(name);
  aliases.set(normalized, Math.min(0.95, 0.65 + nameTokens.length * 0.12));
  const padded = ` ${normalized} `;
  const keys = Object.keys(CURATED)
    .filter((key) => padded.includes(` ${key} `))
    .sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const entry = CURATED[key]!;
    for (const spec of entry.aliases ?? []) {
      const [phrase, weight] = typeof spec === "string" ? [spec, undefined] : [spec[0], spec[1]];
      const normalizedPhrase = normalizeSearchText(phrase);
      if (!normalizedPhrase) continue;
      const fallback = Math.min(
        0.92,
        0.6 + significantTokens(phrase).length * 0.1 + (phrase.length <= 3 ? -0.05 : 0),
      );
      const value = weight ?? fallback;
      if ((aliases.get(normalizedPhrase) ?? 0) < value) {
        aliases.set(normalizedPhrase, value);
      }
    }
    for (const negative of entry.negatives ?? []) {
      negatives.add(normalizeSearchText(negative));
    }
  }
  // A trap that is part of the concept's own name/aliases is not a
  // trap for it ("funções orgânicas" in Química vs Matemática).
  const ownText = ` ${normalized} ${[...aliases.keys()].join(" ")} `;
  for (const negative of [...negatives]) {
    if (ownText.includes(` ${negative} `) || ownText.includes(` ${negative}`)) {
      // Keep only when the negative is strictly longer than the name
      // match (e.g. "funcao se" for plain "Funções" stays a trap).
      if (normalized.includes(negative)) negatives.delete(negative);
    }
  }
  return {
    aliases: [...aliases.entries()]
      .map(([phrase, weight]) => ({ phrase, weight }))
      .sort((a, b) => b.weight - a.weight),
    negatives: [...negatives],
  };
}

function distinctive(tokens: string[], siblingTokenSets: string[][]): string[] {
  return tokens.filter(
    (token) =>
      siblingTokenSets.filter((set) => set.map(stemToken).includes(stemToken(token))).length <= 1,
  );
}

/** Build the full graph from catalog subjects (pt-BR names). */
export function buildConceptGraph(
  subjects: readonly CatalogSubject[] = CATALOG_SUBJECTS,
): ConceptGraph {
  const nodes: ConceptNode[] = [];
  const subjectNodes: ConceptNode[] = [];
  for (const subject of subjects) {
    const subjectName = subject.name["pt-BR"];
    const subjectNode: ConceptNode = {
      id: subject.id,
      kind: "subject",
      name: subjectName,
      subjectId: subject.id,
      subjectName,
      moduleId: null,
      moduleName: null,
      submoduleIndex: -1,
      tokens: significantTokens(subjectName),
      distinctiveTokens: significantTokens(subjectName),
      ...spreadAliases(subjectName),
      prerequisiteIds: [],
    };
    nodes.push(subjectNode);
    subjectNodes.push(subjectNode);
    let previousModuleId: string | null = null;
    for (const catalogModule of subject.modules) {
      const moduleName = catalogModule.name["pt-BR"];
      const moduleNode: ConceptNode = {
        id: catalogModule.id,
        kind: "module",
        name: moduleName,
        subjectId: subject.id,
        subjectName,
        moduleId: catalogModule.id,
        moduleName,
        submoduleIndex: -1,
        tokens: significantTokens(moduleName),
        distinctiveTokens: significantTokens(moduleName),
        ...spreadAliases(moduleName),
        prerequisiteIds: previousModuleId ? [previousModuleId] : [],
      };
      nodes.push(moduleNode);
      const siblingTokens = catalogModule.subtopics.map((sub) =>
        significantTokens(sub.name["pt-BR"]),
      );
      let previousSubId: string | null = null;
      catalogModule.subtopics.forEach((sub, index) => {
        const name = sub.name["pt-BR"];
        const tokens = significantTokens(name);
        nodes.push({
          id: sub.id,
          kind: "submodule",
          name,
          subjectId: subject.id,
          subjectName,
          moduleId: catalogModule.id,
          moduleName,
          submoduleIndex: index,
          tokens,
          distinctiveTokens: distinctive(tokens, siblingTokens),
          ...spreadAliases(name),
          prerequisiteIds: previousSubId ? [previousSubId] : [catalogModule.id],
        });
        previousSubId = sub.id;
      });
      previousModuleId = catalogModule.id;
    }
  }
  return { nodes, byId: new Map(nodes.map((node) => [node.id, node])), subjects: subjectNodes };
}

function spreadAliases(name: string): Pick<ConceptNode, "aliases" | "negativeKeywords"> {
  const { aliases, negatives } = aliasSpecsFor(name);
  return { aliases, negativeKeywords: negatives };
}

/** The built-in graph over the whole catalog (built once). */
export const CONCEPT_GRAPH: ConceptGraph = buildConceptGraph();

/* Target resolution ------------------------------------------------------ */

export interface ModuleConcepts {
  subject: ConceptNode | null;
  module: ConceptNode;
  submodules: ConceptNode[];
  /** True when matched to a catalog module (vs synthesized). */
  fromCatalog: boolean;
}

function synthesizedNode(
  kind: ConceptKind,
  name: string,
  subjectName: string,
  moduleName: string | null,
  submoduleIndex: number,
  siblingTokenSets: string[][],
  prerequisiteIds: string[],
): ConceptNode {
  const tokens = significantTokens(name);
  return {
    id: `custom:${normalizeSearchText(subjectName)}:${normalizeSearchText(moduleName ?? "")}:${submoduleIndex}:${normalizeSearchText(name)}`,
    kind,
    name,
    subjectId: null,
    subjectName,
    moduleId: null,
    moduleName,
    submoduleIndex,
    tokens,
    distinctiveTokens: distinctive(tokens, siblingTokenSets),
    ...spreadAliases(name),
    prerequisiteIds,
  };
}

/**
 * Resolve a (subject, module, subtopics) target to concept nodes.
 * Catalog matches (pt-BR or en-US names) reuse graph nodes, so
 * aliases/prerequisites apply even when the UI locale differs;
 * unknown/custom modules get synthesized nodes with the same
 * curated-dictionary treatment. The returned submodule order always
 * follows the caller's subtopics order.
 */
export function conceptsForModule(target: {
  subjectName: string;
  moduleName: string;
  subtopics?: readonly string[];
}): ModuleConcepts {
  const subtopics = target.subtopics ?? [];
  const subjectKey = normalizeSearchText(target.subjectName);
  const moduleKey = normalizeSearchText(target.moduleName);
  for (const subject of CATALOG_SUBJECTS) {
    const subjectMatches =
      normalizeSearchText(subject.name["pt-BR"]) === subjectKey ||
      normalizeSearchText(subject.name["en-US"]) === subjectKey;
    if (!subjectMatches) continue;
    const catalogModule = subject.modules.find(
      (entry) =>
        normalizeSearchText(entry.name["pt-BR"]) === moduleKey ||
        normalizeSearchText(entry.name["en-US"]) === moduleKey,
    );
    if (!catalogModule) continue;
    // Keep the caller's (locale) names for display/path-meta while
    // reusing the catalog node's aliases and prerequisites.
    const moduleNode = {
      ...CONCEPT_GRAPH.byId.get(catalogModule.id)!,
      name: target.moduleName,
    };
    const submodules = subtopics.map((name, index) => {
      const key = normalizeSearchText(name);
      const catalogSub = catalogModule.subtopics.find(
        (sub) =>
          normalizeSearchText(sub.name["pt-BR"]) === key ||
          normalizeSearchText(sub.name["en-US"]) === key,
      );
      if (catalogSub) {
        const node = CONCEPT_GRAPH.byId.get(catalogSub.id)!;
        return { ...node, name, submoduleIndex: index };
      }
      return synthesizedNode(
        "submodule",
        name,
        target.subjectName,
        target.moduleName,
        index,
        subtopics.map(significantTokens),
        [],
      );
    });
    return {
      subject: CONCEPT_GRAPH.byId.get(subject.id) ?? null,
      module: moduleNode,
      submodules,
      fromCatalog: true,
    };
  }
  const siblingTokens = subtopics.map(significantTokens);
  const moduleNode = synthesizedNode(
    "module",
    target.moduleName,
    target.subjectName,
    target.moduleName,
    -1,
    [significantTokens(target.moduleName)],
    [],
  );
  const submodules = subtopics.map((name, index) =>
    synthesizedNode(
      "submodule",
      name,
      target.subjectName,
      target.moduleName,
      index,
      siblingTokens,
      index > 0 ? [`custom:sub:${index - 1}`] : [moduleNode.id],
    ),
  );
  return { subject: null, module: moduleNode, submodules, fromCatalog: false };
}

/** Alias phrases for a concept name, best first (query generation). */
export function aliasesForName(name: string): ConceptAlias[] {
  return aliasSpecsFor(name).aliases;
}

/** True when a normalized phrase appears as whole words in text. */
export function phraseInText(normalizedText: string, normalizedPhrase: string): boolean {
  if (!normalizedPhrase) return false;
  return ` ${normalizedText} `.includes(` ${normalizedPhrase} `);
}
