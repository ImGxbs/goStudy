import { describe, expect, it } from "vitest";

import {
  AMBIENT_FAMILIES,
  ambientColorsFor,
  ambientFamilyForPathname,
  ambientOpacityScale,
  applyGlassIntensityToTint,
  compositeOver,
  concentricRadius,
  contrastRatio,
  glassBevelDp,
  glassDispersionDp,
  glassScrimFloor,
  isGlassIntensity,
  mixHex,
  parseHex,
  resolveLensBudget,
  selectedCapsuleColor,
  type LensEntry,
} from "./glass-ambient-logic";

const WHITE = { r: 255, g: 255, b: 255 };
const WORST_BACKDROPS = ["#FFFFFF", "#FDE047", "#22D3EE", "#FBCFE8"];

describe("ambient family by area", () => {
  it("maps tabs and stack routes to their color family", () => {
    expect(ambientFamilyForPathname("/")).toBe("home");
    expect(ambientFamilyForPathname("/study")).toBe("study");
    expect(ambientFamilyForPathname("/practice")).toBe("practice");
    expect(ambientFamilyForPathname("/progress")).toBe("progress");
    expect(ambientFamilyForPathname("/settings")).toBe("settings");
    expect(ambientFamilyForPathname("/ai")).toBe("ai");
    expect(ambientFamilyForPathname("/profiles")).toBe("settings");
    expect(ambientFamilyForPathname("/unknown")).toBe("home");
  });

  it("every family has 4 stops in dark and light, same identity", () => {
    for (const family of AMBIENT_FAMILIES) {
      expect(ambientColorsFor(family, true)).toHaveLength(4);
      expect(ambientColorsFor(family, false)).toHaveLength(4);
      // Light stops are lighter than their dark counterparts.
      const darkLead = parseHex(ambientColorsFor(family, true)[0])!;
      const lightLead = parseHex(ambientColorsFor(family, false)[0])!;
      expect(lightLead.r + lightLead.g + lightLead.b).toBeGreaterThan(
        darkLead.r + darkLead.g + darkLead.b,
      );
    }
    // Families actually differ from each other.
    const leads = new Set(AMBIENT_FAMILIES.map((family) => ambientColorsFor(family, true)[0]));
    expect(leads.size).toBe(AMBIENT_FAMILIES.length);
  });

  it("calm ambient desaturates toward neutral and dims, hue survives", () => {
    const vivid = ambientColorsFor("practice", true);
    const calm = ambientColorsFor("practice", true, { calm: true });
    expect(calm).not.toEqual(vivid);
    expect(ambientOpacityScale(true)).toBeLessThan(ambientOpacityScale(false));
    expect(ambientOpacityScale(true)).toBeGreaterThan(0);
    // Still pink-led, not gray: red channel stays dominant.
    const lead = parseHex(calm[0])!;
    expect(lead.r).toBeGreaterThan(lead.g);
  });

  it("subject color leads the family without replacing it", () => {
    const stops = ambientColorsFor("study", true, { subjectColor: "#2563EB" });
    expect(stops[0]).toBe("#2563EB");
    expect(stops[1]).toBe(ambientColorsFor("study", true)[0]);
    expect(ambientColorsFor("study", true, { subjectColor: "nope" })).toEqual(
      ambientColorsFor("study", true),
    );
  });
});

