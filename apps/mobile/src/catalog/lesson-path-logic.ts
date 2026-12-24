/**
 * Lesson learning-path assembly: pure logic.
 *
 * A ready-made module must read as a learning line, not as the top
 * search results: introduction -> theory per submodule (catalog
 * order, which encodes prerequisites) -> worked examples ->
 * exercises -> review. Identification of which lesson teaches
 * which submodule is the app's own engine (concept-graph.ts +
 * lesson-identification.ts): concept aliases/abbreviations,
 * homonym traps, per-submodule confidence, coverage-optimized
 * assignment with no redundant theory, mega-lesson penalty,
 * series coherence, and a 0..100 self-check quality score.
 * Candidates come from keyless YouTube search — no API key, ever.
 */
import type { LessonCandidate } from "@study-platform/discovery";

import { conceptScore, significantTokens } from "./concept-graph";
import {
  assessAssembly,
  assignLessons,
  classifyRole,
  parseSequenceNumber,
  ROLE_ORDER,
  type AdaptiveSignals,
  type AssemblyAssessment,
  type IdentifiedLesson,
  type LessonRole,
  type StudyLevel,
} from "./lesson-identification";

export { classifyRole, conceptScore, parseSequenceNumber, ROLE_ORDER, significantTokens };
export type { AdaptiveSignals, AssemblyAssessment, LessonRole, StudyLevel };
export { CONFIDENCE_THRESHOLD, LESSON_QUALITY_BAR } from "./lesson-identification";

export interface PlannedLesson {
  candidate: LessonCandidate;
  role: LessonRole;
  /** Index into subtopics, or -1 for module-wide lessons. */
  submoduleIndex: number;
  submoduleName: string | null;
  /** 1-based position in the learning line. */
  step: number;
  score: number;
  /** Identification confidence 0..1 (engine-assembled lessons). */
  confidence?: number;
  /** Why the engine placed this lesson here (pt-BR, explainable). */
  reasons?: string[];
  /** Submodules the lesson plausibly covers; >1 = mega-lesson. */
  coveredSubmoduleIndices?: number[];
}

export interface AssembleOptions {
  subjectName: string;
  moduleName: string;
  subtopics?: readonly string[];
  level?: StudyLevel;
  existingExternalIds?: ReadonlySet<string>;
  existingTitles?: ReadonlySet<string>;
  cap?: number;
  /** Local learning signals adjusting ranking (bounded bonuses). */
  adaptiveSignals?: AdaptiveSignals;
}

function toPlanned(lesson: IdentifiedLesson, step: number): PlannedLesson {
  return {
    candidate: lesson.candidate,
    role: lesson.role,
    submoduleIndex: lesson.submoduleIndex,
    submoduleName: lesson.submoduleName,
    step,
    score: lesson.score,
    confidence: lesson.confidence,
    reasons: lesson.reasons,
    coveredSubmoduleIndices: lesson.coveredSubmoduleIndices,
  };
}

/**
 * Assemble an ordered learning line from search candidates using
 * the identification engine: each lesson is assigned to exactly
 * one submodule slot above the confidence threshold (or a
 * module-wide slot), coverage is optimized, redundant theory for
 * the same submodule is blocked (numbered series continuations
 * excepted), and combined mega-lessons are penalized.
 */
export function assembleLessonPath(
  candidates: readonly LessonCandidate[],
  options: AssembleOptions,
): PlannedLesson[] {
  return assembleLessonPathWithAssessment(candidates, options).lessons;
}

/** Same assembly, plus the self-check quality/coverage assessment. */
export function assembleLessonPathWithAssessment(
  candidates: readonly LessonCandidate[],
  options: AssembleOptions,
): { lessons: PlannedLesson[]; assessment: AssemblyAssessment } {
  const result = assignLessons(
    candidates,
    {
      subjectName: options.subjectName,
      moduleName: options.moduleName,
      subtopics: options.subtopics ?? [],
      level: options.level ?? null,
    },
    {
      cap: options.cap ?? 7,
      ...(options.existingExternalIds ? { existingExternalIds: options.existingExternalIds } : {}),
      ...(options.existingTitles ? { existingTitles: options.existingTitles } : {}),
      ...(options.adaptiveSignals ? { adaptiveSignals: options.adaptiveSignals } : {}),
    },
  );
  return {
    lessons: result.lessons.map((lesson, index) => toPlanned(lesson, index + 1)),
    assessment: result.assessment,
  };
}

