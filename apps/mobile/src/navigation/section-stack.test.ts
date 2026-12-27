import { describe, expect, it } from "vitest";

import { SectionStackStore, sectionSwapParams } from "./section-stack";

describe("section stack", () => {
  it("pops one level at a time: flashcards -> tools -> hub", () => {
    const store = new SectionStackStore();
    expect(store.open("/practice", null, "tools")).toBe(true);
    expect(store.open("/practice", "tools", "flashcards")).toBe(true);
    expect(store.close("/practice", "flashcards")).toBe("tools");
    expect(store.close("/practice", "tools")).toBeNull();
    expect(store.current("/practice")).toBeNull();
  });

  it("deep-linked section (no walk) closes straight to the hub", () => {
    const store = new SectionStackStore();
    store.syncExternal("/practice", "enem");
    expect(store.close("/practice", "enem")).toBeNull();
  });

  it("external param change resets the parent chain", () => {
    const store = new SectionStackStore();
    store.open("/study", null, "more");
    store.open("/study", "more", "catalog");
    // Home shortcut deep-links to another section of the same tab.
    store.syncExternal("/study", "notes");
    expect(store.parents("/study")).toEqual([]);
    expect(store.close("/study", "notes")).toBeNull();
  });

  it("external reset to the hub clears everything", () => {
    const store = new SectionStackStore();
    store.open("/progress", null, "agenda");
    store.syncExternal("/progress", null);
    expect(store.current("/progress")).toBeNull();
    expect(store.close("/progress", null)).toBeNull();
  });

  it("opening the current section is a no-op (no duplicate parent)", () => {
    const store = new SectionStackStore();
    store.open("/practice", null, "tools");
    expect(store.open("/practice", "tools", "tools")).toBe(false);
    expect(store.parents("/practice")).toEqual([null]);
    expect(store.close("/practice", "tools")).toBeNull();
  });

  it("stacks are independent per pathname", () => {
    const store = new SectionStackStore();
    store.open("/practice", null, "tools");
    store.open("/settings", null, "theme");
    expect(store.close("/settings", "theme")).toBeNull();
    expect(store.current("/practice")).toBe("tools");
    expect(store.close("/practice", "tools")).toBeNull();
  });

  it("snapshot/restore rolls back a cancelled swap", () => {
    const store = new SectionStackStore();
    store.open("/practice", null, "tools");
    const before = store.snapshot("/practice");
    store.open("/practice", "tools", "bank");
    store.restore("/practice", before);
    expect(store.current("/practice")).toBe("tools");
    expect(store.close("/practice", "tools")).toBeNull();
  });

  it("re-opening after close pushes the new parent chain", () => {
    const store = new SectionStackStore();
    store.open("/study", null, "more");
    store.open("/study", "more", "manage");
    expect(store.close("/study", "manage")).toBe("more");
    store.open("/study", "more", "catalog");
    expect(store.close("/study", "catalog")).toBe("more");
    expect(store.close("/study", "more")).toBeNull();
  });
});

describe("section swap params", () => {
  it("clears aux deep-link params when closing to the hub", () => {
    const params = sectionSwapParams(null);
    expect(params.section).toBeUndefined();
    expect(params.start).toBeUndefined();
    expect(params.resume).toBeUndefined();
    expect(params.destination).toBeUndefined();
    expect(params.questionId).toBeUndefined();
    expect(params.moduleSubjectId).toBeUndefined();
    expect(params.moduleTopicId).toBeUndefined();
    expect(params.catalogQuery).toBeUndefined();
  });

  it("explicit extras for the incoming section win over the clearing", () => {
    const params = sectionSwapParams("bank", {
      moduleSubjectId: "s1",
      moduleTopicId: "t1",
    });
    expect(params.section).toBe("bank");
    expect(params.moduleSubjectId).toBe("s1");
    expect(params.moduleTopicId).toBe("t1");
    expect(params.start).toBeUndefined();
  });
});
