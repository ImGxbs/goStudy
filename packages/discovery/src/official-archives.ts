/**
 * Official exam archives + runtime vestibulinho extraction.
 *
 * Sources verified live 2026-12-23/24 (docs/VESTIBULINHO-SOURCES-
 * AUDIT.md): institutions publish past cadernos + official
 * gabaritos on their own sites. This module is the runtime
 * extraction path for the reachable ones — ETEC (fatweb S3 PDFs),
 * COTUCA, COTIL, IFSC (extensionless documents), FAETEC (COSEAC/
 * UFF organizer) and IFSP (per-edital documents):
 *
 * - Curated manifest of exact official URLs only (prova +
 *   definitive gabarito, edition/tipo pinned). No archive scraping,
 *   no third-party mirrors/aggregators as providers, and NO
 *   question text is bundled: PDFs are downloaded on the device at
 *   runtime and parsed with the pure-JS extractor in
 *   @study-platform/core (pdf-text: ToUnicode CMaps, Form
 *   XObjects, column-aware ordering for two-column cadernos).
 * - Dedup BEFORE extraction/save (Gabriel, 2026-12-23): every
 *   parsed candidate is fingerprinted and checked against the
 *   existing bank (official + unofficial + own + AI) through
 *   planIncomingDedup before anything is saved. Already-official
 *   duplicates are skipped (never re-extracted); an official copy
 *   replaces an unofficial/own/AI duplicate in place (winner order
 *   official > own > unofficial > AI). Per-institution accounting
 *   reports checked / already-present / newly-extractable.
 * - Quality gates: official definitive/retificado gabarito letter
 *   required (annulled excluded, never guessed), alternatives must
 *   parse completely for the edition's alternative count, missing
 *   figure/base-text context rejected, subject classified from the
 *   gabarito discipline column / caderno section headers, then a
 *   banca-scoped EF classifier (ETEC interleaves areas with no
 *   ranges; COTIL ranges act as a bonus content can override) so
 *   official questions are grouped instead of discarded
 *   unclassified — provenance stays exact, only grouping is inferred,
 *   banca + year + official link provenance on every candidate.
 * - Combined gabarito/comentada files (COTUCA quadro on page 1,
 *   COTIL com_respostas/comentada) are answer-leak risks: the
 *   gabarito is read into the answer map only and stripped from
 *   question text; resolutions are never saved as explanations.
 * - Honest blockers stay blockers: COTIL 2025's gabarito PDF is
 *   image-only (no text layer, no OCR in Expo Go) so that edition
 *   is skipped with reason `gabarito-image-only` instead of
 *   guessing letters; hosts that challenge the fetch surface a
 *   typed failure and the caller falls back to the similar pool /
 *   opening the official PDF. Challenges are never bypassed.
 */
import {
  extractPdfText,
  normalizeMathGlyphs,
  normalizeSearchText,
  planIncomingDedup,
  type DedupQuestionLike,
} from "@study-platform/core";

import {
  cleanExamExtractionArtifacts,
  guessMateria,
  mergedQuestionReason,
  missingContextReason,
  parseEmbeddedAlternatives,
} from "./expanded-bank";
import type { QuestionCandidate } from "./port";

export const OFFICIAL_ARCHIVE_PROVIDER_ID = "official-archive";

export interface OfficialArchive {
  banca: string;
  bancaNome: string;
  /** Exact official archive page, verified live; null = none verified. */
  archiveUrl: string | null;
  /** Hosts PDF links may point to (allowlist, exact host match). */
  pdfHosts: readonly string[];
  /**
   * Hosts whose official document URLs have no `.pdf` suffix
   * (IFSC/CEFET-MG document endpoints). Still exact-host + https.
   */
  extensionlessHosts?: readonly string[];
  /** What the archive holds, as observed live. */
  coverage: string;
  /** License/terms evidence summary (see docs/QUESTION-BANK-NOTES.md). */
  terms: string;
}

const STUDY_TERMS =
  "Documentos oficiais da instituição; direitos da banca — estudo com atribuição, sem redistribuição comercial";

export const OFFICIAL_ARCHIVES: readonly OfficialArchive[] = [
  {
    banca: "etec",
    bancaNome: "ETEC",
    archiveUrl: "https://vestibulinho.etec.sp.gov.br/provas-gabaritos/",
    pdfHosts: [
      "dados.cps.sp.gov.br",
      "vestibulinho.etec.sp.gov.br",
      "fatweb.s3.amazonaws.com",
      // CPS WordPress uploads (2013-2016 cadernos/gabaritos oficiais)
      "bkpsitecpsnew.blob.core.windows.net",
    ],
    coverage:
      "Índice oficial de provas e gabaritos 2017-2027 (sem 2021); PDFs no S3 da FAT (fatweb) e dados abertos CPS 2009-2026. Índice pode responder desafio anti-bot; o manifesto curado evita o índice em runtime",
    terms:
      "Dados abertos CPS (PDA): conteúdo não sigiloso/restrito, finalidade de publicizar provas e gabaritos; direitos das questões do Centro Paula Souza — uso de estudo com atribuição, sem redistribuição comercial",
  },
  {
    banca: "cotuca",
    bancaNome: "COTUCA",
    archiveUrl: "https://exame.cotuca.unicamp.br/provas_anteriores",
    pdfHosts: ["exame.cotuca.unicamp.br"],
    coverage:
      "Provas anteriores do vestibulinho COTUCA com gabarito na primeira página de cada arquivo (2007-2025 e 2027 listadas; 2021 sem prova, 2026 ausente da lista). 36 questões, 4 alternativas (a-d) no caderno 2025",
    terms: STUDY_TERMS,
  },
  {
    banca: "cotil",
    bancaNome: "COTIL",
    archiveUrl: "https://www.cotil.unicamp.br/processo_seletivo/provas-anteriores/",
    pdfHosts: ["www.cotil.unicamp.br"],
    coverage:
      "Provas anteriores COTIL 2016-2019 e 2023-2026 (2021/2022 sem prova; 2020 ausente do arquivo). 2016-2019: 50 questões (2016 com 5 alternativas, demais 4); 2023: 40; 2024-2026: 48. Gabarito 2024/2025 é PDF só-imagem (sem camada de texto); 2026 tem prova comentada oficial",
    terms: STUDY_TERMS,
  },
  {
    banca: "ifsc",
    bancaNome: "IFSC",
    archiveUrl: "https://www.ifsc.edu.br/provas-e-gabaritos",
    pdfHosts: ["www.ifsc.edu.br", "ifsc.edu.br"],
    extensionlessHosts: ["www.ifsc.edu.br", "ifsc.edu.br"],
    coverage:
      "Provas e gabaritos IFSC por semestre (integrado/subsequente/vestibular separados), URLs de documento sem extensão .pdf. Integrado recente: 28 questões, 5 alternativas, gabarito definitivo separado",
    terms: STUDY_TERMS,
  },
  {
    banca: "ifsp",
    bancaNome: "IFSP",
    archiveUrl: "https://processoseletivo.ifsp.edu.br/cursos-tecnicos-2027-1/todos-documentos/",
    pdfHosts: ["ifsp.edu.br", "www.ifsp.edu.br", "processoseletivo.ifsp.edu.br"],
    coverage:
      "Documentos por edital no portal do processo seletivo (URLs de mídia opacas, manifesto por edital). Integrado 2027/1: 30 questões (15 Português + 15 Matemática), 5 alternativas (a-e) — em 2025/1 eram 4; gabarito definitivo com disciplina por questão e anuladas marcadas",
    terms: STUDY_TERMS,
  },
  {
    banca: "faetec",
    bancaNome: "FAETEC",
    archiveUrl: "https://portal.coseac.uff.br/faetec-2025-provas/",
    pdfHosts: ["portal.coseac.uff.br", "www.faetec.rj.gov.br", "faetec.rj.gov.br"],
    coverage:
      "Arquivo com a organizadora do edital (COSEAC/UFF atualmente). Técnico integrado/concomitante/subsequente 2025.1 Edital 4: 40 questões, 4 alternativas, caderno em duas colunas, gabarito definitivo separado. Editais de fundamental/especialização/superior ficam fora",
    terms: STUDY_TERMS,
  },
  {
    banca: "cp2",
    bancaNome: "Colégio Pedro II",
    archiveUrl: "https://blog.cp2.g12.br/cp2digital/provas/",
    pdfHosts: ["blog.cp2.g12.br", "dhui.cp2.g12.br", "www.cp2.g12.br"],
    coverage:
      "Material #PARTIU CP2 2014-2025 e documentos por edital; hosts não responderam da VM de desenvolvimento — sem manifesto curado até verificação no aparelho",
    terms: STUDY_TERMS,
  },
  {
    banca: "cefetmg",
    bancaNome: "CEFET-MG",
    archiveUrl: "https://copeve.cefetmg.br/processosanteriores",
    pdfHosts: ["copeve.cefetmg.br"],
    extensionlessHosts: ["copeve.cefetmg.br"],
    coverage:
      "Processos anteriores CEFET-MG (técnico 2005-2026, endpoints sem extensão); host não respondeu da VM — banco oficial já cobre 991 questões, arquivo é completude/anos novos",
    terms: STUDY_TERMS,
  },
  {
    banca: "colegio_militar",
    bancaNome: "Colégio Militar",
    archiveUrl: null,
    pdfHosts: [],
    coverage:
      "Cada Colégio Militar divulga caderno + gabarito no seu próprio site (edital manda divulgar no dia seguinte); sem endereço único — manifesto por colégio/edital, nenhum verificado ainda",
    terms: STUDY_TERMS,
  },
  {
    banca: "epcar",
    bancaNome: "EPCAR",
    archiveUrl: "https://www.fab.mil.br/ingresso/provas.html",
    pdfHosts: ["www.fab.mil.br", "fab.mil.br", "sigc.fab.mil.br"],
    coverage:
      "Acervo histórico da FAB: EA CPCAR 2018-2026 (prova aplicada + gabarito oficial por ano/versão); host respondeu desafio anti-bot da VM — URLs exatas dos PDFs aguardam captura verificada",
    terms: STUDY_TERMS,
  },
];

