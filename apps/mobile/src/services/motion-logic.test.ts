import { describe, expect, it } from "vitest";

import { themes } from "@study-platform/theme";

import {
  effectiveDurationMs,
  effectiveEntranceOffset,
  effectivePressScale,
  sectionTransitionDirection,
  sharedAxisDirection,
  shouldSuppressEntranceCascade,
  animationFrames,
  frameBudgetMs,
  refreshTierFor,
  hapticTokenFor,
  motionFrequencyViolations,
  resolveMotion,
  resolveSheetMotion,
  staggerDelayMs,
  tabSceneRanges,
  tierEffects,
} from "../motion-logic";

describe("motion logic", () => {
  it("staggers entrances by the token step and caps long lists", () => {
    expect(staggerDelayMs(0, 45, 8, false)).toBe(0);
    expect(staggerDelayMs(3, 45, 8, false)).toBe(135);
    expect(staggerDelayMs(50, 45, 8, false)).toBe(360);
    expect(staggerDelayMs(-2, 45, 8, false)).toBe(0);
  });

  it("reduced motion removes stagger, travel and press scale", () => {
    expect(staggerDelayMs(5, 45, 8, true)).toBe(0);
    expect(effectiveDurationMs(500, true)).toBe(80);
    expect(effectiveDurationMs(50, true)).toBe(50);
    expect(effectiveDurationMs(500, false)).toBe(500);
    expect(effectivePressScale(0.97, true)).toBe(1);
    expect(effectivePressScale(0.97, false)).toBe(0.97);
    expect(effectiveEntranceOffset(18, true)).toBe(0);
    expect(effectiveEntranceOffset(18, false)).toBe(18);
  });

  it("shared axis direction follows stop order", () => {
    expect(sharedAxisDirection(0, 3)).toBe(1);
    expect(sharedAxisDirection(3, 0)).toBe(-1);
    expect(sharedAxisDirection(2, 2)).toBe(1);
  });

  it("section direction: hub exit forward, hub return back", () => {
    expect(sectionTransitionDirection("hub", "subjects")).toBe(1);
    expect(sectionTransitionDirection("subjects", "hub")).toBe(-1);
    expect(sectionTransitionDirection("subjects", "notes")).toBe(1);
    expect(sectionTransitionDirection(undefined, "hub")).toBe(-1);
    expect(sectionTransitionDirection("hub", "hub")).toBe(1);
  });

  it("tab scenes overlap without an alpha dip (no dry cut)", () => {
    const ranges = tabSceneRanges(30, 0.985, false);
    // Incoming scene is fully opaque well before it settles, and the
    // outgoing scene stays opaque until late: at any mirrored pair
    // of progress values the combined alpha stays near 1.
    const opacityAt = (progress: number) => {
      const { inputRange, opacity } = ranges;
      for (let i = 1; i < inputRange.length; i += 1) {
        const upper = inputRange[i] ?? 0;
        if (progress <= upper) {
          const lower = inputRange[i - 1] ?? 0;
          const from = opacity[i - 1] ?? 0;
          const to = opacity[i] ?? 0;
          const span = upper - lower;
          const t = span === 0 ? 0 : (progress - lower) / span;
          return from + t * (to - from);
        }
      }
      return opacity[opacity.length - 1] ?? 0;
    };
    for (let step = 0; step <= 20; step += 1) {
      const incoming = 1 - step / 20; // 1 -> 0
      const outgoing = incoming - 1; // 0 -> -1, mirrored
      const combined = opacityAt(incoming) + (1 - opacityAt(incoming)) * opacityAt(outgoing);
      expect(combined).toBeGreaterThan(0.95);
    }
    // Direction-aware short slide + subtle depth scale, settled at 0.
    expect(ranges.translateX[0]).toBe(-30);
    expect(ranges.translateX[4]).toBe(30);
    expect(ranges.translateX[2]).toBe(0);
    expect(ranges.scale[2]).toBe(1);
    expect(ranges.opacity[2]).toBe(1);
  });

  it("reduced motion tab scenes only crossfade, no travel", () => {
    const ranges = tabSceneRanges(30, 0.985, true);
    expect(ranges.translateX).toEqual([0, 0, 0]);
    expect(ranges.scale).toEqual([1, 1, 1]);
    expect(ranges.opacity).toEqual([0, 1, 0]);
  });

  it("entrance cascade yields to screen transitions", () => {
    // Hub first arrival keeps the cascade.
    expect(
      shouldSuppressEntranceCascade({ firstMount: true, transitionKey: "hub", keyChanged: false }),
    ).toBe(false);
    // Deep-link straight into a section: tab + section motion only.
    expect(
      shouldSuppressEntranceCascade({
        firstMount: true,
        transitionKey: "subjects",
        keyChanged: false,
      }),
    ).toBe(true);
    // Any section change suppresses the re-cascade.
    expect(
      shouldSuppressEntranceCascade({
        firstMount: false,
        transitionKey: "hub",
        keyChanged: true,
      }),
    ).toBe(true);
    // Screens without section transitions are untouched.
    expect(
      shouldSuppressEntranceCascade({
        firstMount: true,
        transitionKey: undefined,
        keyChanged: true,
      }),
    ).toBe(false);
  });
  it("refresh tiers: weak/reduced constrained, 60Hz standard, high-rate full", () => {
    expect(refreshTierFor({ lowEnd: true, reducedMotion: false, refreshRateHz: 120 })).toBe(
      "constrained",
    );
    expect(refreshTierFor({ lowEnd: false, reducedMotion: true })).toBe("constrained");
    expect(refreshTierFor({ lowEnd: false, reducedMotion: false, refreshRateHz: 60 })).toBe(
      "standard",
    );
    expect(refreshTierFor({ lowEnd: false, reducedMotion: false, refreshRateHz: 90 })).toBe("high");
    expect(refreshTierFor({ lowEnd: false, reducedMotion: false, refreshRateHz: 120 })).toBe(
      "high",
    );
    expect(refreshTierFor({ lowEnd: false, reducedMotion: false, refreshRateHz: 144 })).toBe(
      "high",
    );
    // No Hz API today: capable devices default to full effects,
    // sampled by the native driver at whatever the panel rate is.
    expect(refreshTierFor({ lowEnd: false, reducedMotion: false })).toBe("high");
  });

  it("time-based durations feel identical at 60/90/120/144Hz", () => {
    expect(frameBudgetMs(60)).toBeCloseTo(16.67, 1);
    expect(frameBudgetMs(120)).toBeCloseTo(8.33, 1);
    // 320ms tab transition: same duration, denser sampling.
    expect(animationFrames(320, 60)).toBe(19);
    expect(animationFrames(320, 90)).toBe(29);
    expect(animationFrames(320, 120)).toBe(38);
    expect(animationFrames(320, 144)).toBe(46);
  });

  it("constrained tier degrades blur/specular/ambient/stagger/travel", () => {
    const constrained = tierEffects("constrained");
    expect(Object.values(constrained).every((v) => v === false)).toBe(true);
    const high = tierEffects("high");
    expect(Object.values(high).every((v) => v === true)).toBe(true);
  });
});

