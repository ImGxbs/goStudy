/**
 * Material signature (Gabriel approved pilot) pure contract:
 * only the Material pair moves, Spatial overshoot is contained
 * (~4%), Effects never overshoots, reduced motion is crossfade
 * only, low-end simplifies without erasing, and every duration
 * respects the house ceilings (UI <300ms, Responder sanctuary
 * <200ms, nothing >500ms). The indicator springs live in
 * island-motion-logic; their step response is simulated here
 * against the pilot numbers (stretch +55%, squash 0.86).
 */
import { describe, expect, it } from "vitest";

import { islandDropletSquashY, resolveIslandIndicator } from "./island-motion-logic";
import {
  isMaterialSignatureTheme,
  materialCascadeItem,
  materialContainerRadius,
  materialPressGeometry,
  materialPressWidthFactors,
  materialResponderCalmForegroundOpacity,
  materialResponderCalmOpacity,
  resolveMaterialSignature,
} from "./material-signature-logic";

const full = (themeId: string) =>
  resolveMaterialSignature({ themeId, reducedMotion: false, lowEnd: false });

describe("Material signature scope", () => {
  it("only the Material pair carries the signature", () => {
    expect(isMaterialSignatureTheme("material-dark")).toBe(true);
    expect(isMaterialSignatureTheme("material-light")).toBe(true);
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "one-ui-light",
      "liquid-glass",
      "liquid-glass-light",
      "minimalist-dark",
      "minimalist-light",
    ]) {
      expect(isMaterialSignatureTheme(themeId)).toBe(false);
      const spec = full(themeId);
      expect(spec.active).toBe(false);
      // Neutral: no radius morph, stretch, press expansion,
      // cascade or calm crossfade — One UI, Liquid Glass,
      // Minimalist and vivid render exactly as before.
      expect(spec.containerRadiusFromDp).toBe(0);
      expect(spec.containerRadiusToDp).toBe(0);
      expect(spec.indicatorStretchPeak).toBe(1);
      expect(spec.indicatorSquashY).toBe(1);
      expect(spec.pressExpandFactor).toBe(1);
      expect(spec.pressNeighborFactor).toBe(1);
      expect(spec.cascadeStaggerMs).toBe(0);
      expect(spec.cascadeRiseDp).toBe(0);
      expect(spec.responderCalmMs).toBe(0);
    }
  });

  it("full voice matches the pilot scenes inside every ceiling", () => {
    const spec = full("material-dark");
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(false);
    // Scene 1: card radius 24 morphs to sheet radius 36.
    expect(spec.containerRadiusFromDp).toBe(24);
    expect(spec.containerRadiusToDp).toBe(36);
    expect(spec.containerContentFade).toEqual([0.35, 0.8]);
    expect(spec.containerGrabberFade).toEqual([0.4, 0.8]);
    // Scene 2: stretch +55%, squash 0.86, overshoot ~4%.
    expect(spec.indicatorStretchPeak).toBeCloseTo(1.55);
    expect(spec.indicatorSquashY).toBeCloseTo(0.86);
    expect(spec.indicatorOvershoot).toBeLessThanOrEqual(0.05);
    // Scene 3: pressed x1.30/x0.93, radius halves, neighbours x0.84.
    expect(spec.pressExpandFactor).toBeCloseTo(1.3);
    expect(spec.pressNeighborFactor).toBeCloseTo(0.84);
    expect(spec.pressHeightFactor).toBeCloseTo(0.93);
    expect(spec.pressRadiusFactor).toBeCloseTo(0.5);
    expect(spec.pressInMs).toBeLessThan(300);
    // Scene 4: 45ms stagger, 52dp card rise, 46dp hero rise.
    expect(spec.cascadeStaggerMs).toBe(45);
    expect(spec.cascadeRiseDp).toBe(52);
    expect(spec.cascadeHeroRiseDp).toBe(46);
    // Scene 5: sanctuary — under 200ms.
    expect(spec.responderCalmMs).toBeLessThan(200);
    expect(spec.responderCalmMs).toBeGreaterThan(0);
  });

  it("reduced motion is crossfade only, everywhere", () => {
    const spec = resolveMaterialSignature({
      themeId: "material-dark",
      reducedMotion: true,
      lowEnd: false,
    });
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(true);
    expect(spec.crossfadeMs).toBeLessThanOrEqual(80);
    // Settled sheet shape is simply there; it never morphs.
    expect(spec.containerRadiusFromDp).toBe(spec.containerRadiusToDp);
    // Nothing stretches, expands, rises or staggers.
    expect(spec.indicatorStretchPeak).toBe(1);
    expect(spec.indicatorSquashY).toBe(1);
    expect(spec.indicatorOvershoot).toBe(0);
    expect(spec.pressExpandFactor).toBe(1);
    expect(spec.pressNeighborFactor).toBe(1);
    expect(spec.pressRippleOpacity).toBe(0);
    expect(spec.cascadeStaggerMs).toBe(0);
    expect(spec.cascadeRiseDp).toBe(0);
    // Same state change, opacity only, at the house ceiling.
    expect(spec.responderCalmMs).toBeLessThanOrEqual(80);
  });

  it("reduced motion wins over low-end", () => {
    const spec = resolveMaterialSignature({
      themeId: "material-light",
      reducedMotion: true,
      lowEnd: true,
    });
    expect(spec.crossfadeOnly).toBe(true);
    expect(spec.pressExpandFactor).toBe(1);
  });

  it("low-end simplifies, keeps the meaning", () => {
    const spec = resolveMaterialSignature({
      themeId: "material-dark",
      reducedMotion: false,
      lowEnd: true,
    });
    expect(spec.active).toBe(true);
    expect(spec.crossfadeOnly).toBe(false);
    // No radius mirror; settled shape static.
    expect(spec.containerRadiusFromDp).toBe(spec.containerRadiusToDp);
    // Half press expansion, still a shape morph.
    expect(spec.pressExpandFactor).toBeGreaterThan(1);
    expect(spec.pressExpandFactor).toBeLessThan(full("material-dark").pressExpandFactor);
    expect(spec.pressNeighborFactor).toBeLessThan(1);
    expect(spec.pressNeighborFactor).toBeGreaterThan(full("material-dark").pressNeighborFactor);
    // Calm crossfade shorter, still under the sanctuary ceiling.
    expect(spec.responderCalmMs).toBeGreaterThan(0);
    expect(spec.responderCalmMs).toBeLessThan(full("material-dark").responderCalmMs);
  });
});

