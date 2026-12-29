/**
 * Pre-APK Slice 7 application service — product wave.
 *
 * Persistence (no schema migration, no format-version change):
 * - portable preference `slice7Settings` (filter presets, hours/day,
 *   accessibility presets, school-hours window) — additive
 *   .studyprofile key, older files get defaults;
 * - device-local schema_meta per profile: the widget data snapshot
 *   a future standalone AppWidget will read (docs/WIDGET.md).
 *
 * Everything composes from on-device content: the listening queue,
 * day pack and mind maps need no network, no AI and no API key.
 * Writes go through the profile guard (M1) like every other slice.
 */
import * as Crypto from "expo-crypto";

import {
  initialScheduling,
  localDateKey,
  nowIso,
  PREFERENCE_KEYS,
  uuidv7,
  type Attempt,
  type Flashcard,
  type Lesson,
  type Note,
  type Question,
  type Subject,
  type Topic,
} from "@study-platform/core";
import {
  AttemptRepository,
  FlashcardRepository,
  LessonRepository,
  MetaRepository,
  META_KEYS,
  NoteRepository,
  PreferencesRepository,
  QuestionRepository,
  SubjectRepository,
  TaskRepository,
  TopicRepository,
} from "@study-platform/db";

import { desiredOccurrenceNotifications } from "../refinement/refinement2d-logic";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { deviceTimeZone } from "../services/planning-logic";
import {
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import { useUiStore } from "../store/ui-store";
import {
  buildWidgetSnapshot,
  dedupeAnkiCards,
  parseSlice7Settings,
  parseWidgetSnapshot,
  type AnkiCard,
  type Slice7Settings,
  type WidgetSnapshot,
} from "./slice7-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
export const newSlice7Id = () => uuidv7(Date.now(), randomBytes(10));

async function context(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { ...ctx, deviceId: getThisDeviceId() ?? "unknown-device" };
}

/* Portable settings ------------------------------------------------------- */

export async function loadSlice7Settings(): Promise<Slice7Settings> {
  const ctx = await context();
  if (!ctx) return parseSlice7Settings(null);
  const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
  return parseSlice7Settings(
    preferences.find((entry) => entry.key === PREFERENCE_KEYS.slice7Settings)?.value,
  );
}

/** Push the accessibility presets into the UI store (theme/typography/TTS). */
export function applyAccessibilityToUi(settings: Slice7Settings): void {
  useUiStore.getState().applyAccessibility(settings.accessibility);
}

export async function saveSlice7Settings(settings: Slice7Settings): Promise<Slice7Settings> {
  const token = captureProfileToken();
  const parsed = parseSlice7Settings(settings);
  const ctx = await context(token);
  if (ctx) {
    await new PreferencesRepository(ctx.driver).set({
      profileId: ctx.profileId,
      key: PREFERENCE_KEYS.slice7Settings,
      value: parsed,
      updatedAt: nowIso(),
      originDeviceId: ctx.deviceId,
    });
  }
  applyAccessibilityToUi(parsed);
  return parsed;
}

/** Load + apply accessibility presets (app start / Settings focus). */
export async function applyStoredSlice7Settings(): Promise<Slice7Settings> {
  const settings = await loadSlice7Settings();
  applyAccessibilityToUi(settings);
  return settings;
}

/* Local data for queue / day pack / mind map / Anki ------------------------ */

export interface Slice7Data {
  profileId: string;
  subjects: Subject[];
  topics: Topic[];
  lessons: Lesson[];
  notes: Note[];
  questions: Question[];
  attempts: Attempt[];
  flashcards: Flashcard[];
  settings: Slice7Settings;
}

export async function loadSlice7Data(): Promise<Slice7Data | null> {
  const ctx = await context();
  if (!ctx) return null;
  const { driver, profileId } = ctx;
  const [subjects, topics, lessons, notes, questions, attempts, flashcards, settings] =
    await Promise.all([
      new SubjectRepository(driver).listActive(profileId),
      new TopicRepository(driver).list(profileId),
      new LessonRepository(driver).listForProfile(profileId),
      new NoteRepository(driver).list(profileId),
      new QuestionRepository(driver).listFiltered(profileId),
      new AttemptRepository(driver).list(profileId),
      new FlashcardRepository(driver).listFiltered(profileId),
      loadSlice7Settings(),
    ]);
  return { profileId, subjects, topics, lessons, notes, questions, attempts, flashcards, settings };
}

/**
 * Modo escola A: the desired (pre-silence) agenda reminder fire
 * times, from the exact source syncTaskReminders filters with
 * silenceDuringSchoolHours — so the screen can say how many of
 * today's agenda reminders the window silences, from real data.
 * Light: tasks only, no planning load, no timer side effects.
 */
export async function loadSchoolAgendaReminderTimes(): Promise<number[]> {
  const ctx = await context();
  if (!ctx) return [];
  const tasks = await new TaskRepository(ctx.driver).listForProfile(ctx.profileId);
  return desiredOccurrenceNotifications(tasks, Date.now(), deviceTimeZone(), { title: "" }).map(
    (entry) => entry.fireAtMs,
  );
}

/* Anki import (txt/csv here; .apkg in src/anki/anki-service) ------------- */

export async function importAnkiCards(input: {
  cards: readonly AnkiCard[];
  subjectId: string;
}): Promise<{ imported: number; duplicates: number }> {
  const token = captureProfileToken();
  const ctx = await context(token);
  if (!ctx) return { imported: 0, duplicates: 0 };
  const repo = new FlashcardRepository(ctx.driver);
  const existing = await repo.listFiltered(ctx.profileId);
  const { fresh, duplicates } = dedupeAnkiCards(
    input.cards,
    new Set(existing.map((card) => card.front)),
  );
  const now = nowIso();
  for (const card of fresh) {
    const flashcard: Flashcard = {
      id: newSlice7Id(),
      profileId: ctx.profileId,
      subjectId: input.subjectId,
      topicId: null,
      front: card.front,
      back: card.back,
      source: "imported",
      aiProvider: "anki",
      aiModel: null,
      ...initialScheduling(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      originDeviceId: ctx.deviceId,
    };
    await repo.upsert(flashcard);
  }
  return { imported: fresh.length, duplicates };
}

/* Widget snapshot (standalone preparation; no widget in Expo Go) ---------- */

export async function refreshWidgetSnapshot(dailyDone = false): Promise<WidgetSnapshot | null> {
  try {
    const token = captureProfileToken();
    const ctx = await context(token);
    if (!ctx) return null;
    const [flashcards, lessons] = await Promise.all([
      new FlashcardRepository(ctx.driver).listFiltered(ctx.profileId),
      new LessonRepository(ctx.driver).listForProfile(ctx.profileId),
    ]);
    const snapshot = buildWidgetSnapshot({
      nowIso: nowIso(),
      dateKey: localDateKey(new Date(), deviceTimeZone()),
      flashcards,
      lessons,
      dailyDone,
    });
    await new MetaRepository(ctx.driver).set(
      `${META_KEYS.widgetSnapshotPrefix}${ctx.profileId}`,
      JSON.stringify(snapshot),
    );
    return snapshot;
  } catch (error) {
    logBestEffortFailure("widget_snapshot_refresh_failed", error);
    return null;
  }
}

export async function loadWidgetSnapshot(): Promise<WidgetSnapshot | null> {
  const ctx = await context();
  if (!ctx) return null;
  const raw = await new MetaRepository(ctx.driver).get(
    `${META_KEYS.widgetSnapshotPrefix}${ctx.profileId}`,
  );
  if (!raw) return null;
  try {
    return parseWidgetSnapshot(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/* Ouvir revisão A: continue-where-you-left-off pointer ------------------- */
// Device-local schema_meta per profile (never exported). The
// pointer JSON shape lives in components/listen/listen-logic;
// this service only moves the raw string through the profile
// guard, like the widget snapshot above.

export async function loadListenProgressRaw(): Promise<string | null> {
  const ctx = await context();
  if (!ctx) return null;
  return new MetaRepository(ctx.driver).get(`${META_KEYS.listenProgressPrefix}${ctx.profileId}`);
}

export async function saveListenProgressRaw(raw: string): Promise<void> {
  const token = captureProfileToken();
  const ctx = await context(token);
  if (!ctx) return;
  await new MetaRepository(ctx.driver).set(
    `${META_KEYS.listenProgressPrefix}${ctx.profileId}`,
    raw,
  );
}
