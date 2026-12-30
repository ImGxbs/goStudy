/**
 * Reforço automático A · Um toque (o app escolhe) — Gabriel
 * chose A, 2026-12-29, with the C composition as internal rule:
 * official questions first, AI only completes the gap, marked.
 *
 * The hero is ONE reinforcement picked by a stable, explainable
 * rule over real data — recent errors > weak point (real sample)
 * > current module > first subject — never a form, never an
 * invented error/weak point. Question paths open a Fixação
 * session (prepareSession already draws official-first,
 * unseen-first, with capped AI as last resort), so this screen
 * never generates questions up front; only flashcards from
 * errors are generated here, marked as AI. Paths that coincide
 * (same kind + subject) are merged, and the weak/errors paths
 * only exist with a real sample. Pure logic, unit-tested.
 */
import type { Subject } from "@study-platform/core";

import {
  automaticAiActions,
  type AutomaticAiAction,
  type AutomaticAiContext,
} from "../../services/automatic-ai-logic";

export type ReforcoReason = "errors" | "weak" | "current" | "first";

export interface ReforcoPath {
  id: AutomaticAiAction["id"];
  kind: "questions" | "flashcards";
  subjectId: string;
  subjectName: string;
  topicId: string | null;
  topicName: string | null;
  count: number;
  errorCount: number;
  /** Flashcards-from-errors grounding; null for question paths. */
  action: AutomaticAiAction;
}

export interface ReforcoPlan {
  hero: ReforcoPath & { reason: ReforcoReason };
  others: ReforcoPath[];
  errorCount: number;
  firstTime: boolean;
  current: { subjectName: string; topicName: string | null } | null;
  weak: {
    subjectId: string;
    subjectName: string;
    accuracyPercent: number;
    answered: number;
  } | null;
}

function toPath(action: AutomaticAiAction): ReforcoPath {
  return {
    id: action.id,
    kind: action.kind,
    subjectId: action.subjectId,
    subjectName: action.subjectName,
    topicId: action.topicId,
    topicName: action.topicName,
    count: action.count,
    errorCount: action.errorCount,
    action,
  };
}

/** Coinciding paths merge: same kind + subject is the same door. */
function pathKey(path: ReforcoPath): string {
  return `${path.kind}:${path.subjectId}`;
}

/**
 * The A plan for the reinforcement screen, or null when the
 * student has no subject yet (the screen points to Estudar).
 */
export function reforcoPlan(context: AutomaticAiContext): ReforcoPlan | null {
  const actions = automaticAiActions(context);
  if (actions.length === 0) return null;
  const byId = new Map(actions.map((action) => [action.id, action]));
  const currentAction = byId.get("questions-current")!;
  const errorsAction = byId.get("flashcards-errors")!;
  const weakAction = byId.get("questions-weak")!;
  const errorCount = errorsAction.errorCount;
  const firstTime = context.attempts.length === 0;

  // Weak point only with a real sample (>= 3 answered), matching
  // the motor's own threshold; never the fallback subject dressed
  // up as "where your accuracy is lowest".
  const weakEntry = context.accuracyBySubject
    .filter((entry) => entry.accuracy !== null && entry.answered >= 3)
    .sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1))[0];
  const weakSubject = weakEntry
    ? (context.subjects.find((subject) => subject.id === weakEntry.subjectId) ?? null)
    : null;
  const weak =
    weakEntry && weakSubject
      ? {
          subjectId: weakSubject.id,
          subjectName: weakSubject.name,
          accuracyPercent: Math.round((weakEntry.accuracy ?? 0) * 100),
          answered: weakEntry.answered,
        }
      : null;

  // Hero rule, stable and said out loud on screen:
  // errors > weak point > current module / first subject.
  // With errors the hero is questions on the errors' subject and
  // topic (sketch A: "Reforçar Funções — 6 erros recentes");
  // flashcards from those errors stay as the other path.
  const hero: ReforcoPlan["hero"] =
    errorCount > 0
      ? {
          ...toPath({
            ...currentAction,
            subjectId: errorsAction.subjectId,
            subjectName: errorsAction.subjectName,
            topicId: errorsAction.topicId,
            topicName: errorsAction.topicName,
          }),
          reason: "errors",
        }
      : weak
        ? { ...toPath(weakAction), reason: "weak" }
        : { ...toPath(currentAction), reason: firstTime ? "first" : "current" };

  const candidates: ReforcoPath[] = [
    ...(errorCount > 0 ? [toPath(errorsAction)] : []),
    ...(weak ? [toPath(weakAction)] : []),
    toPath(currentAction),
  ];
  const seen = new Set([pathKey(hero)]);
  const others: ReforcoPath[] = [];
  for (const candidate of candidates) {
    const key = pathKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    others.push(candidate);
  }

  return {
    hero,
    others,
    errorCount,
    firstTime,
    current: firstTime
      ? null
      : { subjectName: currentAction.subjectName, topicName: currentAction.topicName },
    weak,
  };
}

/**
 * Ajustar (GlassSheet): another subject and/or count for the
 * hero questions. Topic clears to subject-wide — the app never
 * invents a topic for a subject the student just picked, and
 * difficulty stays automatic (Fixação progression at the
 * student's level, said in the sheet, never a fake filter).
 */
export function adjustReforcoHero(
  hero: ReforcoPlan["hero"],
  subjects: readonly Subject[],
  subjectId: string | null,
  count: number,
): ReforcoPlan["hero"] {
  const subject = subjectId ? subjects.find((entry) => entry.id === subjectId) : undefined;
  if (!subject || subject.id === hero.subjectId) return { ...hero, count };
  return {
    ...hero,
    subjectId: subject.id,
    subjectName: subject.name,
    topicId: null,
    topicName: null,
    count,
    action: {
      ...hero.action,
      subjectId: subject.id,
      subjectName: subject.name,
      topicId: null,
      topicName: null,
      count,
    },
  };
}
