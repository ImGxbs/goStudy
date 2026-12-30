/**
 * Refinement 1 AI study tools service (R1.8-R1.11).
 *
 * - Every tool runs on the selected provider: keyless Pollinations
 *   by default (no key pasting in the core flow), Gemini/OpenRouter
 *   BYOK only when the student chose them in Settings. AI is a free
 *   plus, never a paywall; rate-limit/offline errors surface typed.
 * - Summaries, tutor explanations and hints are cached device-locally
 *   per profile (`schema_meta`, never exported) so repeats are free
 *   and work offline.
 * - Essays persist as entities (history + .studyprofile export);
 *   the text leaves the device only inside the correction request.
 * - Photo images are sent only on explicit tap to a vision-capable
 *   provider and stored only when the student saves them.
 */
import { logBestEffortFailure } from "../services/diagnostics-service";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";

import {
  AIError,
  generateEssayChunkNotes,
  generateEssayCorrection,
  generateHint,
  generatePhotoSolution,
  generateSummary,
  generateTutorExplanation,
  planEssayCorrection,
  type ExplanationDraft,
  type GenerationRequest,
  type HintDraft,
  type PhotoSolutionDraft,
  type SummaryDraft,
} from "@study-platform/ai";
import {
  nowIso,
  uuidv7,
  type Attempt,
  type EssaySubmission,
  type Locale,
  type Question,
} from "@study-platform/core";
import { EssayRepository, MetaRepository, META_KEYS } from "@study-platform/db";

import {
  loadSelectedAiProvider,
  resolveSaveTarget,
  saveFlashcardDrafts,
  withSelectedAiProvider,
} from "../services/ai-service";
import { createNote, loadStudyData } from "../services/content-service";
import { NETWORK_BUDGETS } from "../services/network-deadline";
import { createQuestion, loadPracticeData, updateQuestion } from "../services/learning-service";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import {
  hintCacheKey,
  hintContextFor,
  isHintSafe,
  resolutionContradictsKey,
  parseAiCache,
  PHOTO_SOURCE_NAME,
  photoSaveKind,
  summaryCacheKey,
  tutorCacheKey,
  tutorContextFor,
  upsertAiCache,
  type AnswerLabels,
  type CachedAiEntry,
} from "./ai-tools-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

async function profileContext(token: ProfileToken = captureProfileToken()) {
  return resolveProfileContext(getAppDatabase, token);
}

/* Device-local AI cache -------------------------------------------------- */

async function readCache(token: ProfileToken = captureProfileToken()) {
  const ctx = await profileContext(token);
  if (!ctx) return { profileId: null, cache: parseAiCache(null), driver: null };
  const raw = await new MetaRepository(ctx.driver).get(
    `${META_KEYS.aiCachePrefix}${ctx.profileId}`,
  );
  return { profileId: ctx.profileId, cache: parseAiCache(raw), driver: ctx.driver };
}

/**
 * Whole device-local AI cache (R2.13: cached tutor explanations are
 * surfaced as AI commentary with origin labels; offline by design).
 */
export async function loadAiCacheEntries() {
  try {
    const { cache } = await readCache();
    return cache;
  } catch (error) {
    logBestEffortFailure("ai_cache_read_failed", error);
    return parseAiCache(null);
  }
}

export async function getCachedAi<T>(
  key: string,
  token?: ProfileToken,
): Promise<CachedAiEntry<T> | null> {
  try {
    const { cache } = await readCache(token);
    return (cache[key] as CachedAiEntry<T> | undefined) ?? null;
  } catch {
    return null;
  }
}

async function putCachedAi(
  key: string,
  entry: CachedAiEntry,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  try {
    const { profileId, cache, driver } = await readCache(token);
    if (!profileId || !driver) return;
    await new MetaRepository(driver).set(
      `${META_KEYS.aiCachePrefix}${profileId}`,
      JSON.stringify(upsertAiCache(cache, key, entry)),
    );
  } catch (error) {
    // Cache is an optimization; a failed write never fails the tool.
    logBestEffortFailure("ai_cache_write_failed", error);
  }
}

export interface AiToolResult<T> {
  result: T;
  providerId: string;
  model: string;
  fromCache: boolean;
}

/* R1.8 lesson/module summary ---------------------------------------------- */

export interface SummaryInput {
  scope: "lesson" | "module";
  /** Lesson id or module topic id (cache identity). */
  id: string;
  subjectName: string;
  topicName: string | null;
  title: string;
  submoduleNames: string[];
  lessonTitles: string[];
  description: string | null;
  locale: Locale;
  /** Skip the cache and generate again (user tapped regenerate). */
  force?: boolean;
  signal?: AbortSignal;
}

