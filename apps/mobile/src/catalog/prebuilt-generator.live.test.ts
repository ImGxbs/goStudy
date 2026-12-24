/**
 * Prebuilt-data generator (v3): assembles the lesson learning line
 * for EVERY catalog module with the v2 identification engine and
 * writes the compact generated chunks under `prebuilt/`.
 *
 * This is a build-time tool, not an app test: it only runs when
 * PREBUILT_GENERATE=1, hits keyless InnerTube politely (global
 * search concurrency <= 5, disk cache, incremental progress file,
 * resumable), and is re-run at APK milestones to refresh the
 * shipped knowledge. Normal test runs skip it.
 *
 *   PREBUILT_GENERATE=1 pnpm --filter @study-platform/mobile exec \
 *     vitest run src/catalog/prebuilt-generator.live.test.ts
 *
 * Env knobs: PREBUILT_CACHE_DIR (default /tmp/gostudy-prebuilt),
 * PREBUILT_ONLY (comma-separated subject ids), PREBUILT_FORCE=1
 * (ignore progress), PREBUILT_CONCURRENCY (default 5),
 * PREBUILT_REDO_BELOW (re-assemble modules under a quality,
 * keeping the best), PREBUILT_MAX_SEARCHES (default 16).
 */
import { describe, expect, it } from "vitest";

import { keylessYoutubeProvider, type LessonCandidate } from "@study-platform/discovery";

import { CATALOG_SUBJECTS, CATALOG_VERSION } from "./catalog-data";
import { createLimiter, mapWithConcurrency } from "./concurrency";
import {
  assembleLessonPathWithAssessment,
  lessonQueriesFor,
  LESSON_QUALITY_BAR,
  type LessonRole,
  type StudyLevel,
} from "./lesson-path-logic";
import { retryQueriesFor } from "./lesson-identification";
import { PREBUILT_CHUNKS } from "./prebuilt";
import type {
  PrebuiltLessonTuple,
  PrebuiltModule,
  PrebuiltRoleCode,
  PrebuiltSubjectChunk,
} from "./prebuilt-logic";

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
const enabled = env?.PREBUILT_GENERATE === "1";

const CONCURSO_SUBJECTS = new Set([
  "direito-constitucional",
  "direito-administrativo",
  "direito-penal",
  "direito-civil",
  "raciocinio-logico",
  "informatica",
  "administracao",
  "contabilidade",
  "atualidades",
]);

function levelFor(catalogSubjectId: string): StudyLevel {
  if (catalogSubjectId.endsWith("-ef")) return "fundamental";
  if (CONCURSO_SUBJECTS.has(catalogSubjectId)) return "concurso";
  return "medio";
}

const ROLE_TO_CODE: Record<LessonRole, PrebuiltRoleCode> = {
  intro: "i",
  theory: "t",
  examples: "e",
  exercises: "x",
  review: "r",
};

/** App cap is 10 searches/module; precompute may spend more rounds. */
const MAX_PRECOMPUTE_SEARCHES = Math.max(6, Number(env?.PREBUILT_MAX_SEARCHES ?? 16) || 16);
const MAX_RETRY_ROUNDS = 5;
const SEARCH_COUNT = 20;

interface ModuleResult {
  subjectId: string;
  moduleId: string;
  quality: number;
  covered: number;
  total: number;
  searches: number;
  lessons: {
    videoId: string;
    title: string;
    channel: string;
    durationSeconds: number;
    role: LessonRole;
    submoduleIndex: number;
  }[];
  wallMs: number;
}

interface FsLike {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: string): string;
  writeFileSync(path: string, data: string): void;
  mkdirSync(path: string, options: { recursive: boolean }): void;
}

async function loadFs(): Promise<FsLike> {
  const specifier = "node:fs";
  return (await import(/* @vite-ignore */ specifier)) as FsLike;
}

