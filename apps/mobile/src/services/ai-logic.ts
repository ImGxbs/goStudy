/**
 * Pure AI settings/key/preview logic (Stage 6), free of Expo/SQLite/
 * React imports so it is unit-testable like settings-logic.ts. The
 * ai-service feeds it stored values and a secure-store adapter.
 *
 * Security invariant: API keys exist only behind the SecureKeyStore
 * port (Expo SecureStore in the app). Provider/model selection is a
 * normal preference; the key never is.
 */
import {
  AI_PROVIDERS,
  getProvider,
  type AIErrorCode,
  type InvalidReasonCode,
} from "@study-platform/ai";
import { PREFERENCE_KEYS } from "@study-platform/core";

export interface AiSettings {
  providerId: string;
  /** Model id per provider id (user-configurable, presets suggested). */
  models: Record<string, string>;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  providerId: "pollinations",
  models: Object.fromEntries(AI_PROVIDERS.map((provider) => [provider.id, provider.defaultModel])),
};

const MODEL_PREFERENCE_KEY: Record<string, string> = {
  gemini: PREFERENCE_KEYS.aiModelGemini,
  openrouter: PREFERENCE_KEYS.aiModelOpenRouter,
};

function validProviderId(value: unknown): string | null {
  return typeof value === "string" && getProvider(value) ? value : null;
}

function validModel(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 200
    ? value.trim()
    : null;
}

/**
 * Resolve effective AI settings: profile preferences > device meta >
 * defaults, per key (same precedence as Stage 3 settings).
 */
export function resolveAiSettings(
  profilePrefs: Readonly<Record<string, unknown>>,
  deviceSettings: Readonly<Record<string, unknown>>,
): AiSettings {
  const models: Record<string, string> = { ...DEFAULT_AI_SETTINGS.models };
  for (const provider of AI_PROVIDERS) {
    const prefKey = MODEL_PREFERENCE_KEY[provider.id];
    if (!prefKey) continue;
    const model = validModel(profilePrefs[prefKey]) ?? validModel(deviceSettings[prefKey]);
    if (model) models[provider.id] = model;
  }
  return {
    providerId:
      validProviderId(profilePrefs[PREFERENCE_KEYS.aiProvider]) ??
      validProviderId(deviceSettings[PREFERENCE_KEYS.aiProvider]) ??
      DEFAULT_AI_SETTINGS.providerId,
    models,
  };
}

/** Preference entries to persist for a settings change (no keys, ever). */
export function aiSettingsPreferenceEntries(
  settings: AiSettings,
): { key: string; value: string }[] {
  const entries: { key: string; value: string }[] = [
    { key: PREFERENCE_KEYS.aiProvider, value: settings.providerId },
  ];
  for (const provider of AI_PROVIDERS) {
    const prefKey = MODEL_PREFERENCE_KEY[provider.id];
    const model = settings.models[provider.id];
    if (prefKey && model) entries.push({ key: prefKey, value: model });
  }
  return entries;
}

/* Secure key storage -------------------------------------------------- */

/** Port implemented by Expo SecureStore in ai-service; mocked in tests. */
export interface SecureKeyStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** SecureStore entry name per provider (not a secret itself). */
export function secureStoreKeyFor(providerId: string): string {
  return `ai_api_key_${providerId.replace(/[^a-z0-9_-]/gi, "_")}`;
}

export const MAX_API_KEY_LENGTH = 512;

/** Trim/validate a pasted key; null when unusable. Never logged. */
export function normalizeApiKey(raw: string): string | null {
  const key = raw.trim();
  if (!key || key.length > MAX_API_KEY_LENGTH || /\s/.test(key)) return null;
  return key;
}

export async function saveApiKey(
  store: SecureKeyStore,
  providerId: string,
  rawKey: string,
): Promise<boolean> {
  const key = normalizeApiKey(rawKey);
  if (!key) return false;
  await store.set(secureStoreKeyFor(providerId), key);
  return true;
}

export async function loadApiKey(
  store: SecureKeyStore,
  providerId: string,
): Promise<string | null> {
  const key = await store.get(secureStoreKeyFor(providerId));
  return key && key.trim() ? key.trim() : null;
}

export async function removeApiKey(store: SecureKeyStore, providerId: string): Promise<void> {
  await store.remove(secureStoreKeyFor(providerId));
}

/** Masked display for a saved key: bullets + last 4 chars at most. */
export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

/* Error / invalid-reason localization keys ---------------------------- */

const ERROR_KEYS: Record<AIErrorCode, string> = {
  auth: "ai.errorAuth",
  rate_limit: "ai.errorRateLimit",
  network: "ai.errorNetwork",
  invalid_response: "ai.errorInvalidResponse",
  unavailable: "ai.errorUnavailable",
  timeout: "ai.errorTimeout",
  cancelled: "ai.errorCancelled",
  missing_key: "ai.errorMissingKey",
  invalid_request: "ai.errorInvalidRequest",
};

export function aiErrorMessageKey(code: AIErrorCode): string {
  return ERROR_KEYS[code];
}

const INVALID_KEYS: Record<InvalidReasonCode, string> = {
  not_an_object: "ai.invalidNotObject",
  missing_prompt: "ai.invalidMissingPrompt",
  missing_explanation: "ai.invalidMissingExplanation",
  unknown_type: "ai.invalidUnknownType",
  type_not_requested: "ai.invalidTypeNotRequested",
  invalid_payload: "ai.invalidPayload",
  missing_front: "ai.invalidMissingFront",
  missing_back: "ai.invalidMissingBack",
  duplicate_in_batch: "ai.invalidDuplicate",
  weak_distractors: "ai.invalidWeakDistractors",
};

export function invalidReasonMessageKey(reason: InvalidReasonCode): string {
  return INVALID_KEYS[reason];
}

/* Preview selection --------------------------------------------------- */

/** Toggle one preview item's selection; returns a new set. */
export function toggleSelected(selected: ReadonlySet<number>, index: number): Set<number> {
  const next = new Set(selected);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  return next;
}

/** Initially select every valid item except known duplicates. */
export function initialSelection(
  count: number,
  duplicateIndexes: ReadonlySet<number>,
): Set<number> {
  const selected = new Set<number>();
  for (let index = 0; index < count; index++) {
    if (!duplicateIndexes.has(index)) selected.add(index);
  }
  return selected;
}

/**
 * Selection after appending a new page of candidates ("load more"):
 * the user's existing choices for the first `previousCount` items
 * are kept exactly (deselections included); only the new items get
 * the initial select-all-except-duplicates treatment.
 */
export function appendedSelection(
  previous: ReadonlySet<number>,
  previousCount: number,
  totalCount: number,
  duplicateIndexes: ReadonlySet<number>,
): Set<number> {
  const selected = new Set([...previous].filter((index) => index < previousCount));
  for (let index = previousCount; index < totalCount; index++) {
    if (!duplicateIndexes.has(index)) selected.add(index);
  }
  return selected;
}

/** Items the user confirmed in preview, in original order. */
export function selectedItems<T>(items: readonly T[], selected: ReadonlySet<number>): T[] {
  return items.filter((_item, index) => selected.has(index));
}
