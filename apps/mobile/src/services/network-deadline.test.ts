import { beforeEach, describe, expect, it } from "vitest";

import {
  captureProfileToken,
  invalidateProfileGeneration,
  noteActiveProfile,
  performProfileSwitch,
  resetProfileGuardForTests,
} from "./profile-guard";
import {
  mergeProfileSignal,
  profileScopedSignal,
  raceWithOperation,
  startNetworkOperation,
  withNetworkOperation,
} from "./network-deadline";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  resetProfileGuardForTests();
  noteActiveProfile("profile-a");
});

describe("profileScopedSignal (M4 abort on switch)", () => {
  it("aborts when the profile switches, including A→B→A", async () => {
    const scoped = profileScopedSignal(captureProfileToken());
    expect(scoped.signal.aborted).toBe(false);
    await performProfileSwitch("profile-b", async () => undefined);
    expect(scoped.signal.aborted).toBe(true);
    expect(scoped.abortedByProfileSwitch()).toBe(true);
    scoped.dispose();

    const back = profileScopedSignal(captureProfileToken());
    await performProfileSwitch("profile-a", async () => undefined);
    expect(back.signal.aborted).toBe(true);
    back.dispose();
  });

  it("aborts on import invalidation under the same profile", () => {
    const scoped = profileScopedSignal(captureProfileToken());
    invalidateProfileGeneration();
    expect(scoped.signal.aborted).toBe(true);
    scoped.dispose();
  });

  it("parent signal (exit/cancel) aborts without profile flag", () => {
    const parent = new AbortController();
    const scoped = mergeProfileSignal(parent.signal);
    parent.abort();
    expect(scoped.signal.aborted).toBe(true);
    expect(scoped.abortedByProfileSwitch()).toBe(false);
    scoped.dispose();
  });

  it("dispose detaches: later switches do not abort", async () => {
    const scoped = profileScopedSignal(captureProfileToken());
    scoped.dispose();
    await performProfileSwitch("profile-b", async () => undefined);
    expect(scoped.signal.aborted).toBe(false);
  });
});

describe("startNetworkOperation (M4 total deadline)", () => {
  it("expires at the total budget with reason deadline", async () => {
    const operation = startNetworkOperation({ totalMs: 30 });
    expect(operation.expired()).toBe(false);
    await wait(50);
    expect(operation.signal.aborted).toBe(true);
    expect(operation.deadline.reason()).toBe("deadline");
    expect(operation.remainingMs()).toBe(0);
    operation.dispose();
  });

  it("profile switch aborts before the budget, reason parent", async () => {
    const operation = startNetworkOperation({ totalMs: 60_000 });
    await performProfileSwitch("profile-b", async () => undefined);
    expect(operation.signal.aborted).toBe(true);
    expect(operation.deadline.reason()).toBe("parent");
    operation.dispose();
  });

  it("withNetworkOperation disposes after work settles", async () => {
    let captured: AbortSignal | null = null;
    const result = await withNetworkOperation({ totalMs: 60_000 }, async (operation) => {
      captured = operation.signal;
      return 42;
    });
    expect(result).toBe(42);
    await performProfileSwitch("profile-b", async () => undefined);
    expect(captured!.aborted).toBe(false);
  });
});

describe("raceWithOperation (Fixação watchdog)", () => {
  const never = () => new Promise<never>(() => undefined);

  it("rejects at the total budget even when the source ignores abort", async () => {
    const operation = startNetworkOperation({ totalMs: 40 });
    const started = Date.now();
    await expect(raceWithOperation(never(), operation)).rejects.toMatchObject({
      code: "timeout",
    });
    expect(Date.now() - started).toBeLessThan(1_000);
    operation.dispose();
  });

  it("per-leg cap rejects before the total budget is spent", async () => {
    const operation = startNetworkOperation({ totalMs: 60_000 });
    await expect(raceWithOperation(never(), operation, 40)).rejects.toMatchObject({
      code: "timeout",
    });
    expect(operation.expired()).toBe(false);
    operation.dispose();
  });

  it("parent cancel and profile switch reject as cancelled", async () => {
    const parent = new AbortController();
    const operation = startNetworkOperation({ totalMs: 60_000, parentSignal: parent.signal });
    const raced = raceWithOperation(never(), operation);
    parent.abort();
    await expect(raced).rejects.toMatchObject({ code: "cancelled" });
    operation.dispose();

    const switched = startNetworkOperation({ totalMs: 60_000 });
    const racedSwitch = raceWithOperation(never(), switched);
    await performProfileSwitch("profile-b", async () => undefined);
    await expect(racedSwitch).rejects.toMatchObject({ code: "cancelled" });
    switched.dispose();
  });

  it("resolves with the work result when it settles in time", async () => {
    const operation = startNetworkOperation({ totalMs: 60_000 });
    await expect(raceWithOperation(Promise.resolve(7), operation, 40)).resolves.toBe(7);
    operation.dispose();
  });
});