export async function summarizeWithAi(input: SummaryInput): Promise<AiToolResult<SummaryDraft>> {
  const token = captureProfileToken();
  const key = summaryCacheKey(input.scope, input.id, input.locale);
  if (!input.force) {
    const cached = await getCachedAi<SummaryDraft>(key, token);
    if (cached) {
      return {
        result: cached.payload,
        providerId: cached.providerId,
        model: cached.model,
        fromCache: true,
      };
    }
  }
  const request: GenerationRequest = {
    kind: "summary",
    subjectName: input.subjectName,
    topicName: input.topicName,
    difficulty: "medium",
    count: 1,
    locale: input.locale,
    summary: {
      scope: input.scope,
      title: input.title,
      submoduleNames: input.submoduleNames,
      lessonTitles: input.lessonTitles,
      description: input.description,
    },
  };
  const outcome = await withSelectedAiProvider(
    (provider, options) => generateSummary(provider, request, options),
    { signal: input.signal },
  );
  await putCachedAi(
    key,
    {
      kind: "summary",
      createdAt: nowIso(),
      providerId: outcome.providerId,
      model: outcome.model,
      payload: outcome.result,
    },
    token,
  );
  return { ...outcome, fromCache: false };
}

/** Save the summary's offered flashcards into the deck (user tap). */
export async function saveSummaryFlashcards(
  draft: SummaryDraft,
  target: {
    subjectId: string | null;
    subjectName: string;
    topicId: string | null;
    topicName: string | null;
  },
  provenance: { providerId: string; model: string },
): Promise<number> {
  const token = captureProfileToken();
  // Automatic save must be idempotent: skip fronts already in deck.
  const data = await loadPracticeData().catch(() => null);
  const existing = new Set((data?.flashcards ?? []).map((card) => card.front.trim().toLowerCase()));
  const fresh = draft.flashcards.filter((card) => !existing.has(card.front.trim().toLowerCase()));
  assertProfileTokenCurrent(token);
  return fresh.length > 0 ? saveFlashcardDrafts(fresh, target, provenance) : 0;
}

/** Save a summary as a note (automatic, de-duplicated). */
export async function saveSummaryAsNote(
  draft: SummaryDraft,
  subjectId: string | null,
  labels: { keyPoints: string; formulas: string; studyTip: string },
): Promise<void> {
  const lines = [
    draft.overview,
    "",
    labels.keyPoints,
    ...draft.keyPoints.map((point) => `- ${point}`),
  ];
  if (draft.formulas.length > 0) {
    lines.push("", labels.formulas);
    for (const formula of draft.formulas) {
      lines.push(`- ${formula.label}: ${formula.expression}`);
    }
  }
  if (draft.studyTip) lines.push("", `${labels.studyTip} ${draft.studyTip}`);
  const token = captureProfileToken();
  // Automatic save must be idempotent: same summary title = saved.
  const study = await loadStudyData().catch(() => null);
  if (study?.notes.some((note) => note.title === draft.title)) return;
  assertProfileTokenCurrent(token);
  await createNote(draft.title, lines.join("\n"), subjectId);
}

/* R1.10 tutor + hint -------------------------------------------------------- */

export interface TutorInput {
  question: Question;
  attempt: Attempt | null;
  mode: "explain_error" | "simple";
  subjectName: string;
  topicName: string | null;
  labels: AnswerLabels;
  locale: Locale;
  force?: boolean;
  signal?: AbortSignal;
}

export async function tutorExplainWithAi(
  input: TutorInput,
): Promise<AiToolResult<ExplanationDraft>> {
  const token = captureProfileToken();
  const context = tutorContextFor(input.question, input.attempt, input.mode, input.labels);
  const key = tutorCacheKey(
    input.question.id,
    input.mode,
    context.chosenAnswer ?? null,
    input.locale,
  );
  if (!input.force) {
    const cached = await getCachedAi<ExplanationDraft>(key, token);
    // Fidelity: a cached resolution concluding a different letter
    // than the official key is never shown again; regenerate.
    if (cached && !resolutionContradictsKey(cached.payload.explanation, input.question)) {
      return {
        result: cached.payload,
        providerId: cached.providerId,
        model: cached.model,
        fromCache: true,
      };
    }
  }
  const request: GenerationRequest = {
    kind: "tutor",
    subjectName: input.subjectName,
    topicName: input.topicName,
    difficulty: input.question.difficulty,
    count: 1,
    locale: input.locale,
    tutor: context,
  };
  const outcome = await withSelectedAiProvider(
    (provider, options) => generateTutorExplanation(provider, request, options),
    { signal: input.signal },
  );
  if (resolutionContradictsKey(outcome.result.explanation, input.question)) {
    throw new AIError(
      "invalid_response",
      "The generated resolution contradicted the official key and was discarded.",
    );
  }
  await putCachedAi(
    key,
    {
      kind: "tutor",
      createdAt: nowIso(),
      providerId: outcome.providerId,
      model: outcome.model,
      payload: outcome.result,
    },
    token,
  );
  return { ...outcome, fromCache: false };
}

