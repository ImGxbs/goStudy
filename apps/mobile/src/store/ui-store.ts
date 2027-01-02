import { create } from "zustand";

import { clampFontScale, DEFAULT_FONT_SCALE } from "@study-platform/core";
import { DEFAULT_LOCALE, type Locale } from "@study-platform/i18n";
import { DEFAULT_THEME } from "@study-platform/theme";

import type { GlassIntensity } from "../components/glass-ambient-logic";
import type { LowEndMode } from "../services/device-profile-logic";

export type { GlassIntensity };

/** Pinned footer chrome owned by one focused surface (see UiState). */
export interface QuestionChrome {
  pathname: string;
  hideHeader: boolean;
  footer: {
    label: string;
    busy: boolean;
    disabled: boolean;
    onPress: () => void;
    /** Setup summary bar: visible short action + selection texts. */
    actionLabel?: string;
    /** Summary action icon name; defaults to "play" (setup start). */
    actionIcon?: string;
    summaryTitle?: string;
    summarySubtitle?: string;
    testID?: string;
    /** Teia B+ peek: tapping the summary texts expands the sheet.
     * Absent everywhere else, so other bars render as before. */
    onSummaryPress?: () => void;
    summaryAccessibilityLabel?: string;
    summaryTestID?: string;
    /** Timer C+: quiet second action left of the primary pill
     * (Encerrar beside Pausar/Continuar). Primeira vitória B
     * reuses it without summary texts as the two-pill bar
     * (Explorar beside Ativar lembrete). Absent everywhere else,
     * so the Responder/setup bars render exactly as before. */
    secondary?: {
      label: string;
      actionLabel?: string;
      actionIcon?: string;
      testID?: string;
      disabled?: boolean;
      onPress: () => void;
    };
    /** Responder questão A+C+B exam bar: Anterior (secondary) ·
     * Próxima (primary pill) · Finalizar (tertiary), all pinned
     * above the island; navigation, never a gate. Absent
     * everywhere else, so other bars render exactly as before.
     * `label` is the full accessibility sentence, `actionLabel`
     * the short visible text (Anki lesson: never swap them). */
    tertiary?: {
      label: string;
      actionLabel?: string;
      actionIcon?: string;
      testID?: string;
      disabled?: boolean;
      onPress: () => void;
    };
    /** Full accessibility sentence for the primary pill when the
     * visible label is short (e.g. incomplete Responder). */
    accessibilityLabel?: string | undefined;
  } | null;
}

/**
 * Ephemeral UI state only (decision D3). SQLite is the data truth:
 * settings are restored into this store on launch/focus by the
 * settings service and persisted back on change (Stage 3).
 */
