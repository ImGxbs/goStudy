/**
 * Anotações B+C (Gabriel, 2026-12-28) — pure decisions behind the
 * notebook flow: subject groups for the grade, favorite-first
 * ordering, diacritics-insensitive search, relative dates and the
 * optional-title rule (first body line becomes the title, the
 * proposal carried from sketch A). No dates or counts are ever
 * invented: everything derives from the stored notes.
 */
import { normalizeSearchText, type Note, type Subject } from "@study-platform/core";

/** Sentinel group key for notes without a subject. */
export const NO_SUBJECT_GROUP = "__no_subject__";

export type NotesFilter = "all" | "favorites" | "recent";

export interface NoteSubjectGroup {
  /** Subject id, or NO_SUBJECT_GROUP. */
  key: string;
  subject: Subject | null;
  notes: Note[];
  /** Most recently updated note of the group (the grade preview). */
  latest: Note;
  favoriteCount: number;
}

const byUpdatedDesc = (a: Note, b: Note): number =>
  b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt);

/** Declared grade order: favorites first, then most recent. */
export function sortNotesForGrade(notes: readonly Note[]): Note[] {
  return [...notes].sort(
    (a, b) => Number(b.isFavorite) - Number(a.isFavorite) || byUpdatedDesc(a, b),
  );
}

/** Chip filters inside a subject: Todas / Favoritas / Recentes. */
export function filterNotes(notes: readonly Note[], filter: NotesFilter): Note[] {
  if (filter === "favorites") {
    return [...notes].filter((note) => note.isFavorite).sort(byUpdatedDesc);
  }
  if (filter === "recent") return [...notes].sort(byUpdatedDesc);
  return sortNotesForGrade(notes);
}

/**
 * Groups for the notebook grade: only subjects that actually have
 * notes (an empty subject card would be a dead end), the current
 * subject first when it has notes, then by latest note, and the
 * honest gray "Sem matéria" group always last. Notes pointing at
 * a subject that no longer exists fall into "Sem matéria" instead
 * of disappearing.
 */
export function groupNotesBySubject(
  notes: readonly Note[],
  subjects: readonly Subject[],
  currentSubjectId?: string | null,
): NoteSubjectGroup[] {
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
  const buckets = new Map<string, Note[]>();
  for (const note of notes) {
    const key =
      note.subjectId && subjectById.has(note.subjectId) ? note.subjectId : NO_SUBJECT_GROUP;
    buckets.set(key, [...(buckets.get(key) ?? []), note]);
  }
  const groups: NoteSubjectGroup[] = [...buckets.entries()].map(([key, bucket]) => {
    const sorted = sortNotesForGrade(bucket);
    return {
      key,
      subject: key === NO_SUBJECT_GROUP ? null : (subjectById.get(key) ?? null),
      notes: sorted,
      latest: [...bucket].sort(byUpdatedDesc)[0]!,
      favoriteCount: bucket.filter((note) => note.isFavorite).length,
    };
  });
  return groups.sort((a, b) => {
    if (a.key === NO_SUBJECT_GROUP) return 1;
    if (b.key === NO_SUBJECT_GROUP) return -1;
    if (currentSubjectId) {
      if (a.key === currentSubjectId) return -1;
      if (b.key === currentSubjectId) return 1;
    }
    return byUpdatedDesc(a.latest, b.latest);
  });
}

/** Favorite notes for the direct-open cards on top of the notebook. */
export function favoriteNotes(notes: readonly Note[], limit = 6): Note[] {
  return [...notes]
    .filter((note) => note.isFavorite)
    .sort(byUpdatedDesc)
    .slice(0, limit);
}

/**
 * Diacritics-insensitive search over title, body and subject name
 * ("funcoes" finds "Funções"). Every query token must match.
 */
export function searchNotes(
  notes: readonly Note[],
  subjects: readonly Subject[],
  query: string,
): Note[] {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return sortNotesForGrade(notes);
  const subjectName = new Map(subjects.map((subject) => [subject.id, subject.name]));
  return sortNotesForGrade(
    notes.filter((note) => {
      const haystack = normalizeSearchText(
        [note.title, note.body, note.subjectId ? (subjectName.get(note.subjectId) ?? "") : ""].join(
          " ",
        ),
      );
      return tokens.every((token) => haystack.includes(token));
    }),
  );
}

/**
 * Optional title (sketch A proposal, adopted): an explicit title
 * wins; otherwise the first non-empty body line becomes the title
 * (markdown marks stripped, capped). Empty title + empty body
 * yields "" and the save button stays disabled.
 */
export function deriveNoteTitle(title: string, body: string): string {
  const explicit = title.trim();
  if (explicit) return explicit.slice(0, 200);
  const firstLine = body
    .split("\n")
    .map((line) => line.replace(/^[#>\-\s*]+/, "").trim())
    .find((line) => line.length > 0);
  return (firstLine ?? "").slice(0, 200);
}

/** Plain preview for grade cards: markup and image lines removed. */
export function notePreview(body: string): string {
  return body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/[#>*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export type RelativeDate =
  | { kind: "today" }
  | { kind: "yesterday" }
  | { kind: "days"; count: number }
  | { kind: "weeks"; count: number }
  | { kind: "months"; count: number }
  | { kind: "years"; count: number };

const startOfLocalDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Real relative date from the stored timestamp; future = today. */
export function relativeDate(iso: string, now: Date): RelativeDate {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return { kind: "today" };
  const days = Math.round((startOfLocalDay(now) - startOfLocalDay(then)) / 86_400_000);
  if (days <= 0) return { kind: "today" };
  if (days === 1) return { kind: "yesterday" };
  if (days < 7) return { kind: "days", count: days };
  if (days < 30) return { kind: "weeks", count: Math.floor(days / 7) };
  if (days < 365) return { kind: "months", count: Math.max(1, Math.floor(days / 30)) };
  return { kind: "years", count: Math.floor(days / 365) };
}