export interface HintInput {
  question: Question;
  subjectName: string;
  topicName: string | null;
  labels: AnswerLabels;
  locale: Locale;
  /** Slice 4 hint ladder level (1 concept, 2 strategy, 3 parallel). */
  level?: 1 | 2 | 3;
  signal?: AbortSignal;
}

/**
 * Pre-answer Socratic hint. The request never carries the gabarito;
 * a returned hint that still leaks the answer is discarded with a
 * typed invalid_response error and never cached or shown.
 */
export async function socraticHintWithAi(input: HintInput): Promise<AiToolResult<HintDraft>> {
  const token = captureProfileToken();
  const level = input.level ?? 1;
  const key = hintCacheKey(input.question.id, input.locale, level);
  const cached = await getCachedAi<HintDraft>(key, token);
  if (cached) {
    return {
      result: cached.payload,
      providerId: cached.providerId,
      model: cached.model,
      fromCache: true,
    };
  }
  const request: GenerationRequest = {
    kind: "hint",
    subjectName: input.subjectName,
    topicName: input.topicName,
    difficulty: input.question.difficulty,
    count: 1,
    locale: input.locale,
    hint: hintContextFor(input.question, level),
  };
  const outcome = await withSelectedAiProvider(
    (provider, options) => generateHint(provider, request, options),
    { signal: input.signal },
  );
  const hintText = `${outcome.result.hint} ${outcome.result.guidingQuestion}`;
  if (!isHintSafe(hintText, input.question, input.labels)) {
    throw new AIError(
      "invalid_response",
      "The generated hint revealed the answer and was discarded.",
    );
  }
  await putCachedAi(
    key,
    {
      kind: "hint",
      createdAt: nowIso(),
      providerId: outcome.providerId,
      model: outcome.model,
      payload: outcome.result,
    },
    token,
  );
  return { ...outcome, fromCache: false };
}

/* R1.9 ENEM essay correction ------------------------------------------------ */

export async function listEssays(): Promise<EssaySubmission[]> {
  const ctx = await profileContext();
  if (!ctx) return [];
  return new EssayRepository(ctx.driver).listForProfile(ctx.profileId);
}

export interface EssayDraft {
  theme: string;
  text: string;
}

/**
 * Durable in-progress essay draft, per profile. The preserved
 * section state alone lost a long essay on app kill / TTL expiry.
 */
export async function loadEssayDraft(): Promise<EssayDraft | null> {
  const ctx = await profileContext();
  if (!ctx) return null;
  const raw = await new MetaRepository(ctx.driver).get(
    `${META_KEYS.essayDraftPrefix}${ctx.profileId}`,
  );
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<EssayDraft>;
    return typeof parsed.text === "string"
      ? { theme: typeof parsed.theme === "string" ? parsed.theme : "", text: parsed.text }
      : null;
  } catch {
    return null;
  }
}

export async function saveEssayDraft(draft: EssayDraft): Promise<void> {
  const ctx = await profileContext();
  if (!ctx) return;
  await new MetaRepository(ctx.driver).set(
    `${META_KEYS.essayDraftPrefix}${ctx.profileId}`,
    draft.text || draft.theme ? JSON.stringify(draft) : "",
  );
}

export async function deleteEssay(id: string): Promise<void> {
  const ctx = await profileContext();
  if (!ctx) return;
  await new EssayRepository(ctx.driver).softDelete(id, nowIso());
}

export interface CorrectEssayInput {
  theme: string | null;
  text: string;
  locale: Locale;
  /** Existing submission to re-correct; a new one is saved otherwise. */
  existing?: EssaySubmission | null;
  /** Chunked progress: (currentCall, totalCalls). */
  onProgress?: (current: number, total: number) => void;
  signal?: AbortSignal;
}

/**
 * Save the essay first (history survives a failed correction), then
 * correct it: one call for a normal ENEM essay, paragraph chunks +
 * synthesis for very long texts on the keyless budget. The result
 * is a formative AI estimate, labeled as such in the UI.
 */