describe("Material signature scene math", () => {
  it("container radius morphs 24 -> 36, Spatial overshoot contained", () => {
    const spec = full("material-dark");
    expect(materialContainerRadius(0, spec)).toBe(24);
    expect(materialContainerRadius(0.5, spec)).toBe(30);
    expect(materialContainerRadius(1, spec)).toBe(36);
    // Spring overshoot carries it a whisper past, then settles.
    expect(materialContainerRadius(1.04, spec)).toBeCloseTo(36.48);
    // Degenerate progress clamps to the card shape, never NaN.
    expect(materialContainerRadius(-0.5, spec)).toBe(24);
    expect(materialContainerRadius(Number.NaN, spec)).toBe(24);
  });

  it("press geometry expands/compresses; ripple (Effects) never overshoots", () => {
    const spec = full("material-dark");
    const factors = materialPressWidthFactors([120, 120, 120], 1, spec);
    const rest = materialPressGeometry(0, spec, { pressed: true, widthFactor: factors[1] ?? 1 });
    expect(rest.widthFactor).toBe(1);
    expect(rest.rippleOpacity).toBe(0);
    const fullPress = materialPressGeometry(1, spec, {
      pressed: true,
      widthFactor: factors[1] ?? 1,
    });
    expect(fullPress.widthFactor).toBeCloseTo(1.3);
    expect(fullPress.heightFactor).toBeCloseTo(0.93);
    expect(fullPress.radiusFactor).toBeCloseTo(0.5);
    expect(fullPress.rippleOpacity).toBeCloseTo(0.22);
    const neighbor = materialPressGeometry(1, spec, {
      pressed: false,
      widthFactor: factors[0] ?? 1,
    });
    expect(neighbor.widthFactor).toBeCloseTo(0.85);
    expect(neighbor.heightFactor).toBe(1);
    expect(neighbor.rippleOpacity).toBe(0);
    // Release-spring overshoot: Spatial may pass rest slightly,
    // Effects opacity clamps at its peak.
    const overshoot = materialPressGeometry(1.1, spec, {
      pressed: true,
      widthFactor: factors[1] ?? 1,
    });
    expect(overshoot.widthFactor).toBeGreaterThan(1.3);
    expect(overshoot.rippleOpacity).toBeCloseTo(0.22);
    expect(
      materialPressGeometry(Number.NaN, spec, { pressed: true, widthFactor: 1.3 }).widthFactor,
    ).toBe(1);
  });

  it.each([2, 3, 4, 10])("press width conservation at %i equal segments (QA M1)", (count) => {
    const spec = full("material-dark");
    const widths = Array.from({ length: count }, () => 100);
    for (const pressedIndex of [0, count - 1]) {
      const factors = materialPressWidthFactors(widths, pressedIndex, spec);
      // Pressed keeps the pilot x1.30; neighbours absorb it.
      expect(factors[pressedIndex]).toBeCloseTo(1.3);
      const neighbor = factors.find((_, index) => index !== pressedIndex) ?? 1;
      expect(neighbor).toBeCloseTo(1 - 0.3 / (count - 1));
      // Total constant at every progress, overshoot included:
      // the old fixed x0.84 gave +7% (2), -4.5% (4), -11.4% (10).
      for (const progress of [-0.1, 0, 0.5, 1, 1.1]) {
        const total = widths.reduce(
          (sum, width, index) => sum + width * (1 + ((factors[index] ?? 1) - 1) * progress),
          0,
        );
        expect(total).toBeCloseTo(count * 100, 9);
      }
    }
  });

  it("press conservation with unequal widths, floor cap and lone segment", () => {
    const spec = full("material-dark");
    // Shrink distributed in proportion to neighbour width.
    const wide = materialPressWidthFactors([200, 100, 100], 0, spec);
    expect(wide[0]).toBeCloseTo(1.3);
    expect(wide[1]).toBeCloseTo(0.7);
    expect(wide[2]).toBeCloseTo(0.7);
    const narrow = materialPressWidthFactors([50, 200, 200], 0, spec);
    expect(narrow[0]).toBeCloseTo(1.3);
    expect(narrow[1]).toBeCloseTo(0.9625);
    for (const [widths, factors] of [
      [[200, 100, 100], wide],
      [[50, 200, 200], narrow],
    ] as const) {
      const total = widths.reduce((sum, width, index) => sum + width * (factors[index] ?? 1), 0);
      expect(total).toBeCloseTo(
        widths.reduce((sum, width) => sum + width, 0),
        9,
      );
    }
    // Floor: neighbours never below x0.50; expansion yields.
    const capped = materialPressWidthFactors([300, 50, 50], 0, spec);
    expect(capped[1]).toBeCloseTo(0.5);
    expect(capped[2]).toBeCloseTo(0.5);
    expect(capped[0]).toBeCloseTo(350 / 300);
    expect(300 * (capped[0] ?? 1) + 50 * (capped[1] ?? 1) + 50 * (capped[2] ?? 1)).toBeCloseTo(400);
    // Lone segment: nothing absorbs expansion, so none happens.
    expect(materialPressWidthFactors([120], 0, spec)).toEqual([1]);
    // Degenerate input never NaNs.
    expect(materialPressWidthFactors([Number.NaN, 100], 0, spec)).toEqual([1, 1]);
    expect(materialPressWidthFactors([100, 100], 5, spec)).toEqual([1, 1]);
    // Low-end half expansion conserves too (2 equal: x1.15/x0.85).
    const lowEnd = resolveMaterialSignature({
      themeId: "material-dark",
      reducedMotion: false,
      lowEnd: true,
    });
    const lowFactors = materialPressWidthFactors([100, 100], 0, lowEnd);
    expect(lowFactors[0]).toBeCloseTo(1.15);
    expect(lowFactors[1]).toBeCloseTo(0.85);
    // Reduced/neutral voices never morph.
    const reduced = resolveMaterialSignature({
      themeId: "material-dark",
      reducedMotion: true,
      lowEnd: false,
    });
    expect(materialPressWidthFactors([100, 100], 0, reduced)).toEqual([1, 1]);
  });

  it("cascade staggers with a cap and rises hero less than cards", () => {
    const spec = full("material-dark");
    expect(materialCascadeItem(0, spec, { hero: true, maxStaggered: 6 })).toEqual({
      delayMs: 0,
      riseDp: 46,
    });
    expect(materialCascadeItem(3, spec, { hero: false, maxStaggered: 6 })).toEqual({
      delayMs: 135,
      riseDp: 52,
    });
    // Cap: a long list never cascades past the stagger budget.
    expect(materialCascadeItem(20, spec, { hero: false, maxStaggered: 6 }).delayMs).toBe(270);
    expect(materialCascadeItem(Number.NaN, spec, { hero: false, maxStaggered: 6 }).delayMs).toBe(0);
  });

  it("calm Responder opacity is monotonic Effects, settles at exactly 1", () => {
    expect(materialResponderCalmOpacity(0)).toBe(0);
    expect(materialResponderCalmOpacity(0.5)).toBe(0.5);
    expect(materialResponderCalmOpacity(1)).toBe(1);
    // No bounce: overshoot clamps, never passes 1 or dips back.
    expect(materialResponderCalmOpacity(1.2)).toBe(1);
    expect(materialResponderCalmOpacity(-0.2)).toBe(0);
    expect(materialResponderCalmOpacity(Number.NaN)).toBe(0);
  });

  it("calm Responder foreground crossfades in lockstep with background (QA M2)", () => {
    // Fg timing: at every sampled progress the lit label is
    // exactly as arrived as the lit fill — never ahead (the old
    // instant swap was fg=1 at bg=0, a low-contrast flash over
    // the disabled surface) and never behind.
    for (const progress of [-0.2, 0, 0.25, 0.5, 0.75, 1, 1.2]) {
      expect(materialResponderCalmForegroundOpacity(progress)).toBe(
        materialResponderCalmOpacity(progress),
      );
    }
    expect(materialResponderCalmForegroundOpacity(0)).toBe(0);
    expect(materialResponderCalmForegroundOpacity(1)).toBe(1);
    expect(materialResponderCalmForegroundOpacity(Number.NaN)).toBe(0);
    // Both windows are the same sanctuary duration.
    const spec = full("material-dark");
    expect(spec.responderCalmMs).toBe(160);
  });
});

