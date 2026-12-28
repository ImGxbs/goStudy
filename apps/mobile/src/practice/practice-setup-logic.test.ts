import { describe, expect, it } from "vitest";

import {
  orderSetupTiles,
  recommendedChallengeTopicId,
  recommendedFixationSubjectId,
  recommendedSimuladoTrackId,
  setupGridWindow,
} from "./practice-setup-logic";

describe("recommendedFixationSubjectId", () => {
  const subjects = [{ id: "por" }, { id: "mat" }, { id: "fra" }];
  const counts = { por: 857, mat: 917, fra: 3 };

  it("pre-selects the most recently practiced subject", () => {
    expect(
      recommendedFixationSubjectId(subjects, counts, [
        { subjectId: "por", topicId: null, answeredAt: "2026-12-20T10:00:00.000Z" },
        { subjectId: "mat", topicId: null, answeredAt: "2026-12-27T10:00:00.000Z" },
      ]),
    ).toBe("mat");
  });

  it("falls back to the first subject that can fill a session", () => {
    expect(recommendedFixationSubjectId(subjects, counts, [])).toBe("por");
    expect(
      recommendedFixationSubjectId(subjects, { por: 3, mat: 917, fra: 3 }, [
        { subjectId: "gone", topicId: null, answeredAt: "2026-12-27T10:00:00.000Z" },
      ]),
    ).toBe("mat");
  });

  it("never invents a subject", () => {
    expect(recommendedFixationSubjectId([], {}, [])).toBeNull();
    expect(recommendedFixationSubjectId(subjects, {}, [])).toBe("por");
  });
});

describe("recommendedChallengeTopicId", () => {
  const modules = [
    { subjectId: "mat", topicId: "funcoes", hardCount: 2 },
    { subjectId: "mat", topicId: "geometria", hardCount: 12 },
    { subjectId: "por", topicId: "interpretacao", hardCount: 9 },
  ];
  const parents = new Map<string, string | null>([
    ["funcoes-quadratica", "funcoes"],
    ["funcoes", null],
    ["geometria", null],
    ["interpretacao", null],
  ]);

  it("walks a subtopic attempt up to its module", () => {
    expect(
      recommendedChallengeTopicId(
        modules,
        [
          {
            subjectId: "mat",
            topicId: "funcoes-quadratica",
            answeredAt: "2026-12-27T10:00:00.000Z",
          },
        ],
        parents,
      ),
    ).toBe("funcoes");
  });

  it("falls back to the first module with enough hard questions", () => {
    expect(recommendedChallengeTopicId(modules, [], parents)).toBe("geometria");
    expect(recommendedChallengeTopicId([], [], parents)).toBeNull();
  });
});

describe("recommendedSimuladoTrackId", () => {
  const tracks = [
    { id: "etec", group: "vestibulinhos" },
    { id: "enem", group: "vestibulares" },
    { id: "fuvest", group: "vestibulares" },
  ];

  it("pre-selects the goal track, even a vestibulinho", () => {
    expect(recommendedSimuladoTrackId(tracks, "etec")).toBe("etec");
  });

  it("falls back to the first regular track", () => {
    expect(recommendedSimuladoTrackId(tracks, null)).toBe("enem");
    expect(recommendedSimuladoTrackId(tracks, "missing")).toBe("enem");
    expect(recommendedSimuladoTrackId([], "enem")).toBeNull();
  });
});

describe("orderSetupTiles", () => {
  it("puts the recommended first and thin tiles last, stably", () => {
    const items = [
      { id: "fra", count: 3 },
      { id: "por", count: 857 },
      { id: "mat", count: 917 },
      { id: "cie", count: 1 },
      { id: "his", count: 367 },
    ];
    const ordered = orderSetupTiles(items, {
      idOf: (item) => item.id,
      countOf: (item) => item.count,
      thinBelow: 10,
      firstId: "mat",
    });
    expect(ordered.map((item) => item.id)).toEqual(["mat", "por", "his", "fra", "cie"]);
  });
});

describe("setupGridWindow", () => {
  const items = Array.from({ length: 17 }, (_, index) => ({
    id: `s${index}`,
    name: index === 3 ? "Matemática" : `Matéria ${index}`,
  }));
  const base = {
    expanded: false,
    selectedId: "s0",
    idOf: (item: (typeof items)[number]) => item.id,
    searchTextOf: (item: (typeof items)[number]) => item.name,
  };

  it("shows six tiles and counts the hidden rest", () => {
    const window = setupGridWindow(items, { ...base, search: "" });
    expect(window.visible).toHaveLength(6);
    expect(window.hiddenCount).toBe(11);
    expect(window.searching).toBe(false);
  });

  it("keeps the selected tile inside the collapsed window", () => {
    const window = setupGridWindow(items, { ...base, search: "", selectedId: "s16" });
    expect(window.visible.map((item) => item.id)).toContain("s16");
    expect(window.visible).toHaveLength(6);
  });

  it("searches accent-insensitively and shows every match", () => {
    const window = setupGridWindow(items, { ...base, search: "matematica" });
    expect(window.visible.map((item) => item.id)).toEqual(["s3"]);
    expect(window.hiddenCount).toBe(0);
    expect(window.searching).toBe(true);
  });

  it("expanded shows everything", () => {
    const window = setupGridWindow(items, { ...base, search: "", expanded: true });
    expect(window.visible).toHaveLength(17);
    expect(window.hiddenCount).toBe(0);
  });
});
