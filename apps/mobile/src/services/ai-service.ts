/**
 * Stage 6 application service: keyless-by-default online AI, BYOK optional.
 *
 * - API keys: Expo SecureStore only (per provider). Never SQLite,
 *   preferences, .studyprofile, or logs. Removing deletes immediately.
 * - Provider/model selection: device meta + active profile
 *   preferences (portable, no secret), same pattern as Stage 3.
 * - Generation: packages/ai adapters with the global fetch; typed
 *   AIError codes surface to the UI for localization. No auto-retry.
 * - Saving: only user-confirmed preview items, through the existing
 *   learning repositories with source "ai" + provider/model
 *   provenance. Free-text subject/topic names find-or-create the
 *   Stage 4 entities at save time (never before confirmation).
 */
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

import {
  AIError,
  generateExplanation,
  generateFlashcards,
  generateQuestions,
  getProvider,
  type BatchResult,
  type ExplanationDraft,
  type FlashcardDraft,
  type AIProvider,
  type GenerationOutcome,
  type GenerationRequest,
  type ProviderCallOptions,
  type QuestionDraft,
} from "@study-platform/ai";
import {
  normalizeSearchText,
  planIncomingDedup,
  nowIso,
  uuidv7,
  PREFERENCE_KEYS,
  type DatabaseDriver,
  type Question,
} from "@study-platform/core";
import {
  MetaRepository,
  META_KEYS,
  PreferencesRepository,
  SubjectRepository,
  TopicRepository,
} from "@study-platform/db";

import {
  aiSettingsPreferenceEntries,
  loadApiKey,
  maskApiKey,
  removeApiKey,
  resolveAiSettings,
  saveApiKey,
  type AiSettings,
  type SecureKeyStore,
} from "./ai-logic";
import { logBestEffortFailure } from "./diagnostics-service";
import {
  createFlashcard,
  createQuestion,
  listQuestions,
  updateQuestionExplanation,
} from "./learning-service";
import { mergeProfileSignal, NETWORK_BUDGETS } from "./network-deadline";
import { captureProfileToken, requireProfileContext, resolveProfileContext } from "./profile-guard";
import { getAppDatabase, getThisDeviceId } from "./profile-service";

export type { AiSettings } from "./ai-logic";

/* Secure storage adapter ---------------------------------------------- */

const secureKeyStore: SecureKeyStore = {
  get: (key) => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value),
  remove: (key) => SecureStore.deleteItemAsync(key),
};

export interface KeyStatus {
  configured: boolean;
  /** Masked form for display (bullets + last 4), never the key. */
  masked: string | null;
}

export async function getKeyStatus(providerId: string): Promise<KeyStatus> {
  try {
    const key = await loadApiKey(secureKeyStore, providerId);
    return { configured: key !== null, masked: key ? maskApiKey(key) : null };
  } catch (error) {
    logBestEffortFailure("ai_key_status_read_failed", error);
    return { configured: false, masked: null };
  }
}

/** Store/replace a provider key in SecureStore. False = invalid input. */
export async function storeApiKey(providerId: string, rawKey: string): Promise<boolean> {
  return saveApiKey(secureKeyStore, providerId, rawKey);
}

/** Delete a provider key from SecureStore immediately. */
export async function deleteApiKey(providerId: string): Promise<void> {
  await removeApiKey(secureKeyStore, providerId);
}

/* Provider/model settings --------------------------------------------- */

const DEVICE_META_KEY_BY_PREFERENCE: Record<string, string> = {
  [PREFERENCE_KEYS.aiProvider]: META_KEYS.deviceAiProvider,
  [PREFERENCE_KEYS.aiModelGemini]: META_KEYS.deviceAiModelGemini,
  [PREFERENCE_KEYS.aiModelOpenRouter]: META_KEYS.deviceAiModelOpenRouter,
};

