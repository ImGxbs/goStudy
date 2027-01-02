/**
 * OTA patch policy (Gabriel, 2026-12-30): JS/asset patches via
 * expo-updates from our own free Worker; native changes force a
 * new APK through the fingerprint runtimeVersion. Pure logic so
 * the gates are unit-tested without the native module.
 */
export type OtaStatus =
  | "idle"
  | "checking"
  | "downloading"
  | "up-to-date"
  | "ready-next-launch"
  | "waiting-wifi"
  | "not-configured"
  // Expo Go has no expo-updates at all; a release build with
  // updates disabled natively is a different defect (0.4.1
  // shipped ENABLED=false) and must not be labeled Expo Go.
  | "unavailable-expo-go"
  | "unavailable-disabled"
  | "error";

/**
 * Manifest peek is one small signed JSON — cheap. The expensive
 * decode was content packs (still 6h-throttled there). A 6h OTA
 * throttle hid an urgent lag patch from the sheet (Gabriel,
 * 2026-12-31): discovery now runs on every cold launch and at
 * most every 15min after that within a session.
 */
export const OTA_AUTO_CHECK_MIN_INTERVAL_MS = 15 * 60 * 1000;
export const OTA_URL_PLACEHOLDER = "TROCAR-PELO-SEU-SUBDOMINIO";

/** Why OTA cannot run here, or null when it can. */
export function otaUnavailableStatus(input: {
  isExpoGo: boolean;
  enabled: boolean;
}): "unavailable-expo-go" | "unavailable-disabled" | null {
  if (input.isExpoGo) return "unavailable-expo-go";
  if (!input.enabled) return "unavailable-disabled";
  return null;
}

export function isOtaUrlConfigured(url: string | null | undefined): boolean {
  return (
    typeof url === "string" && url.startsWith("https://") && !url.includes(OTA_URL_PLACEHOLDER)
  );
}

export interface OtaAutoCheckInput {
  enabled: boolean;
  isExpoGo: boolean;
  url: string | null | undefined;
  /** Wi-Fi/Ethernet (unmetered). */
  unmetered: boolean;
  wifiOnlyFills: boolean;
  lastCheckedAtMs: number | null;
  nowMs: number;
  /** First peek of this process: always discover, throttle or not. */
  coldLaunch?: boolean;
}

/**
 * Automatic checks never spend mobile data on a patch: like
 * content packs they run on Wi-Fi/Ethernet only, respect the
 * data-saver toggle, and throttle to 15min (cold launch always
 * peeks). Manual check is the
 * explicit-tap path and may use mobile data.
 */
export function otaAutoCheckDecision(input: OtaAutoCheckInput): OtaStatus | "run" {
  const unavailable = otaUnavailableStatus(input);
  if (unavailable) return unavailable;
  if (!isOtaUrlConfigured(input.url)) return "not-configured";
  // Stricter than ordinary fills, like content packs: automatic
  // patch downloads only on Wi-Fi/Ethernet, toggle or not.
  void input.wifiOnlyFills;
  if (!input.unmetered) return "waiting-wifi";
  if (
    !input.coldLaunch &&
    input.lastCheckedAtMs !== null &&
    input.nowMs - input.lastCheckedAtMs < OTA_AUTO_CHECK_MIN_INTERVAL_MS
  ) {
    return "idle";
  }
  return "run";
}

/**
 * A discovered-but-not-downloaded patch persists across restarts
 * (offer sheet must survive the throttle window), but never
 * re-offers the patch already running or already downloaded
 * for next launch.
 */
/**
 * Restart-now (Gabriel, 2027-01-01): offer reload only when a
 * downloaded patch is genuinely waiting — never for the patch
 * already running (pending state survives the restart that
 * applied it) nor for a rollback already on the embedded bundle.
 */
export function otaRestartAvailable(input: {
  pendingUpdateId: string | null;
  currentUpdateId: string | null;
  isEmbeddedLaunch: boolean;
  /** Expo Go / updates disabled natively: reload would reject. */
  unavailable?: boolean;
  /** Patch broke on launch and fell back to embedded: never
   * offer restarting into the same crashing patch. */
  isEmergencyLaunch?: boolean;
  /** User dismissed this pending patch (Agora não). */
  dismissedUpdateId?: string | null;
  /** Runtime the patch was downloaded under vs current runtime:
   * a new APK installed over the old one must not resurrect a
   * pending patch from the previous era. Legacy pending state
   * without a recorded runtime is accepted (same-era patch). */
  pendingRuntimeVersion?: string | null;
  runtimeVersion?: string | null;
}): boolean {
  if (!input.pendingUpdateId) return false;
  if (input.unavailable || input.isEmergencyLaunch) return false;
  if (input.pendingUpdateId === input.currentUpdateId) return false;
  if (input.pendingUpdateId === input.dismissedUpdateId) return false;
  if (input.pendingUpdateId === "rollback-embedded" && input.isEmbeddedLaunch) return false;
  if (
    input.pendingRuntimeVersion &&
    input.runtimeVersion &&
    input.pendingRuntimeVersion !== input.runtimeVersion
  ) {
    return false;
  }
  return true;
}

export function resolveAvailableUpdateId(input: {
  persistedId: string | null;
  currentUpdateId: string | null;
  pendingUpdateId: string | null;
}): string | null {
  const id = input.persistedId;
  if (!id || id === "available") return id;
  if (id === input.currentUpdateId || id === input.pendingUpdateId) return null;
  return id;
}
