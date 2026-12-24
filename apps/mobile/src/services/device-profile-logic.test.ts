import { describe, expect, it } from "vitest";

import {
  detectWeakDevice,
  formatCacheSize,
  isLowEndMode,
  isNetworkFillAllowed,
  listWindowSize,
  normalizeNetworkType,
  resolveLowEnd,
  utf8ByteLength,
  WEAK_RAM_THRESHOLD_BYTES,
} from "./device-profile-logic";

const gib = (value: number) => Math.floor(value * 1024 * 1024 * 1024);

describe("detectWeakDevice (M9 automatic low-end)", () => {
  it("flags the 4 GB class by reported total memory", () => {
    expect(detectWeakDevice({ totalMemoryBytes: gib(3.7), apiLevel: 34 })).toEqual({
      weak: true,
      reasons: ["low-ram"],
    });
    expect(detectWeakDevice({ totalMemoryBytes: gib(2), apiLevel: 33 }).weak).toBe(true);
    expect(
      detectWeakDevice({ totalMemoryBytes: WEAK_RAM_THRESHOLD_BYTES, apiLevel: 34 }).weak,
    ).toBe(true);
  });

  it("does not penalize 6 GB+ flagships", () => {
    expect(detectWeakDevice({ totalMemoryBytes: gib(5.6), apiLevel: 34 }).weak).toBe(false);
    expect(detectWeakDevice({ totalMemoryBytes: gib(11.5), apiLevel: 35 })).toEqual({
      weak: false,
      reasons: [],
    });
  });

  it("flags old Android (API <= 30) even with plenty of RAM", () => {
    expect(detectWeakDevice({ totalMemoryBytes: gib(8), apiLevel: 29 })).toEqual({
      weak: true,
      reasons: ["old-api"],
    });
    expect(detectWeakDevice({ totalMemoryBytes: gib(8), apiLevel: 31 }).weak).toBe(false);
  });

  it("unknown signals never degrade a device", () => {
    expect(detectWeakDevice({ totalMemoryBytes: null, apiLevel: null }).weak).toBe(false);
    expect(detectWeakDevice({ totalMemoryBytes: 0, apiLevel: 0 }).weak).toBe(false);
    expect(detectWeakDevice({ totalMemoryBytes: Number.NaN, apiLevel: Number.NaN }).weak).toBe(
      false,
    );
  });

  it("combines reasons", () => {
    expect(detectWeakDevice({ totalMemoryBytes: gib(3), apiLevel: 29 }).reasons).toEqual([
      "low-ram",
      "old-api",
    ]);
  });
});

describe("resolveLowEnd (manual override wins)", () => {
  it("auto follows detection, unknown means full mode", () => {
    expect(resolveLowEnd("auto", true)).toBe(true);
    expect(resolveLowEnd("auto", false)).toBe(false);
    expect(resolveLowEnd("auto", null)).toBe(false);
  });

  it("on/off override detection both ways", () => {
    expect(resolveLowEnd("on", false)).toBe(true);
    expect(resolveLowEnd("on", null)).toBe(true);
    expect(resolveLowEnd("off", true)).toBe(false);
  });

  it("validates stored modes", () => {
    expect(isLowEndMode("auto")).toBe(true);
    expect(isLowEndMode("turbo")).toBe(false);
    expect(isLowEndMode(null)).toBe(false);
  });

  it("shrinks list windows in low-end mode", () => {
    expect(listWindowSize(false)).toBe(30);
    expect(listWindowSize(true)).toBe(12);
  });
});

describe("isNetworkFillAllowed (Wi-Fi-only fills)", () => {
  it("toggle off allows every network", () => {
    for (const networkType of ["wifi", "cellular", "unknown", "none"] as const) {
      expect(isNetworkFillAllowed({ wifiOnlyFills: false, networkType, isConnected: true })).toBe(
        true,
      );
    }
  });

  it("toggle on allows only Wi-Fi/Ethernet", () => {
    expect(
      isNetworkFillAllowed({ wifiOnlyFills: true, networkType: "wifi", isConnected: true }),
    ).toBe(true);
    expect(
      isNetworkFillAllowed({ wifiOnlyFills: true, networkType: "ethernet", isConnected: true }),
    ).toBe(true);
    for (const networkType of [
      "cellular",
      "vpn",
      "bluetooth",
      "unknown",
      "other",
      "none",
    ] as const) {
      expect(isNetworkFillAllowed({ wifiOnlyFills: true, networkType, isConnected: true })).toBe(
        false,
      );
    }
  });

  it("disconnected blocks even on Wi-Fi type", () => {
    expect(
      isNetworkFillAllowed({ wifiOnlyFills: true, networkType: "wifi", isConnected: false }),
    ).toBe(false);
  });

  it("normalizes expo-network type strings", () => {
    expect(normalizeNetworkType("WIFI")).toBe("wifi");
    expect(normalizeNetworkType("CELLULAR")).toBe("cellular");
    expect(normalizeNetworkType(null)).toBe("other");
    expect(normalizeNetworkType("UNKNOWN")).toBe("unknown");
  });
});

describe("cache size helpers", () => {
  it("formats B/KB/MB with one decimal", () => {
    expect(formatCacheSize(0)).toEqual({ value: 0, unit: "B" });
    expect(formatCacheSize(512)).toEqual({ value: 512, unit: "B" });
    expect(formatCacheSize(1536)).toEqual({ value: 1.5, unit: "KB" });
    expect(formatCacheSize(3 * 1024 * 1024)).toEqual({ value: 3, unit: "MB" });
    expect(formatCacheSize(-5)).toEqual({ value: 0, unit: "B" });
  });

  it("counts UTF-8 bytes including accents and emoji", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("questão")).toBe(8);
    expect(utf8ByteLength("📚")).toBe(4);
  });
});
