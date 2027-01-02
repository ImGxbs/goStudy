/**
 * Liquid Glass ambient identity (Gabriel, approved sketches
 * 2027-01-01): goStudy theme WITH Liquid Glass, not an iOS theme.
 * The colorful ambient background is the identity; glass is the
 * functional lens floating over it. Pure decisions live here so
 * the material rules are unit-testable without a device:
 *
 * - ambient color family per area/tab (same hue, dark/light
 *   lightness pair), crossfaded by the renderer;
 * - calm ambient while answering/exam: desaturated toward the
 *   background and dimmer, edges still — never behind reading
 *   text (the reading card stays near-opaque standard material);
 * - glass intensity Claro/Equilibrado/Opaco controlling ONLY the
 *   glass (tint alpha, refraction, blur, lens on/off); the ambient
 *   is identical in all three, and Reduce Transparency = Opaco
 *   with the ambient intact;
 * - lens budget: at most 3 live refraction lenses (island,
 *   primary action, top bar); while a sheet holds a slot only
 *   sheet + primary may refract (fix B); excess surfaces degrade
 *   to cheap blur-only / tint+rim, never a fourth lens;
 * - concentric corner radius + proportional shader bevel;
 * - AA scrim floor: tint alpha never drops below the floor that
 *   keeps labels AA over the worst backdrop (white/yellow/cyan
 *   hotspots), even in Claro.
 */

export type AmbientFamily = "home" | "study" | "practice" | "progress" | "settings" | "ai";

export const AMBIENT_FAMILIES: readonly AmbientFamily[] = [
  "home",
  "study",
  "practice",
  "progress",
  "settings",
  "ai",
];

/** Area family for a route; unknown routes keep the home identity. */
export function ambientFamilyForPathname(pathname: string): AmbientFamily {
  if (pathname === "/" || pathname === "/index") return "home";
  if (pathname.startsWith("/study")) return "study";
  if (pathname.startsWith("/practice")) return "practice";
  if (pathname.startsWith("/progress")) return "progress";
  if (pathname.startsWith("/settings") || pathname.startsWith("/profiles")) return "settings";
  if (pathname.startsWith("/ai")) return "ai";
  return "home";
}

/**
 * Ambient stops per family. Dark/light are the same hues at
 * different lightness (identity survives the appearance flip).
 * Four stops: lead hue, support hue, warm counterpoint, cool tail.
 */
const AMBIENT_DARK: Record<AmbientFamily, readonly [string, string, string, string]> = {
  home: ["#6D28D9", "#1D4ED8", "#DB2777", "#0D9488"],
  study: ["#047857", "#0D9488", "#1D4ED8", "#6D28D9"],
  practice: ["#BE185D", "#DB2777", "#C2410C", "#6D28D9"],
  progress: ["#C2410C", "#B45309", "#BE185D", "#0D9488"],
  settings: ["#0F766E", "#0369A1", "#6D28D9", "#047857"],
  ai: ["#7C3AED", "#A855F7", "#0369A1", "#DB2777"],
};

const AMBIENT_LIGHT: Record<AmbientFamily, readonly [string, string, string, string]> = {
  home: ["#DDD6FE", "#BFDBFE", "#FBCFE8", "#99F6E4"],
  study: ["#A7F3D0", "#99F6E4", "#BFDBFE", "#DDD6FE"],
  practice: ["#FBCFE8", "#F9A8D4", "#FED7AA", "#DDD6FE"],
  progress: ["#FED7AA", "#FDE68A", "#FBCFE8", "#99F6E4"],
  settings: ["#99F6E4", "#BAE6FD", "#DDD6FE", "#A7F3D0"],
  ai: ["#DDD6FE", "#E9D5FF", "#BAE6FD", "#FBCFE8"],
};

export function parseHex(color: string): { r: number; g: number; b: number } | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return null;
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function toHex(r: number, g: number, b: number): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

/** Mix two hex colors; amount 0 = a, 1 = b. Unparseable input returns a. */
export function mixHex(a: string, b: string, amount: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return a;
  const t = Math.max(0, Math.min(1, amount));
  return toHex(ca.r + (cb.r - ca.r) * t, ca.g + (cb.g - ca.g) * t, ca.b + (cb.b - ca.b) * t);
}

