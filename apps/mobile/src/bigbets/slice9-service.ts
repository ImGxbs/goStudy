/**
 * Pre-APK Slice 9 application service — big bets.
 *
 * - Own-material ingestion: the student picks material (input, not a
 *   prompt); the app builds the ready module automatically — summary
 *   note, flashcards and questions (answers hidden in the bank until
 *   attempted), no review/confirmation. Deterministic on-device
 *   extraction always runs; keyless AI tops it up per chunk when
 *   online (chunks are the only thing sent, disclosed in UI copy).
 * - Concursos: runtime download only from official banca hosts
 *   (allowlist), on-device PDF extraction + parser quality gates;
 *   nothing is saved when the gate fails.
 * - Offline packs: own/original/lei-seca only (OER excluded).
 * All writes profile-guarded (M1); network under total budgets (M4).
 */
import * as Crypto from "expo-crypto";

import { generateMaterialTranscription } from "@study-platform/ai";
import {
  initialScheduling,
  normalizeSearchText,
  nowIso,
  PREFERENCE_KEYS,
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type Attempt,
  type Flashcard,
  type Locale,
  type Note,
  type Question,
  type Subject,
  type Topic,
} from "@study-platform/core";
import {
  AttemptRepository,
  FlashcardRepository,
  NoteRepository,
  PreferencesRepository,
  QuestionRepository,
  SubjectRepository,
  TopicRepository,
} from "@study-platform/db";

import { LEI_SECA_ARTICLES } from "../content/slice6-logic";
import {
  generateAiFlashcards,
  generateAiQuestions,
  loadAiSettings,
  withSelectedAiProvider,
} from "../services/ai-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { NETWORK_BUDGETS, startNetworkOperation } from "../services/network-deadline";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import {
  buildOfflinePack,
  deterministicModule,
  discoverOfficialPdfLinks,
  extractPdfText,
  isOfficialBancaUrl,
  parseOfficialExamText,
  parseSlice9Settings,
  planMaterialChunks,
  type ConcursosIndexEntry,
  type OfflinePack,
  type OfficialParseResult,
  type PackCard,
  type PackNote,
  type PackQuestion,
  type ParsedPack,
  type Slice9Settings,
} from "./slice9-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

async function context(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { ...ctx, deviceId: getThisDeviceId() ?? "unknown-device" };
}

export interface Slice9Data {
  profileId: string;
  subjects: Subject[];
  topics: Topic[];
  notes: Note[];
  questions: Question[];
  flashcards: Flashcard[];
  attempts: Attempt[];
  settings: Slice9Settings;
}

export async function loadSlice9Settings(): Promise<Slice9Settings> {
  const ctx = await context();
  if (!ctx) return parseSlice9Settings(null);
  const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
  return parseSlice9Settings(
    preferences.find((entry) => entry.key === PREFERENCE_KEYS.slice9Settings)?.value,
  );
}

export async function saveSlice9Settings(settings: Slice9Settings): Promise<Slice9Settings> {
  const token = captureProfileToken();
  const parsed = parseSlice9Settings(settings);
  const ctx = await context(token);
  if (ctx) {
    await new PreferencesRepository(ctx.driver).set({
      profileId: ctx.profileId,
      key: PREFERENCE_KEYS.slice9Settings,
      value: parsed,
      updatedAt: nowIso(),
      originDeviceId: ctx.deviceId,
    });
  }
  return parsed;
}

export async function loadSlice9Data(): Promise<Slice9Data | null> {
  const ctx = await context();
  if (!ctx) return null;
  const { driver, profileId } = ctx;
  const [subjects, topics, notes, questions, flashcards, attempts, settings] = await Promise.all([
    new SubjectRepository(driver).listActive(profileId),
    new TopicRepository(driver).list(profileId),
    new NoteRepository(driver).list(profileId),
    new QuestionRepository(driver).listFiltered(profileId),
    new FlashcardRepository(driver).listFiltered(profileId),
    new AttemptRepository(driver).list(profileId),
    loadSlice9Settings(),
  ]);
  return { profileId, subjects, topics, notes, questions, flashcards, attempts, settings };
}

/* Subject/topic find-or-create (profile-scoped, normalized match) --- */

