/**
 * Pre-APK Slice 3 (M9) — weak-device detection wiring.
 *
 * Reads expo-device signals (total RAM, Android API level) once at
 * startup, keyless and on-device, and publishes the verdict to the
 * UI store. `Platform.Version` is the API fallback when expo-device
 * reports null. Any failure leaves detection unknown (full mode) —
 * a flagship must never be degraded by a failed read. The manual
 * override in Settings > Dados always wins over this verdict
 * (see device-profile-logic.resolveLowEnd).
 */
import * as Device from "expo-device";
import { Platform } from "react-native";

import { useUiStore } from "../store/ui-store";
import { detectWeakDevice, resolveLowEnd, type DeviceSignals } from "./device-profile-logic";
import { logBestEffortFailure } from "./diagnostics-service";

export function readDeviceSignals(): DeviceSignals {
  let totalMemoryBytes: number | null = null;
  let apiLevel: number | null = null;
  try {
    totalMemoryBytes = Device.totalMemory ?? null;
    apiLevel = Device.platformApiLevel ?? null;
  } catch (error) {
    logBestEffortFailure("device_signals_read_failed", error);
  }
  if (apiLevel === null && Platform.OS === "android" && typeof Platform.Version === "number") {
    apiLevel = Platform.Version;
  }
  return { totalMemoryBytes, apiLevel };
}

/** Detect once and publish; returns the effective low-end state. */
export function applyDeviceProfile(): boolean {
  const verdict = detectWeakDevice(readDeviceSignals());
  useUiStore.getState().setDeviceWeak(verdict.weak);
  return resolveLowEnd(useUiStore.getState().lowEndMode, verdict.weak);
}

/** Effective low-end mode right now (override + detection). */
export function isLowEndModeActive(): boolean {
  const state = useUiStore.getState();
  return resolveLowEnd(state.lowEndMode, state.deviceWeak);
}