describe.skipIf(!enabled)("prebuilt generator (live, build-time only)", () => {
  it("assembles every catalog module and writes prebuilt chunks", async () => {
    const fs = await loadFs();
    const cacheDir = env?.PREBUILT_CACHE_DIR ?? "/tmp/gostudy-prebuilt";
    fs.mkdirSync(cacheDir, { recursive: true });
    const cachePath = `${cacheDir}/search-cache.json`;
    const progressPath = `${cacheDir}/progress.json`;
    const searchCache: Record<string, LessonCandidate[]> = fs.existsSync(cachePath)
      ? (JSON.parse(fs.readFileSync(cachePath, "utf8")) as Record<string, LessonCandidate[]>)
      : {};
    const progress: Record<string, ModuleResult> =
      env?.PREBUILT_FORCE === "1" || !fs.existsSync(progressPath)
        ? {}
        : (JSON.parse(fs.readFileSync(progressPath, "utf8")) as Record<string, ModuleResult>);
    // Seed from the shipped chunks so a targeted redo (below)
    // preserves every other module byte-for-byte in content and
    // never needs a full-catalog regeneration to repair a subset.
    if (Object.keys(progress).length === 0 && env?.PREBUILT_FORCE !== "1") {
      for (const subject of CATALOG_SUBJECTS) {
        const chunk = PREBUILT_CHUNKS[subject.id];
        if (!chunk) continue;
        for (const catalogModule of subject.modules) {
          const entry = chunk.modules[catalogModule.id];
          if (!entry) continue;
          progress[`${subject.id}/${catalogModule.id}`] = {
            subjectId: subject.id,
            moduleId: catalogModule.id,
            quality: entry.q,
            covered: entry.c[0],
            total: entry.c[1],
            searches: 0,
            lessons: entry.l.map(([videoId, title, channelIndex, durationSeconds, roleCode, submoduleIndex]) => ({
              videoId,
              title,
              channel: chunk.channels[channelIndex] ?? "",
              durationSeconds,
              role: ({ i: "intro", t: "theory", e: "examples", x: "exercises", r: "review" } as const)[roleCode],
              submoduleIndex,
            })),
            wallMs: 0,
          };
        }
      }
      console.log(`seeded ${Object.keys(progress).length} modules from shipped chunks`);
    }
    const redoBelow = Number(env?.PREBUILT_REDO_BELOW ?? 0) || 0;
    const redoModules = new Set(
      (env?.PREBUILT_REDO_MODULES ?? "").split(",").map((key) => key.trim()).filter(Boolean),
    );
    const previousBest: Record<string, ModuleResult> = {};
    if (redoBelow > 0 || redoModules.size > 0) {
      for (const [key, entry] of Object.entries(progress)) {
        if (entry.quality < redoBelow || redoModules.has(key)) {
          previousBest[key] = entry;
          delete progress[key];
        }
      }
      console.log(
        `redo-below ${redoBelow} + redo-modules ${redoModules.size}: ${Object.keys(previousBest).length} modules`,
      );
    }
    let cacheDirty = false;
    let persistsSinceCache = 0;
    const persist = (forceCache = false) => {
      fs.writeFileSync(progressPath, JSON.stringify(progress));
      persistsSinceCache += 1;
      if (cacheDirty && (forceCache || persistsSinceCache >= 5)) {
        fs.writeFileSync(cachePath, JSON.stringify(searchCache));
        cacheDirty = false;
        persistsSinceCache = 0;
      }
    };

    const concurrency = Math.min(6, Math.max(1, Number(env?.PREBUILT_CONCURRENCY ?? 5) || 5));
    const searchLimiter = createLimiter(concurrency);
    let networkSearches = 0;
    let cacheHits = 0;
    const search = (query: string): Promise<LessonCandidate[]> => {
      const key = `${SEARCH_COUNT}:${query}`;
      const hit = searchCache[key];
      if (hit) {
        cacheHits += 1;
        return Promise.resolve(hit);
      }
      return searchLimiter.run(async () => {
        const again = searchCache[key];
        if (again) {
          cacheHits += 1;
          return again;
        }
        networkSearches += 1;
        const result = await keylessYoutubeProvider.searchLessons(
          { query, locale: "pt-BR", count: SEARCH_COUNT },
          {},
        );
        // Keep only fields the engine + shipped data need.
        const slim = result.candidates.map((candidate) => ({
          providerId: candidate.providerId,
          externalId: candidate.externalId,
          title: candidate.title,
          description: candidate.description,
          channelTitle: candidate.channelTitle,
          url: candidate.url,
          thumbnailUrl: candidate.thumbnailUrl,
          durationSeconds: candidate.durationSeconds,
          publishedAt: candidate.publishedAt,
          attribution: candidate.attribution,
          viewCount: candidate.viewCount ?? null,
          channelId: candidate.channelId ?? null,
          ...(candidate.chapterTitles ? { chapterTitles: candidate.chapterTitles } : {}),
          verifiedChannel: candidate.verifiedChannel ?? false,
        }));
        if (slim.length > 0) {
          searchCache[key] = slim;
          cacheDirty = true;
        }
        return slim;
      });
    };

    const only = env?.PREBUILT_ONLY?.split(",").filter(Boolean);
    const subjects = CATALOG_SUBJECTS.filter((subject) => !only || only.includes(subject.id));
    const jobs = subjects.flatMap((subject) =>
      subject.modules.map((catalogModule) => ({ subject, catalogModule })),
    );
    const startedAt = Date.now();
    let done = 0;

    await mapWithConcurrency(jobs, 4, async ({ subject, catalogModule }) => {
      const key = `${subject.id}/${catalogModule.id}`;
      if (progress[key]) {
        done += 1;
        return;
      }
      const t0 = Date.now();
      const target = {
        subjectName: subject.name["pt-BR"],
        moduleName: catalogModule.name["pt-BR"],
        subtopics: catalogModule.subtopics.map((sub) => sub.name["pt-BR"]),
        level: levelFor(subject.id),
      };
      const pool: LessonCandidate[] = [];
      const seen = new Set<string>();
      const tried: string[] = [];
      let searches = 0;
      const searchBatch = async (queries: readonly string[]) => {
        const fresh = queries
          .filter((query) => !tried.includes(query))
          .slice(0, Math.max(0, MAX_PRECOMPUTE_SEARCHES - searches));
        searches += fresh.length;
        tried.push(...fresh);
        const batches = await Promise.all(
          fresh.map((query) => search(query).catch(() => [] as LessonCandidate[])),
        );
        for (const batch of batches) {
          for (const candidate of batch) {
            if (seen.has(candidate.externalId)) continue;
            seen.add(candidate.externalId);
            pool.push(candidate);
          }
        }
      };
      // Wider modules get a wider line: the hard 7 cap starved
      // 4-5-subtopic modules of practice and padded 2-subtopic
      // ones with duplicates (2026-12-22 audit).
      const cap = Math.min(9, 7 + Math.max(0, target.subtopics.length - 3));
      // Never reuse a video already shipped in another module:
      // cross-module duplicates (incl. EF<->EM recycling and a
      // 140-min intro shared by two Direito modules) were a
      // headline audit defect.
      const usedElsewhere = new Set<string>();
      for (const [otherKey, entry] of Object.entries(progress)) {
        if (otherKey === key) continue;
        for (const lesson of entry.lessons) usedElsewhere.add(lesson.videoId);
      }
      for (const entry of Object.values(previousBest)) {
        if (`${entry.subjectId}/${entry.moduleId}` === key) continue;
        for (const lesson of entry.lessons) usedElsewhere.add(lesson.videoId);
      }
      const assemble = () =>
        assembleLessonPathWithAssessment(pool, { ...target, cap, existingExternalIds: usedElsewhere });
      await searchBatch(lessonQueriesFor(target));
      let best = assemble();
      for (let round = 0; round < MAX_RETRY_ROUNDS; round += 1) {
        const { assessment } = best;
        const needsMore =
          assessment.score < Math.max(LESSON_QUALITY_BAR, redoBelow) ||
          assessment.coverage.uncoveredIndices.length > 0 ||
          assessment.missingRoles.includes("exercises") ||
          best.lessons.length < cap;
        if (!needsMore || searches >= MAX_PRECOMPUTE_SEARCHES) break;
        const retry = retryQueriesFor(
          target,
          assessment,
          tried,
          Math.min(3, MAX_PRECOMPUTE_SEARCHES - searches),
        );
        if (retry.length === 0) break;
        const poolBefore = pool.length;
        await searchBatch(retry);
        if (pool.length === poolBefore) break;
        const next = assemble();
        if (
          next.assessment.score > best.assessment.score ||
          (next.assessment.score === best.assessment.score &&
            next.lessons.length > best.lessons.length)
        ) {
          best = next;
        }
      }
      // Embed check: search still returns embed-disabled/private
      // videos (oEmbed 401). A shipped line must never contain
      // one — exclude and re-assemble from the same pool.
      for (let round = 0; round < 3; round += 1) {
        const dead: string[] = [];
        await Promise.all(
          best.lessons.map(async (lesson) => {
            const id = lesson.candidate.externalId;
            try {
              const response = await fetch(
                `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`,
              );
              if (response.status === 401 || response.status === 404) dead.push(id);
            } catch {
              /* network hiccup: keep, runtime replacement covers it */
            }
          }),
        );
        if (dead.length === 0) break;
        console.log(`[${done + 1}/${jobs.length}] ${key} dead videos excluded: ${dead.join(",")}`);
        for (const id of dead) usedElsewhere.add(id);
        best = assemble();
      }
      if (best.lessons.length === 0) {
        console.log(`[${done + 1}/${jobs.length}] ${key} EMPTY (will retry on resume)`);
        if (previousBest[key]) progress[key] = previousBest[key]!;
        done += 1;
        persist();
        return;
      }
      progress[key] = {
        subjectId: subject.id,
        moduleId: catalogModule.id,
        quality: best.assessment.score,
        covered: best.assessment.coverage.coveredIndices.length,
        total: best.assessment.coverage.total,
        searches,
        lessons: best.lessons.map((lesson) => ({
          videoId: lesson.candidate.externalId,
          title: lesson.candidate.title,
          channel: lesson.candidate.channelTitle ?? "",
          durationSeconds: lesson.candidate.durationSeconds ?? 0,
          role: lesson.role,
          submoduleIndex: lesson.submoduleIndex,
        })),
        wallMs: Date.now() - t0,
      };
      const prev = previousBest[key];
      const explicitRedo = redoModules.has(key);
      // FORCE_ACCEPT: the previous line is known-contaminated
      // (wrong language/discipline, dead video, dated news), so a
      // shorter clean line beats a longer dirty one.
      const forceAccept = env?.PREBUILT_FORCE_ACCEPT === "1";
      const soundNewLine = forceAccept
        ? best.assessment.score >= 75 && best.lessons.length >= 3
        : best.assessment.score >= 80 &&
          best.assessment.coverage.uncoveredIndices.length === 0 &&
          best.lessons.length >= 6;
      if (
        prev &&
        !(explicitRedo && soundNewLine) &&
        (prev.quality > best.assessment.score ||
          (prev.quality === best.assessment.score && prev.lessons.length > best.lessons.length))
      ) {
        progress[key] = prev;
        console.log(`[${done + 1}/${jobs.length}] ${key} kept previous q=${prev.quality}`);
      }
      done += 1;
      persist();
      console.log(
        `[${done}/${jobs.length}] ${key} q=${best.assessment.score} ` +
          `lessons=${best.lessons.length} searches=${searches} ` +
          `${Math.round((Date.now() - t0) / 100) / 10}s`,
      );
    });
    persist(true);

    /* Write generated chunks (only when every subject is present,
         so a partial PREBUILT_ONLY run never truncates shipped data
         unless it covers the whole catalog). */
    const allKeys = CATALOG_SUBJECTS.flatMap((subject) =>
      subject.modules.map((catalogModule) => `${subject.id}/${catalogModule.id}`),
    );
    const missing = allKeys.filter((key) => !progress[key]);
    const report = {
      generatedAt: new Date().toISOString(),
      catalogVersion: CATALOG_VERSION,
      modules: allKeys.length - missing.length,
      missing,
      networkSearches,
      cacheHits,
      wallMs: Date.now() - startedAt,
      qualities: Object.values(progress)
        .map((entry) => ({
          key: `${entry.subjectId}/${entry.moduleId}`,
          quality: entry.quality,
          lessons: entry.lessons.length,
          covered: entry.covered,
          total: entry.total,
          searches: entry.searches,
          wallMs: entry.wallMs,
        }))
        .sort((a, b) => a.quality - b.quality),
    };
    fs.writeFileSync(`${cacheDir}/report.json`, JSON.stringify(report, null, 2));
    console.log(
      `done modules=${report.modules}/${allKeys.length} network=${networkSearches} ` +
        `cacheHits=${cacheHits} wall=${Math.round(report.wallMs / 1000)}s`,
    );
    console.log("weakest:", JSON.stringify(report.qualities.slice(0, 15)));
    expect(missing).toEqual([]);

    const outDir = "src/catalog/prebuilt";
    fs.mkdirSync(outDir, { recursive: true });
    const generatedAt = new Date().toISOString().slice(0, 10);
    const imports: string[] = [];
    const entries: string[] = [];
    for (const subject of CATALOG_SUBJECTS) {
      const channels: string[] = [];
      const modules: Record<string, PrebuiltModule> = {};
      for (const catalogModule of subject.modules) {
        const result = progress[`${subject.id}/${catalogModule.id}`]!;
        const tuples: PrebuiltLessonTuple[] = result.lessons.map((lesson) => {
          let channelIndex = channels.indexOf(lesson.channel);
          if (channelIndex === -1) {
            channels.push(lesson.channel);
            channelIndex = channels.length - 1;
          }
          return [
            lesson.videoId,
            lesson.title,
            channelIndex,
            lesson.durationSeconds,
            ROLE_TO_CODE[lesson.role],
            lesson.submoduleIndex,
          ];
        });
        modules[catalogModule.id] = {
          q: result.quality,
          c: [result.covered, result.total],
          l: tuples,
        };
      }
      const chunk: PrebuiltSubjectChunk = { channels, modules };
      const constName = `chunk_${subject.id.replace(/-/g, "_")}`;
      fs.writeFileSync(
        `${outDir}/${subject.id}.ts`,
        `/** GENERATED prebuilt lessons for ${subject.id} — do not edit by hand. */\n` +
          `import type { PrebuiltSubjectChunk } from "../prebuilt-logic";\n\n` +
          `export const ${constName}: PrebuiltSubjectChunk = ${JSON.stringify(chunk)};\n`,
      );
      imports.push(`import { ${constName} } from "./${subject.id}";`);
      entries.push(`  "${subject.id}": ${constName},`);
    }
    fs.writeFileSync(
      `${outDir}/index.ts`,
      `/**\n * GENERATED by the prebuilt generator (see docs/MODULE-ASSEMBLY-NOTES.md\n` +
        ` * v3). Do not edit by hand; regenerate at APK milestones with\n` +
        ` * PREBUILT_GENERATE=1 (prebuilt-generator.live.test.ts).\n */\n` +
        `import type { PrebuiltSubjectChunk } from "../prebuilt-logic";\n` +
        `${imports.join("\n")}\n\n` +
        `export const PREBUILT_VERSION = 1;\n` +
        `export const PREBUILT_GENERATED_AT = "${generatedAt}";\n` +
        `export const PREBUILT_CATALOG_VERSION = ${CATALOG_VERSION};\n` +
        `export const PREBUILT_CHUNKS: Record<string, PrebuiltSubjectChunk> = {\n` +
        `${entries.join("\n")}\n};\n`,
    );
  }, 3_600_000);
});
