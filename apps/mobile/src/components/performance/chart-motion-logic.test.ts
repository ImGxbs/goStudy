/**
 * Pilot C3 decisions: 13 slot targets for 7/10/13 buckets,
 * retarget from the on-screen snapshot (rapid taps never queue
 * or reset), integer counting on the shared progress, per-theme
 * voices and tier degradations (reduced > low-end).
 */
import { describe, expect, it } from "vitest";

import {
  CHART_SLOT_COUNT,
  chartFadeThroughRanges,
  chartSlotTargets,
  countingPercentAt,
  interpolateChartSlots,
  interpolateChartValue,
  isChartEmpty,
  percentIntFor,
  resolveChartMotion,
  retargetChartSlots,
  type ChartBucketLike,
} from "./chart-motion-logic";

const full = { reducedMotion: false, lowEnd: false };
const lowEnd = { reducedMotion: false, lowEnd: true };
const reduced = { reducedMotion: true, lowEnd: false };

function buckets(count: number, accuracy: number | null = 0.5): ChartBucketLike[] {
  return Array.from({ length: count }, (_, index) => ({
    answered: accuracy === null ? 0 : 10,
    accuracy,
    studyMinutes: (index + 1) * 10,
  }));
}

describe("chartSlotTargets", () => {
  it("always returns 13 slots; 7/10/13 buckets fill 7/10/13 of them", () => {
    for (const count of [7, 10, 13]) {
      const slots = chartSlotTargets(buckets(count));
      expect(slots).toHaveLength(CHART_SLOT_COUNT);
      expect(slots.filter((slot) => slot.flex === 1)).toHaveLength(count);
      expect(slots.filter((slot) => slot.flex === 0)).toHaveLength(13 - count);
      // Outside the period: recolhido na base, largura 0, sem gutter.
      for (const slot of slots.slice(count)) {
        expect(slot).toMatchObject({ flex: 0, gutter: 0, accuracyScale: 0, minutesScale: 0 });
      }
      for (const slot of slots.slice(0, count)) {
        expect(slot.flex).toBe(1);
        expect(slot.gutter).toBe(4);
      }
    }
  });

  it("keeps today's geometry: accuracy max(4, acc x 72)%, minutes max(2, min/max x 20)%", () => {
    const slots = chartSlotTargets([
      { answered: 10, accuracy: 1, studyMinutes: 60 },
      { answered: 10, accuracy: 0.5, studyMinutes: 30 },
      { answered: 10, accuracy: 0, studyMinutes: 0 },
      { answered: 0, accuracy: null, studyMinutes: 0 },
    ]);
    // scaleY on the fixed boxes: 72% box -> scale = accuracy,
    // floored at 4/72; 20% box -> minutes/max, floored at 2/20.
    expect(slots[0]?.accuracyScale).toBe(1);
    expect(slots[0]?.minutesScale).toBe(1);
    expect(slots[1]?.accuracyScale).toBe(0.5);
    expect(slots[1]?.minutesScale).toBe(0.5);
    expect(slots[2]?.accuracyScale).toBeCloseTo(4 / 72);
    expect(slots[2]?.minutesScale).toBeCloseTo(2 / 20);
    // No accuracy: minimum height, surfaceVariant overlay on.
    expect(slots[3]?.accuracyScale).toBeCloseTo(4 / 72);
    expect(slots[3]?.emptyOverlay).toBe(1);
    expect(slots[0]?.emptyOverlay).toBe(0);
  });

  it("stack offset keeps the accuracy base one gutter above the minutes top", () => {
    const slots = chartSlotTargets(buckets(13));
    for (const slot of slots) {
      // offset ratio + visible minutes height = the fixed 20% box.
      expect(slot.accuracyOffsetRatio + 0.2 * slot.minutesScale).toBeCloseTo(0.2);
    }
  });

  it("empty period is every bucket zero; answered-but-ungraded is not empty", () => {
    expect(isChartEmpty(buckets(7, null).map((bucket) => ({ ...bucket, studyMinutes: 0 })))).toBe(
      true,
    );
    expect(isChartEmpty([])).toBe(true);
    expect(isChartEmpty([{ answered: 3, accuracy: null, studyMinutes: 0 }])).toBe(false);
    expect(isChartEmpty([{ answered: 0, accuracy: null, studyMinutes: 5 }])).toBe(false);
  });
});

