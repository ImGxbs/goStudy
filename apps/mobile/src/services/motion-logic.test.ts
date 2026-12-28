import { describe, expect, it } from "vitest";

import { themes } from "@study-platform/theme";

import {
  bezierTimeForProgress,
  effectiveDurationMs,
  effectiveEntranceOffset,
  effectivePressScale,
  parseMotionSeen,
  pruneMotionSeen,
  resolveCascadeEntrance,
  resolveFlipMotion,
  sectionTransitionDirection,
  seenValueDecision,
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
      // Pilot C B: Minimalist celebrates flat (celebration 3% =
      // press deviation, still above its 2% feedback); every other
      // theme keeps the expressive ceiling above press.
      expect(theme.motion.intent.celebration.maxScaleDeviation).toBeGreaterThanOrEqual(
        theme.motion.intent.press.maxScaleDeviation,
      );
      expect(theme.motion.intent.celebration.maxScaleDeviation).toBeGreaterThan(
        theme.motion.intent.feedback.maxScaleDeviation,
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

  it("flip resolves one continuous curve per theme (Pilot B)", () => {
    const byId = new Map(themes.map((theme) => [theme.id, theme]));
    const gostudy = resolveFlipMotion(byId.get("initial-dark")!.motion, { reducedMotion: false });
    expect(gostudy).toMatchObject({ durationMs: 320, dipScale: 0.985, crossfade: false });
    expect(gostudy.curve).toEqual([0.5, 0, 0.3, 1]);
    expect(
      resolveFlipMotion(byId.get("liquid-glass")!.motion, { reducedMotion: false }).curve,
    ).toEqual([0.45, 0.05, 0.25, 1]);
    expect(
      resolveFlipMotion(byId.get("material-dark")!.motion, { reducedMotion: false }).curve,
    ).toEqual([0.4, 0, 0.2, 1]);
    for (const theme of themes) {
      expect(theme.motion.intent.flip.curve).toBe("flip");
      expect(theme.motion.intent.flip.durationMs).toBe(320);
      const reduced = resolveFlipMotion(theme.motion, { reducedMotion: true });
      expect(reduced).toMatchObject({ durationMs: 80, dipScale: 1, crossfade: true });
      // Low-end keeps the rotation, shorter and without the dip.
      const lowEnd = resolveFlipMotion(theme.motion, { reducedMotion: false, lowEnd: true });
      expect(lowEnd).toMatchObject({ durationMs: 240, dipScale: 1, crossfade: false });
    }
  });

  it("bezier time-for-progress finds the profile crossing", () => {
    // Symmetric curve crosses half progress at half time.
    expect(bezierTimeForProgress([0.42, 0, 0.58, 1], 0.5)).toBeCloseTo(0.5, 3);
    expect(bezierTimeForProgress([0.5, 0, 0.3, 1], 0)).toBe(0);
    expect(bezierTimeForProgress([0.5, 0, 0.3, 1], 1)).toBe(1);
    // Flip curve: profile (0.5) is crossed before the midpoint in
    // time, so the back is already showing by ~half the turn —
    // no edge-on hesitation.
    const crossing = bezierTimeForProgress([0.5, 0, 0.3, 1], 0.5);
    expect(crossing).toBeGreaterThan(0.3);
    expect(crossing).toBeLessThan(0.5);
    // Monotonic in target.
    expect(bezierTimeForProgress([0.5, 0, 0.3, 1], 0.25)).toBeLessThan(crossing);
    expect(bezierTimeForProgress([0.5, 0, 0.3, 1], 0.75)).toBeGreaterThan(crossing);
  });

  it("explanation cascade resolves per theme/reduced/low-end (Pilot B)", () => {
    const byId = new Map(themes.map((theme) => [theme.id, theme]));
    const gostudy = byId.get("initial-dark")!;
    expect(
      resolveCascadeEntrance(gostudy.motion, gostudy.id, { reducedMotion: false, step: 0 }),
    ).toMatchObject({ delayMs: 120, durationMs: 240, riseDp: 12 });
    expect(
      resolveCascadeEntrance(gostudy.motion, gostudy.id, { reducedMotion: false, step: 1 }).delayMs,
    ).toBe(180);
    const glass = byId.get("liquid-glass")!;
    expect(
      resolveCascadeEntrance(glass.motion, glass.id, { reducedMotion: false, step: 0 }).curve,
    ).toEqual([0.32, 0.72, 0, 1]);
    const material = byId.get("material-dark")!;
    expect(
      resolveCascadeEntrance(material.motion, material.id, { reducedMotion: false, step: 0 }).curve,
    ).toEqual(material.motion.curve.decelerate);
    for (const theme of themes) {
      expect(
        resolveCascadeEntrance(theme.motion, theme.id, { reducedMotion: true, step: 1 }),
      ).toMatchObject({ delayMs: 0, durationMs: 80, riseDp: 0 });
      const lowEnd = resolveCascadeEntrance(theme.motion, theme.id, {
        reducedMotion: false,
        lowEnd: true,
        step: 1,
      });
      expect(lowEnd).toMatchObject({ delayMs: 120, durationMs: 180, riseDp: 4 });
    }
  });

  it("seen-value decision animates only real increases, once (Pilot B)", () => {
    const base = { reducedMotion: false, longMs: 500 };
    expect(seenValueDecision(0.38, 0.5, base)).toEqual({ animateFrom: 0.38, durationMs: 500 });
    expect(seenValueDecision(0.38, 0.5, { ...base, lowEnd: true }).durationMs).toBe(300);
    // First sight, no change, decrease, reduced: settled.
    expect(seenValueDecision(null, 0.5, base).animateFrom).toBeNull();
    expect(seenValueDecision(0.5, 0.5, base).animateFrom).toBeNull();
    expect(seenValueDecision(0.58, 0.42, base).animateFrom).toBeNull();
    expect(seenValueDecision(0.38, 0.5, { ...base, reducedMotion: true }).animateFrom).toBeNull();
    // Sub-half-point noise does not animate.
    expect(seenValueDecision(0.5, 0.503, base).animateFrom).toBeNull();
  });

  it("motion-seen state parses defensively and prunes (Pilot B)", () => {
    expect(parseMotionSeen(null)).toEqual({ values: {}, litDays: [], litSteps: {} });
    expect(parseMotionSeen("not json")).toEqual({ values: {}, litDays: [], litSteps: {} });
    const parsed = parseMotionSeen(
      JSON.stringify({
        values: { "module:a": 0.5, bad: "x", over: 2 },
        litDays: ["2026-12-27", "nope", 3],
        litSteps: { "2026-12-27": ["lesson", 4], bad: ["daily"] },
      }),
    );
    expect(parsed.values).toEqual({ "module:a": 0.5, over: 1 });
    expect(parsed.litDays).toEqual(["2026-12-27"]);
    expect(parsed.litSteps).toEqual({ "2026-12-27": ["lesson"] });
    const many = {
      values: Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`k${i}`, 0.5])),
      litDays: Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`),
      litSteps: Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [
          `2026-12-${String(i + 1).padStart(2, "0")}`,
          ["lesson"],
        ]),
      ),
    };
    const pruned = pruneMotionSeen(many);
    expect(Object.keys(pruned.values)).toHaveLength(200);
    expect(pruned.litDays).toHaveLength(14);
    expect(Object.keys(pruned.litSteps)).toHaveLength(14);
    expect(pruned.litDays[13]).toBe("2026-12-20");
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