/** Step response of a spring edge 0 -> 1 (semi-implicit Euler). */
function springEdge(
  spring: { damping: number; stiffness: number; mass: number },
  delayMs: number,
): number[] {
  const dt = 0.0005;
  let x = 0;
  let v = 0;
  const out: number[] = [];
  for (let i = 0; i < 2000; i += 1) {
    if (i * dt * 1000 >= delayMs) {
      const a = (spring.stiffness * (1 - x) - spring.damping * v) / spring.mass;
      v += a * dt;
      x += v * dt;
    }
    out.push(x);
  }
  return out;
}

describe("Material Spatial indicator (island springs)", () => {
  it("stretches ~1.55, overshoots ~4% contained, settles under 300ms", () => {
    const spec = full("material-dark");
    const indicator = resolveIslandIndicator({
      themeId: "material-dark",
      reducedMotion: false,
      lowEnd: false,
    });
    expect(indicator.mode).toBe("droplet");
    expect(indicator.squashY).toBeCloseTo(spec.indicatorSquashY);
    const lead = springEdge(indicator.leadSpring, 0);
    const tail = springEdge(indicator.tailSpring, indicator.tailDelayMs);
    const widths = lead.map((edge, i) => 1 + edge - (tail[i] ?? 0));
    const peakWidth = Math.max(...widths);
    expect(peakWidth).toBeGreaterThan(1.5);
    expect(peakWidth).toBeLessThan(1.62);
    // Contained overshoot: past the target, never a wobble.
    const overshoot = Math.max(...lead) - 1;
    expect(overshoot).toBeGreaterThan(0.02);
    expect(overshoot).toBeLessThanOrEqual(0.05);
    // Squash at peak stretch reads the pilot's -14% height.
    expect(islandDropletSquashY(peakWidth, indicator.squashY)).toBeCloseTo(0.87, 1);
    // Both edges settle within 2% of a tab inside the ceiling.
    let settleMs = 0;
    lead.forEach((edge, i) => {
      if (Math.abs(edge - 1) > 0.02 || Math.abs((tail[i] ?? 0) - 1) > 0.02) {
        settleMs = i * 0.5;
      }
    });
    expect(settleMs).toBeLessThan(300);
  });

  it("reduced motion crossfades, low-end slides rigid (island rule)", () => {
    expect(
      resolveIslandIndicator({ themeId: "material-dark", reducedMotion: true, lowEnd: false }).mode,
    ).toBe("crossfade");
    expect(
      resolveIslandIndicator({ themeId: "material-dark", reducedMotion: false, lowEnd: true }).mode,
    ).toBe("timing");
  });
});
