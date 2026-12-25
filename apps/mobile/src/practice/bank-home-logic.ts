/**
 * Combined question-bank home (Gabriel, 2026-12-22): "Mas e as
 * coisas que o usuário está estudando? Será que é possível unir as
 * melhores coisas das 3 opções".
 *
 * Pure composition logic for the redesigned bank surface:
 * - A (presets-first): hero scoped to what the student is studying
 *   right now + one-tap intent presets;
 * - B (by subject): subjects in progress first, with x/y progress;
 * - C (search-first): promoted chips + result counts, all 14 filter
 *   dimensions preserved in one sheet with per-value counts.
 *
 * Free of Expo/SQLite/React imports so it is unit-testable. The
 * screen feeds it real data (continue-watching entry, goal track,
 * lessons progress, questions, attempts) and owns rendering.
 * Answers are never part of any summary produced here.
 */
import type { Attempt, Question, Subject, TagAssignment, Topic } from "@study-platform/core";

import {
  attemptStatesByQuestion,
  EMPTY_BANK_FILTERS,
  facetedFilterCounts,
  filterBankQuestions,
  questionMetadata,
  type BankFilters,
  type FacetedFilterCounts,
} from "../refinement/refinement2a-logic";

/** Default session length for hero/preset starts (5/10/20 choice). */
export const BANK_SESSION_SIZES = [5, 10, 20] as const;
export const BANK_DEFAULT_SESSION_SIZE = 10;

/* Goal track -> banca -------------------------------------------------- */

/**
 * Banca a goal track implies, when the track IS an exam. Only
 * tracks with one obvious banca map; generic tracks (vestibulares,
 * concursos, ensino médio/fundamental) return null so the preset
 * simply does not appear — never a guessed banca.
 */
const TRACK_BANCAS: Readonly<Record<string, string>> = {
  enem: "ENEM",
  "vestibulinho-etec": "ETEC",
  "vestibulinho-cotuca": "COTUCA",
  "vestibulinho-cotil": "COTIL",
  "vestibulinho-ifsp": "IFES",
  "vestibulinho-pedro-ii": "Pedro II",
  "vestibulinho-epcar": "EPCAR",
};

export function bancaForTrack(trackId: string | null | undefined): string | null {
  if (!trackId) return null;
  return TRACK_BANCAS[trackId] ?? null;
}

/* Studying context (hero) ---------------------------------------------- */

export interface StudyingContext {
  subjectId: string;
  subjectName: string;
  /** Current module (root topic) name/id, when known. */
  topicId: string | null;
  topicName: string | null;
  /** Current lesson title, when a next lesson exists. */
  lessonTitle: string | null;
  /** Lessons watched / total in the subject line (x/y). */
  lessonsWatched: number;
  lessonsTotal: number;
  /** 0..1 watched fraction; 0 when no lessons assembled yet. */
  fraction: number;
  /** Questions in scope (module first, subject fallback). */
  questionCount: number;
  /** Unanswered questions in scope — the hero session pool. */
  unansweredCount: number;
  /** True when scope fell back from module to whole subject. */
  subjectScope: boolean;
}

export interface StudyingInput {
  /** Continue-watching subject/topic/lesson, when any. */
  current: {
    subjectId: string;
    topicId: string | null;
    lessonTitle: string | null;
    lessonsWatched: number;
    lessonsTotal: number;
  } | null;
  subjects: readonly Subject[];
  topics: readonly Topic[];
  questions: readonly Question[];
  attempts: readonly Attempt[];
}

/**
 * What the student is studying, for the hero. Priority: the
 * continue-watching subject/module; else the subject with the most
 * recent attempt activity; else the first subject with questions;
 * else the first subject. Null only when there are no subjects at
 * all (the screen then prompts for a goal — never an empty hero).
 */
