import { describe, expect, it } from "vitest";

import { isOtaUrlConfigured, otaAutoCheckDecision } from "./ota-update-logic";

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
  it("never runs in Expo Go or when disabled", () => {
    expect(otaAutoCheckDecision({ ...base, isExpoGo: true })).toBe("unavailable");
    expect(otaAutoCheckDecision({ ...base, enabled: false })).toBe("unavailable");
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
  it("waits for Wi-Fi and throttles to 6h", () => {
    expect(otaAutoCheckDecision({ ...base, unmetered: false })).toBe("waiting-wifi");
    expect(otaAutoCheckDecision({ ...base, lastCheckedAtMs: base.nowMs - 60_000 })).toBe("idle");
    expect(
      otaAutoCheckDecision({ ...base, lastCheckedAtMs: base.nowMs - 7 * 60 * 60 * 1000 }),
    ).toBe("run");
  });
});
