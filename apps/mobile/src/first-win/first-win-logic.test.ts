import { describe, expect, it } from "vitest";

import { CATALOG_TRACKS } from "../catalog/catalog-data";
import { deriveStatus, isModuleIncomplete } from "../catalog/module-prep-logic";
import { drawChallenge, drawSimulado, publicQuestionView } from "../practice/practice-logic";
import { nextOnboardingState, parseOnboardingState } from "../refinement/refinement2c-logic";
import { STARTER_PACKS } from "./first-win-content";
import {
  appendFunnel,
  calibrationFor,
  canArmFirstWin,
  firstLessonTitleForTrack,
  firstWeekArc,
  firstWinHomeMode,
  isStarterContent,
  packForTrack,
  packIdForTrack,
  parseFirstWinState,
  STARTER_AI_PROVIDER,
  type FirstWinState,
} from "./first-win-logic";

const armedState = (patch: Partial<FirstWinState> = {}): FirstWinState => ({
  version: 1,
  status: "armed",
  trackId: "enem",
  packId: "mat-operacoes",
  chosenAt: "2026-12-23T12:00:00.000Z",
  chosenDateKey: "2026-12-23",
  step: "concept",
  answered: [],
  reserveAnswered: [],
  questionIds: ["q1", "q2", "q3", "q4", "q5", "q6"],
  flashcardIds: ["c1", "c2", "c3"],
  tomorrowLesson: null,
  intentionId: null,
  reminder: null,
  wonAt: null,
  funnel: [{ event: "armed", at: "2026-12-23T12:00:00.000Z" }],
  ...patch,
});

describe("starter packs", () => {
  it("maps all 13 tracks to the 3 packs by first module", () => {
    expect(CATALOG_TRACKS).toHaveLength(13);
    for (const track of CATALOG_TRACKS) {
      expect(packForTrack(track.id), track.id).not.toBeNull();
    }
    expect(packIdForTrack("enem")).toBe("mat-operacoes");
    expect(packIdForTrack("vestibulares")).toBe("mat-operacoes");
    expect(packIdForTrack("ensino-medio")).toBe("mat-operacoes");
    expect(packIdForTrack("concursos")).toBe("por-ideia-central");
    expect(packIdForTrack("ensino-fundamental")).toBe("pef-inferencia");
    expect(packIdForTrack("vestibulinho-etec")).toBe("pef-inferencia");
    expect(packIdForTrack("vestibulinho-epcar")).toBe("pef-inferencia");
    expect(packIdForTrack("unknown-track")).toBeNull();
    expect(packIdForTrack("vestibulinho-inventado")).toBeNull();
  });

  it("each pack is complete, bilingual, original warm-up content", () => {
    expect(STARTER_PACKS).toHaveLength(3);
    for (const pack of STARTER_PACKS) {
      expect(pack.questions).toHaveLength(6);
      expect(pack.flashcards).toHaveLength(3);
      for (const locale of ["pt-BR", "en-US"] as const) {
        const words = pack.concept[locale].split(/\s+/).length;
        expect(words, `${pack.id} ${locale}`).toBeGreaterThanOrEqual(70);
        expect(words, `${pack.id} ${locale}`).toBeLessThanOrEqual(130);
        expect(pack.workedExample[locale].length).toBeGreaterThan(10);
        expect(pack.trap[locale].length).toBeGreaterThan(10);
        for (const question of pack.questions) {
          expect(question.prompt[locale].length).toBeGreaterThan(5);
          expect(question.options[locale]).toHaveLength(4);
          expect(new Set(question.options[locale]).size).toBe(4);
          expect(question.correctIndex).toBeGreaterThanOrEqual(0);
          expect(question.correctIndex).toBeLessThan(4);
          expect(question.explanation[locale].length).toBeGreaterThan(10);
          // Never labeled as banca/official material.
          expect(question.prompt[locale]).not.toMatch(/ENEM|banca|vestibular 20\d\d/i);
        }
        for (const card of pack.flashcards) {
          expect(card.front[locale].length).toBeGreaterThan(5);
          expect(card.back[locale].length).toBeGreaterThan(5);
          // Flashcard fronts never leak their backs.
          expect(card.front[locale]).not.toContain(card.back[locale]);
        }
      }
    }
  });

  it("pack modules match each track group's first module", () => {
    expect(packForTrack("enem")).toMatchObject({
      catalogSubjectId: "matematica",
      catalogModuleId: "mat-basica",
    });
    expect(packForTrack("concursos")).toMatchObject({
      catalogSubjectId: "portugues",
      catalogModuleId: "por-interpretacao",
    });
    expect(packForTrack("vestibulinho-cotuca")).toMatchObject({
      catalogSubjectId: "portugues-ef",
      catalogModuleId: "pef-leitura",
    });
  });

  it("every track card can name its first lesson", () => {
    for (const track of CATALOG_TRACKS) {
      expect(firstLessonTitleForTrack(track.id), track.id).toBeTruthy();
    }
    expect(firstLessonTitleForTrack("nope")).toBeNull();
  });
});

