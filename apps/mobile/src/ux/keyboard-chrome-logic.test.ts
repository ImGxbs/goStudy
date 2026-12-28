import { describe, expect, it } from "vitest";

import { getTheme } from "@study-platform/theme";

import {
  KEYBOARD_CHROME_FAB_DELAY,
  KEYBOARD_CHROME_FAB_TRAVEL_DP,
  KEYBOARD_CHROME_INITIAL_STATE,
  KEYBOARD_CHROME_WATCHDOG_MS,
  iosKeyboardDurationMs,
  isKeyboardChromeSettled,
  islandKeyboardTravelDp,
  keyboardChromeOpacityRange,
  nextKeyboardChrome,
  resolveKeyboardChromeMotion,
  type KeyboardChromeState,
} from "./keyboard-chrome-logic";

const NORMAL = { reducedMotion: false, lowEnd: false };
const resolve = (id: string, options = NORMAL) =>
  resolveKeyboardChromeMotion(id, getTheme(id).motion, options);

describe("resolveKeyboardChromeMotion per-theme table (Pilot D2)", () => {
  it("goStudy: 200ms accelerate out, gentle spring back", () => {
    const spec = resolve("initial-dark");
    expect(spec.family).toBe("gostudy");
    expect(spec.exit.durationMs).toBe(200);
    expect(spec.exit.curve).toEqual(getTheme("initial-dark").motion.curve.accelerate);
    expect(spec.return).toEqual({
      kind: "spring",
      spring: { damping: 24, stiffness: 260, mass: 1 },
    });
    expect(spec.travel).toBe(true);
  });

  it("One UI: 200ms accelerate out, 300ms One UI curve back, no overshoot", () => {
    for (const id of ["one-ui-dark", "one-ui-light"]) {
      const spec = resolve(id);
      expect(spec.family).toBe("one-ui");
      expect(spec.exit.durationMs).toBe(200);
      expect(spec.return).toEqual({
        kind: "timing",
        durationMs: 300,
        curve: getTheme(id).motion.curve.oneUi,
      });
    }
  });

  it("Liquid Glass: 180ms out (sheet.exitMs), drawer return spring back", () => {
    for (const id of ["liquid-glass", "liquid-glass-light"]) {
      // Light/dark share liquidGlassMotion; getTheme has no
      // liquid-glass-light entry, so resolve with the dark tokens.
      const spec = resolveKeyboardChromeMotion(id, getTheme("liquid-glass").motion, NORMAL);
      expect(spec.family).toBe("liquid-glass");
      expect(spec.exit.durationMs).toBe(getTheme("liquid-glass").motion.sheet.exitMs);
      expect(spec.exit.durationMs).toBe(180);
      expect(spec.return).toEqual({
        kind: "spring",
        spring: { damping: 28, stiffness: 300, mass: 1 },
      });
    }
  });

  it("Material: 200ms emphasized-accelerate out, spatialDefault spring back", () => {
    for (const id of ["material-dark", "material-light"]) {
      const spec = resolve(id);
      expect(spec.family).toBe("material");
      expect(spec.exit.durationMs).toBe(getTheme(id).motion.sheet.exitMs);
      expect(spec.exit.durationMs).toBe(200);
      expect(spec.exit.curve).toEqual(getTheme(id).motion.curve.accelerate);
      expect(spec.return).toEqual({
        kind: "spring",
        spring: { damping: 31.19, stiffness: 380, mass: 1 },
      });
    }
  });

  it("Minimalist: 160ms standard out, 220ms standard back, flat stays flat", () => {
    for (const id of ["minimalist-dark", "minimalist-light"]) {
      const spec = resolve(id);
      expect(spec.family).toBe("minimalist");
      expect(spec.exit).toEqual({
        durationMs: 160,
        curve: getTheme(id).motion.curve.standard,
      });
      expect(spec.return).toEqual({
        kind: "timing",
        durationMs: 220,
        curve: getTheme(id).motion.curve.standard,
      });
    }
  });

  it("exit is always faster than the return window", () => {
    for (const id of ["one-ui-dark", "minimalist-dark"]) {
      const spec = resolve(id);
      if (spec.return.kind === "timing") {
        expect(spec.exit.durationMs).toBeLessThan(spec.return.durationMs);
      }
    }
  });
});