async function readAiSettings(driver: DatabaseDriver): Promise<AiSettings> {
  const meta = new MetaRepository(driver);
  const [activeId, deviceProvider, deviceGemini, deviceOpenRouter] = await Promise.all([
    meta.get(META_KEYS.activeProfileId),
    meta.get(META_KEYS.deviceAiProvider),
    meta.get(META_KEYS.deviceAiModelGemini),
    meta.get(META_KEYS.deviceAiModelOpenRouter),
  ]);
  const profilePrefs: Record<string, unknown> = {};
  if (activeId) {
    const prefs = await new PreferencesRepository(driver).listForProfile(activeId);
    for (const pref of prefs) profilePrefs[pref.key] = pref.value;
  }
  return resolveAiSettings(profilePrefs, {
    [PREFERENCE_KEYS.aiProvider]: deviceProvider,
    [PREFERENCE_KEYS.aiModelGemini]: deviceGemini,
    [PREFERENCE_KEYS.aiModelOpenRouter]: deviceOpenRouter,
  });
}

export async function loadAiSettings(): Promise<AiSettings> {
  return readAiSettings(await getAppDatabase());
}

/** Persist provider/model to device meta + active profile preferences. */
export async function saveAiSettings(settings: AiSettings): Promise<void> {
  const token = captureProfileToken();
  const rawDriver = await getAppDatabase();
  const ctx = await resolveProfileContext(async () => rawDriver, token);
  const meta = new MetaRepository(rawDriver);
  const activeId = ctx?.profileId ?? null;
  const preferences = new PreferencesRepository(ctx?.driver ?? rawDriver);
  const now = nowIso();
  for (const entry of aiSettingsPreferenceEntries(settings)) {
    const deviceKey = DEVICE_META_KEY_BY_PREFERENCE[entry.key];
    if (deviceKey) await meta.set(deviceKey, entry.value);
    if (activeId) {
      await preferences.set({
        profileId: activeId,
        key: entry.key,
        value: entry.value,
        updatedAt: now,
        originDeviceId: getThisDeviceId() ?? "unknown-device",
      });
    }
  }
}

/* Generation ------------------------------------------------------------ */

async function providerAndKey(providerId: string, model: string) {
  const provider = getProvider(providerId);
  if (!provider) throw new AIError("unavailable", `Unknown provider ${providerId}.`);
  const apiKey = await loadApiKey(secureKeyStore, providerId);
  if (!apiKey && provider.capabilities.requiresApiKey) {
    throw new AIError("missing_key", "No API key configured for this provider.");
  }
  return { provider, options: { apiKey: apiKey ?? "", model } };
}

/** Test key + model with one cheap generation. Throws AIError. */
export async function testAiConnection(
  providerId: string,
  model: string,
  signal?: AbortSignal,
): Promise<void> {
  const { provider, options } = await providerAndKey(providerId, model);
  const scoped = mergeProfileSignal(signal);
  try {
    await provider.testConnection({
      ...options,
      signal: scoped.signal,
      totalTimeoutMs: NETWORK_BUDGETS.connectionTest,
    });
  } finally {
    scoped.dispose();
  }
}

export interface AiCallBudget {
  signal?: AbortSignal | undefined;
  /** Remaining total budget from an enclosing operation (M4). */
  totalTimeoutMs?: number;
}

async function generateWithBudget<T>(
  providerId: string,
  model: string,
  budget: AiCallBudget | undefined,
  run: (provider: AIProvider, options: ProviderCallOptions) => Promise<T>,
): Promise<T> {
  const { provider, options } = await providerAndKey(providerId, model);
  // M4: profile switch / caller exit aborts generation; the
  // keyless chain enforces the total budget incl. queue wait.
  const scoped = mergeProfileSignal(budget?.signal);
  try {
    return await run(provider, {
      ...options,
      signal: scoped.signal,
      totalTimeoutMs: budget?.totalTimeoutMs ?? NETWORK_BUDGETS.aiGeneration,
    });
  } finally {
    scoped.dispose();
  }
}

export async function generateAiQuestions(
  providerId: string,
  model: string,
  request: GenerationRequest,
  signal?: AbortSignal,
  budget?: { totalTimeoutMs?: number },
): Promise<GenerationOutcome<BatchResult<QuestionDraft>>> {
  return generateWithBudget(providerId, model, { signal, ...budget }, (provider, options) =>
    generateQuestions(provider, request, options),
  );
}

