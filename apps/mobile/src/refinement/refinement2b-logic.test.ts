import { describe, expect, it } from "vitest";

import {
  initialScheduling,
  QUESTION_FIELD_DEFAULTS,
  type Flashcard,
  type Question,
} from "@study-platform/core";

import type { AiCache } from "./ai-tools-logic";
import { healResumeState, type ResumeState } from "./refinement-logic";
import { EMPTY_BANK_FILTERS, filterBankQuestions } from "./refinement2a-logic";
import {
  activeEnemMock,
  attachedCommentaryOrigin,
  buildMatchRound,
  cachedTutorCommentary,
  commentaryCoverage,
  commentaryEntries,
  commentaryQuestionIds,
  datasetAreaValue,
  drawEnemMock,
  EMPTY_MATCH_STATE,
  ENEM_DAY_AREAS,
  ENEM_DAY_TIME_LIMIT_SECONDS,
  latestFinishedEnemMock,
  matchComplete,
  matchDecks,
  matchTap,
  normalizeEnemArea,
  parseEnemMocks,
  parseMatchBestTimes,
  parseSisuSimulations,
  questionEnemArea,
  QUICK_MOCK_COUNT,
  QUICK_MOCK_PER_AREA,
  recordMatchBestTime,
  sisuResult,
  triAreaEstimate,
  triEstimate,
  upsertEnemMock,
  usableMatchCards,
  type EnemArea,
  type EnemMockRecord,
} from "./refinement2b-logic";

const NOW = "2026-12-22T10:00:00.000Z";
const base = {
  profileId: "p1",
  subjectId: "s-port",
  topicId: null,
  prompt: "Pergunta?",
  explanation: null,
  difficulty: "medium" as const,
  source: "manual" as const,
  aiProvider: null,
  aiModel: null,
  sortOrder: 0,
  ...QUESTION_FIELD_DEFAULTS,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  originDeviceId: "d1",
};

function question(partial: Partial<Question> & { id: string }): Question {
  return {
    ...base,
    type: "multiple_choice",
    payload: { options: ["a", "b", "c", "d", "e"], correctIndex: 0 },
    ...partial,
  } as Question;
}

const subjectAreas = new Map<string, EnemArea | null>([
  ["s-port", "linguagens"],
  ["s-hist", "ciencias-humanas"],
  ["s-fis", "ciencias-natureza"],
  ["s-mat", "matematica"],
  ["s-direito", null],
]);

function poolPerArea(counts: Partial<Record<EnemArea, number>>): Question[] {
  const subjectFor: Record<EnemArea, string> = {
    linguagens: "s-port",
    "ciencias-humanas": "s-hist",
    "ciencias-natureza": "s-fis",
    matematica: "s-mat",
  };
  const out: Question[] = [];
  for (const [area, count] of Object.entries(counts) as [EnemArea, number][]) {
    for (let i = 0; i < count; i++) {
      out.push(question({ id: `${area}-${i}`, subjectId: subjectFor[area] }));
    }
  }
  return out;
}

/* R2.1 ENEM structure + draw ------------------------------------------ */

