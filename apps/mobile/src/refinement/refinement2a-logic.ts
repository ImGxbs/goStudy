/**
 * Refinement 2 Slice A pure logic (R2.10/R2.12/R2.14/R2.18):
 * provenance-preserving edits, commentary detection, Gran-style
 * bank filters with empty-state diagnosis, and tag input parsing.
 * Free of Expo/SQLite/React imports so it is unit-testable.
 */
import {
  isOfficialQuestion,
  normalizeSearchText,
  questionProvenanceTier,
  type Attempt,
  type Difficulty,
  type ProvenanceTier,
  type Question,
  type QuestionType,
  type TagAssignment,
} from "@study-platform/core";

/* ------------------------------------------------------------------ */
/* R2.10 provenance-preserving edit                                     */
/* ------------------------------------------------------------------ */

/**
 * The provenance block saved with imported questions: the trailing
 * attribution line ("FUVEST 2023 · Banco de Questões (bsvaz) · …"),
 * an optional "Fonte: <url>" line and the "ref:<externalId>" dedup
 * line (see discovery-logic candidateProvenanceLines). Returns the
 * block verbatim, or null when the explanation carries none.
 */
export function provenanceBlock(explanation: string | null): string | null {
  if (!explanation) return null;
  const lines = explanation.split("\n");
  const refIndex = lines.findIndex((line) => /^ref:.+/.test(line.trim()));
  if (refIndex === -1) return null;
  let start = refIndex;
  // Walk back over the Fonte line and the attribution line.
  if (start > 0 && /^Fonte:/.test(lines[start - 1]?.trim() ?? "")) start -= 1;
  if (start > 0 && (lines[start - 1] ?? "").includes(" · ")) start -= 1;
  const block = lines
    .slice(start, refIndex + 1)
    .join("\n")
    .trim();
  return block.length > 0 ? block : null;
}

/** Explanation text with the provenance block removed (commentary). */
export function commentaryText(question: Pick<Question, "explanation">): string | null {
  if (!question.explanation) return null;
  const block = provenanceBlock(question.explanation);
  const text = (block ? question.explanation.replace(block, "") : question.explanation).trim();
  return text.length > 0 ? text : null;
}

/**
 * R2.14 "has commentary": a real explanation beyond the provenance/
 * attribution lines. R2.13 widens this with cached AI tutor
 * explanations: callers that loaded the AI cache pass the ids that
 * have cached commentary (`commentaryQuestionIds` in
 * refinement2b-logic) and those questions count too. Nothing here
 * fabricates commentary.
 */
export function hasCommentary(
  question: Pick<Question, "explanation"> & { id?: string },
  cachedCommentaryIds?: ReadonlySet<string>,
): boolean {
  if (commentaryText(question) !== null) return true;
  return Boolean(question.id && cachedCommentaryIds?.has(question.id));
}

/**
 * Explanation to store after an edit. For official questions the
 * original provenance block is re-appended when the edited text no
 * longer contains it, so attribution, source URL and the dedup ref
 * can never be edited away (R2.10). Non-official questions keep the
 * edited text as-is.
 */
export function editedExplanation(
  original: Pick<Question, "source" | "aiProvider" | "explanation">,
  edited: string,
): string | null {
  const text = edited.trim();
  if (!isOfficialQuestion(original)) return text || null;
  const block = provenanceBlock(original.explanation);
  if (!block) return text || null;
  if (text.includes(block)) return text;
  return text ? `${text}\n\n${block}` : block;
}

/* ------------------------------------------------------------------ */
/* R2.14 metadata (structured fields + legacy attribution fallback)    */
/* ------------------------------------------------------------------ */

export interface QuestionMetadata {
  banca: string | null;
  examYear: number | null;
  orgao: string | null;
  cargo: string | null;
  area: string | null;
}

/**
 * Effective exam metadata: structured fields when present, else the
 * banca/year parsed from a legacy expanded-bank attribution line
 * ("FUVEST 2023 · …") so questions saved before v6 still filter.
 * Órgão/cargo/área are never guessed — null unless declared.
 */
export function questionMetadata(question: Question): QuestionMetadata {
  let banca = question.banca;
  let examYear = question.examYear;
  if ((banca === null || examYear === null) && question.aiProvider === "expanded-bank") {
    const firstLine = question.explanation?.split("\n").find((line) => line.includes(" · "));
    const label = firstLine?.split(" · ")[0]?.trim() ?? "";
    const match = label.match(/^(.+?)\s+(\d{4})$/);
    if (match) {
      banca = banca ?? match[1]?.trim() ?? null;
      examYear = examYear ?? Number(match[2]);
    }
  }
  if (banca === null && question.aiProvider === "enem") banca = "ENEM";
  return { banca, examYear, orgao: question.orgao, cargo: question.cargo, area: question.area };
}

