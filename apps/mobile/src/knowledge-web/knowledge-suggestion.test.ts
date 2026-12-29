import { describe, expect, it } from "vitest";

import {
  DEFAULT_KNOWLEDGE_FILTERS,
  childrenOf,
  type KnowledgeNodeEvidence,
  type KnowledgeRelation,
} from "./knowledge-logic";
import {
  activeFilterCount,
  resolvePeekNodeId,
  suggestedFocus,
  trackDimLevel,
} from "./knowledge-suggestion";

const relation = (fromId: string, toId: string): KnowledgeRelation => ({
  id: `${fromId}->${toId}`,
  fromId,
  toId,
  type: "prerequisite",
  justification: { "pt-BR": "base antes do dependente", "en-US": "base before dependent" },
  provenance: "test",
  validationStatus: "validated",
  editorialReviewed: true,
});

const evidence = (
  nodeId: string,
  state: KnowledgeNodeEvidence["state"],
  lastEvidenceAt: string | null = null,
): KnowledgeNodeEvidence => ({
  nodeId,
  state,
  scope: "module",
  attempts: 3,
  distinctQuestions: 3,
  lastEvidenceAt,
  lessonsCompleted: 1,
  lessonsTotal: 4,
  flashcardsDue: 0,
  flashcardsTotal: 0,
});

describe("suggestedFocus (Teia B+ rule)", () => {
  it("pending prerequisite of a touched dependent wins, with the dependent named", () => {
    const base = childrenOf("matematica")[0]!;
    const dependent = childrenOf("fisica")[0]!;
    const result = suggestedFocus({
      relations: [relation(base.id, dependent.id)],
      evidence: new Map([
        [dependent.id, evidence(dependent.id, "in_progress")],
        [base.id, evidence(base.id, "in_progress")],
      ]),
      trackSubjectIds: ["matematica", "fisica"],
    });
    expect(result).toEqual({
      nodeId: base.id,
      reason: "pending_prerequisite",
      dependentId: dependent.id,
    });
  });

  it("consolidated prerequisite is not pending; in-progress track node is next", () => {
    const base = childrenOf("matematica")[0]!;
    const dependent = childrenOf("fisica")[0]!;
    const other = childrenOf("matematica")[1]!;
    const result = suggestedFocus({
      relations: [relation(base.id, dependent.id)],
      evidence: new Map([
        [dependent.id, evidence(dependent.id, "in_progress", "2026-12-20T00:00:00.000Z")],
        [base.id, evidence(base.id, "consolidated")],
        [other.id, evidence(other.id, "in_progress", "2026-12-28T00:00:00.000Z")],
      ]),
      trackSubjectIds: ["matematica"],
    });
    // fisica is outside the track, so the recent matematica node wins.
    expect(result).toEqual({
      nodeId: other.id,
      reason: "in_progress_track",
      dependentId: null,
    });
  });

  it("first visit falls back to the first track subject, never empty", () => {
    expect(
      suggestedFocus({
        relations: [],
        evidence: new Map(),
        trackSubjectIds: ["portugues", "matematica"],
      }),
    ).toEqual({ nodeId: "portugues", reason: "first_track_subject", dependentId: null });
    expect(suggestedFocus({ relations: [], evidence: new Map(), trackSubjectIds: [] })).toBeNull();
  });
});

describe("resolvePeekNodeId", () => {
  it("selection > last explored > suggestion; stale ids are skipped", () => {
    expect(
      resolvePeekNodeId({
        selectedNodeId: "fisica",
        history: ["matematica"],
        suggestedNodeId: "portugues",
      }),
    ).toBe("fisica");
    expect(
      resolvePeekNodeId({
        selectedNodeId: null,
        history: ["matematica", "fisica"],
        suggestedNodeId: "portugues",
      }),
    ).toBe("fisica");
    expect(
      resolvePeekNodeId({
        selectedNodeId: "gone",
        history: ["also-gone"],
        suggestedNodeId: "portugues",
      }),
    ).toBe("portugues");
    expect(
      resolvePeekNodeId({ selectedNodeId: null, history: [], suggestedNodeId: null }),
    ).toBeNull();
  });
});

describe("filters + track dimming", () => {
  it("counts active filter dimensions for the badge", () => {
    expect(activeFilterCount(DEFAULT_KNOWLEDGE_FILTERS)).toBe(0);
    expect(
      activeFilterCount({
        subjectId: "matematica",
        state: "in_progress",
        relationType: null,
        explored: "unexplored",
      }),
    ).toBe(3);
  });

  it("track scope dims only non-track subjects in overview", () => {
    const base = { nodeSubjectId: "historia", trackSubjectIds: ["matematica"] };
    expect(trackDimLevel({ ...base, scope: "track", overview: true })).toBe(2);
    expect(trackDimLevel({ ...base, scope: "all", overview: true })).toBe(0);
    expect(trackDimLevel({ ...base, scope: "track", overview: false })).toBe(0);
    expect(
      trackDimLevel({
        scope: "track",
        overview: true,
        nodeSubjectId: "matematica",
        trackSubjectIds: ["matematica"],
      }),
    ).toBe(0);
    expect(trackDimLevel({ ...base, scope: "track", overview: true, trackSubjectIds: [] })).toBe(0);
  });
});
