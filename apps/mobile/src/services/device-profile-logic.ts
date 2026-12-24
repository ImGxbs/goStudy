/**
 * Pre-APK Slice 3 (M9 + data saver) — pure device decisions.
 *
 * Brazilian reality grounding (IMPROVEMENT-PROPOSALS.md, pass E):
 * entry Android phones ship 4 GB RAM and prepaid data franchises are
 * finite. This module decides, without any native import:
 * - whether the device is "weak" enough for automatic low-end mode
 *   (no native blur, no heavy animation, no decorative effects,
 *   smaller list windows);
 * - how the user's manual override (auto/on/off) combines with the
 *   detection;
 * - whether a network *fill* may run under the Wi-Fi-only toggle.
 *
 * Detection inputs come from expo-device where available
 * (`totalMemory`, `platformApiLevel`) with `Platform.Version` as the
 * API fallback — keyless, on-device, nothing leaves the phone.
 */

export type LowEndMode = "auto" | "on" | "off";

export const LOW_END_MODES: readonly LowEndMode[] = ["auto", "on", "off"];

export function isLowEndMode(value: unknown): value is LowEndMode {
  return value === "auto" || value === "on" || value === "off";
}

export interface DeviceSignals {
  /** Total physical RAM in bytes (expo-device), null when unknown. */
  totalMemoryBytes: number | null;
  /** Android API level, null when unknown / not Android. */
  apiLevel: number | null;
}

export interface WeakDeviceVerdict {
  weak: boolean;
  /** Machine-readable reasons, for diagnostics/settings copy. */
  reasons: readonly ("low-ram" | "old-api")[];
}

/**
 * 4 GB-class hardware reports ~3.5-3.9 GiB of total memory (the rest
 * is reserved), 6 GB devices report ~5.5 GiB+. The 4.5 GiB line
 * therefore captures exactly the 4 GB class and below without
 * penalizing 6 GB phones. API <= 30 (Android 11 and older, our
 * minSdk is 29) means an old GPU/compositor stack where native blur
 * is unavailable anyway (needs 31+) and animation jank is common.
 * Unknown signals never mark a device weak: a flagship that fails
 * to report must not be degraded.
 */
export const WEAK_RAM_THRESHOLD_BYTES = Math.floor(4.5 * 1024 * 1024 * 1024);
export const WEAK_API_LEVEL_MAX = 30;

export function detectWeakDevice(signals: DeviceSignals): WeakDeviceVerdict {
  const reasons: ("low-ram" | "old-api")[] = [];
  if (
    signals.totalMemoryBytes !== null &&
    Number.isFinite(signals.totalMemoryBytes) &&
    signals.totalMemoryBytes > 0 &&
    signals.totalMemoryBytes <= WEAK_RAM_THRESHOLD_BYTES
  ) {
    reasons.push("low-ram");
  }
  if (
    signals.apiLevel !== null &&
    Number.isFinite(signals.apiLevel) &&
    signals.apiLevel > 0 &&
    signals.apiLevel <= WEAK_API_LEVEL_MAX
  ) {
    reasons.push("old-api");
  }
  return { weak: reasons.length > 0, reasons };
}

/**
 * Effective low-end mode: manual "on"/"off" always win; "auto"
 * follows detection. Detection unknown (null, before the device
 * read lands) resolves to full mode so the first frames on a
 * flagship never flash degraded.
 */
export function resolveLowEnd(mode: LowEndMode, detectedWeak: boolean | null): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  return detectedWeak === true;
}

/** List window sizes: long lists render incrementally, never all. */
export const LIST_WINDOW_FULL = 30;
export const LIST_WINDOW_LOW_END = 12;

export function listWindowSize(lowEnd: boolean): number {
  return lowEnd ? LIST_WINDOW_LOW_END : LIST_WINDOW_FULL;
}

/* ------------------------------------------------------------------ */
/* Data saver: Wi-Fi-only network fills                                */
/* ------------------------------------------------------------------ */

/**
 * Network kinds the fill gate distinguishes. Mirrors expo-network's
 * NetworkStateType values (lowercased) without importing it here.
 */
export type FillNetworkType =
  "wifi" | "ethernet" | "cellular" | "bluetooth" | "vpn" | "none" | "unknown" | "other";

export function normalizeNetworkType(value: string | null | undefined): FillNetworkType {
  switch ((value ?? "").toLowerCase()) {
    case "wifi":
      return "wifi";
    case "ethernet":
      return "ethernet";
    case "cellular":
      return "cellular";
    case "bluetooth":
      return "bluetooth";
    case "vpn":
      return "vpn";
    case "none":
      return "none";
    case "unknown":
      return "unknown";
    default:
      return "other";
  }
}

/**
 * May an automatic network fill run now?
 *
 * A "fill" is background/automatic content preparation: practice
 * session top-up, module preparation, placement/ENEM mock fill,
 * dead-video probes, metadata refresh. Explicit user actions
 * (manual search, AI generation, essay correction, photo solving,
 * connection tests, forced refresh taps) are NOT fills and are
 * never gated — the user asked, the data spend is theirs to choose.
 *
 * With Wi-Fi-only on, fills run only on Wi-Fi/Ethernet. Cellular,
 * VPN-over-unknown, Bluetooth tethering and unknown all block:
 * when in doubt, protect the prepaid franchise. Offline ("none")
 * blocks too — the fill would fail anyway and local content is
 * used instead. With the toggle off, everything is allowed
 * (deadlines/offline handling already cover failures).
 */
export function isNetworkFillAllowed(options: {
  wifiOnlyFills: boolean;
  networkType: FillNetworkType;
  isConnected: boolean | null;
}): boolean {
  if (!options.wifiOnlyFills) return true;
  if (options.isConnected === false) return false;
  return options.networkType === "wifi" || options.networkType === "ethernet";
}

/* ------------------------------------------------------------------ */
/* Cache inventory formatting                                          */
/* ------------------------------------------------------------------ */

/** Human size for cache rows (pt-BR decimal comma handled by caller locale). */
export function formatCacheSize(bytes: number): { value: number; unit: "B" | "KB" | "MB" } {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return { value: Math.round(safe), unit: "B" };
  if (safe < 1024 * 1024) return { value: Math.round((safe / 1024) * 10) / 10, unit: "KB" };
  return { value: Math.round((safe / (1024 * 1024)) * 10) / 10, unit: "MB" };
}

/** UTF-8 byte length of a stored cache string (meta values). */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1; // surrogate pair
    } else bytes += 3;
  }
  return bytes;
}