export function studyingContext(input: StudyingInput): StudyingContext | null {
  const { subjects, topics, questions, attempts } = input;
  if (subjects.length === 0) return null;
  const states = attemptStatesByQuestion(attempts);

  let subject: Subject | undefined;
  let topicId: string | null = null;
  let lessonTitle: string | null = null;
  let lessonsWatched = 0;
  let lessonsTotal = 0;

  if (input.current) {
    subject = subjects.find((entry) => entry.id === input.current?.subjectId);
    if (subject) {
      topicId = input.current.topicId;
      lessonTitle = input.current.lessonTitle;
      lessonsWatched = input.current.lessonsWatched;
      lessonsTotal = input.current.lessonsTotal;
    }
  }
  if (!subject) {
    // Most recent attempt activity decides "what I'm studying".
    const questionSubject = new Map(questions.map((q) => [q.id, q.subjectId]));
    const latestBySubject = new Map<string, string>();
    for (const attempt of attempts) {
      if (attempt.deletedAt) continue;
      const subjectId = questionSubject.get(attempt.questionId);
      if (!subjectId) continue;
      const stamp = attempt.answeredAt ?? "";
      if (stamp > (latestBySubject.get(subjectId) ?? "")) {
        latestBySubject.set(subjectId, stamp);
      }
    }
    const activeId = [...latestBySubject.entries()].sort((a, b) =>
      b[1].localeCompare(a[1]),
    )[0]?.[0];
    subject =
      subjects.find((entry) => entry.id === activeId) ??
      subjects.find((entry) => questions.some((q) => q.subjectId === entry.id)) ??
      subjects[0];
  }
  if (!subject) return null;

  const topic = topicId ? (topics.find((entry) => entry.id === topicId) ?? null) : null;
  const inModule = topic
    ? questions.filter((q) => q.subjectId === subject.id && q.topicId === topic.id)
    : [];
  const inSubject = questions.filter((q) => q.subjectId === subject.id);
  const scoped = inModule.length > 0 ? inModule : inSubject;
  return {
    subjectId: subject.id,
    subjectName: subject.name,
    topicId: inModule.length > 0 ? (topic?.id ?? null) : null,
    topicName: topic?.name ?? null,
    lessonTitle,
    lessonsWatched,
    lessonsTotal,
    fraction: lessonsTotal > 0 ? lessonsWatched / lessonsTotal : 0,
    questionCount: scoped.length,
    unansweredCount: scoped.filter((q) => !states.get(q.id)?.answered).length,
    subjectScope: inModule.length === 0,
  };
}

/* Presets --------------------------------------------------------------- */

export type BankPresetId = "module" | "errors" | "favorites" | "banca";

export interface BankPreset {
  id: BankPresetId;
  /** Filters the preset applies (search always cleared). */
  filters: BankFilters;
  /** Questions the preset would draw from right now. */
  count: number;
}

/**
 * One-tap intent presets with live counts. A preset with zero
 * questions is still returned (the screen renders it disabled with
 * its count, so the student learns where errors/favorites live) —
 * except banca, which only exists when the goal implies one.
 */
export function bankPresets(input: {
  context: StudyingContext | null;
  banca: string | null;
  questions: readonly Question[];
  attempts: readonly Attempt[];
  tagAssignments: readonly TagAssignment[];
}): BankPreset[] {
  const count = (filters: BankFilters) =>
    filterBankQuestions(input.questions, input.attempts, input.tagAssignments, filters).length;
  const presets: BankPreset[] = [
    {
      id: "module",
      filters: {
        ...EMPTY_BANK_FILTERS,
        subjectId: input.context?.subjectId ?? null,
        topicId: input.context?.topicId ?? null,
        state: "unanswered",
      },
      count: 0,
    },
    {
      id: "errors",
      filters: { ...EMPTY_BANK_FILTERS, state: "wrong" },
      count: 0,
    },
    {
      id: "favorites",
      filters: { ...EMPTY_BANK_FILTERS, bookmarkedOnly: true },
      count: 0,
    },
  ];
  if (input.banca) {
    presets.push({
      id: "banca",
      filters: { ...EMPTY_BANK_FILTERS, banca: input.banca, state: "unanswered" },
      count: 0,
    });
  }
  for (const preset of presets) preset.count = count(preset.filters);
  // Module preset with no unanswered left falls back to the whole
  // module/subject so Começar never dead-ends on a finished pool.
  const modulePreset = presets[0];
  if (modulePreset && modulePreset.count === 0 && input.context) {
    modulePreset.filters = { ...modulePreset.filters, state: "any" };
    modulePreset.count = count(modulePreset.filters);
  }
  return presets;
}

/* Subjects in progress (option B) --------------------------------------- */

export interface SubjectBankRow {
  subjectId: string;
  subjectName: string;
  /** Questions available for this subject. */
  questionCount: number;
  /** Distinct questions attempted. */
  answeredCount: number;
  /** Current module name for the in-progress subject, when known. */
  currentTopicName: string | null;
  /** True for the subject the student is currently studying. */
  current: boolean;
  /** True when the student has any attempt in this subject. */
  inProgress: boolean;
  /** 0..1 answered fraction of the subject pool. */
  fraction: number;
}

/**
 * Subject rows ordered: current first, then in-progress by recent
 * activity, then the rest in subject order. Subjects with zero
 * questions sink to the end (still reachable behind disclosure).
 */