describe("degradations: reduced is not low-end", () => {
  it("reduced: 80ms fade in place both ways, no travel, no spring", () => {
    for (const id of ["initial-dark", "liquid-glass", "material-dark", "minimalist-dark"]) {
      const spec = resolve(id, { reducedMotion: true, lowEnd: false });
      expect(spec.variant).toBe("reduced");
      expect(spec.travel).toBe(false);
      expect(spec.exit.durationMs).toBe(80);
      expect(spec.exit.durationMs).toBe(getTheme(id).motion.sheet.reducedMs);
      expect(spec.return).toEqual({
        kind: "timing",
        durationMs: 80,
        curve: getTheme(id).motion.curve.standard,
      });
    }
  });

  it("low-end: keeps the travel, short timing without spring, never a cut", () => {
    const spec = resolve("initial-dark", { reducedMotion: false, lowEnd: true });
    expect(spec.variant).toBe("low-end");
    expect(spec.travel).toBe(true);
    expect(spec.exit.durationMs).toBe(160);
    expect(spec.return).toEqual({
      kind: "timing",
      durationMs: 200,
      curve: getTheme("initial-dark").motion.curve.oneUi,
    });
    // Spring themes also collapse to timing on a weak phone.
    const glass = resolve("liquid-glass", { reducedMotion: false, lowEnd: true });
    expect(glass.return.kind).toBe("timing");
  });

  it("reduced wins over low-end", () => {
    const spec = resolve("material-dark", { reducedMotion: true, lowEnd: true });
    expect(spec.variant).toBe("reduced");
    expect(spec.travel).toBe(false);
    expect(spec.exit.durationMs).toBe(80);
  });
});

describe("geometry", () => {
  it("island travel is height + bottom + 16, sanitized", () => {
    expect(islandKeyboardTravelDp(60, 25)).toBe(101);
    expect(islandKeyboardTravelDp(72, 16)).toBe(104);
    expect(islandKeyboardTravelDp(Number.NaN, 16)).toBe(32);
    expect(islandKeyboardTravelDp(60, -4)).toBe(76);
  });

  it("FAB/pill travel and lag follow the pilot geometry", () => {
    expect(KEYBOARD_CHROME_FAB_TRAVEL_DP).toBe(128);
    expect(KEYBOARD_CHROME_FAB_DELAY).toBe(0.08);
  });

  it("opacity window is 0.15-0.75, full-range only when reduced", () => {
    expect(keyboardChromeOpacityRange(false)).toEqual([0.15, 0.75]);
    expect(keyboardChromeOpacityRange(true)).toEqual([0, 1]);
  });

  it("touch settles at progress <= 0.02", () => {
    expect(isKeyboardChromeSettled(0)).toBe(true);
    expect(isKeyboardChromeSettled(0.02)).toBe(true);
    expect(isKeyboardChromeSettled(0.021)).toBe(false);
    expect(isKeyboardChromeSettled(1)).toBe(false);
    expect(isKeyboardChromeSettled(Number.NaN)).toBe(false);
  });

  it("iOS duration comes from the event when sane, else the theme", () => {
    expect(iosKeyboardDurationMs(250, 200)).toBe(250);
    expect(iosKeyboardDurationMs(undefined, 200)).toBe(200);
    expect(iosKeyboardDurationMs(0, 200)).toBe(200);
    expect(iosKeyboardDurationMs(Number.NaN, 200)).toBe(200);
  });
});

