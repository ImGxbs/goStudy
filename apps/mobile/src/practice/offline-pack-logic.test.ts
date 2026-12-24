import { describe, expect, it } from "vitest";

import type { Question } from "@study-platform/core";
import type { QuestionCandidate } from "@study-platform/discovery";

import {
  OFFLINE_PACK_LOW_WATER,
  OFFLINE_PACK_MAX_BYTES,
  OFFLINE_PACK_MAX_QUESTIONS,
  OFFLINE_PACK_TARGET,
  desiredDifficultyMix,
  emptyPackState,
  estimatePackBytes,
  extractionEditionKey,
  isPackOfficialProvider,
  mostWantedDifficulty,
  nextPackSubject,
  packCapReached,
  packGateDecision,
  packRetryDelayMs,
  packRoom,
  parsePackState,
  partitionPackClear,
  reconcilePackTrack,
  selectPackCandidates,
  shouldAutoTopUp,
  subjectTargets,
  type PackSubjectPlan,
} from "./offline-pack-logic";

const NOW = "2026-12-23T12:00:00.000Z";

function plan(overrides: Partial<PackSubjectPlan> = {}): PackSubjectPlan {
  return {
    profileSubjectId: "s-mat",
    catalogSubjectId: "matematica",
    materia: "matematica",
    usable: 0,
    usableByDifficulty: { easy: 0, medium: 0, hard: 0 },
    subjectTarget: 100,
    deficit: 100,
    ...overrides,
  };
}

function candidate(overrides: Partial<QuestionCandidate> = {}): QuestionCandidate {
  return {
    providerId: "expanded-bank",
    externalId: "expanded:x",
    type: "multiple_choice",
    prompt: "Considere a função quadrática e determine o vértice da parábola dada.",
    explanation: null,
    difficulty: "medium",
    payload: { options: ["1", "2"], correctIndex: 0 },
    category: "matematica",
    attribution: "FUVEST 2023",
    license: "lic",
    sourceUrl: null,
    hasImages: false,
    banca: "fuvest",
    bancaNome: "FUVEST",
    year: 2023,
    subjects: ["matematica"],
    area: null,
    ...overrides,
  };
}

function question(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    type: "multiple_choice",
    prompt: "Pergunta oficial?",
    explanation: "FUVEST 2023 · lic\nref:expanded:1",
    difficulty: "medium",
    source: "imported",
    aiProvider: "expanded-bank",
    aiModel: "lic",
    payload: { options: ["a", "b"], correctIndex: 0 },
    sortOrder: 0,
    bookmarked: false,
    personalNote: null,
    editedAt: null,
    qualityFlaggedAt: null,
    banca: "FUVEST",
    examYear: 2023,
    orgao: null,
    cargo: null,
    area: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: "dev",
    ...overrides,
  } as Question;
}

describe("offline pack target + caps", () => {
  it("target is a useful simulado-scale quantity with a low-water refill line", () => {
    expect(OFFLINE_PACK_TARGET).toBe(600);
    expect(OFFLINE_PACK_LOW_WATER).toBeLessThan(OFFLINE_PACK_TARGET);
    expect(OFFLINE_PACK_MAX_QUESTIONS).toBeGreaterThan(OFFLINE_PACK_TARGET);
  });

  it("cap binds on count and on bytes; room is the tighter of the two", () => {
    expect(
      packCapReached({ packCount: OFFLINE_PACK_MAX_QUESTIONS, packBytes: 0, addCount: 1 }),
    ).toBe(true);
    expect(packCapReached({ packCount: 0, packBytes: OFFLINE_PACK_MAX_BYTES, addBytes: 1 })).toBe(
      true,
    );
    expect(packCapReached({ packCount: 600, packBytes: 1024 * 1024 })).toBe(false);
    expect(packRoom({ packCount: OFFLINE_PACK_MAX_QUESTIONS - 5, packBytes: 0 })).toBe(5);
    expect(packRoom({ packCount: 0, packBytes: OFFLINE_PACK_MAX_BYTES })).toBe(0);
    expect(packRoom({ packCount: 9999, packBytes: 0 })).toBe(0);
  });

  it("size estimate scales, uses the observed average when known, never negative", () => {
    const estimate = estimatePackBytes(600);
    expect(estimate.storedBytes).toBe(600 * 1536);
    expect(estimate.downloadBytes).toBe(600 * 4096);
    expect(estimatePackBytes(100, 2000).storedBytes).toBe(200_000);
    expect(estimatePackBytes(-5)).toEqual({ storedBytes: 0, downloadBytes: 0 });
    // Full target stays far below the storage cap.
    expect(estimate.storedBytes).toBeLessThan(OFFLINE_PACK_MAX_BYTES / 4);
  });
});

