import { describe, expect, it } from "vitest";

import { CATALOG_SUBJECTS, CATALOG_TRACKS, CATALOG_VERSION } from "./catalog-data";
import { LESSON_QUALITY_BAR, ROLE_ORDER } from "./lesson-path-logic";
import { PREBUILT_CATALOG_VERSION, PREBUILT_CHUNKS } from "./prebuilt";
import {
  hasPrebuiltLine,
  prebuiltLine,
  prebuiltModule,
  prebuiltStats,
  questionRecipeFor,
  PREBUILT_GENERATED_AT,
  PREBUILT_ROLE_CODES,
  PREBUILT_VERSION,
  YOUTUBE_VIDEO_ID_PATTERN,
} from "./prebuilt-logic";

/**
 * Shipped prebuilt knowledge integrity (v3): every catalog module
 * of every track must already know its learning line, so tapping a
 * subject offers lessons instantly with zero live search.
 */
describe("prebuilt data integrity", () => {
  it("covers every catalog subject and module (13 tracks, 30 subjects, 138 modules)", () => {
    expect(CATALOG_TRACKS).toHaveLength(13);
    expect(CATALOG_SUBJECTS).toHaveLength(30);
    const modules = CATALOG_SUBJECTS.flatMap((subject) => subject.modules);
    expect(modules).toHaveLength(138);
    for (const subject of CATALOG_SUBJECTS) {
      expect(PREBUILT_CHUNKS[subject.id], subject.id).toBeDefined();
      for (const catalogModule of subject.modules) {
        expect(
          hasPrebuiltLine(subject.id, catalogModule.id),
          `${subject.id}/${catalogModule.id}`,
        ).toBe(true);
      }
    }
    // No orphan chunks/modules outside the catalog.
    expect(Object.keys(PREBUILT_CHUNKS).sort()).toEqual(
      CATALOG_SUBJECTS.map((subject) => subject.id).sort(),
    );
    for (const subject of CATALOG_SUBJECTS) {
      expect(Object.keys(PREBUILT_CHUNKS[subject.id]!.modules).sort()).toEqual(
        subject.modules.map((catalogModule) => catalogModule.id).sort(),
      );
    }
  });

  it("is versioned against the catalog it was generated from", () => {
    expect(PREBUILT_VERSION).toBeGreaterThanOrEqual(1);
    expect(PREBUILT_GENERATED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PREBUILT_CATALOG_VERSION).toBe(CATALOG_VERSION);
  });

  it("every lesson tuple is well-formed, deduplicated and in learning-line order", () => {
    for (const subject of CATALOG_SUBJECTS) {
      const chunk = PREBUILT_CHUNKS[subject.id]!;
      for (const catalogModule of subject.modules) {
        const entry = chunk.modules[catalogModule.id]!;
        const where = `${subject.id}/${catalogModule.id}`;
        expect(entry.l.length, where).toBeGreaterThan(0);
        expect(entry.l.length, where).toBeLessThanOrEqual(9);
        expect(entry.q, where).toBeGreaterThanOrEqual(0);
        expect(entry.q, where).toBeLessThanOrEqual(100);
        expect(entry.c[1], where).toBe(catalogModule.subtopics.length);
        expect(entry.c[0], where).toBeLessThanOrEqual(entry.c[1]);
        const ids = new Set<string>();
        let lastRoleOrder = -1;
        let lastTheorySubmodule = -1;
        for (const [videoId, title, channelIndex, duration, roleCode, submoduleIndex] of entry.l) {
          expect(videoId, where).toMatch(YOUTUBE_VIDEO_ID_PATTERN);
          expect(ids.has(videoId), `${where} duplicate ${videoId}`).toBe(false);
          ids.add(videoId);
          expect(title.trim().length, where).toBeGreaterThan(0);
          expect(chunk.channels[channelIndex], where).toBeDefined();
          expect(duration, where).toBeGreaterThanOrEqual(0);
          const role = PREBUILT_ROLE_CODES[roleCode];
          expect(role, where).toBeDefined();
          // Learning line: intro -> theory (submodule order) ->
          // examples -> exercises -> review, never backwards.
          expect(ROLE_ORDER[role], `${where} role order`).toBeGreaterThanOrEqual(lastRoleOrder);
          lastRoleOrder = ROLE_ORDER[role];
          if (role === "theory" && submoduleIndex >= 0) {
            expect(submoduleIndex, `${where} theory submodule order`).toBeGreaterThanOrEqual(
              lastTheorySubmodule,
            );
            lastTheorySubmodule = submoduleIndex;
          }
          expect(submoduleIndex, where).toBeGreaterThanOrEqual(-1);
          expect(submoduleIndex, where).toBeLessThan(catalogModule.subtopics.length);
        }
      }
    }
  });

  it("quality distribution meets the bar (weakest modules stay visible)", () => {
    const stats = prebuiltStats(LESSON_QUALITY_BAR);
    expect(stats.subjects).toBe(30);
    expect(stats.modules).toBe(138);
    expect(stats.lessons).toBeGreaterThan(138 * 5);
    expect(stats.qualityMedian).toBeGreaterThanOrEqual(LESSON_QUALITY_BAR);
    expect(stats.qualityMean).toBeGreaterThanOrEqual(LESSON_QUALITY_BAR);
    // Below-bar modules are reported, not hidden; the shipped set
    // must keep them a small minority after extra precompute rounds.
    expect(stats.belowBar.length).toBeLessThanOrEqual(12);
  });

  it("decodes a line ready to save, deriving URL/thumbnail from the id", () => {
    const subject = CATALOG_SUBJECTS[0]!;
    const catalogModule = subject.modules[0]!;
    const line = prebuiltLine(
      subject.id,
      catalogModule.id,
      catalogModule.subtopics.map((sub) => sub.name["pt-BR"]),
    );
    expect(line).not.toBeNull();
    expect(line!.lessons.map((lesson) => lesson.step)).toEqual(
      line!.lessons.map((_, index) => index + 1),
    );
    for (const lesson of line!.lessons) {
      expect(lesson.candidate.url).toBe(
        `https://www.youtube.com/watch?v=${lesson.candidate.externalId}`,
      );
      expect(lesson.candidate.thumbnailUrl).toContain(lesson.candidate.externalId);
      if (lesson.submoduleIndex >= 0) {
        expect(lesson.submoduleName).toBe(
          catalogModule.subtopics[lesson.submoduleIndex]!.name["pt-BR"],
        );
      }
    }
    expect(prebuiltLine(null, null)).toBeNull();
    expect(prebuiltLine(subject.id, "no-such-module")).toBeNull();
    expect(prebuiltModule(null, catalogModule.id)).toBeNull();
  });

  it("question recipe ships selection only, never question content", () => {
    const recipe = questionRecipeFor({
      catalogSubjectId: "matematica",
      subjectName: "Matemática",
      moduleName: "Funções",
      subtopics: ["Função afim", "Função quadrática"],
      enemDiscipline: "matematica",
      trackId: "enem",
      wanted: 5,
    });
    expect(recipe.materia).toBeTruthy();
    expect(recipe.bancas.length).toBeGreaterThan(0);
    expect(recipe.keyword).toContain("Função afim");
    expect(recipe.keyword).toContain("Funções");
    expect(recipe.seed).toContain("Funções");
    expect(recipe.fetchCount).toBeGreaterThanOrEqual(5);
    expect(recipe.fetchCount).toBeLessThanOrEqual(20);
    const ef = questionRecipeFor({
      catalogSubjectId: "matematica-ef",
      subjectName: "Matemática",
      moduleName: "Números",
      enemDiscipline: null,
      wanted: 5,
    });
    expect(ef.bancas.length).toBeGreaterThan(0);
    // Slice 8: vestibulinho module recipes draw the institution
    // pool (own banca first), never ENEM/vestibular bancas.
    const etec = questionRecipeFor({
      catalogSubjectId: "matematica-ef",
      subjectName: "Matemática",
      moduleName: "Números",
      enemDiscipline: null,
      trackId: "vestibulinho-etec",
      wanted: 5,
    });
    expect(etec.bancas[0]).toBe("etec");
    expect(etec.bancas).not.toContain("enem_inep");
    expect(etec.bancas).not.toContain("fuvest");
    const faetec = questionRecipeFor({
      catalogSubjectId: "portugues-ef",
      subjectName: "Português",
      moduleName: "Leitura",
      enemDiscipline: null,
      trackId: "vestibulinho-faetec",
      wanted: 5,
    });
    expect(faetec.bancas).toContain("etec"); // similar pool, labeled in UI
    expect(faetec.bancas).not.toContain("enem_inep");
  });
});
