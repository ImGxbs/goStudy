/**
 * Design tokens and themes.
 *
 * A theme is a complete token set plus metadata. Themes change
 * appearance only — never hierarchy, navigation, or behavior
 * (see docs/THEMING.md). Adding a theme (Stage 10) means adding a
 * token set here; screens do not change.
 */

export interface ColorTokens {
  background: string;
  surface: string;
  surfaceElevated: string;
  onSurface: string;
  onSurfaceMuted: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondary: string;
  onSecondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  success: string;
  successContainer: string;
  onSuccessContainer: string;
  warning: string;
  warningContainer: string;
  onWarningContainer: string;
  error: string;
  errorContainer: string;
  onErrorContainer: string;
  surfaceVariant: string;
  onSurfaceVariant: string;
  outline: string;
  divider: string;
  /** Translucent white tile used for icons over vivid gradients. */
  glassSurface: string;
  glassBorder: string;
  onGlass: string;
  /** White pill call-to-action shown over colorful hero cards. */
  ctaSurface: string;
  onCtaSurface: string;
  /** Floating island navigation surface and vivid selected segment. */
  islandSurface: string;
  islandBorder: string;
  islandSelected: string;
  onIslandSelected: string;
  /** Translucent badge surface shown over colorful hero cards. */
  badgeSurface: string;
  onBadgeSurface: string;
  /* MD3 surface-container tonal ladder (lowest..highest) + dim/bright.
     Every theme provides the full ladder so components can pick a
     tonal tier instead of inventing grays; Liquid Glass tiers are
     translucent rgba so the ambient background shows through. */
  surfaceDim: string;
  surfaceBright: string;
  surfaceContainerLowest: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;
  outlineVariant: string;
  tertiary: string;
  onTertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;
  onError: string;
  inverseSurface: string;
  inverseOnSurface: string;
  inversePrimary: string;
  scrim: string;
  shadow: string;
  onBackground: string;
  surfaceTint: string;
  primaryFixed: string;
  primaryFixedDim: string;
  onPrimaryFixed: string;
  onPrimaryFixedVariant: string;
  secondaryFixed: string;
  secondaryFixedDim: string;
  onSecondaryFixed: string;
  onSecondaryFixedVariant: string;
  tertiaryFixed: string;
  tertiaryFixedDim: string;
  onTertiaryFixed: string;
  onTertiaryFixedVariant: string;
  /** MD3 state layers: hover 8%, focus/pressed 10% overlays. */
  stateHover: string;
  stateFocus: string;
  statePressed: string;
  /** Specular top-edge highlight (Liquid Glass light catch). */
  specular: string;
  /* Semantic component surfaces: filled / tonal / outlined buttons
     and chips resolve per theme (MD3 filled=primary, tonal=
     secondaryContainer, outlined=transparent+outline; Liquid Glass
     = tinted/translucent glass; goStudy = vivid island violet). */
  filledButton: string;
  onFilledButton: string;
  tonalButton: string;
  onTonalButton: string;
  outlinedButtonSurface: string;
  onOutlinedButton: string;
  outlinedButtonBorder: string;
  chipSurface: string;
  onChipSurface: string;
  chipBorder: string;
  chipSelectedSurface: string;
  onChipSelectedSurface: string;
  /** Drawer/sheet shell. Liquid Glass regular variant: larger
      text-heavy functional surfaces are more opaque than the
      island so content behind never fights the sheet's own text
      (Apple: larger elements more opaque, regular not clear). */
  sheetSurface: string;
}

export type MaterialTypeRole =
  | "displayLarge"
  | "displayMedium"
  | "displaySmall"
  | "headlineLarge"
  | "headlineMedium"
  | "headlineSmall"
  | "titleLarge"
  | "titleMedium"
  | "titleSmall"
  | "bodyLarge"
  | "bodyMedium"
  | "bodySmall"
  | "labelLarge"
  | "labelMedium"
  | "labelSmall";
export interface TypeStyleToken {
  fontSize: number;
  lineHeight: number;
  fontWeight: "400" | "500" | "600" | "700";
  letterSpacing: number;
}
export type MaterialTypeScale = Record<MaterialTypeRole, TypeStyleToken>;

export interface TypographyTokens {
  fontFamily: string;
  display: number;
  title: number;
  heading: number;
  body: number;
  label: number;
  caption: number;
  /** MD3 headlineMedium tier between title and heading. */
  headline: number;
  /**
   * Reading scale for question content (2026-12-22 fix): stems are
   * long-form reading, never display/title type. Derived from body
   * in completeTypography so every theme lands in the same
   * comfortable band: stem 16-18, alternative 15-17, base text
   * (texto-base/quote) one step below the stem, meta chips small.
   */
  questionStem: number;
  questionAlternative: number;
  questionBaseText: number;
  questionMeta: number;
  /** Line-height multiplier for stem/alternative/base text (~1.45). */
  readingLineHeightMultiplier: number;
  letterSpacingDisplay: number;
  letterSpacingTitle: number;
  letterSpacingBody: number;
  letterSpacingLabel: number;
  lineHeightMultiplier: number;
  /**
   * Heaviest weight this theme speaks in. One UI 9.0 caps at 700
   * (600/700 hierarchy, never the print 800); the text component
   * clamps heavier literal weights to this cap so ~300 call sites
   * do not each need a theme branch. Default 800 = unchanged.
   */
  maxFontWeight: number;
  /** M3 Expressive: 15 baseline + 15 emphasized roles. Other themes
      receive a derived scale; only Material carries official values. */
  scale: MaterialTypeScale;
  emphasizedScale: MaterialTypeScale;
}

export interface ShapeTokens {
  /** MD3 shape scale: extraSmall 4, small 8, medium 12, large 16,
      extraLarge 28, full. Other themes carry their own scale. */
  extraSmall: number;
  small: number;
  medium: number;
  large: number;
  extraLarge: number;
  largeIncreased: number;
  extraLargeIncreased: number;
  extraExtraLarge: number;
  /** M3 Expressive corner scale also names none=0. */
  none: number;
  full: number;
  /* Semantic radii: components consume these so each theme's
     geometry is authentic (MD3 card=large 16 / chip=small 8,
     One UI squircle card 30, Liquid Glass card 34, minimalist
     flat 12) without screens branching on theme id. */
  card: number;
  hero: number;
  chip: number;
  button: number;
  island: number;
  tile: number;
}

export interface SpacingTokens {
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  xxl: number;
}

export interface ElevationTokens {
  /** MD3 elevation levels 0-5 (dp): 0, 1, 3, 6, 8, 12. */
  level0: number;
  level1: number;
  level2: number;
  level3: number;
  level4: number;
  level5: number;
}

export type CubicBezier = readonly [number, number, number, number];

export interface SpringTokens {
  damping: number;
  stiffness: number;
  mass: number;
}

/**
 * Motion system (animation pass). Bases, researched from the
 * systems Gabriel asked to adopt:
 * - Samsung One UI: motion shows depth/spatial structure; basic
 *   path interpolator cubic-bezier(0.22, 0.25, 0, 1) — accelerate
 *   fast, settle gently; minimum ~100ms; instant touch response;
 *   transitions are never interrupted by the next touch.
 * - Material Design 3: emphasized easing cubic-bezier(0.2, 0, 0, 1),
 *   decelerate entering / accelerate leaving, duration scale
 *   short 50-200ms / medium 250-400ms / long 450-600ms, stagger
 *   cascades of 30-60ms, spring physics (M3 Expressive).
 * - Duolingo: tactile press (depth collapses, element shifts down),
 *   springy bounce back, instant celebratory right / gentle wrong
 *   feedback — motion as reward, never punishment.
 */
/** Theory item 10: motion is named by intent, never by raw numbers. */
export type MotionIntentName =
  | "press"
  | "selection"
  | "card"
  | "celebration"
  | "feedback"
  | "shake"
  | "flip"
  | "entrance"
  | "transition"
  | "sheet"
  | "ambient";

/**
 * Frequency rule (delight fatigue): what the student sees dozens of
 * times a session stays subtle; expressive motion is reserved for
 * rare moments, or it stops reading as a reward.
 */
export type MotionFrequency = "repeated" | "occasional" | "rare";

/** What an animation becomes under reduced motion (never just "off"
 * when the motion carried meaning — the meaning moves to a static
 * signifier: border, seal, crossfade). */
export type ReducedMotionVariant =
  "opacity-only" | "crossfade" | "fade" | "static-seal" | "static-border" | "static";

/** The whole haptic palette: exactly four tokens, no error buzz. */
export type HapticToken = "tap" | "select" | "success" | "warning";

export interface MotionIntentTokens {
  durationMs: number;
  curve: "oneUi" | "emphasized" | "decelerate" | "accelerate" | "standard" | "sheet" | "flip";
  spring: "press" | "pop" | "gentle" | "celebration";
  frequency: MotionFrequency;
  /** Largest scale deviation from 1 (squash/bounce budget). */
  maxScaleDeviation: number;
  reducedVariant: ReducedMotionVariant;
  haptic: HapticToken | null;
}

export interface MotionTokens {
  /** Legacy quick aliases, kept for existing call sites. */
  fastMs: number;
  normalMs: number;
  slowMs: number;
  duration: {
    /** Touch response floor (One UI minimum ~100ms). */
    instantMs: number;
    shortMs: number;
    mediumMs: number;
    longMs: number;
    celebrationMs: number;
  };
  curve: {
    /** One UI basic path interpolator. */
    oneUi: CubicBezier;
    /** M3 emphasized. */
    emphasized: CubicBezier;
    /** M3 emphasized-decelerate (entering). */
    decelerate: CubicBezier;
    /** M3 emphasized-accelerate (leaving). */
    accelerate: CubicBezier;
    standard: CubicBezier;
    /**
     * Sheet/drawer entrance curve, per theme voice: One UI path
     * (goStudy/One UI), M3 emphasized-decelerate (Material) or the
     * Apple sheet curve cubic-bezier(0.32,0.72,0,1) (Liquid Glass).
     * Never ease-in/easeInOut: a sheet must move immediately.
     */
    sheet: CubicBezier;
    /**
     * Flashcard flip curve (Pilot B), per theme voice. A full
     * 0->180deg turn needs angular velocity that never zeroes at
     * profile (90deg) and does not front-load so much that the
     * front vanishes instantly — the generic oneUi/emphasized
     * curves do the latter, easeInOut halves did the former.
     * goStudy (0.5,0,0.3,1), Liquid Glass calmer settle
     * (0.45,0.05,0.25,1), Material standard (0.4,0,0.2,1).
     * Apple/Google publish no flip constants: starting values
     * for device judgment, like the sheet curves.
     */
    flip: CubicBezier;
  };
  /** M3 Expressive motion physics. Spatial may overshoot; effects
      (color/opacity) are critically damped and never overshoot. */
  scheme: {
    spatialFast: SpringTokens;
    spatialDefault: SpringTokens;
    spatialSlow: SpringTokens;
    effectsFast: SpringTokens;
    effectsDefault: SpringTokens;
    effectsSlow: SpringTokens;
  };
  spring: {
    /** Tactile press release (Duolingo bounce, controlled). */
    press: SpringTokens;
    /** Celebratory pop (correct answer, badge, tab icon). */
    pop: SpringTokens;
    /** Gentle settle (island indicator, entrances). */
    gentle: SpringTokens;
    /**
     * Rare-moment settle (achievement, milestone): its own spring
     * so themes can voice it — Duolingo pop (goStudy), spatialDefault
     * (Material), calm Apple settle (Liquid Glass).
     */
    celebration: SpringTokens;
  };
  /**
   * Sheet/drawer motion (Pilot A): the gaveta resolves by theme
   * like everything else. Entrance uses curve.sheet, exit uses
   * curve.accelerate (leaving is faster than entering). Backdrop
   * and shell opacity may finish before the rise (Liquid Glass:
   * content legible before the shell settles); other themes keep
   * them coupled to the entrance. The 56dp rise and the glass
   * material/backdrop bounds are unchanged.
   */
  sheet: {
    enterMs: number;
    exitMs: number;
    /** Backdrop fade completes at this point of the entrance. */
    backdropMs: number;
    /** Shell opacity completes at this point of the entrance. */
    shellOpacityMs: number;
    /** Weak-device entrance cap (simple timing, no extra effects). */
    lowEndMs: number;
    /** Reduced motion: short fade, no rise (never a dry cut). */
    reducedMs: number;
    /** Short rise distance; snapshot bounds stay near-final. */
    riseDp: number;
    /**
     * Drag-to-close return spring (Pilot B1): releasing below the
     * threshold springs back with the finger's velocity, voiced
     * per theme — goStudy/One UI gentle (zeta ~0.74, slight
     * overshoot), Liquid Glass calm settle (zeta ~0.81), Material
     * spatialDefault (zeta 0.80), Minimalist contained (zeta
     * ~0.84). Apple/Google publish behavior, not constants:
     * starting values for device judgment.
     */
    returnSpring: SpringTokens;
    /**
     * Origin morph spring (Pilot P3, Gabriel approved the video
     * and chose "barato no gesto"): when a caller supplies the
     * origin element's rect, the sheet is born from that rect and
     * returns to it on dismiss, on one interruptible spring with
     * a slight overshoot — settle inside the 300-420ms sheet band
     * in every theme, voiced like the return spring (goStudy/One
     * UI zeta ~0.75, Liquid Glass calm ~0.82, Material spatial
     * ~0.80, Minimalist contained ~0.86). Without an origin the
     * Pilot A rise above is unchanged. Starting values for device
     * judgment, like every sheet constant here.
     */
    morphSpring: SpringTokens;
  };
  /**
   * Accordion motion (Pilot D1): one rotating chevron + measured
   * height, voiced per theme like the sheet. Expand uses
   * `expandCurve`, collapse always uses curve.accelerate (leaving
   * faster than entering, M3 asymmetry the sheet already follows).
   * Duration grows with measured height past `referenceHeightDp`
   * (sqrt scale, capped) so a 1200dp error notebook does not
   * teleport in the short-content duration. No overshoot on
   * height in any theme — siblings are pushed, never bounced
   * (Material decision, Pilot D1). Accordion content is neutral
   * content material in Liquid Glass: no glass is added here.
   * Reduced motion: instant height + `reducedMs` fade, chevron
   * swaps orientation instantly. Low-end is NOT reduced: the
   * chevron still rotates (native-driver transform) and content
   * fades in `lowEndMs` with instant height — what drops is the
   * per-frame JS-driver relayout of siblings.
   */
  accordion: {
    /** Expand duration for short content (<= referenceHeightDp). */
    expandMs: number;
    /** Collapse duration for short content; always < expandMs. */
    collapseMs: number;
    /** Chevron 0->180deg rotation duration. */
    chevronMs: number;
    expandCurve: MotionIntentTokens["curve"];
    chevronCurve: MotionIntentTokens["curve"];
    /** Inner content rise distance; 0 = fade only (Minimalist). */
    slideDp: number;
    /** Fraction of the expand at which inner opacity reaches 1. */
    fadeFraction: number;
    /** Height-scaled duration caps for tall content. */
    maxExpandMs: number;
    maxCollapseMs: number;
    /** Height at/below which the base durations apply verbatim. */
    referenceHeightDp: number;
    /** Reduced motion fade (house 80ms collapse). */
    reducedMs: number;
    /** Low-end fade + chevron duration (no animated height). */
    lowEndMs: number;
  };
  /** Cascade step between entering siblings (M3: 30-60ms). */
  staggerMs: number;
  /** Long lists animate at most this many entrances. */
  maxStaggeredEntrances: number;
  press: {
    /** Scale while pressed (cards/buttons/chips). */
    scale: number;
    /** Downward shift while pressed — depth collapse. */
    translateY: number;
    /** Hero/large card press scale (subtler). */
    heroScale: number;
    /**
     * Press by hierarchy (Pilot P1, Gabriel approved the video):
     * the same press gesture is voiced by rank, not one squash
     * for everything. Primary (glass/primary action, hero and
     * feature cards) is the gel press — full deviation, depth
     * collapse, a bloom at the touch point and the press-spring
     * rebound. Secondary is the same gesture at half strength,
     * no bloom, gentle-spring release. Answer (alternatives) is
     * a quick, flat confirmation: timing in + timing out under
     * 200ms total, no bounce, no bloom, no depth shift.
     * Responder (Pilot P4) is its own rank between secondary and
     * primary: a subtle gel (about half the primary deviation,
     * half depth, gentle-spring release) with the bloom as glass
     * touch light where the theme voices it — Material keeps the
     * ripple instead, Minimalist stays flat timing. The pill
     * stays pinned above the island.
     * `deviationScale` multiplies (1 - baseScale) so each theme's
     * own press scale (Material 0.99, goStudy 0.97/0.94) stays
     * the voice; Material/Minimalist set bloom false (ripple /
     * contained flatness carry the touch there).
     */
    hierarchy: Record<
      "primary" | "secondary" | "responder" | "answer",
      {
        deviationScale: number;
        depthScale: number;
        bloom: boolean;
        /** Press-in duration; answer in+out stays under 200ms. */
        pressInMs: number;
        /** "spring" rebounds (press spring primary, gentle
         * secondary); "timing" settles flat (answer). */
        release: "spring" | "timing";
        /** Timing release duration (answer only). */
        releaseMs: number;
        /** Opacity while fully pressed (subtler down-rank). */
        opacityFloor: number;
      }
    >;
  };
  entrance: {
    /** Rise distance for fade+rise entrances. */
    translateY: number;
    /** Starting scale for hero scale-in. */
    heroScaleFrom: number;
    /**
     * Short spring entry (Pilot P1): entrances settle on this
     * spring instead of a fixed timing curve — quick arrival,
     * one soft gel settle, no long cascade tail. Voiced per
     * theme like the sheet return spring. Reduced motion never
     * uses it (80ms fade only); low-end renders settled.
     */
    spring: SpringTokens;
  };
  /**
   * Screen-to-screen transitions (smooth-transition pass). One UI:
   * the new surface fades/slides in overlapping the old one dimming
   * behind, decelerate settling, never a hard cut. Durations sit in
   * the M3 medium band; exits are shorter than entrances (M3
   * asymmetry: accelerate out, decelerate in).
   */
  transition: {
    /** Tab crossfade + shared-axis slide. */
    tabMs: number;
    /** Hub -> section (and back) incoming settle. */
    sectionEnterMs: number;
    /** Hub -> section outgoing dim/slide before the swap. */
    sectionExitMs: number;
    /** In-screen content swap (filters, day/week, modes). */
    fadeThroughMs: number;
    /** Cold-start fade from splash/black. */
    coldStartMs: number;
    /** Lateral travel for tab scenes (shared-axis X). */
    tabSlideDistance: number;
    /** Lateral travel for hub <-> section. */
    sectionSlideDistance: number;
    /** Incoming surfaces start at this scale (subtle depth). */
    scaleFrom: number;
    /**
     * Incoming section opacity floor: content is present from the
     * first frame and settles, instead of dipping to bare background
     * (the outgoing section unmounts in the same commit, so a true
     * two-surface overlap is approximated by exit-dim + floor).
     */
    incomingOpacityFloor: number;
    /** Outgoing section dims to this opacity before the swap. */
    outgoingOpacityFloor: number;
  };
  /**
   * Intent tokens (theory item 10): every main animation resolves
   * duration/curve/spring/frequency/reduced-variant/haptic from
   * here. Bands: press 80-120ms, selection 150-200, card 250-350,
   * celebration 450-600 (Material/NN-g timing research).
   */
  intent: Record<MotionIntentName, MotionIntentTokens>;
  /** 4-token haptic palette; call sites name a token, not a buzz. */
  haptic: Record<HapticToken, { kind: "impact-light" | "selection" | "success" | "warning" }>;
}

