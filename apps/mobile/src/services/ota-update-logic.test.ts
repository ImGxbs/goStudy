import { describe, expect, it } from "vitest";

import {
  isOtaUrlConfigured,
  otaAutoCheckDecision,
  otaRestartAvailable,
  resolveAvailableUpdateId,
} from "./ota-update-logic";

const base = {
  enabled: true,
  isExpoGo: false,
  url: "https://gostudy-ota.example.workers.dev/manifest",
  unmetered: true,
  wifiOnlyFills: true,
  lastCheckedAtMs: null,
  nowMs: 1_000_000_000,
};

describe("otaAutoCheckDecision", () => {
  it("runs on Wi-Fi when configured and not throttled", () => {
    expect(otaAutoCheckDecision(base)).toBe("run");
  });
  it("never runs in Expo Go or when disabled, and says which", () => {
    expect(otaAutoCheckDecision({ ...base, isExpoGo: true })).toBe("unavailable-expo-go");
    // 0.4.1 defect: release APK with ENABLED=false was labeled
    // Expo Go. Disabled natively is its own status.
    expect(otaAutoCheckDecision({ ...base, enabled: false })).toBe("unavailable-disabled");
  });
  it("waits for the real workers.dev URL", () => {
    expect(
      otaAutoCheckDecision({
        ...base,
        url: "https://TROCAR-PELO-SEU-SUBDOMINIO.workers.dev/manifest",
      }),
    ).toBe("not-configured");
    expect(isOtaUrlConfigured(null)).toBe(false);
  });
  it("waits for Wi-Fi and throttles to 15min within a session", () => {
    expect(otaAutoCheckDecision({ ...base, unmetered: false })).toBe("waiting-wifi");
    expect(otaAutoCheckDecision({ ...base, lastCheckedAtMs: base.nowMs - 60_000 })).toBe("idle");
    expect(otaAutoCheckDecision({ ...base, lastCheckedAtMs: base.nowMs - 16 * 60 * 1000 })).toBe(
      "run",
    );
  });
  it("cold launch always discovers, even inside the throttle (urgent patch)", () => {
    expect(
      otaAutoCheckDecision({
        ...base,
        lastCheckedAtMs: base.nowMs - 60_000,
        coldLaunch: true,
      }),
    ).toBe("run");
    // Cold launch never spends mobile data or runs in Expo Go.
    expect(otaAutoCheckDecision({ ...base, unmetered: false, coldLaunch: true })).toBe(
      "waiting-wifi",
    );
    expect(otaAutoCheckDecision({ ...base, isExpoGo: true, coldLaunch: true })).toBe(
      "unavailable-expo-go",
    );
  });
});

describe("resolveAvailableUpdateId (persisted discovery)", () => {
  it("keeps a discovered patch across restarts", () => {
    expect(
      resolveAvailableUpdateId({
        persistedId: "ota-2",
        currentUpdateId: "ota-1",
        pendingUpdateId: null,
      }),
    ).toBe("ota-2");
  });
  it("never re-offers the running or already-downloaded patch", () => {
    expect(
      resolveAvailableUpdateId({
        persistedId: "ota-2",
        currentUpdateId: "ota-2",
        pendingUpdateId: null,
      }),
    ).toBeNull();
    expect(
      resolveAvailableUpdateId({
        persistedId: "ota-2",
        currentUpdateId: "ota-1",
        pendingUpdateId: "ota-2",
      }),
    ).toBeNull();
    expect(
      resolveAvailableUpdateId({ persistedId: null, currentUpdateId: null, pendingUpdateId: null }),
    ).toBeNull();
  });
});

describe("otaRestartAvailable (Reiniciar agora)", () => {
  it("offers restart only for a downloaded patch still waiting", () => {
    expect(
      otaRestartAvailable({ pendingUpdateId: "ota-2", currentUpdateId: "ota-1", isEmbeddedLaunch: false }),
    ).toBe(true);
    expect(
      otaRestartAvailable({ pendingUpdateId: null, currentUpdateId: "ota-1", isEmbeddedLaunch: false }),
    ).toBe(false);
  });
  it("never offers restart for the patch already running after it applied", () => {
    expect(
      otaRestartAvailable({ pendingUpdateId: "ota-2", currentUpdateId: "ota-2", isEmbeddedLaunch: false }),
    ).toBe(false);
    expect(
      otaRestartAvailable({
        pendingUpdateId: "rollback-embedded",
        currentUpdateId: null,
        isEmbeddedLaunch: true,
      }),
    ).toBe(false);
    expect(
      otaRestartAvailable({
        pendingUpdateId: "rollback-embedded",
        currentUpdateId: "ota-2",
        isEmbeddedLaunch: false,
      }),
    ).toBe(true);
  });
  it("gates unavailable, emergency launch, dismissed and previous-era pending", () => {
    const waiting = { pendingUpdateId: "ota-2", currentUpdateId: "ota-1", isEmbeddedLaunch: false };
    expect(otaRestartAvailable({ ...waiting, unavailable: true })).toBe(false);
    expect(otaRestartAvailable({ ...waiting, isEmergencyLaunch: true })).toBe(false);
    expect(otaRestartAvailable({ ...waiting, dismissedUpdateId: "ota-2" })).toBe(false);
    expect(
      otaRestartAvailable({ ...waiting, pendingRuntimeVersion: "old", runtimeVersion: "new" }),
    ).toBe(false);
    expect(
      otaRestartAvailable({ ...waiting, pendingRuntimeVersion: "same", runtimeVersion: "same" }),
    ).toBe(true);
    // Legacy pending without recorded runtime still offers restart.
    expect(otaRestartAvailable({ ...waiting, pendingRuntimeVersion: null, runtimeVersion: "new" })).toBe(true);
  });
});