export async function correctEssayWithAi(input: CorrectEssayInput): Promise<EssaySubmission> {
  const ctx = await profileContext();
  if (!ctx) throw new Error("No active profile");
  const { profileId } = ctx;
  const repo = new EssayRepository(ctx.driver);
  const now = nowIso();
  const submission: EssaySubmission = input.existing
    ? { ...input.existing, theme: input.theme, text: input.text.trim(), updatedAt: now }
    : {
        id: newId(),
        profileId,
        theme: input.theme,
        text: input.text.trim(),
        correction: null,
        aiProvider: null,
        aiModel: null,
        correctedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        originDeviceId: getThisDeviceId() ?? "unknown-device",
      };
  await repo.upsert(submission);

  const selected = await loadSelectedAiProvider();
  const plan = planEssayCorrection(submission.text, selected.keyless);
  const baseRequest: GenerationRequest = {
    kind: "essay_correction",
    subjectName: "Redação ENEM",
    topicName: input.theme,
    difficulty: "medium",
    count: 1,
    locale: input.locale,
  };

  // M4: chunk notes + synthesis share one total budget; expiry
  // surfaces typed and the saved essay draft/history survives.
  const essayStartedAt = Date.now();
  const essayBudget = () => ({
    signal: input.signal,
    totalTimeoutMs: Math.max(1, NETWORK_BUDGETS.essayCorrection - (Date.now() - essayStartedAt)),
  });
  let correction;
  let providerId = selected.providerId;
  let model = selected.model;
  if (plan.singleCall) {
    input.onProgress?.(1, 1);
    const outcome = await withSelectedAiProvider(
      (provider, options) =>
        generateEssayCorrection(
          provider,
          {
            ...baseRequest,
            essay: { theme: input.theme, text: plan.chunks[0] ?? submission.text },
          },
          options,
        ),
      essayBudget(),
    );
    correction = outcome.result;
    providerId = outcome.providerId;
    model = outcome.model;
  } else {
    const notes: string[] = [];
    for (let index = 0; index < plan.chunks.length; index++) {
      input.onProgress?.(index + 1, plan.callCount);
      const outcome = await withSelectedAiProvider(
        (provider, options) =>
          generateEssayChunkNotes(
            provider,
            {
              ...baseRequest,
              essay: {
                theme: input.theme,
                text: plan.chunks[index] ?? "",
                part: { index: index + 1, total: plan.chunks.length, synthesis: false },
              },
            },
            options,
          ),
        essayBudget(),
      );
      providerId = outcome.providerId;
      model = outcome.model;
      notes.push(
        `Part ${index + 1}/${plan.chunks.length} notes:\n${outcome.result.notes}` +
          (outcome.result.strengths.length
            ? `\nStrengths: ${outcome.result.strengths.join("; ")}`
            : "") +
          (outcome.result.fixes.length ? `\nFixes: ${outcome.result.fixes.join("; ")}` : ""),
      );
    }
    input.onProgress?.(plan.callCount, plan.callCount);
    const outcome = await withSelectedAiProvider(
      (provider, options) =>
        generateEssayCorrection(
          provider,
          {
            ...baseRequest,
            essay: {
              theme: input.theme,
              text: notes.join("\n\n"),
              part: { index: plan.chunks.length, total: plan.chunks.length, synthesis: true },
            },
          },
          options,
        ),
      essayBudget(),
    );
    correction = outcome.result;
    providerId = outcome.providerId;
    model = outcome.model;
  }

  const corrected: EssaySubmission = {
    ...submission,
    correction,
    aiProvider: providerId,
    aiModel: model,
    correctedAt: nowIso(),
    updatedAt: nowIso(),
  };
  await repo.upsert(corrected);
  return corrected;
}

/* R1.11 photo question -------------------------------------------------------- */

export interface PhotoSolveInput {
  /** Data URL for vision providers; null on the transcription path. */
  imageDataUrl: string | null;
  transcribedText: string | null;
  subjectName: string;
  locale: Locale;
  signal?: AbortSignal;
}

export async function solvePhotoWithAi(
  input: PhotoSolveInput,
): Promise<AiToolResult<PhotoSolutionDraft>> {
  const request: GenerationRequest = {
    kind: "photo_solution",
    subjectName: input.subjectName,
    difficulty: "medium",
    count: 1,
    locale: input.locale,
    photo: {
      imageDataUrl: input.imageDataUrl,
      transcribedText: input.transcribedText,
    },
  };
  const outcome = await withSelectedAiProvider(
    (provider, options) => generatePhotoSolution(provider, request, options),
    { signal: input.signal },
  );
  return { ...outcome, fromCache: false };
}