export type BlurTintToken =
  "dark" | "light" | "default" | "systemUltraThinMaterialDark" | "systemUltraThinMaterialLight";

export interface EffectTokens {
  /** Opacity of the oversized decorative icon bleeding off a card. */
  decorativeIconOpacity: number;
  /** Opacity of soft decorative circles over gradient cards. */
  decorativeShapeOpacity: number;
  glassBorderWidth: number;
  /**
   * Real backdrop blur (expo-blur BlurView). 0 = no blur views are
   * rendered at all; only Liquid Glass sets this (>0), so other
   * themes pay zero blur cost. Intensity 1-100.
   */
  blurIntensity: number;
  blurTint: BlurTintToken;
  /** Surfaces are translucent rgba and content shows through. */
  translucent: boolean;
  /**
   * Samsung One UI 9.0 frosted material: the floating layer
   * (island, sheet, sticky/collapsed bar, bottom search) is
   * translucent with a strong backdrop blur and NO refraction,
   * specular rim or ambient color — frosted, not Liquid Glass.
   * Content surfaces stay opaque neutral. Native blur reuses the
   * backdrop-capture module with refraction 0; Expo Go keeps the
   * translucent tint, low-end/reduce-transparency solidify it.
   */
  frostedBlur: boolean;
  /** Area cards render a gradient (false = flat tonal / flat). */
  gradientEnabled: boolean;
  /**
   * The goStudy print brand gradient (g pink->violet) paints the
   * primary action / Responder pill / progress fill. ONLY the
   * default print theme enables it: One UI keeps its blue filled
   * pill, Liquid Glass its translucent glass button, Material its
   * MD3 filled button — the print identity never leaks into an
   * authentic theme (slice 4). Distinct from gradientEnabled,
   * which also gates each theme's own area-card gradients
   * (One UI pastel, Liquid Glass tinted glass).
   */
  brandGradientEnabled: boolean;
  /** Colorful ambient background stops behind glass (Liquid Glass). */
  ambientColors: readonly string[];
  ambientOpacity: number;
  /** Specular highlight line along the top edge of glass surfaces. */
  specularWidth: number;
  cardBorderWidth: number;
  /** Soft-shadow model paired with elevation dp. */
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffsetY: number;
  /** MD3 state-layer opacities: hover .08, focus/pressed .10. */
  stateLayerOpacity: { hover: number; focus: number; pressed: number };
  /** Continuous (squircle) corners where the platform supports it. */
  cornerCurve: "circular" | "continuous";
}

/**
 * Per-theme component character, consumed by card/chip/button/
 * island/segmented so authenticity lives in tokens, not theme-id
 * branches scattered through screens.
 */
export type DynamicColorMode = "none" | "material-you" | "one-ui" | "ios-system";

export interface ComponentTokens {
  /**
   * "neutral" = One UI 9.0 focus blocks: opaque neutral surface,
   * no area gradient; color lives only in the icon tile/accent.
   */
  cardStyle: "gradient" | "pastel" | "glass" | "tonal" | "flat" | "neutral";
  /** Active indicator covers the whole segment (icon + label)
      in every theme; "pill" is legacy and unused. */
  navigationIndicator: "segment" | "pill";
  navigationBorderWidth: number;
  /**
   * MD3 single-choice segmented button vs. free chips vs. the
   * Samsung segmented control (grouped track, sliding neutral
   * capsule, never blue, no check slot).
   */
  segmentedStyle: "chips" | "segmented" | "one-ui";
  chipStyle: "filled" | "outlined" | "glass";
  /**
   * Dynamic system color source (applied in the mobile layer via
   * RN PlatformColor/DynamicColorIOS — core RN, present in Expo
   * Go; no native module). "none" = the theme's static palette is
   * the identity (goStudy print, minimalist mono).
   */
  dynamicColor: DynamicColorMode;
  /* Geometry: print literals used to leak into components
     (button 56, island margin 25, chip 48). Defaults below ARE
     the approved print values; each authentic theme overrides
     with its own system geometry (MD3 button 40 / chip 32 /
     island 68 capsule, One UI island, iOS floating tab bar).
     Island corners stay symmetric capsules and the indicator
     always covers icon + label (Gabriel, 2026-12-24).
     Visual heights under 48 keep a >=48 touch target via hitSlop. */
  buttonHeight: number;
  buttonPaddingHorizontal: number;
  /** Base label size at fontScale 1 (MD3 labelLarge = 14). */
  buttonLabelSize: number;
  buttonLabelWeight: "500" | "600" | "700" | "800";
  chipHeight: number;
  chipPaddingHorizontal: number;
  chipLabelWeight: "500" | "600" | "700" | "800";
  islandMargin: number;
  islandMinHeight: number;
  islandPadding: number;
  tabMinHeight: number;
  navigationIconSize: number;
  navigationIconSlotHeight: number;
  screenMargin: number;
  cardPadding: number;
  /** Fixed Responder pill height above the island. */
  responderHeight: number;
  /** MD3 pressed state layer + Android ripple on controls. */
  stateLayer: boolean;
  /** Toggle-row switch visual; "none" keeps the print row. */
  switchStyle: "none" | "one-ui" | "material" | "ios" | "flat";
  /** True only for Material 3 Expressive; components branch on this
      capability token, never on theme id. */
  expressive: boolean;
  buttonSizes: { xs: number; s: number; m: number; l: number; xl: number };
  buttonPressedRadius: number;
  buttonSquareRadius: number;
  chipSelectedRadius: number;
  progressTrackHeight: number;
  textFieldRadius: number;
  listInnerRadius: number;
  listOuterRadius: number;
  switchHandleOff: number;
  switchHandleOn: number;
  switchHandlePressed: number;
  iconButtonSize: number;
  iconButtonSquareRadius: number;
  iconButtonPressedRadius: number;
  /**
   * Island width as a fraction of the window (One UI 9.0: ~0.82,
   * measured on Gabriel's S24+ Gallery). 0 = legacy margin
   * geometry (islandMargin on both sides), unchanged elsewhere.
   * Large font scales widen back toward the margins so tab
   * labels never clip.
   */
  islandWidthFraction: number;
  /** NavGroup rows share ONE grouped surface with hairline
      dividers (Samsung Settings style) instead of loose cards. */
  groupedList: boolean;
  /** Large title collapses into a compact frosted bar on scroll
      (expandable app bar); no solid bar at rest. */
  collapsingTitle: boolean;
  /** Global search field floats at the bottom, above the island
      (One UI 8.5/9.0 bottom search), instead of heading the list. */
  bottomSearch: boolean;
  /** Borderless filled field (One UI search/form); focus/error
      still draw a ring so the boundary is never color-only. */
  textFieldStyle: "bordered" | "borderless";
  /** Thick 9.0 slider track; 0 = each slider's legacy height. */
  sliderTrackHeight: number;
  /** Circular slider thumb size; 0 = legacy thumb. */
  sliderThumbSize: number;
}

export interface AreaTokens {
  /**
   * Saturated card background. Retained as the readable fallback and
   * as the darker gradient stop; `gradient` carries the vivid pair.
   */
  container: string;
  /** Vivid diagonal gradient stops, both AA-safe for card text. */
  gradient: readonly [string, string];
  onContainer: string;
  onContainerMuted: string;
  accent: string;
  /** Translucent glass tile behind the card icon. */
  glassSurface: string;
  glassBorder: string;
  /** Oversized translucent decorative icon color. */
  decorative: string;
}

export interface Theme {
  id: string;
  /** i18n key for the theme display name. */
  nameKey: string;
  /** i18n key for the one-line character shown in the picker. */
  descriptionKey: string;
  dark: boolean;
  colors: ColorTokens;
  typography: TypographyTokens;
  shape: ShapeTokens;
  spacing: SpacingTokens;
  elevation: ElevationTokens;
  motion: MotionTokens;
  effects: EffectTokens;
  components: ComponentTokens;
  /** Curated subject colors with contrast on this theme's surfaces. */
  subjectPalette: readonly string[];
  /** Per-area accent cards (home/study/practice/planning/settings/ai). */
  areas: {
    home: AreaTokens;
    study: AreaTokens;
    practice: AreaTokens;
    planning: AreaTokens;
    settings: AreaTokens;
    ai: AreaTokens;
  };
}

/* ------------------------------------------------------------------ */
/* Token completion: themes declare their authentic values; anything */
/* a theme does not specialize is derived from its own palette, so   */
/* every theme always exposes the complete token surface.            */
/* ------------------------------------------------------------------ */

type NewColorKeys =
  | "surfaceDim"
  | "surfaceBright"
  | "surfaceContainerLowest"
  | "surfaceContainerLow"
  | "surfaceContainer"
  | "surfaceContainerHigh"
  | "surfaceContainerHighest"
  | "outlineVariant"
  | "tertiary"
  | "onTertiary"
  | "tertiaryContainer"
  | "onTertiaryContainer"
  | "onError"
  | "inverseSurface"
  | "inverseOnSurface"
  | "inversePrimary"
  | "scrim"
  | "shadow"
  | "onBackground"
  | "surfaceTint"
  | "primaryFixed"
  | "primaryFixedDim"
  | "onPrimaryFixed"
  | "onPrimaryFixedVariant"
  | "secondaryFixed"
  | "secondaryFixedDim"
  | "onSecondaryFixed"
  | "onSecondaryFixedVariant"
  | "tertiaryFixed"
  | "tertiaryFixedDim"
  | "onTertiaryFixed"
  | "onTertiaryFixedVariant"
  | "stateHover"
  | "stateFocus"
  | "statePressed"
  | "specular"
  | "filledButton"
  | "onFilledButton"
  | "tonalButton"
  | "onTonalButton"
  | "outlinedButtonSurface"
  | "onOutlinedButton"
  | "outlinedButtonBorder"
  | "chipSurface"
  | "onChipSurface"
  | "chipBorder"
  | "chipSelectedSurface"
  | "onChipSelectedSurface"
  | "sheetSurface";

export type ColorSeed = Omit<ColorTokens, NewColorKeys> & Partial<Pick<ColorTokens, NewColorKeys>>;