describe("R2.1 ENEM structure", () => {
  it("encodes the official 2-day areas and timing", () => {
    expect(ENEM_DAY_AREAS[1]).toEqual(["linguagens", "ciencias-humanas"]);
    expect(ENEM_DAY_AREAS[2]).toEqual(["ciencias-natureza", "matematica"]);
    expect(ENEM_DAY_TIME_LIMIT_SECONDS[1]).toBe(5.5 * 3600);
    expect(ENEM_DAY_TIME_LIMIT_SECONDS[2]).toBe(5 * 3600);
  });

  it("quick mock is 15 questions split across every area", () => {
    const total = Object.values(QUICK_MOCK_PER_AREA).reduce((a, b) => a + b, 0);
    expect(total).toBe(QUICK_MOCK_COUNT);
    expect(Math.min(...Object.values(QUICK_MOCK_PER_AREA))).toBeGreaterThan(0);
  });

  it("normalizes declared area values from both sources", () => {
    expect(normalizeEnemArea("ciencias_humanas")).toBe("ciencias-humanas");
    expect(normalizeEnemArea("ciencias-natureza")).toBe("ciencias-natureza");
    expect(normalizeEnemArea("Linguagens")).toBe("linguagens");
    expect(normalizeEnemArea("matematica")).toBe("matematica");
    expect(normalizeEnemArea("bancaria")).toBeNull();
    expect(normalizeEnemArea(null)).toBeNull();
    expect(datasetAreaValue("ciencias-humanas")).toBe("ciencias_humanas");
  });

  it("declared area wins over subject; unmapped subjects stay out", () => {
    const declared = question({ id: "q1", subjectId: "s-port", area: "ciencias_natureza" });
    expect(questionEnemArea(declared, subjectAreas)).toBe("ciencias-natureza");
    const bySubject = question({ id: "q2", subjectId: "s-mat" });
    expect(questionEnemArea(bySubject, subjectAreas)).toBe("matematica");
    const unmapped = question({ id: "q3", subjectId: "s-direito" });
    expect(questionEnemArea(unmapped, subjectAreas)).toBeNull();
  });

  it("full draw fills 45 per area in day order, MC only", () => {
    const pool = [
      ...poolPerArea({
        linguagens: 50,
        "ciencias-humanas": 45,
        "ciencias-natureza": 46,
        matematica: 60,
      }),
      question({
        id: "essay-1",
        subjectId: "s-port",
        type: "essay",
        payload: { expectedAnswer: "x", rubric: null },
      } as Partial<Question> & { id: string }),
      question({ id: "direito-1", subjectId: "s-direito" }),
    ];
    const draw = drawEnemMock(pool, subjectAreas, "full", "seed");
    expect(draw.questions).toHaveLength(180);
    expect(draw.partial).toBe(false);
    expect(draw.coverage.every((entry) => entry.have === 45 && !entry.partial)).toBe(true);
    const areasInOrder = draw.questions.map((q) => draw.areaByQuestionId[q.id]);
    expect(areasInOrder.slice(0, 45).every((area) => area === "linguagens")).toBe(true);
    expect(areasInOrder.slice(45, 90).every((area) => area === "ciencias-humanas")).toBe(true);
    expect(areasInOrder.slice(90, 135).every((area) => area === "ciencias-natureza")).toBe(true);
    expect(areasInOrder.slice(135).every((area) => area === "matematica")).toBe(true);
    expect(new Set(draw.questions.map((q) => q.id)).size).toBe(180);
  });

  it("short areas stay short and coverage says so (no borrowing)", () => {
    const pool = poolPerArea({ linguagens: 45, matematica: 100 });
    const draw = drawEnemMock(pool, subjectAreas, "full", "seed");
    expect(draw.partial).toBe(true);
    expect(draw.questions).toHaveLength(90);
    const humanas = draw.coverage.find((entry) => entry.area === "ciencias-humanas");
    expect(humanas).toEqual({
      area: "ciencias-humanas",
      have: 0,
      target: 45,
      partial: true,
    });
  });

  it("quick draw takes the 4/4/4/3 split", () => {
    const pool = poolPerArea({
      linguagens: 10,
      "ciencias-humanas": 10,
      "ciencias-natureza": 10,
      matematica: 10,
    });
    const draw = drawEnemMock(pool, subjectAreas, "quick", "seed");
    expect(draw.questions).toHaveLength(15);
    for (const entry of draw.coverage) {
      expect(entry.have).toBe(QUICK_MOCK_PER_AREA[entry.area]);
    }
  });
});

/* R2.1 TRI estimate ----------------------------------------------------- */