describe("motion intent tokens (theory item 10)", () => {
  it("every theme carries the intent tokens in their timing bands", () => {
    for (const theme of themes) {
      const { intent } = theme.motion;
      expect(intent.press.durationMs).toBeGreaterThanOrEqual(80);
      expect(intent.press.durationMs).toBeLessThanOrEqual(120);
      expect(intent.selection.durationMs).toBeGreaterThanOrEqual(150);
      expect(intent.selection.durationMs).toBeLessThanOrEqual(200);
      expect(intent.card.durationMs).toBeGreaterThanOrEqual(250);
      expect(intent.card.durationMs).toBeLessThanOrEqual(350);
      expect(intent.celebration.durationMs).toBeGreaterThanOrEqual(450);
      expect(intent.celebration.durationMs).toBeLessThanOrEqual(600);
      expect(Object.keys(theme.motion.haptic).sort()).toEqual([
        "select",
        "success",
        "tap",
        "warning",
      ]);
    }
  });

  it("frequency rule: repeated subtle, celebration rare and expressive", () => {
    for (const theme of themes) {
      expect(motionFrequencyViolations(theme.motion)).toEqual([]);
      expect(theme.motion.intent.celebration.frequency).toBe("rare");
      expect(theme.motion.intent.celebration.maxScaleDeviation).toBeGreaterThan(
        theme.motion.intent.press.maxScaleDeviation,
      );
    }
  });

  it("each intent has a named reduced-motion variant; resolution collapses travel", () => {
    const motion = themes[0]!.motion;
    const expected = {
      press: "opacity-only",
      selection: "crossfade",
      card: "crossfade",
      celebration: "static-seal",
      feedback: "static-seal",
      shake: "static-border",
      flip: "crossfade",
      entrance: "fade",
      transition: "crossfade",
      sheet: "fade",
      ambient: "static",
    } as const;
    for (const [intent, variant] of Object.entries(expected)) {
      const resolved = resolveMotion(motion, intent as keyof typeof expected, {
        reducedMotion: true,
      });
      expect(resolved.variant, intent).toBe(variant);
      expect(resolved.travelScale, intent).toBe(0);
      expect(resolved.maxScaleDeviation, intent).toBe(0);
      expect(resolved.durationMs, intent).toBeLessThanOrEqual(80);
    }
    const full = resolveMotion(motion, "card", { reducedMotion: false });
    expect(full.variant).toBe("full");
    expect(full.durationMs).toBe(motion.intent.card.durationMs);
    expect(full.curve).toBe(motion.curve[motion.intent.card.curve]);
    expect(full.spring).toBe(motion.spring[motion.intent.card.spring]);
  });

  it("sheet resolves by theme; reduced fades, low-end shortens (Pilot A)", () => {
    const byId = new Map(themes.map((theme) => [theme.id, theme]));
    const glass = resolveSheetMotion(byId.get("liquid-glass")!.motion, { reducedMotion: false });
    expect(glass.enterMs).toBe(260);
    expect(glass.exitMs).toBe(180);
    expect(glass.enterCurve).toEqual([0.32, 0.72, 0, 1]);
    expect(glass.backdropFraction).toBeCloseTo(180 / 260);
    expect(glass.shellOpacityFraction).toBeCloseTo(200 / 260);
    expect(glass.riseDp).toBe(56);

    const material = resolveSheetMotion(byId.get("material-dark")!.motion, {
      reducedMotion: false,
    });
    expect(material.enterMs).toBe(300);
    expect(material.exitMs).toBe(200);
    expect(material.enterCurve).toEqual([0.05, 0.7, 0.1, 1]);
    expect(material.exitCurve).toEqual([0.3, 0, 0.8, 0.15]);

    const gostudy = resolveSheetMotion(byId.get("initial-dark")!.motion, { reducedMotion: false });
    expect(gostudy.enterMs).toBe(260);
    expect(gostudy.exitMs).toBe(160);
    expect(gostudy.enterCurve).toEqual([0.22, 0.25, 0, 1]);

    for (const theme of themes) {
      // Intent duration mirrors the sheet token entrance.
      expect(theme.motion.intent.sheet.durationMs).toBe(theme.motion.sheet.enterMs);
      expect(theme.motion.intent.shake.durationMs).toBe(200);
      const reduced = resolveSheetMotion(theme.motion, { reducedMotion: true });
      expect(reduced.enterMs).toBe(80);
      expect(reduced.exitMs).toBe(80);
      expect(reduced.riseDp).toBe(0);
      const lowEnd = resolveSheetMotion(theme.motion, { reducedMotion: false, lowEnd: true });
      expect(lowEnd.enterMs).toBe(200);
      expect(lowEnd.riseDp).toBe(56);
    }
  });

  it("haptic palette maps legacy names; error retires to warning", () => {
    expect(hapticTokenFor("tap")).toBe("tap");
    expect(hapticTokenFor("light")).toBe("tap");
    expect(hapticTokenFor("selection")).toBe("select");
    expect(hapticTokenFor("success")).toBe("success");
    expect(hapticTokenFor("warning")).toBe("warning");
    expect(hapticTokenFor("error")).toBe("warning");
  });
});