export async function generateAiFlashcards(
  providerId: string,
  model: string,
  request: GenerationRequest,
  signal?: AbortSignal,
  budget?: { totalTimeoutMs?: number },
): Promise<GenerationOutcome<BatchResult<FlashcardDraft>>> {
  return generateWithBudget(providerId, model, { signal, ...budget }, (provider, options) =>
    generateFlashcards(provider, request, options),
  );
}

export async function generateAiExplanation(
  providerId: string,
  model: string,
  request: GenerationRequest,
  signal?: AbortSignal,
  budget?: { totalTimeoutMs?: number },
): Promise<GenerationOutcome<ExplanationDraft>> {
  return generateWithBudget(providerId, model, { signal, ...budget }, (provider, options) =>
    generateExplanation(provider, request, options),
  );
}

/* Saving confirmed preview items ---------------------------------------- */

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

export interface SaveTarget {
  /** Existing subject id, or null to find-or-create by name. */
  subjectId: string | null;
  subjectName: string;
  /** Existing topic id, or null to find-or-create by name (if given). */
  topicId: string | null;
  topicName: string | null;
}

/**
 * Resolve the save target to concrete subject/topic ids, creating
 * Stage 4 entities for free-text names (normalized-name match first,
 * so "Matemática" reuses the existing subject). Called only after
 * the user confirms the preview.
 */
export async function resolveSaveTarget(
  target: SaveTarget,
): Promise<{ subjectId: string; topicId: string | null }> {
  const { driver, profileId } = await requireProfileContext(getAppDatabase);
  const now = nowIso();
  const base = {
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: getThisDeviceId() ?? "unknown-device",
  };

  let subjectId = target.subjectId;
  if (subjectId) {
    // M1: a target captured under another profile must not receive
    // this profile's saved items (or vice versa).
    const owner = await new SubjectRepository(driver).get(subjectId);
    if (!owner || owner.profileId !== profileId) {
      throw new Error("Save target subject belongs to another profile");
    }
  }
  if (!subjectId) {
    const subjects = await new SubjectRepository(driver).list(profileId);
    const wanted = normalizeSearchText(target.subjectName);
    const existing = subjects.find((subject) => normalizeSearchText(subject.name) === wanted);
    if (existing) {
      subjectId = existing.id;
    } else {
      subjectId = newId();
      await new SubjectRepository(driver).upsert({
        id: subjectId,
        profileId,
        categoryId: null,
        name: target.subjectName.trim(),
        colorToken: null,
        icon: null,
        sortOrder: 0,
        archivedAt: null,
        isFavorite: false,
        ...base,
      });
    }
  }

  let topicId = target.topicId;
  if (topicId) {
    const owner = await new TopicRepository(driver).get(topicId);
    if (!owner || owner.profileId !== profileId || owner.subjectId !== subjectId) {
      throw new Error("Save target topic belongs to another profile");
    }
  }
  if (!topicId && target.topicName?.trim()) {
    const topics = await new TopicRepository(driver).listForSubject(subjectId);
    const wanted = normalizeSearchText(target.topicName);
    const existing = topics.find((topic) => normalizeSearchText(topic.name) === wanted);
    if (existing) {
      topicId = existing.id;
    } else {
      topicId = newId();
      await new TopicRepository(driver).upsert({
        id: topicId,
        profileId,
        subjectId,
        parentTopicId: null,
        name: target.topicName.trim(),
        sortOrder: 0,
        isFavorite: false,
        ...base,
      });
    }
  }
  return { subjectId, topicId };
}

/**
 * Save confirmed question drafts with AI provenance. Returns the
 * count actually saved: cross-source dedup blocks an AI copy of a
 * question already in the bank (official/unofficial/own copies
 * always win over AI), so the database holds no duplicates.
 */
