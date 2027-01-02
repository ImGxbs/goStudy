/**
 * Pure settings resolution (Stage 3), kept free of Expo/SQLite imports
 * so it is unit-testable like base64.ts. The settings service feeds it
 * raw stored values; this module decides what actually applies.
 *
 * Precedence per key: active profile preference (portable, exported in
 * .studyprofile) > device-level meta fallback (restart-safe with no
 * profile) > built-in default. Invalid stored values fall through to
 * the next level instead of breaking the UI.
 */
import { clampFontScale, DEFAULT_FONT_SCALE, PREFERENCE_KEYS } from "@study-platform/core";
import { DEFAULT_LOCALE, isSupportedLocale, type Locale } from "@study-platform/i18n";
import { DEFAULT_THEME } from "@study-platform/theme";

import { isGlassIntensity, type GlassIntensity } from "../components/glass-ambient-logic";
import { isLowEndMode, type LowEndMode } from "./device-profile-logic";

export type { GlassIntensity };

export interface AppSettings {
  locale: Locale;
  themeId: string;
  fontScale: number;
  /** R2.20: in-app reduced-motion opt-out (system setting still overrides). */
  reduceMotion: boolean;
  /** R2.20: tasteful haptics on primary/feedback actions. */
  hapticsEnabled: boolean;
  /** Sessão viva: optional feedback sound, off by default. */
  feedbackSoundEnabled: boolean;
  /** Slice 3 M9: low-end mode override (auto = detect weak device). */
  lowEndMode: LowEndMode;
  /** Slice 3 data saver: automatic network fills only on Wi-Fi. */
  wifiOnlyFills: boolean;
  /** Liquid Glass intensity: Claro/Equilibrado/Opaco, glass only. */
  glassIntensity: GlassIntensity;
}

export const DEFAULT_SETTINGS: AppSettings = {
  locale: DEFAULT_LOCALE,
  themeId: DEFAULT_THEME.id,
  fontScale: DEFAULT_FONT_SCALE,
  reduceMotion: false,
  hapticsEnabled: true,
  feedbackSoundEnabled: false,
  lowEndMode: "auto",
  wifiOnlyFills: false,
  glassIntensity: "balanced",
};

/** i18n label key per offered font scale option. */
export const FONT_SCALE_LABEL_KEYS: Record<string, string> = {
  "0.9": "settings.fontScaleSmall",
  "1": "settings.fontScaleDefault",
  "1.15": "settings.fontScaleLarge",
  "1.3": "settings.fontScaleExtraLarge",
};

function validLocale(value: unknown): Locale | null {
  return typeof value === "string" && isSupportedLocale(value) ? value : null;
}

function validThemeId(value: unknown): string | null {
  // Keep unknown ids (e.g. from a newer app version); getTheme falls
  // back to the default theme at render time without losing the value.
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

/** Booleans arrive as real booleans (profile prefs) or "true"/"false" (device meta). */
function validBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function validGlassIntensity(value: unknown): GlassIntensity | null {
  return isGlassIntensity(value) ? value : null;
}

function validLowEndMode(value: unknown): LowEndMode | null {
  return isLowEndMode(value) ? value : null;
}

function validFontScale(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) return null;
  return clampFontScale(parsed);
}

/**
 * @param profilePrefs preference values by PREFERENCE_KEYS key
 * @param deviceSettings device-level meta values (strings) by same key
 */
export function resolveSettings(
  profilePrefs: Readonly<Record<string, unknown>>,
  deviceSettings: Readonly<Record<string, unknown>>,
): AppSettings {
  return {
    locale:
      validLocale(profilePrefs[PREFERENCE_KEYS.locale]) ??
      validLocale(deviceSettings[PREFERENCE_KEYS.locale]) ??
      DEFAULT_SETTINGS.locale,
    themeId:
      validThemeId(profilePrefs[PREFERENCE_KEYS.themeId]) ??
      validThemeId(deviceSettings[PREFERENCE_KEYS.themeId]) ??
      DEFAULT_SETTINGS.themeId,
    fontScale:
      validFontScale(profilePrefs[PREFERENCE_KEYS.fontScale]) ??
      validFontScale(deviceSettings[PREFERENCE_KEYS.fontScale]) ??
      DEFAULT_SETTINGS.fontScale,
    reduceMotion:
      validBoolean(profilePrefs[PREFERENCE_KEYS.reduceMotion]) ??
      validBoolean(deviceSettings[PREFERENCE_KEYS.reduceMotion]) ??
      DEFAULT_SETTINGS.reduceMotion,
    hapticsEnabled:
      validBoolean(profilePrefs[PREFERENCE_KEYS.hapticsEnabled]) ??
      validBoolean(deviceSettings[PREFERENCE_KEYS.hapticsEnabled]) ??
      DEFAULT_SETTINGS.hapticsEnabled,
    feedbackSoundEnabled:
      validBoolean(profilePrefs[PREFERENCE_KEYS.feedbackSoundEnabled]) ??
      validBoolean(deviceSettings[PREFERENCE_KEYS.feedbackSoundEnabled]) ??
      DEFAULT_SETTINGS.feedbackSoundEnabled,
    lowEndMode:
      validLowEndMode(profilePrefs[PREFERENCE_KEYS.lowEndMode]) ??
      validLowEndMode(deviceSettings[PREFERENCE_KEYS.lowEndMode]) ??
      DEFAULT_SETTINGS.lowEndMode,
    wifiOnlyFills:
      validBoolean(profilePrefs[PREFERENCE_KEYS.wifiOnlyFills]) ??
      validBoolean(deviceSettings[PREFERENCE_KEYS.wifiOnlyFills]) ??
      DEFAULT_SETTINGS.wifiOnlyFills,
    glassIntensity:
      validGlassIntensity(profilePrefs[PREFERENCE_KEYS.glassIntensity]) ??
      validGlassIntensity(deviceSettings[PREFERENCE_KEYS.glassIntensity]) ??
      DEFAULT_SETTINGS.glassIntensity,
  };
}
