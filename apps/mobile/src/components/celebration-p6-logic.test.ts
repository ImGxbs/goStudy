import { describe, expect, it } from "vitest";

import {
  P6_CORE_FRACTION,
  P6_CORE_MS,
  P6_LOW_END_MOTE_CAP,
  P6_REDUCED_MS,
  P6_TOTAL_MS,
  P6_WINDOWS,
  celebrationP6Eligible,
  celebrationP6Voice,
  p6CheckSegments,
  p6MoteState,
  p6Motes,
  p6RingFraction,
  p6RingRotations,
  p6StatWindow,
  p6WindowProgress,
  resolveCelebrationP6,
} from "./celebration-p6-logic";

describe("P6 eligibility: rare completion only", () => {
  it("simulado and complete booklet earn the hero", () => {
    expect(celebrationP6Eligible({ mode: "simulado", pastExamComplete: null, total: 45 })).toBe(
      true,
    );
    expect(celebrationP6Eligible({ mode: "simulado", pastExamComplete: true, total: 45 })).toBe(
      true,
    );
    // A complete booklet earns it at any size.
    expect(celebrationP6Eligible({ mode: "simulado", pastExamComplete: true, total: 12 })).toBe(
      true,
    );
  });

  it("partial booklet and everyday modes never do", () => {
    expect(celebrationP6Eligible({ mode: "simulado", pastExamComplete: false, total: 45 })).toBe(
      false,
    );
    for (const mode of ["daily", "fixation", "review", "challenge"]) {
      expect(celebrationP6Eligible({ mode, pastExamComplete: null, total: 45 })).toBe(false);
    }
  });

  it("small generic exams never do (QA: no per-question hero)", () => {
    for (const total of [0, 1, 10, 19]) {
      expect(celebrationP6Eligible({ mode: "simulado", pastExamComplete: null, total })).toBe(
        false,
      );
    }
    expect(celebrationP6Eligible({ mode: "simulado", pastExamComplete: null, total: 20 })).toBe(
      true,
    );
  });
});

describe("P6 theme voices: same timing, different material", () => {
  it("maps theme ids to voices", () => {
    expect(celebrationP6Voice("liquid-glass")).toBe("liquid-glass");
    expect(celebrationP6Voice("liquid-glass-light")).toBe("liquid-glass");
    expect(celebrationP6Voice("one-ui-dark")).toBe("one-ui");
    expect(celebrationP6Voice("one-ui-light")).toBe("one-ui");
    expect(celebrationP6Voice("material-dark")).toBe("material");
    expect(celebrationP6Voice("initial-dark")).toBe("default");
    expect(celebrationP6Voice("minimalist-light")).toBe("default");
  });

  it("Liquid Glass ambient+gold, One UI minimal particles, Material thick ring", () => {
    const glass = resolveCelebrationP6("liquid-glass", { reducedMotion: false });
    expect(glass.ambientPulse).toBe(true);
    expect(glass.ringArc).toBe("teal-gold");
    const oneUi = resolveCelebrationP6("one-ui-dark", { reducedMotion: false });
    expect(oneUi.ringArc).toBe("blue");
    expect(oneUi.motes).toBeLessThan(glass.motes);
    expect(oneUi.ambientPulse).toBe(false);
    const material = resolveCelebrationP6("material-dark", { reducedMotion: false });
    expect(material.ringArc).toBe("tonal");
    expect(material.ringStrokeDp).toBeGreaterThan(glass.ringStrokeDp);
    // Same timing in every voice.
    for (const spec of [glass, oneUi, material]) {
      expect(spec.totalMs).toBe(P6_TOTAL_MS);
      expect(spec.animate).toBe(true);
    }
  });

  it("core is ~1.2s inside the total timeline", () => {
    expect(P6_CORE_MS).toBe(1200);
    expect(P6_CORE_FRACTION).toBeCloseTo(0.75);
    expect(P6_WINDOWS.motes[1]).toBeLessThanOrEqual(P6_CORE_FRACTION);
    expect(P6_WINDOWS.statsStart).toBeGreaterThanOrEqual(P6_CORE_FRACTION - 0.1);
  });
});