describe("R2.1 TRI-aware rough estimate", () => {
  const outcomes = (correct: number, total: number, difficulty: "easy" | "medium" | "hard") =>
    Array.from({ length: total }, (_, i) => ({ difficulty, isCorrect: i < correct }));

  it("anchors: 0% near floor, ~50% near mean, 100% strong", () => {
    expect(
      triAreaEstimate({ area: "matematica", outcomes: outcomes(0, 45, "medium") }).estimate,
    ).toBe(300);
    const half = triAreaEstimate({ area: "matematica", outcomes: outcomes(23, 45, "medium") });
    expect(half.estimate).toBeGreaterThan(480);
    expect(half.estimate).toBeLessThan(550);
    expect(
      triAreaEstimate({ area: "matematica", outcomes: outcomes(45, 45, "medium") }).estimate,
    ).toBe(820);
  });

  it("hard corrects are worth more than easy corrects", () => {
    const hardWins = triAreaEstimate({
      area: "matematica",
      outcomes: [...outcomes(10, 10, "hard"), ...outcomes(0, 10, "easy")],
    });
    const easyWins = triAreaEstimate({
      area: "matematica",
      outcomes: [...outcomes(0, 10, "hard"), ...outcomes(10, 10, "easy")],
    });
    expect(hardWins.correct).toBe(easyWins.correct);
    expect(hardWins.estimate as number).toBeGreaterThan(easyWins.estimate as number);
  });

  it("uncertainty widens for small samples; empty area has no estimate", () => {
    const small = triAreaEstimate({ area: "linguagens", outcomes: outcomes(2, 4, "medium") });
    const large = triAreaEstimate({ area: "linguagens", outcomes: outcomes(23, 45, "medium") });
    expect((small.high as number) - (small.low as number)).toBeGreaterThan(
      (large.high as number) - (large.low as number),
    );
    expect(triAreaEstimate({ area: "linguagens", outcomes: [] }).estimate).toBeNull();
  });

  it("overall averages present areas; essay joins only when linked", () => {
    const estimate = triEstimate(
      [
        { area: "linguagens", outcomes: outcomes(45, 45, "medium") },
        { area: "matematica", outcomes: outcomes(0, 45, "medium") },
      ],
      800,
    );
    expect(estimate.overall).toBe(560);
    expect(estimate.essayScore).toBe(800);
    expect(estimate.overallWithEssay).toBe(640);
    expect(triEstimate([], null).overall).toBeNull();
    expect(triEstimate([], 500).overallWithEssay).toBeNull();
  });
});

/* R2.1 mock records + SISU ---------------------------------------------- */

function mockRecord(partial: Partial<EnemMockRecord>): EnemMockRecord {
  return {
    id: "m1",
    kind: "full",
    structure: "two-day",
    status: "in_progress",
    examIds: { day1: "e1", day2: null, single: null },
    questionIds: { day1: ["q1"], day2: ["q2"], single: [] },
    areaByQuestionId: { q1: "linguagens", q2: "matematica" },
    coverage: [{ area: "linguagens", have: 45, target: 45, partial: false }],
    partial: false,
    startedAt: NOW,
    finishedAt: null,
    essaySubmissionId: null,
    essayScore: null,
    result: null,
    ...partial,
  };
}

describe("R2.1 mock records", () => {
  it("parses tolerantly and drops junk", () => {
    const parsed = parseEnemMocks([mockRecord({}), { id: 7 }, "junk", null]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.examIds.day1).toBe("e1");
    expect(parseEnemMocks("nope")).toEqual([]);
    expect(parseEnemMocks(undefined)).toEqual([]);
  });

  it("upsert replaces by id and never prunes the active mock", () => {
    const finished = Array.from({ length: 25 }, (_, i) =>
      mockRecord({ id: `f${i}`, status: "finished" }),
    );
    const withActive = upsertEnemMock(finished, mockRecord({ id: "active" }), 20);
    expect(withActive).toHaveLength(20);
    expect(activeEnemMock(withActive)?.id).toBe("active");
    const replaced = upsertEnemMock(
      withActive,
      mockRecord({ id: "active", status: "awaiting_day2" }),
    );
    expect(replaced.filter((entry) => entry.id === "active")).toHaveLength(1);
    expect(activeEnemMock(replaced)?.status).toBe("awaiting_day2");
  });

  it("latest finished mock needs a result", () => {
    const result = triEstimate([
      { area: "matematica", outcomes: [{ difficulty: "medium", isCorrect: true }] },
    ]);
    const mocks = [
      mockRecord({ id: "a", status: "finished", result: null }),
      mockRecord({ id: "b", status: "finished", result }),
    ];
    expect(latestFinishedEnemMock(mocks)?.id).toBe("b");
  });
});