export function officialArchiveFor(banca: string): OfficialArchive | null {
  return OFFICIAL_ARCHIVES.find((archive) => archive.banca === banca) ?? null;
}

/**
 * True only for https document links on the archive's allowlisted
 * hosts: `.pdf` suffix, or an extensionless official document URL
 * on a host explicitly allowlisted for that shape (IFSC/CEFET-MG).
 */
export function isAllowlistedPdfUrl(archive: OfficialArchive, url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !archive.pdfHosts.includes(parsed.hostname)) {
      return false;
    }
    if (parsed.pathname.toLowerCase().endsWith(".pdf")) return true;
    return (archive.extensionlessHosts ?? []).includes(parsed.hostname);
  } catch {
    return false;
  }
}

/** FNV-1a stem hash: dedup identity for parsed official questions. */
export function officialStemHash(prompt: string): string {
  const key = normalizeSearchText(prompt).replace(/^(questao|pergunta|item)\s+\d+\s+/, "");
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/* Gabarito parsing ------------------------------------------------------ */

export interface OfficialGabarito {
  /** Letter per question number (1-based index-1); null = annulled/absent. */
  letters: (string | null)[];
  /** Discipline label per question when the gabarito declares it (IFSP). */
  subjects: (string | null)[];
  annulled: number[];
}

const ANNULLLED = /anulad[ao]/i;

/**
 * Parse an official gabarito text into letters per question.
 * Handles the verified table shapes: ETEC "001 E C2 026 A C2",
 * FAETEC "01 – C 21 – D", IFSC "01 C 15 A", IFSP 2024 "1 D 11 C"
 * and IFSP 2027 discipline rows "Língua Portuguesa 1 D" /
 * "Matemática 29 ANULADA". Annulled questions map to null and are
 * excluded downstream — never guessed.
 */
export function parseOfficialGabarito(
  text: string,
  expectedQuestions: number,
  alternatives: readonly string[],
): OfficialGabarito {
  const letters: (string | null)[] = new Array(expectedQuestions).fill(null);
  const subjects: (string | null)[] = new Array(expectedQuestions).fill(null);
  const annulled: number[] = [];
  const valid = new Set(alternatives.map((letter) => letter.toLowerCase()));
  // Annulled sticks and conflicts exclude (audit 2026-12-24):
  // "29 ANULADA" followed by a stray "29 D" pair (preliminary vs
  // retificado tables in one text) must never resurrect the
  // question, and two different letters for one number mean the
  // gabarito is ambiguous — excluded, never first-wins guessed.
  const excluded = new Set<number>();
  const setLetter = (numero: number, letter: string | null, subject?: string | null) => {
    if (numero < 1 || numero > expectedQuestions) return;
    if (letter === null) {
      letters[numero - 1] = null;
      excluded.add(numero);
      if (!annulled.includes(numero)) annulled.push(numero);
    } else if (valid.has(letter.toLowerCase()) && !excluded.has(numero)) {
      const next = letter.toLowerCase();
      const current = letters[numero - 1];
      if (current !== null && current !== next) {
        letters[numero - 1] = null;
        excluded.add(numero);
        if (!annulled.includes(numero)) annulled.push(numero);
      } else {
        letters[numero - 1] = next;
      }
    }
    if (subject) subjects[numero - 1] = subject;
  };

  const normalized = text.replace(/\r\n?/g, "\n");
  // Discipline rows (IFSP 2027): "Língua Portuguesa 1 D",
  // "Matemática 29 ANULADA" — also split across lines by extraction.
  const flat = normalized.replace(/\s+/g, " ");
  for (const match of flat.matchAll(
    /(L[ií]ngua Portuguesa|Portugu[eê]s|Matem[aá]tica|Ci[eê]ncias|Hist[oó]ria|Geografia)\s+(\d{1,3})\s+([A-E]|ANULADA)\b/gi,
  )) {
    const subject = /portugu/i.test(match[1] ?? "")
      ? "portugues"
      : /matem/i.test(match[1] ?? "")
        ? "matematica"
        : /ci[eê]ncias/i.test(match[1] ?? "")
          ? "ciencias"
          : /hist/i.test(match[1] ?? "")
            ? "historia"
            : "geografia";
    const letter = ANNULLLED.test(match[3] ?? "") ? null : (match[3] ?? "");
    setLetter(Number(match[2]), letter, subject);
  }
  // Discipline rows are authoritative only when they cover the
  // exam (IFSP 2027). IFSC gabaritos name the discipline once per
  // block, so coverage is partial and pair parsing below fills in.
  if (letters.filter((letter) => letter !== null).length >= Math.ceil(expectedQuestions * 0.8)) {
    return { letters, subjects, annulled };
  }
  // Annulled marks in table shape: "29 ANULADA", "29 – ANULADA".
  for (const match of flat.matchAll(/\b(\d{1,3})\s*[-–—.:)]?\s*ANULADA\b/gi)) {
    setLetter(Number(match[1]), null);
  }
  // Number-letter pairs, with optional dash and optional ETEC
  // tie-break criterion ("001 E C2"): the criterion is C1-C5 and
  // must not be read as the next question's letter.
  for (const match of flat.matchAll(/\b0*(\d{1,3})\s*(?:[-–—.:)]\s*)?([A-E])\b(?:\s+C[1-5]\b)?/g)) {
    const numero = Number(match[1]);
    // A pair is only trusted inside the expected range; stray
    // "2027 E" style matches fall outside it.
    if (numero >= 1 && numero <= expectedQuestions) {
      setLetter(numero, match[2] ?? "");
    }
  }
  return { letters, subjects, annulled };
}

/**
 * COTUCA combined file: the gabarito quadro on page 1 is a numbers
 * row followed by a letters row ("1 2 3 ... 18 / D A A C ...").
 * Read it into the answer map; the quadro text itself is stripped
 * from the caderno before question parsing (answer-leak guard).
 */
export function parseCombinedGabaritoQuadro(
  text: string,
  expectedQuestions: number,
  alternatives: readonly string[],
): OfficialGabarito | null {
  const valid = new Set(alternatives.map((letter) => letter.toUpperCase()));
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const letters: (string | null)[] = new Array(expectedQuestions).fill(null);
  const annulled: number[] = [];
  const covered = new Set<number>();
  for (let i = 0; i + 1 < lines.length; i++) {
    const numbers = (lines[i] ?? "").trim().split(/\s+/).map(Number);
    const rowLetters = (lines[i + 1] ?? "").trim().split(/\s+/);
    if (
      numbers.length >= 5 &&
      numbers.every(
        (value, index) =>
          Number.isInteger(value) &&
          value > 0 &&
          (index === 0 || value === (numbers[index - 1] ?? 0) + 1),
      ) &&
      rowLetters.length === numbers.length &&
      rowLetters.every((letter) => valid.has(letter.toUpperCase()))
    ) {
      numbers.forEach((numero, index) => {
        if (numero < 1 || numero > expectedQuestions || annulled.includes(numero)) return;
        const next = (rowLetters[index] ?? "").toLowerCase();
        const current = letters[numero - 1];
        if (current !== null && current !== next) {
          // Conflicting quadro rows: ambiguous, exclude.
          letters[numero - 1] = null;
          covered.delete(numero);
          annulled.push(numero);
          return;
        }
        letters[numero - 1] = next;
        covered.add(numero);
      });
      i++;
    }
  }
  // Distinct coverage only: a repeated row must not satisfy the
  // threshold without covering distinct questions.
  if (covered.size < Math.ceil(expectedQuestions * 0.8)) return null;
  return { letters, subjects: new Array(expectedQuestions).fill(null), annulled };
}

/* Exam text parsing ----------------------------------------------------- */

export interface OfficialExamMeta {
  banca: string;
  bancaNome: string;
  year: number;
  /** Edition label ("2025/1", "Edital 4/2025.1") for attribution. */
  edition?: string;
  /** Official PDF the text came from (allowlisted by the caller). */
  sourceUrl: string;
  /** Letters per question (ETEC/IFSC/IFSP-2027 5, COTUCA/COTIL/FAETEC 4). */
  alternatives: readonly string[];
  /** Expected objective question count, when known (sequential guard). */
  expectedQuestions?: number;
  /**
   * Subject ranges declared by the edital/caderno structure
   * (1-based inclusive), e.g. IFSP 1-15 português, 16-30 matemática;
   * IFSC 7 per area. Section headers in the text refine/override.
   */
  subjectRanges?: readonly { from: number; to: number; materia: string }[];
  /** Discipline per question from the gabarito, when declared. */
  gabaritoSubjects?: readonly (string | null)[];
}