describe("subject balance", () => {
  it("splits the target evenly, remainder to earliest track subjects", () => {
    expect(subjectTargets(5)).toEqual([120, 120, 120, 120, 120]);
    expect(subjectTargets(14).reduce((a, b) => a + b, 0)).toBe(600);
    expect(subjectTargets(14)[0]).toBe(43);
    expect(subjectTargets(0)).toEqual([]);
  });

  it("next subject is the largest deficit, skipping exhausted/tried/at-target", () => {
    const plans = [
      plan({ catalogSubjectId: "matematica", deficit: 10 }),
      plan({ catalogSubjectId: "portugues", deficit: 80 }),
      plan({ catalogSubjectId: "historia", deficit: 80 }),
      plan({ catalogSubjectId: "geografia", deficit: 0 }),
    ];
    expect(nextPackSubject(plans)?.catalogSubjectId).toBe("portugues");
    expect(
      nextPackSubject(plans, { exhaustedSubjectIds: new Set(["portugues"]) })?.catalogSubjectId,
    ).toBe("historia");
    expect(
      nextPackSubject(plans, {
        exhaustedSubjectIds: new Set(["portugues", "historia"]),
        triedSubjectIds: new Set(["matematica"]),
      }),
    ).toBeNull();
  });

  it("difficulty mix is level-honest: vestibulinho asks no hard", () => {
    expect(desiredDifficultyMix("vestibulinho-etec").hard).toBe(0);
    expect(desiredDifficultyMix("ensino-fundamental").hard).toBe(0);
    expect(desiredDifficultyMix("enem").hard).toBeGreaterThan(0);
    expect(mostWantedDifficulty({ easy: 70, medium: 0, hard: 0 }, "vestibulinho-etec", 100)).toBe(
      "medium",
    );
    expect(mostWantedDifficulty({ easy: 100, medium: 100, hard: 100 }, "enem", 100)).toBeNull();
  });

  it("auto top-up only when consumed below low water or never completed", () => {
    const base = { paused: false, hasGoal: true };
    expect(shouldAutoTopUp({ ...base, usable: 600, status: "ready" })).toBe(false);
    expect(shouldAutoTopUp({ ...base, usable: 550, status: "ready" })).toBe(false);
    expect(shouldAutoTopUp({ ...base, usable: 400, status: "ready" })).toBe(true);
    expect(shouldAutoTopUp({ ...base, usable: 100, status: "pending" })).toBe(true);
    expect(shouldAutoTopUp({ ...base, usable: 550, status: "exhausted" })).toBe(false);
    expect(shouldAutoTopUp({ ...base, usable: 100, status: "exhausted" })).toBe(true);
    expect(shouldAutoTopUp({ ...base, usable: 100, status: "capped" })).toBe(false);
    expect(shouldAutoTopUp({ usable: 0, status: "pending", paused: true, hasGoal: true })).toBe(
      false,
    );
    expect(shouldAutoTopUp({ usable: 0, status: "pending", paused: false, hasGoal: false })).toBe(
      false,
    );
  });
});