/**
 * Quality/coverage assessment for an already-planned path (e.g.
 * re-checking existing lessons). Re-identifies each planned lesson
 * against the target so the score uses the same engine.
 */
export function assessLessonPath(
  planned: readonly PlannedLesson[],
  options: AssembleOptions,
): AssemblyAssessment {
  const target = {
    subjectName: options.subjectName,
    moduleName: options.moduleName,
    subtopics: options.subtopics ?? [],
    level: options.level ?? null,
  };
  const identified = assignLessons(
    planned.map((entry) => entry.candidate),
    target,
    { cap: Math.max(planned.length, 1) },
  ).lessons;
  return assessAssembly(identified, target);
}

/** Targeted queries: module first, then each submodule, then exercises/review. */
export function lessonQueriesFor(target: {
  subjectName: string;
  moduleName: string;
  subtopics?: readonly string[];
  level?: StudyLevel;
}): string[] {
  const levelWord =
    target.level === "fundamental"
      ? "ensino fundamental"
      : target.level === "concurso"
        ? "concurso"
        : "enem";
  const queries = [`${target.subjectName} ${target.moduleName} aula introdução ${levelWord}`];
  for (const subtopic of target.subtopics ?? []) {
    queries.push(`${target.subjectName} ${subtopic} aula`);
  }
  queries.push(`${target.subjectName} ${target.moduleName} exercícios resolvidos`);
  return [...new Set(queries)].slice(0, 6);
}

/**
 * Search-economy initial queries (v3 fallback path): start broad —
 * module intro + exercises + at most two submodule queries (the
 * largest submodules, by name specificity) with a larger result
 * count — and only spend the remaining submodule/retry queries
 * when assembly quality is below the bar, a submodule is
 * uncovered, or the exercises lesson is missing (the existing
 * retry logic decides). Prebuilt modules skip live search entirely.
 */
export function initialLessonQueriesFor(target: {
  subjectName: string;
  moduleName: string;
  subtopics?: readonly string[];
  level?: StudyLevel;
}): string[] {
  const levelWord =
    target.level === "fundamental"
      ? "ensino fundamental"
      : target.level === "concurso"
        ? "concurso"
        : "enem";
  const subtopics = target.subtopics ?? [];
  const largest = [...subtopics]
    .sort((a, b) => b.length - a.length)
    .slice(0, 2)
    .sort((a, b) => subtopics.indexOf(a) - subtopics.indexOf(b));
  const queries = [
    `${target.subjectName} ${target.moduleName} aula introdução ${levelWord}`,
    ...largest.map((subtopic) => `${target.subjectName} ${subtopic} aula`),
    `${target.subjectName} ${target.moduleName} exercícios resolvidos`,
  ];
  return [...new Set(queries)];
}

/** Role/step metadata persisted in the lesson description header. */
export function encodePathMeta(planned: PlannedLesson): string {
  const sub = planned.submoduleName ? ` sub=${planned.submoduleName}` : "";
  return `[goStudy:path role=${planned.role} step=${planned.step}${sub}]`;
}

export function decodePathMeta(description: string | null): {
  role: LessonRole;
  step: number;
  submoduleName: string | null;
} | null {
  if (!description) return null;
  const match = description.match(
    /\[goStudy:path role=(intro|theory|examples|exercises|review) step=(\d+)(?: sub=([^\]]+))?\]/,
  );
  if (!match) return null;
  return {
    role: match[1] as LessonRole,
    step: Number.parseInt(match[2]!, 10),
    submoduleName: match[3]?.trim() ?? null,
  };
}

/** Strip the machine header before showing a description to the user. */
export function stripPathMeta(description: string | null): string | null {
  if (!description) return null;
  const cleaned = description.replace(/\[goStudy:path[^\]]*\]\s*/g, "").trim();
  return cleaned || null;
}