export interface OfficialExamParseReport {
  candidates: QuestionCandidate[];
  /** Question blocks detected (sequential headers). */
  detected: number;
  /** Blocks rejected by a quality gate, by reason. */
  rejected: Record<string, number>;
  /** Candidates with no subject label (pack leg skips these). */
  unclassified: number;
}

const SECTION_SUBJECTS: { pattern: RegExp; materia: string }[] = [
  { pattern: /^(lingua portuguesa|portugues|linguagens)\b/, materia: "portugues" },
  { pattern: /^matematica\b/, materia: "matematica" },
  { pattern: /^ciencias( da natureza)?\b/, materia: "ciencias" },
  { pattern: /^historia\b/, materia: "historia" },
  { pattern: /^geografia\b/, materia: "geografia" },
  { pattern: /^(lingua inglesa|ingles)\b/, materia: "ingles" },
  { pattern: /^biologia\b/, materia: "biologia" },
  { pattern: /^fisica\b/, materia: "fisica" },
  { pattern: /^quimica\b/, materia: "quimica" },
  { pattern: /^literatura\b/, materia: "literatura" },
];

function sectionSubject(line: string): string | null {
  const normalized = normalizeSearchText(line);
  if (normalized.length > 60) return null;
  for (const entry of SECTION_SUBJECTS) {
    if (entry.pattern.test(normalized)) return entry.materia;
  }
  return null;
}

/* Subject classification (ETEC/COTIL weak spot) -------------------------
 *
 * ETEC cadernos are NOT separated by subject: the edital fixes four
 * BNCC areas (Linguagens/Português, Matemática, Ciências da Natureza,
 * Ciências Humanas) and questions interleave, often multidisciplinary
 * — there are no honest subject ranges to declare. COTIL's current
 * 48-question format declares 12 Português / 12 Matemática / 8
 * Ciências / 8 História / 8 Geografia (ranges on the 2024-2026
 * manifest entries), but older editions differ (2023: 40 questions,
 * Português/Humanas/Matemática/Ciências), so ranges alone cannot
 * classify the archive. The old path (section header -> range ->
 * conservative keyword guess needing a clear margin) left most
 * ETEC/COTIL candidates unclassified, and the offline-pack leg then
 * skipped them: official questions were discarded for lack of a
 * label.
 *
 * Fix: classify inside the banca's known candidate set. Every
 * ETEC/COTIL question IS one of the declared subjects, so an argmax
 * over weighted EF lexicons + structural signals (numeric options,
 * digit/operator density, units, chemical formulas, long prose) with
 * composition priors always yields the best grouping label instead of
 * dropping the question. Provenance (banca/year/official) stays exact;
 * only the practice-grouping subject is inferred, and a manifest range
 * acts as a strong bonus that clear content can still override (an
 * older edition whose order changed is not mislabeled by the range).
 * Gabarito-declared disciplines and caderno section headers remain
 * authoritative above this classifier.
 */
const OFFICIAL_MATERIA_CANDIDATES: Record<string, readonly string[]> = {
  etec: ["portugues", "matematica", "ciencias", "historia", "geografia"],
  cotil: ["portugues", "matematica", "ciencias", "historia", "geografia"],
  cotuca: ["portugues", "matematica", "ciencias"],
  ifsc: ["portugues", "matematica", "historia", "ciencias"],
  faetec: ["portugues", "matematica"],
  ifsp: ["portugues", "matematica"],
};

/** Composition priors: break ties/zero-signal toward the bigger areas. */
const MATERIA_PRIOR: Record<string, number> = {
  portugues: 0.6,
  matematica: 0.5,
  ciencias: 0.4,
  historia: 0.3,
  geografia: 0.3,
};

/** Ensino Fundamental lexicons, normalized (no accents), prefix-matched. */
const EF_MATERIA_LEXICON: Record<string, readonly string[]> = {
  portugues: [
    "verbo",
    "substantivo",
    "adjetivo",
    "adverbio",
    "pronome",
    "sujeito",
    "predicado",
    "oracao",
    "sintaxe",
    "concordancia",
    "regencia",
    "crase",
    "pontuacao",
    "vocabulo",
    "palavra",
    "frase",
    "texto",
    "tirinha",
    "poema",
    "poesia",
    "verso",
    "estrofe",
    "eu lirico",
    "figura de linguagem",
    "metafora",
    "ironia",
    "genero textual",
    "interpretacao",
    "interlocutor",
    "narrador",
    "personagem",
    "cancao",
    "cronica",
    "conto",
    "romance",
    "autor",
    "leitura",
    "ambiguidade",
    "sinonimo",
    "antonimo",
    "homonimo",
    "acentuacao",
    "ortografia",
    "gramatica",
    "lingua portuguesa",
    "presente do indicativo",
    "tempo verbal",
    "funcao da linguagem",
    "propaganda",
    "anuncio publicitario",
    "meme",
    "infografico",
    "quadrinhos",
    "linguagem verbal",
    "linguagem nao verbal",
    "literatura",
    "excerto",
    "reescrita",
    "vocativo",
    "aposto",
    "morfologia",
    "semantica",
  ],
  matematica: [
    "equacao",
    "funcao",
    "triangulo",
    "retangulo",
    "circunferencia",
    "perimetro",
    "area",
    "volume",
    "angulo",
    "fracao",
    "porcentagem",
    "probabilidade",
    "media aritmetica",
    "mediana",
    "razao",
    "proporcao",
    "proporcional",
    "juros",
    "desconto",
    "numero",
    "inteiro",
    "decimal",
    "raiz quadrada",
    "potencia",
    "polinomio",
    "geometria",
    "teorema",
    "pitagoras",
    "sequencia numerica",
    "progressao",
    "logaritmo",
    "seno",
    "cosseno",
    "tangente",
    "diagonal",
    "hipotenusa",
    "cateto",
    "paralelepipedo",
    "cilindro",
    "esfera",
    "prisma",
    "malha quadriculada",
    "expressao numerica",
    "incognita",
    "coeficiente",
    "divisivel",
    "multiplo",
    "divisor",
    "quadrado",
    "cubo",
    "raizes",
    "inequacao",
    "sistema de equacoes",
    "plano cartesiano",
    "coordenadas do ponto",
  ],
  ciencias: [
    "celula",
    "dna",
    "gene",
    "genetica",
    "fotossintese",
    "respiracao celular",
    "ecossistema",
    "especie",
    "organismo",
    "vacina",
    "anticorpos",
    "virus",
    "bacteria",
    "doenca",
    "digestao",
    "intestino",
    "estomago",
    "orgao",
    "sangue",
    "coracao",
    "pulmao",
    "clorofila",
    "plantas",
    "animais",
    "evolucao",
    "selecao natural",
    "cadeia alimentar",
    "predador",
    "habitat",
    "biodiversidade",
    "energia eletrica",
    "circuito",
    "corrente eletrica",
    "velocidade",
    "aceleracao",
    "forca",
    "atrito",
    "gravidade",
    "trajetoria",
    "calor especifico",
    "densidade",
    "pressao",
    "onda",
    "espelho",
    "lente",
    "atomo",
    "molecula",
    "eletron",
    "proton",
    "reacao quimica",
    "acido",
    "solucao",
    "substancia",
    "mistura",
    "fenomeno fisico",
    "fenomeno quimico",
    "combustao",
    "oxidacao",
    "tabela periodica",
    "elemento quimico",
    "gas carbonico",
    "oxigenio",
    "hidrogenio",
    "efeito estufa",
    "aquecimento global",
    "controle biologico",
    "praga",
    "proteina",
    "carboidrato",
    "lipidio",
    "vitamina",
    "hormonio",
    "sistema nervoso",
    "sistema digestorio",
    "fotossintese",
    "respiracao",
  ],
  historia: [
    "seculo",
    "guerra mundial",
    "ditadura",
    "escravidao",
    "colonizacao",
    "colonia",
    "imperio",
    "republica",
    "independencia do brasil",
    "proclamacao",
    "revolucao",
    "idade media",
    "feudalismo",
    "renascimento",
    "iluminismo",
    "capitalismo",
    "socialismo",
    "nazismo",
    "fascismo",
    "holocausto",
    "guerra fria",
    "indigena",
    "quilombo",
    "abolicao",
    "lei aurea",
    "getulio vargas",
    "era vargas",
    "regime militar",
    "golpe",
    "democracia",
    "constituicao",
    "cidadania",
    "direitos humanos",
    "etnocentrismo",
    "racismo",
    "xenofobia",
    "semana de arte moderna",
    "modernismo",
    "antropofagia",
    "bicentenario",
    "dom pedro",
    "bandeirantes",
    "escravizados",
    "povos originarios",
    "civilizacao",
    "egito antigo",
    "grecia antiga",
    "roma antiga",
    "imperio romano",
    "cruzadas",
    "reforma protestante",
    "absolutismo",
    "burguesia",
    "proletariado",
    "revolucao industrial",
    "primeira guerra",
    "segunda guerra",
    "crise de 1929",
    "muro de berlim",
    "uniao sovietica",
    "processo historico",
    "memoria nacional",
    "nacionalismo",
  ],
  geografia: [
    "clima",
    "relevo",
    "mapa",
    "cartografia",
    "escala cartografica",
    "latitude",
    "longitude",
    "coordenadas geograficas",
    "populacao",
    "urbanizacao",
    "rural",
    "urbano",
    "migracao",
    "migrantes",
    "refugiados",
    "deslocamento forcado",
    "globalizacao",
    "territorio",
    "paisagem",
    "bioma",
    "cerrado",
    "amazonia",
    "caatinga",
    "mata atlantica",
    "pantanal",
    "bacia hidrografica",
    "planalto",
    "planicie",
    "litoral",
    "oceano",
    "continente",
    "hemisferio",
    "fuso horario",
    "rotacao da terra",
    "translacao",
    "estacoes do ano",
    "chuvas",
    "seca",
    "desertificacao",
    "agropecuaria",
    "agricultura",
    "pecuaria",
    "industria",
    "comercio",
    "transporte",
    "recursos naturais",
    "desmatamento",
    "queimadas",
    "fronteira",
    "regiao",
    "nordeste",
    "sudeste",
    "centro oeste",
    "densidade demografica",
    "natalidade",
    "mortalidade",
    "expectativa de vida",
    "piramide etaria",
    "meio tecnico",
    "meio ambiente",
    "poluicao",
    "solo",
    "rio",
  ],
};