export function subjectBankRows(input: {
  subjects: readonly Subject[];
  questions: readonly Question[];
  attempts: readonly Attempt[];
  context: StudyingContext | null;
}): SubjectBankRow[] {
  const states = attemptStatesByQuestion(input.attempts);
  const questionSubject = new Map(input.questions.map((q) => [q.id, q.subjectId]));
  const latestBySubject = new Map<string, string>();
  for (const attempt of input.attempts) {
    if (attempt.deletedAt) continue;
    const subjectId = questionSubject.get(attempt.questionId);
    if (!subjectId) continue;
    const stamp = attempt.answeredAt ?? "";
    if (stamp > (latestBySubject.get(subjectId) ?? "")) latestBySubject.set(subjectId, stamp);
  }
  // Single pass over the pool (was one full filter per subject
  // over the 18k seed bank on every bank-home render).
  const totals = new Map<string, { total: number; answered: number }>();
  for (const q of input.questions) {
    const entry = totals.get(q.subjectId) ?? { total: 0, answered: 0 };
    entry.total += 1;
    if (states.get(q.id)?.answered) entry.answered += 1;
    totals.set(q.subjectId, entry);
  }
  const rows = input.subjects.map((subject, index) => {
    const pool = { length: totals.get(subject.id)?.total ?? 0 };
    const answered = totals.get(subject.id)?.answered ?? 0;
    const current = input.context?.subjectId === subject.id;
    return {
      index,
      latest: latestBySubject.get(subject.id) ?? "",
      row: {
        subjectId: subject.id,
        subjectName: subject.name,
        questionCount: pool.length,
        answeredCount: answered,
        currentTopicName: current ? (input.context?.topicName ?? null) : null,
        current,
        inProgress: answered > 0 || current,
        fraction: pool.length > 0 ? answered / pool.length : 0,
      } satisfies SubjectBankRow,
    };
  });
  rows.sort((a, b) => {
    if (a.row.current !== b.row.current) return a.row.current ? -1 : 1;
    const aEmpty = a.row.questionCount === 0;
    const bEmpty = b.row.questionCount === 0;
    if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
    if (a.row.inProgress !== b.row.inProgress) return a.row.inProgress ? -1 : 1;
    const byRecent = b.latest.localeCompare(a.latest);
    return byRecent !== 0 ? byRecent : a.index - b.index;
  });
  return rows.map((entry) => entry.row);
}

/* Filter sheet counts + active summary (option C mechanics) ------------- */

export interface FilterValueCount {
  value: string;
  count: number;
}

/**
 * Per-value counts for the sheet: how many questions each value
 * would keep given the OTHER active filters (faceted-search
 * convention), so a zero is visible before tapping, never after.
 */
export function filterValueCounts(input: {
  questions: readonly Question[];
  attempts: readonly Attempt[];
  tagAssignments: readonly TagAssignment[];
  filters: BankFilters;
  cachedCommentaryIds?: ReadonlySet<string>;
}): FacetedFilterCounts {
  // One-pass faceted counts (was ~50-100 full pool scans).
  return facetedFilterCounts(input);
}

/** Active filter dimensions (search excluded — it has its own field). */
export function activeFilterCount(filters: BankFilters): number {
  let count = 0;
  if (filters.subjectId) count += 1;
  if (filters.topicId) count += 1;
  if (filters.difficulty) count += 1;
  if (filters.type) count += 1;
  if (filters.banca) count += 1;
  if (filters.provenanceTier) count += 1;
  if (filters.examYear) count += 1;
  if (filters.orgao) count += 1;
  if (filters.cargo) count += 1;
  if (filters.area) count += 1;
  if (filters.state !== "any") count += 1;
  if (filters.bookmarkedOnly) count += 1;
  if (filters.commentary !== "any") count += 1;
  if (filters.tagId) count += 1;
  return count;
}

export interface AppliedFilterChip {
  key: keyof BankFilters;
  /** Raw value; the screen localizes labels. */
  value: string;
}

/** Removable applied-filter chips, in sheet order. */
export function appliedFilterChips(filters: BankFilters): AppliedFilterChip[] {
  const chips: AppliedFilterChip[] = [];
  const add = (key: keyof BankFilters, value: string | null) => {
    if (value) chips.push({ key, value });
  };
  add("subjectId", filters.subjectId);
  add("topicId", filters.topicId);
  add("difficulty", filters.difficulty);
  add("type", filters.type);
  add("banca", filters.banca);
  add("provenanceTier", filters.provenanceTier);
  add("examYear", filters.examYear ? String(filters.examYear) : null);
  add("orgao", filters.orgao);
  add("cargo", filters.cargo);
  add("area", filters.area);
  if (filters.state !== "any") chips.push({ key: "state", value: filters.state });
  if (filters.bookmarkedOnly) chips.push({ key: "bookmarkedOnly", value: "true" });
  if (filters.commentary !== "any") chips.push({ key: "commentary", value: filters.commentary });
  add("tagId", filters.tagId);
  return chips;
}

