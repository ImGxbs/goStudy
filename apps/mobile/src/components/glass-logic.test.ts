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
  withAlpha,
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

  it("One UI 9.0 frosted blur opts in without translucency, low-end still off", () => {
    const frosted = { ...safe, translucent: false, frostedBlur: true, blurIntensity: 70 };
    expect(shouldUseNativeBlur(frosted)).toBe(true);
    expect(shouldUseNativeBlur({ ...frosted, lowEnd: true })).toBe(false);
    expect(shouldUseNativeBlur({ ...frosted, optIn: false })).toBe(false);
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

describe("shouldUseNativeLiquidGlass (floating functional layer)", () => {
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

  it("One UI 9.0 frosted reuses backdrop capture (refraction forced 0 by caller)", () => {
    const frosted = { ...nativeGlass, translucent: false, frostedBlur: true };
    expect(shouldUseNativeLiquidGlass(frosted)).toBe(true);
    expect(shouldUseNativeLiquidGlass({ ...frosted, lowEnd: true })).toBe(false);
    // Expo Go: no native module, translucent tint fallback.
    expect(shouldUseNativeLiquidGlass({ ...frosted, nativeAvailable: false })).toBe(false);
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
    expect(kotlin).toContain("shaderOwnsRim = covered != null && !blurOnly &&");
    expect(kotlin).toContain("if (!shaderOwnsRim) {");
  });

  it("island wrapper strips RN borders and fallback rim in native mode", () => {
    expect(glassSurface).toContain("const flatStyle = StyleSheet.flatten(effectiveStyle);");
    expect(glassSurface).toContain("borderWidth: 0,");
    expect(glassSurface).toContain("borderTopWidth: 0,");
    expect(glassSurface).toContain("borderBottomWidth: 0,");
    // Fallback still carries style + glassRim for native failure.
    expect(glassSurface).toContain(
      "style={glassRim ? [solidifiedStyle, glassRim] : solidifiedStyle}",
    );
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

  it("scrolling header controls are content; floating chrome is functional", () => {
    expect(screen).not.toContain("styles.backButton} intensityScale");
    expect(screen).not.toContain("styles.headerAction} intensityScale");
    // Collapsed One UI title, sticky bar, return pill, summary bar,
    // secondary/tertiary footer pills and FAB. All are floating
    // functional chrome; scrolling header controls stay content.
    expect(screen.match(/material={FUNCTIONAL_GLASS}/g)?.length).toBe(7);
    // Every floating surface except the sticky bar opts into the
    // native backdrop path (Liquid Glass lens or One UI frosted
    // blur). The sticky bar keeps ambient blur so a top bar plus
    // bottom island do not capture nearly the whole screen.
    expect(screen.match(/nativeLiquidGlass/g)?.length).toBe(6);
  });

  it("drawers share one regular-glass shell; sheet buttons take glass styles", () => {
    const sheet = readFileSync(join(process.cwd(), "src/components/glass-sheet.tsx"), "utf8");
    expect(sheet).toContain("material={FUNCTIONAL_GLASS}");
    expect(sheet).toContain("nativeLiquidGlass");
    expect(sheet).toContain("theme.colors.sheetSurface");
    expect(sheet).toContain("borderBottomLeftRadius: 0");
    // Device regression 2026-12-27 ("Não está liquid glass, apenas
    // o botão azul ficou"): an RN Modal is a separate Android
    // window, so the native backdrop capture saw only the dim
    // layer — a uniform bitmap with invisible refraction. The
    // sheet must portal into the app window, with strong blur +
    // wide rim, and boost alpha only where no blur exists.
    expect(sheet).not.toContain("animationType");
    expect(sheet).toContain("GlassSheetHostProvider");
    expect(sheet).toContain("glassBlurRadius={16}");
    expect(sheet).toContain("glassRimWidth={2}");
    expect(sheet).toContain("withAlpha(theme.colors.sheetSurface, 0.92)");
    // Fix A: cheap (morph/drag/scroll) tint fully opaque, wins
    // over atmosphere; surface bypasses intensity while cheap.
    expect(sheet).toContain("withAlpha(atmosphereTint ?? theme.colors.sheetSurface, 1)");
    const surface = readFileSync(join(process.cwd(), "src/components/glass-surface.tsx"), "utf8");
    expect(surface).toContain("withAlpha(flatStyleInput.backgroundColor as string, 1)");
    const layout = readFileSync(join(process.cwd(), "app/_layout.tsx"), "utf8");
    expect(layout).toContain("<GlassSheetHostProvider>");
    for (const file of ["practice/past-exams.tsx"]) {
      const source = readFileSync(join(process.cwd(), "src/components", file), "utf8");
      expect(source).toContain("<GlassSheet");
      // No hand-rolled translucent drawer shell left behind.
      expect(source).not.toContain("surfaceContainerLow }}");
    }
    const pastExams = readFileSync(
      join(process.cwd(), "src/components/practice/past-exams.tsx"),
      "utf8",
    );
    expect(pastExams).toContain('glass="prominent"');
    // Inside-sheet downgrade: sheet buttons render tint+rim, no
    // glass-on-glass lens (disciplined glass, 2027-01-01).
    expect(glassSurface).toContain("InsideGlassContext");
    expect(glassSurface).toContain("const downgraded =");
    const appButton = readFileSync(join(process.cwd(), "src/components/app-button.tsx"), "utf8");
    expect(appButton).toContain("nativeLiquidGlass={glassActive}");
    const iconButton = readFileSync(join(process.cwd(), "src/components/icon-button.tsx"), "utf8");
    expect(iconButton).toContain("nativeLiquidGlass={glassActive}");
  });

  it("native capture is per window root; large drawer captures cannot degrade the island", () => {
    const kotlin = readFileSync(
      join(
        process.cwd(),
        "modules/liquid-glass/android/src/main/java/app/gostudy/liquidglass/GoStudyLiquidGlassView.kt",
      ),
      "utf8",
    );
    expect(kotlin).toContain("private class RootState");
    expect(kotlin).toContain("fun snapshot(root: View?)");
    expect(kotlin).toContain("fun isDegraded(root: View?)");
    expect(kotlin).toContain("state?.bitmap?.recycle()");
    // Large drawer shells capture rarely/at lower scale; their
    // backdrop (dimmed app content) is static while open, and
    // their cost must never degrade the shared root/island.
    // Frozen drawer backdrop: full strip at FROZEN_SCALE, cheap
    // material in motion, settled recapture owed (blur A+B).
    expect(kotlin).toContain("FROZEN_SCALE = 0.25f");
    expect(kotlin).toContain("if (largeSurface) scale = frozenScale");
    expect(kotlin).toContain("frozenRecaptureOwed");
    expect(kotlin).toContain("!largeSurface && state.captureCostEmaMs > 20.0");
    expect(kotlin).toContain("rimWidthPx");
    // Drawer radius is top-only in clip, rim and shader SDF.
    expect(kotlin).toContain("radiusTop");
    expect(kotlin).toContain("p.y < 0.0 ? radiusTop : radiusBottom");
  });
});

describe("One UI frosted blur A+B (2027-01-01)", () => {
  it("frosted is blur-only (no AGSL) with 12dp radius and 0.15 frozen scale", () => {
    const kotlin = readFileSync(
      join(
        process.cwd(),
        "modules/liquid-glass/android/src/main/java/app/gostudy/liquidglass/GoStudyLiquidGlassView.kt",
      ),
      "utf8",
    );
    expect(kotlin).toContain("internal fun isFrosted(): Boolean = refraction == 0f");
    expect(kotlin).toContain("val blurOnly = cheapMaterial || isFrosted()");
    expect(kotlin).toContain("FROZEN_FROSTED_SCALE = 0.15f");
    const surface = readFileSync(join(process.cwd(), "src/components/glass-surface.tsx"), "utf8");
    expect(surface).toContain(
      "blurRadius={effects.frostedBlur ? 12 : glassBlurRadius * intensity.blurScale}",
    );
  });
});

describe("withAlpha (sheet fallback legibility)", () => {
  it("boosts rgba alpha keeping RGB", () => {
    expect(withAlpha("rgba(20,30,50,0.68)", 0.92)).toBe("rgba(20,30,50,0.92)");
    expect(withAlpha("rgba(248,250,253,0.72)", 0.92)).toBe("rgba(248,250,253,0.92)");
  });
  it("handles hex and passes unparseable colors through", () => {
    expect(withAlpha("#141e32", 0.5)).toBe("rgba(20,30,50,0.5)");
    expect(withAlpha("@android:color/system_neutral1_900", 0.92)).toBe(
      "@android:color/system_neutral1_900",
    );
  });
});

describe("lens budget registration loop (Maximum update depth, 2027-01-01)", () => {
  it("keeps stable actions separate from the changing allowed set", () => {
    const surface = readFileSync(join(process.cwd(), "src/components/glass-surface.tsx"), "utf8");
    expect(surface).toContain("LensBudgetActionsContext");
    expect(surface).toContain("LensBudgetAllowedContext");
    // The registering effect must depend only on stable actions,
    // never on an object recreated when `allowed` changes.
    expect(surface).toContain("}, [actions, candidate, lensId, role]);");
    expect(surface).not.toContain("LensBudgetContext");
    // Actions identity must stay stable: stable callbacks, and
    // `allowed` never enters the actions memo.
    expect(surface).toContain("const actions = useMemo(() => ({ register, unregister }), [register, unregister]);");
    expect(surface).not.toContain("[register, unregister, allowed]");
  });
});
