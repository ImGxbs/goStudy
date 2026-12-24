/**
 * Direction A "Cor e ritmo" guards: spacing hierarchy, typographic
 * roles, accent tinting, subtitle-XOR-meta, the one-line question
 * meta, static skeleton geometry, and the icon registry rule that
 * one glyph never carries two meanings.
 */
import { describe, expect, it } from "vitest";

import { getTheme, themes } from "@study-platform/theme";

import { ICON_REGISTRY, ICON_SIZES, registryIcon } from "./icon-registry";
import {
  RHYTHM,
  SKELETON_GEOMETRY,
  accentBadge,
  compactCardLine,
  difficultyDotColor,
  metaLineText,
  tintColor,
  typeRoles,
} from "./ui-rhythm";

describe("spacing hierarchy", () => {
  it("print geometry: margin 25, card 16, hero 18, row 75, island 60", () => {
    expect(RHYTHM.screenMargin).toBe(25);
    expect(RHYTHM.cardPadding).toBe(16);
    expect(RHYTHM.heroPadding).toBe(18);
    expect(RHYTHM.sectionGap).toBe(24);
    expect(RHYTHM.headerGap).toBe(12);
    expect(RHYTHM.navRowHeight).toBe(75);
    expect(RHYTHM.tileSize).toBe(42);
    expect(RHYTHM.islandHeight).toBe(60);
    expect(RHYTHM.islandMargin).toBe(25);
    expect(RHYTHM.islandInset).toBe(5);
  });

  it("matches the shared spacing tokens of every theme", () => {
    for (const theme of themes) {
      expect(RHYTHM.cardPadding).toBe(theme.spacing.md);
      expect(RHYTHM.heroPadding).toBeLessThanOrEqual(theme.spacing.lg);
      expect(RHYTHM.sectionGap).toBe(theme.spacing.lg);
    }
  });
});

describe("typographic roles", () => {
  it("print type roles at default scale: hero 21, section 18, card 17, meta 13, stat 23", () => {
    const roles = typeRoles(getTheme("initial-dark").typography);
    expect(roles.hero).toMatchObject({ fontSize: 21, fontWeight: "800" });
    expect(roles.section).toMatchObject({ fontSize: 18, fontWeight: "800" });
    expect(roles.cardTitle).toMatchObject({ fontSize: 17, fontWeight: "700" });
    expect(roles.meta).toMatchObject({ fontSize: 13, fontWeight: "600" });
    expect(roles.statValue).toMatchObject({ fontSize: 23, fontWeight: "800" });
  });

  it("roles keep their order in every theme (section > card > meta)", () => {
    for (const theme of themes) {
      const roles = typeRoles(theme.typography);
      expect(roles.section.fontSize).toBeGreaterThan(roles.cardTitle.fontSize);
      expect(roles.cardTitle.fontSize).toBeGreaterThan(roles.meta.fontSize);
      expect(roles.statValue.fontSize).toBeGreaterThan(roles.section.fontSize);
    }
  });
});

describe("accent tint (no gradient, budget intact)", () => {
  it("tints hex, short hex and rgb colors; passes unknowns through", () => {
    expect(tintColor("#7DD3FC", 0.18)).toBe("rgba(125,211,252,0.18)");
    expect(tintColor("#abc", 0.5)).toBe("rgba(170,187,204,0.5)");
    expect(tintColor("rgba(37,99,235,0.58)", 0.2)).toBe("rgba(37,99,235,0.2)");
    expect(tintColor("transparent", 0.2)).toBe("transparent");
    expect(tintColor("#7DD3FC", 2)).toBe("rgba(125,211,252,1)");
  });

  it("dynamic native colors pass through without string parsing (device crash 2026-12-24)", () => {
    // PlatformColor/DynamicColorIOS are opaque objects at runtime.
    const dynamic = { platformColor: ["@android:color/system_accent1_200"] } as never;
    expect(tintColor(dynamic, 0.18)).toBe(dynamic);
    const theme = getTheme("initial-dark");
    const badge = accentBadge(theme, dynamic);
    expect(badge.borderColor).toBe(dynamic);
    expect(badge.backgroundColor).toBe(theme.colors.badgeSurface);
  });

  it("badge wash + hairline derive from the area accent in all themes", () => {
    for (const theme of themes) {
      for (const area of Object.values(theme.areas)) {
        const badge = accentBadge(theme, area.accent);
        expect(badge.backgroundColor).toContain("rgba(");
        expect(badge.borderColor).toContain("rgba(");
        expect(badge.backgroundColor).not.toBe(badge.borderColor);
      }
    }
  });
});

describe("subtitle XOR meta", () => {
  it("live meta wins, subtitle alone still shows, neither is empty", () => {
    expect(compactCardLine("Genérico", "3 vencidos")).toBe("3 vencidos");
    expect(compactCardLine("Descritivo", undefined)).toBe("Descritivo");
    expect(compactCardLine(undefined, "12 questões")).toBe("12 questões");
    expect(compactCardLine(undefined, undefined)).toBeUndefined();
  });
});

describe("question meta caption line", () => {
  it("joins parts with · and drops blanks/duplicates", () => {
    expect(metaLineText(["Matemática", "Funções", "COTIL 2018"])).toBe(
      "Matemática · Funções · COTIL 2018",
    );
    expect(metaLineText(["Matemática", null, "Matemática", "  ", undefined])).toBe("Matemática");
    expect(metaLineText([])).toBe("");
  });

  it("difficulty dot uses semantic colors, never the area accent", () => {
    const theme = getTheme("initial-dark");
    expect(difficultyDotColor(theme, "easy")).toBe(theme.colors.success);
    expect(difficultyDotColor(theme, "medium")).toBe(theme.colors.warning);
    expect(difficultyDotColor(theme, "hard")).toBe(theme.colors.error);
  });
});

describe("static skeleton geometry", () => {
  it("matches the real surfaces it stands in for", () => {
    expect(SKELETON_GEOMETRY.heroHeight).toBe(184);
    expect(SKELETON_GEOMETRY.compactCardHeight).toBe(128);
    expect(SKELETON_GEOMETRY.navRowHeight).toBe(RHYTHM.navRowHeight);
  });
});

describe("icon registry", () => {
  it("sizes are exactly 18/22/28", () => {
    expect(ICON_SIZES).toEqual({ meta: 18, row: 22, feature: 28 });
  });

  it("no glyph carries two meanings (outline or filled)", () => {
    const seen = new Map<string, string>();
    for (const [meaning, entry] of Object.entries(ICON_REGISTRY)) {
      for (const glyph of [entry.outline, "filled" in entry ? entry.filled : undefined]) {
        if (!glyph) continue;
        expect(seen.get(glyph), `${glyph} reused for ${meaning}`).toBeUndefined();
        seen.set(glyph, meaning);
      }
    }
  });

  it("outline is the default; filled only resolves for active", () => {
    expect(registryIcon("flashcards")).toBe("cards-outline");
    expect(registryIcon("flashcards", true)).toBe("cards");
    expect(registryIcon("back", true)).toBe("arrow-left");
    expect(registryIcon("success", true)).toBe("check-circle");
  });
});