describe("arming safety (existing profiles)", () => {
  it("arms only a fresh profile at the moment of choice", () => {
    expect(canArmFirstWin({ onboardingStep: null, hasSubjects: false, hasGoal: false })).toBe(true);
    expect(canArmFirstWin({ onboardingStep: "goal", hasSubjects: false, hasGoal: false })).toBe(
      true,
    );
    // "Só explorar" then choosing later, still with nothing added.
    expect(canArmFirstWin({ onboardingStep: "skipped", hasSubjects: false, hasGoal: false })).toBe(
      true,
    );
  });

  it("never arms existing, preparing, ready, done, or imported profiles", () => {
    for (const step of ["preparing", "ready", "done"] as const) {
      expect(canArmFirstWin({ onboardingStep: step, hasSubjects: false, hasGoal: false })).toBe(
        false,
      );
    }
    // Imported profile: subjects present, no local goal/onboarding.
    expect(canArmFirstWin({ onboardingStep: null, hasSubjects: true, hasGoal: false })).toBe(false);
    // Imported preparing without a local track must not break or arm.
    expect(canArmFirstWin({ onboardingStep: "preparing", hasSubjects: true, hasGoal: false })).toBe(
      false,
    );
    expect(canArmFirstWin({ onboardingStep: null, hasSubjects: false, hasGoal: true })).toBe(false);
    expect(canArmFirstWin({ onboardingStep: "skipped", hasSubjects: true, hasGoal: false })).toBe(
      false,
    );
  });
});

describe("state parse + onboarding preservation", () => {
  it("round-trips the versioned field and rejects junk", () => {
    const state = armedState();
    expect(parseFirstWinState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseFirstWinState(null)).toBeNull();
    expect(parseFirstWinState({ version: 2 })).toBeNull();
    expect(parseFirstWinState({ ...state, packId: "nope" })).toBeNull();
    expect(parseFirstWinState({ ...state, chosenDateKey: "23/12/2026" })).toBeNull();
    // Unknown extra fields are discarded, known ones kept.
    const parsed = parseFirstWinState({ ...state, surprise: true });
    expect(parsed).toEqual(state);
    // Theory item 2: plan ids parse; legacy "wake" still parses.
    expect(parseFirstWinState({ ...state, intentionId: "after-lunch" })?.intentionId).toBe(
      "after-lunch",
    );
    expect(parseFirstWinState({ ...state, intentionId: "wake" })?.intentionId).toBe("wake");
    expect(parseFirstWinState({ ...state, intentionId: "whenever" })?.intentionId).toBeNull();
  });

  it("onboarding parse keeps firstWin; transitions never drop it", () => {
    const state = armedState();
    const onboarding = parseOnboardingState({
      step: "preparing",
      trackId: "enem",
      decisions: 1,
      updatedAt: "2026-12-23T12:00:00.000Z",
      firstWin: state,
    });
    expect(onboarding?.firstWin).toEqual(state);
    for (const action of ["choose-goal", "modules-ready", "finish", "skip", "resume"] as const) {
      expect(
        nextOnboardingState(onboarding, action, "enem", "2026-12-24T00:00:00.000Z").firstWin,
      ).toEqual(state);
    }
    // Pre-update profiles have no field: parse yields null, not a guess.
    expect(
      parseOnboardingState({ step: "preparing", trackId: "enem", decisions: 1, updatedAt: "" })
        ?.firstWin,
    ).toBeNull();
  });

  it("funnel appends each event once and stays capped", () => {
    const funnel = appendFunnel([{ event: "armed", at: "a" }], "armed", "b");
    expect(funnel).toHaveLength(1);
    expect(appendFunnel(funnel, "won", "c")).toHaveLength(2);
  });
});

