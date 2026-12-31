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
  | "unavailable"
  | "error";

export const OTA_AUTO_CHECK_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const OTA_URL_PLACEHOLDER = "TROCAR-PELO-SEU-SUBDOMINIO";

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
}

/**
 * Automatic checks never spend mobile data on a patch: like
 * content packs they run on Wi-Fi/Ethernet only, respect the
 * data-saver toggle, and throttle to 6h. Manual check is the
 * explicit-tap path and may use mobile data.
 */
export function otaAutoCheckDecision(input: OtaAutoCheckInput): OtaStatus | "run" {
  if (input.isExpoGo || !input.enabled) return "unavailable";
  if (!isOtaUrlConfigured(input.url)) return "not-configured";
  // Stricter than ordinary fills, like content packs: automatic
  // patch downloads only on Wi-Fi/Ethernet, toggle or not.
  void input.wifiOnlyFills;
  if (!input.unmetered) return "waiting-wifi";
  if (
    input.lastCheckedAtMs !== null &&
    input.nowMs - input.lastCheckedAtMs < OTA_AUTO_CHECK_MIN_INTERVAL_MS
  ) {
    return "idle";
  }
  return "run";
}