describe("retarget snapshot", () => {
  it("interpolates snapshot -> target; endpoints are exact", () => {
    const from = chartSlotTargets(buckets(7, 0.4));
    const to = chartSlotTargets(buckets(13, 0.8));
    expect(interpolateChartSlots(from, to, 0)).toEqual(from);
    expect(interpolateChartSlots(from, to, 1)).toEqual(to);
    const mid = interpolateChartSlots(from, to, 0.5);
    // New bars are born from the base: flex/scale halfway up.
    expect(mid[12]?.flex).toBeCloseTo(0.5);
    expect(mid[12]?.accuracyScale).toBeCloseTo(0.4);
    // Existing bars grow in place.
    expect(mid[0]?.flex).toBe(1);
    expect(mid[0]?.accuracyScale).toBeCloseTo(0.6);
    // Progress clamps: a spring overshoot never passes the target.
    expect(interpolateChartSlots(from, to, 1.2)).toEqual(to);
    expect(interpolateChartValue(0, 1, -0.5)).toBe(0);
  });

  it("rapid 7 -> 90 -> 30 retargets from what is on screen, final = last tap", () => {
    const start = chartSlotTargets(buckets(7, 0.4));
    const ninety = chartSlotTargets(buckets(13, 0.8));
    const thirty = chartSlotTargets(buckets(10, 0.6));
    // Interrupted at 40% toward 90: snapshot is the visual state.
    const snapshot = interpolateChartSlots(start, ninety, 0.4);
    expect(snapshot[12]?.flex).toBeCloseTo(0.4);
    const retargeted = retargetChartSlots(snapshot, thirty);
    // Slots 10..12 now recolhem from the snapshot, not from 1 or 0.
    const firstFrame = interpolateChartSlots(snapshot, retargeted, 0);
    expect(firstFrame).toEqual(snapshot);
    const settled = interpolateChartSlots(snapshot, retargeted, 1);
    expect(settled.filter((slot) => slot.flex === 1)).toHaveLength(10);
    expect(settled[0]?.accuracyScale).toBeCloseTo(0.6);
    expect(settled[12]?.flex).toBe(0);
    expect(settled[12]?.accuracyScale).toBe(0);
  });

  it("a leaving slot keeps its overlay color while it recolhe", () => {
    const from = chartSlotTargets([
      ...buckets(12, 0.9),
      { answered: 0, accuracy: null, studyMinutes: 0 },
    ]);
    const to = retargetChartSlots(from, chartSlotTargets(buckets(7, 0.9)));
    // Slot 12 was empty (overlay 1): it must not fade to success
    // on the way out; slot 8 was success and stays success.
    expect(to[12]?.emptyOverlay).toBe(1);
    expect(to[8]?.emptyOverlay).toBe(0);
    // Slots staying in the period target the new overlay as-is.
    const emptied = retargetChartSlots(
      chartSlotTargets(buckets(7, 0.9)),
      chartSlotTargets(buckets(7, null)),
    );
    expect(emptied[0]?.emptyOverlay).toBe(1);
  });
});

describe("hero counting", () => {
  it("counts integer by integer on the shared progress, both directions", () => {
    expect(percentIntFor(0.724)).toBe(72);
    expect(percentIntFor(0.786)).toBe(79);
    expect(countingPercentAt(72, 78, 0)).toBe(72);
    expect(countingPercentAt(72, 78, 0.5)).toBe(75);
    expect(countingPercentAt(72, 78, 1)).toBe(78);
    expect(countingPercentAt(78, 72, 0.5)).toBe(75);
    // Monotonic, never past the target (spring overshoot clamps).
    let previous = 72;
    for (let step = 0; step <= 20; step += 1) {
      const value = countingPercentAt(72, 78, step / 20);
      expect(value).toBeGreaterThanOrEqual(previous);
      expect(value).toBeLessThanOrEqual(78);
      previous = value;
    }
    expect(countingPercentAt(72, 78, 1.1)).toBe(78);
  });

  it("retarget mid-count continues from the displayed integer", () => {
    const displayed = countingPercentAt(72, 90, 0.5);
    expect(displayed).toBe(81);
    expect(countingPercentAt(displayed, 60, 0)).toBe(81);
    expect(countingPercentAt(displayed, 60, 1)).toBe(60);
  });
});

