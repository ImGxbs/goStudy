import { describe, expect, it } from "vitest";

import {
  clampFontScale,
  DEFAULT_FONT_SCALE,
  FONT_SCALE_OPTIONS,
  isUuidv7,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  nearestFontScale,
  normalizeMathGlyphs,
  normalizeSearchText,
  parseLessonUrl,
  PREFERENCE_KEYS,
  ProfileSchema,
  uuidv7,
  uuidv7TimestampMs,
} from "../src/index";

describe("uuidv7", () => {
  it("generates valid, time-ordered UUIDv7 values", () => {
    const a = uuidv7(1_700_000_000_000, new Uint8Array(10).fill(1));
    const b = uuidv7(1_700_000_001_000, new Uint8Array(10).fill(2));
    expect(isUuidv7(a)).toBe(true);
    expect(isUuidv7(b)).toBe(true);
    expect(a < b).toBe(true);
    expect(uuidv7TimestampMs(a)).toBe(1_700_000_000_000);
  });

  it("is unique across random draws in the same millisecond", () => {
    const ids = new Set(Array.from({ length: 500 }, () => uuidv7()));
    expect(ids.size).toBe(500);
  });
});

describe("schemas", () => {
  it("rejects an empty display name", () => {
    const result = ProfileSchema.safeParse({
      id: uuidv7(),
      displayName: "  ",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      originDeviceId: uuidv7(),
    });
    expect(result.success).toBe(false);
  });
});

describe("font scale settings (Stage 3)", () => {
  it("exposes the fontScale preference key alongside locale/themeId", () => {
    expect(PREFERENCE_KEYS).toEqual({
      locale: "locale",
      themeId: "themeId",
      aiProvider: "aiProvider",
      aiModelGemini: "aiModelGemini",
      aiModelOpenRouter: "aiModelOpenRouter",
      fontScale: "fontScale",
      // Stage 7 planning preferences.
      pomodoroFocusMinutes: "pomodoroFocusMinutes",
      pomodoroBreakMinutes: "pomodoroBreakMinutes",
      pomodoroLongBreakMinutes: "pomodoroLongBreakMinutes",
      pomodoroCycles: "pomodoroCycles",
      remindersEnabled: "remindersEnabled",
      // Refinement 1 portable preferences.
      studyGoal: "studyGoal",
      moduleMasteryOverrides: "moduleMasteryOverrides",
      placementResults: "placementResults",
      reverseSchedule: "reverseSchedule",
      // Refinement 2 R2.20 motion/haptics toggles.
      reduceMotion: "reduceMotion",
      hapticsEnabled: "hapticsEnabled",
      feedbackSoundEnabled: "feedbackSoundEnabled",
      // Refinement 2 Slice B (R2.1/R2.15) portable preferences.
      enemMocks: "enemMocks",
      sisuSimulations: "sisuSimulations",
      matchBestTimes: "matchBestTimes",
      // Refinement 2 Slice C (R2.2/R2.3/R2.9/R2.11) preferences.
      lessonWatchProgress: "lessonWatchProgress",
      readAloudRate: "readAloudRate",
      onboardingState: "onboardingState",
      dailyGoal: "dailyGoal",
      dailyGoalCelebrated: "dailyGoalCelebrated",
      // Refinement 2 Slice D (R2.17) scheduling preference.
      scheduling: "scheduling",
      // Pre-APK Slice 3 low-end override + Wi-Fi-only fills.
      lowEndMode: "lowEndMode",
      wifiOnlyFills: "wifiOnlyFills",
      // Pre-APK Slice 5 retention settings.
      retentionSettings: "retentionSettings",
      // Pre-APK Slice 7 product settings.
      slice7Settings: "slice7Settings",
      // Pre-APK Slice 9 big-bets settings.
      slice9Settings: "slice9Settings",
      knowledgeWebState: "knowledgeWebState",
      // Liquid Glass ambient (2027-01-01) glass intensity, plus
      // the repetition-fix exposure registry and search recents
      // (pin was stale for the last two before this QA).
      glassIntensity: "glassIntensity",
      questionExposureState: "questionExposureState",
      searchRecents: "searchRecents",
    });
  });

  it("accepts every offered option unchanged", () => {
    for (const option of FONT_SCALE_OPTIONS) expect(clampFontScale(option)).toBe(option);
  });

  it("clamps out-of-range numbers to the supported range", () => {
    expect(clampFontScale(0.5)).toBe(MIN_FONT_SCALE);
    expect(clampFontScale(2)).toBe(MAX_FONT_SCALE);
    expect(clampFontScale(1.07)).toBe(1.07);
  });

  it("parses numeric strings from device meta storage", () => {
    expect(clampFontScale("1.15")).toBe(1.15);
    expect(clampFontScale("9")).toBe(MAX_FONT_SCALE);
  });

  it("falls back to the default for untrusted values", () => {
    for (const bad of [undefined, null, "", "big", Number.NaN, Number.POSITIVE_INFINITY, {}, []]) {
      expect(clampFontScale(bad)).toBe(DEFAULT_FONT_SCALE);
    }
  });

  it("finds the nearest offered option for selection display", () => {
    expect(nearestFontScale(1)).toBe(1);
    expect(nearestFontScale(1.07)).toBe(1);
    expect(nearestFontScale(1.08)).toBe(1.15);
    expect(nearestFontScale(0.5)).toBe(0.9);
    expect(nearestFontScale(2)).toBe(1.3);
  });
});

describe("normalizeSearchText", () => {
  it("removes diacritics and case", () => {
    expect(normalizeSearchText("Matemática")).toBe("matematica");
    expect(normalizeSearchText("  Função   Quadrática! ")).toBe("funcao quadratica");
    expect(normalizeSearchText("História do Brasil")).toBe("historia do brasil");
  });
});

describe("normalizeMathGlyphs", () => {
  it("folds Indic digits and math alphanumerics, keeps prose/ordinals", () => {
    // COTIL 2018 alternatives as stored in the official bank.
    expect(normalizeMathGlyphs("√ହ\nହ")).toBe("√5\n5");
    expect(normalizeMathGlyphs("ଶ√ହ\nହ")).toBe("2√5\n5");
    expect(normalizeMathGlyphs("√ହ\nଵ଴")).toBe("√5\n10");
    expect(normalizeMathGlyphs("𝑥ସ + 𝑐𝑚ଶ")).toBe("x4 + cm2");
    expect(normalizeMathGlyphs("⁵⁄₅ e ½")).toBe("5/5 e 1/2");
    expect(normalizeMathGlyphs("1ª fase, 2º ano, Matemática")).toBe("1ª fase, 2º ano, Matemática");
  });
});

describe("parseLessonUrl", () => {
  it("parses YouTube watch/shorts/short links without any API key", () => {
    expect(parseLessonUrl("https://www.youtube.com/watch?v=abc123XYZ_-&t=10")).toEqual({
      provider: "youtube",
      providerRef: "abc123XYZ_-",
      thumbnailUrl: "https://i.ytimg.com/vi/abc123XYZ_-/hqdefault.jpg",
    });
    expect(parseLessonUrl("https://youtu.be/abc123XYZ_-")?.providerRef).toBe("abc123XYZ_-");
    expect(parseLessonUrl("https://www.youtube.com/shorts/abc123XYZ_-")?.provider).toBe("youtube");
  });

  it("keeps other links manual and rejects non-http", () => {
    expect(parseLessonUrl("https://example.com/aula")?.provider).toBe("manual");
    expect(parseLessonUrl("javascript:alert(1)")).toBeNull();
    expect(parseLessonUrl("not a url")).toBeNull();
  });
});