describe("calibration + first-week arc", () => {
  it("3 correct is 'steady' (started), never a mastery claim", () => {
    expect(calibrationFor([true, true, true])).toBe("steady");
    expect(calibrationFor([true, true, false])).toBe("building");
    expect(calibrationFor([true, false, false])).toBe("supported");
    expect(calibrationFor([])).toBe("supported");
  });

  it("day 1 of 7 is endowed on day 0; D1/D3/D7 milestones read correctly", () => {
    const day0 = firstWeekArc({
      chosenDateKey: "2026-12-23",
      todayKey: "2026-12-23",
      won: true,
      flashcardsReviewed: false,
    });
    expect(day0.dayOffset).toBe(0);
    expect(day0.dayOfSeven).toBe(1);
    expect(day0.milestones.map((m) => [m.id, m.state])).toEqual([
      ["win", "done"],
      ["flashcards", "upcoming"],
      ["milestone", "upcoming"],
      ["recap", "upcoming"],
    ]);
    const day1 = firstWeekArc({
      chosenDateKey: "2026-12-23",
      todayKey: "2026-12-24",
      won: true,
      flashcardsReviewed: false,
    });
    expect(day1.todayKind).toBe("flashcards");
    expect(day1.dayOfSeven).toBe(2);
    const day3 = firstWeekArc({
      chosenDateKey: "2026-12-23",
      todayKey: "2026-12-26",
      won: true,
      flashcardsReviewed: true,
    });
    expect(day3.todayKind).toBe("milestone");
    expect(day3.milestones[1]?.state).toBe("done");
    const day7 = firstWeekArc({
      chosenDateKey: "2026-12-23",
      todayKey: "2026-12-30",
      won: true,
      flashcardsReviewed: true,
    });
    expect(day7.todayKind).toBe("recap");
    expect(day7.dayOfSeven).toBe(7);
    const after = firstWeekArc({
      chosenDateKey: "2026-12-23",
      todayKey: "2027-01-05",
      won: true,
      flashcardsReviewed: true,
    });
    expect(after.todayKind).toBeNull();
    expect(after.dayOfSeven).toBe(7);
  });

  it("home mode: session1 until win, week through day 7, skipped releases", () => {
    expect(firstWinHomeMode(null, "2026-12-23")).toBe("none");
    expect(firstWinHomeMode(armedState(), "2026-12-23")).toBe("session1");
    expect(firstWinHomeMode(armedState({ status: "in-progress" }), "2026-12-25")).toBe("session1");
    expect(firstWinHomeMode(armedState({ status: "won" }), "2026-12-30")).toBe("week");
    expect(firstWinHomeMode(armedState({ status: "won" }), "2026-12-31")).toBe("none");
    expect(firstWinHomeMode(armedState({ status: "skipped" }), "2026-12-23")).toBe("none");
  });
});

describe("starter content exclusions", () => {
  it("isStarterContent matches only the warm-up provenance", () => {
    expect(isStarterContent({ aiProvider: STARTER_AI_PROVIDER })).toBe(true);
    expect(isStarterContent({ aiProvider: "expanded-bank" })).toBe(false);
    expect(isStarterContent({ aiProvider: null })).toBe(false);
    expect(isStarterContent({})).toBe(false);
  });

  it("starter-only counts do not complete a module", () => {
    // existingIndex excludes starter from counts, so a module with
    // lessons + only warm-up questions stays partial/incomplete.
    expect(deriveStatus({ lessons: 7, questions: 0, flashcards: 0 })).toBe("partial");
    expect(
      isModuleIncomplete(
        {
          catalogSubjectId: "matematica",
          catalogModuleId: "mat-basica",
          existing: {
            lessonExternalIds: new Set(),
            lessonTitles: new Set(),
            questionPrompts: new Set(["warm-up"]),
            flashcardFronts: new Set(),
            lessons: 7,
            lessonDetails: [],
            questions: 0,
            flashcards: 0,
          },
        },
        { explicit: true },
      ),
    ).toBe(true);
  });

  it("never enters Desafie-se or Simulado draws", () => {
    const starter = {
      id: "starter-1",
      subjectId: "mat",
      topicId: "mod-1",
      difficulty: "hard" as const,
      aiProvider: STARTER_AI_PROVIDER,
    };
    const hard = Array.from({ length: 6 }, (_, i) => ({
      id: `hard-${i}`,
      subjectId: "mat",
      topicId: "mod-1",
      difficulty: "hard" as const,
      aiProvider: null,
    }));
    const challenge = drawChallenge([starter, ...hard], new Set(["mod-1"]), 10, "seed");
    expect(challenge.map((q) => q.id)).not.toContain("starter-1");
    expect(challenge).toHaveLength(6);

    const easyStarter = { ...starter, id: "starter-easy", difficulty: "easy" as const };
    const pool = [
      easyStarter,
      ...Array.from({ length: 40 }, (_, i) => ({
        id: `q-${i}`,
        subjectId: "mat",
        topicId: "mod-1",
        difficulty: (i % 3 === 0 ? "easy" : i % 3 === 1 ? "medium" : "hard") as
          "easy" | "medium" | "hard",
        aiProvider: null,
      })),
    ];
    const simulado = drawSimulado(pool, ["mat"], 40, "seed");
    expect(simulado.map((q) => q.id)).not.toContain("starter-easy");
    expect(simulado).toHaveLength(40);
  });

  it("public view of a warm-up question hides answer and explanation", () => {
    const pack = STARTER_PACKS[0]!;
    const starter = pack.questions[0]!;
    const view = publicQuestionView({
      id: "q1",
      subjectId: "mat",
      topicId: "mod",
      difficulty: "easy",
      type: "multiple_choice",
      prompt: starter.prompt["pt-BR"],
      explanation: starter.explanation["pt-BR"],
      payload: { options: starter.options["pt-BR"], correctIndex: starter.correctIndex },
    } as never);
    expect(view.options).toEqual(starter.options["pt-BR"]);
    expect(JSON.stringify(view)).not.toContain(starter.explanation["pt-BR"]);
    expect(view).not.toHaveProperty("correctIndex");
  });
});
