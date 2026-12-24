import { describe, expect, it, vi } from "vitest";

import type { LessonCandidate, QuestionCandidate } from "@study-platform/discovery";
import type { FlashcardDraft, QuestionDraft } from "@study-platform/ai";

import {
  deriveStatus,
  filterLessonsForModule,
  isModuleIncomplete,
  moduleProgress,
  nextModuleByProgress,
  prepareModules,
  previewOptions,
  MAX_AI_CALLS_PER_RUN,
  MAX_MODULES_PER_RUN,
  type ModulePrepDeps,
  type ModuleTarget,
} from "./module-prep-logic";

function lesson(partial: Partial<LessonCandidate>): LessonCandidate {
  return {
    providerId: "keyless-youtube",
    externalId: Math.random().toString(36).slice(2),
    title: "Funções aula completa",
    description: null,
    channelTitle: "Canal",
    url: "https://youtube.com/watch?v=x",
    thumbnailUrl: "https://img/x.jpg",
    durationSeconds: 1200,
    publishedAt: null,
    attribution: "YouTube",
    ...partial,
  };
}

function target(partial: Partial<ModuleTarget> = {}): ModuleTarget {
  return {
    catalogSubjectId: null,
    catalogModuleId: null,
    subjectName: "Matemática",
    moduleName: "Funções",
    subtopics: ["Função afim", "Função quadrática"],
    enemDiscipline: "matematica",
    profileSubjectId: "subject-1",
    profileTopicId: "topic-1",
    existing: {
      lessonExternalIds: new Set(),
      lessonTitles: new Set(),
      questionPrompts: new Set(),
      flashcardFronts: new Set(),
      lessons: 0,
      questions: 0,
      flashcards: 0,
    },
    ...partial,
  };
}

const mcDraft = (prompt: string): QuestionDraft =>
  ({
    type: "multiple_choice",
    prompt,
    explanation: "porque sim",
    difficulty: "medium",
    payload: { options: ["a", "b"], correctIndex: 0 },
  }) as QuestionDraft;

const enemCandidate = (prompt: string): QuestionCandidate =>
  ({
    providerId: "enem",
    externalId: prompt,
    type: "multiple_choice",
    prompt,
    explanation: null,
    difficulty: "medium",
    payload: { options: ["a", "b"], correctIndex: 1 },
    category: "matematica",
    attribution: "ENEM",
    license: "GPL-2.0",
    sourceUrl: null,
    hasImages: false,
  }) as QuestionCandidate;

function deps(partial: Partial<ModulePrepDeps> = {}): ModulePrepDeps {
  return {
    searchLessons: vi.fn(async () => [
      lesson({ externalId: "v1", title: "Matemática Funções aula 1" }),
      lesson({ externalId: "v2", title: "Função afim explicada" }),
      lesson({ externalId: "v3", title: "Função quadrática passo a passo" }),
      lesson({ externalId: "v4", title: "Funções exercícios resolvidos" }),
    ]),
    saveLessons: vi.fn(async (_t, lessons) => lessons.length),
    searchEnemQuestions: vi.fn(async () => [enemCandidate("q1"), enemCandidate("q2")]),
    saveEnemQuestions: vi.fn(async (_t, questions) => questions.length),
    generateQuestions: vi.fn(async () => [mcDraft("ai q1")]),
    saveAiQuestions: vi.fn(async (_t, drafts) => drafts.length),
    generateFlashcards: vi.fn(async (): Promise<FlashcardDraft[]> => [
      { front: "O que é função?", back: "Relação entre conjuntos" },
      { front: "Função afim?", back: "f(x)=ax+b" },
    ]),
    saveFlashcards: vi.fn(async (_t, drafts) => drafts.length),
    ...partial,
  };
}

