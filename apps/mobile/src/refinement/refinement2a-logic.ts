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
const commentaryCache = new WeakMap<object, boolean>();

export function hasCommentary(
  question: Pick<Question, "explanation"> & { id?: string },
  cachedCommentaryIds?: ReadonlySet<string>,
): boolean {
  let base = commentaryCache.get(question);
  if (base === undefined) {
    base = commentaryText(question) !== null;
    commentaryCache.set(question, base);
  }
  if (base) return true;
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
/**
 * Canonical banca display name: local extraction saved long forms
 * ("Vestibulinho ETEC (Centro Paula Souza)", "COTIL - Colégio
 * Técnico de Campinas") while the seed carries short names, so the
 * filter sheet listed the same banca twice with split counts.
 */
const canonicalBancaCache = new Map<string, string | null>();

export function canonicalBancaName(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  // Perf: filter predicates call this per question over the 18k
  // seed pool; banca names repeat, so memoize by raw string.
  const cached = canonicalBancaCache.get(raw);
  if (cached !== undefined) return cached;
  const result = canonicalBancaNameUncached(raw);
  canonicalBancaCache.set(raw, result);
  return result;
}

function canonicalBancaNameUncached(raw: string): string | null {
  const normalized = normalizeSearchText(raw);
  const aliases: [RegExp, string][] = [
    [/\bcotil\b/, "COTIL"],
    [/\bcotuca\b/, "COTUCA"],
    [/\betec\b|centro paula souza/, "ETEC"],
    [/\bcefet[ -]?mg\b/, "CEFET-MG"],
    [/\bpedro ii\b|colegio pedro/, "Pedro II"],
    [/\bepcar\b|cpcar/, "EPCAR"],
    [/\bfaetec\b/, "FAETEC"],
    [/\bifsp\b/, "IFSP"],
    [/\bifsc\b/, "IFSC"],
    [/\bifes\b/, "IFES"],
    [/\benem\b/, "ENEM"],
    [/\bfuvest\b/, "FUVEST"],
    [/\bunicamp\b/, "UNICAMP"],
    [/\bunesp\b/, "UNESP"],
    [/\buerj\b/, "UERJ"],
    [/\boab\b/, "OAB"],
    [/\bposcomp\b/, "POSCOMP"],
  ];
  for (const [pattern, name] of aliases) {
    if (pattern.test(normalized)) return name;
  }
  return raw
    .replace(/^vestibulinho\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

const metadataCache = new WeakMap<Question, QuestionMetadata>();
/**
 * Normalized-prompt search haystacks, bounded by total chars.
 * An unbounded per-question cache retained a second copy of
 * every stem (~10M chars at 22k seed rows) for the app run and
 * helped OOM-crash Expo Go (2026-12-26); eviction only costs a
 * re-normalize on the next search pass.
 */
const PROMPT_HAYSTACK_CACHE_MAX_CHARS = 2_000_000;
const promptHaystackCache = new Map<Question, string>();
let promptHaystackCacheChars = 0;

function promptHaystack(question: Question): string {
  const cached = promptHaystackCache.get(question);
  if (cached !== undefined) return cached;
  const haystack = normalizeSearchText(question.prompt);
  promptHaystackCache.set(question, haystack);
  promptHaystackCacheChars += haystack.length;
  while (promptHaystackCacheChars > PROMPT_HAYSTACK_CACHE_MAX_CHARS) {
    const oldest = promptHaystackCache.keys().next().value as Question | undefined;
    if (!oldest) break;
    promptHaystackCacheChars -= promptHaystackCache.get(oldest)?.length ?? 0;
    promptHaystackCache.delete(oldest);
  }
  return haystack;
}

export function questionMetadata(question: Question): QuestionMetadata {
  const cached = metadataCache.get(question);
  if (cached) return cached;
  const metadata = questionMetadataUncached(question);
  metadataCache.set(question, metadata);
  return metadata;
}

function questionMetadataUncached(question: Question): QuestionMetadata {
  let banca = canonicalBancaName(question.banca);
  let examYear = question.examYear;
  if ((banca === null || examYear === null) && question.aiProvider === "expanded-bank") {
    const firstLine = question.explanation?.split("\n").find((line) => line.includes(" · "));
    const label = firstLine?.split(" · ")[0]?.trim() ?? "";
    const match = label.match(/^(.+?)\s+(\d{4})$/);
    if (match) {
      banca = banca ?? canonicalBancaName(match[1]);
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
    const haystack = promptHaystack(q);
    return terms.every((term) => haystack.includes(term));
  });
  add("subjectId", filters.subjectId !== null, (q) => q.subjectId === filters.subjectId);
  add("topicId", filters.topicId !== null, (q) => q.topicId === filters.topicId);
  add("difficulty", filters.difficulty !== null, (q) => q.difficulty === filters.difficulty);
  add("type", filters.type !== null, (q) => q.type === filters.type);
  const targetBanca = canonicalBancaName(filters.banca);
  add("banca", filters.banca !== null, (q) => questionMetadata(q).banca === targetBanca);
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

export interface FilterValueCount {
  value: string;
  count: number;
}

export interface FacetedFilterCounts {
  subjects: FilterValueCount[];
  topics: FilterValueCount[];
  difficulties: FilterValueCount[];
  types: FilterValueCount[];
  bancas: FilterValueCount[];
  provenanceTiers: FilterValueCount[];
  years: FilterValueCount[];
  orgaos: FilterValueCount[];
  cargos: FilterValueCount[];
  areas: FilterValueCount[];
  states: FilterValueCount[];
  commentary: FilterValueCount[];
  tags: FilterValueCount[];
  bookmarked: number;
}

/**
 * Faceted per-value counts for the filter sheet, in ONE pass
 * (perf, Gabriel 2026-12-24): the old implementation ran a full
 * filterBankQuestions scan per facet value (~50-100 scans of the
 * 18k seed pool every time the sheet opened or a chip changed).
 * Semantics preserved exactly: the count for a value is the pool
 * matching every other active filter with that facet replaced by
 * the value (subject also clears topic, as the sheet does).
 */
export function facetedFilterCounts(input: {
  questions: readonly Question[];
  attempts: readonly Attempt[];
  tagAssignments: readonly TagAssignment[];
  filters: BankFilters;
  cachedCommentaryIds?: ReadonlySet<string>;
}): FacetedFilterCounts {
  const { questions, attempts, tagAssignments, filters, cachedCommentaryIds } = input;
  const predicates = activePredicates(filters, attempts, tagAssignments, cachedCommentaryIds);
  const states = attemptStatesByQuestion(attempts);
  const tagsByQuestion = new Map<string, string[]>();
  const tagIds: string[] = [];
  const seenTagIds = new Set<string>();
  for (const entry of tagAssignments) {
    if (entry.entityType !== "question" || entry.deletedAt !== null) continue;
    if (!seenTagIds.has(entry.tagId)) {
      seenTagIds.add(entry.tagId);
      tagIds.push(entry.tagId);
    }
    const list = tagsByQuestion.get(entry.entityId);
    if (list) {
      if (!list.includes(entry.tagId)) list.push(entry.tagId);
    } else tagsByQuestion.set(entry.entityId, [entry.tagId]);
  }
  const options = bankFilterOptions(questions);
  const subjectIds: string[] = [];
  const seenSubjects = new Set<string>();
  const types: string[] = [];
  const seenTypes = new Set<string>();
  for (const question of questions) {
    if (!seenSubjects.has(question.subjectId)) {
      seenSubjects.add(question.subjectId);
      subjectIds.push(question.subjectId);
    }
    if (!seenTypes.has(question.type)) {
      seenTypes.add(question.type);
      types.push(question.type);
    }
  }
  const counters = {
    subjects: new Map<string, number>(),
    topics: new Map<string, number>(),
    difficulties: new Map<string, number>(),
    types: new Map<string, number>(),
    bancas: new Map<string, number>(),
    provenanceTiers: new Map<string, number>(),
    years: new Map<string, number>(),
    orgaos: new Map<string, number>(),
    cargos: new Map<string, number>(),
    areas: new Map<string, number>(),
    states: new Map<string, number>(),
    commentary: new Map<string, number>(),
    tags: new Map<string, number>(),
  };
  const bump = (map: Map<string, number>, value: string | null) => {
    if (value !== null) map.set(value, (map.get(value) ?? 0) + 1);
  };
  let bookmarked = 0;
  for (const question of questions) {
    const failed = new Set<BankFilterKey>();
    for (const predicate of predicates) {
      if (!predicate.test(question)) failed.add(predicate.key);
    }
    const passesExcept = (...keys: BankFilterKey[]) => {
      for (const key of failed) if (!keys.includes(key)) return false;
      return true;
    };
    const meta = questionMetadata(question);
    if (passesExcept("subjectId", "topicId")) bump(counters.subjects, question.subjectId);
    if (passesExcept("topicId")) bump(counters.topics, question.topicId);
    if (passesExcept("difficulty")) bump(counters.difficulties, question.difficulty);
    if (passesExcept("type")) bump(counters.types, question.type);
    if (passesExcept("banca")) bump(counters.bancas, meta.banca);
    if (passesExcept("provenanceTier")) {
      bump(counters.provenanceTiers, questionProvenanceTier(question));
    }
    if (passesExcept("examYear")) {
      bump(counters.years, meta.examYear === null ? null : String(meta.examYear));
    }
    if (passesExcept("orgao")) bump(counters.orgaos, meta.orgao);
    if (passesExcept("cargo")) bump(counters.cargos, meta.cargo);
    if (passesExcept("area")) bump(counters.areas, meta.area);
    if (passesExcept("state")) {
      const state = states.get(question.id);
      bump(counters.states, state?.answered ? "answered" : "unanswered");
      if (state?.wrong) bump(counters.states, "wrong");
    }
    if (passesExcept("commentary")) {
      bump(counters.commentary, hasCommentary(question, cachedCommentaryIds) ? "with" : "without");
    }
    if (passesExcept("tagId")) {
      for (const tagId of tagsByQuestion.get(question.id) ?? []) bump(counters.tags, tagId);
    }
    if (question.bookmarked && passesExcept("bookmarkedOnly")) bookmarked += 1;
  }
  const values = (list: readonly string[], map: Map<string, number>): FilterValueCount[] =>
    list.map((value) => ({ value, count: map.get(value) ?? 0 }));
  return {
    subjects: values(subjectIds, counters.subjects),
    topics: [...counters.topics.entries()].map(([value, count]) => ({ value, count })),
    difficulties: values(["easy", "medium", "hard"], counters.difficulties),
    types: values(types, counters.types),
    bancas: values(options.bancas, counters.bancas),
    provenanceTiers: values(["official", "unofficial", "own", "ai"], counters.provenanceTiers),
    years: values(options.examYears.map(String), counters.years),
    orgaos: values(options.orgaos, counters.orgaos),
    cargos: values(options.cargos, counters.cargos),
    areas: values(options.areas, counters.areas),
    states: values(["answered", "unanswered", "wrong"], counters.states),
    commentary: values(["with", "without"], counters.commentary),
    tags: values(tagIds, counters.tags),
    bookmarked,
  };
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