export interface OfficialMateriaClassification {
  materia: string;
  /** Winning score (lexicon + structural + prior + range bonus). */
  score: number;
  /** Runner-up score; small margin = multidisciplinary/uncertain. */
  runnerUpScore: number;
}

/**
 * Best grouping subject for an official vestibulinho question inside
 * the banca's declared candidate set, or null for bancas without a
 * known set (caller falls back to the conservative keyword guess).
 * `rangeMateria` (manifest subject range for that question number)
 * adds a strong bonus, never a hard override.
 */
export function classifyOfficialMateria(
  input: { statement: string; options: readonly string[] },
  banca: string,
  rangeMateria?: string | null,
): OfficialMateriaClassification | null {
  const candidates = OFFICIAL_MATERIA_CANDIDATES[banca];
  if (!candidates) return null;
  const text = `${input.statement} ${input.options.join(" ")}`;
  const normalized = ` ${normalizeSearchText(text)} `;
  const scores = new Map<string, number>();
  for (const materia of candidates) {
    let score = MATERIA_PRIOR[materia] ?? 0;
    for (const term of EF_MATERIA_LEXICON[materia] ?? []) {
      if (normalized.includes(` ${term}`)) {
        score += term.includes(" ") ? 3 : term.length >= 9 ? 2 : 1;
      }
    }
    scores.set(materia, score);
  }
  const add = (materia: string, points: number) => {
    if (scores.has(materia)) scores.set(materia, (scores.get(materia) ?? 0) + points);
  };
  // Structural signals the lexicon cannot see.
  const digits = (text.match(/\d/g) ?? []).length;
  const operators = (text.match(/[=<>+*/^%]/g) ?? []).length;
  const numericOptions = input.options.filter((option) =>
    /^[\sR$€£+-]*\d[\d\s.,/%a-z²³°-]*$/i.test(option.trim()),
  ).length;
  if (digits >= 6) add("matematica", 1);
  if (operators >= 3) add("matematica", 2);
  if (/R\$/.test(text)) add("matematica", 2);
  if (input.options.length > 0 && numericOptions >= Math.ceil(input.options.length / 2)) {
    // Numeric options alone do not make it Matemática: Ciências
    // (velocidade, densidade, potência) also answers in numbers.
    add("matematica", 2);
  }
  if (
    /\b(calcule|quantos|quantas|qual o valor|determine o valor)\b/i.test(
      normalizeSearchText(input.statement),
    )
  ) {
    add("matematica", 2);
  }
  if (/\b(km\/h|m\/s|kwh|volts?|amperes?|newtons?|joules?|watts?)\b/i.test(text)) {
    add("ciencias", 2);
  }
  if (/\b[A-Z][a-z]?\d/.test(input.statement)) add("ciencias", 2);
  if (/\b(1[5-9]\d\d|20[0-2]\d)\b/.test(input.statement)) add("historia", 1);
  // Long prose with almost no digits reads as Linguagens/Humanas;
  // Português is the ETEC/COTIL default for texto-base questions.
  if (input.statement.length >= 600 && digits <= 4) add("portugues", 2);
  if (rangeMateria && scores.has(rangeMateria)) add(rangeMateria, 4);

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const [materia, score] = ranked[0] ?? ["portugues", 0];
  return { materia, score, runnerUpScore: ranked[1]?.[1] ?? 0 };
}

interface QuestionBlock {
  numero: number;
  text: string;
  sectionMateria: string | null;
}

/**
 * Split caderno text into sequential question blocks. Header
 * shapes verified per institution: "Questão NN" (ETEC), "QUESTÃO
 * NN" (IFSC), "N." (COTUCA/COTIL), bare "NN" + stem (FAETEC/IFSP
 * two-column). The sequential guard (next expected number, small
 * forward jumps only for a missed header) keeps instruction lists
 * ("1. Você recebeu..."), texto-base line numbers and alternative
 * enumerations from becoming fake questions.
 */
export function splitOfficialExamBlocks(text: string, expectedQuestions?: number): QuestionBlock[] {
  const lines = cleanExamExtractionArtifacts(normalizeMathGlyphs(text))
    // IFSP cadernos render the header as "quest Ã o 01" (spaced
    // glyphs); fold it back so the header pattern can see it.
    .replace(/quest\s*[ãÃ]\s*o\s+(\d)/gi, "Questão $1")
    // Header split across runs/lines ("Questão\n01", ETEC 2026/2).
    .replace(/quest[aã]o\s*\n\s*0*(\d{1,3})\b/gi, "Questão $1")
    // Two-column extraction glues headers to the previous line
    // ("...em 5 anos.Questão 09De acordo..."): put every explicit
    // header on its own line so it can split blocks. A header
    // mention inside prose ("questões 5 e 6") never matches.
    .replace(/([^\n])\s*(Quest[aã]o\s*0*\d{1,3}\b)/gi, "$1\n$2")
    .split("\n");
  const blocks: QuestionBlock[] = [];
  let current: { numero: number; lines: string[]; sectionMateria: string | null } | null = null;
  let currentSection: string | null = null;
  let nextExpected = 1;
  const preamble: string[] = [];
  let preambleBase = "";

  const explicitHeaderOf = (line: string): number | null => {
    const questao = line.trim().match(/^quest[aã]o\s*0*(\d{1,3})(?:\b|(?=[A-ZÀ-Þ]))/i);
    return questao ? Number(questao[1]) : null;
  };
  // When the caderno uses explicit "Questão NN" headers (ETEC,
  // IFSC), dotted/bare numbers are NEVER question headers: the
  // instruction list ("1. Este caderno contém 50 questões...",
  // up to item 17) otherwise claims blocks 1-17 and the real
  // Questão 01-17 merge into it, losing a third of the exam
  // (measured 2026-12-24: ~15 ETEC questions/edition).
  const explicitCount = new Set(
    lines.map((line) => explicitHeaderOf(line)).filter((n) => n !== null),
  ).size;
  // Threshold, not mere presence: mixed-format cadernos (dotted
  // headers + one explicit mention) keep their dotted headers.
  const hasExplicitHeaders = explicitCount >= 8;
  const headerOf = (line: string): number | null => {
    const trimmed = line.trim();
    const questao = explicitHeaderOf(line);
    if (questao !== null) return questao;
    if (hasExplicitHeaders) return null;
    const dotted = trimmed.match(/^0*(\d{1,3})\s*[.)]\s+\S/);
    if (dotted) return Number(dotted[1]);
    const bare = trimmed.match(/^0*(\d{1,3})\s+(?=[A-ZÀ-Þ"“'(])/);
    if (bare) return Number(bare[1]);
    const bareAlone = trimmed.match(/^0*(\d{1,3})[.)]?$/);
    if (bareAlone) return Number(bareAlone[1]);
    return null;
  };

  for (const line of lines) {
    const section = sectionSubject(line);
    if (section && line.trim().length <= 60 && !headerOf(line)) {
      currentSection = section;
    }
    const numero = headerOf(line);
    // Instruction lists ("1. Produza um texto...") claim Q1 before
    // the real exam starts (COTIL). When a later "1." arrives and
    // no block so far carries alternatives, the earlier claim was
    // instructions: restart from the real Q1.
    if (
      numero === 1 &&
      current !== null &&
      !/\([a-eA-E]\)|(^|\n)\s*[a-e]\)\s|(^|\n)a\s[^\n]*(\n[^\n]*){0,6}\nb\s/.test(
        [...blocks.map((block) => block.text), current.lines.join("\n")].join("\n"),
      )
    ) {
      blocks.length = 0;
      current = null;
      nextExpected = 1;
    }
    const explicit = explicitHeaderOf(line) !== null;
    const isHeader =
      numero !== null &&
      (expectedQuestions === undefined || numero <= expectedQuestions) &&
      (explicit
        ? // An explicit "Questão NN" header is unambiguous: accept
          // any jump to a number not seen yet. The old +2 guard
          // merged ETEC Q05-Q14 into one mega-question when
          // Q02-Q04 headers were glued or missed (Gabriel,
          // 2026-12-24); two-column cadernos also surface headers
          // out of order (Q01, Q03, Q02), so order is restored by
          // sorting blocks at the end.
          current === null ||
          (numero !== current.numero && !blocks.some((block) => block.numero === numero))
        : numero >= nextExpected &&
          numero <= nextExpected + 2 &&
          // "1." instruction lists precede question 1 in every
          // caderno; a real Q1 block must eventually carry
          // alternatives, which the gates check — but a dotted
          // header far into the text with no alternatives yet is
          // still accepted as a block and rejected by gate, never
          // silently merged into the previous.
          !(current === null && numero !== 1));
    if (isHeader && numero !== null) {
      if (current) {
        blocks.push({
          numero: current.numero,
          text: current.lines.join("\n"),
          sectionMateria: current.sectionMateria,
        });
      } else if (preamble.length > 0) {
        // Texto-base printed before Questão 01 ("Leia o texto para
        // responder às questões de 01 a 03. ..."): keep from the
        // last base-text instruction onward, drop cover/instructions.
        const joined = preamble.join("\n");
        const marker = [
          ...joined.matchAll(/(?:leia|observe|analise)[^\n]*quest[õo]es?[^\n]*/gi),
        ].at(-1);
        if (marker?.index !== undefined) preambleBase = joined.slice(marker.index).trim();
        preamble.length = 0;
      }
      current = {
        numero,
        lines: [...(preambleBase ? [preambleBase] : []), line],
        sectionMateria: currentSection,
      };
      preambleBase = "";
      nextExpected = numero + 1;
      continue;
    }
    if (current) current.lines.push(line);
    else preamble.push(line);
  }
  if (current) {
    blocks.push({
      numero: current.numero,
      text: current.lines.join("\n"),
      sectionMateria: current.sectionMateria,
    });
  }
  return blocks.sort((a, b) => a.numero - b.numero);
}

