/**
 * Pre-APK M8-lite: versioned loaders + per-profile snapshot cache.
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  noteActiveProfile,
  performProfileSwitch,
  resetProfileGuardForTests,
} from "../services/profile-guard";
import {
  clearLoaderSnapshots,
  createLoaderGate,
  getLoaderSnapshot,
  setLoaderSnapshot,
} from "./loader-gate";

beforeEach(() => {
  resetProfileGuardForTests();
  clearLoaderSnapshots();
});

describe("M8-lite loader gate", () => {
  it("only the latest load may land", () => {
    noteActiveProfile("A");
    const gate = createLoaderGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
    gate.invalidate();
    expect(gate.isCurrent(second)).toBe(false);
  });

  it("profile switch discards in-flight loads, even back to same id", async () => {
    noteActiveProfile("A");
    const gate = createLoaderGate();
    const token = gate.begin();
    await performProfileSwitch("B", async () => undefined);
    expect(gate.isCurrent(token)).toBe(false);
    await performProfileSwitch("A", async () => undefined);
    expect(gate.isCurrent(token)).toBe(false);
    expect(gate.isCurrent(gate.begin())).toBe(true);
  });

  it("snapshot cache is per-profile and cleared on switch", async () => {
    noteActiveProfile("A");
    setLoaderSnapshot("study-data", { subjects: ["A"] });
    expect(getLoaderSnapshot("study-data")).toEqual({ subjects: ["A"] });
    await performProfileSwitch("B", async () => undefined);
    // Another profile's snapshot is never served.
    expect(getLoaderSnapshot("study-data")).toBeNull();
    setLoaderSnapshot("study-data", { subjects: ["B"] });
    expect(getLoaderSnapshot("study-data")).toEqual({ subjects: ["B"] });
    await performProfileSwitch("A", async () => undefined);
    expect(getLoaderSnapshot("study-data")).toBeNull();
  });
});
