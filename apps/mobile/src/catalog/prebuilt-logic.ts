/**
 * Prebuilt module knowledge (v3, Gabriel 2026-12-22): instead of
 * assembling lessons live on the student's phone, the app already
 * knows what it offers. The learning line for every catalog module
 * was assembled ahead of time with the same identification engine
 * (concept graph + confidence + quality bar) and ships as compact
 * versioned data (`prebuilt/`, generated — see
 * docs/MODULE-ASSEMBLY-NOTES.md). Tapping a subject offers lessons
 * instantly, with zero live search and offline browsing of the
 * line; live assembly remains only as fallback/refresh (custom
 * modules, dead videos, explicit "Completar").
 *
 * Questions are NOT embedded (expanded-bank content is
 * non-commercial runtime fetch): only the selection recipe ships,
 * so one targeted fetch per module fills questions in the
 * background after the goal is chosen. Flashcards stay lazy AI
 * (decoupled, near-use) — generating 125 modules of cards ahead
 * would take hours at keyless rates with no quality gate.
 */
import {
  bancasForTrack,
  materiaForCatalogSubject,
  type EnemDiscipline,
  type LessonCandidate,
} from "@study-platform/discovery";

import type { LessonRole, PlannedLesson } from "./lesson-path-logic";
import {
  PREBUILT_CATALOG_VERSION,
  PREBUILT_CHUNKS,
  PREBUILT_GENERATED_AT,
  PREBUILT_VERSION,
} from "./prebuilt";

export { PREBUILT_CATALOG_VERSION, PREBUILT_GENERATED_AT, PREBUILT_VERSION };

/* Compact generated format ------------------------------------------- */

/** Role codes keep the generated data small. */
export const PREBUILT_ROLE_CODES = {
  i: "intro",
  t: "theory",
  e: "examples",
  x: "exercises",
  r: "review",
} as const satisfies Record<string, LessonRole>;

export type PrebuiltRoleCode = keyof typeof PREBUILT_ROLE_CODES;

/**
 * One prebuilt lesson:
 * [videoId, title, channelIndex, durationSeconds (0 = unknown),
 *  roleCode, submoduleIndex (-1 = module-wide)].
 * URL/thumbnail are derived from the video id, never stored.
 */
export type PrebuiltLessonTuple = [
  videoId: string,
  title: string,
  channelIndex: number,
  durationSeconds: number,
  role: PrebuiltRoleCode,
  submoduleIndex: number,
];

export interface PrebuiltModule {
  /** Identification-engine self-check quality 0..100 at generation. */
  q: number;
  /** [coveredSubmodules, totalSubmodules] at generation. */
  c: [number, number];
  /** Ordered learning line (step = position + 1). */
  l: PrebuiltLessonTuple[];
}

export interface PrebuiltSubjectChunk {
  /** Channel dictionary for this subject's lessons. */
  channels: string[];
  modules: Record<string, PrebuiltModule>;
}

/* Lookup / decode ------------------------------------------------------ */

export interface PrebuiltLine {
  quality: number;
  coverage: { covered: number; total: number };
  lessons: PlannedLesson[];
}

/** Raw prebuilt module, or null when the catalog module has none. */
export function prebuiltModule(
  catalogSubjectId: string | null,
  catalogModuleId: string | null,
): PrebuiltModule | null {
  if (!catalogSubjectId || !catalogModuleId) return null;
  return PREBUILT_CHUNKS[catalogSubjectId]?.modules[catalogModuleId] ?? null;
}

export function hasPrebuiltLine(
  catalogSubjectId: string | null,
  catalogModuleId: string | null,
): boolean {
  const entry = prebuiltModule(catalogSubjectId, catalogModuleId);
  return entry !== null && entry.l.length > 0;
}

/**
 * Decode a prebuilt line into planned lessons ready to save.
 * `subtopics` are the target's submodule names (active locale);
 * titles stay as published (pt-BR sources).
 */
export function prebuiltLine(
  catalogSubjectId: string | null,
  catalogModuleId: string | null,
  subtopics: readonly string[] = [],
): PrebuiltLine | null {
  if (!catalogSubjectId || !catalogModuleId) return null;
  const chunk = PREBUILT_CHUNKS[catalogSubjectId];
  const entry = chunk?.modules[catalogModuleId];
  if (!chunk || !entry || entry.l.length === 0) return null;
  const lessons = entry.l.map((tuple, index): PlannedLesson => {
    const [videoId, title, channelIndex, durationSeconds, roleCode, submoduleIndex] = tuple;
    const candidate: LessonCandidate = {
      providerId: "keyless-youtube",
      externalId: videoId,
      title,
      description: null,
      channelTitle: chunk.channels[channelIndex] ?? null,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationSeconds: durationSeconds > 0 ? durationSeconds : null,
      publishedAt: null,
      attribution: "YouTube",
    };
    return {
      candidate,
      role: PREBUILT_ROLE_CODES[roleCode] ?? "theory",
      submoduleIndex,
      submoduleName: submoduleIndex >= 0 ? (subtopics[submoduleIndex] ?? null) : null,
      step: index + 1,
      score: 0,
    };
  });
  return {
    quality: entry.q,
    coverage: { covered: entry.c[0], total: entry.c[1] },
    lessons,
  };
}