/**
 * Move a trailing texto-base ("Texto 1 ..." after the previous
 * question's alternatives) to the front of the next block, so
 * base-text questions carry their base instead of being rejected
 * as missing-context or, worse, saved without it.
 */
function attachTrailingBaseTexts(blocks: QuestionBlock[]): QuestionBlock[] {
  const out = blocks.map((block) => ({ ...block }));
  // Range texto-base: "Leia o texto para responder às questões de
  // 08 a 12." + passage printed after the previous question's
  // alternatives (or in the preamble of the first in range). The
  // passage belongs to EVERY question in the range — attaching it
  // only to the next one starved the rest (base_text_missing was
  // ~80 ETEC rejections across 16 editions, 2026-12-24).
  // Wrapped instructions ("Leia o trecho da canção Passaredo, de
  // Chico Buarque de Hollanda\ne Francis Hime, para responder às
  // questões de 21 a 24"), reversed order ("Para responder às
  // questões 47 a 50, leia a fábula…") and enumerated ranges
  // ("questões 4, 5 e 6", COTUCA) all occur in official booklets;
  // a single-line regex starved every sibling after the first.
  const rangeInstruction =
    /(?:leia|observe|analise|considere)[\s\S]{0,140}?quest[õo]es?\s+(?:de\s+)?(?:n[úu]meros?\s+)?0*(\d{1,3})(?:\s*,\s*0*\d{1,3})*\s*(?:a|e|à|-)\s*0*(\d{1,3})\b|para responder (?:a|à)s quest[õo]es?\s+(?:de\s+)?(?:n[úu]meros?\s+)?0*(\d{1,3})(?:\s*,\s*0*\d{1,3})*\s*(?:a|e|à|-)\s*0*(\d{1,3})\b/i;
  const pending: { from: number; to: number; text: string }[] = [];
  for (const block of out) {
    const match = block.text.match(rangeInstruction);
    if (!match || match.index === undefined) continue;
    const from = Number(match[1] ?? match[3]);
    const to = Number(match[2] ?? match[4]);
    if (!(from >= 1 && to >= from && to - from <= 12)) continue;
    const tail = block.text.slice(match.index).trim();
    const before = block.text.slice(0, match.index);
    if (block.numero < from) {
      // Passage sits in the previous block's tail: cut it there.
      if (tail.length < 150 || !/\([a-eA-E]\)|\b[a-eA-E]\)\s/.test(before)) continue;
      block.text = before.trimEnd();
      pending.push({ from, to, text: tail });
    } else if (block.numero >= from && block.numero <= to && tail.length >= 150) {
      // Passage already heads the first block (preamble attach):
      // share it with the rest of the range.
      const headerAt = tail.search(/\nquest[aã]o\s*0*\d{1,3}\b/i);
      let passage = (headerAt > 0 ? tail.slice(0, headerAt) : tail).trim();
      // The tail also carries the first question's stem + alternatives;
      // only the instruction + texto-base is shared with the range.
      const altAt = passage.search(/\n[ \t]*\(?[aA][).]\s/);
      if (altAt > 0) {
        passage = passage.slice(0, altAt).trim();
        const lines = passage.split("\n").filter((line) => line.trim());
        const lastLine = lines.at(-1) ?? "";
        if (lines.length > 2 && lastLine.length < 300) {
          passage = lines.slice(0, -1).join("\n").trim();
        }
      }
      if (passage.length >= 120) pending.push({ from, to, text: passage });
    }
  }
  for (const base of pending) {
    for (const block of out) {
      if (block.numero < base.from || block.numero > base.to) continue;
      if (block.text.includes(base.text.slice(80, 200)) && base.text.length > 200) continue;
      block.text = `${base.text}\n${block.text}`;
    }
  }
  for (let i = 0; i + 1 < out.length; i++) {
    const block = out[i] as QuestionBlock;
    const baseMatch = block.text.match(/\n[ \t]*(Texto\s+(?:\d+|[IVX]+)\b[\s\S]*)$/);
    if (!baseMatch || (baseMatch[1] ?? "").length < 200) continue;
    // Only move it when what precedes still parses as a question
    // (alternatives present before the base text starts).
    const before = block.text.slice(0, block.text.length - (baseMatch[1] ?? "").length);
    if (!/\([a-eA-E]\)|\b[a-e]\)\s/.test(before)) continue;
    block.text = before.trimEnd();
    const next = out[i + 1] as QuestionBlock;
    next.text = `${(baseMatch[1] ?? "").trim()}\n${next.text}`;
  }
  // Unlabelled texto-base: ETEC prints the passage for the next
  // questions right after the previous alternatives, with no
  // "Texto N" heading. When the next block points at "o texto"
  // and this block carries long prose after its last alternative,
  // that prose is the base text — move it instead of letting it
  // poison the last option or starve the next question.
  for (let i = 0; i + 1 < out.length; i++) {
    const block = out[i] as QuestionBlock;
    const next = out[i + 1] as QuestionBlock;
    if (
      !/\b(texto|trecho|fragmento|poema|conto|cr[ôo]nica|f[áa]bula|can[çc][aã]o|m[úu]sica|letra|narrativa|lenda|di[áa]logo|passagem|excerto|eu l[íi]rico|par[áa]grafo)\b/i.test(
        next.text,
      )
    )
      continue;
    const markers = [...block.text.matchAll(/(?:^|\n)[ \t]*\(?([a-eA-E])(?:\)|\.)[ \t]+/g)];
    const last = markers.at(-1);
    if (!last || last.index === undefined) continue;
    const tail = block.text.slice(last.index);
    const paragraphs = tail.split(/\n{2,}/);
    if (paragraphs.length < 2) continue;
    const baseText = paragraphs.slice(1).join("\n\n").trim();
    if (baseText.length < 300 || /\([a-eA-E]\)/.test(baseText)) continue;
    block.text = block.text.slice(0, block.text.length - baseText.length).trimEnd();
    next.text = `${baseText}\n${next.text}`;
  }
  return out;
}

const LEAK_PATTERNS =
  /resposta esperada|expectativa de resposta|gabarito comentado|alternativa correta\s*[:é]|resolu[çc][aã]o\s*:/i;

/**
 * Parser gates for extracted official-exam text. A block becomes a
 * candidate only when: the official gabarito has a letter for that
 * number (annulled excluded), alternatives parse completely for
 * the edition's count, the statement is standalone (no missing
 * figure/base text), no answer/resolution leak is present, math
 * glyphs are normalized, and the stem is not a duplicate inside
 * the exam. Anything else is rejected with a counted reason,
 * never guessed.
 */
