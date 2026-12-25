import { describe, expect, it } from "vitest";

import { questionStemExposureHash } from "./practice-logic";
import {
  deviceRegistryFromExposureState,
  emptyExposureState,
  exposureStateFromDeviceRegistry,
  exposureCountByKey,
  exposureForQuestion,
  exposureKeyForExternalId,
  exposureKeyForPrompt,
  exposureKeysForQuestion,
  EXPOSURE_MAX_AGE_MS,
  isQuestionExposed,
  lastSeenAtByExposureKey,
  MAX_EXPOSURE_ENTRIES,
  mergeExposureStates,
  parseQuestionExposureState,
  partitionByExposure,
  pruneExposureState,
  recordExposureKeys,
  recordQuestionExposures,
  seenExposureKeys,
  type QuestionExposureState,
} from "./question-exposure-logic";

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0);
const PROMPT =
  "Leia o texto e responda: qual é a principal causa do aquecimento global segundo o autor?";

describe("exposure identity keys", () => {
  it("keys a seed candidate by externalId and stem", () => {
    const keys = exposureKeysForQuestion({ externalId: "expanded:enem-2023-q1", prompt: PROMPT });
    expect(keys).toContain("e:expanded:enem-2023-q1");
    expect(keys.some((key) => key.startsWith("s:"))).toBe(true);
  });

  it("recovers the externalId from virtual seed ids and ref provenance", () => {
    expect(exposureKeysForQuestion({ id: "seed:expanded:etec-2024-q5" })).toEqual([
      "e:expanded:etec-2024-q5",
    ]);
    const materialized = {
      id: "0192-local-uuid",
      prompt: PROMPT,
      explanation:
        "ETEC 2024 · Prova oficial\nFonte: https://example.org/p.pdf\nref:expanded:etec-2024-q5",
    };
    expect(exposureKeysForQuestion(materialized)).toContain("e:expanded:etec-2024-q5");
  });

  it("stem key ignores numbering, case, accents and punctuation", () => {
    const a = exposureKeyForPrompt(`Questão 12 - ${PROMPT}`);
    const b = exposureKeyForPrompt(PROMPT.toUpperCase().replace("É", "E"));
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    expect(
      exposureKeyForPrompt("Outra pergunta completamente diferente sobre fotossíntese?"),
    ).not.toBe(a);
  });

  it("refuses generic short stems and blank external ids", () => {
    expect(exposureKeyForPrompt("2 + 2 = ?")).toBeNull();
    expect(exposureKeyForExternalId("   ")).toBeNull();
    expect(exposureKeysForQuestion({ id: "local-only" })).toEqual([]);
  });
});

describe("record + lookup", () => {
  it("a shown seed question matches its materialized copy and vice versa", () => {
    const shown = recordQuestionExposures(
      emptyExposureState(),
      [{ externalId: "expanded:enem-2023-q1", prompt: PROMPT }],
      NOW,
    );
    // Same question after materialization: local id + ref line.
    expect(
      exposureForQuestion(shown, {
        id: "local-uuid",
        prompt: PROMPT,
        explanation: "ENEM 2023\nref:expanded:enem-2023-q1",
      }),
    ).toEqual({ count: 1, lastSeenAt: NOW });
    // Own/manual copy sharing only the stem.
    expect(isQuestionExposed(shown, { id: "manual-1", prompt: PROMPT })).toBe(true);
    // Fresh question stays fresh.
    expect(
      isQuestionExposed(shown, {
        externalId: "expanded:enem-2023-q2",
        prompt: "Pergunta nova sobre geografia do Brasil e seus biomas?",
      }),
    ).toBe(false);
  });

  it("counts repeat showings, dedupes within a batch, never mutates input", () => {
    const question = { externalId: "expanded:x1", prompt: PROMPT };
    const once = recordQuestionExposures(emptyExposureState(), [question, question], NOW);
    expect(exposureForQuestion(once, question)?.count).toBe(1);
    const twice = recordQuestionExposures(once, [question], NOW + 1000);
    expect(exposureForQuestion(twice, question)).toEqual({ count: 2, lastSeenAt: NOW + 1000 });
    expect(exposureForQuestion(once, question)?.count).toBe(1);
  });

  it("exposes seen keys / last-seen / counts for draw ordering", () => {
    const state = recordExposureKeys(emptyExposureState(), ["e:a", "e:b"], NOW);
    expect(seenExposureKeys(state)).toEqual(new Set(["e:a", "e:b"]));
    expect(lastSeenAtByExposureKey(state).get("e:a")).toBe(NOW);
    expect(exposureCountByKey(state).get("e:b")).toBe(1);
  });

  it("partitions a pool fresh-first preserving order", () => {
    const pool = [
      { externalId: "expanded:1", prompt: "Primeira pergunta sobre história do Brasil colonial?" },
      { externalId: "expanded:2", prompt: PROMPT },
      { externalId: "expanded:3", prompt: "Terceira pergunta sobre química orgânica e ligações?" },
    ];
    const state = recordQuestionExposures(emptyExposureState(), [pool[1]!], NOW);
    const { fresh, exposed } = partitionByExposure(state, pool);
    expect(fresh.map((q) => q.externalId)).toEqual(["expanded:1", "expanded:3"]);
    expect(exposed.map((q) => q.externalId)).toEqual(["expanded:2"]);
  });
});