/* Question selection recipe (no question content ships) --------------- */

export interface QuestionRecipe {
  /** Expanded-bank materia, or null when the bank has no coverage. */
  materia: string | null;
  /** Bancas for the chosen track (runtime fetch filter). */
  bancas: readonly string[];
  /** Module keyword ranking the fetch toward this module. */
  keyword: string;
  /** ENEM discipline fallback, when mapped. */
  enemDiscipline: EnemDiscipline | null;
  /** Deterministic seed so a module draws a stable question block. */
  seed: string;
  /** Candidates to request in the single targeted fetch. */
  fetchCount: number;
}

/**
 * The precomputed recipe for filling a module's questions with one
 * targeted runtime fetch (expanded bank + ENEM in parallel).
 * Content itself is fetched at runtime under its license and then
 * cached in the profile as normal questions.
 */
export function questionRecipeFor(input: {
  catalogSubjectId: string | null;
  subjectName: string;
  moduleName: string;
  /** Subtopic names: the keyword ranks by these, not only the
   * module name (generic first tokens like "Brasil"/"Leitura"
   * made the module filter decorative — 2026-12-22 audit). */
  subtopics?: readonly string[];
  enemDiscipline: string | null;
  trackId?: string | null;
  wanted: number;
}): QuestionRecipe {
  const materia = materiaForCatalogSubject(input.catalogSubjectId);
  // Slice 8: a vestibulinho goal restricts the module recipe to
  // the institution's pool (own banca first); plain EF subjects
  // keep the fundamental pool, everything else the chosen track.
  const bancas = (input.trackId ?? "").startsWith("vestibulinho-")
    ? bancasForTrack(input.trackId ?? "")
    : input.catalogSubjectId?.endsWith("-ef")
      ? bancasForTrack("ensino-fundamental")
      : bancasForTrack(input.trackId ?? "ensino-medio");
  return {
    materia,
    bancas,
    keyword: [...(input.subtopics ?? []), input.moduleName].join(" "),
    enemDiscipline: (input.enemDiscipline as EnemDiscipline | null) ?? null,
    seed: `module:${input.subjectName}:${input.moduleName}`,
    // One larger fetch beats several small ones: dedup/ranking
    // headroom without a second round trip.
    fetchCount: Math.min(20, Math.max(input.wanted * 3, input.wanted)),
  };
}

/* Integrity (used by tests over the shipped data) ---------------------- */

export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export interface PrebuiltStats {
  subjects: number;
  modules: number;
  lessons: number;
  qualityMin: number;
  qualityMedian: number;
  qualityMean: number;
  belowBar: { subjectId: string; moduleId: string; quality: number }[];
}

export function prebuiltStats(qualityBar: number): PrebuiltStats {
  const qualities: number[] = [];
  const belowBar: PrebuiltStats["belowBar"] = [];
  let modules = 0;
  let lessons = 0;
  for (const [subjectId, chunk] of Object.entries(PREBUILT_CHUNKS)) {
    for (const [moduleId, entry] of Object.entries(chunk.modules)) {
      modules += 1;
      lessons += entry.l.length;
      qualities.push(entry.q);
      if (entry.q < qualityBar) belowBar.push({ subjectId, moduleId, quality: entry.q });
    }
  }
  qualities.sort((a, b) => a - b);
  const median =
    qualities.length === 0
      ? 0
      : qualities.length % 2 === 1
        ? qualities[(qualities.length - 1) / 2]!
        : (qualities[qualities.length / 2 - 1]! + qualities[qualities.length / 2]!) / 2;
  return {
    subjects: Object.keys(PREBUILT_CHUNKS).length,
    modules,
    lessons,
    qualityMin: qualities[0] ?? 0,
    qualityMedian: median,
    qualityMean:
      qualities.length === 0
        ? 0
        : Math.round((qualities.reduce((sum, q) => sum + q, 0) / qualities.length) * 10) / 10,
    belowBar: belowBar.sort((a, b) => a.quality - b.quality),
  };
}
