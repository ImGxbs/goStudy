/**
 * Ver todas A "Continuar + grade" pure logic (Gabriel chose sketch
 * A, 2026-12-29, with the quiet completed line from B and the
 * "estudar não troca seu objetivo" phrase from C): which hero the
 * screen leads with, how the tonal grade groups (Continuando /
 * Para começar / Fora do objetivo / Concluídas recolhidas) and what
 * the fixed bar above the island summarizes. Rendering and effects
 * live in subjects-all-section.tsx; every number here comes from
 * real subject progress, never invented.
 */
import { subjectBucket, type SubjectSortEntry } from "../../ux/ux-logic";

export type SubjectsAllHeroKind = "continue" | "first" | "preparing" | "allDone" | "empty";

export interface SubjectsAllHeroInput {
  /** Active subjects on the screen (goal order, archived excluded). */
  subjectCount: number;
  /** A real next lesson exists (continue-watching entry). */
  hasNextLesson: boolean;
  /** Any lesson already opened or completed (not first use). */
  hasActivity: boolean;
  /** Background assembly still preparing modules. */
  assembling: boolean;
  /** At least one assembled lesson exists for these subjects. */
  hasLessons: boolean;
}

/**
 * The hero is never empty and never fabricated: a real next lesson
 * leads (continue, or first on first use); subjects without a
 * watchable lesson yet read as preparing while assembly runs (or
 * nothing landed); a settled track with everything watched is
 * allDone; zero subjects is the honest empty state with a way out.
 */
export function subjectsAllHeroKind(input: SubjectsAllHeroInput): SubjectsAllHeroKind {
  if (input.subjectCount <= 0) return "empty";
  if (input.hasNextLesson) return input.hasActivity ? "continue" : "first";
  if (input.assembling || !input.hasLessons) return "preparing";
  return "allDone";
}

export interface SubjectsAllEntry extends SubjectSortEntry {
  /** Subject belongs to the chosen goal track. */
  fromGoal: boolean;
}

export interface SubjectsAllGroups<T extends SubjectsAllEntry> {
  /** In progress (recent first), hero subject excluded. */
  continuing: T[];
  /** Not started, in goal order, hero subject excluded. */
  toStart: T[];
  /** Outside the goal, not completed, hero subject excluded. */
  outsideGoal: T[];
  /** Completed, behind the quiet collapsed line (sketch B graft). */
  completed: T[];
}

/**
 * Grade grouping for sketch A. Input order is the already learned
 * order (sortSubjectsForStudy: in-progress recent first, not
 * started in goal order, completed last); this only splits it.
 * The hero subject never repeats in the grade. With a goal,
 * subjects outside it leave Continuando/Para começar and sit in
 * their own quiet group (sketch C phrase), so track and
 * outside-track never read as the same thing; completed subjects
 * (goal or not) compress into the collapsed line. Without a goal
 * there is no outside — everything is simply the student's.
 */
export function groupSubjectsAll<T extends SubjectsAllEntry>(input: {
  entries: readonly T[];
  heroSubjectId: string | null;
  hasGoal: boolean;
}): SubjectsAllGroups<T> {
  const groups: SubjectsAllGroups<T> = {
    continuing: [],
    toStart: [],
    outsideGoal: [],
    completed: [],
  };
  for (const entry of input.entries) {
    if (entry.id === input.heroSubjectId) continue;
    const bucket = subjectBucket(entry);
    if (bucket === "completed") groups.completed.push(entry);
    else if (input.hasGoal && !entry.fromGoal) groups.outsideGoal.push(entry);
    else if (bucket === "inProgress") groups.continuing.push(entry);
    else groups.toStart.push(entry);
  }
  return groups;
}

export type SubjectsAllBarKind = "preparing" | "favorites" | "none";

/**
 * Fixed-bar summary (sketch A): while modules still prepare, the
 * bar says so without blocking ("as prontas já dá pra assistir");
 * settled, it counts the ★ favorites the grade marks; with none,
 * it invites favoriting in Gerenciar instead of pretending.
 */
export function subjectsAllBarKind(input: {
  favorites: number;
  preparing: boolean;
}): SubjectsAllBarKind {
  if (input.preparing) return "preparing";
  return input.favorites > 0 ? "favorites" : "none";
}
