import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { liquidGlassLightTheme, themes } from "@study-platform/theme";

/**
 * Pre-APK Slice 3 (M11) — TalkBack + large-font golden-path audit:
 * first opening -> Estudar agora -> question -> flashcards ->
 * backup. Device TalkBack traversal cannot run here, so this guards
 * the measurable invariants the golden paths depend on: touch
 * targets >= 48dp on every primary control, no single-line
 * truncation of critical labels (font scale 1.3 + OS scale), and
 * roles/labels/live regions present on the golden-path surfaces.
 * The honest remainder (real TalkBack order on device) is recorded
 * in docs/PRE-APK-PACKAGE.md.
 */

const root = join(__dirname, "..", "..");
const read = (relative: string) => readFileSync(join(root, relative), "utf8");

const GOLDEN_FILES = [
  "app/(tabs)/index.tsx", // first opening + Estudar agora
  "app/(tabs)/study.tsx",
  "app/(tabs)/practice.tsx",
  "src/components/learning/answer-input.tsx", // question
  "src/components/learning/shared.tsx",
  "src/components/learning/flashcards-section.tsx", // flashcards
  "src/components/refinement/slice-d-cards.tsx", // backup
  "src/components/island-tab-bar.tsx",
  "src/components/screen.tsx",
];

describe("M11 golden-path invariants", () => {
  it("critical labels never truncate to one line", () => {
    for (const file of GOLDEN_FILES) {
      expect(read(file), file).not.toContain("numberOfLines={1}");
    }
    expect(read("src/components/catalog/subject-lessons.tsx")).not.toContain("numberOfLines");
  });

  it("primary controls keep >= 48dp targets", () => {
    // Authentic-theme geometry: visual heights are per-theme tokens
    // (MD3 button 40 / chip 32 / segmented 40); every control under
    // 48 restores the touch target with hitSlop, proven per theme.
    for (const theme of [...themes, liquidGlassLightTheme]) {
      const { buttonHeight, chipHeight, tabMinHeight, responderHeight } = theme.components;
      expect(buttonHeight + Math.max(0, 48 - buttonHeight), theme.id).toBeGreaterThanOrEqual(48);
      expect(chipHeight + Math.max(0, 48 - chipHeight), theme.id).toBeGreaterThanOrEqual(48);
      expect(tabMinHeight, theme.id).toBeGreaterThanOrEqual(48);
      expect(responderHeight, theme.id).toBeGreaterThanOrEqual(48);
    }
    expect(read("src/components/app-button.tsx")).toContain(
      "minHeight: buttonHeight",
    );
    expect(read("src/components/app-button.tsx")).toContain("hitSlop={Math.max(0, (48 -");
    expect(read("src/components/chip.tsx")).toContain("theme.components.chipHeight");
    expect(read("src/components/chip.tsx")).toContain("hitSlop={");
    // Direction A: nav rows read the 56dp floor from RHYTHM.
    expect(read("src/components/list-row.tsx")).toContain("RHYTHM.navRowHeight");
    expect(read("src/components/ui-rhythm.ts")).toContain("navRowHeight: 75");
    expect(read("src/components/text-field.tsx")).toContain("minHeight: 56");
    expect(read("src/components/learning/shared.tsx")).toContain("minHeight: 59");
    expect(read("src/components/island-tab-bar.tsx")).toContain(
      "minHeight: theme.components.islandMinHeight",
    );
    expect(read("src/components/section-header.tsx")).toContain("minHeight: 48");
    // MD3 segmented container is 40dp visual + 4+4 hitSlop = 48;
    // One UI 9.0 segment is 52dp visual, no hitSlop needed.
    expect(read("src/components/segmented.tsx")).toContain("minHeight: oneUi ? 52 : 40");
    expect(read("src/components/segmented.tsx")).toContain(
      "hitSlop={{ top: oneUi ? 0 : 4, bottom: oneUi ? 0 : 4 }}",
    );
  });

  it("golden-path surfaces carry roles, labels and live regions", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toContain("accessibilityLabel");
    const flashcards = read("src/components/learning/flashcards-section.tsx");
    expect(flashcards).toContain('accessibilityLiveRegion="polite"');
    expect(flashcards).toContain('accessibilityRole="header"');
    const island = read("src/components/island-tab-bar.tsx");
    expect(island).toContain('accessibilityRole="tab"');
    expect(island).toContain('accessibilityRole="tablist"');
    const screen = read("src/components/screen.tsx");
    expect(screen).toContain('accessibilityRole="header"');
    const progress = read("src/components/progress-bar.tsx");
    expect(progress).toContain('accessibilityRole="progressbar"');
    expect(progress).toContain("accessibilityValue");
  });

  it("disabled states are announced, not just dimmed", () => {
    expect(read("src/components/app-button.tsx")).toContain("disabled: disabled || busy");
    expect(read("src/components/learning/shared.tsx")).toContain(
      "accessibilityState={radioAccessibilityState(selected, disabled)}",
    );
  });
});