describe("parse / prune / merge", () => {
  it("parses stored JSON and drops invalid entries without fabricating", () => {
    const parsed = parseQuestionExposureState(
      JSON.stringify({
        v: 1,
        entries: {
          "e:ok": [3, NOW],
          "e:bad-count": [0, NOW],
          "e:bad-time": [1, "ontem"],
          "x:wrong-prefix-shape": "nope",
          "": [1, NOW],
        },
      }),
      NOW,
    );
    expect(Object.keys(parsed.entries)).toEqual(["e:ok"]);
    expect(parseQuestionExposureState(null)).toEqual(emptyExposureState());
    expect(parseQuestionExposureState("{broken")).toEqual(emptyExposureState());
    expect(parseQuestionExposureState({ entries: [1, 2] })).toEqual(emptyExposureState());
  });

  it("clamps future timestamps from a wrong device clock", () => {
    const parsed = parseQuestionExposureState(
      { v: 1, entries: { "e:a": [1, NOW + 10 * EXPOSURE_MAX_AGE_MS] } },
      NOW,
    );
    expect(parsed.entries["e:a"]).toEqual([1, NOW]);
  });

  it("prunes entries unseen for over a year and caps oldest-first", () => {
    const state: QuestionExposureState = {
      v: 1,
      entries: {
        "e:ancient": [9, NOW - EXPOSURE_MAX_AGE_MS - 1],
        "e:old": [1, NOW - 1000],
        "e:new": [1, NOW],
      },
    };
    expect(Object.keys(pruneExposureState(state, NOW).entries).sort()).toEqual(["e:new", "e:old"]);
    expect(Object.keys(pruneExposureState(state, NOW, 1).entries)).toEqual(["e:new"]);
  });

  it("recording beyond the cap keeps the most recent entries", () => {
    let state = emptyExposureState();
    const keys = Array.from({ length: MAX_EXPOSURE_ENTRIES + 50 }, (_, i) => `e:q${i}`);
    state = recordExposureKeys(state, keys.slice(0, MAX_EXPOSURE_ENTRIES), NOW - 1000);
    state = recordExposureKeys(state, keys.slice(MAX_EXPOSURE_ENTRIES), NOW);
    expect(Object.keys(state.entries)).toHaveLength(MAX_EXPOSURE_ENTRIES);
    expect(state.entries[`e:q${MAX_EXPOSURE_ENTRIES + 49}`]).toBeDefined();
  });

  it("merge never un-sees: max count and latest last-seen win", () => {
    const a: QuestionExposureState = { v: 1, entries: { "e:x": [5, NOW - 5000], "e:y": [1, NOW] } };
    const b: QuestionExposureState = { v: 1, entries: { "e:x": [2, NOW], "e:z": [1, NOW] } };
    const merged = mergeExposureStates(a, b, NOW);
    expect(merged.entries["e:x"]).toEqual([5, NOW]);
    expect(Object.keys(merged.entries).sort()).toEqual(["e:x", "e:y", "e:z"]);
  });

  it("round-trips through JSON (preference / .studyprofile shape)", () => {
    const state = recordQuestionExposures(
      emptyExposureState(),
      [{ externalId: "expanded:enem-2023-q1", prompt: PROMPT }],
      NOW,
    );
    expect(parseQuestionExposureState(JSON.parse(JSON.stringify(state)), NOW)).toEqual(state);
  });
});

describe("interop with the device-local registry (part A)", () => {
  it("stem key hash matches practice-logic's stemExposureHash format", () => {
    expect(exposureKeyForPrompt(PROMPT)).toBe(`s:${questionStemExposureHash(PROMPT)}`);
  });

  it("portable -> device: external ids become seed ids, stems carry over", () => {
    const state = recordQuestionExposures(
      emptyExposureState(),
      [{ externalId: "expanded:enem-2023-q1", prompt: PROMPT }],
      NOW,
    );
    const registry = deviceRegistryFromExposureState(state);
    expect(registry.byQuestionId["seed:expanded:enem-2023-q1"]).toBe(NOW);
    expect(registry.byStemHash[questionStemExposureHash(PROMPT)]).toBe(NOW);
  });

  it("device -> portable: seed ids and stems promote, local ids drop", () => {
    const state = exposureStateFromDeviceRegistry(
      {
        version: 1,
        byQuestionId: { "seed:expanded:etec-2024-q5": NOW, "local-uuid-1": NOW },
        byStemHash: { [questionStemExposureHash(PROMPT)]: NOW },
      },
      NOW,
    );
    expect(state.entries["e:expanded:etec-2024-q5"]).toEqual([1, NOW]);
    expect(isQuestionExposed(state, { prompt: PROMPT })).toBe(true);
    expect(Object.keys(state.entries).some((key) => key.includes("local-uuid"))).toBe(false);
  });
});