describe("P6 reduced motion and low-end", () => {
  it("reduced is a pure crossfade: no motes, no ambient, final state", () => {
    for (const themeId of ["liquid-glass", "one-ui-dark", "material-dark"]) {
      const spec = resolveCelebrationP6(themeId, { reducedMotion: true });
      expect(spec.animate).toBe(false);
      expect(spec.totalMs).toBe(P6_REDUCED_MS);
      expect(spec.motes).toBe(0);
      expect(spec.ambientPulse).toBe(false);
    }
  });

  it("reduced wins over low-end", () => {
    const spec = resolveCelebrationP6("liquid-glass", { reducedMotion: true, lowEnd: true });
    expect(spec.animate).toBe(false);
    expect(spec.totalMs).toBe(P6_REDUCED_MS);
  });

  it("low-end degrades motes/ambient/throttle, never erases", () => {
    const spec = resolveCelebrationP6("liquid-glass", { reducedMotion: false, lowEnd: true });
    expect(spec.animate).toBe(true);
    expect(spec.motes).toBe(P6_LOW_END_MOTE_CAP);
    expect(spec.ambientPulse).toBe(false);
    expect(spec.countUpdateMs).toBe(50);
    expect(spec.totalMs).toBeLessThan(P6_TOTAL_MS);
  });
});

describe("P6 ring, check, stats geometry", () => {
  it("ring fills to the answered share, blanks unfilled", () => {
    expect(p6RingFraction(0, 45, 45)).toBe(0);
    expect(p6RingFraction(1, 45, 45)).toBe(1);
    expect(p6RingFraction(1, 30, 45)).toBeCloseTo(2 / 3);
    expect(p6RingFraction(1, 0, 45)).toBe(0);
    expect(p6RingFraction(1, 50, 45)).toBe(1);
    expect(p6RingFraction(1, 10, 0)).toBe(0);
    // Monotonic through the window.
    const samples = [0, 0.2, 0.4, 0.62, 1].map((p) => p6RingFraction(p, 45, 45));
    expect(samples).toEqual([...samples].sort((a, b) => a - b));
  });

  it("half-ring rotations sweep right then left, clockwise", () => {
    expect(p6RingRotations(0)).toEqual({ rightDeg: -180, leftDeg: -180 });
    expect(p6RingRotations(0.25)).toEqual({ rightDeg: -90, leftDeg: -180 });
    expect(p6RingRotations(0.5)).toEqual({ rightDeg: 0, leftDeg: -180 });
    expect(p6RingRotations(0.75)).toEqual({ rightDeg: 0, leftDeg: -90 });
    expect(p6RingRotations(1)).toEqual({ rightDeg: 0, leftDeg: 0 });
    expect(p6RingRotations(2)).toEqual({ rightDeg: 0, leftDeg: 0 });
  });

  it("check draws short then long, complete by ring end", () => {
    expect(p6CheckSegments(0)).toEqual({ short: 0, long: 0 });
    const mid = p6CheckSegments(P6_WINDOWS.check[0] + 0.05);
    expect(mid.short).toBeGreaterThan(0);
    expect(mid.long).toBe(0);
    expect(p6CheckSegments(1)).toEqual({ short: 1, long: 1 });
  });

  it("stats cascade in order after the core", () => {
    const windows = [0, 1, 2].map(p6StatWindow);
    expect(windows[0]![0]).toBeLessThan(windows[1]![0]);
    expect(windows[1]![0]).toBeLessThan(windows[2]![0]);
    for (const window of windows) {
      expect(window[0]).toBeGreaterThanOrEqual(P6_WINDOWS.statsStart);
      expect(window[1]).toBeLessThanOrEqual(1);
    }
  });

  it("window progress clamps outside the window", () => {
    expect(p6WindowProgress(0, P6_WINDOWS.ring)).toBe(0);
    expect(p6WindowProgress(1, P6_WINDOWS.ring)).toBe(1);
    expect(p6WindowProgress(Number.NaN, P6_WINDOWS.ring)).toBe(0);
  });
});

describe("P6 contained motes", () => {
  it("deterministic field inside the card", () => {
    const motes = p6Motes(10);
    expect(motes).toHaveLength(10);
    expect(p6Motes(10)).toEqual(motes);
    for (const mote of motes) {
      expect(mote.x).toBeGreaterThanOrEqual(0.08);
      expect(mote.x).toBeLessThanOrEqual(0.92);
      expect(mote.y).toBeGreaterThanOrEqual(0.55);
      expect(mote.y).toBeLessThanOrEqual(0.9);
    }
    expect(p6Motes(0)).toEqual([]);
  });

  it("motes are gone before and after the core", () => {
    for (const mote of p6Motes(10)) {
      expect(p6MoteState(0, mote).opacity).toBe(0);
      expect(p6MoteState(1, mote).opacity).toBe(0);
      expect(p6MoteState(P6_CORE_FRACTION, mote).opacity).toBe(0);
    }
    const lit = p6Motes(10).some((mote) => p6MoteState(0.45, mote).opacity > 0);
    expect(lit).toBe(true);
  });
});