describe("R2.1 SISU simulator (user-entered inputs)", () => {
  const simulation = {
    courseName: "Medicina",
    institutionName: "Universidade Exemplo",
    cutoffScore: 780,
    weights: {
      linguagens: 1,
      "ciencias-humanas": 1,
      "ciencias-natureza": 2,
      matematica: 1,
      essay: 1,
    },
    scores: {
      linguagens: 700,
      "ciencias-humanas": 720,
      "ciencias-natureza": 800,
      matematica: 760,
      essay: 900,
    },
  } as const;

  it("weighted average, gap and contributions explain the inputs", () => {
    const result = sisuResult({
      ...simulation,
      weights: { ...simulation.weights },
      scores: { ...simulation.scores },
    });
    // (700 + 720 + 1600 + 760 + 900) / 6 = 780
    expect(result?.weightedAverage).toBe(780);
    expect(result?.gap).toBe(0);
    expect(result?.status).toBe("above");
    expect(result?.totalWeight).toBe(6);
    const nature = result?.contributions.find((entry) => entry.component === "ciencias-natureza");
    expect(nature?.points).toBeCloseTo(266.7, 1);
  });

  it("close/below bands and invalid inputs", () => {
    const baseSim = {
      ...simulation,
      weights: { ...simulation.weights },
      scores: { ...simulation.scores },
    };
    expect(sisuResult({ ...baseSim, cutoffScore: 790 })?.status).toBe("close");
    expect(sisuResult({ ...baseSim, cutoffScore: 850 })?.status).toBe("below");
    expect(sisuResult({ ...baseSim, cutoffScore: 1200 })).toBeNull();
    expect(
      sisuResult({
        ...baseSim,
        weights: {
          linguagens: 0,
          "ciencias-humanas": 0,
          "ciencias-natureza": 0,
          matematica: 0,
          essay: 0,
        },
      }),
    ).toBeNull();
    expect(sisuResult({ ...baseSim, scores: { ...baseSim.scores, essay: 1001 } })).toBeNull();
  });

  it("parses saved simulations tolerantly", () => {
    const parsed = parseSisuSimulations([
      { id: "s1", createdAt: NOW, ...simulation },
      { id: "s2", courseName: "", cutoffScore: 700 },
      "junk",
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.courseName).toBe("Medicina");
    expect(parseSisuSimulations(null)).toEqual([]);
  });
});

/* R2.13 commentary ------------------------------------------------------- */

const PROVENANCE =
  "ENEM 2023 · Banco de Questões (bsvaz) · prova oficial\nFonte: https://example.org\nref:ext-9";

describe("R2.13 commented questions", () => {
  it("origin is never upgraded: official vs edited vs AI vs user", () => {
    const official = question({
      id: "q-off",
      source: "imported",
      aiProvider: "expanded-bank",
      explanation: `Comentário da fonte.\n\n${PROVENANCE}`,
    });
    expect(attachedCommentaryOrigin(official)).toBe("official");
    expect(attachedCommentaryOrigin({ ...official, editedAt: NOW })).toBe("user");
    expect(
      attachedCommentaryOrigin(question({ id: "q-ai", source: "ai", aiProvider: "gemini" })),
    ).toBe("ai");
    expect(attachedCommentaryOrigin(question({ id: "q-manual", aiProvider: "pollinations" }))).toBe(
      "ai",
    );
    expect(attachedCommentaryOrigin(question({ id: "q-user" }))).toBe("user");
  });

  it("provenance-only explanation is not commentary", () => {
    const bare = question({
      id: "q-bare",
      source: "imported",
      aiProvider: "expanded-bank",
      explanation: PROVENANCE,
    });
    expect(commentaryEntries(bare, {})).toEqual([]);
    expect(commentaryCoverage(bare, {})).toEqual({ has: false, origins: [] });
  });

  it("cached tutor explanations surface as AI commentary, deduped", () => {
    const cache: AiCache = {
      "tutor:q1:explain_error:abc:pt-BR": {
        kind: "tutor",
        createdAt: "2026-12-22T11:00:00.000Z",
        providerId: "pollinations",
        model: "openai-fast",
        payload: { explanation: "Você trocou o sinal.", keyPoints: ["sinal"] },
      },
      "tutor:q1:simple:-:pt-BR": {
        kind: "tutor",
        createdAt: "2026-12-22T12:00:00.000Z",
        providerId: "pollinations",
        model: "openai-fast",
        payload: { explanation: "Pense numa balança.", keyPoints: [] },
      },
      "tutor:q2:simple:-:pt-BR": {
        kind: "tutor",
        createdAt: NOW,
        providerId: "pollinations",
        model: "openai-fast",
        payload: { explanation: "Outra questão.", keyPoints: [] },
      },
      "hint:q1:pt-BR": {
        kind: "hint",
        createdAt: NOW,
        providerId: "pollinations",
        model: "openai-fast",
        payload: { hint: "dica", guidingQuestion: "?" },
      },
    };
    const entries = cachedTutorCommentary(cache, "q1");
    expect(entries).toHaveLength(2);
    expect(entries[0]?.text).toBe("Pense numa balança."); // newest first
    expect(entries.every((entry) => entry.origin === "ai")).toBe(true);

    const q1 = question({ id: "q1", explanation: "Minha explicação." });
    const all = commentaryEntries(q1, cache);
    // Slice 6 layered order: official → lei-seca → AI cached → user.
    expect(all.map((entry) => entry.origin)).toEqual(["ai", "ai", "user"]);
    expect(commentaryCoverage(q1, cache)).toEqual({ has: true, origins: ["ai", "user"] });
    expect(commentaryQuestionIds([q1, question({ id: "q3" })], cache)).toEqual(
      new Set(["q1", "q2"]),
    );
  });

  it("personal note alone is not commentary", () => {
    const noted = question({ id: "q-note", personalNote: "caiu na prova" });
    expect(commentaryCoverage(noted, {}).has).toBe(false);
  });
});

/* R2.15 match game ------------------------------------------------------- */

function card(partial: Partial<Flashcard> & { id: string }): Flashcard {
  return {
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    front: `termo-${partial.id}`,
    back: `definição-${partial.id}`,
    source: "manual",
    aiProvider: null,
    aiModel: null,
    ...initialScheduling(new Date(NOW)),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: "d1",
    ...partial,
  } as Flashcard;
}

describe("R2.15 match game", () => {
  const deck = Array.from({ length: 10 }, (_, i) => card({ id: `c${i}` }));

  it("decks need at least 4 usable cards; duplicates are unusable", () => {
    const small = [card({ id: "a", subjectId: "s2" }), card({ id: "b", subjectId: "s2" })];
    const dupes = [
      card({ id: "d1", subjectId: "s3", front: "Mitose", back: "divisão" }),
      card({ id: "d2", subjectId: "s3", front: "mitose", back: "outra" }),
      card({ id: "d3", subjectId: "s3", front: "Meiose", back: "divisão" }),
    ];
    expect(matchDecks([...deck, ...small, ...dupes]).map((entry) => entry.subjectId)).toEqual([
      "s1",
    ]);
    expect(usableMatchCards(dupes)).toHaveLength(1);
  });

  it("round caps at 8 pairs, due cards first, tiles shuffled", () => {
    const due = deck.slice(0, 3).map((entry) => ({ ...entry, dueAt: "2026-12-20T00:00:00.000Z" }));
    const future = deck.slice(3).map((entry) => ({ ...entry, dueAt: "2027-01-01T00:00:00.000Z" }));
    const round = buildMatchRound([...future, ...due], "seed", NOW);
    expect(round.cards).toHaveLength(8);
    expect(round.tiles).toHaveLength(16);
    for (const dueCard of due) {
      expect(round.cards.some((entry) => entry.id === dueCard.id)).toBe(true);
    }
    const tileIds = round.tiles.map((tile) => tile.tileId);
    expect(new Set(tileIds).size).toBe(16);
  });

  it("tap reducer: select, match, wrong pair, deselect, same-side move", () => {
    const round = buildMatchRound(deck.slice(0, 4), "seed", NOW);
    const tiles = round.tiles;
    const front = tiles.find((tile) => tile.side === "front")!;
    const itsBack = tiles.find((tile) => tile.cardId === front.cardId && tile.side === "back")!;
    const wrongBack = tiles.find((tile) => tile.cardId !== front.cardId && tile.side === "back")!;

    let state = matchTap(EMPTY_MATCH_STATE, tiles, front.tileId);
    expect(state.selectedTileId).toBe(front.tileId);
    state = matchTap(state, tiles, front.tileId);
    expect(state.selectedTileId).toBeNull();

    state = matchTap(state, tiles, front.tileId);
    state = matchTap(state, tiles, wrongBack.tileId);
    expect(state.mistakes).toBe(1);
    expect(state.wrongCardIds).toContain(front.cardId);
    expect(state.wrongCardIds).toContain(wrongBack.cardId);
    expect(state.matchedCardIds).toEqual([]);

    state = matchTap(state, tiles, front.tileId);
    state = matchTap(state, tiles, itsBack.tileId);
    expect(state.matchedCardIds).toEqual([front.cardId]);
    // Matched tiles ignore taps.
    expect(matchTap(state, tiles, front.tileId)).toBe(state);
    expect(matchComplete(state, 4)).toBe(false);
    expect(matchComplete({ ...state, matchedCardIds: ["a", "b", "c", "d"] }, 4)).toBe(true);
  });

  it("best times: timed only, same pairs faster or more pairs", () => {
    const first = recordMatchBestTime({}, "s1", {
      seconds: 60,
      pairs: 8,
      timed: true,
      achievedAt: NOW,
    });
    expect(first.isNewBest).toBe(true);
    const slower = recordMatchBestTime(first.bestTimes, "s1", {
      seconds: 70,
      pairs: 8,
      timed: true,
      achievedAt: NOW,
    });
    expect(slower.isNewBest).toBe(false);
    const untimed = recordMatchBestTime(first.bestTimes, "s1", {
      seconds: 10,
      pairs: 8,
      timed: false,
      achievedAt: NOW,
    });
    expect(untimed.isNewBest).toBe(false);
    expect(untimed.bestTimes.s1?.seconds).toBe(60);
    const fewerPairs = recordMatchBestTime(first.bestTimes, "s1", {
      seconds: 10,
      pairs: 4,
      timed: true,
      achievedAt: NOW,
    });
    expect(fewerPairs.isNewBest).toBe(false);
    expect(parseMatchBestTimes({ s1: { seconds: 42, pairs: 8, achievedAt: NOW }, bad: 3 })).toEqual(
      { s1: { seconds: 42, pairs: 8, achievedAt: NOW } },
    );
    expect(parseMatchBestTimes(null)).toEqual({});
  });
});

describe("R2.13 has-commentary filter + R2.1 resume healing", () => {
  it("bank commentary filter reflects cached AI commentary", () => {
    const bare = question({ id: "q-bare2" });
    const explained = question({ id: "q-exp", explanation: "Porque sim." });
    const filters = { ...EMPTY_BANK_FILTERS, commentary: "with" as const };
    expect(filterBankQuestions([bare, explained], [], [], filters).map((q) => q.id)).toEqual([
      "q-exp",
    ]);
    expect(
      filterBankQuestions([bare, explained], [], [], filters, new Set(["q-bare2"])).map(
        (q) => q.id,
      ),
    ).toEqual(["q-bare2", "q-exp"]);
    const without = { ...EMPTY_BANK_FILTERS, commentary: "without" as const };
    expect(filterBankQuestions([bare, explained], [], [], without, new Set(["q-bare2"]))).toEqual(
      [],
    );
  });

  it("fully-answered ENEM mock resume survives healing until finished", () => {
    const resume: ResumeState = {
      kind: "practice",
      mode: "enem-mock",
      selection: { mockId: "m1", part: "day1" },
      questionIds: ["q1", "q2"],
      index: 1,
      drafts: {},
      attemptIds: { q1: "a1", q2: "a2" },
      examId: "e1",
      startedAt: NOW,
      timeLimitSeconds: 19800,
      partial: false,
      targetCount: 2,
      dateKey: null,
      updatedAt: NOW,
    };
    const live = {
      lessonIds: new Set<string>(),
      subjectIds: new Set<string>(),
      questionIds: new Set(["q1", "q2"]),
      flashcardIds: new Set<string>(),
      guidedSessionId: null,
    };
    expect(healResumeState(resume, live)).not.toBeNull();
    expect(healResumeState({ ...resume, mode: "fixation" }, live)).toBeNull();
  });
});