interface UiState {
  locale: Locale;
  themeId: string;
  fontScale: number;
  /** In-app motion opt-out (animation pass); system reduce-motion also applies. */
  reduceMotion: boolean;
  /** Tasteful haptics on primary/feedback actions (animation pass). */
  hapticsEnabled: boolean;
  /**
   * Sessão viva optional feedback sound: OFF by default, persisted.
   * Playback logic/earcons live in session/session-viva-logic; no
   * native audio module is bundled yet (Expo Go risk), so enabling
   * it today only records the preference — see the logic header.
   */
  feedbackSoundEnabled: boolean;
  /**
   * Sessão viva Now Bar: while a timed session (simulado/Desafie-se)
   * runs, the island morphs into a timer+progress+pause pill and
   * returns to the 4 tabs when this clears. Ephemeral only; the
   * pause callback belongs to the live session and is never
   * persisted.
   */
  nowBar: {
    label: string;
    detail: string;
    remainingSeconds: number | null;
    /** 0..1 session progress. */
    progress: number;
    paused: boolean;
    onTogglePause: () => void;
  } | null;
  /**
   * Slice 1 question chrome: while a practice session runs, the
   * Screen shell hides its own title/subtitle (the session header
   * is the single header) and pins the Responder pill fixed above
   * the island. Setup B (2026-12-28) reuses the same pinned slot
   * for its summary bar (selection + recipe + Começar) with the
   * header kept. Scoped by pathname AND owner focus: kept-alive
   * tabs stay mounted (freezeOnBlur), so pathname alone let the
   * setup summary bar leak onto other screens (Gabriel,
   * 2026-12-28). Owners apply it only while focused and clear it
   * on blur/unmount; the root layout clears any chrome whose
   * pathname no longer matches as a backstop.
   * Ephemeral only; the press callback belongs to the live owner.
   */
  questionChrome: QuestionChrome | null;
  /** Measured island height (tabs or Now Bar) for scroll padding only. */
  islandHeight: number;
  /** Slice 3 M9: low-end override (auto/on/off), persisted setting. */
  lowEndMode: LowEndMode;
  /** Slice 3 M9: detected weak device; null until the device read lands. */
  deviceWeak: boolean | null;
  /** Slice 3 data saver: automatic fills only on Wi-Fi, persisted. */
  wifiOnlyFills: boolean;
  /** Liquid Glass intensity (Claro/Equilibrado/Opaco), persisted. */
  glassIntensity: GlassIntensity;
  /** Slice 7 accessibility presets (persisted in slice7Settings). */
  easyReading: boolean;
  highContrast: boolean;
  readForMe: boolean;
  extraTimePercent: number;
  /**
   * Hub <-> section exit phase (smooth-transition pass): set while
   * the outgoing section dims/slides away, cleared in the same batch
   * that swaps the section param so the incoming settle overlaps it.
   * Ephemeral presentation state only, never persisted.
   */
  sectionExit: { pathname: string; direction: 1 | -1; nonce: number } | null;
  /**
   * R2.4 total focus mode: hides the island menu/badges behind a
   * distraction-free overlay. Ephemeral only — exiting restores the
   * exact previous UI; never persisted, never traps the user.
   */
  focusMode: boolean;
  setFocusMode: (focusMode: boolean) => void;
  setLocale: (locale: Locale) => void;
  setThemeId: (themeId: string) => void;
  setFontScale: (fontScale: number) => void;
  setReduceMotion: (reduceMotion: boolean) => void;
  setHapticsEnabled: (hapticsEnabled: boolean) => void;
  setFeedbackSoundEnabled: (feedbackSoundEnabled: boolean) => void;
  setNowBar: (nowBar: UiState["nowBar"]) => void;
  setQuestionChrome: (questionChrome: UiState["questionChrome"]) => void;
  setIslandHeight: (islandHeight: number) => void;
  setLowEndMode: (lowEndMode: LowEndMode) => void;
  setDeviceWeak: (deviceWeak: boolean | null) => void;
  setWifiOnlyFills: (wifiOnlyFills: boolean) => void;
  setGlassIntensity: (glassIntensity: GlassIntensity) => void;
  applyAccessibility: (accessibility: {
    easyReading: boolean;
    highContrast: boolean;
    readForMe: boolean;
    extraTimePercent: number;
  }) => void;
  setSectionExit: (sectionExit: UiState["sectionExit"]) => void;
  applySettings: (settings: {
    locale: Locale;
    themeId: string;
    fontScale: number;
    reduceMotion: boolean;
    hapticsEnabled: boolean;
    feedbackSoundEnabled: boolean;
    lowEndMode: LowEndMode;
    wifiOnlyFills: boolean;
    glassIntensity: GlassIntensity;
  }) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  locale: DEFAULT_LOCALE,
  themeId: DEFAULT_THEME.id,
  fontScale: DEFAULT_FONT_SCALE,
  reduceMotion: false,
  hapticsEnabled: true,
  feedbackSoundEnabled: false,
  nowBar: null,
  questionChrome: null,
  islandHeight: 60,
  lowEndMode: "auto",
  deviceWeak: null,
  wifiOnlyFills: false,
  glassIntensity: "balanced",
  easyReading: false,
  highContrast: false,
  readForMe: false,
  extraTimePercent: 0,
  sectionExit: null,
  focusMode: false,
  setFocusMode: (focusMode) => set({ focusMode }),
  setLocale: (locale) => set({ locale }),
  setThemeId: (themeId) => set({ themeId }),
  setFontScale: (fontScale) => set({ fontScale: clampFontScale(fontScale) }),
  setReduceMotion: (reduceMotion) => set({ reduceMotion }),
  setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
  setFeedbackSoundEnabled: (feedbackSoundEnabled) => set({ feedbackSoundEnabled }),
  setNowBar: (nowBar) => set({ nowBar }),
  setQuestionChrome: (questionChrome) => set({ questionChrome }),
  setIslandHeight: (islandHeight) =>
    set((state) => (Math.abs(state.islandHeight - islandHeight) < 1 ? state : { islandHeight })),
  setLowEndMode: (lowEndMode) => set({ lowEndMode }),
  setDeviceWeak: (deviceWeak) => set({ deviceWeak }),
  setWifiOnlyFills: (wifiOnlyFills) => set({ wifiOnlyFills }),
  setGlassIntensity: (glassIntensity) => set({ glassIntensity }),
  applyAccessibility: (accessibility) => set({ ...accessibility }),
  setSectionExit: (sectionExit) => set({ sectionExit }),
  applySettings: (settings) =>
    set({
      locale: settings.locale,
      themeId: settings.themeId,
      fontScale: clampFontScale(settings.fontScale),
      // R2.20 persisted toggles. The system reduced-motion setting
      // still overrides in useReducedMotion (OR semantics).
      reduceMotion: settings.reduceMotion,
      hapticsEnabled: settings.hapticsEnabled,
      feedbackSoundEnabled: settings.feedbackSoundEnabled,
      lowEndMode: settings.lowEndMode,
      wifiOnlyFills: settings.wifiOnlyFills,
      glassIntensity: settings.glassIntensity,
    }),
}));