export function parseOfficialExamTextWithReport(
  text: string,
  gabarito: readonly (string | null)[],
  meta: OfficialExamMeta,
): OfficialExamParseReport {
  const blocks = attachTrailingBaseTexts(splitOfficialExamBlocks(text, meta.expectedQuestions));
  const candidates: QuestionCandidate[] = [];
  const rejected: Record<string, number> = {};
  let unclassified = 0;
  const reject = (reason: string) => {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
  };
  const seenHashes = new Set<string>();
  for (const block of blocks) {
    const letter = gabarito[block.numero - 1]?.toLowerCase() ?? null;
    if (!letter || !meta.alternatives.includes(letter)) {
      reject("no-official-gabarito");
      continue;
    }
    if (LEAK_PATTERNS.test(block.text)) {
      reject("answer-leak");
      continue;
    }
    const parsed = parseEmbeddedAlternatives(block.text, meta.alternatives);
    if (!parsed) {
      reject("alternatives-incomplete");
      continue;
    }
    const statement = normalizeMathGlyphs(parsed.statement).trim();
    const options = parsed.options.map((option) => normalizeMathGlyphs(option).trim());
    if (statement.length < 20 || options.some((option) => option.length === 0)) {
      reject("statement-too-short");
      continue;
    }
    const merged = mergedQuestionReason(statement, options);
    if (merged) {
      reject(merged);
      continue;
    }
    if (new Set(options.map((option) => normalizeSearchText(option))).size !== options.length) {
      reject("duplicate-alternatives");
      continue;
    }
    const missing = missingContextReason(statement);
    if (missing) {
      reject(missing);
      continue;
    }
    const hash = officialStemHash(statement);
    if (seenHashes.has(hash)) {
      reject("duplicate-in-exam");
      continue;
    }
    seenHashes.add(hash);
    const rangeMateria =
      meta.subjectRanges?.find((range) => block.numero >= range.from && block.numero <= range.to)
        ?.materia ?? null;
    // Gabarito discipline / section header are authoritative; then
    // the banca-scoped classifier (range as bonus, content can
    // override) so ETEC/COTIL questions are grouped instead of
    // discarded unclassified; the conservative guess is only the
    // fallback for bancas without a known candidate set.
    const materia =
      meta.gabaritoSubjects?.[block.numero - 1] ??
      block.sectionMateria ??
      classifyOfficialMateria({ statement, options }, meta.banca, rangeMateria)?.materia ??
      rangeMateria ??
      guessMateria(`${statement} ${options.join(" ")}`);
    if (!materia) unclassified += 1;
    candidates.push({
      providerId: OFFICIAL_ARCHIVE_PROVIDER_ID,
      externalId: `official:${meta.banca}-${meta.year}${meta.edition ? `-${meta.edition}` : ""}-q${block.numero}-${hash}`,
      type: "multiple_choice",
      prompt: statement,
      explanation: null,
      difficulty: "easy",
      payload: {
        options,
        correctIndex: meta.alternatives.indexOf(letter),
      },
      category: materia,
      attribution: `${meta.bancaNome} ${meta.edition ?? meta.year}`,
      license: `Prova oficial ${meta.bancaNome} · direitos da banca · estudo com atribuição`,
      sourceUrl: meta.sourceUrl,
      hasImages: false,
      banca: meta.banca,
      bancaNome: meta.bancaNome,
      year: meta.year,
      subjects: materia ? [materia] : [],
      area: null,
      provenanceTier: "official",
      sourceName: meta.bancaNome,
    });
  }
  return { candidates, detected: blocks.length, rejected, unclassified };
}

export function parseOfficialExamText(
  text: string,
  gabarito: readonly (string | null)[],
  meta: OfficialExamMeta,
): QuestionCandidate[] {
  return parseOfficialExamTextWithReport(text, gabarito, meta).candidates;
}

/* Curated manifest ------------------------------------------------------ */

export type OfficialGabaritoKind =
  "separate" | "combined-quadro" | "combined-com-respostas" | "comentada" | "image-only-blocker";

export interface VestibulinhoManifestEntry {
  banca: string;
  bancaNome: string;
  year: number;
  edition: string;
  provaUrl: string;
  /** Null for combined files (gabarito inside the prova PDF). */
  gabaritoUrl: string | null;
  gabaritoKind: OfficialGabaritoKind;
  alternatives: readonly string[];
  expectedQuestions: number;
  subjectRanges?: readonly { from: number; to: number; materia: string }[];
  /** Why an entry cannot yield questions today (honest blocker). */
  blocker?: string;
}

const ABCD = ["a", "b", "c", "d"] as const;
const ABCDE = ["a", "b", "c", "d", "e"] as const;
const PT_MAT_15_15 = [
  { from: 1, to: 15, materia: "portugues" },
  { from: 16, to: 30, materia: "matematica" },
] as const;
const PT_MAT_20_20 = [
  { from: 1, to: 20, materia: "portugues" },
  { from: 21, to: 40, materia: "matematica" },
] as const;

const etecEntry = (
  year: number,
  edition: string,
  id: string,
  fileSuffix: "" | "_1modulo",
  files?: { prova: string; gabarito: string },
  expectedQuestions = 50,
): VestibulinhoManifestEntry => ({
  banca: "etec",
  bancaNome: "ETEC",
  year,
  edition,
  provaUrl: `https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/${id}/${files?.prova ?? `Prova${fileSuffix}.pdf`}`,
  gabaritoUrl: `https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/${id}/${files?.gabarito ?? `Gabarito${fileSuffix}.pdf`}`,
  gabaritoKind: "separate",
  alternatives: ABCDE,
  expectedQuestions,
});

/**
 * 2013-2016 cadernos live in the CPS WordPress uploads archive
 * (bkpsitecpsnew), outside the current index. Each pair was
 * downloaded and self-identifies on page 1 as the official
 * caderno/gabarito of its edition (verified 2026-12-24).
 */
const etecCpsEntry = (year: number, sem: 1 | 2): VestibulinhoManifestEntry => ({
  banca: "etec",
  bancaNome: "ETEC",
  year,
  edition: `${year}/${sem}`,
  provaUrl: `https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2021/09/prova-vestibulinho-${sem}s-${year}.pdf`,
  gabaritoUrl: `https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2021/09/gabarito-vestibulinho-${sem}s-${year}.pdf`,
  gabaritoKind: "separate",
  alternatives: ABCDE,
  expectedQuestions: 50,
});

// COTUCA formats (cover-verified 2026-12-26): 2009-2020 =
// 36 questions, 5 alternatives; 2022 = 24/4 (reduced booklet);
// 2023+ = 36/4. Subject ranges follow the booklet structure.
const cotucaEntry = (year: number): VestibulinhoManifestEntry => ({
  banca: "cotuca",
  bancaNome: "COTUCA",
  year,
  edition: String(year),
  provaUrl: `https://exame.cotuca.unicamp.br/arquivos/provas_anteriores/Vestibulinho%20${year}.pdf`,
  gabaritoUrl: null,
  gabaritoKind: "combined-quadro",
  alternatives: year <= 2020 ? ABCDE : ABCD,
  expectedQuestions: year === 2022 ? 24 : 36,
  subjectRanges:
    year === 2022
      ? [
          { from: 1, to: 8, materia: "portugues" },
          { from: 9, to: 16, materia: "matematica" },
          { from: 17, to: 24, materia: "ciencias" },
        ]
      : [
          { from: 1, to: 12, materia: "portugues" },
          { from: 13, to: 24, materia: "matematica" },
          { from: 25, to: 36, materia: "ciencias" },
        ],
});

const cotilUploads = "https://www.cotil.unicamp.br/wp-content/uploads/sites/96/2025/11";
const ifscDoc = (slug: string) => `https://www.ifsc.edu.br/documents/d/ingresso/${slug}`;
const IFSC_RANGES = [
  { from: 1, to: 7, materia: "portugues" },
  { from: 8, to: 14, materia: "matematica" },
  { from: 15, to: 21, materia: "historia" },
  { from: 22, to: 28, materia: "ciencias" },
] as const;
const ifscEntry = (
  year: number,
  edition: string,
  provaSlug: string,
  gabaritoSlug: string,
): VestibulinhoManifestEntry => ({
  banca: "ifsc",
  bancaNome: "IFSC",
  year,
  edition,
  provaUrl: ifscDoc(provaSlug),
  gabaritoUrl: ifscDoc(gabaritoSlug),
  gabaritoKind: "separate",
  alternatives: ABCDE,
  expectedQuestions: 28,
  subjectRanges: IFSC_RANGES,
});

/**
 * COTIL current 48-question format (official seleção page, verified
 * 2026-12-24): 12 Língua Portuguesa, 12 Matemática, 8 Ciências da
 * Natureza, 8 História, 8 Geografia, in caderno order. Older
 * editions differ (2023 caderno: 40 questions — Português, Ciências
 * Humanas, Matemática, Ciências), so ranges attach only to the
 * 2024-2026 entries and act as a classifier bonus, not an override.
 */
const COTIL_48_RANGES = [
  { from: 1, to: 12, materia: "portugues" },
  { from: 13, to: 24, materia: "matematica" },
  { from: 25, to: 32, materia: "ciencias" },
  { from: 33, to: 40, materia: "historia" },
  { from: 41, to: 48, materia: "geografia" },
] as const;

/**
 * Exact official URLs verified live 2026-12-23/24. ETEC: every
 * edition the official index (vestibulinho.etec.sp.gov.br/
 * provas-gabaritos, years 2017-2027 excl. 2021) lists — 16
 * cadernos, ids/filenames captured from the index detail pages
 * 2026-12-24, never guessed — plus 2025/2 (verified 2026-12-26:
 * the exam happened 06/07/2025, organized by IDECAN, módulo 01,
 * 50 questions; CPS hosts both PDFs even though the index does
 * not list it). No 2022/1 or 2020/2 exam exists (selection by
 * histórico escolar). 2023/1 is the one format exception: 40
 * questions (cover-verified). COTUCA 2026 is absent from the
 * archive list; COTIL 2021/2022 had no exam.
 */