/**
 * Ambient stops for a family/appearance. Calm (answering/exam)
 * pulls every stop 58% toward the neutral background — hue stays
 * recognizable at the edges, saturation leaves the reading zone.
 * A subject color, when the caller knows one, leads the family
 * (first stop) without replacing the identity.
 */
export function ambientColorsFor(
  family: AmbientFamily,
  dark: boolean,
  options?: { calm?: boolean; subjectColor?: string | null | undefined },
): readonly [string, string, string, string] {
  const base = dark ? AMBIENT_DARK[family] : AMBIENT_LIGHT[family];
  const subject =
    options?.subjectColor && parseHex(options.subjectColor) ? options.subjectColor : null;
  const stops: [string, string, string, string] = subject
    ? [subject, base[0], base[1], base[3]]
    : [...base];
  if (!options?.calm) return stops;
  const neutral = dark ? "#0B1220" : "#EEF2F7";
  return stops.map((stop) => mixHex(stop, neutral, 0.58)) as [string, string, string, string];
}

/** Ambient opacity multiplier: calm dims, never removes identity. */
export function ambientOpacityScale(calm: boolean): number {
  return calm ? 0.45 : 1;
}

/* ------------------------------------------------------------------ */
/* Glass intensity: Claro / Equilibrado / Opaco (glass only).         */
/* ------------------------------------------------------------------ */

export type GlassIntensity = "clear" | "balanced" | "opaque";

export const GLASS_INTENSITIES: readonly GlassIntensity[] = ["clear", "balanced", "opaque"];

export function isGlassIntensity(value: unknown): value is GlassIntensity {
  return value === "clear" || value === "balanced" || value === "opaque";
}

export interface GlassIntensityParams {
  /** Added to the tint alpha (negative = clearer glass). */
  tintAlphaDelta: number;
  /** Alpha floor for Opaco (near-opaque, ambient still at edges). */
  tintAlphaFloorOpaque: number;
  refractionScale: number;
  blurScale: number;
  /** Live refraction lens allowed at all. */
  lens: boolean;
}

export const GLASS_INTENSITY_PARAMS: Record<GlassIntensity, GlassIntensityParams> = {
  clear: {
    tintAlphaDelta: -0.14,
    tintAlphaFloorOpaque: 0,
    refractionScale: 1.15,
    blurScale: 0.8,
    lens: true,
  },
  balanced: {
    tintAlphaDelta: 0,
    tintAlphaFloorOpaque: 0,
    refractionScale: 1,
    blurScale: 1,
    lens: true,
  },
  opaque: {
    tintAlphaDelta: 0.3,
    tintAlphaFloorOpaque: 0.97,
    refractionScale: 0,
    blurScale: 0,
    lens: false,
  },
};

/**
 * AA scrim floor: the lowest tint alpha a floating glass surface
 * may use and still keep its label AA over the worst backdrop
 * (white card / yellow / cyan hotspot scrolling underneath).
 * Dark glass carries white labels; light glass carries dark ink.
 * Claro respects the floor — clearer never means illegible.
 */
export function glassScrimFloor(dark: boolean): number {
  return dark ? 0.58 : 0.62;
}

/**
 * Lowest tint alpha that keeps the assumed label AA (4.5:1) over
 * the worst backdrop. White-label tints (dark/saturated) are
 * judged over white; dark-ink tints (light) over black. The
 * composite moves channel-monotonically from backdrop to tint,
 * so the AA predicate flips once and binary search is exact.
 * Returns 1 when even the opaque tint cannot carry the label —
 * Claro then never lightens that surface at all.
 */
