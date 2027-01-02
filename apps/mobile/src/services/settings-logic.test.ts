import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, resolveSettings } from "./settings-logic";

describe("resolveSettings (Stage 3 precedence)", () => {
  it("uses defaults when nothing is stored", () => {
    expect(resolveSettings({}, {})).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({
      locale: "pt-BR",
      themeId: "initial-dark",
      fontScale: 1,
      reduceMotion: false,
      hapticsEnabled: true,
      feedbackSoundEnabled: false,
      lowEndMode: "auto",
      wifiOnlyFills: false,
      glassIntensity: "balanced",
    });
  });

  it("active profile preferences win over device settings, per key", () => {
    const resolved = resolveSettings(
      { locale: "en-US", fontScale: 1.3 },
      { locale: "pt-BR", themeId: "initial-dark", fontScale: "0.9" },
    );
    expect(resolved).toEqual({
      locale: "en-US",
      themeId: "initial-dark",
      fontScale: 1.3,
      reduceMotion: false,
      hapticsEnabled: true,
      feedbackSoundEnabled: false,
      lowEndMode: "auto",
      wifiOnlyFills: false,
      glassIntensity: "balanced",
    });
  });

  it("device settings apply when there is no active profile", () => {
    const resolved = resolveSettings(
      {},
      { locale: "en-US", themeId: "initial-dark", fontScale: "1.15" },
    );
    expect(resolved).toEqual({
      locale: "en-US",
      themeId: "initial-dark",
      fontScale: 1.15,
      reduceMotion: false,
      hapticsEnabled: true,
      feedbackSoundEnabled: false,
      lowEndMode: "auto",
      wifiOnlyFills: false,
      glassIntensity: "balanced",
    });
  });

  it("invalid stored values fall through instead of breaking the UI", () => {
    const resolved = resolveSettings(
      { locale: "es-ES", themeId: "  ", fontScale: "huge" },
      { locale: "en-US", themeId: "initial-dark", fontScale: "1.15" },
    );
    expect(resolved).toEqual({
      locale: "en-US",
      themeId: "initial-dark",
      fontScale: 1.15,
      reduceMotion: false,
      hapticsEnabled: true,
      feedbackSoundEnabled: false,
      lowEndMode: "auto",
      wifiOnlyFills: false,
      glassIntensity: "balanced",
    });
  });

  it("clamps an out-of-range stored font scale", () => {
    expect(resolveSettings({ fontScale: 3 }, {}).fontScale).toBe(1.3);
    expect(resolveSettings({}, { fontScale: "0.1" }).fontScale).toBe(0.9);
  });

  it("resolves persisted motion/haptics toggles (R2.20), profile over device", () => {
    const resolved = resolveSettings(
      { reduceMotion: true },
      { reduceMotion: "false", hapticsEnabled: "false" },
    );
    expect(resolved.reduceMotion).toBe(true);
    expect(resolved.hapticsEnabled).toBe(false);
    // Device-only (no profile) still restores the toggles.
    expect(resolveSettings({}, { reduceMotion: "true" }).reduceMotion).toBe(true);
    // Invalid values fall through to defaults.
    expect(resolveSettings({ reduceMotion: "yes" }, {}).reduceMotion).toBe(false);
    expect(resolveSettings({ hapticsEnabled: 0 }, {}).hapticsEnabled).toBe(true);
  });

  it("resolves Slice 3 low-end/data-saver settings, profile over device", () => {
    const resolved = resolveSettings(
      { lowEndMode: "on" },
      { lowEndMode: "off", wifiOnlyFills: "true" },
    );
    expect(resolved.lowEndMode).toBe("on");
    expect(resolved.wifiOnlyFills).toBe(true);
    expect(resolveSettings({}, { lowEndMode: "off" }).lowEndMode).toBe("off");
    // Invalid values fall through to defaults (auto / off).
    expect(resolveSettings({ lowEndMode: "turbo", wifiOnlyFills: "yes" }, {}).lowEndMode).toBe(
      "auto",
    );
    expect(resolveSettings({ wifiOnlyFills: "yes" }, {}).wifiOnlyFills).toBe(false);
  });

  it("resolves glass intensity, profile over device, invalid falls through", () => {
    expect(
      resolveSettings({ glassIntensity: "clear" }, { glassIntensity: "opaque" }).glassIntensity,
    ).toBe("clear");
    expect(resolveSettings({}, { glassIntensity: "opaque" }).glassIntensity).toBe("opaque");
    expect(resolveSettings({ glassIntensity: "vivid" }, {}).glassIntensity).toBe("balanced");
  });

  it("keeps an unknown theme id for forward compatibility", () => {
    expect(resolveSettings({ themeId: "future-theme" }, {}).themeId).toBe("future-theme");
  });
});