/* ------------------------------------------------------------------ */
/* R2.14 Gran-style bank filters                                       */
/* ------------------------------------------------------------------ */

export type BankStateFilter = "any" | "answered" | "unanswered" | "wrong";
/** Official vs unofficial-bank vs own vs AI (Gabriel, 2026-12-23). */
export type BankProvenanceFilter = ProvenanceTier;
export type CommentaryFilter = "any" | "with" | "without";

export interface BankFilters {
  search: string;
  subjectId: string | null;
  topicId: string | null;
  difficulty: Difficulty | null;
  type: QuestionType | null;
  banca: string | null;
  provenanceTier: BankProvenanceFilter | null;
  examYear: number | null;
  orgao: string | null;
  cargo: string | null;
  area: string | null;
  state: BankStateFilter;
  bookmarkedOnly: boolean;
  commentary: CommentaryFilter;
  tagId: string | null;
}

export const EMPTY_BANK_FILTERS: BankFilters = {
  search: "",
  subjectId: null,
  topicId: null,
  difficulty: null,
  type: null,
  banca: null,
  provenanceTier: null,
  examYear: null,
  orgao: null,
  cargo: null,
  area: null,
  state: "any",
  bookmarkedOnly: false,
  commentary: "any",
  tagId: null,
};

export type BankFilterKey = keyof BankFilters;

/** Per-question attempt state derived from history (never stored). */
export interface QuestionAttemptState {
  answered: boolean;
  /** At least one graded wrong attempt (ever). */
  wrong: boolean;
}

export function attemptStatesByQuestion(
  attempts: readonly Attempt[],
): Map<string, QuestionAttemptState> {
  const states = new Map<string, QuestionAttemptState>();
  for (const attempt of attempts) {
    if (attempt.deletedAt) continue;
    const state = states.get(attempt.questionId) ?? { answered: false, wrong: false };
    state.answered = true;
    if (attempt.isCorrect === false) state.wrong = true;
    states.set(attempt.questionId, state);
  }
  return states;
}

/** Live entity ids carrying a tag (R2.18), for one entity type. */
export function taggedEntityIds(
  assignments: readonly TagAssignment[],
  entityType: "question" | "flashcard",
  tagId: string,
): Set<string> {
  const ids = new Set<string>();
  for (const assignment of assignments) {
    if (
      assignment.entityType === entityType &&
      assignment.tagId === tagId &&
      assignment.deletedAt === null
    ) {
      ids.add(assignment.entityId);
    }
  }
  return ids;
}

type Predicate = (question: Question) => boolean;

/**
 * Active filter predicates in a stable order. The order doubles as
 * the empty-state diagnosis order: the first predicate that narrows
 * the set to zero is the filter that emptied the results.
 */
function activePredicates(
  filters: BankFilters,
  attempts: readonly Attempt[],
  assignments: readonly TagAssignment[],
  cachedCommentaryIds?: ReadonlySet<string>,
): { key: BankFilterKey; test: Predicate }[] {
  const states = attemptStatesByQuestion(attempts);
  const tagged = filters.tagId ? taggedEntityIds(assignments, "question", filters.tagId) : null;
  const terms = normalizeSearchText(filters.search).split(" ").filter(Boolean);
  const predicates: { key: BankFilterKey; test: Predicate }[] = [];
  const add = (key: BankFilterKey, active: boolean, test: Predicate) => {
    if (active) predicates.push({ key, test });
  };
  add("search", terms.length > 0, (q) => {
    const haystack = normalizeSearchText(q.prompt);
    return terms.every((term) => haystack.includes(term));
  });
  add("subjectId", filters.subjectId !== null, (q) => q.subjectId === filters.subjectId);
  add("topicId", filters.topicId !== null, (q) => q.topicId === filters.topicId);
  add("difficulty", filters.difficulty !== null, (q) => q.difficulty === filters.difficulty);
  add("type", filters.type !== null, (q) => q.type === filters.type);
  add("banca", filters.banca !== null, (q) => questionMetadata(q).banca === filters.banca);
  add(
    "provenanceTier",
    (filters.provenanceTier ?? null) !== null,
    (q) => questionProvenanceTier(q) === filters.provenanceTier,
  );
  add(
    "examYear",
    filters.examYear !== null,
    (q) => questionMetadata(q).examYear === filters.examYear,
  );
  add("orgao", filters.orgao !== null, (q) => questionMetadata(q).orgao === filters.orgao);
  add("cargo", filters.cargo !== null, (q) => questionMetadata(q).cargo === filters.cargo);
  add("area", filters.area !== null, (q) => questionMetadata(q).area === filters.area);
  add("state", filters.state !== "any", (q) => {
    const state = states.get(q.id);
    if (filters.state === "answered") return state?.answered === true;
    if (filters.state === "unanswered") return !state?.answered;
    return state?.wrong === true; // "wrong"
  });
  add("bookmarkedOnly", filters.bookmarkedOnly, (q) => q.bookmarked);
  add("commentary", filters.commentary !== "any", (q) =>
    filters.commentary === "with"
      ? hasCommentary(q, cachedCommentaryIds)
      : !hasCommentary(q, cachedCommentaryIds),
  );
  add("tagId", tagged !== null, (q) => tagged?.has(q.id) === true);
  return predicates;
}