describe("glass intensity (glass only, ambient untouched)", () => {
  it("validates stored values", () => {
    expect(isGlassIntensity("clear")).toBe(true);
    expect(isGlassIntensity("balanced")).toBe(true);
    expect(isGlassIntensity("opaque")).toBe(true);
    expect(isGlassIntensity("vivid")).toBe(false);
    expect(isGlassIntensity(null)).toBe(false);
  });

  it("balanced is identity; opaque goes near-opaque; clear lightens", () => {
    expect(applyGlassIntensityToTint("rgba(2,6,18,0.59)", "balanced", true)).toBe(
      "rgba(2,6,18,0.59)",
    );
    expect(applyGlassIntensityToTint("rgba(2,6,18,0.59)", "opaque", true)).toBe(
      "rgba(2,6,18,0.97)",
    );
    // Sheet tint 0.68 - 0.14 = 0.54 would drop white text to
    // 4.16:1 over white; Claro holds it at its AA alpha (QA
    // 2027-01-01: the flat 0.58 floor only covered the island).
    expect(applyGlassIntensityToTint("rgba(20,30,50,0.68)", "clear", true)).toBe(
      "rgba(20,30,50,0.605)",
    );
    // The blue Responder/prominent tint lightens only to its AA
    // alpha: 0.74 measured 3.73:1 over a white card underneath.
    expect(applyGlassIntensityToTint("rgba(0,90,210,0.88)", "clear", true)).toBe(
      "rgba(0,90,210,0.835)",
    );
    expect(applyGlassIntensityToTint("rgba(0,90,210,0.88)", "clear", false)).toBe(
      "rgba(0,90,210,0.835)",
    );
    // A tint already below AA over the worst backdrop at rest is
    // never made worse by Claro (outlined button, dark).
    expect(applyGlassIntensityToTint("rgba(26,36,56,0.62)", "clear", true)).toBe(
      "rgba(26,36,56,0.62)",
    );
  });

  it("highlight tints never become a white disc under a white icon", () => {
    // Regular-glass sheet-close circle in the dark theme.
    expect(applyGlassIntensityToTint("rgba(255,255,255,0.14)", "clear", true)).toBe(
      "rgba(255,255,255,0.14)",
    );
    expect(applyGlassIntensityToTint("rgba(255,255,255,0.14)", "opaque", true)).toBe(
      "rgba(255,255,255,0.32)",
    );
    // The same token in the light theme is a normal scrim.
    expect(applyGlassIntensityToTint("rgba(255,255,255,0.72)", "clear", false)).toBe(
      "rgba(255,255,255,0.62)",
    );
    expect(applyGlassIntensityToTint("rgba(255,255,255,0.72)", "opaque", false)).toBe(
      "rgba(255,255,255,0.97)",
    );
  });

  it("AA matrix: every functional tint stays AA in Claro over the worst backdrop", () => {
    const darkTints = [
      "rgba(2,6,18,0.59)", // island
      "rgba(20,30,50,0.68)", // sheet
      "rgba(0,90,210,0.88)", // Responder / prominent
      "rgba(40,54,80,0.82)", // tonal
    ];
    for (const tint of darkTints) {
      for (const dark of [true, false]) {
        const clear = applyGlassIntensityToTint(tint, "clear", dark);
        for (const backdrop of WORST_BACKDROPS) {
          const composited = compositeOver(clear, backdrop)!;
          expect(contrastRatio(WHITE, composited), `${tint} clear over ${backdrop}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    const ink = { r: 16, g: 36, b: 62 };
    for (const tint of ["rgba(248,250,253,0.72)", "rgba(248,250,253,0.74)"]) {
      const clear = applyGlassIntensityToTint(tint, "clear", false);
      const composited = compositeOver(clear, "#000000")!;
      expect(contrastRatio(ink, composited), `${tint} clear over black`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("clear never breaks the AA scrim floor", () => {
    // Island tint 0.59 - 0.14 would be 0.45; floor holds it at 0.52.
    expect(applyGlassIntensityToTint("rgba(2,6,18,0.59)", "clear", true)).toBe(
      `rgba(2,6,18,${glassScrimFloor(true)})`,
    );
    expect(applyGlassIntensityToTint("rgba(248,250,253,0.72)", "clear", false)).toBe(
      `rgba(248,250,253,${glassScrimFloor(false)})`,
    );
  });

  it("AA matrix: island tint at the clear floor keeps white labels AA", () => {
    const tint = applyGlassIntensityToTint("rgba(2,6,18,0.59)", "clear", true);
    for (const backdrop of WORST_BACKDROPS) {
      const composited = compositeOver(tint, backdrop)!;
      expect(contrastRatio(WHITE, composited)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("AA matrix: selected capsule tinted by family keeps white AA", () => {
    for (const family of AMBIENT_FAMILIES) {
      for (const dark of [true, false]) {
        const capsule = selectedCapsuleColor(family, dark);
        for (const backdrop of WORST_BACKDROPS) {
          const composited = compositeOver(capsule, backdrop)!;
          expect(contrastRatio(WHITE, composited)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe("lens budget (max 3 live; sheet evicts island/top bar)", () => {
  const entry = (id: string, role: LensEntry["role"], seq: number): LensEntry => ({
    id,
    role,
    seq,
  });

  it("fix B: while a sheet holds a slot only sheet + primary refract", () => {
    // Island, top bar and extras are totally out behind the
    // veil — even the island's usual top priority — so nothing
    // disputes the capture against the morphing/scrolling/
    // returning expanded sheet (white flash / flicker).
    const allowed = resolveLensBudget([
      entry("fab", "other", 0),
      entry("top", "topbar", 1),
      entry("sheet", "sheet", 2),
      entry("responder", "primary", 3),
      entry("island", "island", 4),
    ]);
    expect([...allowed].sort()).toEqual(["responder", "sheet"]);
  });

  it("fix B: stacked sheets + primary still respect the cap", () => {
    const allowed = resolveLensBudget([
      entry("island", "island", 0),
      entry("sheet-a", "sheet", 1),
      entry("sheet-b", "sheet", 2),
      entry("responder", "primary", 3),
    ]);
    expect(allowed.has("island")).toBe(false);
    expect(allowed.size).toBe(3);
  });

  it("stacked sheets guarantee the newest sheet + one primary", () => {
    // Registration order alone let the two older sheets and the
    // primary fill the budget, evicting the sheet on top.
    const allowed = resolveLensBudget([
      entry("island", "island", 0),
      entry("sheet-a", "sheet", 1),
      entry("sheet-b", "sheet", 2),
      entry("sheet-c", "sheet", 3),
      entry("responder", "primary", 4),
    ]);
    expect([...allowed].sort()).toEqual(["responder", "sheet-b", "sheet-c"]);
  });

  it("newest sheet + primary survive a tight budget; extra primaries yield to sheets", () => {
    const entries = [
      entry("sheet-a", "sheet", 1),
      entry("sheet-b", "sheet", 2),
      entry("sheet-c", "sheet", 3),
      entry("responder", "primary", 4),
      entry("fab-primary", "primary", 5),
    ];
    // max 2: exactly the guaranteed pair.
    expect([...resolveLensBudget(entries, 2)].sort()).toEqual(["responder", "sheet-c"]);
    // max 1: the top sheet wins over the primary.
    expect([...resolveLensBudget(entries, 1)]).toEqual(["sheet-c"]);
    // Default budget: next-newest sheet takes the third slot,
    // not the second primary.
    expect([...resolveLensBudget(entries)].sort()).toEqual(["responder", "sheet-b", "sheet-c"]);
  });

  it("without a sheet the top bar may take the third lens", () => {
    const allowed = resolveLensBudget([
      entry("island", "island", 0),
      entry("responder", "primary", 1),
      entry("top", "topbar", 2),
      entry("fab", "other", 3),
    ]);
    expect(allowed.has("top")).toBe(true);
    expect(allowed.has("fab")).toBe(false);
    expect(allowed.size).toBe(3);
  });

  it("ties break by registration order and the cap is hard", () => {
    const allowed = resolveLensBudget([
      entry("a", "other", 5),
      entry("b", "other", 1),
      entry("c", "other", 3),
      entry("d", "other", 2),
    ]);
    expect([...allowed].sort()).toEqual(["b", "c", "d"]);
  });
});

describe("geometry tokens", () => {
  it("concentric radius subtracts the inset, floored at 0", () => {
    expect(concentricRadius(34, 6)).toBe(28);
    expect(concentricRadius(12, 20)).toBe(0);
    expect(concentricRadius(999, 6)).toBe(993);
  });

  it("bevel is proportional to height, capped at 20dp", () => {
    expect(glassBevelDp(52)).toBeCloseTo(18.2);
    expect(glassBevelDp(40)).toBeCloseTo(14);
    expect(glassBevelDp(600)).toBe(20);
    expect(glassBevelDp(0)).toBe(0);
  });

  it("dispersion is contained", () => {
    expect(glassDispersionDp(1)).toBeCloseTo(1.4);
    expect(glassDispersionDp(1.35)).toBe(1.4);
    expect(glassDispersionDp(0)).toBe(0);
  });

  it("mixHex interpolates and guards input", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(mixHex("#000000", "nope", 0.5)).toBe("#000000");
  });
});
