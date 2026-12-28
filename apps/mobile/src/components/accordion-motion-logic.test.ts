import { describe, expect, it } from "vitest";

import { liquidGlassLightTheme, themes } from "@study-platform/theme";

import { accordionDurationMs, resolveAccordionMotion } from "../motion-logic";

const byId = new Map(themes.map((theme) => [theme.id, theme]));
const resolvedFor = (
  id: string,
  options: { reducedMotion: boolean; lowEnd?: boolean } = { reducedMotion: false },
) => resolveAccordionMotion(byId.get(id)!.motion, options);

describe("accordion motion (Pilot D1)", () => {
  it("voices each theme from its token (report table)", () => {
    const gostudy = resolvedFor("initial-dark");
    expect(gostudy).toMatchObject({
      mode: "height",
      expandMs: 240,
      collapseMs: 180,
      chevronMs: 200,
      slideDp: 6,
      fadeFraction: 0.6,
    });
    expect(gostudy.expandCurve).toEqual([0.22, 0.25, 0, 1]);
    expect(gostudy.chevronCurve).toEqual([0.22, 0.25, 0, 1]);

    // One UI shares the goStudy motion base.
    expect(resolvedFor("one-ui-dark")).toMatchObject({ expandMs: 240, collapseMs: 180 });
    expect(resolvedFor("one-ui-light")).toMatchObject({ expandMs: 240, collapseMs: 180 });

    const glass = resolvedFor("liquid-glass");
    expect(glass).toMatchObject({ expandMs: 260, collapseMs: 180, chevronMs: 220, slideDp: 6 });
    expect(glass.expandCurve).toEqual([0.32, 0.72, 0, 1]);
    expect(glass.chevronCurve).toEqual([0.32, 0.72, 0, 1]);
    // Inner fade completes at ~200ms, before the height settles.
    expect(glass.fadeFraction).toBeCloseTo(200 / 260);
    // Light glass is the system pseudo-theme pair, not in `themes`.
    expect(
      resolveAccordionMotion(liquidGlassLightTheme.motion, { reducedMotion: false }).expandMs,
    ).toBe(260);

    const material = resolvedFor("material-dark");
    expect(material).toMatchObject({ expandMs: 300, collapseMs: 200, chevronMs: 250, slideDp: 6 });
    expect(material.expandCurve).toEqual([0.05, 0.7, 0.1, 1]);
    expect(material.chevronCurve).toEqual([0.2, 0, 0, 1]);
    expect(resolvedFor("material-light").expandMs).toBe(300);

    const minimalist = resolvedFor("minimalist-dark");
    expect(minimalist).toMatchObject({
      expandMs: 180,
      collapseMs: 140,
      chevronMs: 160,
      slideDp: 0,
    });
    expect(minimalist.expandCurve).toEqual([0.2, 0, 0, 1]);
    expect(resolvedFor("minimalist-light").slideDp).toBe(0);
  });

  it("collapse always leaves on accelerate, faster than entering", () => {
    for (const theme of themes) {
      const resolved = resolveAccordionMotion(theme.motion, { reducedMotion: false });
      expect(resolved.collapseCurve).toEqual([0.3, 0, 0.8, 0.15]);
      expect(resolved.collapseMs).toBeLessThan(resolved.expandMs);
      expect(resolved.maxExpandMs).toBe(360);
      expect(resolved.maxCollapseMs).toBe(280);
      expect(resolved.referenceHeightDp).toBe(240);
    }
  });

  it("reduced motion: instant height, 80ms fade, no chevron rotation", () => {
    for (const theme of themes) {
      const reduced = resolveAccordionMotion(theme.motion, { reducedMotion: true });
      expect(reduced).toMatchObject({
        mode: "fade",
        expandMs: 80,
        collapseMs: 80,
        chevronMs: 0,
        slideDp: 0,
      });
    }
  });

  it("low-end is separate: chevron rotates, 160ms fade, no height travel", () => {
    for (const theme of themes) {
      const lowEnd = resolveAccordionMotion(theme.motion, {
        reducedMotion: false,
        lowEnd: true,
      });
      expect(lowEnd).toMatchObject({
        mode: "fade",
        expandMs: 160,
        collapseMs: 160,
        chevronMs: 160,
        slideDp: 0,
      });
      // Reduced wins when both apply.
      const both = resolveAccordionMotion(theme.motion, { reducedMotion: true, lowEnd: true });
      expect(both.chevronMs).toBe(0);
      expect(both.expandMs).toBe(80);
    }
  });

  it("duration grows with height by sqrt, capped (tall notebook)", () => {
    const gostudy = resolvedFor("initial-dark");
    // Short content: base verbatim.
    expect(accordionDurationMs(gostudy, "expand", 0)).toBe(240);
    expect(accordionDurationMs(gostudy, "expand", 240)).toBe(240);
    expect(accordionDurationMs(gostudy, "collapse", 120)).toBe(180);
    // 960dp = 4x reference -> 2x base, capped at 360/280.
    expect(accordionDurationMs(gostudy, "expand", 960)).toBe(360);
    expect(accordionDurationMs(gostudy, "collapse", 960)).toBe(280);
    // Mid height scales sub-linearly: 540dp -> 240*sqrt(2.25)=360 cap edge.
    expect(accordionDurationMs(gostudy, "expand", 540)).toBe(360);
    expect(accordionDurationMs(gostudy, "expand", 375)).toBe(300);
    // Absurd heights never drag past the cap.
    expect(accordionDurationMs(gostudy, "expand", 100_000)).toBe(360);
    expect(accordionDurationMs(gostudy, "collapse", 100_000)).toBe(280);
    // Material base 300 reaches the same cap sooner; Minimalist
    // 180 scales without hitting it at notebook height.
    expect(accordionDurationMs(resolvedFor("material-dark"), "expand", 960)).toBe(360);
    expect(accordionDurationMs(resolvedFor("minimalist-dark"), "expand", 960)).toBe(360);
    expect(accordionDurationMs(resolvedFor("minimalist-dark"), "expand", 480)).toBe(255);
    // Defensive: non-finite/negative heights fall back to base.
    expect(accordionDurationMs(gostudy, "expand", Number.NaN)).toBe(240);
    expect(accordionDurationMs(gostudy, "expand", -50)).toBe(240);
    expect(accordionDurationMs(gostudy, "expand", Number.POSITIVE_INFINITY)).toBe(240);
  });
});