export interface PhotoSaveOptions {
  /** "Ler de novo" (Foto B): replace this banked question in
   * place — same id, attempts/bookmark/note preserved — instead
   * of stacking a duplicate copy. */
  replaceQuestionId?: string | null;
  /** Ajustar correction: destination subject/topic names win
   * over the AI guess when the student fixed them. */
  subjectNameOverride?: string | null;
  topicNameOverride?: string | null;
}

/**
 * Save a photo solution to the question bank (automatic on pick,
 * Foto B: the destination is the protagonist). Multiple choice
 * only with trustworthy options+index; otherwise an essay-type
 * question whose gabarito is the step-by-step solution. Solving
 * it wrong later puts it in the error notebook naturally. The
 * PHOTO_SOURCE_NAME marker separates photo questions from other
 * AI questions in history/counts; the image itself is never
 * stored here.
 */
export async function savePhotoSolutionToBank(
  draft: PhotoSolutionDraft,
  provenance: { providerId: string; model: string },
  fallbackSubjectName: string,
  options: PhotoSaveOptions = {},
): Promise<Question> {
  const token = captureProfileToken();
  const subjectName =
    options.subjectNameOverride?.trim() || draft.subjectGuess?.trim() || fallbackSubjectName;
  const topicName =
    options.topicNameOverride !== undefined ? options.topicNameOverride : draft.topicGuess;
  const { subjectId, topicId } = await resolveSaveTarget({
    subjectId: null,
    subjectName,
    topicId: null,
    topicName,
  });
  const explanation = [...draft.steps, draft.finalAnswer].join("\n");
  assertProfileTokenCurrent(token);
  const input =
    photoSaveKind(draft) === "multiple_choice"
      ? {
          subjectId,
          topicId,
          type: "multiple_choice" as const,
          prompt: draft.extractedText,
          explanation,
          difficulty: "medium" as const,
          payload: { options: draft.options, correctIndex: draft.correctIndex ?? 0 },
        }
      : {
          subjectId,
          topicId,
          type: "essay" as const,
          prompt: draft.extractedText,
          explanation,
          difficulty: "medium" as const,
          payload: { expectedAnswer: explanation, rubric: null },
        };
  if (options.replaceQuestionId) {
    // In place: provenance (AI + photo marker) is carried over
    // untouched by updateQuestion, so a re-read never duplicates
    // and never loses the attempt history.
    return updateQuestion(options.replaceQuestionId, input);
  }
  return createQuestion({
    ...input,
    source: "ai",
    aiProvider: provenance.providerId,
    aiModel: provenance.model,
    provenanceTier: "ai",
    sourceName: PHOTO_SOURCE_NAME,
  });
}

/**
 * Ajustar correction (Foto B): move a saved photo question to
 * the subject/topic the student picked. Content, gabarito and
 * provenance stay exactly as read; only the destination changes.
 */
export async function movePhotoQuestionToSubject(
  question: Question,
  subjectName: string,
  topicName: string | null,
): Promise<Question> {
  const token = captureProfileToken();
  const { subjectId, topicId } = await resolveSaveTarget({
    subjectId: null,
    subjectName,
    topicId: null,
    topicName,
  });
  assertProfileTokenCurrent(token);
  return updateQuestion(question.id, {
    subjectId,
    topicId,
    type: question.type,
    prompt: question.prompt,
    explanation: question.explanation ?? "",
    difficulty: question.difficulty,
    payload: question.payload,
  });
}

/**
 * Save the photo + solution as a note (user tap). This is the only
 * path that stores the image: it is copied into the app documents
 * folder and referenced from the note. Without this tap the picked
 * image is never copied or kept by the app.
 */
export async function savePhotoSolutionAsNote(
  draft: PhotoSolutionDraft,
  imageUri: string | null,
  title: string,
): Promise<void> {
  const token = captureProfileToken();
  let imageLine = "";
  if (imageUri && FileSystem.documentDirectory) {
    const folder = `${FileSystem.documentDirectory}photo-questions/`;
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true }).catch(() => undefined);
    const destination = `${folder}${newId()}.jpg`;
    await FileSystem.copyAsync({ from: imageUri, to: destination });
    imageLine = `![${title}](${destination})\n\n`;
  }
  const body = [
    `${imageLine}${draft.extractedText}`,
    "",
    ...draft.steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    draft.finalAnswer,
  ].join("\n");
  assertProfileTokenCurrent(token);
  await createNote(title, body, null);
}