export const VESTIBULINHO_MANIFEST: readonly VestibulinhoManifestEntry[] = [
  etecEntry(2027, "2027/1", "20271466028", "", {
    prova: "A-CADERNO-VESTIBULINHO-1SEM2027.pdf",
    gabarito: "A-GABARITO-VESTIBULINHO-1SEM2027.pdf",
  }),
  etecEntry(2026, "2026/2", "20262210689", "", {
    prova: "A-CADERNO-VESTIBULINHO-2SEM2026.pdf",
    gabarito: "A-GABARITO-VESTIBULINHO-2SEM2026.pdf",
  }),
  etecEntry(2026, "2026/1", "20261176943", "", {
    prova: "A-CADERNO-VESTIBULINHO-1SEM2026.pdf",
    gabarito: "A-GABARITO-VESTIBULINHO-1SEM2026.pdf",
  }),
  {
    // 2025/2 (IDECAN, módulo 01): exact CPS-hosted URLs verified
    // 2026-12-26; the gabarito also carries módulo 02 keys, so
    // runtime extraction conflict-excludes any number whose two
    // keys disagree (never guesses) — the seed booklet itself was
    // validated against the módulo 01 key editorially.
    banca: "etec",
    bancaNome: "ETEC",
    year: 2025,
    edition: "2025/2",
    provaUrl:
      "https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2025/07/vestibulinho-2025-2sem-prova.pdf",
    gabaritoUrl:
      "https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2025/07/vestibulinho-2025-2sem-gabarito.pdf",
    gabaritoKind: "separate",
    alternatives: ABCDE,
    expectedQuestions: 50,
  },
  etecEntry(2025, "2025/1", "20251468190", ""),
  etecEntry(2024, "2024/2", "20242918930", ""),
  etecEntry(2024, "2024/1", "202423718", ""),
  etecEntry(2023, "2023/2", "202323718", ""),
  etecEntry(2023, "2023/1", "202311698", "", undefined, 40),
  etecEntry(2022, "2022/2", "2022027483", ""),
  etecEntry(2020, "2020/1", "202017430", "_1modulo", {
    prova: "Prova_1modulo.pdf",
    gabarito: "Gabarito_1modulo-retificado.pdf",
  }),
  etecEntry(2019, "2019/2", "201927134", "_1modulo"),
  etecEntry(2019, "2019/1", "201917532", "_1modulo"),
  etecEntry(2018, "2018/2", "201826901", "_1modulo"),
  etecEntry(2018, "2018/1", "201816012", "_1modulo"),
  etecEntry(2017, "2017/2", "201727490", "_1modulo", {
    prova: "Prova_1modulo.pdf",
    gabarito: "Gabarito_1modulo_retificado.pdf",
  }),
  etecEntry(2017, "2017/1", "201718301", "_1modulo"),
  etecCpsEntry(2016, 2),
  etecCpsEntry(2016, 1),
  etecCpsEntry(2015, 2),
  etecCpsEntry(2015, 1),
  etecCpsEntry(2014, 2),
  etecCpsEntry(2014, 1),
  etecCpsEntry(2013, 2),
  etecCpsEntry(2013, 1),
  cotucaEntry(2027),
  cotucaEntry(2025),
  cotucaEntry(2024),
  cotucaEntry(2023),
  cotucaEntry(2022),
  cotucaEntry(2020),
  cotucaEntry(2019),
  cotucaEntry(2018),
  cotucaEntry(2017),
  cotucaEntry(2016),
  cotucaEntry(2015),
  cotucaEntry(2014),
  cotucaEntry(2013),
  cotucaEntry(2012),
  cotucaEntry(2011),
  cotucaEntry(2010),
  cotucaEntry(2009),
  {
    banca: "cotil",
    bancaNome: "COTIL",
    year: 2026,
    edition: "2026",
    provaUrl: `${cotilUploads}/Prova_COTIL2026.pdf`,
    gabaritoUrl:
      "https://www.cotil.unicamp.br/wp-content/uploads/sites/96/2026/04/Prova_Comentada_Processo_Seletivo_2026.pdf",
    gabaritoKind: "comentada",
    alternatives: ABCD,
    expectedQuestions: 48,
    subjectRanges: COTIL_48_RANGES,
  },
  {
    banca: "cotil",
    bancaNome: "COTIL",
    year: 2025,
    edition: "2025",
    provaUrl: `${cotilUploads}/Prova_COTIL2025.pdf`,
    gabaritoUrl: `${cotilUploads}/gabaritoCOTIL2025.pdf`,
    gabaritoKind: "image-only-blocker",
    alternatives: ABCD,
    expectedQuestions: 48,
    subjectRanges: COTIL_48_RANGES,
    blocker:
      "Gabarito COTIL 2025 é PDF só-imagem (sem camada de texto); sem OCR no Expo Go, a edição é pulada em vez de chutar letras",
  },
  {
    banca: "cotil",
    bancaNome: "COTIL",
    year: 2024,
    edition: "2024",
    provaUrl: `${cotilUploads}/Cotil_2024.pdf`,
    gabaritoUrl: `${cotilUploads}/Gabarito_COTIL2024.pdf`,
    gabaritoKind: "image-only-blocker",
    blocker:
      "Gabarito COTIL 2024 é PDF só-imagem (sem camada de texto, verificado 2026-12-24); sem OCR no Expo Go, a edição é pulada em vez de chutar letras",
    alternatives: ABCD,
    expectedQuestions: 48,
    subjectRanges: COTIL_48_RANGES,
  },
  {
    banca: "cotil",
    bancaNome: "COTIL",
    year: 2023,
    edition: "2023",
    provaUrl: `${cotilUploads}/Caderno_questoes_COTIL2023.pdf`,
    gabaritoUrl: `${cotilUploads}/gabarito_COTIL2023.pdf`,
    gabaritoKind: "separate",
    alternatives: ABCD,
    // 2023 caderno instructions: "questões enumeradas de 01 a 40"
    // (verified 2026-12-24) — the 48-question format came later.
    // No subject ranges: old order (Português/Humanas/Matemática/
    // Ciências) is classified by content instead.
    expectedQuestions: 40,
  },
  ...[2019, 2018, 2017, 2016].map((year): VestibulinhoManifestEntry => ({
    banca: "cotil",
    bancaNome: "COTIL",
    year,
    edition: String(year),
    provaUrl: `${cotilUploads}/prova_${year}.pdf`,
    gabaritoUrl: `${cotilUploads}/prova_${year}_com_respostas.pdf`,
    gabaritoKind: "combined-com-respostas",
    // Cover-verified 2026-12-26: 50 questions; only 2016 has
    // 5 alternatives.
    alternatives: year === 2016 ? ABCDE : ABCD,
    expectedQuestions: 50,
  })),
  ifscEntry(
    2027,
    "2027/1",
    "2027-1-ec-int-prova-titular-ifsc",
    "integrado_-_gabarito_definitivo_2027-1_-_prova_titular_-_ifsc_assinado",
  ),
  ifscEntry(
    2026,
    "2026/2",
    "2026-2-ec-int-prova-titular-ifsc",
    "integrado_-_gabarito_definitivo_2026-2_assinado-1-",
  ),
  ifscEntry(
    2026,
    "2026/1",
    "2026-1-ec-int-prova-ifsc",
    "integrado_-_gabarito_definitivo_2026-1_-_prova_titular_-_ifsc_assinado",
  ),
  ifscEntry(
    2025,
    "2025/2",
    "2025-2-ec-int-prova-titular-ifsc",
    "integrado_-_gabarito_definitivo_2025-2_-_prova_titular_-_ifsc_assinado",
  ),
  ifscEntry(
    2025,
    "2025/1",
    "2025-1-ec-int-prova-titular-ifsc",
    "integrado_-_gabarito_definitivo_2025-1_-_prova_titular_-_ifsc_assinado",
  ),
  {
    banca: "faetec",
    bancaNome: "FAETEC",
    year: 2025,
    edition: "2025.1 Edital 4",
    provaUrl: "https://portal.coseac.uff.br/wp-content/uploads/2024/12/PROVA-EDITAL-04_ocit673.pdf",
    gabaritoUrl:
      "https://portal.coseac.uff.br/wp-content/uploads/2024/12/EDITAL-04-GABARITO-DEFINITIVO-APOS-RECURSOS.pdf",
    gabaritoKind: "separate",
    alternatives: ABCD,
    expectedQuestions: 40,
    subjectRanges: PT_MAT_20_20,
  },
  {
    banca: "ifsp",
    bancaNome: "IFSP",
    year: 2027,
    edition: "2027/1",
    provaUrl:
      "https://processoseletivo.ifsp.edu.br/media/public/b/b8a5zzas16ucrbkctvezipuba/ar/are32436kngdi1huzvr3tak76.pdf",
    gabaritoUrl:
      "https://processoseletivo.ifsp.edu.br/media/public/b/b8a5zzas16ucrbkctvezipuba/ap/apgxaboci23gaz65y2el11fzc.pdf",
    gabaritoKind: "separate",
    alternatives: ABCDE,
    expectedQuestions: 30,
    subjectRanges: PT_MAT_15_15,
  },
];

export function vestibulinhoManifestFor(banca: string): VestibulinhoManifestEntry[] {
  return VESTIBULINHO_MANIFEST.filter((entry) => entry.banca === banca);
}

