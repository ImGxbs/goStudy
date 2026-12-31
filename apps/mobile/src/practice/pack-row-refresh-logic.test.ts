import { describe, expect, it } from "vitest";

import type { Question } from "@study-platform/core";

import {
  packRowProvenance,
  partitionMaterializedClear,
  planPackRowRefresh,
  type PackRowCandidate,
} from "./pack-row-refresh-logic";

const NOW = "2026-12-31T20:00:00.000Z";
const REF = "expanded:cefetmg-2026-q027";

function packRow(overrides: Partial<PackRowCandidate> = {}): PackRowCandidate {
  return {
    providerId: "expanded-bank",
    externalId: REF,
    type: "multiple_choice",
    prompt: "O perímetro da figura é igual a",
    difficulty: "medium",
    payload: { options: ["4√10 + 4√5 + 6√2", "10", "12", "14"], correctIndex: 0 },
    attribution: "CEFET-MG 2026 · reprodução apenas para fins didáticos, citada a fonte",
    license: "Banco de Questões (bsvaz) · prova oficial, direitos da banca · não comercial",
    sourceUrl: "https://example.test/cefet-2026.pdf",
    bancaNome: "CEFET-MG",
    year: 2026,
    area: null,
    provenanceTier: "official",
    sourceName: "CEFET-MG",
    provenanceNote: null,
    ...overrides,
  };
}

/** Row materialized by opening the exam on the defective pack v4. */
function savedRow(
  overrides: Omit<Partial<Question>, "payload"> & { payload?: Question["payload"] } = {},
): Question {
  const candidate = packRow();
  return {
    id: "q-saved-1",
    profileId: "p1",
    subjectId: "s-mat",
    topicId: null,
    type: "multiple_choice",
    prompt: "O perímetro da figura é igual a",
    explanation: packRowProvenance(candidate),
    difficulty: "medium",
    source: "imported",
    aiProvider: "expanded-bank",
    aiModel: candidate.license,
    payload: { options: ["4 + 4√10 – √5 + 6√2", "10", "12", "14"], correctIndex: 0 },
    sortOrder: 0,
    qualityFlaggedAt: null,
    bookmarked: false,
    personalNote: null,
    editedAt: null,
    banca: "CEFET-MG",
    examYear: 2026,
    orgao: null,
    cargo: null,
    area: null,
    provenanceTier: "official",
    sourceName: "CEFET-MG",
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: "device",
    ...overrides,
  } as Question;
}

describe("planPackRowRefresh (fix A)", () => {
  it("Gabriel scenario: defective materialized row refreshes from fixed pack, same id", () => {
    const updates = planPackRowRefresh([savedRow()], [packRow()]);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.questionId).toBe("q-saved-1");
    expect(updates[0]!.ref).toBe(REF);
    expect(updates[0]!.candidate.payload).toEqual({
      options: ["4√10 + 4√5 + 6√2", "10", "12", "14"],
      correctIndex: 0,
    });
    expect(updates[0]!.explanation).toContain(`ref:${REF}`);
  });

  it("is idempotent: already-fixed row plans nothing", () => {
    const fixed = savedRow({ payload: packRow().payload as Question["payload"] });
    expect(planPackRowRefresh([fixed], [packRow()])).toEqual([]);
  });

  it("never overwrites a user-edited row", () => {
    expect(planPackRowRefresh([savedRow({ editedAt: NOW })], [packRow()])).toEqual([]);
  });

  it("keeps touched rows refreshable (attempts/favorite/note preserved by same id)", () => {
    const touched = savedRow({ bookmarked: true, personalNote: "revisar" });
    expect(planPackRowRefresh([touched], [packRow()])).toHaveLength(1);
  });

  it("ignores own/manual/AI rows and refs absent from the pack", () => {
    expect(planPackRowRefresh([savedRow({ source: "manual" })], [packRow()])).toEqual([]);
    expect(planPackRowRefresh([savedRow()], [packRow({ externalId: "expanded:other" })])).toEqual(
      [],
    );
    expect(planPackRowRefresh([savedRow({ explanation: "sem ref" })], [packRow()])).toEqual([]);
  });

  it("later pack row wins per ref; missing prompt text also refreshes", () => {
    const older = packRow({ prompt: "enunciado truncado" });
    const newer = packRow({ prompt: "enunciado completo restaurado" });
    const updates = planPackRowRefresh([savedRow({ payload: packRow().payload as Question["payload"] })], [older, newer]);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.candidate.prompt).toBe("enunciado completo restaurado");
  });
});

describe("partitionMaterializedClear (fix C)", () => {
  const empty = new Set<string>();

  it("clears untouched materialized official ref rows", () => {
    const result = partitionMaterializedClear({
      questions: [savedRow()],
      attemptedQuestionIds: empty,
      listedQuestionIds: empty,
      taggedQuestionIds: empty,
    });
    expect(result.clearableIds).toEqual(["q-saved-1"]);
    expect(result.preservedIds).toEqual([]);
  });

  it("preserves attempted, favorited, noted, edited, listed and tagged rows", () => {
    const rows = [
      savedRow({ id: "attempted" }),
      savedRow({ id: "favorited", bookmarked: true }),
      savedRow({ id: "noted", personalNote: "nota" }),
      savedRow({ id: "edited", editedAt: NOW }),
      savedRow({ id: "listed" }),
      savedRow({ id: "tagged" }),
    ];
    const result = partitionMaterializedClear({
      questions: rows,
      attemptedQuestionIds: new Set(["attempted"]),
      listedQuestionIds: new Set(["listed"]),
      taggedQuestionIds: new Set(["tagged"]),
    });
    expect(result.clearableIds).toEqual([]);
    expect(result.preservedIds.sort()).toEqual(
      ["attempted", "edited", "favorited", "listed", "noted", "tagged"].sort(),
    );
  });

  it("never clears own, AI, unofficial or ref-less rows; excludes pack-owned", () => {
    const rows = [
      savedRow({ id: "own", source: "manual" }),
      savedRow({ id: "ai", source: "ai", aiProvider: "gemini" }),
      savedRow({ id: "unofficial", provenanceTier: "unofficial" }),
      savedRow({ id: "refless", explanation: "importada sem ref" }),
      savedRow({ id: "pack-owned" }),
    ];
    const result = partitionMaterializedClear({
      questions: rows,
      attemptedQuestionIds: empty,
      listedQuestionIds: empty,
      taggedQuestionIds: empty,
      excludeIds: new Set(["pack-owned"]),
    });
    expect(result.clearableIds).toEqual([]);
    expect(result.preservedIds).toEqual([]);
  });
});
