import { describe, expect, it } from "vitest";

import { abortableSleep, combineSignals, createDeadline, isAbortError } from "../src/deadline";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("createDeadline (M4 total budget)", () => {
  it("aborts with reason=deadline when the budget expires", async () => {
    const deadline = createDeadline(20);
    expect(deadline.signal.aborted).toBe(false);
    expect(deadline.reason()).toBeNull();
    await wait(40);
    expect(deadline.signal.aborted).toBe(true);
    expect(deadline.reason()).toBe("deadline");
    expect(deadline.expired()).toBe(true);
    expect(deadline.remainingMs()).toBe(0);
    expect(deadline.timeoutFor(10_000)).toBe(0);
    deadline.dispose();
  });

  it("aborts with reason=parent when the parent signal aborts first", () => {
    const parent = new AbortController();
    const deadline = createDeadline(60_000, parent.signal);
    parent.abort();
    expect(deadline.signal.aborted).toBe(true);
    expect(deadline.reason()).toBe("parent");
    deadline.dispose();
  });

  it("is born aborted when the parent already aborted", () => {
    const parent = new AbortController();
    parent.abort();
    const deadline = createDeadline(60_000, parent.signal);
    expect(deadline.signal.aborted).toBe(true);
    expect(deadline.reason()).toBe("parent");
    deadline.dispose();
  });

  it("timeoutFor caps an attempt at the remaining budget", () => {
    let now = 1_000;
    const deadline = createDeadline(10_000, null, () => now);
    expect(deadline.timeoutFor(15_000)).toBe(10_000);
    now += 4_000;
    expect(deadline.remainingMs()).toBe(6_000);
    expect(deadline.timeoutFor(15_000)).toBe(6_000);
    expect(deadline.timeoutFor(2_000)).toBe(2_000);
    now += 6_000;
    expect(deadline.expired()).toBe(true);
    expect(deadline.timeoutFor(2_000)).toBe(0);
    deadline.dispose();
  });

  it("dispose stops the timer and the parent listener", async () => {
    const parent = new AbortController();
    const deadline = createDeadline(20, parent.signal);
    deadline.dispose();
    deadline.dispose();
    parent.abort();
    await wait(40);
    expect(deadline.signal.aborted).toBe(false);
  });

  it("sanitizes a non-positive budget instead of hanging forever", () => {
    const deadline = createDeadline(0);
    expect(deadline.totalMs).toBeGreaterThan(0);
    deadline.dispose();
  });
});

describe("combineSignals", () => {
  it("aborts when any source aborts and ignores nullish sources", () => {
    const a = new AbortController();
    const b = new AbortController();
    const combined = combineSignals([null, a.signal, undefined, b.signal]);
    expect(combined.signal.aborted).toBe(false);
    b.abort();
    expect(combined.signal.aborted).toBe(true);
    combined.dispose();
  });

  it("dispose detaches listeners", () => {
    const a = new AbortController();
    const combined = combineSignals([a.signal]);
    combined.dispose();
    a.abort();
    expect(combined.signal.aborted).toBe(false);
  });
});

describe("abortableSleep", () => {
  it("resolves after the delay", async () => {
    await expect(abortableSleep(5)).resolves.toBeUndefined();
  });

  it("rejects promptly on abort instead of sleeping through", async () => {
    const controller = new AbortController();
    const started = Date.now();
    const sleeping = abortableSleep(10_000, controller.signal);
    controller.abort();
    await expect(sleeping).rejects.toSatisfy(isAbortError);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("rejects immediately when already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(abortableSleep(5, controller.signal)).rejects.toSatisfy(isAbortError);
  });
});