/* Runtime extraction with dedup-before-save accounting ------------------ */

export interface OfficialExtractionReport {
  banca: string;
  edition: string;
  /** Question blocks detected and fingerprinted against the bank. */
  checked: number;
  /** Already in the bank as official (or equal tier): skipped. */
  alreadyPresent: number;
  /** Official copy replaces an unofficial/own/AI banked copy. */
  replacesUnofficial: number;
  /** Newly extractable candidates (save actions). */
  newlyExtractable: number;
  /** Blocks rejected by quality gates, by reason. */
  rejected: Record<string, number>;
  /** Candidates still without a subject label (pack leg skips). */
  unclassified: number;
  annulled: number[];
  /** Typed blocker/failure reason; null on success. */
  blocker: string | null;
}

export interface OfficialExtractionResult {
  report: OfficialExtractionReport;
  /** Candidates to save (new) — dedup already applied. */
  toSave: QuestionCandidate[];
  /** Official candidates replacing banked copies (caller preserves id/history). */
  toReplace: { candidate: QuestionCandidate; existing: DedupQuestionLike }[];
}

export type OfficialPdfFetch = (url: string, signal?: AbortSignal) => Promise<Uint8Array>;

/** Default device fetch: plain https GET of the exact manifest URL. */
export const fetchOfficialPdfBytes: OfficialPdfFetch = async (url, signal) => {
  const response = await fetch(url, signal ? { signal } : undefined);
  if (!response.ok) {
    throw new Error(`official-pdf-http-${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
};

const MAX_OFFICIAL_PDF_BYTES = 20_000_000;

function stripCombinedGabarito(text: string): string {
  // COTUCA quadro: numbers row + letters row near the start. Remove
  // both rows so answers never ride along in question text.
  return text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (/^(\d{1,2}\s+){4,}\d{1,2}$/.test(trimmed)) return false;
      if (/^([A-E]\s+){4,}[A-E]$/.test(trimmed)) return false;
      return true;
    })
    .join("\n");
}

/**
 * Extract one manifest edition at runtime and dedup-check every
 * candidate against the existing bank BEFORE returning anything
 * to save. The caller saves `toSave` and applies `toReplace`
 * through the existing save path (which re-runs dedup as a second
 * guard); already-present official duplicates are never returned.
 */
export async function extractOfficialEdition(
  entry: VestibulinhoManifestEntry,
  existingBank: readonly DedupQuestionLike[],
  options: { fetchPdf?: OfficialPdfFetch; signal?: AbortSignal } = {},
): Promise<OfficialExtractionResult> {
  const report: OfficialExtractionReport = {
    banca: entry.banca,
    edition: entry.edition,
    checked: 0,
    alreadyPresent: 0,
    replacesUnofficial: 0,
    newlyExtractable: 0,
    rejected: {},
    unclassified: 0,
    annulled: [],
    blocker: null,
  };
  const empty = (blocker: string): OfficialExtractionResult => {
    report.blocker = blocker;
    return { report, toSave: [], toReplace: [] };
  };
  if (entry.blocker) return empty(entry.blocker);
  const archive = officialArchiveFor(entry.banca);
  if (!archive) return empty("no-official-archive");
  for (const url of [entry.provaUrl, entry.gabaritoUrl]) {
    if (url && !isAllowlistedPdfUrl(archive, url)) return empty("url-not-allowlisted");
  }
  const fetchPdf = options.fetchPdf ?? fetchOfficialPdfBytes;
  let provaBytes: Uint8Array;
  try {
    provaBytes = await fetchPdf(entry.provaUrl, options.signal);
  } catch (error) {
    return empty(error instanceof Error ? error.message : "prova-fetch-failed");
  }
  if (provaBytes.length > MAX_OFFICIAL_PDF_BYTES) return empty("prova-too-large");
  const prova = extractPdfText(provaBytes);
  if (prova.imageOnly || prova.text.length < 1000) return empty("prova-image-only");

  let gabarito: OfficialGabarito | null = null;
  let provaText = prova.text;
  if (entry.gabaritoKind === "combined-quadro") {
    gabarito = parseCombinedGabaritoQuadro(provaText, entry.expectedQuestions, entry.alternatives);
    provaText = stripCombinedGabarito(provaText);
    if (!gabarito) return empty("combined-gabarito-not-found");
  } else if (entry.gabaritoUrl) {
    let gabaritoBytes: Uint8Array;
    try {
      gabaritoBytes = await fetchPdf(entry.gabaritoUrl, options.signal);
    } catch (error) {
      return empty(error instanceof Error ? error.message : "gabarito-fetch-failed");
    }
    if (gabaritoBytes.length > MAX_OFFICIAL_PDF_BYTES) return empty("gabarito-too-large");
    const gabaritoPdf = extractPdfText(gabaritoBytes);
    if (gabaritoPdf.imageOnly || gabaritoPdf.text.trim().length === 0) {
      return empty("gabarito-image-only");
    }
    if (entry.gabaritoKind === "comentada" || entry.gabaritoKind === "combined-com-respostas") {
      // Comentada/com_respostas: answers are embedded per question
      // ("Resposta: X" / marked alternative). Only explicit answer
      // markers are read; resolutions are never saved.
      gabarito = parseComentadaGabarito(
        gabaritoPdf.text,
        entry.expectedQuestions,
        entry.alternatives,
      );
      if (!gabarito) return empty("comentada-gabarito-not-found");
    } else {
      gabarito = parseOfficialGabarito(
        gabaritoPdf.text,
        entry.expectedQuestions,
        entry.alternatives,
      );
    }
  }
  if (!gabarito) return empty("no-gabarito-source");
  const gabaritoLetters = gabarito.letters.filter((letter) => letter !== null).length;
  if (gabaritoLetters < Math.ceil(entry.expectedQuestions * 0.8)) {
    return empty(`gabarito-incomplete-${gabaritoLetters}/${entry.expectedQuestions}`);
  }
  report.annulled = gabarito.annulled;

  const parsed = parseOfficialExamTextWithReport(provaText, gabarito.letters, {
    banca: entry.banca,
    bancaNome: entry.bancaNome,
    year: entry.year,
    edition: entry.edition,
    sourceUrl: entry.provaUrl,
    alternatives: entry.alternatives,
    expectedQuestions: entry.expectedQuestions,
    ...(entry.subjectRanges ? { subjectRanges: entry.subjectRanges } : {}),
    gabaritoSubjects: gabarito.subjects,
  });
  report.checked = parsed.detected;
  report.rejected = parsed.rejected;
  report.unclassified = parsed.unclassified;

  // Dedup BEFORE save: fingerprint every candidate against the
  // whole existing bank (official + unofficial + own + AI).
  const wrappers: (DedupQuestionLike & { candidate: QuestionCandidate })[] = parsed.candidates.map(
    (candidate) => ({
      prompt: candidate.prompt,
      type: candidate.type,
      payload: candidate.payload,
      source: "imported",
      aiProvider: candidate.providerId,
      provenanceTier: "official" as const,
      banca: candidate.bancaNome ?? null,
      candidate,
    }),
  );
  const plan = planIncomingDedup(wrappers, existingBank);
  const toSave: QuestionCandidate[] = [];
  const toReplace: OfficialExtractionResult["toReplace"] = [];
  for (const action of plan.actions) {
    if (action.kind === "save") toSave.push(action.item.candidate);
    else if (action.kind === "replace") {
      toReplace.push({ candidate: action.item.candidate, existing: action.existing });
    }
  }
  report.alreadyPresent = plan.blocked;
  report.replacesUnofficial = plan.replaced;
  report.newlyExtractable = plan.saved;
  return { report, toSave, toReplace };
}

/**
 * Answer markers inside a prova comentada / com_respostas file.
 * Conservative shapes only: "Questão NN ... Resposta: X",
 * "NN. Resposta X", "Alternativa correta: X" following a numbered
 * header. Returns null unless >=80% of questions resolve — a
 * partial guess is worse than skipping the edition.
 */
export function parseComentadaGabarito(
  text: string,
  expectedQuestions: number,
  alternatives: readonly string[],
): OfficialGabarito | null {
  const letters: (string | null)[] = new Array(expectedQuestions).fill(null);
  const valid = new Set(alternatives.map((letter) => letter.toLowerCase()));
  const blocks = splitOfficialExamBlocks(text, expectedQuestions);
  for (const block of blocks) {
    // Explicit comentada marker first ("ALTERNATIVA CORRETA é D.",
    // letter sometimes on the next line — COTIL 2026); the stem's
    // own "assinale a alternativa correta:" must never match.
    const marker =
      block.text.match(/alternativa\s+correta\s+é\s*\(?([a-eA-E])\)?\b/i) ??
      block.text.match(
        /(?:resposta(?:\s+correta)?|alternativa\s+correta|gabarito)\s*[:\-–]\s*\(?([a-eA-E])\)?\b/i,
      );
    const letter = marker?.[1]?.toLowerCase();
    if (letter && valid.has(letter)) letters[block.numero - 1] = letter;
  }
  const found = letters.filter((letter) => letter !== null).length;
  if (found < Math.ceil(expectedQuestions * 0.8)) return null;
  return { letters, subjects: new Array(expectedQuestions).fill(null), annulled: [] };
}