describe("candidate selection balance", () => {
  it("balances difficulty toward the mix and spreads bancas, own banca first", () => {
    const candidates = [
      candidate({ externalId: "a", difficulty: "easy", banca: "cotil" }),
      candidate({ externalId: "b", difficulty: "easy", banca: "cotil" }),
      candidate({ externalId: "c", difficulty: "medium", banca: "etec" }),
      candidate({ externalId: "d", difficulty: "medium", banca: "cotuca" }),
      candidate({ externalId: "e", difficulty: "hard", banca: "obmep" }),
    ];
    const picked = selectPackCandidates(candidates, {
      limit: 3,
      trackId: "vestibulinho-etec",
      subjectTarget: 100,
      currentByDifficulty: { easy: 60, medium: 0, hard: 0 },
      currentBancaCounts: new Map([["cotil", 40]]),
      preferredBancas: ["etec", "cotuca", "cotil"],
    });
    // Medium deficit dominates; own banca (etec) wins the medium tie;
    // hard is never wanted at vestibulinho level.
    expect(picked.map((entry) => entry.externalId)).toEqual(["c", "d", "a"]);
  });

  it("is deterministic and respects the limit", () => {
    const candidates = Array.from({ length: 10 }, (_, index) =>
      candidate({ externalId: `x${index}`, banca: index % 2 ? "fuvest" : "unicamp" }),
    );
    const options = {
      limit: 4,
      trackId: "vestibulares",
      subjectTarget: 50,
      currentByDifficulty: { easy: 0, medium: 0, hard: 0 },
      currentBancaCounts: new Map<string, number>(),
    };
    expect(selectPackCandidates(candidates, options).map((c) => c.externalId)).toEqual(
      selectPackCandidates(candidates, options).map((c) => c.externalId),
    );
    expect(selectPackCandidates(candidates, options)).toHaveLength(4);
  });
});

describe("data-saver gating", () => {
  const base = {
    hasGoal: true,
    paused: false,
    usable: 100,
    isConnected: true,
    manualConsent: false,
    nextRetryAt: null,
    nowMs: Date.parse(NOW),
  };

  it("automatic download runs on Wi-Fi/Ethernet only — never silent mobile data", () => {
    expect(packGateDecision({ ...base, networkType: "wifi" })).toEqual({ allowed: true });
    expect(packGateDecision({ ...base, networkType: "ethernet" })).toEqual({ allowed: true });
    for (const networkType of ["cellular", "unknown", "vpn", "bluetooth", "other"] as const) {
      expect(packGateDecision({ ...base, networkType })).toEqual({
        allowed: false,
        reason: "waiting-wifi",
      });
    }
  });

  it("manual consent (size shown first) may use cellular, never offline", () => {
    expect(packGateDecision({ ...base, networkType: "cellular", manualConsent: true })).toEqual({
      allowed: true,
    });
    expect(
      packGateDecision({ ...base, networkType: "none", isConnected: false, manualConsent: true }),
    ).toEqual({ allowed: false, reason: "offline" });
    expect(packGateDecision({ ...base, networkType: "wifi", isConnected: false })).toEqual({
      allowed: false,
      reason: "offline",
    });
  });

  it("pause, no-goal, at-target and failure backoff block automatic runs", () => {
    expect(packGateDecision({ ...base, networkType: "wifi", paused: true })).toEqual({
      allowed: false,
      reason: "paused",
    });
    expect(packGateDecision({ ...base, networkType: "wifi", hasGoal: false })).toEqual({
      allowed: false,
      reason: "no-goal",
    });
    expect(packGateDecision({ ...base, networkType: "wifi", usable: 600 })).toEqual({
      allowed: false,
      reason: "at-target",
    });
    const future = new Date(Date.parse(NOW) + 60_000).toISOString();
    expect(packGateDecision({ ...base, networkType: "wifi", nextRetryAt: future })).toEqual({
      allowed: false,
      reason: "backoff",
    });
    // A manual tap overrides backoff and pause (explicit choice).
    expect(
      packGateDecision({
        ...base,
        networkType: "wifi",
        nextRetryAt: future,
        paused: true,
        manualConsent: true,
      }),
    ).toEqual({ allowed: true });
  });

  it("retry delay doubles and caps at 30 minutes", () => {
    expect(packRetryDelayMs(1)).toBe(60_000);
    expect(packRetryDelayMs(2)).toBe(120_000);
    expect(packRetryDelayMs(99)).toBe(30 * 60_000);
  });
});

