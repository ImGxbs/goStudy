/**
 * Settings persistence (Stage 3): language, theme, font scale.
 *
 * Every change is written to BOTH stores:
 * - device-level `schema_meta` keys — local-only, never exported, so
 *   settings survive restarts even with no profile at all;
 * - the active profile's preferences (when one exists) — portable,
 *   included in .studyprofile export, last-writer-wins per key on merge.
 * On load, the active profile's preference wins per key; the device
 * copy is the fallback (see settings-logic.ts). No schema migration:
 * both tables already exist from Stage 2.
 */
import { nowIso, PREFERENCE_KEYS, type DatabaseDriver } from "@study-platform/core";
import { MetaRepository, META_KEYS, PreferencesRepository } from "@study-platform/db";

import { applyStoredSlice7Settings } from "../product/slice7-service";
import { useUiStore } from "../store/ui-store";
import { captureProfileToken, guardDriver, resolveProfileContext } from "./profile-guard";
import { getAppDatabase, getThisDeviceId } from "./profile-service";
import { resolveSettings, type AppSettings } from "./settings-logic";

export type { AppSettings } from "./settings-logic";

const DEVICE_META_KEYS: Record<keyof AppSettings, string> = {
  locale: META_KEYS.deviceLocale,
  themeId: META_KEYS.deviceThemeId,
  fontScale: META_KEYS.deviceFontScale,
  reduceMotion: META_KEYS.deviceReduceMotion,
  hapticsEnabled: META_KEYS.deviceHapticsEnabled,
  feedbackSoundEnabled: META_KEYS.deviceFeedbackSoundEnabled,
  lowEndMode: META_KEYS.deviceLowEndMode,
  wifiOnlyFills: META_KEYS.deviceWifiOnlyFills,
  glassIntensity: META_KEYS.deviceGlassIntensity,
};

const PREFERENCE_KEY_BY_SETTING: Record<keyof AppSettings, string> = {
  locale: PREFERENCE_KEYS.locale,
  themeId: PREFERENCE_KEYS.themeId,
  fontScale: PREFERENCE_KEYS.fontScale,
  reduceMotion: PREFERENCE_KEYS.reduceMotion,
  hapticsEnabled: PREFERENCE_KEYS.hapticsEnabled,
  feedbackSoundEnabled: PREFERENCE_KEYS.feedbackSoundEnabled,
  lowEndMode: PREFERENCE_KEYS.lowEndMode,
  wifiOnlyFills: PREFERENCE_KEYS.wifiOnlyFills,
  glassIntensity: PREFERENCE_KEYS.glassIntensity,
};

async function readStored(driver: DatabaseDriver): Promise<AppSettings> {
  const meta = new MetaRepository(driver);
  const [
    activeId,
    deviceLocale,
    deviceThemeId,
    deviceFontScale,
    deviceReduceMotion,
    deviceHaptics,
    deviceFeedbackSound,
    deviceLowEndMode,
    deviceWifiOnlyFills,
    deviceGlassIntensity,
  ] = await Promise.all([
    meta.get(META_KEYS.activeProfileId),
    meta.get(META_KEYS.deviceLocale),
    meta.get(META_KEYS.deviceThemeId),
    meta.get(META_KEYS.deviceFontScale),
    meta.get(META_KEYS.deviceReduceMotion),
    meta.get(META_KEYS.deviceHapticsEnabled),
    meta.get(META_KEYS.deviceFeedbackSoundEnabled),
    meta.get(META_KEYS.deviceLowEndMode),
    meta.get(META_KEYS.deviceWifiOnlyFills),
    meta.get(META_KEYS.deviceGlassIntensity),
  ]);
  const profilePrefs: Record<string, unknown> = {};
  if (activeId) {
    const prefs = await new PreferencesRepository(driver).listForProfile(activeId);
    for (const pref of prefs) profilePrefs[pref.key] = pref.value;
  }
  return resolveSettings(profilePrefs, {
    [PREFERENCE_KEYS.locale]: deviceLocale,
    [PREFERENCE_KEYS.themeId]: deviceThemeId,
    [PREFERENCE_KEYS.fontScale]: deviceFontScale,
    [PREFERENCE_KEYS.reduceMotion]: deviceReduceMotion,
    [PREFERENCE_KEYS.hapticsEnabled]: deviceHaptics,
    [PREFERENCE_KEYS.feedbackSoundEnabled]: deviceFeedbackSound,
    [PREFERENCE_KEYS.lowEndMode]: deviceLowEndMode,
    [PREFERENCE_KEYS.wifiOnlyFills]: deviceWifiOnlyFills,
    [PREFERENCE_KEYS.glassIntensity]: deviceGlassIntensity,
  });
}

/** Load effective settings from SQLite (profile wins, device fallback). */
export async function loadSettings(): Promise<AppSettings> {
  return readStored(await getAppDatabase());
}

/** Load stored settings and apply them to the UI store immediately. */
export async function applyStoredSettings(): Promise<AppSettings> {
  const settings = await loadSettings();
  useUiStore.getState().applySettings(settings);
  // Slice 7 accessibility presets ride their own portable
  // preference; apply alongside so startup/profile switch restores
  // leitura fácil / alto contraste / ler para mim / tempo extra.
  await applyStoredSlice7Settings().catch(() => undefined);
  return settings;
}

/** Persist changed settings to device meta and, if present, the active profile. */
export async function saveSettings(changes: Partial<AppSettings>): Promise<void> {
  // M1: capture at entry — the profile preference must land in the
  // profile that was active when the user changed the setting, or
  // abort as stale; never in a profile switched to mid-write.
  const token = captureProfileToken();
  const rawDriver = await getAppDatabase();
  const ctx = await resolveProfileContext(async () => rawDriver, token);
  const driver = ctx?.driver ?? guardDriver(rawDriver, token);
  // Device-level fallback is profile-independent; profile
  // preferences go through the guarded driver.
  const meta = new MetaRepository(rawDriver);
  const activeId = ctx?.profileId ?? null;
  const preferences = new PreferencesRepository(driver);
  const now = nowIso();
  for (const [setting, value] of Object.entries(changes) as [keyof AppSettings, unknown][]) {
    if (value === undefined) continue;
    await meta.set(DEVICE_META_KEYS[setting], String(value));
    if (activeId) {
      await preferences.set({
        profileId: activeId,
        key: PREFERENCE_KEY_BY_SETTING[setting],
        value,
        updatedAt: now,
        originDeviceId: getThisDeviceId() ?? "unknown-device",
      });
    }
  }
}
