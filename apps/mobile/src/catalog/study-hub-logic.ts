/**
 * Estudar hub composition (declutter, Gabriel 2026-12-22): the tab
 * mirrors Praticar — one featured hero (Continuar assistindo) plus a
 * 2x2 grid. This module is the pure hero-state / review-target
 * selection; rendering and effects live in app/(tabs)/study.tsx.
 *
 * The hero is never empty once a goal exists:
 * - continue/first: a real next lesson from continue-watching
 *   (first = no lesson opened or completed yet, i.e. first use);
 * - preparing: assembly is still running or no lesson has landed
 *   yet — an honest "preparando" state, never a fabricated lesson;
 * - allDone: subjects and lessons exist, nothing left to watch.
 */
import type { Subject, Topic } from "@study-platform/core";

import { orderedModules, type ContinueWatching } from "./auto-track-logic";

export type StudyHeroState =
  | { kind: "goal" }
  | { kind: "first"; entry: ContinueWatching }
  | { kind: "continue"; entry: ContinueWatching }
  | { kind: "preparing" }
  | { kind: "allDone" };

export interface StudyHeroInput {
  /** A goal track has been chosen. */
  hasGoal: boolean;
  /** Subjects exist in the track (auto-added or manual). */
  hasSubjects: boolean;
  /** At least one lesson exists for those subjects. */
  hasLessons: boolean;
  /** Any lesson already opened or completed (not first use). */
  hasActivity: boolean;
  /** Background assembly is running / modules still incomplete. */
  assembling: boolean;
  /** Exact next lesson from loadContinueWatching(), if any. */
  entry: ContinueWatching | null;
}

export function selectStudyHero(input: StudyHeroInput): StudyHeroState {
  if (!input.hasGoal) return { kind: "goal" };
  if (input.entry) {
    return input.hasActivity
      ? { kind: "continue", entry: input.entry }
      : { kind: "first", entry: input.entry };
  }
  // No next lesson: still assembling (or nothing landed yet) reads
  // as preparing; only a settled track with lessons is "all done".
  if (input.assembling || !input.hasLessons || !input.hasSubjects) {
    return { kind: "preparing" };
  }
  return { kind: "allDone" };
}

export interface ReviewTarget {
  subject: Subject;
  /** Current module (root topic), or null when the subject has none. */
  topic: Topic | null;
}

/**
 * Revisão rápida target: the subject/module of the continue-watching
 * lesson (what the student is currently learning), falling back to
 * the first track subject and its first module. Null when there are
 * no subjects yet — the screen then prompts for a goal. This is a
 * checkpoint over real lessons/flashcards/questions only; no summary
 * is fabricated here or in the screen.
 */
export function selectReviewTarget(
  entry: ContinueWatching | null,
  subjects: readonly Subject[],
  topics: readonly Topic[],
  track?: Parameters<typeof orderedModules>[2],
): ReviewTarget | null {
  if (entry) {
    return {
      subject: entry.subject,
      topic: entry.topic ?? orderedModules(entry.subject, topics, track)[0] ?? null,
    };
  }
  const subject = subjects[0];
  if (!subject) return null;
  return { subject, topic: orderedModules(subject, topics, track)[0] ?? null };
}
