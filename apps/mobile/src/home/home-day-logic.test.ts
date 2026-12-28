import { describe, expect, it } from "vitest";

import {
  HOME_DAY_COMPLETION_LOW_END_MS,
  HOME_DAY_COMPLETION_MS,
  flashcardMinutes,
  planHomeDay,
  shouldCelebrateHomeDay,
} from "./home-day-logic";

describe("planHomeDay (Home A+)", () => {
  it("monta a fila do esboço: aula, vencidos, diária feita com check", () => {
    const plan = planHomeDay({
      hasResume: false,
      lesson: { done: false, minutes: 25 },
      dueFlashcards: 11,
      dailyDone: true,
    });
    expect(plan.steps.map((step) => [step.kind, step.status])).toEqual([
      ["lesson", "pending"],
      ["flashcards", "pending"],
      ["daily", "done"],
    ]);
    expect(plan.next?.kind).toBe("lesson");
    expect(plan.pendingMinutes).toBe(29);
    expect(plan.doneCount).toBe(1);
    expect(plan.allDone).toBe(false);
  });

  it("retomada exata vem primeiro e total desconhecido não é inventado", () => {
    const plan = planHomeDay({
      hasResume: true,
      lesson: { done: false, minutes: 25 },
      dueFlashcards: 0,
      dailyDone: false,
    });
    expect(plan.steps.map((step) => step.kind)).toEqual(["resume", "lesson", "daily"]);
    expect(plan.next?.kind).toBe("resume");
    expect(plan.pendingMinutes).toBeNull();
  });

  it("sem vencidos a linha some; diária desconhecida também", () => {
    const plan = planHomeDay({
      hasResume: false,
      lesson: { done: false, minutes: 10 },
      dueFlashcards: 0,
      dailyDone: null,
    });
    expect(plan.steps.map((step) => step.kind)).toEqual(["lesson"]);
  });

  it("tudo feito vira allDone sem próximo passo", () => {
    const plan = planHomeDay({
      hasResume: false,
      lesson: null,
      dueFlashcards: 0,
      dailyDone: true,
    });
    expect(plan.allDone).toBe(true);
    expect(plan.next).toBeNull();
    expect(plan.pendingMinutes).toBeNull();
  });

  it("aula sem duração conhecida não ganha minutos inventados", () => {
    const plan = planHomeDay({
      hasResume: false,
      lesson: { done: false, minutes: null },
      dueFlashcards: 3,
      dailyDone: false,
    });
    expect(plan.steps[0]?.minutes).toBeNull();
    expect(plan.pendingMinutes).toBeNull();
  });

  it("estimativa de vencidos segue o esboço (11 → ~4 min)", () => {
    expect(flashcardMinutes(11)).toBe(4);
    expect(flashcardMinutes(1)).toBe(1);
  });
});

describe("celebração de conclusão do dia (Pilot A)", () => {
  it("celebra uma vez por dia, só com tudo feito", () => {
    expect(HOME_DAY_COMPLETION_MS).toBe(450);
    expect(HOME_DAY_COMPLETION_LOW_END_MS).toBeLessThan(HOME_DAY_COMPLETION_MS);
    expect(
      shouldCelebrateHomeDay({ allDone: true, celebratedDateKey: null, todayKey: "2026-12-27" }),
    ).toBe(true);
    expect(
      shouldCelebrateHomeDay({
        allDone: true,
        celebratedDateKey: "2026-12-26",
        todayKey: "2026-12-27",
      }),
    ).toBe(true);
    // Already celebrated today: later Home visits stay calm.
    expect(
      shouldCelebrateHomeDay({
        allDone: true,
        celebratedDateKey: "2026-12-27",
        todayKey: "2026-12-27",
      }),
    ).toBe(false);
    expect(
      shouldCelebrateHomeDay({ allDone: false, celebratedDateKey: null, todayKey: "2026-12-27" }),
    ).toBe(false);
    expect(shouldCelebrateHomeDay({ allDone: true, celebratedDateKey: null, todayKey: "" })).toBe(
      false,
    );
  });
});

describe("aula assistida hoje", () => {
  it("vira passo feito e a fila avança pros vencidos", () => {
    const plan = planHomeDay({
      hasResume: false,
      lesson: { done: true, minutes: 25 },
      dueFlashcards: 11,
      dailyDone: true,
    });
    expect(plan.steps.map((step) => [step.kind, step.status])).toEqual([
      ["lesson", "done"],
      ["flashcards", "pending"],
      ["daily", "done"],
    ]);
    expect(plan.next?.kind).toBe("flashcards");
    expect(plan.pendingMinutes).toBe(4);
  });
});
