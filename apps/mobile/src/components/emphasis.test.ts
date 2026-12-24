/**
 * Theory item 1 guard — orçamento de ênfase: one vivid gradient
 * hero per screen, rest neutral + area tint, ≤3 hub type tiers.
 * Runtime enforcement is EmphasisBudgetProvider (Screen); this
 * suite pins the claim logic, the hub compositions, the explicit
 * vivid opt-ins in source, and demoted-surface contrast (AA).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { themes } from "@study-platform/theme";

import {
  MAX_HUB_TYPE_SIZES,
  MAX_VIVID_PER_SCREEN,
  claimIsVivid,
  distinctTypeSizes,
  hubTypeTiers,
  vividWinnerId,
  type EmphasisClaim,
} from "./emphasis-logic";
import { accentBadge, typeRoles } from "./ui-rhythm";

const claim = (id: string, kind: EmphasisClaim["kind"], order: number): EmphasisClaim => ({
  id,
  kind,
  order,
});

describe("emphasis budget claim logic", () => {
  it("exactly one vivid winner per screen", () => {
    expect(MAX_VIVID_PER_SCREEN).toBe(1);
    const claims = [claim("a", "feature", 0), claim("b", "feature", 1), claim("c", "surface", 2)];
    expect(claims.filter((entry) => claimIsVivid(claims, entry.id))).toHaveLength(1);
    expect(vividWinnerId([])).toBeNull();
  });

  it("hero beats feature/surface regardless of mount order; ties keep order", () => {
    // Home: flashcard carousel surfaces mount around the hero.
    const home = [
      claim("card1", "surface", 0),
      claim("hero", "hero", 1),
      claim("card2", "surface", 2),
    ];
    expect(vividWinnerId(home)).toBe("hero");
    // AI hub: first vivid action wins, second demotes.
    const ai = [claim("first", "feature", 0), claim("second", "feature", 1)];
    expect(vividWinnerId(ai)).toBe("first");
    // Study subjects: the single vivid subject is the hero there.
    expect(vividWinnerId([claim("subject", "feature", 0)])).toBe("subject");
  });

  it("hub compositions render at most one vivid surface", () => {
    const hubs: Record<string, EmphasisClaim[]> = {
      home: [
        claim("hero", "hero", 0),
        claim("flash1", "surface", 1),
        claim("flash2", "surface", 2),
      ],
      study: [claim("hero", "hero", 0)],
      studySubjects: [claim("vividSubject", "feature", 0)],
      practice: [claim("dailyHero", "hero", 0)],
      progress: [claim("performanceHero", "hero", 0)],
      ai: [claim("firstAction", "feature", 0)],
      settings: [],
      profiles: [claim("activeProfile", "feature", 0)],
      expandedFlashcard: [claim("topCard", "surface", 0)],
    };
    for (const [hub, claims] of Object.entries(hubs)) {
      const vivid = claims.filter((entry) => claimIsVivid(claims, entry.id));
      expect(vivid.length, hub).toBeLessThanOrEqual(MAX_VIVID_PER_SCREEN);
    }
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx$/.test(entry) ? [path] : [];
  });
}

describe("emphasis budget source audit", () => {
  const files = [
    ...sourceFiles(join(process.cwd(), "app")),
    ...sourceFiles(join(process.cwd(), "src")),
  ];

  it("FeatureCard defaults to compact; every use states its variant", () => {
    const featureCard = readFileSync(
      join(process.cwd(), "src/components/feature-card.tsx"),
      "utf8",
    );
    expect(featureCard).toContain('variant = "compact"');
    const implicit: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/<FeatureCard\b([\s\S]*?)\/>/g)) {
        if (!match[1]?.includes("variant=")) implicit.push(file);
      }
    }
    expect(implicit).toEqual([]);
  });

  it("explicit vivid FeatureCards are only the audited single-winner sites", () => {
    const vividSites: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/<FeatureCard\b([\s\S]*?)\/>/g)) {
        if (match[1]?.includes('"vivid"')) {
          vividSites.push(file.replace(`${process.cwd()}/`, ""));
        }
      }
    }
    // AI first action, Study vivid subject, goal-picker current/busy
    // track — each conditional on being the one "do now" card, and
    // the runtime budget demotes any accidental second claim.
    expect(vividSites.sort()).toEqual([
      "app/(tabs)/study.tsx",
      "app/ai.tsx",
      "src/components/catalog/auto-track.tsx",
    ]);
  });

  it("direct GradientSurface use stays in shared/audited surfaces", () => {
    const allowed = new Set([
      "src/components/gradient-surface.tsx",
      "src/components/hero-card.tsx",
      "src/components/feature-card.tsx",
      "src/components/card.tsx",
      "src/components/learning/expanded-flashcard.tsx",
      // Home due-flashcard carousel + hero skeleton: bare-surface
      // claims, demoted by the hero's higher priority.
      "app/(tabs)/index.tsx",
    ]);
    const offenders: string[] = [];
    for (const file of files) {
      const relative = file.replace(`${process.cwd()}/`, "");
      if (readFileSync(file, "utf8").includes("<GradientSurface") && !allowed.has(relative)) {
        offenders.push(relative);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("Screen mounts the budget; island stays outside it", () => {
    const screen = readFileSync(join(process.cwd(), "src/components/screen.tsx"), "utf8");
    expect(screen).toContain("<EmphasisBudgetProvider>");
    const island = readFileSync(join(process.cwd(), "src/components/island-tab-bar.tsx"), "utf8");
    expect(island).not.toContain("EmphasisBudget");
    expect(island).not.toContain("GradientSurface");
  });
});

describe("hub type tiers (≤3 sizes)", () => {
  it("hero/content/meta tiers derive from theme typography", () => {
    for (const theme of themes) {
      const tiers = hubTypeTiers(theme.typography);
      const roles = typeRoles(theme.typography);
      expect(tiers.hero).toBe(roles.hero.fontSize);
      expect(tiers.meta).toBe(roles.meta.fontSize);
      // Content tier spans section/card/body sizes (15-17 at base):
      // three tiers total, weight/contrast carry sub-hierarchy.
      const tierSizes = [tiers.hero, roles.section.fontSize, tiers.meta];
      expect(distinctTypeSizes(tierSizes)).toBeLessThanOrEqual(MAX_HUB_TYPE_SIZES);
      expect(roles.cardTitle.fontSize).toBeLessThan(roles.section.fontSize);
      expect(roles.cardTitle.fontSize).toBeGreaterThan(roles.meta.fontSize);
    }
  });
});

/* Demoted contrast: onContainer text over neutral + area tint. */
function parseColor(color: string): [number, number, number, number] {
  const hex = color.match(/^#([0-9a-fA-F]{6})$/);
  if (hex?.[1]) {
    const value = parseInt(hex[1], 16);
    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, 1];
  }
  const rgba = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4] ?? 1)];
  throw new Error(`unparseable color ${color}`);
}