async function ensureSubjectTopic(
  ctx: NonNullable<Awaited<ReturnType<typeof context>>>,
  subjectName: string,
  topicName: string,
): Promise<{ subjectId: string; topicId: string }> {
  const now = nowIso();
  const base = { createdAt: now, updatedAt: now, deletedAt: null, originDeviceId: ctx.deviceId };
  const subjects = await new SubjectRepository(ctx.driver).list(ctx.profileId);
  let subject = subjects.find(
    (entry) => normalizeSearchText(entry.name) === normalizeSearchText(subjectName),
  );
  if (!subject) {
    subject = {
      id: newId(),
      profileId: ctx.profileId,
      categoryId: null,
      name: subjectName.slice(0, 200),
      colorToken: null,
      icon: null,
      sortOrder: subjects.length,
      archivedAt: null,
      isFavorite: false,
      ...base,
    };
    await new SubjectRepository(ctx.driver).upsert(subject);
  }
  const topics = await new TopicRepository(ctx.driver).listForSubject(subject.id);
  let topic = topics.find(
    (entry) => normalizeSearchText(entry.name) === normalizeSearchText(topicName),
  );
  if (!topic) {
    topic = {
      id: newId(),
      profileId: ctx.profileId,
      subjectId: subject.id,
      parentTopicId: null,
      name: topicName.slice(0, 200),
      sortOrder: topics.length,
      isFavorite: false,
      ...base,
    };
    await new TopicRepository(ctx.driver).upsert(topic);
  }
  return { subjectId: subject.id, topicId: topic.id };
}

async function saveNote(
  ctx: NonNullable<Awaited<ReturnType<typeof context>>>,
  input: { subjectId: string; topicId: string; title: string; body: string },
): Promise<void> {
  const now = nowIso();
  await new NoteRepository(ctx.driver).upsert({
    id: newId(),
    profileId: ctx.profileId,
    subjectId: input.subjectId,
    topicId: input.topicId,
    lessonId: null,
    title: input.title.slice(0, 200),
    body: input.body.slice(0, 100_000),
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  });
}