describe("nextKeyboardChrome state machine", () => {
  const run = (events: Parameters<typeof nextKeyboardChrome>[1][]) => {
    let state: KeyboardChromeState = KEYBOARD_CHROME_INITIAL_STATE;
    return events.map((event) => {
      const decision = nextKeyboardChrome(state, event);
      state = decision.state;
      return decision;
    });
  };

  it("Android: focus hides before the keyboard rises, DidShow only confirms", () => {
    const [focus, didShow] = run([{ type: "focus" }, { type: "didShow", height: 320 }]);
    expect(focus).toEqual({
      state: { target: 1, confirmed: false },
      action: "hide",
      watchdog: "arm",
    });
    expect(didShow).toEqual({
      state: { target: 1, confirmed: true },
      action: "none",
      watchdog: "clear",
    });
    expect(KEYBOARD_CHROME_WATCHDOG_MS).toBe(700);
  });

  it("DidShow without a prior focus hides late (raw TextInput path)", () => {
    const [didShow] = run([{ type: "didShow", height: 320 }]);
    expect(didShow?.action).toBe("hide");
    expect(didShow?.state).toEqual({ target: 1, confirmed: true });
  });

  it("sub-threshold DidShow is an artifact: no confirm, watchdog kept", () => {
    const [, artifact, watchdog] = run([
      { type: "focus" },
      { type: "didShow", height: 40 },
      { type: "watchdog" },
    ]);
    expect(artifact).toEqual({
      state: { target: 1, confirmed: false },
      action: "none",
      watchdog: "keep",
    });
    expect(watchdog?.action).toBe("return");
  });

  it("focus without a keyboard returns via the watchdog, never stuck hidden", () => {
    const [, watchdog] = run([{ type: "focus" }, { type: "watchdog" }]);
    expect(watchdog).toEqual({
      state: { target: 0, confirmed: false },
      action: "return",
      watchdog: "clear",
    });
  });

  it("switching fields with the keyboard open is a no-op", () => {
    const decisions = run([
      { type: "focus" },
      { type: "didShow", height: 320 },
      { type: "focus" },
      { type: "focus" },
    ]);
    expect(decisions[2]?.action).toBe("none");
    expect(decisions[2]?.watchdog).toBe("clear");
    expect(decisions[3]?.state).toEqual({ target: 1, confirmed: true });
  });

  it("Android return starts at DidHide; a second DidHide is a no-op", () => {
    const decisions = run([
      { type: "focus" },
      { type: "didShow", height: 320 },
      { type: "didHide" },
      { type: "didHide" },
    ]);
    expect(decisions[2]?.action).toBe("return");
    expect(decisions[3]?.action).toBe("none");
    expect(decisions[3]?.state).toEqual({ target: 0, confirmed: false });
  });

  it("iOS: WillShow hides, WillHide returns, the later DidHide is a no-op", () => {
    const decisions = run([
      { type: "willShow" },
      { type: "didShow", height: 300 },
      { type: "willHide" },
      { type: "didHide" },
    ]);
    expect(decisions.map((d) => d.action)).toEqual(["hide", "none", "return", "none"]);
  });

  it("reopening mid-return reverses (focus hides again, watchdog re-armed)", () => {
    const decisions = run([
      { type: "focus" },
      { type: "didShow", height: 320 },
      { type: "didHide" },
      { type: "focus" },
      { type: "didShow", height: 320 },
    ]);
    expect(decisions.map((d) => d.action)).toEqual(["hide", "none", "return", "hide", "none"]);
    expect(decisions[3]?.watchdog).toBe("arm");
  });

  it("a stray watchdog after confirmation never returns the chrome", () => {
    const decisions = run([
      { type: "focus" },
      { type: "didShow", height: 320 },
      { type: "watchdog" },
    ]);
    expect(decisions[2]).toEqual({
      state: { target: 1, confirmed: true },
      action: "none",
      watchdog: "clear",
    });
  });
});