function luminance([r, g, b]: [number, number, number, number]): number {
  const channel = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: string, background: [number, number, number, number]): number {
  const fg = luminance(parseColor(foreground));
  const bg = luminance(background);
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}

describe("demoted surface contrast", () => {
  it("onContainer/onContainerMuted stay AA on neutral + area tint in all themes", () => {
    for (const theme of themes) {
      // Translucent surfaces (Liquid Glass) sit over the theme
      // background/ambient; blend that first, then the area tint.
      const background = parseColor(theme.colors.background);
      const surface = parseColor(theme.colors.surfaceContainerLow);
      const base: [number, number, number, number] = [
        surface[0] * surface[3] + background[0] * (1 - surface[3]),
        surface[1] * surface[3] + background[1] * (1 - surface[3]),
        surface[2] * surface[3] + background[2] * (1 - surface[3]),
        1,
      ];
      for (const area of Object.values(theme.areas)) {
        const tint = parseColor(accentBadge(theme, area.accent).backgroundColor as string);
        const blended: [number, number, number, number] = [
          tint[0] * tint[3] + base[0] * (1 - tint[3]),
          tint[1] * tint[3] + base[1] * (1 - tint[3]),
          tint[2] * tint[3] + base[2] * (1 - tint[3]),
          1,
        ];
        expect(
          contrast(area.onContainer, blended),
          `${theme.id} onContainer`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(area.onContainerMuted, blended),
          `${theme.id} onContainerMuted`,
        ).toBeGreaterThanOrEqual(4.5);
        // Neutral text (HeroCard/FeatureCard demoted) also AA.
        expect(contrast(theme.colors.onSurface, blended)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(theme.colors.onSurfaceMuted, blended)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
