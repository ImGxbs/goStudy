/**
 * Pre-APK M1: profileId + generation token isolation.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { DatabaseDriver } from "@study-platform/core";

import {
  assertProfileTokenCurrent,
  captureProfileToken,
  guardDriver,
  isProfileTokenCurrent,
  isStaleProfileError,
  noteActiveProfile,
  performProfileSwitch,
  registerProfileDrain,
  resetProfileGuardForTests,
  resolveProfileContext,
  StaleProfileError,
} from "./profile-guard";

function fakeDriver(meta: Record<string, string> = {}): DatabaseDriver & { writes: string[] } {
  const writes: string[] = [];
  const driver: DatabaseDriver & { writes: string[] } = {
    writes,
    exec: async (sql) => {
      writes.push(sql);
    },
    run: async (sql) => {
      writes.push(sql);
    },
    query: async <T>(sql: string, params: readonly (string | number | null)[] = []) => {
      if (sql.includes("schema_meta")) {
        const key = String(params[0]);
        return (key in meta ? [{ key, value: meta[key] }] : []) as T[];
      }
      return [] as T[];
    },
    transaction: async (work) => work(driver),
  };
  return driver;
}

beforeEach(() => {
  resetProfileGuardForTests();
});

describe("M1 profile guard", () => {
  it("token goes stale after A -> B and stays stale after B -> A", async () => {
    noteActiveProfile("A");
    const tokenA = captureProfileToken();
    expect(isProfileTokenCurrent(tokenA)).toBe(true);
    await performProfileSwitch("B", async () => undefined);
    expect(isProfileTokenCurrent(tokenA)).toBe(false);
    expect(() => assertProfileTokenCurrent(tokenA)).toThrow(StaleProfileError);
    await performProfileSwitch("A", async () => undefined);
    // Same profile id, newer generation: still stale.
    expect(isProfileTokenCurrent(tokenA)).toBe(false);
    expect(captureProfileToken().profileId).toBe("A");
  });

  it("guarded driver writes abort after switch; reads still complete", async () => {
    noteActiveProfile("A");
    const raw = fakeDriver();
    const guarded = guardDriver(raw, captureProfileToken());
    expect(guarded.profileScopeId).toBe("A");
    await guarded.run("INSERT ok");
    await performProfileSwitch("B", async () => undefined);
    await expect(guarded.run("INSERT stale")).rejects.toSatisfy(isStaleProfileError);
    await expect(guarded.exec("DELETE stale")).rejects.toSatisfy(isStaleProfileError);
    await expect(guarded.transaction(async () => "x")).rejects.toSatisfy(isStaleProfileError);
    await expect(guarded.query("SELECT 1")).resolves.toEqual([]);
    expect(raw.writes).toEqual(["INSERT ok"]);
  });

  it("transaction drivers are guarded recursively", async () => {
    noteActiveProfile("A");
    const raw = fakeDriver();
    const token = captureProfileToken();
    const guarded = guardDriver(raw, token);
    await guarded.transaction(async (tx) => {
      expect(tx.profileScopeId).toBe("A");
      await tx.run("INSERT in tx");
      await performProfileSwitch("B", async () => undefined);
      await expect(tx.run("INSERT stale in tx")).rejects.toSatisfy(isStaleProfileError);
    });
  });

  it("drain handlers run before the generation bump, failures tolerated", async () => {
    noteActiveProfile("A");
    const tokenA = captureProfileToken();
    const seen: boolean[] = [];
    registerProfileDrain(() => {
      seen.push(isProfileTokenCurrent(tokenA));
    });
    registerProfileDrain(() => {
      throw new Error("drain failed");
    });
    await performProfileSwitch("B", async () => {
      seen.push(isProfileTokenCurrent(tokenA));
    });
    // During drain the old token is still current (flush is legal);
    // by apply time it is already stale.
    expect(seen).toEqual([true, false]);
    expect(captureProfileToken().profileId).toBe("B");
  });

  it("a hung drain does not hang the switch (time-capped)", async () => {
    noteActiveProfile("A");
    registerProfileDrain(() => new Promise<void>(() => undefined));
    await performProfileSwitch("B", async () => undefined, { drainTimeoutMs: 20 });
    expect(captureProfileToken().profileId).toBe("B");
  });

  it("resolveProfileContext keeps the captured profile after a switch", async () => {
    noteActiveProfile("A");
    const tokenA = captureProfileToken();
    await performProfileSwitch("B", async () => undefined);
    const raw = fakeDriver({ active_profile_id: "B" });
    const ctx = await resolveProfileContext(async () => raw, tokenA);
    expect(ctx?.profileId).toBe("A");
    expect(ctx?.driver.profileScopeId).toBe("A");
    await expect(ctx!.driver.run("INSERT stale")).rejects.toSatisfy(isStaleProfileError);
  });

  it("unknown token adopts the stored active profile on first open", async () => {
    const raw = fakeDriver({ active_profile_id: "stored-profile" });
    const ctx = await resolveProfileContext(async () => raw);
    expect(ctx?.profileId).toBe("stored-profile");
    expect(isProfileTokenCurrent(ctx!.token)).toBe(true);
  });

  it("no stored profile resolves to null context", async () => {
    const raw = fakeDriver();
    await expect(resolveProfileContext(async () => raw)).resolves.toBeNull();
  });
});
