import { describe, expect, it } from "vitest";

import { sanitizeNativeViewStyle, staticGradientColors, staticNativeColor } from "./native-color";

// Runtime shapes of RN PlatformColor (Android/iOS) and
// DynamicColorIOS — the opaque objects that crashed
// expo-linear-gradient / expo-blur on Gabriel's S24+.
const androidDynamic = {
  resource_paths: ["@android:color/system_accent1_200"],
  fallback: "#D0BCFF",
};
const iosDynamic = { semantic: ["systemBlue"], fallback: "#0A84FF" };
const dynamicIOS = { dynamic: { light: "#10243E", dark: "#FFFFFF" } };

describe("staticNativeColor", () => {
  it("passes plain strings through", () => {
    expect(staticNativeColor("#913CFF")).toBe("#913CFF");
    expect(staticNativeColor("transparent")).toBe("transparent");
    expect(staticNativeColor("rgba(255,255,255,0.4)")).toBe("rgba(255,255,255,0.4)");
  });

  it("resolves PlatformColor objects to their embedded static fallback", () => {
    expect(staticNativeColor(androidDynamic as never)).toBe("#D0BCFF");
    expect(staticNativeColor(iosDynamic as never)).toBe("#0A84FF");
  });

  it("resolves DynamicColorIOS to the appearance stop", () => {
    expect(staticNativeColor(dynamicIOS as never)).toBe("#10243E");
    expect(staticNativeColor(dynamicIOS as never, "transparent", true)).toBe("#FFFFFF");
  });

  it("never returns a non-string", () => {
    expect(staticNativeColor(undefined)).toBe("transparent");
    expect(staticNativeColor({} as never, "#000000")).toBe("#000000");
    expect(typeof staticNativeColor(0xff913cff as never)).toBe("string");
    expect(staticNativeColor(0xff913cff as never)).toBe("#913cff");
  });
});

describe("staticGradientColors", () => {
  it("sanitizes dynamic stops (the practice/home primary gradient crash)", () => {
    expect(staticGradientColors([androidDynamic as never, androidDynamic as never])).toEqual([
      "#D0BCFF",
      "#D0BCFF",
    ]);
    expect(staticGradientColors(["transparent", iosDynamic as never, "transparent"])).toEqual([
      "transparent",
      "#0A84FF",
      "transparent",
    ]);
  });

  it("always yields at least two string stops", () => {
    expect(staticGradientColors([])).toEqual(["transparent", "transparent"]);
    expect(staticGradientColors(["#FF2D96"])).toEqual(["#FF2D96", "#FF2D96"]);
    for (const stop of staticGradientColors(
      [dynamicIOS as never, "#913CFF"],
      "transparent",
      true,
    )) {
      expect(typeof stop).toBe("string");
    }
  });
});

describe("sanitizeNativeViewStyle", () => {
  it("replaces dynamic style colors for BlurView/GlassView/LinearGradient", () => {
    const style = sanitizeNativeViewStyle({
      backgroundColor: androidDynamic as never,
      borderColor: iosDynamic as never,
      borderRadius: 999,
      opacity: 0.9,
    });
    expect(style).toEqual({
      backgroundColor: "#D0BCFF",
      borderColor: "#0A84FF",
      borderRadius: 999,
      opacity: 0.9,
    });
  });

  it("leaves static styles untouched (same reference)", () => {
    const style = { backgroundColor: "#24262D", borderRadius: 999 };
    expect(sanitizeNativeViewStyle(style)).toBe(style);
    expect(sanitizeNativeViewStyle(undefined)).toBeUndefined();
  });
});