function minimumAlphaForAA(
  tint: { r: number; g: number; b: number },
  label: { r: number; g: number; b: number },
  backdrop: { r: number; g: number; b: number },
): number {
  if (contrastRatio(label, tint) < 4.5) return 1;
  let lo = 0;
  let hi = 1;
  for (let step = 0; step < 40; step += 1) {
    const mid = (lo + hi) / 2;
    const composite = {
      r: tint.r * mid + backdrop.r * (1 - mid),
      g: tint.g * mid + backdrop.g * (1 - mid),
      b: tint.b * mid + backdrop.b * (1 - mid),
    };
    if (contrastRatio(label, composite) >= 4.5) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Apply the intensity to a tint color, preserving its RGB.
 * Non-rgba/hex colors pass through unchanged (dynamic colors).
 *
 * Claro is AA-bounded per tint, not by one flat floor: the flat
 * 0.58 floor kept the near-black island tint AA over white
 * (5.05:1) but let the sheet tint fall to 4.16:1 and the blue
 * Responder/prominent tint to 3.73:1 over a white card scrolling
 * underneath (QA 2027-01-01). Claro therefore lightens only down
 * to the alpha that still carries the label AA over the worst
 * backdrop, and never makes a surface worse than Equilibrado
 * (a tint already below AA at rest stays exactly as it was).
 *
 * Highlight tints — a light fill in the dark theme, e.g. the
 * regular-glass sheet-close circle rgba(255,255,255,0.14) with a
 * white icon — are not scrims: raising them to the scrim floor
 * (Claro) or to 0.97 (Opaco) paints a white disc under a white
 * icon. Claro leaves them untouched; Opaco caps them at a
 * frosted highlight the icon still reads on.
 */
export function applyGlassIntensityToTint(
  color: string,
  intensity: GlassIntensity,
  dark: boolean,
): string {
  const params = GLASS_INTENSITY_PARAMS[intensity];
  if (intensity === "balanced") return color;
  const rgba =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.exec(
      color.trim(),
    );
  const hex = rgba ? null : parseHex(color);
  if (!rgba && !hex) return color;
  const r = rgba ? Number(rgba[1]) : (hex?.r ?? 0);
  const g = rgba ? Number(rgba[2]) : (hex?.g ?? 0);
  const b = rgba ? Number(rgba[3]) : (hex?.b ?? 0);
  const alpha = rgba ? Number(rgba[4] ?? 1) : 1;
  const tintLuminance = relativeLuminance({ r, g, b });
  const whiteLabel = tintLuminance < 0.2;
  const highlightTint = dark && tintLuminance > 0.6 && alpha < 0.5;
  let next: number;
  if (intensity === "opaque") {
    next = highlightTint ? 0.32 : Math.max(params.tintAlphaFloorOpaque, alpha);
  } else {
    const label = whiteLabel ? { r: 255, g: 255, b: 255 } : { r: 16, g: 36, b: 62 };
    const worstBackdrop = whiteLabel ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
    const aaAlpha = minimumAlphaForAA({ r, g, b }, label, worstBackdrop);
    // The flat scrim floor only applies to a tint that scrims in
    // the theme's direction (dark tint/dark theme, light/light).
    const scrimFloor =
      (dark && whiteLabel) || (!dark && !whiteLabel) ? glassScrimFloor(dark) : 0;
    const floor = Math.min(alpha, Math.max(aaAlpha, scrimFloor));
    next = Math.max(floor, Math.min(0.97, alpha + params.tintAlphaDelta));
  }
  // Ceil, never round: rounding the AA alpha down to 3 decimals
  // dropped the blue tint to 4.497:1, just under AA.
  return `rgba(${r},${g},${b},${Math.ceil(next * 1000) / 1000})`;
}

/* ------------------------------------------------------------------ */
/* Lens budget: max 3 live lenses, sheet XOR top bar.                 */
/* ------------------------------------------------------------------ */

export type LensRole = "island" | "primary" | "sheet" | "topbar" | "other";

export const MAX_LIVE_LENSES = 3;

/** JSX-literal-free lens roles (eslint react/jsx-no-literals). */
export const ISLAND_LENS: LensRole = "island";
export const PRIMARY_LENS: LensRole = "primary";
export const SHEET_LENS: LensRole = "sheet";
export const TOPBAR_LENS: LensRole = "topbar";

const LENS_PRIORITY: Record<LensRole, number> = {
  island: 0,
  primary: 1,
  sheet: 2,
  topbar: 3,
  other: 4,
};

export interface LensEntry {
  id: string;
  role: LensRole;
  /** Registration order; earlier wins ties. */
  seq: number;
}

/**
 * Which registered surfaces may run the live refraction lens.
 * Without a sheet, island and primary win and the top bar may
 * take the third lens. While a sheet holds a budget slot (fix B):
 * only sheets and the primary action (Responder above the
 * island, deliberately kept) may refract — island, top bar and
 * extras are totally out, so no surface behind the veil can
 * dispute the capture or flash white while the sheet morphs,
 * scrolls internally (cheap, but still holding its slot) or
 * returns. Stacked sheets: the newest sheet (top of the stack)
 * and one primary are guaranteed slots first — plain priority +
 * registration order let older sheets fill the budget and evict
 * the sheet actually on top; remaining slots go to the next
 * newest sheets, then extra primaries. Everything past the
 * budget degrades to cheap blur-only / tint+rim.
 */
export function resolveLensBudget(
  entries: readonly LensEntry[],
  max: number = MAX_LIVE_LENSES,
): ReadonlySet<string> {
  const budget = Math.max(0, max);
  const sheets = entries.filter((entry) => entry.role === "sheet");
  if (sheets.length === 0) {
    const sorted = [...entries].sort(
      (a, b) => LENS_PRIORITY[a.role] - LENS_PRIORITY[b.role] || a.seq - b.seq,
    );
    return new Set(sorted.slice(0, budget).map((entry) => entry.id));
  }
  // Newest sheet first; seq ties keep the later registration.
  const sheetsNewestFirst = sheets
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.seq - a.entry.seq || b.index - a.index)
    .map(({ entry }) => entry);
  const primaries = entries
    .filter((entry) => entry.role === "primary")
    .sort((a, b) => a.seq - b.seq);
  const guaranteed = [sheetsNewestFirst[0], primaries[0]].filter(
    (entry): entry is LensEntry => entry !== undefined,
  );
  const fill = [...sheetsNewestFirst.slice(1), ...primaries.slice(1)];
  return new Set([...guaranteed, ...fill].slice(0, budget).map((entry) => entry.id));
}

/* ------------------------------------------------------------------ */
/* Geometry: concentric radius + proportional bevel/dispersion.       */
/* ------------------------------------------------------------------ */

/** Inner corner radius concentric with the outer shell. */
export function concentricRadius(outerRadius: number, inset: number): number {
  return Math.max(0, outerRadius - Math.max(0, inset));
}

/** Shader bevel band: proportional to height, capped at 20dp. */
export function glassBevelDp(heightDp: number): number {
  return Math.min(20, Math.max(0, heightDp) * 0.35);
}

/** Chromatic dispersion stays contained at the rim (<= 1.4dp). */
export function glassDispersionDp(refraction: number): number {
  return Math.min(1.4, Math.max(0, refraction) * 1.4);
}

/**
 * Selected island capsule: tinted glass in the area family hue,
 * deep enough that the white label stays AA over any backdrop
 * (alpha >= 0.82 dark / 0.90 light; matrix-tested below).
 */
const SELECTED_CAPSULE: Record<AmbientFamily, string> = {
  home: "rgba(91,33,182,0.88)",
  study: "rgba(4,101,72,0.88)",
  practice: "rgba(157,23,77,0.88)",
  progress: "rgba(154,52,18,0.90)",
  settings: "rgba(15,94,89,0.88)",
  ai: "rgba(109,40,217,0.88)",
};

export function selectedCapsuleColor(family: AmbientFamily, dark: boolean): string {
  const color = SELECTED_CAPSULE[family];
  return dark ? color : color.replace(/0\.\d+\)$/, "0.92)");
}

/* ------------------------------------------------------------------ */
/* Contrast helpers (AA matrix in tests).                             */
/* ------------------------------------------------------------------ */

export function relativeLuminance(color: { r: number; g: number; b: number }): number {
  const channel = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

export function contrastRatio(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Composite an rgba() tint over an opaque hex backdrop. */
export function compositeOver(
  tint: string,
  backdropHex: string,
): { r: number; g: number; b: number } | null {
  const rgba =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.exec(
      tint.trim(),
    );
  const backdrop = parseHex(backdropHex);
  if (!rgba || !backdrop) return null;
  const alpha = Number(rgba[4] ?? 1);
  return {
    r: Number(rgba[1]) * alpha + backdrop.r * (1 - alpha),
    g: Number(rgba[2]) * alpha + backdrop.g * (1 - alpha),
    b: Number(rgba[3]) * alpha + backdrop.b * (1 - alpha),
  };
}
