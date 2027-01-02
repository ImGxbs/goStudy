/** Pilot P5: expand/flip ~450ms, voices per theme, reduced =
 * pure crossfade, low-end shorter/simpler, shading zero at rest,
 * back only past profile. */
import { describe, expect, it } from "vitest";

import {
  P5_GRADE_ARM_MIN_MS,
  p5FlipFaceAt,
  p5FlipShadingAt,
  p5GradeCascadeDelayMs,
  resolveFlashcardP5Motion,
} from "./flashcard-p5-motion-logic";

const full = { reducedMotion: false, lowEnd: false };

describe("resolveFlashcardP5Motion", () => {
  it("expands and flips in ~450ms in every theme voice", () => {
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "liquid-glass",
      "material-dark",
      "minimalist-dark",
    ]) {
      const motion = resolveFlashcardP5Motion(themeId, full);
      expect(motion.expandMs).toBe(450);
      expect(motion.flipMs).toBe(450);
      expect(motion.flipCrossfade).toBe(false);
      // Exit + next-born stays under the pilot's ~800ms ceiling.
      expect(motion.exitMs + motion.nextBornMs).toBeLessThanOrEqual(800);
      expect(motion.exitRotationDeg).toBe(6);
    }
  });

  it("voices differ by material, not by gesture", () => {
    const liquid = resolveFlashcardP5Motion("liquid-glass", full);
    const oneUi = resolveFlashcardP5Motion("one-ui-dark", full);
    const material = resolveFlashcardP5Motion("material-dark", full);
    expect(liquid.expandCurve).toBe("sheet");
    expect(oneUi.expandCurve).toBe("oneUi");
    expect(material.expandCurve).toBe("emphasized");
    // Liquid rim light strongest, veil lightest (ambient alive);
    // One UI veil deeper and calmer.
    expect(liquid.lightEdgePeak).toBeGreaterThan(oneUi.lightEdgePeak);
    expect(liquid.veilAlpha).toBeLessThan(oneUi.veilAlpha);
    expect(liquid.perspective).toBeLessThan(material.perspective);
  });

  it("reduced motion is a pure crossfade everywhere", () => {
    const motion = resolveFlashcardP5Motion("liquid-glass", {
      reducedMotion: true,
      lowEnd: false,
    });
    expect(motion.flipCrossfade).toBe(true);
    expect(motion.expandMs).toBe(80);
    expect(motion.flipMs).toBe(80);
    expect(motion.lightEdgePeak).toBe(0);
    expect(motion.darkenPeak).toBe(0);
    expect(motion.gradeCascadeStepMs).toBe(0);
    expect(motion.gradeCascadeRiseDp).toBe(0);
    expect(motion.exitRotationDeg).toBe(0);
  });

  it("low-end keeps the gesture shorter and simpler, not reduced", () => {
    const motion = resolveFlashcardP5Motion("liquid-glass", {
      reducedMotion: false,
      lowEnd: true,
    });
    expect(motion.flipCrossfade).toBe(false);
    expect(motion.expandMs).toBe(300);
    expect(motion.flipMs).toBe(300);
    expect(motion.lightEdgePeak).toBe(0);
    expect(motion.darkenPeak).toBeGreaterThan(0);
    expect(motion.gradeCascadeStepMs).toBeLessThan(55);
  });

  it("reduced wins over low-end", () => {
    const motion = resolveFlashcardP5Motion("material-dark", {
      reducedMotion: true,
      lowEnd: true,
    });
    expect(motion.flipCrossfade).toBe(true);
    expect(motion.flipMs).toBe(80);
  });
});

describe("grade cascade", () => {
  it("staggers De novo -> Fácil in order", () => {
    const motion = resolveFlashcardP5Motion("initial-dark", full);
    expect([0, 1, 2, 3].map((index) => p5GradeCascadeDelayMs(index, motion))).toEqual([
      0, 55, 110, 165,
    ]);
    expect(p5GradeCascadeDelayMs(-2, motion)).toBe(0);
    expect(p5GradeCascadeDelayMs(Number.NaN, motion)).toBe(0);
    // Touch-arm floor: reduced mounts grades with no delay, so
    // the floor is what stops a flip double-tap from grading.
    expect(P5_GRADE_ARM_MIN_MS).toBeGreaterThanOrEqual(200);
  });
});

describe("flip shading and face", () => {
  const motion = resolveFlashcardP5Motion("liquid-glass", full);

  it("is zero on both faces and peaks at profile", () => {
    expect(p5FlipShadingAt(0, motion)).toEqual({ darken: 0, lightEdge: 0 });
    expect(p5FlipShadingAt(1, motion).darken).toBeCloseTo(0);
    expect(p5FlipShadingAt(1, motion).lightEdge).toBeCloseTo(0);
    const profile = p5FlipShadingAt(0.5, motion);
    expect(profile.darken).toBeCloseTo(motion.darkenPeak);
    expect(profile.lightEdge).toBeCloseTo(motion.lightEdgePeak);
    expect(p5FlipShadingAt(0.25, motion).darken).toBeLessThan(profile.darken);
  });

  it("back exists only past profile (attempt cannot leak)", () => {
    expect(p5FlipFaceAt(0)).toBe("front");
    expect(p5FlipFaceAt(0.5)).toBe("front");
    expect(p5FlipFaceAt(0.51)).toBe("back");
    expect(p5FlipFaceAt(1)).toBe("back");
    expect(p5FlipFaceAt(Number.NaN)).toBe("front");
  });
});
