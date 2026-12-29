/**
 * Buscar questões A · Pronto p/ você (Gabriel approved A pure,
 * 2026-12-29): pure composition for the ready-made search — the
 * app decides subject/module/destination from what is being
 * studied, presets are one-tap recortes over the existing keyless
 * sources, results arrive pre-marked (new marked, duplicates
 * unmarked) and every state keeps a fixed bar with a way out.
 * No fetching, saving or rendering here; the search engine
 * (7 keyless sources, dedup, provenance) is untouched.
 */
import { normalizeSearchText } from "@study-platform/core";

/** Expanded-bank materia values the manual form already offers. */
export const QUESTION_MATERIAS = [
  "matematica",
  "fisica",
  "quimica",
  "biologia",
  "portugues",
  "literatura",
  "historia",
  "geografia",
  "filosofia",
  "sociologia",
  "ingles",
  "espanhol",
  "artes",
] as const;

export type QuestionMateria = (typeof QUESTION_MATERIAS)[number];

/**
 * Subject name (profile/catalog wording) → expanded-bank materia.
 * Keyword match on the normalized name, most specific first, so
 * "Língua Portuguesa" and "Matemática Financeira" still land.
 * Null when nothing matches — the hero then searches officials
 * without a materia recorte instead of guessing.
 */
const MATERIA_KEYWORDS: { materia: QuestionMateria; keywords: string[] }[] = [
  { materia: "matematica", keywords: ["matematica", "algebra", "geometria", "calculo"] },
  { materia: "fisica", keywords: ["fisica"] },
  { materia: "quimica", keywords: ["quimica"] },
  { materia: "biologia", keywords: ["biologia", "ciencias naturais", "ciencias da natureza"] },
  { materia: "literatura", keywords: ["literatura"] },
  { materia: "portugues", keywords: ["portugues", "lingua portuguesa", "redacao", "gramatica"] },
  { materia: "historia", keywords: ["historia"] },
  { materia: "geografia", keywords: ["geografia"] },
  { materia: "filosofia", keywords: ["filosofia"] },
  { materia: "sociologia", keywords: ["sociologia"] },
  { materia: "ingles", keywords: ["ingles", "english"] },
  { materia: "espanhol", keywords: ["espanhol", "espanol"] },
  { materia: "artes", keywords: ["artes", "arte"] },
];

export function materiaForSubjectName(
  subjectName: string | null | undefined,
): QuestionMateria | null {
  const normalized = normalizeSearchText(subjectName ?? "");
  if (!normalized) return null;
  for (const entry of MATERIA_KEYWORDS) {
    if (entry.keywords.some((keyword) => normalized.includes(keyword))) return entry.materia;
  }
  return null;
}

export interface StudyContext {
  subjectId: string;
  subjectName: string;
  /** Current module (topic) name, when the context has one. */
  moduleName: string | null;
  materia: QuestionMateria | null;
}

/**
 * The ready search the hero promises: official expanded bank,
 * materia of the subject in study, destination = that subject.
 * Without context it is the honest generic (officials, any
 * materia) — never a fabricated module.
 */
export interface ReadySearch {
  source: "expanded-bank";
  materia: string;
  subjectId: string | null;
  destinationName: string | null;
  contextName: string | null;
}

export function readySearch(context: StudyContext | null): ReadySearch {
  if (!context) {
    return {
      source: "expanded-bank",
      materia: "any",
      subjectId: null,
      destinationName: null,
      contextName: null,
    };
  }
  return {
    source: "expanded-bank",
    materia: context.materia ?? "any",
    subjectId: context.subjectId,
    destinationName: context.subjectName,
    contextName: context.moduleName ?? context.subjectName,
  };
}

/* Presets ------------------------------------------------------------ */

export type QuestionPresetId = "enem" | "vestibulares" | "militares-tecnico" | "outra-materia";

export interface BancaNivel {
  code: string;
  nivel: string;
}

/**
 * Banca recorte of a preset, derived from the real banca table
 * (nivel), never a hand-copied list that drifts. ENEM is the
 * INEP source itself (recent year, official) and "outra matéria"
 * opens Ajustar, so both return null here.
 */