describe("filterLessonsForModule", () => {
  it("rejects compilations, lives, shorts, marathons and bad durations", () => {
    const picked = filterLessonsForModule(
      [
        lesson({ externalId: "a", title: "Funções compilado completo", durationSeconds: 3600 }),
        lesson({ externalId: "b", title: "Funções ao vivo", durationSeconds: 1200 }),
        lesson({ externalId: "c", title: "Funções #shorts", durationSeconds: 45 }),
        lesson({ externalId: "d", title: "Maratona de Funções", durationSeconds: 7200 }),
        lesson({ externalId: "e", title: "Funções aula", durationSeconds: 60 }),
        lesson({ externalId: "f", title: "Funções aula longa demais", durationSeconds: 20000 }),
        lesson({ externalId: "g", title: "Matemática Funções aula boa", durationSeconds: 1500 }),
      ],
      { subjectName: "Matemática", moduleName: "Funções" },
    );
    expect(picked.map((entry) => entry.externalId)).toEqual(["g"]);
  });

  it("requires module relevance and dedups by id and normalized title", () => {
    const picked = filterLessonsForModule(
      [
        lesson({ externalId: "a", title: "Matemática básica para iniciantes" }),
        lesson({ externalId: "b", title: "Funções — Aula 1" }),
        lesson({ externalId: "b", title: "Funções — Aula 1" }),
        lesson({ externalId: "c", title: "funcoes aula 1" }),
        lesson({ externalId: "d", title: "Função quadrática completa" }),
      ],
      {
        subjectName: "Matemática",
        moduleName: "Funções",
        subtopics: ["Função quadrática"],
        existingTitles: new Set(["funcoes aula 1"]),
      },
    );
    expect(picked.map((entry) => entry.externalId)).toEqual(["d"]);
  });

  it("caps results and prefers relevance + sane duration", () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      lesson({ externalId: `v${i}`, title: `Funções aula ${i}`, durationSeconds: 1200 }),
    );
    expect(
      filterLessonsForModule(many, { subjectName: "Matemática", moduleName: "Funções" }),
    ).toHaveLength(7);
  });
});

