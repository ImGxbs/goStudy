import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  glassTintToArgbHex,
  isFunctionalGlassLayer,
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

describe("native glass foreground regression (APK 0.3 invisible labels)", () => {
  // Device bug: island/Responder icons+labels invisible, touches
  // fine. Cause: backdrop capture software-draws the hierarchy in
  // preDraw; overriding draw(Canvas) does not intercept
  // ViewGroup.drawChild, so the glass subtree was traversed and its
  // dirty flags cleared before hardware display-list recording.
  // Pin the native guards so the capture can never traverse or
  // poison the foreground subtree again.
  const kotlin = readFileSync(
    join(
      process.cwd(),
      "modules/liquid-glass/android/src/main/java/app/gostudy/liquidglass/GoStudyLiquidGlassView.kt",
    ),
    "utf8",
  );

  it("guards dispatchDraw/onDraw/onDrawForeground while capturing", () => {
    expect(kotlin).toContain("override fun dispatchDraw(canvas: Canvas)");
    expect(kotlin).toContain("override fun onDrawForeground(canvas: Canvas)");
    const guards = kotlin.match(/if \(BackdropCaptureCoordinator\.capturing\) return/g) ?? [];
    // draw + dispatchDraw + onDrawForeground + onDraw.
    expect(guards.length).toBeGreaterThanOrEqual(4);
  });

  it("re-invalidates each glass subtree after backdrop capture", () => {
    expect(kotlin).toContain("internal fun invalidateSubtree()");
    expect(kotlin).toContain("for (view in active) view.invalidateSubtree()");
  });

  it("hides the wrapper (glass + foreground) during capture, restores after", () => {
    expect(kotlin).toContain("wrapper.visibility = View.INVISIBLE");
    expect(kotlin).toContain("wrapper.visibility = previousVisibility[index]");
  });

  it("keeps foreground OUTSIDE the native glass view (childless backdrop)", () => {
    // Second device failure proved guards alone were not enough:
    // RN children inside the custom ExpoView never painted. The
    // native view must stay a childless absolute layer with the
    // foreground as an RN sibling above it, on both surfaces.
    for (const file of ["glass-surface.tsx", "answer-pill.tsx"]) {
      const source = readFileSync(join(process.cwd(), "src/components", file), "utf8");
      expect(source).not.toMatch(/<NativeLiquidGlassView[^>]*>\s*\{children\}/);
      expect(source).not.toMatch(/<NativeLiquidGlassView[^>]*>\s*\{content\}/);
      expect(source).toContain('pointerEvents="none"');
      expect(source).toContain("StyleSheet.absoluteFill");
    }
  });
});

describe("native glass single-border regression (APK 0.3 double border)", () => {
  // Device bug: island showed two parallel outlines. Cause: three
  // stacked edges — caller RN border (which also insets the
  // absolute native layer), fallback glassRim top/bottom borders,
  // native rimPaint stroke — on top of the AGSL shader rim. The
  // shader must be the ONLY edge owner in native mode; fallbacks
  // keep their borders.
  const kotlin = readFileSync(
    join(
      process.cwd(),
      "modules/liquid-glass/android/src/main/java/app/gostudy/liquidglass/GoStudyLiquidGlassView.kt",
    ),
    "utf8",
  );
  const glassSurface = readFileSync(
    join(process.cwd(), "src/components/glass-surface.tsx"),
    "utf8",
  );
  const answerPill = readFileSync(join(process.cwd(), "src/components/answer-pill.tsx"), "utf8");

  it("native stroke yields to the AGSL shader rim on API 33+", () => {
    expect(kotlin).toContain("var shaderOwnsRim = false");
    expect(kotlin).toContain(
      "shaderOwnsRim = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU",
    );
    expect(kotlin).toContain("if (!shaderOwnsRim) {");
  });

  it("island wrapper strips RN borders and fallback rim in native mode", () => {
    expect(glassSurface).toContain("const flatStyle = StyleSheet.flatten(style);");
    expect(glassSurface).toContain("borderWidth: 0,");
    expect(glassSurface).toContain("borderTopWidth: 0,");
    expect(glassSurface).toContain("borderBottomWidth: 0,");
    // Fallback still carries style + glassRim for native failure.
    expect(glassSurface).toContain("style={glassRim ? [style, glassRim] : style}");
  });

  it("Responder drops its RN border in native mode only", () => {
    expect(answerPill).toContain("borderWidth: useNativeLiquidGlass ? 0 : 1");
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

describe("Apple layer criterion (glass only on floating functional layer)", () => {
  const glassSurface = readFileSync(
    join(process.cwd(), "src/components/glass-surface.tsx"),
    "utf8",
  );
  const screen = readFileSync(join(process.cwd(), "src/components/screen.tsx"), "utf8");

  it("defaults every surface to content standard material", () => {
    expect(isFunctionalGlassLayer("content")).toBe(false);
    expect(isFunctionalGlassLayer("functional")).toBe(true);
    expect(glassSurface).toContain('material = "content"');
    expect(glassSurface).toContain("isFunctionalGlassLayer(material) || nativeLiquidGlass");
    // System glass, native blur and specular rim are functional-only.
    expect(glassSurface).toContain("optIn: nativeBlur && functional");
    expect(glassSurface).toContain("effects.translucent && functional && specular");
  });

  it("never stacks the specular rim on a caller border (single edge)", () => {
    expect(glassSurface).toContain("!callerBorderWidth");
  });

  it("scrolling header controls are content; sticky/FAB/return are functional", () => {
    expect(screen).not.toContain("styles.backButton} intensityScale");
    expect(screen).not.toContain("styles.headerAction} intensityScale");
    expect(screen.match(/material={FUNCTIONAL_GLASS}/g)?.length).toBe(3);
  });
});
