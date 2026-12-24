import { describe, expect, it, vi } from "vitest";

import { BACK_PRIORITY, BackRegistry } from "./back-registry";

describe("back registry", () => {
  it("dispatches deepest tier first: overlay > session > catalog > section", () => {
    const registry = new BackRegistry();
    const order: string[] = [];
    const record = (name: string) => () => {
      order.push(name);
      return false;
    };
    // Registered shallow-first on purpose: priority, not mount
    // order, must decide.
    registry.register(BACK_PRIORITY.section, record("section"));
    registry.register(BACK_PRIORITY.catalog, record("catalog"));
    registry.register(BACK_PRIORITY.session, record("session"));
    registry.register(BACK_PRIORITY.overlay, record("overlay"));
    expect(registry.dispatch()).toBe(false);
    expect(order).toEqual(["overlay", "session", "catalog", "section"]);
  });

  it("stops at the first handler that consumes the press", () => {
    const registry = new BackRegistry();
    const section = vi.fn(() => true);
    registry.register(BACK_PRIORITY.section, section);
    registry.register(BACK_PRIORITY.session, () => true);
    expect(registry.dispatch()).toBe(true);
    expect(section).not.toHaveBeenCalled();
  });

  it("newest registration wins within a tier (focused screen re-registers)", () => {
    const registry = new BackRegistry();
    const stale = vi.fn(() => true);
    const fresh = vi.fn(() => true);
    registry.register(BACK_PRIORITY.view, stale);
    registry.register(BACK_PRIORITY.view, fresh);
    expect(registry.dispatch()).toBe(true);
    expect(fresh).toHaveBeenCalledOnce();
    expect(stale).not.toHaveBeenCalled();
  });

  it("unregister removes the handler and is idempotent", () => {
    const registry = new BackRegistry();
    const handler = vi.fn(() => true);
    const unregister = registry.register(BACK_PRIORITY.session, handler);
    unregister();
    unregister();
    expect(registry.size).toBe(0);
    expect(registry.dispatch()).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it("a handler unregistering itself mid-dispatch does not break dispatch", () => {
    const registry = new BackRegistry();
    const unregister = registry.register(BACK_PRIORITY.session, () => {
      unregister();
      return true;
    });
    registry.register(BACK_PRIORITY.section, () => true);
    expect(registry.dispatch()).toBe(true);
    // Next press falls through to the section handler.
    expect(registry.dispatch()).toBe(true);
    expect(registry.size).toBe(1);
  });

  it("a throwing handler does not consume and dispatch continues", () => {
    const registry = new BackRegistry();
    registry.register(BACK_PRIORITY.section, () => true);
    registry.register(BACK_PRIORITY.session, () => {
      throw new Error("boom");
    });
    expect(registry.dispatch()).toBe(true);
  });

  it("empty registry does not consume (navigator default applies)", () => {
    expect(new BackRegistry().dispatch()).toBe(false);
  });
});