export async function saveQuestionDrafts(
  drafts: readonly QuestionDraft[],
  target: SaveTarget,
  provenance: { providerId: string; model: string },
): Promise<number> {
  const { subjectId, topicId } = await resolveSaveTarget(target);
  const existing = await listQuestions({ includeQualityFlagged: true }).catch((error) => {
    logBestEffortFailure("ai_dedup_bank_read_failed", error);
    return [] as Question[];
  });
  const plan = planIncomingDedup(
    drafts.map((draft) => ({
      prompt: draft.prompt,
      type: draft.type,
      payload: draft.payload,
      source: "ai",
      aiProvider: provenance.providerId,
      provenanceTier: "ai" as const,
      draft,
    })),
    existing,
  );
  let saved = 0;
  for (const action of plan.actions) {
    if (action.kind !== "save") continue;
    const draft = action.item.draft;
    saved += 1;
    await createQuestion({
      subjectId,
      topicId,
      type: draft.type,
      prompt: draft.prompt,
      explanation: draft.explanation,
      difficulty: draft.difficulty,
      payload: draft.payload,
      source: "ai",
      aiProvider: provenance.providerId,
      aiModel: provenance.model,
      provenanceTier: "ai",
      sourceName: null,
    });
  }
  return saved;
}

/** Save confirmed flashcard drafts with AI provenance. Returns count. */
export async function saveFlashcardDrafts(
  drafts: readonly FlashcardDraft[],
  target: SaveTarget,
  provenance: { providerId: string; model: string },
): Promise<number> {
  const { subjectId, topicId } = await resolveSaveTarget(target);
  for (const draft of drafts) {
    await createFlashcard({
      subjectId,
      topicId,
      front: draft.front,
      back: draft.back,
      source: "ai",
      aiProvider: provenance.providerId,
      aiModel: provenance.model,
    });
  }
  return drafts.length;
}

/** Apply a confirmed explanation to an existing question. */
export async function applyExplanationToQuestion(
  question: Question,
  explanation: string,
  provenance: { providerId: string; model: string },
): Promise<void> {
  await updateQuestionExplanation(question, explanation, {
    aiProvider: provenance.providerId,
    aiModel: provenance.model,
  });
}

/** Save a confirmed explanation as a flashcard (front = target). */
export async function saveExplanationAsFlashcard(
  front: string,
  explanation: string,
  target: SaveTarget,
  provenance: { providerId: string; model: string },
): Promise<void> {
  await saveFlashcardDrafts([{ front, back: explanation }], target, provenance);
}

/* Selected-provider helpers (Refinement 1 AI tools) -------------------- */

export interface SelectedAiProvider {
  providerId: string;
  model: string;
  /** True for the keyless default (no key to paste, ever). */
  keyless: boolean;
  /** True when the provider can receive a photo (R1.11). */
  vision: boolean;
  /** True when a BYOK key is required but none is saved yet. */
  missingKey: boolean;
}

/** The provider/model the AI tools will use, without generating. */
export async function loadSelectedAiProvider(): Promise<SelectedAiProvider> {
  const settings = await loadAiSettings();
  const provider = getProvider(settings.providerId) ?? getProvider("pollinations")!;
  const model = settings.models[provider.id] ?? provider.defaultModel;
  const key = provider.capabilities.requiresApiKey
    ? await loadApiKey(secureKeyStore, provider.id)
    : null;
  return {
    providerId: provider.id,
    model,
    keyless: !provider.capabilities.requiresApiKey,
    vision: provider.capabilities.vision,
    missingKey: provider.capabilities.requiresApiKey && !key,
  };
}

/**
 * Run one generation with the currently selected provider/model
 * (keyless by default). Throws typed AIError, including missing_key
 * when a BYOK provider is selected without a saved key.
 */
export async function withSelectedAiProvider<T>(
  work: (provider: AIProvider, options: ProviderCallOptions) => Promise<T>,
  budget?: AiCallBudget,
): Promise<T> {
  const settings = await loadAiSettings();
  const providerId = getProvider(settings.providerId) ? settings.providerId : "pollinations";
  const provider = getProvider(providerId)!;
  const model = settings.models[providerId] ?? provider.defaultModel;
  const { options } = await providerAndKey(providerId, model);
  const scoped = mergeProfileSignal(budget?.signal);
  try {
    return await work(provider, {
      ...options,
      signal: scoped.signal,
      totalTimeoutMs: budget?.totalTimeoutMs ?? NETWORK_BUDGETS.aiGeneration,
    });
  } finally {
    scoped.dispose();
  }
}