describe("persisted resume state", () => {
  it("round-trips and normalizes an interrupted downloading run to pending", () => {
    const state = {
      ...emptyPackState(NOW),
      trackId: "vestibulinho-etec",
      status: "downloading" as const,
      packQuestionIds: ["q1", "q2", "q1"],
      chunkIndex: 7,
      exhaustedSubjectIds: ["historia-ef"],
    };
    const parsed = parsePackState(
      JSON.stringify({
        ...state,
        extractedEditionKeys: ["etec:2025/1", "etec:2025/1"],
        lastExtraction: {
          banca: "etec",
          edition: "2025/1",
          checked: 50,
          alreadyPresent: 20,
          newlyExtractable: 26,
          blocker: null,
          at: NOW,
        },
      }),
      NOW,
    );
    expect(parsed.extractedEditionKeys).toEqual(["etec:2025/1"]);
    expect(parsed.lastExtraction?.checked).toBe(50);
    expect(parsed.lastExtraction?.newlyExtractable).toBe(26);
    expect(extractionEditionKey("cotil", "2025")).toBe("cotil:2025");
    expect(isPackOfficialProvider("official-archive")).toBe(true);
    expect(isPackOfficialProvider("expanded-bank")).toBe(true);
    expect(isPackOfficialProvider("pollinations")).toBe(false);
    expect(parsed.status).toBe("pending");
    expect(parsed.packQuestionIds).toEqual(["q1", "q2"]);
    expect(parsed.chunkIndex).toBe(7);
    expect(parsed.exhaustedSubjectIds).toEqual(["historia-ef"]);
  });

  it("corrupt or foreign state falls back to fresh, never throws", () => {
    expect(parsePackState("{nope", NOW).status).toBe("idle");
    expect(parsePackState(JSON.stringify({ version: 99 }), NOW).packQuestionIds).toEqual([]);
    expect(parsePackState(null, NOW).trackId).toBeNull();
  });

  it("goal change keeps pack ownership, resets exhaustion, honors pause", () => {
    const state = {
      ...emptyPackState(NOW),
      trackId: "enem",
      status: "ready" as const,
      packQuestionIds: ["q1"],
      exhaustedSubjectIds: ["matematica"],
    };
    const next = reconcilePackTrack(state, "vestibulares", NOW);
    expect(next.packQuestionIds).toEqual(["q1"]);
    expect(next.exhaustedSubjectIds).toEqual([]);
    expect(next.status).toBe("pending");
    expect(reconcilePackTrack({ ...state, paused: true }, "vestibulares", NOW).status).toBe(
      "paused",
    );
    expect(reconcilePackTrack(state, "enem", NOW)).toBe(state);
  });
});

describe("clear safety", () => {
  const empty = {
    attemptedQuestionIds: new Set<string>(),
    listedQuestionIds: new Set<string>(),
    taggedQuestionIds: new Set<string>(),
  };

  it("only untouched pack-downloaded official questions are clearable", () => {
    const questions = [
      question({ id: "untouched" }),
      question({ id: "extracted-untouched", aiProvider: "official-archive" }),
      question({ id: "attempted" }),
      question({ id: "bookmarked", bookmarked: true }),
      question({ id: "noted", personalNote: "minha anotação" }),
      question({ id: "edited", editedAt: NOW }),
      question({ id: "flagged", qualityFlaggedAt: NOW }),
      question({ id: "listed" }),
      question({ id: "tagged" }),
      question({ id: "manual", source: "manual", aiProvider: null }),
      question({ id: "ai", source: "ai", aiProvider: "some-ai" }),
      question({ id: "starter", source: "imported", aiProvider: "gostudy-starter" }),
      question({ id: "user-question-not-in-pack" }),
    ];
    const partition = partitionPackClear({
      packQuestionIds: [
        "untouched",
        "extracted-untouched",
        "attempted",
        "bookmarked",
        "noted",
        "edited",
        "flagged",
        "listed",
        "tagged",
        "manual",
        "ai",
        "starter",
        "gone",
      ],
      questions,
      attemptedQuestionIds: new Set(["attempted"]),
      listedQuestionIds: new Set(["listed"]),
      taggedQuestionIds: new Set(["tagged"]),
    });
    expect(partition.clearableIds).toEqual(["untouched", "extracted-untouched"]);
    expect(partition.preservedIds).toEqual([
      "attempted",
      "bookmarked",
      "noted",
      "edited",
      "flagged",
      "listed",
      "tagged",
      "manual",
      "ai",
      "starter",
    ]);
    expect(partition.missingIds).toEqual(["gone"]);
    // A question never recorded as pack-downloaded is never touched.
    expect(partition.clearableIds).not.toContain("user-question-not-in-pack");
  });

  it("soft-deleted pack questions count as missing, not preserved", () => {
    const partition = partitionPackClear({
      packQuestionIds: ["q1"],
      questions: [question({ deletedAt: NOW })],
      ...empty,
    });
    expect(partition.missingIds).toEqual(["q1"]);
    expect(partition.clearableIds).toEqual([]);
  });
});