export function presetBancas(
  preset: QuestionPresetId,
  bancas: readonly BancaNivel[],
): string[] | null {
  if (preset === "vestibulares") {
    return bancas.filter((banca) => banca.nivel === "vestibular").map((banca) => banca.code);
  }
  if (preset === "militares-tecnico") {
    return bancas
      .filter((banca) => banca.nivel.startsWith("militar") || banca.nivel === "ingresso_tecnico")
      .map((banca) => banca.code);
  }
  return null;
}

/* Result counts ------------------------------------------------------ */

export interface ResultCounts {
  total: number;
  /** Not in the bank yet (pre-marked). */
  fresh: number;
  /** Already in the bank (unmarked, sealed "já tem"). */
  owned: number;
  selected: number;
}

export function resultCounts(
  total: number,
  duplicates: ReadonlySet<number>,
  selected: ReadonlySet<number>,
): ResultCounts {
  const owned = [...duplicates].filter((index) => index >= 0 && index < total).length;
  return { total, fresh: Math.max(0, total - owned), owned, selected: selected.size };
}

/** Counts of the not-yet-rendered tail ("Mais 7 questões · 6 novas · 1 já tem"). */
export function hiddenCounts(
  total: number,
  visible: number,
  duplicates: ReadonlySet<number>,
): { hidden: number; fresh: number; owned: number } {
  const hidden = Math.max(0, total - visible);
  let owned = 0;
  for (let index = visible; index < total; index += 1) {
    if (duplicates.has(index)) owned += 1;
  }
  return { hidden, fresh: hidden - owned, owned };
}

/* Loosen filters (no dead end on empty) ------------------------------ */

export interface SearchFilters {
  banca: string;
  presetBancas: readonly string[] | null;
  materia: string;
  expandedYear: string;
  difficulty: string;
  keyword: string;
}

/**
 * One-tap "afrouxar": any banca/year/difficulty, keyword dropped,
 * materia kept (it is the point of the search). Returns null when
 * there is nothing left to loosen, so the UI offers retry/adjust
 * instead of a button that changes nothing.
 */
export function loosenedFilters(filters: SearchFilters): SearchFilters | null {
  const loosened: SearchFilters = {
    banca: "any",
    presetBancas: null,
    materia: filters.materia,
    expandedYear: "any",
    difficulty: "any",
    keyword: "",
  };
  const changed =
    loosened.banca !== filters.banca ||
    loosened.presetBancas !== filters.presetBancas ||
    loosened.expandedYear !== filters.expandedYear ||
    loosened.difficulty !== filters.difficulty ||
    loosened.keyword !== filters.keyword.trim();
  return changed ? loosened : null;
}

/* Fixed bar ---------------------------------------------------------- */

export type QuestionBarKind =
  "ready" | "searching" | "results" | "saved" | "empty" | "error" | "offline";

/**
 * The bar exists in every state (sketch A common rule) and always
 * carries the next useful action; offline/error never strand the
 * student, they point at the embedded bank / retry.
 */
export function questionBarKind(input: {
  busy: boolean;
  offline: boolean;
  hasError: boolean;
  candidates: number | null;
  savedCount: number | null;
}): QuestionBarKind {
  if (input.busy) return "searching";
  if (input.savedCount !== null && input.savedCount > 0) return "saved";
  if (input.candidates !== null && input.candidates > 0) return "results";
  if (input.offline) return "offline";
  if (input.hasError) return "error";
  if (input.candidates !== null) return "empty";
  return "ready";
}

/* Destination -------------------------------------------------------- */

/**
 * Destination is inferred and said out loud (hero + bar), never a
 * third decision: the chosen profile subject wins, then the
 * free-text name, then the search's own materia/source label.
 */
export function inferredDestination(input: {
  subjectName: string | null | undefined;
  freeTextName: string;
  fallbackName: string;
}): string {
  return input.subjectName?.trim() || input.freeTextName.trim() || input.fallbackName;
}