function completeColors(seed: ColorSeed, dark: boolean): ColorTokens {
  const state = (alpha: number) => (dark ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`);
  return {
    surfaceDim: seed.background,
    surfaceBright: seed.surfaceElevated,
    surfaceContainerLowest: seed.background,
    surfaceContainerLow: seed.surface,
    surfaceContainer: seed.surface,
    surfaceContainerHigh: seed.surfaceElevated,
    surfaceContainerHighest: seed.surfaceVariant,
    outlineVariant: seed.divider,
    tertiary: seed.secondary,
    onTertiary: seed.onSecondary,
    tertiaryContainer: seed.secondaryContainer,
    onTertiaryContainer: seed.onSecondaryContainer,
    onError: dark ? "#690005" : "#FFFFFF",
    inverseSurface: seed.onSurface,
    inverseOnSurface: seed.surface,
    inversePrimary: seed.primary,
    scrim: "#000000",
    shadow: "#000000",
    onBackground: seed.onSurface,
    surfaceTint: seed.primary,
    primaryFixed: seed.primaryContainer,
    primaryFixedDim: seed.primaryContainer,
    onPrimaryFixed: seed.onPrimaryContainer,
    onPrimaryFixedVariant: seed.onPrimaryContainer,
    secondaryFixed: seed.secondaryContainer,
    secondaryFixedDim: seed.secondaryContainer,
    onSecondaryFixed: seed.onSecondaryContainer,
    onSecondaryFixedVariant: seed.onSecondaryContainer,
    tertiaryFixed: seed.tertiaryContainer ?? seed.secondaryContainer,
    tertiaryFixedDim: seed.tertiaryContainer ?? seed.secondaryContainer,
    onTertiaryFixed: seed.onTertiaryContainer ?? seed.onSecondaryContainer,
    onTertiaryFixedVariant: seed.onTertiaryContainer ?? seed.onSecondaryContainer,
    stateHover: state(0.08),
    stateFocus: state(0.1),
    statePressed: state(0.1),
    specular: seed.glassBorder,
    filledButton: seed.islandSelected,
    onFilledButton: seed.onIslandSelected,
    tonalButton: seed.primaryContainer,
    onTonalButton: seed.onPrimaryContainer,
    outlinedButtonSurface: seed.surfaceElevated,
    onOutlinedButton: seed.onSurface,
    outlinedButtonBorder: seed.outline,
    chipSurface: seed.surfaceVariant,
    onChipSurface: seed.onSurfaceVariant,
    // Chip boundary must identify the control: divider is ~1.3:1
    // on cards (invisible in daylight); outline is the weakest
    // token that still reads as a boundary in every theme.
    chipBorder: seed.outline,
    chipSelectedSurface: seed.islandSelected,
    onChipSelectedSurface: seed.onIslandSelected,
    sheetSurface: seed.surface,
    ...seed,
  };
}

type NewShapeKeys =
  | "extraSmall"
  | "largeIncreased"
  | "extraLargeIncreased"
  | "extraExtraLarge"
  | "none"
  | "card"
  | "hero"
  | "chip"
  | "button"
  | "island"
  | "tile";
export type ShapeSeed = Omit<ShapeTokens, NewShapeKeys> & Partial<Pick<ShapeTokens, NewShapeKeys>>;

function completeShape(seed: ShapeSeed): ShapeTokens {
  return {
    extraSmall: Math.round(seed.small * 0.6),
    largeIncreased: Math.round((seed.large + seed.extraLarge) / 2),
    extraLargeIncreased: seed.extraLarge + 4,
    extraExtraLarge: seed.extraLarge + 20,
    none: 0,
    card: seed.extraLarge,
    hero: seed.extraLarge,
    chip: seed.full,
    button: seed.full,
    island: seed.full,
    tile: seed.medium,
    ...seed,
  };
}

export type ElevationSeed = Omit<ElevationTokens, "level4" | "level5"> &
  Partial<Pick<ElevationTokens, "level4" | "level5">>;

function completeElevation(seed: ElevationSeed): ElevationTokens {
  return { level4: 8, level5: 12, ...seed };
}

type NewTypographyKeys =
  | "maxFontWeight"
  | "headline"
  | "questionStem"
  | "questionAlternative"
  | "questionBaseText"
  | "questionMeta"
  | "readingLineHeightMultiplier"
  | "letterSpacingDisplay"
  | "letterSpacingTitle"
  | "letterSpacingBody"
  | "letterSpacingLabel"
  | "scale"
  | "emphasizedScale";
export type TypographySeed = Omit<TypographyTokens, NewTypographyKeys> &
  Partial<Pick<TypographyTokens, NewTypographyKeys>>;

function derivedTypeScale(seed: TypographySeed): MaterialTypeScale {
  const style = (fontSize: number, weight: TypeStyleToken["fontWeight"]): TypeStyleToken => ({
    fontSize,
    lineHeight: Math.round(fontSize * seed.lineHeightMultiplier),
    fontWeight: weight,
    letterSpacing: 0,
  });
  // A capped theme (One UI 9.0, maxFontWeight 700) speaks in
  // 600/700: display/headline/title roles carry the bold weight
  // and labels the semibold, instead of the M3 400/500 derivation.
  const capped = (seed.maxFontWeight ?? 800) <= 700;
  const strong: TypeStyleToken["fontWeight"] = capped ? "700" : "400";
  const label: TypeStyleToken["fontWeight"] = capped ? "600" : "500";
  return {
    displayLarge: style(seed.display, strong),
    displayMedium: style(seed.display, strong),
    displaySmall: style(seed.display, strong),
    headlineLarge: style(seed.title, strong),
    headlineMedium: style(seed.headline ?? seed.title, strong),
    headlineSmall: style(seed.heading, strong),
    titleLarge: style(seed.heading, strong),
    titleMedium: style(seed.body, capped ? "600" : "500"),
    titleSmall: style(seed.label, label),
    bodyLarge: style(seed.body, "400"),
    bodyMedium: style(seed.label, "400"),
    bodySmall: style(seed.caption, "400"),
    labelLarge: style(seed.label, label),
    labelMedium: style(seed.caption, label),
    labelSmall: style(Math.max(11, seed.caption - 1), label),
  };
}
function completeTypography(seed: TypographySeed): TypographyTokens {
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const stem = clamp(seed.body + 1, 16, 18);
  return {
    maxFontWeight: 800,
    headline: seed.title,
    // Reading scale derives from the theme's own body size, so a
    // theme with body 15 still reads at 16 and body 17 caps at 18.
    questionStem: stem,
    questionAlternative: clamp(seed.body, 15, 17),
    questionBaseText: stem - 1,
    questionMeta: clamp(seed.caption + 1, 12, 13),
    readingLineHeightMultiplier: Math.max(1.45, seed.lineHeightMultiplier),
    letterSpacingDisplay: -0.5,
    letterSpacingTitle: -0.3,
    letterSpacingBody: 0,
    letterSpacingLabel: 0.1,
    scale: derivedTypeScale(seed),
    emphasizedScale: derivedTypeScale(seed),
    ...seed,
  };
}

type NewEffectKeys =
  | "blurIntensity"
  | "blurTint"
  | "translucent"
  | "frostedBlur"
  | "gradientEnabled"
  | "brandGradientEnabled"
  | "ambientColors"
  | "ambientOpacity"
  | "specularWidth"
  | "cardBorderWidth"
  | "shadowOpacity"
  | "shadowRadius"
  | "shadowOffsetY"
  | "stateLayerOpacity"
  | "cornerCurve";
export type EffectSeed = Omit<EffectTokens, NewEffectKeys> &
  Partial<Pick<EffectTokens, NewEffectKeys>>;

function completeEffects(seed: EffectSeed, dark: boolean): EffectTokens {
  return {
    blurIntensity: 0,
    blurTint: dark ? "dark" : "light",
    translucent: false,
    frostedBlur: false,
    gradientEnabled: true,
    brandGradientEnabled: false,
    ambientColors: [],
    ambientOpacity: 0,
    specularWidth: 1,
    cardBorderWidth: 1,
    shadowOpacity: dark ? 0.35 : 0.12,
    shadowRadius: 12,
    shadowOffsetY: 4,
    stateLayerOpacity: { hover: 0.08, focus: 0.1, pressed: 0.1 },
    cornerCurve: "circular",
    ...seed,
  };
}

function completeComponents(seed?: Partial<ComponentTokens>): ComponentTokens {
  // Defaults = the approved goStudy print geometry, byte-identical
  // for the default theme (button 56, island 25/60/5, chip target
  // 48, screen margin 25, card padding 16, Responder 52).
  return {
    cardStyle: "gradient",
    navigationIndicator: "segment",
    navigationBorderWidth: 1,
    segmentedStyle: "chips",
    chipStyle: "filled",
    dynamicColor: "none",
    buttonHeight: 56,
    buttonPaddingHorizontal: 20,
    buttonLabelSize: 17,
    buttonLabelWeight: "800",
    chipHeight: 48,
    chipPaddingHorizontal: 14,
    chipLabelWeight: "700",
    islandMargin: 25,
    islandMinHeight: 60,
    islandPadding: 5,
    tabMinHeight: 50,
    navigationIconSize: 19,
    navigationIconSlotHeight: 24,
    screenMargin: 25,
    cardPadding: 16,
    responderHeight: 52,
    stateLayer: false,
    switchStyle: "none",
    expressive: false,
    buttonSizes: { xs: 32, s: 40, m: 56, l: 96, xl: 136 },
    buttonPressedRadius: 12,
    buttonSquareRadius: 12,
    chipSelectedRadius: 999,
    progressTrackHeight: 12,
    textFieldRadius: 20,
    listInnerRadius: 20,
    listOuterRadius: 20,
    switchHandleOff: 24,
    switchHandleOn: 24,
    switchHandlePressed: 28,
    iconButtonSize: 48,
    iconButtonSquareRadius: 12,
    iconButtonPressedRadius: 8,
    islandWidthFraction: 0,
    groupedList: false,
    collapsingTitle: false,
    bottomSearch: false,
    textFieldStyle: "bordered",
    sliderTrackHeight: 0,
    sliderThumbSize: 0,
    ...seed,
  };
}

const glassSurface = "rgba(255,255,255,0.18)";
const glassBorder = "rgba(255,255,255,0.30)";

/**
 * goStudy brand identity — the exact app-icon palette plus the
 * exact identity-print spec (Gabriel, 2026-12-23: the app must
 * look EXACTLY like the prints generated by
 * tools/visual-identity-preview.py, same colors everywhere).
 * Print geometry at 920px wide maps to a 412dp phone at ~2.23x:
 * margin 56px=25dp, screen title 64px=29, subtitle 32px=14,
 * hero radius 48px=22, card radius 44px=20, tile radius 28px=13.
 * - neutrals are the print neutrals verbatim: background
 *   #0B0714, surface #150F1F, elevated #21242D, muted #B8BDC9,
 *   island #24262D with #3A3E49 border, chip outline #707888;
 * - area gradients are the print stops verbatim (white text is
 *   AA on both stops of every area, 5.18-10.95:1); the print
 *   accent is the area accent verbatim, and onContainerMuted is
 *   that accent tinted toward white only as far as AA text on
 *   the lighter stop requires (the raw accents measure
 *   3.07-3.85:1 there; home's already passes at 4.54:1);
 * - the raw brand gradients (g pink->violet, S orange->rose)
 *   stay reserved for the one "do now" hero / progress / primary
 *   action, exactly as in the prints; `primary` text remains the
 *   violet tinted for AA (raw #913CFF is 4.07:1 on background),
 *   while the raw violet carries white text at 4.89:1 verbatim
 *   on the island selected segment / filled buttons / chips.
 */
export const goStudyBrand = {
  /** Icon background; also the default theme background + CTA ink. */
  background: "#0B0714",
  /** Icon spark; also on-surface text and the white pill CTA. */
  spark: "#FFFFFF",
  /** Icon `g` gradient, exact stops. */
  gGradient: ["#FF2D96", "#913CFF"],
  /** Icon `S` gradient, exact stops. */
  sGradient: ["#FF8C00", "#FF2D6E"],
  /**
   * Calculated AA veil for pill text over the g gradient only.
   * White label text on the raw pink stop #FF2D96 measures
   * 3.46:1 (fails AA for the 14-17sp pill label; the violet stop
   * passes at 4.89:1). Compositing the icon background #0B0714 at
   * 18% over the gradient lifts the worst sampled point to
   * 4.82:1 while leaving both print stops verbatim underneath —
   * the gradient still reads pink->violet, just a shade deeper
   * under the label. Applied only where text sits on the brand
   * gradient (primary pill, Responder pill); progress bars and
   * hero gradients keep the raw print stops with no veil.
   */
  pillTextVeil: "rgba(11,7,20,0.18)",
  /** Print neutrals, verbatim. */
  surface: "#150F1F",
  elevated: "#21242D",
  muted: "#B8BDC9",
  island: "#24262D",
  islandBorder: "#3A3E49",
  chipOutline: "#707888",
  /** White pill CTA ink in the prints. */
  ctaInk: "#111318",
  /** Raw icon violet: white text on it is 4.89:1 (AA verbatim). */
  islandSelected: "#913CFF",
} as const;

/**
 * Default goStudy theme: the identity prints, token for token
 * (see goStudyBrand) — flat print neutrals (no shadow/elevation:
 * the prints have none, and Android elevation shadows on every
 * card were a concrete scroll-lag cost), vivid area gradients,
 * glass icon tiles (white 18% / border 30%), decorative white
 * circles at 10%/8%, white pill CTAs inked #111318, and the
 * floating island (#24262D, #3A3E49 border, #913CFF selected).
 * The other seven themes keep their authentic palettes unchanged
 * (makeTheme pins their inherited type base below).
 */
export const initialDarkTheme: Theme = {
  id: "initial-dark",
  nameKey: "settings.themeGoStudy",
  descriptionKey: "settings.themeGoStudyDesc",
  dark: true,
  colors: completeColors(
    {
      // Neutrals: the icon background hue family, stepped up.
      background: goStudyBrand.background,
      surface: goStudyBrand.surface,
      surfaceElevated: goStudyBrand.elevated,
      onSurface: goStudyBrand.spark,
      onSurfaceMuted: goStudyBrand.muted,
      // Primary = icon violet tinted 30% toward spark (AA text);
      // secondary = icon pink tinted 35%; tertiary carries the
      // info role (no separate info token) in complementary blue.
      primary: "#B276FF",
      onPrimary: "#1E0538",
      primaryContainer: "#471F7E",
      onPrimaryContainer: "#E4CEFF",
      secondary: "#FF76BB",
      onSecondary: "#38071F",
      secondaryContainer: "#6D1648",
      onSecondaryContainer: "#FFCAE5",
      tertiary: "#6CA4FF",
      onTertiary: "#061A38",
      tertiaryContainer: "#193672",
      onTertiaryContainer: "#CADEFF",
      // Semantic hues harmonized to the icon saturation family:
      // success complementary green, warning the S orange tinted,
      // error rose-red next to the S rose. Containers shade the
      // same hues toward the icon background.
      success: "#59DB8F",
      successContainer: "#084127",
      onSuccessContainer: "#BFF1D4",
      warning: "#FFA940",
      warningContainer: "#59320E",
      onWarningContainer: "#FFE2BF",
      error: "#FF768B",
      onError: "#38060F",
      errorContainer: "#68152A",
      onErrorContainer: "#FFCAD2",
      // Print elevated doubles as the variant/track tier
      // (progress track, unselected chip, option letter circle).
      surfaceVariant: goStudyBrand.elevated,
      onSurfaceVariant: goStudyBrand.spark,
      // Print chip outline (112,120,136): >=3:1 on background,
      // surface and elevated, so control boundaries read.
      outline: goStudyBrand.chipOutline,
      divider: goStudyBrand.islandBorder,
      glassSurface,
      glassBorder,
      onGlass: goStudyBrand.spark,
      // White pill CTA = spark white, inked #111318 (print).
      ctaSurface: goStudyBrand.spark,
      onCtaSurface: goStudyBrand.ctaInk,
      islandSurface: goStudyBrand.island,
      islandBorder: goStudyBrand.islandBorder,
      // Exact icon violet (white label AA at 4.89:1); filled
      // buttons and selected chips derive from this token.
      islandSelected: goStudyBrand.islandSelected,
      onIslandSelected: goStudyBrand.spark,
      // Print hero badge ("AGORA"/"PRINCIPAL") is the dark
      // elevated chip with the #707888 outline, not translucent.
      badgeSurface: goStudyBrand.elevated,
      onBadgeSurface: goStudyBrand.spark,
      // Tonal ladder stepped between the print neutrals.
      surfaceDim: goStudyBrand.background,
      surfaceBright: "#2B2E38",
      surfaceContainerLowest: goStudyBrand.background,
      surfaceContainerLow: goStudyBrand.surface,
      surfaceContainer: "#1A1424",
      surfaceContainerHigh: goStudyBrand.elevated,
      surfaceContainerHighest: "#2A2D38",
      outlineVariant: goStudyBrand.islandBorder,
      // Print chips: elevated fill, #707888 outline, violet
      // selected segment with white label.
      chipSurface: goStudyBrand.elevated,
      onChipSurface: goStudyBrand.spark,
      chipBorder: goStudyBrand.chipOutline,
      inversePrimary: goStudyBrand.islandSelected,
      scrim: goStudyBrand.background,
      shadow: goStudyBrand.background,
    },
    true,
  ),
  // Print type scale (920px / 2.23): screen title 64px=29,
  // hero title 46-50px=21 (typeRoles hero), section 40px=18,
  // row title 37px=17, subtitle/body 32px=14-15, island label
  // 25px=11. Body 15 keeps the question reading scale derived
  // at stem 16 / alternative 15 (completeTypography clamps).
  typography: completeTypography({
    fontFamily: "NotoSans",
    display: 29,
    title: 24,
    heading: 17,
    body: 15,
    label: 14,
    caption: 12,
    lineHeightMultiplier: 1.35,
  }),
  // Print radii: hero 48px=22, card 44px=20, tile 28px=13,
  // island/chip/button/CTA are full pills.
  shape: completeShape({
    extraSmall: 6,
    small: 10,
    medium: 13,
    large: 20,
    extraLarge: 22,
    full: 999,
    card: 20,
    hero: 22,
    chip: 999,
    button: 999,
    island: 999,
    tile: 13,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 },
  // Flat like the prints: zero elevation everywhere in the
  // default theme, so no card pays Android shadow rendering
  // while scrolling (a named lag cause). Floating surfaces
  // separate by their print border instead.
  elevation: completeElevation({
    level0: 0,
    level1: 0,
    level2: 0,
    level3: 0,
    level4: 0,
    level5: 0,
  }),
  motion: {
    fastMs: 120,
    normalMs: 220,
    slowMs: 360,
    duration: {
      instantMs: 100,
      shortMs: 150,
      mediumMs: 300,
      longMs: 500,
      celebrationMs: 450,
    },
    curve: {
      oneUi: [0.22, 0.25, 0, 1],
      emphasized: [0.2, 0, 0, 1],
      decelerate: [0.05, 0.7, 0.1, 1],
      accelerate: [0.3, 0, 0.8, 0.15],
      standard: [0.2, 0, 0, 1],
      // goStudy/One UI sheet voice: the One UI path interpolator.
      sheet: [0.22, 0.25, 0, 1],
      // Pilot B flip: continuous turn, no profile pause.
      flip: [0.5, 0, 0.3, 1],
    },
    scheme: {
      spatialFast: { damping: 18, stiffness: 420, mass: 0.9 },
      spatialDefault: { damping: 24, stiffness: 260, mass: 1 },
      spatialSlow: { damping: 24, stiffness: 200, mass: 1 },
      effectsFast: { damping: 40, stiffness: 800, mass: 1 },
      effectsDefault: { damping: 40, stiffness: 400, mass: 1 },
      effectsSlow: { damping: 40, stiffness: 200, mass: 1 },
    },
    spring: {
      press: { damping: 18, stiffness: 420, mass: 0.9 },
      pop: { damping: 11, stiffness: 320, mass: 0.8 },
      gentle: { damping: 24, stiffness: 260, mass: 1 },
      celebration: { damping: 11, stiffness: 320, mass: 0.8 },
    },
    // goStudy/One UI gaveta: 260ms One UI curve in, 160ms
    // accelerate out, backdrop/shell coupled to the entrance.
    // Drag return rides the gentle spring (slight overshoot).
    sheet: {
      enterMs: 260,
      exitMs: 160,
      backdropMs: 260,
      shellOpacityMs: 260,
      lowEndMs: 200,
      reducedMs: 80,
      riseDp: 56,
      returnSpring: { damping: 24, stiffness: 260, mass: 1 },
      // Pilot P3 origin morph: zeta ~0.75, settle ~350ms.
      morphSpring: { damping: 22.25, stiffness: 220, mass: 1 },
    },
    // goStudy/One UI accordion (Pilot D1): 240ms One UI curve in,
    // 180ms accelerate out, chevron 200ms, 6dp inner slide, fade
    // done at 60% of the opening. Tall content caps at 360/280.
    accordion: {
      expandMs: 240,
      collapseMs: 180,
      chevronMs: 200,
      expandCurve: "oneUi",
      chevronCurve: "oneUi",
      slideDp: 6,
      fadeFraction: 0.6,
      maxExpandMs: 360,
      maxCollapseMs: 280,
      referenceHeightDp: 240,
      reducedMs: 80,
      lowEndMs: 160,
    },
    // Perf: shorter, tighter cascade (was 45ms x 8) so a hub
    // settles in ~390ms instead of ~660ms of overlapping
    // native-driver entrances competing with first scroll.
    staggerMs: 30,
    maxStaggeredEntrances: 6,
    press: {
      scale: 0.97,
      translateY: 2,
      heroScale: 0.985,
      // Pilot P1 hierarchy (goStudy/One UI voice; Liquid Glass
      // inherits the bloom as its glass touch light).
      hierarchy: {
        primary: {
          deviationScale: 1,
          depthScale: 1,
          bloom: true,
          pressInMs: 90,
          release: "spring",
          releaseMs: 0,
          opacityFloor: 0.92,
        },
        secondary: {
          deviationScale: 0.5,
          depthScale: 0.5,
          bloom: false,
          pressInMs: 90,
          release: "spring",
          releaseMs: 0,
          opacityFloor: 0.96,
        },
        responder: {
          deviationScale: 0.55,
          depthScale: 0.5,
          bloom: true,
          pressInMs: 90,
          release: "spring",
          releaseMs: 0,
          opacityFloor: 0.95,
        },
        answer: {
          deviationScale: 0.3,
          depthScale: 0,
          bloom: false,
          pressInMs: 70,
          release: "timing",
          releaseMs: 110,
          opacityFloor: 0.97,
        },
      },
    },
    entrance: {
      translateY: 12,
      heroScaleFrom: 0.98,
      // Pilot P1 short spring entry: zeta ~0.73, settles in
      // ~270ms with one soft overshoot — arrival, not a show.
      spring: { damping: 30, stiffness: 420, mass: 1 },
    },
    transition: {
      tabMs: 260,
      sectionEnterMs: 280,
      sectionExitMs: 130,
      fadeThroughMs: 220,
      coldStartMs: 450,
      tabSlideDistance: 30,
      sectionSlideDistance: 40,
      scaleFrom: 0.985,
      incomingOpacityFloor: 0.55,
      outgoingOpacityFloor: 0.25,
    },
    intent: {
      // Repeated = subtle: dozens of times a session, ≤3% squash.
      press: {
        durationMs: 100,
        curve: "oneUi",
        spring: "press",
        frequency: "repeated",
        maxScaleDeviation: 0.03,
        reducedVariant: "opacity-only",
        haptic: "tap",
      },
      selection: {
        durationMs: 180,
        curve: "emphasized",
        spring: "pop",
        frequency: "repeated",
        maxScaleDeviation: 0.02,
        reducedVariant: "crossfade",
        haptic: "select",
      },
      feedback: {
        durationMs: 300,
        curve: "decelerate",
        spring: "pop",
        frequency: "repeated",
        maxScaleDeviation: 0.03,
        reducedVariant: "static-seal",
        haptic: "success",
      },
      shake: {
        // Pilot A: 200ms nudge (5 x 40ms), option only.
        durationMs: 200,
        curve: "standard",
        spring: "gentle",
        frequency: "repeated",
        maxScaleDeviation: 0,
        reducedVariant: "static-border",
        haptic: "warning",
      },
      // Occasional = one clear gesture (card, flip, screen change).
      card: {
        durationMs: 300,
        curve: "decelerate",
        spring: "gentle",
        frequency: "occasional",
        maxScaleDeviation: 0.04,
        reducedVariant: "crossfade",
        haptic: "select",
      },
      flip: {
        durationMs: 320,
        curve: "flip",
        spring: "gentle",
        frequency: "occasional",
        maxScaleDeviation: 0,
        reducedVariant: "crossfade",
        haptic: "select",
      },
      entrance: {
        durationMs: 240,
        curve: "decelerate",
        spring: "gentle",
        frequency: "occasional",
        maxScaleDeviation: 0.04,
        reducedVariant: "fade",
        haptic: null,
      },
      transition: {
        durationMs: 260,
        curve: "oneUi",
        spring: "gentle",
        frequency: "occasional",
        maxScaleDeviation: 0.015,
        reducedVariant: "crossfade",
        haptic: null,
      },
      ambient: {
        durationMs: 1600,
        curve: "standard",
        spring: "gentle",
        frequency: "occasional",
        maxScaleDeviation: 0,
        reducedVariant: "static",
        haptic: null,
      },
      // Gaveta: duration mirrors sheet.enterMs per theme; the
      // sheet token carries exit/backdrop/low-end/reduced detail.
      sheet: {
        durationMs: 260,
        curve: "sheet",
        spring: "gentle",
        frequency: "occasional",
        maxScaleDeviation: 0,
        reducedVariant: "fade",
        haptic: null,
      },
      // Rare = expressive: milestones only, never per-question.
      celebration: {
        durationMs: 520,
        curve: "decelerate",
        spring: "celebration",
        frequency: "rare",
        maxScaleDeviation: 0.08,
        reducedVariant: "static-seal",
        haptic: "success",
      },
    },
    haptic: {
      tap: { kind: "impact-light" },
      select: { kind: "selection" },
      success: { kind: "success" },
      warning: { kind: "warning" },
    },
  },
  effects: completeEffects(
    {
      // Prints decorate heroes with white circles only (10% +
      // 8%); no oversized bleeding icon, and no card border or
      // shadow — surface #150F1F sits flat on #0B0714.
      decorativeIconOpacity: 0,
      decorativeShapeOpacity: 0.1,
      glassBorderWidth: 1,
      // Prints: primary pill / Responder / progress carry the
      // brand g gradient verbatim (only theme that may).
      brandGradientEnabled: true,
      cardBorderWidth: 0,
      shadowOpacity: 0,
      shadowRadius: 0,
      shadowOffsetY: 0,
      cornerCurve: "continuous",
    },
    true,
  ),
  components: completeComponents(),
  // Print area accents + brand stops, verbatim; every entry is
  // AA text on background and surface (5.42-13.46:1).
  subjectPalette: [
    "#7DD3FC",
    "#6EE7B7",
    "#FDBA74",
    "#F9A8D4",
    "#C4B5FD",
    "#5EEAD4",
    "#FF8C00",
    "#FF2D96",
  ],
  areas: {
    // Print stops + accent verbatim; onContainerMuted is the
    // accent tinted toward white only until AA on the lighter
    // stop (see goStudyBrand). container = darker stop.
    home: {
      container: "#1E3A8A",
      gradient: ["#075985", "#1E3A8A"],
      onContainer: goStudyBrand.spark,
      onContainerMuted: "#7DD3FC",
      accent: "#7DD3FC",
      glassSurface,
      glassBorder,
      decorative: goStudyBrand.spark,
    },
    study: {
      container: "#065F46",
      gradient: ["#047857", "#065F46"],
      onContainer: goStudyBrand.spark,
      onContainerMuted: "#C1F5E0",
      accent: "#6EE7B7",
      glassSurface,
      glassBorder,
      decorative: goStudyBrand.spark,
    },
    practice: {
      container: "#831843",
      gradient: ["#BE185D", "#831843"],
      onContainer: goStudyBrand.spark,
      onContainerMuted: "#FCD4EA",
      accent: "#F9A8D4",
      glassSurface,
      glassBorder,
      decorative: goStudyBrand.spark,
    },
    planning: {
      container: "#7C2D12",
      gradient: ["#C2410C", "#7C2D12"],
      onContainer: goStudyBrand.spark,
      onContainerMuted: "#FEEDDB",
      accent: "#FDBA74",
      glassSurface,
      glassBorder,
      decorative: goStudyBrand.spark,
    },
    settings: {
      container: "#134E4A",
      gradient: ["#0F766E", "#134E4A"],
      onContainer: goStudyBrand.spark,
      onContainerMuted: "#B7F6EC",
      accent: "#5EEAD4",
      glassSurface,
      glassBorder,
      decorative: goStudyBrand.spark,
    },
    ai: {
      container: "#4C1D95",
      gradient: ["#6D28D9", "#4C1D95"],
      onContainer: goStudyBrand.spark,
      onContainerMuted: "#D3C8FE",
      accent: "#C4B5FD",
      glassSurface,
      glassBorder,
      decorative: goStudyBrand.spark,
    },
  },
};

/* ------------------------------------------------------------------ */
/* Stage 10 themes. Appearance only: every theme is a complete token  */
/* set over the same structure. Motion/spacing are shared so layout,  */
/* hierarchy and behavior are identical in every theme; typography,  */
/* shape, elevation and effects carry each theme's personality.      */
/* ------------------------------------------------------------------ */

type AreaSeed = readonly [gradient: readonly [string, string], accent: string];

function makeAreas(
  seeds: Record<keyof Theme["areas"], AreaSeed>,
  onContainer: string,
  onContainerMuted: string,
  glass: string,
  border: string,
  decorative: string,
): Theme["areas"] {
  const build = ([gradient, accent]: AreaSeed): AreaTokens => ({
    container: gradient[1],
    gradient,
    onContainer,
    onContainerMuted,
    accent,
    glassSurface: glass,
    glassBorder: border,
    decorative,
  });
  return {
    home: build(seeds.home),
    study: build(seeds.study),
    practice: build(seeds.practice),
    planning: build(seeds.planning),
    settings: build(seeds.settings),
    ai: build(seeds.ai),
  };
}

const darkSemantic = {
  success: "#7BD88F",
  successContainer: "#173D24",
  onSuccessContainer: "#C9F2D4",
  warning: "#F2C94C",
  warningContainer: "#453A12",
  onWarningContainer: "#FBEFC0",
  error: "#F28B82",
  errorContainer: "#4A201D",
  onErrorContainer: "#FFD9D4",
};

const lightSemantic = {
  success: "#146C2E",
  successContainer: "#D3E8D2",
  onSuccessContainer: "#0B3D1A",
  warning: "#7A5A00",
  warningContainer: "#F7E7B4",
  onWarningContainer: "#4A3600",
  error: "#B3261E",
  errorContainer: "#F9DEDC",
  onErrorContainer: "#410E0B",
};

// Pinned literal, not derived from the default theme: the other
// dark themes keep this palette unchanged when the goStudy brand
// palette moves (2026-12-23 icon identity).
const darkPalette = [
  "#60A5FA",
  "#34D399",
  "#FBBF24",
  "#FB7185",
  "#A78BFA",
  "#22D3EE",
  "#FB923C",
  "#A3E635",
] as const;
const lightPalette = [
  "#1D4ED8",
  "#047857",
  "#B45309",
  "#BE123C",
  "#6D28D9",
  "#0E7490",
  "#C2410C",
  "#4D7C0F",
] as const;
const monoPaletteDark = [
  "#E5E5E5",
  "#D4D4D4",
  "#C2C2C2",
  "#B0B0B0",
  "#9E9E9E",
  "#8C8C8C",
  "#7A7A7A",
  "#686868",
] as const;
const monoPaletteLight = [
  "#171717",
  "#262626",
  "#333333",
  "#404040",
  "#4D4D4D",
  "#595959",
  "#666666",
  "#737373",
] as const;

interface ThemeSeed {
  id: string;
  nameKey: string;
  descriptionKey: string;
  dark: boolean;
  colors: ColorSeed;
  areas: Theme["areas"];
  typography?: Partial<TypographyTokens>;
  shape?: ShapeSeed;
  elevation?: ElevationSeed;
  effects?: EffectSeed;
  components?: Partial<ComponentTokens>;
  motion?: MotionTokens;
  subjectPalette?: readonly string[];
}

/**
 * Pinned type base the seven non-default themes inherit from.
 * This is the pre-print default scale, kept literal so retuning
 * the goStudy print typography (display 29 / body 15) cannot
 * silently resize One UI / Liquid Glass / Material / minimalist
 * — each keeps its authentic voice byte-identical.
 */
const inheritedTypographyBase: TypographySeed = {
  fontFamily: "System",
  display: 36,
  title: 28,
  heading: 19,
  body: 16,
  label: 14,
  caption: 12,
  headline: 28,
  letterSpacingDisplay: -0.5,
  letterSpacingTitle: -0.3,
  letterSpacingBody: 0,
  letterSpacingLabel: 0.1,
  lineHeightMultiplier: 1.35,
};

function makeTheme(seed: ThemeSeed): Theme {
  return {
    id: seed.id,
    nameKey: seed.nameKey,
    descriptionKey: seed.descriptionKey,
    dark: seed.dark,
    colors: completeColors(seed.colors, seed.dark),
    // Reading tokens re-derive from this theme's own body size
    // inside completeTypography.
    typography: completeTypography({
      ...inheritedTypographyBase,
      ...seed.typography,
    } as TypographySeed),
    shape: seed.shape ? completeShape(seed.shape) : initialDarkTheme.shape,
    spacing: initialDarkTheme.spacing,
    elevation: seed.elevation ? completeElevation(seed.elevation) : initialDarkTheme.elevation,
    motion: seed.motion ?? initialDarkTheme.motion,
    effects: seed.effects ? completeEffects(seed.effects, seed.dark) : initialDarkTheme.effects,
    components: completeComponents(seed.components),
    subjectPalette: seed.subjectPalette ?? (seed.dark ? darkPalette : lightPalette),
    areas: seed.areas,
  };
}

/**
 * One UI 9.0 motion voice: Samsung's own basic path interpolator
 * cubic-bezier(0.22, 0.25, 0, 1) carries selection, card and
 * entrance (the shared defaults borrow M3 emphasized/decelerate
 * there); the sheet already rides the One UI curve. Durations and
 * springs stay the shared, device-judged values — 9.0 changes the
 * curve voice, not the tempo.
 */
const oneUiMotion: MotionTokens = {
  ...initialDarkTheme.motion,
  intent: {
    ...initialDarkTheme.motion.intent,
    selection: { ...initialDarkTheme.motion.intent.selection, curve: "oneUi" },
    card: { ...initialDarkTheme.motion.intent.card, curve: "oneUi" },
    entrance: { ...initialDarkTheme.motion.intent.entrance, curve: "oneUi" },
  },
};

/** Shared One UI 9.0 geometry/components (dark + light pair). */
const oneUiComponents: Partial<ComponentTokens> = {
  // Neutral focus blocks: no area gradient in this theme only;
  // color lives in the icon tile and accent (Gabriel, sketches).
  cardStyle: "neutral",
  segmentedStyle: "one-ui",
  // Static Samsung blue, as sketched: the wallpaper dynamic accent
  // would repaint the approved #0381FE/#0072DE (and the neutral
  // capsule must never take a wallpaper color).
  dynamicColor: "none",
  navigationBorderWidth: 0,
  buttonHeight: 52,
  buttonPaddingHorizontal: 24,
  buttonLabelSize: 16,
  buttonLabelWeight: "700",
  chipHeight: 40,
  chipPaddingHorizontal: 16,
  chipLabelWeight: "600",
  // Island ~82% of the window width, small bottom margin, no
  // hard border; 4 tabs + labels inside the neutral capsule.
  islandMargin: 20,
  islandWidthFraction: 0.82,
  islandMinHeight: 64,
  islandPadding: 6,
  tabMinHeight: 52,
  screenMargin: 20,
  cardPadding: 20,
  switchStyle: "one-ui",
  groupedList: true,
  collapsingTitle: true,
  bottomSearch: true,
  textFieldStyle: "borderless",
  // Thick 9.0 sliders with a circular thumb; thin progress.
  sliderTrackHeight: 14,
  sliderThumbSize: 28,
  progressTrackHeight: 5,
  textFieldRadius: 28,
  listInnerRadius: 26,
  listOuterRadius: 26,
};

const oneUiShape: ShapeSeed = {
  extraSmall: 10,
  small: 14,
  medium: 22,
  large: 30,
  extraLarge: 38,
  full: 999,
  card: 26,
  hero: 30,
  chip: 999,
  button: 999,
  island: 999,
  tile: 14,
};

const oneUiTypography: Partial<TypographyTokens> = {
  display: 30,
  title: 24,
  heading: 18,
  headline: 22,
  body: 16,
  label: 14,
  caption: 12,
  letterSpacingDisplay: -0.4,
  letterSpacingTitle: -0.2,
  // 600/700 hierarchy; the print 800 never renders in this theme.
  maxFontWeight: 700,
};

/**
 * Samsung One UI 9.0, dark (Gabriel approved the 14 sketch boards,
 * 2027-01-01): true-black viewing area, neutral #171717 focus
 * blocks, grouped Settings-style lists, Samsung blue #0381FE,
 * neutral selection capsule (island + segmented, never blue) and
 * a translucent frosted island/sheet with strong backdrop blur
 * and no refraction. Filled/chip-selected use the light Samsung
 * blue #0072DE because white on #0381FE measures 3.77:1 (fails
 * AA); white on #0072DE is 4.71:1. The island tint alpha 0.86
 * keeps muted tab labels AA even over a white card scrolling
 * behind it (worst case, contrast-matrix tested).
 */
export const oneUiDarkTheme = makeTheme({
  id: "one-ui-dark",
  nameKey: "settings.themeOneUiDark",
  descriptionKey: "settings.themeOneUiDarkDesc",
  dark: true,
  motion: oneUiMotion,
  typography: oneUiTypography,
  shape: oneUiShape,
  elevation: { level0: 0, level1: 0, level2: 1, level3: 3, level4: 5, level5: 8 },
  effects: {
    decorativeIconOpacity: 0,
    decorativeShapeOpacity: 0,
    glassBorderWidth: 0,
    // Strong frosted blur as sketched; degrade paths (low-end,
    // reduce transparency, Expo Go) solidify/translucify instead.
    blurIntensity: 70,
    blurTint: "dark",
    frostedBlur: true,
    gradientEnabled: false,
    cardBorderWidth: 0,
    specularWidth: 0,
    cornerCurve: "continuous",
    shadowOpacity: 0.3,
    shadowRadius: 18,
    shadowOffsetY: 6,
  },
  components: oneUiComponents,
  colors: {
    background: "#000000",
    surface: "#171717",
    surfaceElevated: "#212121",
    onSurface: "#FAFAFA",
    onSurfaceMuted: "#B5B5B5",
    primary: "#0381FE",
    onPrimary: "#001429",
    primaryContainer: "#0A2E52",
    onPrimaryContainer: "#D6EAF8",
    secondary: "#A8C7FA",
    onSecondary: "#0A2A52",
    secondaryContainer: "#262626",
    onSecondaryContainer: "#FAFAFA",
    ...darkSemantic,
    surfaceVariant: "#262626",
    onSurfaceVariant: "#E3E3E6",
    outline: "#7A7A80",
    divider: "#2B2B2B",
    glassSurface: "rgba(255,255,255,0.14)",
    glassBorder: "rgba(255,255,255,0.16)",
    onGlass: "#FFFFFF",
    ctaSurface: "#FFFFFF",
    onCtaSurface: "#111318",
    islandSurface: "rgba(28,28,28,0.86)",
    islandBorder: "rgba(255,255,255,0.08)",
    islandSelected: "#4A4A4F",
    onIslandSelected: "#FFFFFF",
    badgeSurface: "rgba(0,0,0,0.25)",
    onBadgeSurface: "#FFFFFF",
    surfaceDim: "#000000",
    surfaceBright: "#333333",
    surfaceContainerLowest: "#000000",
    surfaceContainerLow: "#171717",
    surfaceContainer: "#1C1C1C",
    surfaceContainerHigh: "#262626",
    surfaceContainerHighest: "#2E2E2E",
    outlineVariant: "#2B2B2B",
    filledButton: "#0072DE",
    onFilledButton: "#FFFFFF",
    tonalButton: "#262626",
    onTonalButton: "#FAFAFA",
    outlinedButtonSurface: "#1C1C1C",
    onOutlinedButton: "#FAFAFA",
    outlinedButtonBorder: "#7A7A80",
    chipSurface: "#262626",
    onChipSurface: "#FAFAFA",
    chipBorder: "#7A7A80",
    chipSelectedSurface: "#0072DE",
    onChipSelectedSurface: "#FFFFFF",
    sheetSurface: "rgba(23,23,23,0.88)",
  },
  areas: makeAreas(
    {
      home: [["#1C1C1C", "#171717"], "#0381FE"],
      study: [["#1C1C1C", "#171717"], "#2E9E5B"],
      practice: [["#1C1C1C", "#171717"], "#F04438"],
      planning: [["#1C1C1C", "#171717"], "#E8590C"],
      settings: [["#1C1C1C", "#171717"], "#00A3A3"],
      ai: [["#1C1C1C", "#171717"], "#BF5AF2"],
    },
    "#FAFAFA",
    "#B5B5B5",
    "rgba(255,255,255,0.14)",
    "rgba(255,255,255,0.16)",
    "#FAFAFA",
  ),
});

/**
 * Samsung One UI 9.0, light: soft gray viewing area (#F2F2F7),
 * white interaction cards/grouped lists, Samsung blue #0072DE on
 * filled/chip/accent surfaces. The primary TEXT token is the
 * deeper shade #0068CC: #0072DE text on the gray canvas measures
 * 4.22:1 (fails AA), #0068CC measures 4.89:1 there and 5.45:1 on
 * white cards. Neutral capsule #E3E3EA with ink label; frosted
 * island/sheet alphas keep ink + muted AA over black content
 * scrolling behind (worst case, contrast-matrix tested).
 */
export const oneUiLightTheme = makeTheme({
  id: "one-ui-light",
  nameKey: "settings.themeOneUiLight",
  descriptionKey: "settings.themeOneUiLightDesc",
  dark: false,
  motion: oneUiMotion,
  typography: oneUiTypography,
  shape: oneUiShape,
  elevation: { level0: 0, level1: 1, level2: 2, level3: 4, level4: 6, level5: 8 },
  effects: {
    decorativeIconOpacity: 0,
    decorativeShapeOpacity: 0,
    glassBorderWidth: 0,
    blurIntensity: 70,
    blurTint: "light",
    frostedBlur: true,
    gradientEnabled: false,
    cardBorderWidth: 0,
    specularWidth: 0,
    cornerCurve: "continuous",
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffsetY: 6,
  },
  components: oneUiComponents,
  colors: {
    background: "#F2F2F7",
    surface: "#FFFFFF",
    surfaceElevated: "#FFFFFF",
    onSurface: "#111114",
    onSurfaceMuted: "#4A4A52",
    primary: "#0068CC",
    onPrimary: "#FFFFFF",
    primaryContainer: "#D6EAF8",
    onPrimaryContainer: "#0A2A52",
    secondary: "#33546E",
    onSecondary: "#FFFFFF",
    secondaryContainer: "#E9E9EF",
    onSecondaryContainer: "#111114",
    ...lightSemantic,
    surfaceVariant: "#E9E9EF",
    onSurfaceVariant: "#333338",
    outline: "#6E6E76",
    divider: "#E3E3EA",
    glassSurface: "rgba(255,255,255,0.55)",
    glassBorder: "rgba(17,17,20,0.10)",
    onGlass: "#111114",
    ctaSurface: "#111318",
    onCtaSurface: "#FFFFFF",
    islandSurface: "rgba(255,255,255,0.86)",
    islandBorder: "rgba(17,17,20,0.06)",
    islandSelected: "#E3E3EA",
    onIslandSelected: "#111114",
    badgeSurface: "rgba(255,255,255,0.88)",
    onBadgeSurface: "#111114",
    surfaceDim: "#E9E9EF",
    surfaceBright: "#FFFFFF",
    surfaceContainerLowest: "#FFFFFF",
    surfaceContainerLow: "#FFFFFF",
    surfaceContainer: "#F7F7FA",
    surfaceContainerHigh: "#EFEFF4",
    surfaceContainerHighest: "#E9E9EF",
    outlineVariant: "#E3E3EA",
    filledButton: "#0072DE",
    onFilledButton: "#FFFFFF",
    tonalButton: "#E9E9EF",
    onTonalButton: "#111114",
    outlinedButtonSurface: "#FFFFFF",
    onOutlinedButton: "#111114",
    outlinedButtonBorder: "#6E6E76",
    chipSurface: "#FFFFFF",
    onChipSurface: "#111114",
    chipBorder: "#6E6E76",
    chipSelectedSurface: "#0072DE",
    onChipSelectedSurface: "#FFFFFF",
    sheetSurface: "rgba(255,255,255,0.90)",
  },
  areas: makeAreas(
    {
      home: [["#FFFFFF", "#FFFFFF"], "#0068CC"],
      study: [["#FFFFFF", "#FFFFFF"], "#0B7A43"],
      practice: [["#FFFFFF", "#FFFFFF"], "#C81E1E"],
      planning: [["#FFFFFF", "#FFFFFF"], "#B54708"],
      settings: [["#FFFFFF", "#FFFFFF"], "#027A7A"],
      ai: [["#FFFFFF", "#FFFFFF"], "#6941C6"],
    },
    "#111114",
    "#4A4A52",
    "rgba(255,255,255,0.55)",
    "rgba(17,17,20,0.10)",
    "#111114",
  ),
});

/**
 * Liquid Glass motion voice (Pilot A): an authentic theme moves
 * like itself, not like the default. Sheet on the Apple sheet
 * curve cubic-bezier(0.32,0.72,0,1) — ~90% of the travel in the
 * first 100ms, then a soft settle — with backdrop done at 180ms
 * and shell opacity at 200ms so content reads before the shell
 * settles; exit 180ms accelerate. Press/celebration springs settle
 * calmly (zeta ~0.6 / ~0.5), no Duolingo bounce. Apple publishes
 * behavior, not constants: these are starting values for device
 * judgment. Island untouched.
 */
const liquidGlassMotion: MotionTokens = {
  ...initialDarkTheme.motion,
  curve: {
    ...initialDarkTheme.motion.curve,
    sheet: [0.32, 0.72, 0, 1],
    // Pilot B flip, Liquid Glass voice: calmer settle.
    flip: [0.45, 0.05, 0.25, 1],
  },
  spring: {
    ...initialDarkTheme.motion.spring,
    press: { damping: 22, stiffness: 340, mass: 1 },
    celebration: { damping: 16, stiffness: 260, mass: 1 },
  },
  sheet: {
    enterMs: 260,
    exitMs: 180,
    backdropMs: 180,
    shellOpacityMs: 200,
    lowEndMs: 200,
    reducedMs: 80,
    riseDp: 56,
    // Drag return: calm Apple settle, no bounce (zeta ~0.81).
    returnSpring: { damping: 28, stiffness: 300, mass: 1 },
    // Pilot P3 origin morph: calm Apple settle (zeta ~0.82,
    // settle ~340ms), barely-there overshoot.
    morphSpring: { damping: 23.19, stiffness: 200, mass: 1 },
  },
  // Liquid Glass accordion (Pilot D1): Apple sheet curve, calmer
  // 260ms opening; inner fade completes at ~200ms (200/260) so
  // content reads before the height settles, like the gaveta
  // shell opacity. Content stays neutral/opaque — no new glass.
  accordion: {
    ...initialDarkTheme.motion.accordion,
    expandMs: 260,
    chevronMs: 220,
    expandCurve: "sheet",
    chevronCurve: "sheet",
    fadeFraction: 200 / 260,
  },
  // Pilot P1: entry settles on the calm Apple spring (same
  // physics as the sheet drag return, zeta ~0.81).
  entrance: {
    ...initialDarkTheme.motion.entrance,
    spring: { damping: 28, stiffness: 300, mass: 1 },
  },
  intent: {
    ...initialDarkTheme.motion.intent,
    sheet: { ...initialDarkTheme.motion.intent.sheet, durationMs: 260, curve: "sheet" },
    // Pilot P1: the One UI path interpolator was leaking into
    // Liquid Glass through the shared press/transition intents;
    // both ride the Apple sheet curve in this theme.
    press: { ...initialDarkTheme.motion.intent.press, curve: "sheet" },
    transition: { ...initialDarkTheme.motion.intent.transition, curve: "sheet" },
  },
};

/**
 * Liquid Glass (Apple WWDC25 material, adapted to Android/Expo Go):
 * REAL translucency, not opaque blue cards. Surfaces are low-alpha
 * rgba, a colorful ambient gradient + blobs sit behind every screen
 * and show through, and expo-blur BlurViews (intensity token below,
 * ultra-thin dark tint so the tint layer stays clear) blur whatever
 * scrolls underneath the island/cards/hero/chips. Specular top-edge
 * highlights + bright hairline borders catch the light like glass.
 * Fallback where blur is unavailable (Android < 31): the same
 * translucent surfaces over the ambient background, no BlurView.
 */
export const liquidGlassTheme = makeTheme({
  id: "liquid-glass",
  nameKey: "settings.themeLiquidGlass",
  descriptionKey: "settings.themeLiquidGlassDesc",
  dark: true,
  motion: liquidGlassMotion,
  typography: {
    display: 34,
    title: 28,
    heading: 20,
    headline: 24,
    body: 17,
    label: 15,
    letterSpacingDisplay: -0.5,
    letterSpacingTitle: -0.4,
    lineHeightMultiplier: 1.4,
  },
  shape: {
    extraSmall: 12,
    small: 16,
    medium: 24,
    large: 34,
    extraLarge: 42,
    full: 999,
    card: 34,
    hero: 42,
    chip: 999,
    button: 999,
    island: 999,
    tile: 20,
  },
  elevation: { level0: 0, level1: 0, level2: 0, level3: 2, level4: 4, level5: 6 },
  effects: {
    decorativeIconOpacity: 0.22,
    decorativeShapeOpacity: 0.16,
    glassBorderWidth: 1,
    blurIntensity: 45,
    blurTint: "systemUltraThinMaterialDark",
    translucent: true,
    gradientEnabled: true,
    ambientColors: ["#1D4ED8", "#7C3AED", "#DB2777", "#0D9488"],
    ambientOpacity: 0.38,
    specularWidth: 1.5,
    cardBorderWidth: 1,
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffsetY: 10,
    cornerCurve: "continuous",
  },
  components: {
    cardStyle: "glass",
    chipStyle: "glass",
    dynamicColor: "ios-system",
    // iOS controls: 50pt capsule buttons, 40pt glass chips,
    // floating tab bar inset 16 with ~64pt height (HIG iOS 26).
    buttonHeight: 50,
    buttonPaddingHorizontal: 22,
    buttonLabelSize: 17,
    buttonLabelWeight: "600",
    chipHeight: 40,
    chipPaddingHorizontal: 16,
    chipLabelWeight: "600",
    islandMargin: 16,
    islandMinHeight: 64,
    islandPadding: 6,
    tabMinHeight: 52,
    screenMargin: 20,
    cardPadding: 20,
    switchStyle: "ios",
  },
  colors: {
    background: "#050A18",
    // Apple layer criterion: these are CONTENT surfaces, so they
    // are standard material — neutral, substantially opaque,
    // legible over any ambient stop. Liquid Glass translucency
    // lives only in islandSurface / filledButton (floating layer).
    surface: "rgba(26,36,56,0.78)",
    surfaceElevated: "rgba(34,46,70,0.84)",
    surfaceDim: "rgba(18,26,44,0.72)",
    surfaceBright: "rgba(44,58,84,0.88)",
    surfaceContainerLowest: "rgba(16,24,42,0.68)",
    surfaceContainerLow: "rgba(24,34,54,0.76)",
    surfaceContainer: "rgba(30,42,64,0.80)",
    surfaceContainerHigh: "rgba(38,52,78,0.84)",
    surfaceContainerHighest: "rgba(48,64,92,0.88)",
    onSurface: "#FFFFFF",
    // Slice 3 M6: muted/placeholder must stay AA on every glass
    // tier composited over the brightest ambient stop.
    onSurfaceMuted: "#EAF2FF",
    primary: "#C4DBFF",
    onPrimary: "#061A3A",
    primaryContainer: "rgba(30,80,170,0.55)",
    onPrimaryContainer: "#EAF2FF",
    secondary: "#F5C6FE",
    onSecondary: "#4A044E",
    secondaryContainer: "rgba(140,40,160,0.50)",
    onSecondaryContainer: "#FAE8FF",
    tertiary: "#A5E3FD",
    onTertiary: "#082F49",
    tertiaryContainer: "rgba(10,90,140,0.55)",
    onTertiaryContainer: "#E0F2FE",
    ...darkSemantic,
    // Slice 3 M6: semantic text on glass cards needs brighter
    // values than the opaque dark themes (worst ambient backdrop).
    success: "#95E6A8",
    warning: "#F7D774",
    error: "#FFC9C2",
    surfaceVariant: "rgba(40,54,80,0.80)",
    onSurfaceVariant: "#EAF2FF",
    outline: "rgba(255,255,255,0.38)",
    outlineVariant: "rgba(255,255,255,0.20)",
    divider: "rgba(255,255,255,0.16)",
    glassSurface: "rgba(255,255,255,0.14)",
    glassBorder: "rgba(255,255,255,0.22)",
    onGlass: "#FFFFFF",
    specular: "rgba(255,255,255,0.75)",
    ctaSurface: "rgba(255,255,255,0.92)",
    onCtaSurface: "#0A1E42",
    // Floating surfaces (island/FAB/return pill) sit over SCROLLED
    // CONTENT, not just the ambient background: over a white card
    // the old 0.38 alpha measured 2.0-2.3:1. Darker glass at
    // 0.59 alpha keeps translucency (<0.6) and AA over white
    // (muted 4.65:1, white 5.24:1; matrix-tested over white).
    islandSurface: "rgba(2,6,18,0.59)",
    islandBorder: "rgba(255,255,255,0.40)",
    // Was white 0.25: selected white label measured 1.82:1 over
    // bright content. Saturated blue glass stays AA floating.
    islandSelected: "rgba(0,90,210,0.65)",
    onIslandSelected: "#FFFFFF",
    // Dark glass badge: white badge text stays AA over every
    // gradient stop + ambient (white-tint badge failed at ~3.5).
    badgeSurface: "rgba(0,0,0,0.42)",
    onBadgeSurface: "#FFFFFF",
    inverseSurface: "rgba(255,255,255,0.92)",
    inverseOnSurface: "#0A1E42",
    inversePrimary: "#0A84FF",
    stateHover: "rgba(255,255,255,0.10)",
    stateFocus: "rgba(255,255,255,0.14)",
    statePressed: "rgba(255,255,255,0.16)",
    // FAB/return pill float over content: 0.58 bright blue over
    // white measured 2.11:1 for the white label. Deeper blue at
    // 0.88 is still tinted glass and AA over white (4.92:1).
    filledButton: "rgba(0,90,210,0.88)",
    onFilledButton: "#FFFFFF",
    tonalButton: "rgba(40,54,80,0.82)",
    onTonalButton: "#FFFFFF",
    outlinedButtonSurface: "rgba(26,36,56,0.62)",
    onOutlinedButton: "#FFFFFF",
    outlinedButtonBorder: "rgba(255,255,255,0.38)",
    chipSurface: "rgba(30,42,64,0.80)",
    onChipSurface: "#FFFFFF",
    chipBorder: "rgba(255,255,255,0.30)",
    chipSelectedSurface: "rgba(0,90,210,0.92)",
    onChipSelectedSurface: "#FFFFFF",
    // Regular glass sheet (drawers): frosted tint over a strong
    // backdrop blur (16dp in GlassSheet), NOT near-opaque paint.
    // 0.92 alpha (2026-12-27 device) erased the refraction
    // entirely — Gabriel: "Não está liquid glass, apenas o botão
    // azul ficou". At 0.68 the blurred luminance/color of the
    // content behind shows through while the blur (not the tint)
    // keeps question text illegible. Expo Go / low-end have no
    // blur, so GlassSheet boosts this alpha there (withAlpha).
    sheetSurface: "rgba(20,30,50,0.68)",
  },
  // Translucent vivid glass gradients: color tints the glass while
  // the ambient background and blur remain visible through the card.
  areas: makeAreas(
    {
      home: [["rgba(30,80,200,0.82)", "rgba(24,64,170,0.68)"], "#BFDBFE"],
      study: [["rgba(4,120,84,0.82)", "rgba(3,96,68,0.68)"], "#A7F3D0"],
      practice: [["rgba(185,28,100,0.82)", "rgba(155,20,78,0.68)"], "#FBCFE8"],
      planning: [["rgba(198,70,8,0.82)", "rgba(165,56,8,0.68)"], "#FDE68A"],
      settings: [["rgba(10,120,112,0.82)", "rgba(12,96,90,0.68)"], "#99F6E4"],
      ai: [["rgba(104,48,200,0.82)", "rgba(90,34,180,0.68)"], "#DDD6FE"],
    },
    "#FFFFFF",
    "#EDF3FF",
    "rgba(255,255,255,0.16)",
    "rgba(255,255,255,0.28)",
    "#FFFFFF",
  ),
});

/**
 * Liquid Glass, light appearance — the iOS system light/dark pair
 * for the "system" pseudo-theme on iOS (not a ninth picker entry:
 * the picker keeps the eight named themes; system follows the OS).
 * Same material rules as the dark glass: translucent tiers over a
 * pastel ambient, specular rim, continuous corners; dark ink text
 * on frosted white glass.
 */
export const liquidGlassLightTheme = makeTheme({
  id: "liquid-glass-light",
  nameKey: "settings.themeLiquidGlass",
  descriptionKey: "settings.themeLiquidGlassDesc",
  dark: false,
  motion: liquidGlassMotion,
  typography: {
    display: 34,
    title: 28,
    heading: 20,
    headline: 24,
    body: 17,
    label: 15,
    letterSpacingDisplay: -0.5,
    letterSpacingTitle: -0.4,
    lineHeightMultiplier: 1.4,
  },
  shape: {
    extraSmall: 12,
    small: 16,
    medium: 24,
    large: 34,
    extraLarge: 42,
    full: 999,
    card: 34,
    hero: 42,
    chip: 999,
    button: 999,
    island: 999,
    tile: 20,
  },
  elevation: { level0: 0, level1: 0, level2: 0, level3: 2, level4: 4, level5: 6 },
  effects: {
    decorativeIconOpacity: 0.14,
    decorativeShapeOpacity: 0.12,
    glassBorderWidth: 1,
    blurIntensity: 45,
    blurTint: "systemUltraThinMaterialLight",
    translucent: true,
    gradientEnabled: true,
    ambientColors: ["#BFDBFE", "#DDD6FE", "#FBCFE8", "#99F6E4"],
    ambientOpacity: 0.34,
    specularWidth: 1.5,
    cardBorderWidth: 1,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffsetY: 10,
    cornerCurve: "continuous",
  },
  components: {
    cardStyle: "glass",
    chipStyle: "glass",
    dynamicColor: "ios-system",
    buttonHeight: 50,
    buttonPaddingHorizontal: 22,
    buttonLabelSize: 17,
    buttonLabelWeight: "600",
    chipHeight: 40,
    chipPaddingHorizontal: 16,
    chipLabelWeight: "600",
    islandMargin: 16,
    islandMinHeight: 64,
    islandPadding: 6,
    tabMinHeight: 52,
    screenMargin: 20,
    cardPadding: 20,
    switchStyle: "ios",
  },
  colors: {
    background: "#EDF1F7",
    surface: "rgba(255,255,255,0.86)",
    surfaceElevated: "rgba(255,255,255,0.92)",
    surfaceDim: "rgba(226,234,246,0.82)",
    surfaceBright: "rgba(255,255,255,0.96)",
    surfaceContainerLowest: "rgba(255,255,255,0.78)",
    surfaceContainerLow: "rgba(255,255,255,0.84)",
    surfaceContainer: "rgba(255,255,255,0.88)",
    surfaceContainerHigh: "rgba(255,255,255,0.92)",
    surfaceContainerHighest: "rgba(255,255,255,0.96)",
    onSurface: "#10243E",
    onSurfaceMuted: "#33475E",
    primary: "#0057B8",
    onPrimary: "#FFFFFF",
    primaryContainer: "rgba(160,205,255,0.72)",
    onPrimaryContainer: "#0A2A52",
    secondary: "#A21CAF",
    onSecondary: "#FFFFFF",
    secondaryContainer: "rgba(245,200,255,0.72)",
    onSecondaryContainer: "#4A044E",
    tertiary: "#0369A1",
    onTertiary: "#FFFFFF",
    tertiaryContainer: "rgba(180,230,255,0.72)",
    onTertiaryContainer: "#082F49",
    ...lightSemantic,
    surfaceVariant: "rgba(240,245,252,0.90)",
    onSurfaceVariant: "#1E344E",
    outline: "rgba(16,36,62,0.45)",
    outlineVariant: "rgba(16,36,62,0.20)",
    divider: "rgba(16,36,62,0.14)",
    glassSurface: "rgba(255,255,255,0.72)",
    glassBorder: "rgba(16,36,62,0.18)",
    onGlass: "#10243E",
    specular: "rgba(255,255,255,0.95)",
    ctaSurface: "rgba(16,36,62,0.92)",
    onCtaSurface: "#FFFFFF",
    // Floating island over scrolled content: frosted white at
    // 0.72 keeps dark labels AA over dark cards underneath.
    islandSurface: "rgba(248,250,253,0.72)",
    islandBorder: "rgba(16,36,62,0.16)",
    islandSelected: "rgba(0,90,210,0.88)",
    onIslandSelected: "#FFFFFF",
    badgeSurface: "rgba(255,255,255,0.65)",
    onBadgeSurface: "#10243E",
    inverseSurface: "rgba(10,25,47,0.92)",
    inverseOnSurface: "#FFFFFF",
    inversePrimary: "#7FB8FF",
    stateHover: "rgba(16,36,62,0.06)",
    stateFocus: "rgba(16,36,62,0.08)",
    statePressed: "rgba(16,36,62,0.10)",
    filledButton: "rgba(0,90,210,0.88)",
    onFilledButton: "#FFFFFF",
    tonalButton: "rgba(240,245,252,0.92)",
    onTonalButton: "#10243E",
    outlinedButtonSurface: "rgba(255,255,255,0.72)",
    onOutlinedButton: "#10243E",
    outlinedButtonBorder: "rgba(16,36,62,0.45)",
    chipSurface: "rgba(255,255,255,0.88)",
    onChipSurface: "#10243E",
    chipBorder: "rgba(16,36,62,0.40)",
    chipSelectedSurface: "rgba(0,90,210,0.95)",
    onChipSelectedSurface: "#FFFFFF",
    sheetSurface: "rgba(248,250,253,0.74)",
  },
  areas: makeAreas(
    {
      home: [["rgba(147,197,253,0.55)", "rgba(96,165,250,0.38)"], "#1D4ED8"],
      study: [["rgba(110,231,183,0.55)", "rgba(52,211,153,0.38)"], "#047857"],
      practice: [["rgba(249,168,212,0.55)", "rgba(244,114,182,0.38)"], "#BE185D"],
      planning: [["rgba(253,186,116,0.55)", "rgba(251,146,60,0.38)"], "#C2410C"],
      settings: [["rgba(94,234,212,0.55)", "rgba(45,212,191,0.38)"], "#0F766E"],
      ai: [["rgba(196,181,253,0.55)", "rgba(167,139,250,0.38)"], "#6D28D9"],
    },
    "#10243E",
    "#33475E",
    "rgba(255,255,255,0.72)",
    "rgba(16,36,62,0.18)",
    "#10243E",
  ),
});

/* ------------------------------------------------------------------ */
/* Material 3 Expressive (Google criteria, researched 2026-12-26    */
/* from design.google, m3.material.io and Android Developers).      */
/* Expressive is an expansion of M3: emphasized type, motion        */
/* physics, expanded shape scale, vibrant/dynamic color and         */
/* updated components. Hero moments stay rare (1-2 per product);    */
/* reading surfaces (question stem/alternatives) never become       */
/* decorative shape-library canvases.                               */
/* ------------------------------------------------------------------ */

const materialTypeScale: MaterialTypeScale = {
  displayLarge: { fontSize: 57, lineHeight: 64, fontWeight: "400", letterSpacing: -0.25 },
  displayMedium: { fontSize: 45, lineHeight: 52, fontWeight: "400", letterSpacing: 0 },
  displaySmall: { fontSize: 36, lineHeight: 44, fontWeight: "400", letterSpacing: 0 },
  headlineLarge: { fontSize: 32, lineHeight: 40, fontWeight: "400", letterSpacing: 0 },
  headlineMedium: { fontSize: 28, lineHeight: 36, fontWeight: "400", letterSpacing: 0 },
  headlineSmall: { fontSize: 24, lineHeight: 32, fontWeight: "400", letterSpacing: 0 },
  titleLarge: { fontSize: 22, lineHeight: 28, fontWeight: "400", letterSpacing: 0 },
  titleMedium: { fontSize: 16, lineHeight: 24, fontWeight: "500", letterSpacing: 0.15 },
  titleSmall: { fontSize: 14, lineHeight: 20, fontWeight: "500", letterSpacing: 0.1 },
  bodyLarge: { fontSize: 16, lineHeight: 24, fontWeight: "400", letterSpacing: 0.5 },
  bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: "400", letterSpacing: 0.25 },
  bodySmall: { fontSize: 12, lineHeight: 16, fontWeight: "400", letterSpacing: 0.4 },
  labelLarge: { fontSize: 14, lineHeight: 20, fontWeight: "500", letterSpacing: 0.1 },
  labelMedium: { fontSize: 12, lineHeight: 16, fontWeight: "500", letterSpacing: 0.5 },
  labelSmall: { fontSize: 11, lineHeight: 16, fontWeight: "500", letterSpacing: 0.5 },
};

/** Emphasized = same size/line-height, one weight step up
    (400->500, 500->700). Never 800 as the Material voice. */
const materialEmphasizedTypeScale: MaterialTypeScale = Object.fromEntries(
  Object.entries(materialTypeScale).map(([role, style]) => [
    role,
    { ...style, fontWeight: style.fontWeight === "400" ? "500" : "700" },
  ]),
) as MaterialTypeScale;

/**
 * Motion physics converted from the official damping-ratio /
 * stiffness pairs (mass 1, damping coefficient = 2*zeta*sqrt(k)):
 * spatial fast zeta .6 k800, default .8 k380, slow .8 k200;
 * effects fast/default/slow zeta 1.0 k3800/1600/800.
 */
const materialMotion: MotionTokens = {
  ...initialDarkTheme.motion,
  curve: {
    ...initialDarkTheme.motion.curve,
    // Container entering: emphasized-decelerate (Google criterion).
    sheet: [0.05, 0.7, 0.1, 1],
    // Pilot B flip, Material voice: M3 standard easing.
    flip: [0.4, 0, 0.2, 1],
  },
  // Gaveta Material: 300ms emphasized-decelerate in (medium band),
  // 200ms emphasized-accelerate (curve.accelerate) out. Drag
  // return is spatialDefault physics, like spring.gentle here.
  sheet: {
    enterMs: 300,
    exitMs: 200,
    backdropMs: 300,
    shellOpacityMs: 300,
    lowEndMs: 200,
    reducedMs: 80,
    riseDp: 56,
    returnSpring: { damping: 31.19, stiffness: 380, mass: 1 },
    // Pilot P3 origin morph: spatial physics (zeta 0.80,
    // settle ~315ms) — container transform, Google's register.
    morphSpring: { damping: 24.79, stiffness: 240, mass: 1 },
  },
  // Material accordion (Pilot D1): 300ms emphasized-decelerate
  // in (medium band), 200ms emphasized-accelerate out, chevron
  // 250ms emphasized. Height never overshoots — a spatial spring
  // would bounce every sibling below; the Expressive voice is
  // duration/curve, not a quique.
  accordion: {
    ...initialDarkTheme.motion.accordion,
    expandMs: 300,
    collapseMs: 200,
    chevronMs: 250,
    expandCurve: "decelerate",
    chevronCurve: "emphasized",
  },
  scheme: {
    spatialFast: { damping: 33.94, stiffness: 800, mass: 1 },
    spatialDefault: { damping: 31.19, stiffness: 380, mass: 1 },
    spatialSlow: { damping: 22.63, stiffness: 200, mass: 1 },
    effectsFast: { damping: 123.29, stiffness: 3800, mass: 1 },
    effectsDefault: { damping: 80, stiffness: 1600, mass: 1 },
    effectsSlow: { damping: 56.57, stiffness: 800, mass: 1 },
  },
  spring: {
    // Press/selection stay spatialFast; larger movement
    // (feedback/celebration, Pilot A) steps down to spatialDefault,
    // the calmer degree Google reserves for bigger travel.
    press: { damping: 33.94, stiffness: 800, mass: 1 },
    pop: { damping: 33.94, stiffness: 800, mass: 1 },
    gentle: { damping: 31.19, stiffness: 380, mass: 1 },
    celebration: { damping: 31.19, stiffness: 380, mass: 1 },
  },
  // Shape morph carries press feedback; squash stays near-invisible
  // and there is no Duolingo depth-collapse shift in Material.
  // Pilot P1 hierarchy keeps the ranks but no bloom: the MD3
  // ripple/state layer is Material's touch light.
  press: {
    scale: 0.99,
    translateY: 0,
    heroScale: 0.995,
    hierarchy: {
      primary: { ...initialDarkTheme.motion.press.hierarchy.primary, bloom: false },
      secondary: initialDarkTheme.motion.press.hierarchy.secondary,
      // Pilot P4: Responder gel without bloom — ripple is the light.
      responder: { ...initialDarkTheme.motion.press.hierarchy.responder, bloom: false },
      answer: initialDarkTheme.motion.press.hierarchy.answer,
    },
  },
  // Pilot P1 entry: spatialDefault physics, like spring.gentle.
  entrance: {
    ...initialDarkTheme.motion.entrance,
    spring: { damping: 31.19, stiffness: 380, mass: 1 },
  },
  intent: {
    ...initialDarkTheme.motion.intent,
    press: {
      ...initialDarkTheme.motion.intent.press,
      curve: "emphasized",
      maxScaleDeviation: 0.01,
    },
    selection: { ...initialDarkTheme.motion.intent.selection, maxScaleDeviation: 0.01 },
    // Feedback = spatialDefault (gentle carries those physics here);
    // press above stays spatialFast.
    feedback: { ...initialDarkTheme.motion.intent.feedback, spring: "gentle" },
    card: { ...initialDarkTheme.motion.intent.card, curve: "emphasized", spring: "gentle" },
    transition: { ...initialDarkTheme.motion.intent.transition, curve: "emphasized" },
    sheet: { ...initialDarkTheme.motion.intent.sheet, durationMs: 300, curve: "sheet" },
    celebration: {
      ...initialDarkTheme.motion.intent.celebration,
      curve: "emphasized",
      spring: "celebration",
    },
  },
};

const materialShape: ShapeSeed = {
  none: 0,
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  largeIncreased: 20,
  extraLarge: 28,
  extraLargeIncreased: 32,
  extraExtraLarge: 48,
  full: 999,
  // Expressive card = medium 12; hero/sheet tier = 32.
  card: 12,
  hero: 32,
  // Filter/input chip unselected = 12, selected morphs to full.
  chip: 12,
  button: 999,
  island: 999,
  tile: 12,
};

const materialComponents: Partial<ComponentTokens> = {
  cardStyle: "tonal",
  segmentedStyle: "segmented",
  chipStyle: "outlined",
  dynamicColor: "material-you",
  expressive: true,
  // Small button is the default: 40dp, 16dp horizontal padding
  // (24dp is no longer recommended), labelLarge 14/500.
  buttonHeight: 40,
  buttonPaddingHorizontal: 16,
  buttonLabelSize: 14,
  buttonLabelWeight: "500",
  buttonSizes: { xs: 32, s: 40, m: 56, l: 96, xl: 136 },
  buttonPressedRadius: 12,
  buttonSquareRadius: 12,
  chipHeight: 32,
  chipPaddingHorizontal: 8,
  chipLabelWeight: "500",
  chipSelectedRadius: 999,
  progressTrackHeight: 4,
  textFieldRadius: 999,
  listInnerRadius: 4,
  listOuterRadius: 16,
  switchHandleOff: 16,
  switchHandleOn: 24,
  switchHandlePressed: 28,
  iconButtonSize: 40,
  iconButtonSquareRadius: 12,
  iconButtonPressedRadius: 8,
  navigationBorderWidth: 0,
  // Gabriel's approved wide tonal island, full-segment indicator
  // covering icon + label: kept, not reverted to stock bar.
  islandMargin: 16,
  islandMinHeight: 68,
  islandPadding: 6,
  tabMinHeight: 56,
  navigationIconSize: 24,
  navigationIconSlotHeight: 32,
  screenMargin: 16,
  cardPadding: 16,
  // Responder = filled medium button (56dp) above the island.
  responderHeight: 56,
  stateLayer: true,
  switchStyle: "material",
};

const materialTypography: Partial<TypographyTokens> = {
  // Roboto is the Material voice; on Samsung "System" resolves to
  // One UI Sans, which is not Material. Device check still required.
  fontFamily: "Roboto",
  display: 36,
  title: 28,
  heading: 22,
  headline: 28,
  body: 16,
  label: 14,
  caption: 12,
  letterSpacingDisplay: 0,
  letterSpacingTitle: 0,
  letterSpacingBody: 0.5,
  letterSpacingLabel: 0.1,
  lineHeightMultiplier: 1.5,
  scale: materialTypeScale,
  emphasizedScale: materialEmphasizedTypeScale,
};

/**
 * Material 3 Expressive, dark (seed #6750A4 fallback): exact MD3 tonal (seed #6750A4): exact MD3 tonal
 * roles — primary #D0BCFF, surface-container ladder
 * #0F0D13/#1D1B20/#211F26/#2B2930/#36343B, outline #938F99 /
 * outlineVariant #49454F — flat tonal cards (no gradients, no
 * decoration), MD3 shape scale, tonal elevation, state layers,
 * island full-segment indicator in secondaryContainer.
 */
export const materialDarkTheme = makeTheme({
  id: "material-dark",
  nameKey: "settings.themeMaterialDark",
  descriptionKey: "settings.themeMaterialDarkDesc",
  dark: true,
  typography: materialTypography,
  shape: materialShape,
  motion: materialMotion,
  elevation: { level0: 0, level1: 1, level2: 3, level3: 6, level4: 8, level5: 12 },
  effects: {
    decorativeIconOpacity: 0,
    decorativeShapeOpacity: 0,
    glassBorderWidth: 1,
    gradientEnabled: false,
    cardBorderWidth: 1,
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffsetY: 2,
  },
  components: materialComponents,
  subjectPalette: [
    "#D0BCFF",
    "#CCC2DC",
    "#EFB8C8",
    "#D0BCFF",
    "#CCC2DC",
    "#EFB8C8",
    "#D0BCFF",
    "#CCC2DC",
  ],
  colors: {
    background: "#141218",
    surface: "#141218",
    surfaceElevated: "#211F26",
    surfaceDim: "#141218",
    surfaceBright: "#3B383E",
    surfaceContainerLowest: "#0F0D13",
    surfaceContainerLow: "#1D1B20",
    surfaceContainer: "#211F26",
    surfaceContainerHigh: "#2B2930",
    surfaceContainerHighest: "#36343B",
    onSurface: "#E6E0E9",
    onSurfaceMuted: "#CAC4D0",
    primary: "#D0BCFF",
    onPrimary: "#381E72",
    primaryContainer: "#4F378B",
    onPrimaryContainer: "#EADDFF",
    secondary: "#CCC2DC",
    onSecondary: "#332D41",
    secondaryContainer: "#4A4458",
    onSecondaryContainer: "#E8DEF8",
    tertiary: "#EFB8C8",
    onTertiary: "#492532",
    tertiaryContainer: "#633B48",
    onTertiaryContainer: "#FFD8E4",
    ...darkSemantic,
    error: "#FFB4AB",
    onError: "#690005",
    errorContainer: "#93000A",
    onErrorContainer: "#FFDAD6",
    surfaceVariant: "#49454F",
    onSurfaceVariant: "#CAC4D0",
    outline: "#938F99",
    outlineVariant: "#49454F",
    divider: "#49454F",
    glassSurface: "#36343B",
    glassBorder: "#49454F",
    onGlass: "#E6E0E9",
    ctaSurface: "#D0BCFF",
    onCtaSurface: "#381E72",
    islandSurface: "#211F26",
    islandBorder: "transparent",
    islandSelected: "#4A4458",
    onIslandSelected: "#E8DEF8",
    badgeSurface: "#4A4458",
    onBadgeSurface: "#E8DEF8",
    inverseSurface: "#E6E0E9",
    inverseOnSurface: "#322F35",
    inversePrimary: "#6750A4",
    onBackground: "#E6E0E9",
    surfaceTint: "#D0BCFF",
    primaryFixed: "#EADDFF",
    primaryFixedDim: "#D0BCFF",
    onPrimaryFixed: "#21005D",
    onPrimaryFixedVariant: "#4F378B",
    secondaryFixed: "#E8DEF8",
    secondaryFixedDim: "#CCC2DC",
    onSecondaryFixed: "#1D192B",
    onSecondaryFixedVariant: "#4A4458",
    tertiaryFixed: "#FFD8E4",
    tertiaryFixedDim: "#EFB8C8",
    onTertiaryFixed: "#31111D",
    onTertiaryFixedVariant: "#633B48",
    stateHover: "rgba(230,224,233,0.08)",
    stateFocus: "rgba(230,224,233,0.10)",
    statePressed: "rgba(230,224,233,0.10)",
    filledButton: "#D0BCFF",
    onFilledButton: "#381E72",
    tonalButton: "#4A4458",
    onTonalButton: "#E8DEF8",
    outlinedButtonSurface: "transparent",
    onOutlinedButton: "#D0BCFF",
    outlinedButtonBorder: "#938F99",
    chipSurface: "transparent",
    onChipSurface: "#CAC4D0",
    chipBorder: "#49454F",
    chipSelectedSurface: "#4A4458",
    onChipSelectedSurface: "#E8DEF8",
  },
  // Flat tonal containers (both gradient stops equal): primary /
  // secondary / tertiary / error containers + surface tiers.
  areas: makeAreas(
    {
      home: [["#4F378B", "#4F378B"], "#D0BCFF"],
      study: [["#4A4458", "#4A4458"], "#CCC2DC"],
      practice: [["#633B48", "#633B48"], "#EFB8C8"],
      planning: [["#2B2930", "#2B2930"], "#CCC2DC"],
      settings: [["#2B2930", "#2B2930"], "#CAC4D0"],
      ai: [["#4F378B", "#4F378B"], "#D0BCFF"],
    },
    "#EADDFF",
    "#CAC4D0",
    "#36343B",
    "#49454F",
    "#E6E0E9",
  ),
});

/**
 * Material 3 Expressive, light (seed #6750A4): primary
 * #6750A4, surface #FEF7FF, container ladder
 * #FFFFFF/#F7F2FA/#F3EDF7/#ECE6F0/#E6E0E9, outline #79747E /
 * outlineVariant #CAC4D0. Filled button = primary, tonal =
 * secondaryContainer, outlined = transparent + outline; chips are
 * outlined (small 8 radius), selected = secondaryContainer;
 * island = surfaceContainer capsule, full-segment indicator.
 */
export const materialLightTheme = makeTheme({
  id: "material-light",
  nameKey: "settings.themeMaterialLight",
  descriptionKey: "settings.themeMaterialLightDesc",
  dark: false,
  typography: materialTypography,
  shape: materialShape,
  motion: materialMotion,
  elevation: { level0: 0, level1: 1, level2: 3, level3: 6, level4: 8, level5: 12 },
  effects: {
    decorativeIconOpacity: 0,
    decorativeShapeOpacity: 0,
    glassBorderWidth: 1,
    gradientEnabled: false,
    cardBorderWidth: 1,
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffsetY: 2,
  },
  components: materialComponents,
  subjectPalette: [
    "#6750A4",
    "#625B71",
    "#7D5260",
    "#6750A4",
    "#625B71",
    "#7D5260",
    "#6750A4",
    "#625B71",
  ],
  colors: {
    background: "#FEF7FF",
    surface: "#FEF7FF",
    surfaceElevated: "#F3EDF7",
    surfaceDim: "#DED8E1",
    surfaceBright: "#FEF7FF",
    surfaceContainerLowest: "#FFFFFF",
    surfaceContainerLow: "#F7F2FA",
    surfaceContainer: "#F3EDF7",
    surfaceContainerHigh: "#ECE6F0",
    surfaceContainerHighest: "#E6E0E9",
    onSurface: "#1D1B20",
    onSurfaceMuted: "#49454F",
    primary: "#6750A4",
    onPrimary: "#FFFFFF",
    primaryContainer: "#EADDFF",
    onPrimaryContainer: "#21005D",
    secondary: "#625B71",
    onSecondary: "#FFFFFF",
    secondaryContainer: "#E8DEF8",
    onSecondaryContainer: "#1D192B",
    tertiary: "#7D5260",
    onTertiary: "#FFFFFF",
    tertiaryContainer: "#FFD8E4",
    onTertiaryContainer: "#31111D",
    ...lightSemantic,
    error: "#BA1A1A",
    onError: "#FFFFFF",
    errorContainer: "#FFDAD6",
    onErrorContainer: "#410002",
    surfaceVariant: "#E7E0EC",
    onSurfaceVariant: "#49454F",
    outline: "#79747E",
    outlineVariant: "#CAC4D0",
    divider: "#CAC4D0",
    glassSurface: "#E6E0E9",
    glassBorder: "#CAC4D0",
    onGlass: "#1D1B20",
    ctaSurface: "#6750A4",
    onCtaSurface: "#FFFFFF",
    islandSurface: "#F3EDF7",
    islandBorder: "transparent",
    islandSelected: "#E8DEF8",
    onIslandSelected: "#1D192B",
    badgeSurface: "#E8DEF8",
    onBadgeSurface: "#1D192B",
    inverseSurface: "#322F35",
    inverseOnSurface: "#F5EFF7",
    inversePrimary: "#D0BCFF",
    onBackground: "#1D1B20",
    surfaceTint: "#6750A4",
    primaryFixed: "#EADDFF",
    primaryFixedDim: "#D0BCFF",
    onPrimaryFixed: "#21005D",
    onPrimaryFixedVariant: "#4F378B",
    secondaryFixed: "#E8DEF8",
    secondaryFixedDim: "#CCC2DC",
    onSecondaryFixed: "#1D192B",
    onSecondaryFixedVariant: "#4A4458",
    tertiaryFixed: "#FFD8E4",
    tertiaryFixedDim: "#EFB8C8",
    onTertiaryFixed: "#31111D",
    onTertiaryFixedVariant: "#633B48",
    stateHover: "rgba(29,27,32,0.08)",
    stateFocus: "rgba(29,27,32,0.10)",
    statePressed: "rgba(29,27,32,0.10)",
    filledButton: "#6750A4",
    onFilledButton: "#FFFFFF",
    tonalButton: "#E8DEF8",
    onTonalButton: "#1D192B",
    outlinedButtonSurface: "transparent",
    onOutlinedButton: "#6750A4",
    outlinedButtonBorder: "#79747E",
    chipSurface: "transparent",
    onChipSurface: "#49454F",
    chipBorder: "#CAC4D0",
    chipSelectedSurface: "#E8DEF8",
    onChipSelectedSurface: "#1D192B",
  },
  areas: makeAreas(
    {
      home: [["#EADDFF", "#EADDFF"], "#6750A4"],
      study: [["#E8DEF8", "#E8DEF8"], "#625B71"],
      practice: [["#FFD8E4", "#FFD8E4"], "#7D5260"],
      planning: [["#ECE6F0", "#ECE6F0"], "#625B71"],
      settings: [["#ECE6F0", "#ECE6F0"], "#49454F"],
      ai: [["#EADDFF", "#EADDFF"], "#6750A4"],
    },
    "#21005D",
    "#49454F",
    "#FFFFFF",
    "#CAC4D0",
    "#1D1B20",
  ),
});

/**
 * Minimalist motion voice (Pilot C B, proportional celebrations):
 * flat celebrates flat. The celebration ceiling keeps its 520ms
 * duration but calms the deviation 8% -> 3% on the gentle spring,
 * and repeated feedback drops 3% -> 2% — the same moments, spoken
 * in this theme's register. The drag-return spring (Pilot B1) is
 * contained, practically no overshoot (zeta ~0.84). Everything
 * else inherits; components ask for the intent and never branch
 * by theme id.
 */
const minimalistMotion: MotionTokens = {
  ...initialDarkTheme.motion,
  // Minimalist accordion (Pilot D1): contained — 180/140ms
  // standard curve, chevron 160ms, no inner slide (height+fade).
  accordion: {
    ...initialDarkTheme.motion.accordion,
    expandMs: 180,
    collapseMs: 140,
    chevronMs: 160,
    expandCurve: "standard",
    chevronCurve: "standard",
    slideDp: 0,
  },
  sheet: {
    ...initialDarkTheme.motion.sheet,
    returnSpring: { damping: 30, stiffness: 320, mass: 1 },
    // Pilot P3 origin morph: contained (zeta ~0.86, settle
    // ~305ms), practically no overshoot.
    morphSpring: { damping: 25.51, stiffness: 220, mass: 1 },
  },
  // Pilot P1 hierarchy, contained: primary presses at 60%
  // deviation with no bloom (flatness is the voice); answer
  // keeps the shared flat <200ms timing in every theme.
  press: {
    ...initialDarkTheme.motion.press,
    hierarchy: {
      primary: {
        ...initialDarkTheme.motion.press.hierarchy.primary,
        deviationScale: 0.6,
        depthScale: 0.5,
        bloom: false,
      },
      secondary: initialDarkTheme.motion.press.hierarchy.secondary,
      // Pilot P4: Responder contained — flat timing, no bloom/depth.
      responder: {
        ...initialDarkTheme.motion.press.hierarchy.responder,
        deviationScale: 0.4,
        depthScale: 0,
        bloom: false,
        release: "timing" as const,
        releaseMs: 110,
      },
      answer: initialDarkTheme.motion.press.hierarchy.answer,
    },
  },
  // Pilot P1 entry: contained spring, practically no overshoot
  // (zeta ~0.84, same physics as the drag return).
  entrance: {
    ...initialDarkTheme.motion.entrance,
    spring: { damping: 30, stiffness: 320, mass: 1 },
  },
  intent: {
    ...initialDarkTheme.motion.intent,
    // Pilot P1: no One UI curve leak — press/transition ride
    // the standard curve in this theme.
    press: { ...initialDarkTheme.motion.intent.press, curve: "standard" },
    transition: { ...initialDarkTheme.motion.intent.transition, curve: "standard" },
    feedback: {
      ...initialDarkTheme.motion.intent.feedback,
      maxScaleDeviation: 0.02,
    },
    celebration: {
      ...initialDarkTheme.motion.intent.celebration,
      spring: "gentle",
      maxScaleDeviation: 0.03,
    },
  },
};

/**
 * Minimalist dark: near-monochrome, no decoration, high
 * contrast. Signature pilot palette (2027-01-02): bg
 * #0A0A0A, ink #F5F5F5, muted #A3A3A3, hairline #282828,
 * surface/island #161616/#181818 — pure-gray equivalents
 * of the pilot's warm-neutral tokens, so semantics stay
 * truly mono (r=g=b) and AA holds.
 */
export const minimalistDarkTheme = makeTheme({
  id: "minimalist-dark",
  nameKey: "settings.themeMinimalistDark",
  descriptionKey: "settings.themeMinimalistDarkDesc",
  dark: true,
  motion: minimalistMotion,
  typography: {
    display: 30,
    title: 24,
    heading: 17,
    headline: 20,
    body: 15,
    label: 13,
    letterSpacingDisplay: 0,
    letterSpacingTitle: 0,
    letterSpacingLabel: 0,
    lineHeightMultiplier: 1.45,
  },
  shape: {
    extraSmall: 2,
    small: 4,
    medium: 8,
    large: 12,
    extraLarge: 16,
    full: 999,
    card: 12,
    hero: 16,
    chip: 8,
    button: 8,
    island: 999,
    tile: 8,
  },
  elevation: { level0: 0, level1: 0, level2: 0, level3: 0, level4: 0, level5: 0 },
  // Flat: no gradients, no decoration, no shadow — hairlines only.
  effects: {
    decorativeIconOpacity: 0,
    decorativeShapeOpacity: 0,
    glassBorderWidth: 1,
    gradientEnabled: false,
    cardBorderWidth: 1,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffsetY: 0,
  },
  components: {
    cardStyle: "flat",
    chipStyle: "outlined",
    buttonHeight: 48,
    buttonPaddingHorizontal: 20,
    buttonLabelSize: 15,
    buttonLabelWeight: "600",
    chipHeight: 36,
    chipPaddingHorizontal: 14,
    chipLabelWeight: "600",
    islandMargin: 16,
    islandMinHeight: 56,
    islandPadding: 4,
    tabMinHeight: 48,
    screenMargin: 20,
    cardPadding: 16,
    responderHeight: 48,
    switchStyle: "flat",
  },
  subjectPalette: monoPaletteDark,
  colors: {
    background: "#0A0A0A",
    surface: "#161616",
    surfaceElevated: "#1C1C1C",
    onSurface: "#F5F5F5",
    onSurfaceMuted: "#A3A3A3",
    primary: "#FFFFFF",
    onPrimary: "#000000",
    primaryContainer: "#262626",
    onPrimaryContainer: "#FFFFFF",
    secondary: "#D4D4D4",
    onSecondary: "#111111",
    secondaryContainer: "#262626",
    onSecondaryContainer: "#FFFFFF",
    // Truly mono: success/warning/error are gray steps; the
    // check/cross/seal + label carry the meaning.
    success: "#E5E5E5",
    successContainer: "#262626",
    onSuccessContainer: "#FFFFFF",
    warning: "#C9C9C9",
    warningContainer: "#222222",
    onWarningContainer: "#F5F5F5",
    error: "#FFFFFF",
    // Gray override: completeColors defaults dark onError
    // to Material red #690005, breaking the mono palette.
    onError: "#000000",
    errorContainer: "#333333",
    onErrorContainer: "#FFFFFF",
    surfaceVariant: "#222222",
    onSurfaceVariant: "#E5E5E5",
    outline: "#7A7A7A",
    divider: "#282828",
    glassSurface: "rgba(255,255,255,0.10)",
    glassBorder: "rgba(255,255,255,0.25)",
    onGlass: "#FFFFFF",
    ctaSurface: "#FFFFFF",
    onCtaSurface: "#000000",
    islandSurface: "#181818",
    islandBorder: "#282828",
    islandSelected: "#FFFFFF",
    onIslandSelected: "#000000",
    badgeSurface: "rgba(255,255,255,0.14)",
    onBadgeSurface: "#FFFFFF",
    surfaceDim: "#000000",
    surfaceBright: "#222222",
    surfaceContainerLowest: "#000000",
    surfaceContainerLow: "#111111",
    surfaceContainer: "#161616",
    surfaceContainerHigh: "#1A1A1A",
    surfaceContainerHighest: "#222222",
    outlineVariant: "#282828",
    filledButton: "#FFFFFF",
    onFilledButton: "#000000",
    tonalButton: "#222222",
    onTonalButton: "#FFFFFF",
    outlinedButtonSurface: "transparent",
    onOutlinedButton: "#FFFFFF",
    outlinedButtonBorder: "#7A7A7A",
    chipSurface: "transparent",
    onChipSurface: "#E5E5E5",
    chipBorder: "#7A7A7A",
    chipSelectedSurface: "#FFFFFF",
    onChipSelectedSurface: "#000000",
  },
  areas: makeAreas(
    {
      home: [["#1C1C1C", "#1C1C1C"], "#FFFFFF"],
      study: [["#191919", "#191919"], "#FFFFFF"],
      practice: [["#202020", "#202020"], "#FFFFFF"],
      planning: [["#1B1B1B", "#1B1B1B"], "#FFFFFF"],
      settings: [["#171717", "#171717"], "#FFFFFF"],
      ai: [["#1E1E1E", "#1E1E1E"], "#FFFFFF"],
    },
    "#FFFFFF",
    "#D9D9D9",
    "rgba(255,255,255,0.10)",
    "rgba(255,255,255,0.25)",
    "#FFFFFF",
  ),
});

/**
 * Minimalist light: paper white, ink black, no decoration.
 * Signature pilot palette: bg #FAFAFA, ink #111111, muted
 * #525252, hairline #E2E2E2, surface/island white.
 */
export const minimalistLightTheme = makeTheme({
  id: "minimalist-light",
  nameKey: "settings.themeMinimalistLight",
  descriptionKey: "settings.themeMinimalistLightDesc",
  dark: false,
  motion: minimalistMotion,
  typography: {
    display: 30,
    title: 24,
    heading: 17,
    headline: 20,
    body: 15,
    label: 13,
    letterSpacingDisplay: 0,
    letterSpacingTitle: 0,
    letterSpacingLabel: 0,
    lineHeightMultiplier: 1.45,
  },
  shape: {
    extraSmall: 2,
    small: 4,
    medium: 8,
    large: 12,
    extraLarge: 16,
    full: 999,
    card: 12,
    hero: 16,
    chip: 8,
    button: 8,
    island: 999,
    tile: 8,
  },
  elevation: { level0: 0, level1: 0, level2: 0, level3: 0, level4: 0, level5: 0 },
  effects: {
    decorativeIconOpacity: 0,
    decorativeShapeOpacity: 0,
    glassBorderWidth: 1,
    gradientEnabled: false,
    cardBorderWidth: 1,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffsetY: 0,
  },
  components: {
    cardStyle: "flat",
    chipStyle: "outlined",
    buttonHeight: 48,
    buttonPaddingHorizontal: 20,
    buttonLabelSize: 15,
    buttonLabelWeight: "600",
    chipHeight: 36,
    chipPaddingHorizontal: 14,
    chipLabelWeight: "600",
    islandMargin: 16,
    islandMinHeight: 56,
    islandPadding: 4,
    tabMinHeight: 48,
    screenMargin: 20,
    cardPadding: 16,
    responderHeight: 48,
    switchStyle: "flat",
  },
  subjectPalette: monoPaletteLight,
  colors: {
    background: "#FAFAFA",
    surface: "#FFFFFF",
    surfaceElevated: "#FFFFFF",
    onSurface: "#111111",
    onSurfaceMuted: "#525252",
    primary: "#111111",
    onPrimary: "#FFFFFF",
    primaryContainer: "#E8E8E8",
    onPrimaryContainer: "#111111",
    secondary: "#333333",
    onSecondary: "#FFFFFF",
    secondaryContainer: "#E8E8E8",
    onSecondaryContainer: "#111111",
    success: "#262626",
    successContainer: "#E8E8E8",
    onSuccessContainer: "#111111",
    warning: "#404040",
    warningContainer: "#EBEBEB",
    onWarningContainer: "#171717",
    error: "#000000",
    onError: "#FFFFFF",
    errorContainer: "#DEDEDE",
    onErrorContainer: "#000000",
    surfaceVariant: "#EBEBEB",
    onSurfaceVariant: "#262626",
    outline: "#8A8A8A",
    divider: "#E2E2E2",
    glassSurface: "rgba(255,255,255,0.6)",
    glassBorder: "rgba(17,17,17,0.18)",
    onGlass: "#111111",
    ctaSurface: "#111111",
    onCtaSurface: "#FAFAFA",
    islandSurface: "#FFFFFF",
    islandBorder: "#E2E2E2",
    islandSelected: "#111111",
    onIslandSelected: "#FFFFFF",
    badgeSurface: "rgba(255,255,255,0.7)",
    onBadgeSurface: "#111111",
    surfaceDim: "#E8E8E8",
    surfaceBright: "#FFFFFF",
    surfaceContainerLowest: "#FFFFFF",
    surfaceContainerLow: "#F5F5F5",
    surfaceContainer: "#F0F0F0",
    surfaceContainerHigh: "#EBEBEB",
    surfaceContainerHighest: "#E0E0E0",
    outlineVariant: "#E2E2E2",
    filledButton: "#111111",
    onFilledButton: "#FAFAFA",
    tonalButton: "#EBEBEB",
    onTonalButton: "#111111",
    outlinedButtonSurface: "transparent",
    onOutlinedButton: "#111111",
    outlinedButtonBorder: "#8A8A8A",
    chipSurface: "transparent",
    onChipSurface: "#262626",
    chipBorder: "#8A8A8A",
    chipSelectedSurface: "#111111",
    onChipSelectedSurface: "#FFFFFF",
  },
  areas: makeAreas(
    {
      home: [["#DEDEDE", "#DEDEDE"], "#111111"],
      study: [["#DADADA", "#DADADA"], "#111111"],
      practice: [["#E1E1E1", "#E1E1E1"], "#111111"],
      planning: [["#DDDDDD", "#DDDDDD"], "#111111"],
      settings: [["#D8D8D8", "#D8D8D8"], "#111111"],
      ai: [["#E0E0E0", "#E0E0E0"], "#111111"],
    },
    "#111111",
    "#3D3D3D",
    "rgba(255,255,255,0.6)",
    "rgba(17,17,17,0.18)",
    "#111111",
  ),
});

export const themes: readonly Theme[] = [
  initialDarkTheme,
  oneUiDarkTheme,
  oneUiLightTheme,
  liquidGlassTheme,
  materialDarkTheme,
  materialLightTheme,
  minimalistDarkTheme,
  minimalistLightTheme,
];

/** Pseudo theme id: follow the OS light/dark setting + platform. */
export const SYSTEM_THEME_ID = "system";

/**
 * System theme follows the platform's own design language:
 * iOS -> Liquid Glass light/dark pair (iOS system colors applied
 * in the mobile layer), Android/other -> One UI pair (Samsung
 * palette / wallpaper dynamic accent applied in the mobile
 * layer). Material You dynamic color lives in the Material
 * themes themselves, so choosing Material on any Android 12+
 * device follows the wallpaper palette.
 */
export function resolveTheme(id: string, systemDark: boolean, platform = "android"): Theme {
  if (id === SYSTEM_THEME_ID) {
    if (platform === "ios") return systemDark ? liquidGlassTheme : liquidGlassLightTheme;
    return systemDark ? oneUiDarkTheme : oneUiLightTheme;
  }
  return getTheme(id);
}

/* ------------------------------------------------------------------ */
/* Dynamic color role maps (pure data; the mobile layer turns these */
/* into RN PlatformColor values with the static token as fallback,  */
/* so Expo Go / old OS versions degrade to the static palette and   */
/* never crash). Android resource names are the AOSP dynamic-color  */
/* tonal palettes (Android 12+, system_accent1/2/3 + neutral1/2,   */
/* tone = 100 - step/10). MD3 role tones: dark primary 80 /         */
/* onPrimary 20 / container 30 / onContainer 90; light 40/100/90/10 */
/* ------------------------------------------------------------------ */

export type DynamicRoleMap = Partial<Record<keyof ColorTokens, string>>;

export const ANDROID_DYNAMIC_ROLES: { dark: DynamicRoleMap; light: DynamicRoleMap } = {
  dark: {
    primary: "@android:color/system_accent1_200",
    onPrimary: "@android:color/system_accent1_800",
    primaryContainer: "@android:color/system_accent1_700",
    onPrimaryContainer: "@android:color/system_accent1_100",
    secondary: "@android:color/system_accent2_200",
    onSecondary: "@android:color/system_accent2_800",
    secondaryContainer: "@android:color/system_accent2_700",
    onSecondaryContainer: "@android:color/system_accent2_100",
    tertiary: "@android:color/system_accent3_200",
    onTertiary: "@android:color/system_accent3_800",
    tertiaryContainer: "@android:color/system_accent3_700",
    onTertiaryContainer: "@android:color/system_accent3_100",
    background: "@android:color/system_neutral1_900",
    surface: "@android:color/system_neutral1_900",
    surfaceDim: "@android:color/system_neutral1_900",
    surfaceBright: "@android:color/system_neutral1_700",
    surfaceContainerLowest: "@android:color/system_neutral1_1000",
    surfaceContainerLow: "@android:color/system_neutral1_900",
    sheetSurface: "@android:color/system_neutral1_900",
    surfaceContainer: "@android:color/system_neutral1_800",
    surfaceContainerHigh: "@android:color/system_neutral1_800",
    surfaceContainerHighest: "@android:color/system_neutral1_700",
    surfaceElevated: "@android:color/system_neutral1_800",
    surfaceVariant: "@android:color/system_neutral2_700",
    onSurface: "@android:color/system_neutral1_100",
    onSurfaceMuted: "@android:color/system_neutral2_200",
    onSurfaceVariant: "@android:color/system_neutral2_200",
    outline: "@android:color/system_neutral2_400",
    outlineVariant: "@android:color/system_neutral2_700",
    divider: "@android:color/system_neutral2_700",
    islandSurface: "@android:color/system_neutral1_800",
    islandSelected: "@android:color/system_accent2_700",
    onIslandSelected: "@android:color/system_accent2_100",
    filledButton: "@android:color/system_accent1_200",
    onFilledButton: "@android:color/system_accent1_800",
    tonalButton: "@android:color/system_accent2_700",
    onTonalButton: "@android:color/system_accent2_100",
    onOutlinedButton: "@android:color/system_accent1_200",
    outlinedButtonBorder: "@android:color/system_neutral2_400",
    chipSurface: "transparent",
    onChipSurface: "@android:color/system_neutral2_200",
    chipBorder: "@android:color/system_neutral2_700",
    chipSelectedSurface: "@android:color/system_accent2_700",
    onChipSelectedSurface: "@android:color/system_accent2_100",
    ctaSurface: "@android:color/system_accent1_200",
    onCtaSurface: "@android:color/system_accent1_800",
    badgeSurface: "@android:color/system_accent2_700",
    onBadgeSurface: "@android:color/system_accent2_100",
    inverseSurface: "@android:color/system_neutral1_100",
    inverseOnSurface: "@android:color/system_neutral1_800",
    inversePrimary: "@android:color/system_accent1_600",
  },
  light: {
    primary: "@android:color/system_accent1_600",
    onPrimary: "@android:color/system_accent1_0",
    primaryContainer: "@android:color/system_accent1_100",
    onPrimaryContainer: "@android:color/system_accent1_900",
    secondary: "@android:color/system_accent2_600",
    onSecondary: "@android:color/system_accent2_0",
    secondaryContainer: "@android:color/system_accent2_100",
    onSecondaryContainer: "@android:color/system_accent2_900",
    tertiary: "@android:color/system_accent3_600",
    onTertiary: "@android:color/system_accent3_0",
    tertiaryContainer: "@android:color/system_accent3_100",
    onTertiaryContainer: "@android:color/system_accent3_900",
    background: "@android:color/system_neutral1_10",
    surface: "@android:color/system_neutral1_10",
    surfaceDim: "@android:color/system_neutral1_100",
    surfaceBright: "@android:color/system_neutral1_10",
    surfaceContainerLowest: "@android:color/system_neutral1_0",
    surfaceContainerLow: "@android:color/system_neutral1_50",
    sheetSurface: "@android:color/system_neutral1_50",
    surfaceContainer: "@android:color/system_neutral1_50",
    surfaceContainerHigh: "@android:color/system_neutral1_100",
    surfaceContainerHighest: "@android:color/system_neutral1_100",
    surfaceElevated: "@android:color/system_neutral1_50",
    surfaceVariant: "@android:color/system_neutral2_100",
    onSurface: "@android:color/system_neutral1_900",
    onSurfaceMuted: "@android:color/system_neutral2_700",
    onSurfaceVariant: "@android:color/system_neutral2_700",
    outline: "@android:color/system_neutral2_500",
    outlineVariant: "@android:color/system_neutral2_100",
    divider: "@android:color/system_neutral2_100",
    islandSurface: "@android:color/system_neutral1_50",
    islandSelected: "@android:color/system_accent2_100",
    onIslandSelected: "@android:color/system_accent2_900",
    filledButton: "@android:color/system_accent1_600",
    onFilledButton: "@android:color/system_accent1_0",
    tonalButton: "@android:color/system_accent2_100",
    onTonalButton: "@android:color/system_accent2_900",
    onOutlinedButton: "@android:color/system_accent1_600",
    outlinedButtonBorder: "@android:color/system_neutral2_500",
    chipSurface: "transparent",
    onChipSurface: "@android:color/system_neutral2_700",
    chipBorder: "@android:color/system_neutral2_100",
    chipSelectedSurface: "@android:color/system_accent2_100",
    onChipSelectedSurface: "@android:color/system_accent2_900",
    ctaSurface: "@android:color/system_accent1_600",
    onCtaSurface: "@android:color/system_accent1_0",
    badgeSurface: "@android:color/system_accent2_100",
    onBadgeSurface: "@android:color/system_accent2_900",
    inverseSurface: "@android:color/system_neutral1_800",
    inverseOnSurface: "@android:color/system_neutral1_50",
    inversePrimary: "@android:color/system_accent1_200",
  },
};

/**
 * Android 14+ (API 34) exact Material role resources. Unlike the
 * API 31-33 tonal-palette approximation above, these are the
 * system's own resolved roles (including the user's contrast
 * setting), so surface-container steps and fixed roles do not
 * collapse. Fixed roles intentionally have no dark/light suffix:
 * they keep the same tone in both appearances.
 */
function exactAndroidRoles(appearance: "dark" | "light"): DynamicRoleMap {
  const role = (name: string) => `@android:color/system_${name}_${appearance}`;
  const fixed = (name: string) => `@android:color/system_${name}`;
  return {
    primary: role("primary"),
    onPrimary: role("on_primary"),
    primaryContainer: role("primary_container"),
    onPrimaryContainer: role("on_primary_container"),
    secondary: role("secondary"),
    onSecondary: role("on_secondary"),
    secondaryContainer: role("secondary_container"),
    onSecondaryContainer: role("on_secondary_container"),
    tertiary: role("tertiary"),
    onTertiary: role("on_tertiary"),
    tertiaryContainer: role("tertiary_container"),
    onTertiaryContainer: role("on_tertiary_container"),
    error: role("error"),
    onError: role("on_error"),
    errorContainer: role("error_container"),
    onErrorContainer: role("on_error_container"),
    background: role("background"),
    onBackground: role("on_background"),
    surface: role("surface"),
    onSurface: role("on_surface"),
    surfaceVariant: role("surface_variant"),
    onSurfaceVariant: role("on_surface_variant"),
    onSurfaceMuted: role("on_surface_variant"),
    surfaceDim: role("surface_dim"),
    surfaceBright: role("surface_bright"),
    surfaceContainerLowest: role("surface_container_lowest"),
    surfaceContainerLow: role("surface_container_low"),
    sheetSurface: role("surface_container_low"),
    surfaceContainer: role("surface_container"),
    surfaceContainerHigh: role("surface_container_high"),
    surfaceContainerHighest: role("surface_container_highest"),
    surfaceElevated: role("surface_container"),
    outline: role("outline"),
    outlineVariant: role("outline_variant"),
    divider: role("outline_variant"),
    inverseSurface: role("inverse_surface"),
    inverseOnSurface: role("inverse_on_surface"),
    inversePrimary: role("inverse_primary"),
    surfaceTint: role("primary"),
    primaryFixed: fixed("primary_fixed"),
    primaryFixedDim: fixed("primary_fixed_dim"),
    onPrimaryFixed: fixed("on_primary_fixed"),
    onPrimaryFixedVariant: fixed("on_primary_fixed_variant"),
    secondaryFixed: fixed("secondary_fixed"),
    secondaryFixedDim: fixed("secondary_fixed_dim"),
    onSecondaryFixed: fixed("on_secondary_fixed"),
    onSecondaryFixedVariant: fixed("on_secondary_fixed_variant"),
    tertiaryFixed: fixed("tertiary_fixed"),
    tertiaryFixedDim: fixed("tertiary_fixed_dim"),
    onTertiaryFixed: fixed("on_tertiary_fixed"),
    onTertiaryFixedVariant: fixed("on_tertiary_fixed_variant"),
    islandSurface: role("surface_container"),
    islandSelected: role("secondary_container"),
    onIslandSelected: role("on_secondary_container"),
    filledButton: role("primary"),
    onFilledButton: role("on_primary"),
    tonalButton: role("secondary_container"),
    onTonalButton: role("on_secondary_container"),
    onOutlinedButton: role("primary"),
    outlinedButtonBorder: role("outline"),
    onChipSurface: role("on_surface_variant"),
    chipBorder: role("outline_variant"),
    chipSelectedSurface: role("secondary_container"),
    onChipSelectedSurface: role("on_secondary_container"),
    ctaSurface: role("primary"),
    onCtaSurface: role("on_primary"),
    badgeSurface: role("secondary_container"),
    onBadgeSurface: role("on_secondary_container"),
    glassSurface: role("surface_container_highest"),
    glassBorder: role("outline_variant"),
    onGlass: role("on_surface"),
  };
}
export const ANDROID_DYNAMIC_ROLES_EXACT: { dark: DynamicRoleMap; light: DynamicRoleMap } = {
  dark: exactAndroidRoles("dark"),
  light: exactAndroidRoles("light"),
};

/**
 * One UI dynamic accent: Samsung's Color Palette (One UI 4+)
 * derives from the same Android dynamic palettes. The One UI 9.0
 * themes ship static Samsung blue (dynamicColor "none", as
 * sketched), so this map is currently unused; it stays correct
 * if the palette is ever re-enabled: only the accent family
 * follows the wallpaper, neutrals stay Samsung-authentic, and
 * the island selection capsule is NEVER in the map (9.0 neutral
 * capsule, never blue/wallpaper). Filled surfaces use tone 40 in
 * both appearances so the white label keeps AA.
 */
export const ONE_UI_DYNAMIC_ROLES: { dark: DynamicRoleMap; light: DynamicRoleMap } = {
  dark: {
    primary: "@android:color/system_accent1_200",
    primaryContainer: "@android:color/system_accent1_700",
    onPrimaryContainer: "@android:color/system_accent1_100",
    filledButton: "@android:color/system_accent1_600",
    chipSelectedSurface: "@android:color/system_accent1_600",
  },
  light: {
    primary: "@android:color/system_accent1_600",
    primaryContainer: "@android:color/system_accent1_100",
    onPrimaryContainer: "@android:color/system_accent1_900",
    filledButton: "@android:color/system_accent1_600",
    chipSelectedSurface: "@android:color/system_accent1_600",
  },
};

/** iOS system colors (UIColor) for the Liquid Glass tint family. */
export const IOS_SYSTEM_ROLES: DynamicRoleMap = {
  primary: "systemBlue",
  secondary: "systemPurple",
  tertiary: "systemTeal",
  success: "systemGreen",
  warning: "systemOrange",
  error: "systemRed",
  inversePrimary: "systemBlue",
};

export const DEFAULT_THEME: Theme = initialDarkTheme;

export function getTheme(id: string): Theme {
  return themes.find((theme) => theme.id === id) ?? DEFAULT_THEME;
}