describe("resolveChartMotion voices", () => {
  it("per-theme table: card/transition/sheet/spring/normalMs, counting on", () => {
    expect(resolveChartMotion("gostudy", full)).toMatchObject({
      kind: "timing",
      durationMs: 300,
      curve: "decelerate",
      countNumber: true,
      animateGeometry: true,
      swapProgress: 0.5,
    });
    expect(resolveChartMotion("oneui", full)).toMatchObject({
      kind: "timing",
      durationMs: 260,
      curve: "oneUi",
    });
    expect(resolveChartMotion("liquid-glass", full)).toMatchObject({
      kind: "timing",
      durationMs: 260,
      curve: "sheet",
    });
    expect(resolveChartMotion("material", full)).toMatchObject({
      kind: "spring",
      countNumber: true,
    });
    expect(resolveChartMotion("minimalist", full)).toMatchObject({
      kind: "timing",
      durationMs: 220,
      curve: "standard",
    });
  });

  it("low-end: 160ms timing on the theme curve, no counting, 120ms fade-through", () => {
    for (const voice of ["gostudy", "oneui", "liquid-glass", "material", "minimalist"] as const) {
      const motion = resolveChartMotion(voice, lowEnd);
      expect(motion.kind).toBe("timing");
      expect(motion.durationMs).toBe(160);
      expect(motion.countNumber).toBe(false);
      expect(motion.animateGeometry).toBe(true);
      expect(motion.fadeThroughMs).toBe(120);
      expect(motion.swapProgress).toBeCloseTo(60 / 160);
      expect(motion.reduced).toBe(false);
    }
    // Theme curve survives the downgrade; Material loses the spring.
    expect(resolveChartMotion("liquid-glass", lowEnd).curve).toBe("sheet");
    expect(resolveChartMotion("oneui", lowEnd).curve).toBe("oneUi");
    expect(resolveChartMotion("material", lowEnd).curve).toBe("decelerate");
  });

  it("reduced: 80ms crossfade, final geometry/text, nothing counts or grows", () => {
    const motion = resolveChartMotion("material", reduced);
    expect(motion).toMatchObject({
      kind: "timing",
      durationMs: 80,
      countNumber: false,
      animateGeometry: false,
      fadeThroughMs: 80,
      swapProgress: 0,
      reduced: true,
    });
  });

  it("reduced wins over low-end when both apply", () => {
    const motion = resolveChartMotion("gostudy", { reducedMotion: true, lowEnd: true });
    expect(motion.durationMs).toBe(80);
    expect(motion.animateGeometry).toBe(false);
  });
});

describe("fade-through ranges", () => {
  it("full: dip at mid-progress where the text swaps", () => {
    const ranges = chartFadeThroughRanges(resolveChartMotion("gostudy", full), 0.35);
    expect(ranges).toEqual({ inputRange: [0, 0.5, 1], outputRange: [1, 0.35, 1] });
  });

  it("low-end: the 120ms fade finishes inside the 160ms geometry", () => {
    const ranges = chartFadeThroughRanges(resolveChartMotion("gostudy", lowEnd), 0.35);
    expect(ranges.inputRange).toEqual([0, 60 / 160, 120 / 160, 1]);
    expect(ranges.outputRange).toEqual([1, 0.35, 1, 1]);
  });

  it("reduced: 0.35 -> 1 crossfade, no dip", () => {
    const ranges = chartFadeThroughRanges(resolveChartMotion("gostudy", reduced), 0.35);
    expect(ranges).toEqual({ inputRange: [0, 1], outputRange: [0.35, 1] });
  });
});