async function saveCard(
  ctx: NonNullable<Awaited<ReturnType<typeof context>>>,
  input: {
    subjectId: string;
    topicId: string;
    front: string;
    back: string;
    source: "ai" | "imported";
    aiProvider: string;
    aiModel: string | null;
  },
): Promise<void> {
  const now = nowIso();
  const card: Flashcard = {
    id: newId(),
    profileId: ctx.profileId,
    subjectId: input.subjectId,
    topicId: input.topicId,
    front: input.front.slice(0, 4000),
    back: input.back.slice(0, 8000),
    source: input.source,
    aiProvider: input.aiProvider,
    aiModel: input.aiModel,
    ...initialScheduling(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  };
  await new FlashcardRepository(ctx.driver).upsert(card);
}

async function saveQuestion(
  ctx: NonNullable<Awaited<ReturnType<typeof context>>>,
  question: Question,
): Promise<void> {
  await new QuestionRepository(ctx.driver).upsert(question);
}

function questionBase(
  ctx: NonNullable<Awaited<ReturnType<typeof context>>>,
  subjectId: string,
  topicId: string,
) {
  const now = nowIso();
  return {
    id: newId(),
    profileId: ctx.profileId,
    subjectId,
    topicId,
    sortOrder: 0,
    ...QUESTION_FIELD_DEFAULTS,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  };
}

/* 1. Own-material ingestion ------------------------------------------ */

export interface IngestionOutcome {
  title: string;
  subjectId: string;
  topicId: string;
  flashcards: number;
  questions: number;
  definitions: number;
  aiUsed: boolean;
  truncated: boolean;
  processedChars: number;
  totalChars: number;
}

export async function transcribeMaterialPhoto(
  imageDataUrl: string,
  locale: Locale,
  signal?: AbortSignal,
): Promise<{ title: string; text: string }> {
  const outcome = await withSelectedAiProvider(
    (provider, options) =>
      generateMaterialTranscription(
        provider,
        {
          kind: "material_transcription",
          subjectName: "Meu material",
          difficulty: "medium",
          count: 1,
          locale,
          photo: { imageDataUrl },
        },
        options,
      ),
    { signal, totalTimeoutMs: NETWORK_BUDGETS.aiGeneration },
  );
  return outcome.result;
}

export async function ingestMaterial(input: {
  title: string;
  text: string;
  subjectName: string;
  sourceKind: "pdf" | "text" | "photo";
  locale: Locale;
  signal?: AbortSignal;
}): Promise<IngestionOutcome> {
  const token = captureProfileToken();
  const startedAt = Date.now();
  const plan = planMaterialChunks(input.text);
  const deterministic = deterministicModule(plan.chunks.join("\n\n"), input.title);

  // AI top-up: first chunks only, inside the total ingestion budget.
  // Failure (offline/rate limit) never blocks the ready module.
  interface AiCard {
    front: string;
    back: string;
    providerId: string;
    model: string;
  }
  interface AiQuestion {
    prompt: string;
    explanation: string;
    difficulty: "easy" | "medium" | "hard";
    type: "multiple_choice" | "true_false";
    options: string[];
    correctIndex: number | null;
    correctBoolean: boolean | null;
    providerId: string;
    model: string;
  }
  const aiCards: AiCard[] = [];
  const aiQuestions: AiQuestion[] = [];
  try {
    const settings = await loadAiSettings();
    const model = settings.models[settings.providerId] ?? "";
    for (const chunk of plan.chunks.slice(0, 3)) {
      const remaining = NETWORK_BUDGETS.materialIngestion - (Date.now() - startedAt);
      if (remaining < 20_000 || input.signal?.aborted) break;
      const request = {
        subjectName: input.subjectName,
        topicName: input.title,
        difficulty: "medium" as const,
        locale: input.locale,
        sourceText: chunk,
      };
      const questions = await generateAiQuestions(
        settings.providerId,
        model,
        {
          ...request,
          kind: "questions",
          count: 4,
          questionTypes: ["multiple_choice", "true_false"],
        },
        input.signal,
        { totalTimeoutMs: Math.min(remaining, NETWORK_BUDGETS.aiGeneration) },
      );
      for (const draft of questions.result.valid) {
        if (draft.type === "multiple_choice" && draft.payload && "options" in draft.payload) {
          aiQuestions.push({
            prompt: draft.prompt,
            explanation: draft.explanation,
            difficulty: draft.difficulty,
            type: "multiple_choice",
            options: draft.payload.options,
            correctIndex: draft.payload.correctIndex,
            correctBoolean: null,
            providerId: questions.providerId,
            model: questions.model,
          });
        } else if (draft.type === "true_false" && draft.payload && "correct" in draft.payload) {
          aiQuestions.push({
            prompt: draft.prompt,
            explanation: draft.explanation,
            difficulty: draft.difficulty,
            type: "true_false",
            options: [],
            correctIndex: null,
            correctBoolean: draft.payload.correct,
            providerId: questions.providerId,
            model: questions.model,
          });
        }
      }
      const remainingCards = NETWORK_BUDGETS.materialIngestion - (Date.now() - startedAt);
      if (remainingCards < 20_000 || input.signal?.aborted) break;
      const cards = await generateAiFlashcards(
        settings.providerId,
        model,
        { ...request, kind: "flashcards", count: 5 },
        input.signal,
        { totalTimeoutMs: Math.min(remainingCards, NETWORK_BUDGETS.aiGeneration) },
      );
      for (const draft of cards.result.valid) {
        aiCards.push({ ...draft, providerId: cards.providerId, model: cards.model });
      }
    }
  } catch (error) {
    logBestEffortFailure("material_ingestion_ai_topup_failed", error);
  }

  assertProfileTokenCurrent(token);
  const ctx = await context(token);
  if (!ctx) throw new Error("No active profile");
  const { subjectId, topicId } = await ensureSubjectTopic(ctx, input.subjectName, input.title);

  await saveNote(ctx, {
    subjectId,
    topicId,
    title: input.title,
    body: deterministic.summaryMarkdown,
  });
  await saveNote(ctx, {
    subjectId,
    topicId,
    title: `${input.title} — origem`,
    body: [
      `Material próprio do aluno (${input.sourceKind}), processado no aparelho.`,
      `Caracteres processados: ${plan.processedChars} de ${plan.totalChars}${plan.truncated ? " (material longo: só o começo entrou nesta rodada)" : ""}.`,
      aiQuestions.length + aiCards.length > 0
        ? "Questões/flashcards adicionais gerados pela IA gratuita a partir de trechos do material."
        : "Resumo, flashcards e questões gerados no aparelho, sem enviar o material.",
      "O arquivo/foto original não fica guardado no app.",
    ].join("\n"),
  });

  const existingCards = await new FlashcardRepository(ctx.driver).listFiltered(ctx.profileId);
  const seenFronts = new Set(existingCards.map((card) => normalizeSearchText(card.front)));
  let savedCards = 0;
  for (const card of deterministic.flashcards) {
    const key = normalizeSearchText(card.front);
    if (seenFronts.has(key)) continue;
    seenFronts.add(key);
    await saveCard(ctx, {
      subjectId,
      topicId,
      front: card.front,
      back: card.back,
      source: "imported",
      aiProvider: "own-material",
      aiModel: null,
    });
    savedCards++;
  }
  for (const card of aiCards) {
    const key = normalizeSearchText(card.front);
    if (seenFronts.has(key)) continue;
    seenFronts.add(key);
    await saveCard(ctx, {
      subjectId,
      topicId,
      front: card.front,
      back: card.back,
      source: "ai",
      aiProvider: card.providerId,
      aiModel: card.model,
    });
    savedCards++;
  }

  const existingQuestions = await new QuestionRepository(ctx.driver).listFiltered(ctx.profileId);
  const seenPrompts = new Set(
    existingQuestions.map((question) => normalizeSearchText(question.prompt)),
  );
  let savedQuestions = 0;
  for (const question of deterministic.questions) {
    const key = normalizeSearchText(question.prompt + (question.fillText ?? ""));
    if (seenPrompts.has(key)) continue;
    seenPrompts.add(key);
    const base = {
      ...questionBase(ctx, subjectId, topicId),
      prompt: question.prompt,
      explanation: question.explanation,
      difficulty: question.difficulty,
      source: "imported" as const,
      aiProvider: "own-material",
      aiModel: null,
    };
    if (question.type === "multiple_choice") {
      await saveQuestion(ctx, {
        ...base,
        type: "multiple_choice",
        payload: { options: question.options ?? [], correctIndex: question.correctIndex ?? 0 },
      } as Question);
    } else {
      await saveQuestion(ctx, {
        ...base,
        type: "fill_blank",
        payload: { text: question.fillText ?? "___", answers: question.fillAnswers ?? [[""]] },
      } as Question);
    }
    savedQuestions++;
  }
  for (const question of aiQuestions) {
    const key = normalizeSearchText(question.prompt);
    if (seenPrompts.has(key)) continue;
    seenPrompts.add(key);
    const base = {
      ...questionBase(ctx, subjectId, topicId),
      prompt: question.prompt,
      explanation: question.explanation,
      difficulty: question.difficulty,
      source: "ai" as const,
      aiProvider: question.providerId,
      aiModel: question.model,
    };
    if (question.type === "multiple_choice") {
      await saveQuestion(ctx, {
        ...base,
        type: "multiple_choice",
        payload: { options: question.options, correctIndex: question.correctIndex ?? 0 },
      } as Question);
    } else {
      await saveQuestion(ctx, {
        ...base,
        type: "true_false",
        payload: { correct: question.correctBoolean ?? true },
      } as Question);
    }
    savedQuestions++;
  }

  return {
    title: input.title,
    subjectId,
    topicId,
    flashcards: savedCards,
    questions: savedQuestions,
    definitions: deterministic.definitions,
    aiUsed: aiQuestions.length + aiCards.length > 0,
    truncated: plan.truncated,
    processedChars: plan.processedChars,
    totalChars: plan.totalChars,
  };
}

/* 2. Civil concursos -------------------------------------------------- */

const MAX_OFFICIAL_PDF_BYTES = 15_000_000;

async function fetchOfficialBytes(url: string, signal: AbortSignal): Promise<Uint8Array> {
  if (!isOfficialBancaUrl(url)) throw new Error("official-url-only");
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`official-fetch-${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_OFFICIAL_PDF_BYTES) throw new Error("official-pdf-too-large");
  return bytes;
}

export async function discoverOfficialPdfs(
  entry: ConcursosIndexEntry,
  signal?: AbortSignal,
): Promise<{ links: string[]; error: string | null }> {
  const operation = startNetworkOperation({
    totalMs: NETWORK_BUDGETS.concursosFetch,
    parentSignal: signal,
  });
  try {
    const bytes = await fetchOfficialBytes(entry.portalUrl, operation.signal);
    const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 2_000_000));
    return { links: discoverOfficialPdfLinks(html, entry.portalUrl), error: null };
  } catch (error) {
    logBestEffortFailure("concursos_discovery_failed", error);
    return { links: [], error: error instanceof Error ? error.message : "fetch-failed" };
  } finally {
    operation.dispose();
  }
}

export interface ConcursosOutcome {
  parse: OfficialParseResult;
  saved: number;
  duplicates: number;
  pdfChars: number;
}

export async function importOfficialExam(input: {
  entry: ConcursosIndexEntry;
  pdfUrl: string;
  gabaritoUrl?: string | null;
  orgao?: string | null;
  cargo?: string | null;
  examYear?: number | null;
  subjectName: string;
  signal?: AbortSignal;
}): Promise<ConcursosOutcome> {
  const token = captureProfileToken();
  const operation = startNetworkOperation({
    totalMs: NETWORK_BUDGETS.concursosFetch,
    token,
    parentSignal: input.signal,
  });
  try {
    const pdfBytes = await fetchOfficialBytes(input.pdfUrl.trim(), operation.signal);
    const extraction = extractPdfText(pdfBytes);
    let gabaritoText: string | null = null;
    if (input.gabaritoUrl?.trim()) {
      const gabaritoBytes = await fetchOfficialBytes(input.gabaritoUrl.trim(), operation.signal);
      gabaritoText =
        gabaritoBytes[0] === 0x25 // '%PDF'
          ? extractPdfText(gabaritoBytes).text
          : new TextDecoder("utf-8", { fatal: false }).decode(gabaritoBytes);
    }
    const parse = parseOfficialExamText(
      extraction.text,
      {
        banca: input.entry.banca,
        orgao: input.orgao ?? null,
        cargo: input.cargo ?? null,
        examYear: input.examYear ?? null,
        sourceUrl: input.pdfUrl.trim(),
      },
      gabaritoText,
    );
    if (!parse.gatePassed) {
      return { parse, saved: 0, duplicates: 0, pdfChars: extraction.text.length };
    }
    assertProfileTokenCurrent(token);
    const ctx = await context(token);
    if (!ctx) throw new Error("No active profile");
    const topicName = [input.entry.banca, input.orgao, input.examYear].filter(Boolean).join(" · ");
    const { subjectId, topicId } = await ensureSubjectTopic(
      ctx,
      input.subjectName,
      topicName || input.entry.banca,
    );
    const existing = await new QuestionRepository(ctx.driver).listFiltered(ctx.profileId);
    const seen = new Set(existing.map((question) => normalizeSearchText(question.prompt)));
    let saved = 0;
    let duplicates = 0;
    for (const parsed of parse.questions) {
      const key = normalizeSearchText(parsed.prompt);
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      const base = {
        ...questionBase(ctx, subjectId, topicId),
        prompt: parsed.prompt,
        explanation: parsed.attribution,
        difficulty: "medium" as const,
        source: "imported" as const,
        aiProvider: `official-pdf-${input.entry.id}`,
        aiModel: null,
        banca: input.entry.banca,
        examYear: input.examYear ?? null,
        orgao: input.orgao ?? null,
        cargo: input.cargo ?? null,
      };
      if (parsed.type === "multiple_choice") {
        await saveQuestion(ctx, {
          ...base,
          type: "multiple_choice",
          payload: { options: parsed.options, correctIndex: parsed.correctIndex ?? 0 },
        } as Question);
      } else {
        await saveQuestion(ctx, {
          ...base,
          type: "true_false",
          payload: { correct: parsed.correctBoolean ?? true },
        } as Question);
      }
      saved++;
    }
    return { parse, saved, duplicates, pdfChars: extraction.text.length };
  } finally {
    operation.dispose();
  }
}

/* 4. Offline packs ---------------------------------------------------- */

export async function buildProfileOfflinePack(title: string): Promise<{
  pack: OfflinePack;
  excludedImported: number;
}> {
  const data = await loadSlice9Data();
  if (!data) throw new Error("No active profile");
  const notes: PackNote[] = data.notes.map((note) => ({
    title: note.title,
    body: note.body,
    license: "own" as const,
  }));
  for (const article of LEI_SECA_ARTICLES) {
    notes.push({
      title: `${article.law} — ${article.article}`,
      body: `${article.excerpt}\n\n${article.gloss}\nFonte oficial: ${article.sourceUrl}`,
      license: "lei-seca-official",
    });
  }
  const flashcards: PackCard[] = data.flashcards
    .filter((card) => card.source !== "imported")
    .map((card) => ({
      front: card.front,
      back: card.back,
      license: card.source === "ai" ? ("original" as const) : ("own" as const),
    }));
  let excludedImported = data.flashcards.filter((card) => card.source === "imported").length;
  const questions: PackQuestion[] = [];
  for (const question of data.questions) {
    if (question.source === "imported") {
      excludedImported++;
      continue;
    }
    if (question.type === "multiple_choice") {
      questions.push({
        type: "multiple_choice",
        prompt: question.prompt,
        options: question.payload.options,
        correctIndex: question.payload.correctIndex,
        correctBoolean: null,
        explanation: question.explanation,
        license: question.source === "ai" ? "original" : "own",
        attribution: null,
      });
    } else if (question.type === "true_false") {
      questions.push({
        type: "true_false",
        prompt: question.prompt,
        options: [],
        correctIndex: null,
        correctBoolean: question.payload.correct,
        explanation: question.explanation,
        license: question.source === "ai" ? "original" : "own",
        attribution: null,
      });
    }
  }
  const { pack } = buildOfflinePack({
    title,
    exportedAt: nowIso(),
    notes,
    flashcards,
    questions,
  });
  return { pack, excludedImported };
}

export async function importOfflinePack(
  parsed: ParsedPack,
  subjectName: string,
): Promise<{ notes: number; flashcards: number; questions: number; duplicates: number }> {
  const token = captureProfileToken();
  const ctx = await context(token);
  if (!ctx) throw new Error("No active profile");
  const { subjectId, topicId } = await ensureSubjectTopic(ctx, subjectName, parsed.pack.title);
  let notes = 0;
  for (const note of parsed.pack.notes) {
    await saveNote(ctx, { subjectId, topicId, title: note.title, body: note.body });
    notes++;
  }
  const existingCards = await new FlashcardRepository(ctx.driver).listFiltered(ctx.profileId);
  const seenFronts = new Set(existingCards.map((card) => normalizeSearchText(card.front)));
  let flashcards = 0;
  let duplicates = 0;
  for (const card of parsed.pack.flashcards) {
    const key = normalizeSearchText(card.front);
    if (seenFronts.has(key)) {
      duplicates++;
      continue;
    }
    seenFronts.add(key);
    await saveCard(ctx, {
      subjectId,
      topicId,
      front: card.front,
      back: card.back,
      source: "imported",
      aiProvider: "offline-pack",
      aiModel: null,
    });
    flashcards++;
  }
  const existingQuestions = await new QuestionRepository(ctx.driver).listFiltered(ctx.profileId);
  const seenPrompts = new Set(
    existingQuestions.map((question) => normalizeSearchText(question.prompt)),
  );
  let questions = 0;
  for (const question of parsed.pack.questions) {
    const key = normalizeSearchText(question.prompt);
    if (seenPrompts.has(key)) {
      duplicates++;
      continue;
    }
    seenPrompts.add(key);
    const base = {
      ...questionBase(ctx, subjectId, topicId),
      prompt: question.prompt,
      explanation: [question.explanation, question.attribution].filter(Boolean).join("\n") || null,
      difficulty: "medium" as const,
      source: "imported" as const,
      aiProvider: "offline-pack",
      aiModel: null,
    };
    if (question.type === "multiple_choice") {
      await saveQuestion(ctx, {
        ...base,
        type: "multiple_choice",
        payload: { options: question.options, correctIndex: question.correctIndex ?? 0 },
      } as Question);
    } else {
      await saveQuestion(ctx, {
        ...base,
        type: "true_false",
        payload: { correct: question.correctBoolean ?? true },
      } as Question);
    }
    questions++;
  }
  return { notes, flashcards, questions, duplicates };
}
