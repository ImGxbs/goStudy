import { describe, expect, it } from "vitest";

import {
  glassTintToArgbHex,
  SAFE_FALLBACK_THEME_ID,
  shouldOfferSafeTheme,
  shouldUseNativeBlur,
  shouldUseNativeLiquidGlass,
  type NativeBlurInput,
  type NativeLiquidGlassInput,
} from "./glass-logic";

const safe: NativeBlurInput = {
  optIn: true,
  translucent: true,
  blurIntensity: 45,
  hasTarget: true,
  platform: "android",
  platformVersion: 36,
  failed: false,
};

describe("shouldUseNativeBlur (Liquid Glass crash regression)", () => {
  it("allows native blur only for opted-in static surfaces with a sibling target", () => {
    expect(shouldUseNativeBlur(safe)).toBe(true);
    expect(shouldUseNativeBlur({ ...safe, platform: "ios", platformVersion: "18.0" })).toBe(true);
  });

  it("never mounts BlurView for non-opted-in surfaces (cards/chips/buttons/tiles)", () => {
    expect(shouldUseNativeBlur({ ...safe, optIn: false })).toBe(false);
  });

  it("falls back to translucent glass without a target or below Android 12", () => {
    expect(shouldUseNativeBlur({ ...safe, hasTarget: false })).toBe(false);
    expect(shouldUseNativeBlur({ ...safe, platformVersion: 30 })).toBe(false);
    expect(shouldUseNativeBlur({ ...safe, platformVersion: "36" })).toBe(false);
  });

  it("stays off in low-end mode even when otherwise safe (M9)", () => {
    expect(shouldUseNativeBlur({ ...safe, lowEnd: true })).toBe(false);
    expect(shouldUseNativeBlur({ ...safe, lowEnd: false })).toBe(true);
  });

  it("stays off in non-translucent themes and after a failure latch", () => {
    expect(shouldUseNativeBlur({ ...safe, translucent: false })).toBe(false);
    expect(shouldUseNativeBlur({ ...safe, blurIntensity: 0 })).toBe(false);
    expect(shouldUseNativeBlur({ ...safe, failed: true })).toBe(false);
  });
});

const nativeGlass: NativeLiquidGlassInput = {
  optIn: true,
  translucent: true,
  platform: "android",
  platformVersion: 36,
  nativeAvailable: true,
  failed: false,
};

describe("shouldUseNativeLiquidGlass (island + Responder prototype)", () => {
  it("allows Android 12+ only when the local module is in the build", () => {
    expect(shouldUseNativeLiquidGlass(nativeGlass)).toBe(true);
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, platformVersion: 31 })).toBe(true);
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, platformVersion: 30 })).toBe(false);
    // Expo Go: module absent, translucent fallback stays.
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, nativeAvailable: false })).toBe(false);
  });

  it("never opts in cards, low-end, opaque themes or after failure", () => {
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, optIn: false })).toBe(false);
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, lowEnd: true })).toBe(false);
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, translucent: false })).toBe(false);
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, failed: true })).toBe(false);
    expect(shouldUseNativeLiquidGlass({ ...nativeGlass, platform: "ios" })).toBe(false);
  });
});

describe("glassTintToArgbHex", () => {
  it("converts theme rgba/hex colors for Color.parseColor", () => {
    expect(glassTintToArgbHex("rgba(2,6,18,0.59)")).toBe("#96020612");
    expect(glassTintToArgbHex("rgba(0,90,210,0.88)")).toBe("#e0005ad2");
    expect(glassTintToArgbHex("#0a84ff")).toBe("#ff0a84ff");
    expect(glassTintToArgbHex("#fff")).toBe("#ffffffff");
    expect(glassTintToArgbHex("not-a-color")).toBe("#96020612");
  });
});

describe("safe-theme recovery", () => {
  it("offers the goStudy theme escape when Liquid Glass (or any other) is active", () => {
    expect(shouldOfferSafeTheme("liquid-glass")).toBe(true);
    expect(shouldOfferSafeTheme(SAFE_FALLBACK_THEME_ID)).toBe(false);
  });
});