/** Questions matching every active filter (combined AND semantics). */
export function filterBankQuestions(
  questions: readonly Question[],
  attempts: readonly Attempt[],
  assignments: readonly TagAssignment[],
  filters: BankFilters,
  cachedCommentaryIds?: ReadonlySet<string>,
): Question[] {
  const predicates = activePredicates(filters, attempts, assignments, cachedCommentaryIds);
  return questions.filter((question) => predicates.every((p) => p.test(question)));
}

export interface EmptyBankDiagnosis {
  /** Filter that first narrowed results to zero; null if bank itself is empty. */
  culprit: BankFilterKey | null;
  /** Every active filter key, in diagnosis order. */
  active: BankFilterKey[];
}

/**
 * Explain an empty result: apply active filters one by one and name
 * the first that emptied the set, so the UI can say exactly which
 * filter to relax instead of a generic "no results".
 */
export function diagnoseEmptyBank(
  questions: readonly Question[],
  attempts: readonly Attempt[],
  assignments: readonly TagAssignment[],
  filters: BankFilters,
  cachedCommentaryIds?: ReadonlySet<string>,
): EmptyBankDiagnosis {
  const predicates = activePredicates(filters, attempts, assignments, cachedCommentaryIds);
  const active = predicates.map((p) => p.key);
  if (questions.length === 0) return { culprit: null, active };
  let remaining = [...questions];
  for (const predicate of predicates) {
    remaining = remaining.filter(predicate.test);
    if (remaining.length === 0) return { culprit: predicate.key, active };
  }
  return { culprit: null, active };
}

export interface BankFilterOptions {
  bancas: string[];
  examYears: number[];
  orgaos: string[];
  cargos: string[];
  areas: string[];
}

/**
 * Filter options actually present in the local bank. Órgão/cargo/
 * área lists stay empty (and their filter rows hidden) until a
 * source declares that metadata — never invented options.
 */
export function bankFilterOptions(questions: readonly Question[]): BankFilterOptions {
  const bancas = new Set<string>();
  const years = new Set<number>();
  const orgaos = new Set<string>();
  const cargos = new Set<string>();
  const areas = new Set<string>();
  for (const question of questions) {
    const meta = questionMetadata(question);
    if (meta.banca) bancas.add(meta.banca);
    if (meta.examYear !== null) years.add(meta.examYear);
    if (meta.orgao) orgaos.add(meta.orgao);
    if (meta.cargo) cargos.add(meta.cargo);
    if (meta.area) areas.add(meta.area);
  }
  const sorted = (values: Set<string>) => [...values].sort((a, b) => a.localeCompare(b));
  return {
    bancas: sorted(bancas),
    examYears: [...years].sort((a, b) => b - a),
    orgaos: sorted(orgaos),
    cargos: sorted(cargos),
    areas: sorted(areas),
  };
}

/* ------------------------------------------------------------------ */
/* R2.18 tag input                                                     */
/* ------------------------------------------------------------------ */

/**
 * Parse a comma-separated tag input into clean names: trimmed,
 * empties dropped, duplicates removed diacritics-insensitively
 * ("Funções" ≡ "funcoes"), capped so one paste cannot flood tags.
 */
export function parseTagInput(raw: string, max = 12): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const part of raw.split(",")) {
    const name = part.trim().slice(0, 80);
    if (!name) continue;
    const key = normalizeSearchText(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length >= max) break;
  }
  return names;
}
