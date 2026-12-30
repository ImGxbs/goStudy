import { describe, expect, it } from "vitest";

import {
  filterToolGroups,
  isToolsFirstUse,
  TOOL_COUNT,
  TOOL_GROUPS,
  toolsHero,
  type ToolsMoment,
} from "./tools-logic";

const moment = (patch: Partial<ToolsMoment> = {}): ToolsMoment => ({
  dueFlashcards: 0,
  totalFlashcards: 124,
  newFlashcards: 9,
  dueErrors: 0,
  totalErrors: 18,
  examsInProgress: 0,
  examsFinished: 3,
  averageExamScore: 0.72,
  savedQuestions: 86,
  answered: 412,
  accuracy: 0.68,
  reviewsToday: 0,
  ...patch,
});

describe("tools catalog", () => {
  it("is the 23 real tools in 5/6/6/6 groups, no duplicates (Revisão rápida in Revisar)", () => {
    expect(TOOL_COUNT).toBe(23);
    expect(TOOL_GROUPS.map((group) => group.tools.length)).toEqual([5, 6, 6, 6]);
    expect(TOOL_GROUPS[0]?.tools).toContain("quickreview");
    const ids = TOOL_GROUPS.flatMap((group) => group.tools);
    expect(new Set(ids).size).toBe(23);
  });
});

describe("toolsHero", () => {
  it("due flashcards headline, errors and open mock queue behind in order", () => {
    const hero = toolsHero(moment({ dueFlashcards: 12, dueErrors: 18, examsInProgress: 1 }));
    expect(hero.kind).toBe("flashcards");
    expect(hero.queue).toEqual(["errors", "exam"]);
    expect(hero.firstUse).toBe(false);
  });

  it("errors headline when no flashcards are due", () => {
    const hero = toolsHero(moment({ dueErrors: 5, examsInProgress: 2 }));
    expect(hero.kind).toBe("errors");
    expect(hero.queue).toEqual(["exam"]);
  });

  it("open mock headlines alone; nothing waiting falls to Reforço", () => {
    expect(toolsHero(moment({ examsInProgress: 1 })).kind).toBe("exam");
    const calm = toolsHero(moment());
    expect(calm.kind).toBe("reforco");
    expect(calm.queue).toEqual([]);
  });

  it("unknown error count never invents a headline", () => {
    const hero = toolsHero(moment({ dueErrors: null, totalErrors: null }));
    expect(hero.kind).toBe("reforco");
  });

  it("first use is all zeros, and any real use ends it", () => {
    const fresh = moment({
      totalFlashcards: 0,
      newFlashcards: 0,
      totalErrors: 0,
      examsFinished: 0,
      savedQuestions: 0,
      answered: 0,
      accuracy: null,
      averageExamScore: null,
    });
    expect(isToolsFirstUse(fresh)).toBe(true);
    expect(toolsHero(fresh)).toEqual({ kind: "reforco", queue: [], firstUse: true });
    expect(isToolsFirstUse({ ...fresh, answered: 1 })).toBe(false);
    expect(isToolsFirstUse({ ...fresh, totalFlashcards: 3 })).toBe(false);
    expect(isToolsFirstUse({ ...fresh, examsInProgress: 1 })).toBe(false);
  });
});

describe("filterToolGroups", () => {
  const labels: Record<string, string> = {
    flashcards: "Flashcards 12 vencidos",
    errors: "Caderno de erros 18 p/ refazer",
    leiseca: "Lei seca texto da lei",
    manipulatives: "Gráficos e frações",
  };
  const labelOf = (id: string) => labels[id] ?? id;

  it("empty query keeps every group and tool", () => {
    const result = filterToolGroups("  ", labelOf);
    expect(result.matched).toBe(23);
    expect(result.groups.map((group) => group.tools.length)).toEqual([5, 6, 6, 6]);
  });

  it("matches accent-free against the visible label", () => {
    const result = filterToolGroups("graficos", labelOf);
    expect(result.matched).toBe(1);
    expect(result.groups).toEqual([{ id: "organize", tools: ["manipulatives"] }]);
    expect(filterToolGroups("ERROS", labelOf).matched).toBe(1);
  });

  it("no match is an honest zero, not the full wall", () => {
    const result = filterToolGroups("xyzzy", labelOf);
    expect(result.matched).toBe(0);
    expect(result.groups).toEqual([]);
  });
});
