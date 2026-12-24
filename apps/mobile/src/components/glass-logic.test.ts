import { describe, expect, it } from "vitest";

import {
  SAFE_FALLBACK_THEME_ID,
  shouldOfferSafeTheme,
  shouldUseNativeBlur,
  type NativeBlurInput,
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

describe("safe-theme recovery", () => {
  it("offers the goStudy theme escape when Liquid Glass (or any other) is active", () => {
    expect(shouldOfferSafeTheme("liquid-glass")).toBe(true);
    expect(shouldOfferSafeTheme(SAFE_FALLBACK_THEME_ID)).toBe(false);
  });
});