describe("prepareModules pipeline", () => {
  it("populates lessons and ENEM questions; flashcards lazy in background", async () => {
    const d = deps();
    const statuses: string[] = [];
    const [outcome] = await prepareModules([target()], {
      ...d,
      onStatus: (_id, record) => {
        statuses.push(record.status);
      },
    });
    expect(outcome?.status).toBe("ready");
    expect(outcome?.lessonsAdded).toBe(4);
    expect(outcome?.questionsAdded).toBe(2);
    expect(outcome?.missing).toEqual([]);
    expect(statuses[0]).toBe("preparing");
    expect(statuses).toContain("ready");
    // Flashcards are decoupled: ready does not wait for them, the
    // background task still generates near-use cards.
    await expect(outcome?.flashcardsTask).resolves.toBe(2);
    expect(d.generateQuestions).not.toHaveBeenCalled(); // ENEM covered it
  });

  it("partial failure keeps what succeeded and reports missing parts", async () => {
    const d = deps({
      searchLessons: vi.fn(async () => {
        throw new Error("offline");
      }),
      generateFlashcards: vi.fn(async () => {
        throw new Error("rate limit");
      }),
    });
    const [outcome] = await prepareModules([target()], d);
    expect(outcome?.status).toBe("partial");
    expect(outcome?.questionsAdded).toBe(2);
    // Flashcards never appear in missing (lazy, decoupled in v3).
    expect(outcome?.missing).toEqual(["lessons"]);
    expect(outcome?.flashcardsDeferred).toBe(true);
  });

  it("respects the keyless AI call budget across modules", async () => {
    const d = deps({
      searchEnemQuestions: vi.fn(async () => []),
    });
    const targets = Array.from({ length: 5 }, (_, i) =>
      target({ profileTopicId: `topic-${i}`, moduleName: `Funções ${i}` }),
    );
    const outcomes = await prepareModules(targets, d);
    const aiCalls =
      (d.generateQuestions as ReturnType<typeof vi.fn>).mock.calls.length +
      (d.generateFlashcards as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(aiCalls).toBeLessThanOrEqual(MAX_AI_CALLS_PER_RUN);
    expect(outcomes.some((outcome) => outcome.flashcardsDeferred)).toBe(true);
  });

  it("skips parts already present and dedups against existing content", async () => {
    const d = deps();
    const existing = target({
      existing: {
        lessonExternalIds: new Set(["v1"]),
        lessonTitles: new Set(),
        questionPrompts: new Set(["q1"]),
        flashcardFronts: new Set(["o que e funcao"]),
        lessons: 7,
        questions: 5,
        flashcards: 6,
      },
    });
    const [outcome] = await prepareModules([existing], d);
    expect(outcome?.status).toBe("ready");
    expect(d.searchLessons).not.toHaveBeenCalled();
    expect(d.searchEnemQuestions).not.toHaveBeenCalled();
    expect(d.generateFlashcards).not.toHaveBeenCalled();
  });

  it("defers modules beyond the per-run cap as partial", async () => {
    const d = deps();
    const targets = Array.from({ length: MAX_MODULES_PER_RUN + 2 }, (_, i) =>
      target({ profileTopicId: `topic-${i}` }),
    );
    const outcomes = await prepareModules(targets, d);
    expect(outcomes).toHaveLength(MAX_MODULES_PER_RUN + 2);
    expect(
      outcomes.slice(MAX_MODULES_PER_RUN).every((outcome) => outcome.status === "partial"),
    ).toBe(true);
    // In-run modules: 4 broad initial queries each (intro + 2
    // submodules + exercises), searched concurrently.
    expect((d.searchLessons as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      MAX_MODULES_PER_RUN * 4,
    );
  });

  it("prebuilt catalog module: lessons instant, zero live search", async () => {
    const d = deps({
      searchLessons: vi.fn(async () => {
        throw new Error("must not search: prebuilt line ships in the app");
      }),
    });
    const [outcome] = await prepareModules(
      [
        target({
          catalogSubjectId: "matematica",
          catalogModuleId: "mat-funcoes",
          subtopics: [
            "Função afim",
            "Função quadrática",
            "Função exponencial e logaritmos",
            "Leitura de gráficos",
          ],
        }),
      ],
      d,
    );
    expect(d.searchLessons).not.toHaveBeenCalled();
    expect(outcome?.lessonsAdded).toBeGreaterThan(0);
    expect(outcome?.lessonSearches).toBe(0);
    expect(outcome?.lessonQuality).toBeGreaterThan(0);
    expect(outcome?.status).toBe("ready");
  });

  it("explicit complete tops up a short prebuilt line with live search", async () => {
    const d = deps();
    const [outcome] = await prepareModules(
      [
        target({
          catalogSubjectId: "ingles-ef",
          catalogModuleId: "ief-leitura",
          subjectName: "Inglês",
          moduleName: "Leitura",
          subtopics: ["Estratégias de leitura", "Cognatos e vocabulário em contexto"],
          enemDiscipline: null,
        }),
      ],
      d,
      { explicit: true },
    );
    // Prebuilt line is short (3 clean English lessons after the
    // 2026-12-22 audit removed generic-reading filler); explicit
    // mode live-searches to top up toward a full line.
    expect(d.searchLessons).toHaveBeenCalled();
    expect(outcome?.lessonsAdded).toBeGreaterThanOrEqual(3);
    expect(outcome?.flashcardsDeferred).toBe(false);
  });

  it("isModuleIncomplete: flashcards and short prebuilt lines never queue", () => {
    const base = {
      lessonExternalIds: new Set<string>(),
      lessonTitles: new Set<string>(),
      questionPrompts: new Set<string>(),
      flashcardFronts: new Set<string>(),
      lessons: 3,
      questions: 5,
      flashcards: 0,
    };
    expect(
      isModuleIncomplete({
        catalogSubjectId: "matematica",
        catalogModuleId: "mat-funcoes",
        existing: base,
      }),
    ).toBe(false);
    expect(
      isModuleIncomplete(
        { catalogSubjectId: "matematica", catalogModuleId: "mat-funcoes", existing: base },
        { explicit: true },
      ),
    ).toBe(true);
    expect(
      isModuleIncomplete({
        catalogSubjectId: null,
        catalogModuleId: null,
        existing: { ...base, questions: 0 },
      }),
    ).toBe(true);
  });
});

describe("answer hiding + progress", () => {
  it("previewOptions exposes option texts with no correct-answer signal", () => {
    const options = previewOptions({ options: ["a", "b", "c"], correctIndex: 2 });
    expect(options).toEqual(["a", "b", "c"]);
    expect(JSON.stringify(options)).not.toContain("correct");
    expect(previewOptions({ correct: true })).toEqual([]);
    expect(previewOptions(null)).toEqual([]);
  });

  it("deriveStatus and moduleProgress", () => {
    expect(deriveStatus({ lessons: 1, questions: 1, flashcards: 1 })).toBe("ready");
    // V3: flashcards are lazy — ready without them.
    expect(deriveStatus({ lessons: 1, questions: 1, flashcards: 0 })).toBe("ready");
    expect(deriveStatus({ lessons: 1, questions: 0, flashcards: 1 })).toBe("partial");
    const progress = moduleProgress({
      lessons: [{ completedAt: "2026-01-01T00:00:00.000Z" }, { completedAt: null }],
      questions: 5,
      flashcards: [{ dueAt: "2026-01-01T00:00:00.000Z" }, { dueAt: "2999-01-01T00:00:00.000Z" }],
      nowIso: "2026-06-01T00:00:00.000Z",
    });
    expect(progress.lessonsCompleted).toBe(1);
    expect(progress.flashcardsDue).toBe(1);
    expect(progress.fraction).toBeCloseTo(0.65);
  });

  it("nextModuleByProgress picks first incomplete module", () => {
    const done = moduleProgress({
      lessons: [{ completedAt: "2026-01-01T00:00:00.000Z" }],
      questions: 1,
      flashcards: [],
      nowIso: "2026-06-01T00:00:00.000Z",
    });
    const pending = moduleProgress({
      lessons: [{ completedAt: null }],
      questions: 0,
      flashcards: [],
      nowIso: "2026-06-01T00:00:00.000Z",
    });
    expect(nextModuleByProgress([{ progress: done }, { progress: pending }])?.progress).toBe(
      pending,
    );
    expect(nextModuleByProgress([])).toBeNull();
  });
});

describe("expanded bank in module preparation", () => {
  const expandedCandidate = (prompt: string): QuestionCandidate =>
    ({
      ...enemCandidate(prompt),
      providerId: "expanded-bank",
      attribution: "FUVEST 2023",
      banca: "fuvest",
      year: 2023,
      subjects: ["matematica"],
    }) as QuestionCandidate;

  it("races expanded bank + ENEM in parallel, expanded picks win, no AI", async () => {
    const order: string[] = [];
    const d = deps({
      searchExpandedQuestions: vi.fn(async () => {
        order.push("expanded");
        return Array.from({ length: 6 }, (_, i) => expandedCandidate(`exp q${i}`));
      }),
      saveExpandedQuestions: vi.fn(async (_t, questions) => questions.length),
      searchEnemQuestions: vi.fn(async () => {
        order.push("enem");
        return [enemCandidate("enem q")];
      }),
      generateQuestions: vi.fn(async () => {
        order.push("ai");
        return [mcDraft("ai q")];
      }),
    });
    const outcomes = await prepareModules([target()], d);
    expect(outcomes[0]?.questionsAdded).toBe(5);
    expect(order).toContain("expanded");
    expect(order).toContain("enem");
    expect(order).not.toContain("ai");
    expect(d.generateQuestions).not.toHaveBeenCalled();
  });

  it("tops up a partial expanded result with ENEM, AI only when still empty", async () => {
    const d = deps({
      searchExpandedQuestions: vi.fn(async () => [expandedCandidate("exp q1")]),
      saveExpandedQuestions: vi.fn(async (_t, questions) => questions.length),
    });
    const outcomes = await prepareModules([target()], d);
    expect(outcomes[0]?.questionsAdded).toBe(3);
    expect(d.searchEnemQuestions).toHaveBeenCalled();
    expect(d.generateQuestions).not.toHaveBeenCalled();
  });

  it("falls through to AI when expanded and ENEM produce nothing", async () => {
    const d = deps({
      searchExpandedQuestions: vi.fn(async () => []),
      saveExpandedQuestions: vi.fn(async () => 0),
      searchEnemQuestions: vi.fn(async () => []),
    });
    const outcomes = await prepareModules([target()], d);
    expect(outcomes[0]?.questionsAdded).toBe(1);
    expect(d.generateQuestions).toHaveBeenCalled();
  });
});
