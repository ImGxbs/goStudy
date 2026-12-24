import { describe, expect, it } from "vitest";

import {
  DEFAULT_AI_SETTINGS,
  aiErrorMessageKey,
  aiSettingsPreferenceEntries,
  appendedSelection,
  initialSelection,
  invalidReasonMessageKey,
  loadApiKey,
  maskApiKey,
  normalizeApiKey,
  removeApiKey,
  resolveAiSettings,
  saveApiKey,
  secureStoreKeyFor,
  selectedItems,
  toggleSelected,
  type SecureKeyStore,
} from "./ai-logic";

function memoryStore(): SecureKeyStore & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    get: async (key) => entries.get(key) ?? null,
    set: async (key, value) => {
      entries.set(key, value);
    },
    remove: async (key) => {
      entries.delete(key);
    },
  };
}

describe("resolveAiSettings", () => {
  it("defaults to keyless Pollinations with BYOK models ready", () => {
    expect(resolveAiSettings({}, {})).toEqual(DEFAULT_AI_SETTINGS);
    expect(DEFAULT_AI_SETTINGS.providerId).toBe("pollinations");
    expect(DEFAULT_AI_SETTINGS.models.gemini).toBe("gemini-3.5-flash-lite");
    expect(DEFAULT_AI_SETTINGS.models.openrouter).toBe("openrouter/free");
  });

  it("profile preferences win over device settings, per key", () => {
    const resolved = resolveAiSettings(
      { aiProvider: "openrouter", aiModelGemini: "gemini-custom" },
      { aiProvider: "gemini", aiModelOpenRouter: "vendor/model:free" },
    );
    expect(resolved.providerId).toBe("openrouter");
    expect(resolved.models.gemini).toBe("gemini-custom");
    expect(resolved.models.openrouter).toBe("vendor/model:free");
  });

  it("invalid stored values fall through to defaults", () => {
    const resolved = resolveAiSettings({ aiProvider: "banana", aiModelGemini: "  " }, {});
    expect(resolved).toEqual(DEFAULT_AI_SETTINGS);
  });

  it("preference entries carry provider/model only, never a key", () => {
    const entries = aiSettingsPreferenceEntries(DEFAULT_AI_SETTINGS);
    expect(entries.map((entry) => entry.key)).toEqual([
      "aiProvider",
      "aiModelGemini",
      "aiModelOpenRouter",
    ]);
  });
});

describe("key storage logic (mocked secure store)", () => {
  it("saves, loads, replaces and removes per provider", async () => {
    const store = memoryStore();
    expect(await loadApiKey(store, "gemini")).toBeNull();
    expect(await saveApiKey(store, "gemini", "  abc123key  ")).toBe(true);
    expect(await loadApiKey(store, "gemini")).toBe("abc123key");
    expect(await loadApiKey(store, "openrouter")).toBeNull();
    expect(await saveApiKey(store, "gemini", "replacement")).toBe(true);
    expect(await loadApiKey(store, "gemini")).toBe("replacement");
    await removeApiKey(store, "gemini");
    expect(await loadApiKey(store, "gemini")).toBeNull();
    expect(store.entries.size).toBe(0);
  });

  it("rejects empty, whitespace-containing and oversized keys", async () => {
    const store = memoryStore();
    expect(normalizeApiKey("")).toBeNull();
    expect(normalizeApiKey("has space")).toBeNull();
    expect(normalizeApiKey("x".repeat(513))).toBeNull();
    expect(await saveApiKey(store, "gemini", "  ")).toBe(false);
    expect(store.entries.size).toBe(0);
  });

  it("masks keys and namespaces store entries per provider", () => {
    expect(maskApiKey("abcdefgh1234")).toBe("••••1234");
    expect(maskApiKey("abc")).toBe("••••");
    expect(secureStoreKeyFor("gemini")).toBe("ai_api_key_gemini");
    expect(secureStoreKeyFor("openrouter")).toBe("ai_api_key_openrouter");
  });
});

describe("preview selection logic", () => {
  it("selects all except duplicates initially", () => {
    expect([...initialSelection(4, new Set([1, 3]))]).toEqual([0, 2]);
  });

  it("appending a page keeps prior choices and selects new non-duplicates", () => {
    // User deselected index 1 of the first page; load-more adds 2
    // items, the second a duplicate.
    expect([...appendedSelection(new Set([0, 2]), 3, 5, new Set([4]))]).toEqual([0, 2, 3]);
  });

  it("toggles and filters confirmed items in order", () => {
    let selected = initialSelection(3, new Set());
    selected = toggleSelected(selected, 1);
    expect(selectedItems(["a", "b", "c"], selected)).toEqual(["a", "c"]);
    selected = toggleSelected(selected, 1);
    expect(selectedItems(["a", "b", "c"], selected)).toEqual(["a", "b", "c"]);
  });
});

describe("localization key mapping", () => {
  it("maps every error and invalid-reason code", () => {
    expect(aiErrorMessageKey("rate_limit")).toBe("ai.errorRateLimit");
    expect(aiErrorMessageKey("missing_key")).toBe("ai.errorMissingKey");
    expect(invalidReasonMessageKey("invalid_payload")).toBe("ai.invalidPayload");
    expect(invalidReasonMessageKey("duplicate_in_batch")).toBe("ai.invalidDuplicate");
  });
});