/** Filters with one dimension cleared (chip removal). */
export function clearFilterKey(filters: BankFilters, key: keyof BankFilters): BankFilters {
  const next = { ...filters };
  switch (key) {
    case "search":
      next.search = "";
      break;
    case "state":
      next.state = "any";
      break;
    case "commentary":
      next.commentary = "any";
      break;
    case "bookmarkedOnly":
      next.bookmarkedOnly = false;
      break;
    case "examYear":
      next.examYear = null;
      break;
    case "subjectId":
      next.subjectId = null;
      next.topicId = null;
      break;
    default:
      next[key] = null as never;
  }
  return next;
}

/* Session draw ------------------------------------------------------------ */

export interface BankSessionDrawOptions {
  /**
   * Shuffle seed. Same seed + same pool/history = same session
   * (tests, reproducible draws). Omit for a fresh shuffle per
   * call — the repetition fix: pool order alone re-drew the same
   * first questions every session until they were attempted.
   */
  seed?: string;
  /**
   * Exposure history (question id -> last seen epoch ms), same
   * shape practice-logic's DrawCalibration uses. A question seen
   * in an earlier session but never attempted ranks behind truly
   * unseen ones instead of resurfacing at the top of the pool.
   */
  lastSeenAtById?: ReadonlyMap<string, number>;
}

/** Deterministic PRNG (FNV-1a + mulberry32, same family as practice-logic). */
function bankSeededRandom(seed: string): () => number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates copy; input untouched. */
function shuffleBank<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

/**
 * Draw a session from a filtered pool (the pool already encodes
 * intent), capped at the chosen size, in three tiers:
 * 1. unseen — never attempted, never exposed — seeded shuffle,
 *    so consecutive sessions vary instead of repeating pool order;
 * 2. exposed but unattempted (drawn/seen before, skipped) —
 *    least-recently exposed first, shuffle breaking ties;
 * 3. answered — least-recently attempted first, shuffle ties.
 * Seen/answered questions refill only when fresher tiers cannot
 * fill the cap, never dead-ending a thin pool.
 */
export function drawBankSession(
  pool: readonly Question[],
  attempts: readonly Attempt[],
  size: number,
  options: BankSessionDrawOptions = {},
): Question[] {
  const states = attemptStatesByQuestion(attempts);
  const lastAttempt = new Map<string, string>();
  for (const attempt of attempts) {
    if (attempt.deletedAt) continue;
    const stamp = attempt.answeredAt ?? "";
    if (stamp > (lastAttempt.get(attempt.questionId) ?? "")) {
      lastAttempt.set(attempt.questionId, stamp);
    }
  }
  const cap = Number.isFinite(size) && size > 0 ? Math.floor(size) : BANK_DEFAULT_SESSION_SIZE;
  const seenAt = options.lastSeenAtById;
  const unseen: Question[] = [];
  const exposed: Question[] = [];
  const answered: Question[] = [];
  for (const question of pool) {
    if (states.get(question.id)?.answered) answered.push(question);
    else if (seenAt?.has(question.id)) exposed.push(question);
    else unseen.push(question);
  }
  const random = bankSeededRandom(
    options.seed ?? `bank:${Date.now()}:${Math.random().toString(36).slice(2)}`,
  );
  // Partial Fisher-Yates: shuffle only the positions we keep, so
  // drawing 5/10/20 from the 18k seed bank stays O(pool + cap).
  const drawn: Question[] = [];
  const fresh = [...unseen];
  const takeFresh = Math.min(cap, fresh.length);
  for (let i = 0; i < takeFresh; i++) {
    const j = i + Math.floor(random() * (fresh.length - i));
    const tmp = fresh[i] as Question;
    fresh[i] = fresh[j] as Question;
    fresh[j] = tmp;
    drawn.push(fresh[i] as Question);
  }
  if (drawn.length < cap && exposed.length > 0) {
    const exposedAt = (question: Question) => {
      const value = seenAt?.get(question.id) ?? 0;
      return Number.isFinite(value) ? value : 0;
    };
    // Stable sort over the shuffle: oldest exposure first,
    // equal timestamps keep shuffled order.
    const refill = shuffleBank(exposed, random).sort((a, b) => exposedAt(a) - exposedAt(b));
    drawn.push(...refill.slice(0, cap - drawn.length));
  }
  if (drawn.length < cap && answered.length > 0) {
    const refill = shuffleBank(answered, random).sort((a, b) =>
      (lastAttempt.get(a.id) ?? "").localeCompare(lastAttempt.get(b.id) ?? ""),
    );
    drawn.push(...refill.slice(0, cap - drawn.length));
  }
  return drawn;
}

/** Banca label actually present for a question (preset honesty). */
export function questionBanca(question: Question): string | null {
  return questionMetadata(question).banca;
}
