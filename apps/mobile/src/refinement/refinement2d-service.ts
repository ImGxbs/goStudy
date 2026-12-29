/**
 * Refinement 2 Slice D application service (R2.5/R2.6/R2.7/R2.16/
 * R2.17/R2.19). Screens call this; they never touch SQLite, SAF or
 * the file format directly.
 *
 * Honest platform limits, by design:
 * - Automatic backup runs on app open/foreground when due. Expo Go
 *   has no reliable background scheduler, so nothing here pretends
 *   to run while the app is closed; the UI says so.
 * - The backup folder is a user-chosen SAF directory
 *   (Directory.pickDirectoryAsync, SDK 58). Files are written only
 *   there — no upload, no cloud, ever. If Android revokes the grant,
 *   the next run records an error and the user re-picks the folder.
 * - YouTube metadata refresh is silent when offline and capped per
 *   session; cached metadata stays untouched on failure.
 */
import * as Crypto from "expo-crypto";
import { Directory, File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import {
  addDaysToDateKey,
  assessLeech,
  fitFsrsParameters,
  migrateCardToFsrs,
  nowIso,
  PREFERENCE_KEYS,
  uuidv7,
  validateFsrsMigration,
  type Flashcard,
  type Task,
} from "@study-platform/core";
import {
  exportSnapshot,
  FlashcardRepository,
  FlashcardReviewRepository,
  LessonRepository,
  MetaRepository,
  META_KEYS,
  PreferencesRepository,
  QuestionRepository,
  SCHEMA_VERSION,
  searchGlobal,
  staleYouTubeLessons,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
  TaskRepository,
  TopicRepository,
  type GlobalSearchResults,
  type GlobalSearchType,
} from "@study-platform/db";
import { fetchKeylessVideoMetadata, fetchOfficialVideoMetadata } from "@study-platform/discovery";
import {
  exportProfileFile,
  profileFileSha256,
  verifyProfileFileBytes,
  type ParsedProfileFile,
} from "@study-platform/profile";

import { loadApiKey, type SecureKeyStore } from "../services/ai-logic";
import { logBestEffortFailure, logDiagnostic } from "../services/diagnostics-service";
import { isNetworkFillBlocked } from "../services/data-saver-service";
import { NETWORK_BUDGETS, startNetworkOperation } from "../services/network-deadline";
import {
  getAppDatabase,
  getThisDeviceId,
  writeVerifiedProfileFileToCache,
} from "../services/profile-service";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import {
  backupDue,
  backupFileName,
  backupRetentionVictims,
  backupTempFileName,
  isBackupTempFileName,
  buildModuleShare,
  expandTaskOccurrences,
  mergeRefreshedMetadata,
  metadataStaleBeforeIso,
  METADATA_REFRESH_BUDGET,
  parseAutoBackupConfig,
  parseSchedulingSettings,
  planModuleImport,
  shouldShowBackupReminder,
  type AutoBackupConfig,
  type ModuleImportPlan,
  type SchedulingSettings,
} from "./refinement2d-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));
const APP_VERSION = "1.0.0";
// Per-profile: the backup config is per profile, so its password
// must be too — a single global key meant clearing/setting the
// password in one profile silently broke encrypted backups in
// another. The legacy global key is read as a fallback only.
const BACKUP_PASSWORD_KEY = "auto_backup_password";
const backupPasswordKey = (profileId: string) => `${BACKUP_PASSWORD_KEY}_${profileId}`;

const secureKeyStore: SecureKeyStore = {
  get: (key) => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value),
  remove: (key) => SecureStore.deleteItemAsync(key),
};

async function context(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { ...ctx, deviceId: getThisDeviceId() ?? "unknown-device" };
}

async function getPreference(
  key: string,
  token: ProfileToken = captureProfileToken(),
): Promise<unknown> {
  const ctx = await context(token);
  if (!ctx) return null;
  const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
  return preferences.find((entry) => entry.key === key)?.value ?? null;
}

async function setPreference(
  key: string,
  value: unknown,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const ctx = await context(token);
  if (!ctx) return;
  await new PreferencesRepository(ctx.driver).set({
    profileId: ctx.profileId,
    key,
    value,
    updatedAt: nowIso(),
    originDeviceId: ctx.deviceId,
  });
}

/* ------------------------------------------------------------------ */
/* R2.5 Automatic backup + reminder                                    */
/* ------------------------------------------------------------------ */

export async function loadAutoBackupConfig(token?: ProfileToken): Promise<AutoBackupConfig> {
  const ctx = await context(token);
  if (!ctx) return parseAutoBackupConfig(null);
  const raw = await new MetaRepository(ctx.driver).get(
    `${META_KEYS.autoBackupPrefix}${ctx.profileId}`,
  );
  try {
    return parseAutoBackupConfig(raw ? (JSON.parse(raw) as unknown) : null);
  } catch {
    return parseAutoBackupConfig(null);
  }
}

async function saveAutoBackupConfig(
  config: AutoBackupConfig,
  token: ProfileToken = captureProfileToken(),
): Promise<AutoBackupConfig> {
  const ctx = await context(token);
  const parsed = parseAutoBackupConfig(config);
  if (ctx) {
    await new MetaRepository(ctx.driver).set(
      `${META_KEYS.autoBackupPrefix}${ctx.profileId}`,
      JSON.stringify(parsed),
    );
  }
  return parsed;
}

export async function updateAutoBackupConfig(
  changes: Partial<AutoBackupConfig>,
  token: ProfileToken = captureProfileToken(),
): Promise<AutoBackupConfig> {
  const current = await loadAutoBackupConfig(token);
  return saveAutoBackupConfig({ ...current, ...changes }, token);
}

/** Let the user choose the backup folder (Android SAF). */
export async function pickBackupFolder(): Promise<AutoBackupConfig | null> {
  const token = captureProfileToken();
  try {
    const directory = await Directory.pickDirectoryAsync();
    assertProfileTokenCurrent(token);
    return updateAutoBackupConfig(
      {
        folderUri: directory.uri,
        folderName: directory.name || null,
        enabled: true,
        lastError: null,
      },
      token,
    );
  } catch {
    return null; // user cancelled the picker
  }
}

/** Store/clear the backup encryption password (SecureStore only). */
export async function setBackupPassword(password: string | null): Promise<void> {
  const ctx = await context();
  if (!ctx) return;
  assertProfileTokenCurrent(ctx.token);
  if (password) {
    await SecureStore.setItemAsync(backupPasswordKey(ctx.profileId), password);
    await updateAutoBackupConfig({ encrypted: true }, ctx.token);
  } else {
    await SecureStore.deleteItemAsync(backupPasswordKey(ctx.profileId));
    await updateAutoBackupConfig({ encrypted: false }, ctx.token);
  }
}

export interface BackupRunResult {
  ok: boolean;
  fileName: string | null;
  error: string | null;
}

/**
 * Write one full .studyprofile backup into the chosen folder and
 * apply retention (only our own backup files are ever deleted).
 * Encryption reuses the Stage 2 format option.
 *
 * Pre-APK M2 transactional write:
 * 1. consistent snapshot (single read transaction in exportSnapshot);
 * 2. bytes written to a `.tmp` name in the same folder — the
 *    previous backup is never touched before verification;
 * 3. read-back verification: whole-file SHA-256 plus full manifest /
 *    collection hash parse (verifyProfileFileBytes);
 * 4. rename into the final timestamped name (falling back to a
 *    direct write + re-verify where SAF rename is unsupported);
 * 5. only then lastBackupAt/lastBackupSha256/lastVerifiedAt update
 *    and retention runs. Any failure deletes the temp file, records
 *    lastError, and leaves the previous backup + stale reminder
 *    exactly as they were.
 */
export async function runBackupNow(): Promise<BackupRunResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, fileName: null, error: "no-folder" };
  const config = await loadAutoBackupConfig(ctx.token);
  if (!config.folderUri) {
    return { ok: false, fileName: null, error: "no-folder" };
  }
  const directory = new Directory(config.folderUri);
  const fileName = backupFileName(new Date());
  const tempName = backupTempFileName(fileName);
  let tempFile: File | null = null;
  try {
    const password = config.encrypted
      ? ((await SecureStore.getItemAsync(backupPasswordKey(ctx.profileId))) ??
        (await SecureStore.getItemAsync(BACKUP_PASSWORD_KEY)))
      : null;
    if (config.encrypted && !password) {
      throw new Error("backup password missing");
    }
    assertProfileTokenCurrent(ctx.token);
    const collection = await exportSnapshot(ctx.driver);
    const bytes = exportProfileFile({
      collection,
      exportKind: "full",
      appVersion: APP_VERSION,
      schemaVersion: SCHEMA_VERSION,
      originDeviceId: ctx.deviceId,
      activeProfileId: ctx.profileId,
      ...(password ? { password } : {}),
      randomBytes,
    });
    const expectedSha256 = profileFileSha256(bytes);

    // Clear leftovers from a crashed earlier run (our temp names
    // only) and a same-second final-name collision — never the
    // previous verified backup under a different name.
    try {
      for (const entry of directory.list()) {
        if (isBackupTempFileName(entry.name) || entry.name === fileName) {
          try {
            entry.delete();
          } catch {
            // Best-effort on some SAF providers.
          }
        }
      }
    } catch {
      // Listing is best-effort on some SAF providers.
    }

    tempFile = directory.createFile(tempName, "application/octet-stream");
    await tempFile.write(bytes);
    const readBack = await tempFile.bytes();
    const verification = verifyProfileFileBytes(readBack, password ?? undefined);
    if (verification.sha256 !== expectedSha256) {
      throw new Error("backup verification failed: written file hash mismatch");
    }

    assertProfileTokenCurrent(ctx.token);
    try {
      tempFile.rename(fileName);
      tempFile = null;
    } catch {
      // SAF provider without rename: write the final name directly
      // from the already-verified bytes, then verify it again. The
      // previous backup (different timestamped name) still stands
      // until this succeeds.
      const finalFile = directory.createFile(fileName, "application/octet-stream");
      await finalFile.write(bytes);
      const finalReadBack = await finalFile.bytes();
      const finalVerification = verifyProfileFileBytes(finalReadBack, password ?? undefined);
      if (finalVerification.sha256 !== expectedSha256) {
        try {
          finalFile.delete();
        } catch {
          // A torn final file is reported via lastError below.
        }
        throw new Error("backup verification failed after direct write");
      }
      try {
        tempFile?.delete();
      } catch {
        // Temp cleanup is best-effort.
      }
      tempFile = null;
    }

    // Retention only after a verified backup landed: list the
    // folder, delete only our older backups.
    try {
      const entries = directory.list();
      const names = entries.map((entry) => entry.name);
      const victims = new Set(backupRetentionVictims(names, config.retention));
      for (const entry of entries) {
        if (victims.has(entry.name)) {
          try {
            entry.delete();
          } catch {
            // A file we cannot delete stays; retention retries next run.
          }
        }
      }
    } catch {
      // Listing may fail on some SAF providers; the backup itself landed.
    }
    const verifiedAt = nowIso();
    await saveAutoBackupConfig(
      {
        ...config,
        lastBackupAt: verifiedAt,
        lastBackupFile: fileName,
        lastBackupSha256: expectedSha256,
        lastVerifiedAt: verifiedAt,
        lastError: null,
      },
      ctx.token,
    );
    return { ok: true, fileName, error: null };
  } catch (error) {
    if (tempFile) {
      try {
        tempFile?.delete();
      } catch {
        // Temp cleanup is best-effort.
      }
    }
    const message = error instanceof Error ? error.message : "backup failed";
    logDiagnostic("error", "backup_failed", error);
    // Failure must not suppress the stale reminder: lastBackupAt is
    // deliberately left untouched here.
    await saveAutoBackupConfig({ ...config, lastError: message }, ctx.token).catch((error) =>
      logBestEffortFailure("auto_backup_error_persist_failed", error),
    );
    return { ok: false, fileName: null, error: message };
  }
}

let autoBackupAttemptedThisSession = false;

/**
 * Foreground scheduler: called on app open and on returning to the
 * foreground. Runs at most one due backup per session; failures are
 * recorded in the config (surfaced in Settings), never thrown.
 */
export async function runAutoBackupIfDue(): Promise<void> {
  if (autoBackupAttemptedThisSession) return;
  autoBackupAttemptedThisSession = true;
  try {
    const config = await loadAutoBackupConfig();
    if (backupDue(config, new Date())) {
      await runBackupNow();
    }
  } catch (error) {
    // Settings shows lastError; studying never blocks on backup.
    logBestEffortFailure("auto_backup_due_check_failed", error);
  }
}

export interface BackupReminderState {
  show: boolean;
  config: AutoBackupConfig;
}

/** Best-effort folder listing; null when the provider refuses. */
function listBackupFolderNames(config: AutoBackupConfig): string[] | null {
  if (!config.folderUri) return null;
  try {
    return new Directory(config.folderUri).list().map((entry) => entry.name);
  } catch {
    return null;
  }
}

export async function loadBackupReminder(): Promise<BackupReminderState> {
  const ctx = await context();
  const config = await loadAutoBackupConfig(ctx?.token);
  if (!ctx) return { show: false, config };
  const rows = await ctx.driver.query<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM subject WHERE profile_id = ? AND deleted_at IS NULL)
          + (SELECT COUNT(*) FROM question WHERE profile_id = ? AND deleted_at IS NULL)
          + (SELECT COUNT(*) FROM flashcard WHERE profile_id = ? AND deleted_at IS NULL) AS n`,
    [ctx.profileId, ctx.profileId, ctx.profileId],
  );
  const hasData = (rows[0]?.n ?? 0) > 0;
  // M2: a recorded backup whose file vanished (or was torn and
  // cleaned up) must not suppress the stale reminder.
  const folderNames = listBackupFolderNames(config);
  return {
    show: shouldShowBackupReminder(config, new Date(), hasData, folderNames),
    config,
  };
}

export async function dismissBackupReminder(): Promise<void> {
  await updateAutoBackupConfig({ reminderDismissedAt: nowIso() });
}

/* ------------------------------------------------------------------ */
/* R2.6 Global search                                                  */
/* ------------------------------------------------------------------ */

export async function globalSearch(
  query: string,
  limitPerType = 10,
  offset = 0,
  onlyType?: GlobalSearchType,
): Promise<GlobalSearchResults | null> {
  const ctx = await context();
  if (!ctx) return null;
  return searchGlobal(ctx.driver, ctx.profileId, query, limitPerType, offset, onlyType);
}

/** Buscar C+ recents: per-profile preference, newest first. The
 * shape/cap rules live in components/global-search/search-logic;
 * the service only persists what the logic produced. */
export async function loadSearchRecents(): Promise<unknown> {
  return getPreference(PREFERENCE_KEYS.searchRecents);
}

export async function saveSearchRecents(recents: readonly string[]): Promise<void> {
  await setPreference(PREFERENCE_KEYS.searchRecents, [...recents]);
}

/* ------------------------------------------------------------------ */
/* R2.7 Share module                                                   */
/* ------------------------------------------------------------------ */

export interface ShareExportResult {
  uri: string;
  subjectName: string;
  topicName: string | null;
  counts: { topics: number; lessons: number; questions: number; flashcards: number };
}

/** Export one subject/module as a shareable .studyprofile subset file. */
export async function exportModuleShare(
  subjectId: string,
  topicId: string | null,
): Promise<ShareExportResult | null> {
  const ctx = await context();
  if (!ctx) return null;
  const collection = await exportSnapshot(ctx.driver);
  // Only the active profile's content is shared.
  const mine = {
    ...collection,
    subjects: collection.subjects.filter((s) => s.profileId === ctx.profileId),
    topics: collection.topics.filter((t) => t.profileId === ctx.profileId),
    lessons: collection.lessons.filter((l) => l.profileId === ctx.profileId),
    questions: collection.questions.filter((q) => q.profileId === ctx.profileId),
    flashcards: collection.flashcards.filter((c) => c.profileId === ctx.profileId),
    tags: collection.tags.filter((t) => t.profileId === ctx.profileId),
    tagAssignments: collection.tagAssignments.filter((a) => a.profileId === ctx.profileId),
  };
  const share = buildModuleShare(mine, subjectId, topicId);
  if (!share) return null;
  const bytes = exportProfileFile({
    collection: share.collection,
    exportKind: "compact",
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    originDeviceId: ctx.deviceId,
    activeProfileId: null,
    share: { kind: "module", subjectName: share.subjectName, topicName: share.topicName },
    randomBytes,
  });
  assertProfileTokenCurrent(ctx.token);
  const slug = share.subjectName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  // M2: verified write (temp + read-back hash/parse + rename).
  const uri = await writeVerifiedProfileFileToCache(
    `gostudy-modulo-${slug || "compartilhado"}.studyprofile`,
    bytes,
  );
  return {
    uri,
    subjectName: share.subjectName,
    topicName: share.topicName,
    counts: share.counts,
  };
}

/** True when a parsed file is a shared module (not a full profile). */
export function isModuleShareFile(parsed: ParsedProfileFile): boolean {
  return parsed.manifest.share?.kind === "module";
}

export interface ModuleImportPreview {
  subjectName: string;
  topicName: string | null;
  lessons: number;
  questions: number;
  flashcards: number;
  topics: number;
  /** Provenance labels present in the file (never answer content). */
  aiQuestions: number;
  officialQuestions: number;
  aiFlashcards: number;
}

export function previewModuleShare(parsed: ParsedProfileFile): ModuleImportPreview {
  const { collection } = parsed;
  const liveQuestions = collection.questions.filter((q) => q.deletedAt === null);
  return {
    subjectName: parsed.manifest.share?.subjectName ?? collection.subjects[0]?.name ?? "",
    topicName: parsed.manifest.share?.topicName ?? null,
    lessons: collection.lessons.filter((l) => l.deletedAt === null).length,
    questions: liveQuestions.length,
    flashcards: collection.flashcards.filter((c) => c.deletedAt === null).length,
    topics: collection.topics.filter((t) => t.deletedAt === null).length,
    aiQuestions: liveQuestions.filter((q) => q.source === "ai").length,
    officialQuestions: liveQuestions.filter((q) => q.source === "imported").length,
    aiFlashcards: collection.flashcards.filter((c) => c.deletedAt === null && c.source === "ai")
      .length,
  };
}

/**
 * Merge a shared module into the active profile with dedup, in one
 * transaction. The file was already validated by inspectProfileFile
 * (ZIP safety, checksums, schema, size caps); planModuleImport adds
 * reference/cap validation before anything is written.
 */
export async function applyModuleShare(
  parsed: ParsedProfileFile,
): Promise<ModuleImportPlan["counts"] | null> {
  const ctx = await context();
  if (!ctx) return null;
  const current = await exportSnapshot(ctx.driver);
  const plan = planModuleImport(parsed.collection, current, ctx.profileId, nowIso(), newId);
  await ctx.driver.transaction(async (tx) => {
    await tx.exec("PRAGMA defer_foreign_keys = ON");
    for (const subject of plan.subjects) await new SubjectRepository(tx).upsert(subject);
    for (const topic of plan.topics) await new TopicRepository(tx).upsert(topic);
    for (const lesson of plan.lessons) await new LessonRepository(tx).upsert(lesson);
    for (const question of plan.questions) await new QuestionRepository(tx).upsert(question);
    for (const card of plan.flashcards) await new FlashcardRepository(tx).upsert(card);
    for (const tag of plan.tags) await new TagRepository(tx).upsert(tag);
    for (const assignment of plan.tagAssignments) {
      await new TagAssignmentRepository(tx).upsert(assignment);
    }
  });
  return plan.counts;
}

/* ------------------------------------------------------------------ */
/* R2.16 Recurrence occurrence actions                                 */
/* ------------------------------------------------------------------ */

async function loadMasterAndOverride(masterId: string, occurrenceKey: string) {
  const ctx = await context();
  if (!ctx) return null;
  const repo = new TaskRepository(ctx.driver);
  const master = await repo.get(masterId);
  if (!master || master.deletedAt || master.profileId !== ctx.profileId) return null;
  const overrides = await repo.listSeriesOverrides(ctx.profileId, masterId);
  const override = overrides.find((o) => o.occurrenceKey === occurrenceKey) ?? null;
  return { ctx, repo, master, override, overrides };
}

function occurrenceDisplayTask(master: Task, occurrenceKey: string, timeZone: string): Task {
  const occurrences = expandTaskOccurrences(
    [master],
    occurrenceKey,
    addDaysToDateKey(occurrenceKey, 1),
    timeZone,
  );
  return occurrences[0]?.task ?? master;
}

/** Complete/reopen ONE occurrence (materializes an override). */
export async function setOccurrenceDone(
  masterId: string,
  occurrenceKey: string,
  done: boolean,
  timeZone: string,
): Promise<void> {
  const loaded = await loadMasterAndOverride(masterId, occurrenceKey);
  if (!loaded) return;
  const { ctx, repo, master, override } = loaded;
  const now = nowIso();
  const base = override ?? {
    ...occurrenceDisplayTask(master, occurrenceKey, timeZone),
    id: newId(),
    recurrence: null,
    seriesId: master.id,
    occurrenceKey,
    createdAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  };
  await repo.upsert({
    ...base,
    status: done ? "done" : "pending",
    completedAt: done ? now : null,
    updatedAt: now,
  });
}

/** Edit ONE occurrence (override); the series is untouched. */
export async function saveOccurrenceEdit(
  masterId: string,
  occurrenceKey: string,
  changes: Partial<
    Pick<
      Task,
      "title" | "description" | "startsAt" | "endsAt" | "dueAt" | "reminderAt" | "priority"
    >
  >,
  timeZone: string,
): Promise<void> {
  const loaded = await loadMasterAndOverride(masterId, occurrenceKey);
  if (!loaded) return;
  const { ctx, repo, master, override } = loaded;
  const now = nowIso();
  const base = override ?? {
    ...occurrenceDisplayTask(master, occurrenceKey, timeZone),
    id: newId(),
    recurrence: null,
    seriesId: master.id,
    occurrenceKey,
    createdAt: now,
    deletedAt: null,
    originDeviceId: ctx.deviceId,
  };
  await repo.upsert({ ...base, ...changes, updatedAt: now });
}

/** Delete ONE occurrence: exception on the rule + drop any override. */
export async function deleteOccurrence(masterId: string, occurrenceKey: string): Promise<void> {
  const loaded = await loadMasterAndOverride(masterId, occurrenceKey);
  if (!loaded || !loaded.master.recurrence) return;
  const { repo, master, override } = loaded;
  const now = nowIso();
  if (override) await repo.softDelete(override.id, now);
  const rule = master.recurrence;
  if (!rule) return;
  const exceptions = [...new Set([...rule.exceptions, occurrenceKey])].sort();
  await repo.upsert({
    ...master,
    recurrence: { ...rule, exceptions },
    updatedAt: now,
  });
}

/** Delete the whole series (master + every override). */
export async function deleteSeries(masterId: string): Promise<void> {
  const ctx = await context();
  if (!ctx) return;
  const repo = new TaskRepository(ctx.driver);
  const now = nowIso();
  const overrides = await repo.listSeriesOverrides(ctx.profileId, masterId);
  for (const override of overrides) await repo.softDelete(override.id, now);
  await repo.softDelete(masterId, now);
}

/* ------------------------------------------------------------------ */
/* R2.17 FSRS migration                                                */
/* ------------------------------------------------------------------ */

export async function loadSchedulingSettings(): Promise<SchedulingSettings> {
  return parseSchedulingSettings(await getPreference(PREFERENCE_KEYS.scheduling));
}

export async function saveSchedulingSettings(
  settings: SchedulingSettings,
  token: ProfileToken = captureProfileToken(),
): Promise<SchedulingSettings> {
  const parsed = parseSchedulingSettings(settings);
  await setPreference(PREFERENCE_KEYS.scheduling, parsed, token);
  return parsed;
}

export interface FsrsMigrationResult {
  ok: boolean;
  cards: number;
  migrated: number;
  problems: string[];
}

/**
 * One-way SM-2 → FSRS migration for the active profile: replay each
 * card's review history into stability/difficulty, validate the
 * whole deck, and only then write (single transaction) + flip the
 * algorithm setting. Any validation problem aborts with nothing
 * written — the SM-2 fallback. The UI prompts for a backup first.
 */
export async function migrateToFsrs(retention: number): Promise<FsrsMigrationResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, cards: 0, migrated: 0, problems: ["no active profile"] };
  const cards = await new FlashcardRepository(ctx.driver).list(ctx.profileId);
  const reviews = await new FlashcardReviewRepository(ctx.driver).list(ctx.profileId);
  const historyByCard = new Map<string, typeof reviews>();
  for (const review of reviews) {
    const list = historyByCard.get(review.flashcardId) ?? [];
    list.push(review);
    historyByCard.set(review.flashcardId, list);
  }
  const now = nowIso();
  const migrated: Flashcard[] = cards.map((card) => ({
    ...card,
    ...migrateCardToFsrs(card, historyByCard.get(card.id) ?? []),
    updatedAt: now,
  }));
  const validation = validateFsrsMigration(cards, migrated);
  if (!validation.ok) {
    return { ok: false, cards: cards.length, migrated: 0, problems: validation.problems };
  }
  await ctx.driver.transaction(async (tx) => {
    const repo = new FlashcardRepository(tx);
    for (const card of migrated) await repo.upsert(card);
  });
  const current = await loadSchedulingSettings();
  await saveSchedulingSettings(
    { ...current, algorithm: "fsrs", retention, migratedAt: now },
    ctx.token,
  );
  return {
    ok: true,
    cards: cards.length,
    migrated: migrated.filter((c) => c.stability !== null).length,
    problems: [],
  };
}

/* ------------------------------------------------------------------ */
/* R2.19 YouTube metadata auto-refresh                                 */
/* ------------------------------------------------------------------ */

export interface MetadataRefreshSummary {
  checked: number;
  updated: number;
  unavailable: number;
  at: string;
  /** True when the run stopped early (offline / source failure). */
  interrupted: boolean;
}

let metadataRefreshAttemptedThisSession = false;

/**
 * Refresh stored YouTube metadata older than 30 days. Keyless first
 * (oEmbed identification re-check); the official BYOK batch is only
 * a fallback when the user chose the official source, has a key,
 * and keyless routes fail. Budget-capped per session, silent when
 * offline (cached metadata stays), metadata fields only.
 */
export async function refreshStaleYouTubeMetadata(
  options: { force?: boolean } = {},
): Promise<MetadataRefreshSummary | null> {
  if (metadataRefreshAttemptedThisSession && !options.force) return null;
  // Slice 3 data saver: background refresh waits for Wi-Fi; forced
  // (explicit tap) is never gated and a blocked run may retry later.
  if (!options.force && (await isNetworkFillBlocked())) return null;
  metadataRefreshAttemptedThisSession = true;
  const ctx = await context();
  if (!ctx) return null;
  // M4: whole run under one total budget + profile-switch abort
  // (20 lessons × per-lesson chains must not stack unbounded).
  const operation = startNetworkOperation({
    totalMs: NETWORK_BUDGETS.videoHealthRun,
    token: ctx.token,
  });
  const now = new Date();
  const summary: MetadataRefreshSummary = {
    checked: 0,
    updated: 0,
    unavailable: 0,
    at: now.toISOString(),
    interrupted: false,
  };
  try {
    const stale = await staleYouTubeLessons(
      ctx.driver,
      ctx.profileId,
      metadataStaleBeforeIso(now),
      METADATA_REFRESH_BUDGET,
    );
    if (stale.length === 0) return summary;
    const repo = new LessonRepository(ctx.driver);
    const remaining: typeof stale = [];
    for (const lesson of stale) {
      if (operation.expired()) {
        summary.interrupted = true;
        break;
      }
      try {
        const metadata = await fetchKeylessVideoMetadata(lesson.providerRef as string, {
          timeoutMs: 10_000,
          signal: operation.signal,
          totalTimeoutMs: Math.min(operation.remainingMs(), 20_000),
        });
        const merged = mergeRefreshedMetadata(lesson, metadata, nowIso());
        await repo.upsert(merged);
        summary.checked += 1;
        if (!metadata.available) summary.unavailable += 1;
        else if (merged.title !== lesson.title || merged.durationSeconds !== lesson.durationSeconds)
          summary.updated += 1;
      } catch (error) {
        logBestEffortFailure("metadata_refresh_lesson_failed", error);
        remaining.push(lesson);
        // First unreachable lesson likely means offline: stop the
        // keyless loop instead of burning the whole budget on timeouts.
        summary.interrupted = true;
        break;
      }
    }
    if (remaining.length > 0) {
      // BYOK fallback only when the user selected the official source.
      const meta = new MetaRepository(ctx.driver);
      const source = await meta.get(META_KEYS.lessonSearchSource);
      const apiKey = source === "official" ? await loadApiKey(secureKeyStore, "youtube") : null;
      if (apiKey) {
        const rest = stale.slice(summary.checked);
        try {
          const batch = await fetchOfficialVideoMetadata(
            rest.map((l) => l.providerRef as string),
            {
              apiKey,
              timeoutMs: 15_000,
              signal: operation.signal,
              totalTimeoutMs: operation.remainingMs(),
            },
          );
          for (const lesson of rest) {
            const metadata = batch.get(lesson.providerRef as string);
            if (!metadata) continue;
            await repo.upsert(mergeRefreshedMetadata(lesson, metadata, nowIso()));
            summary.checked += 1;
            if (!metadata.available) summary.unavailable += 1;
            else summary.updated += 1;
          }
          summary.interrupted = false;
        } catch (error) {
          // Cached metadata remains; next session retries.
          logBestEffortFailure("metadata_refresh_official_failed", error);
        }
      }
    }
  } catch (error) {
    logBestEffortFailure("metadata_refresh_run_failed", error);
    summary.interrupted = true;
  } finally {
    operation.dispose();
  }
  try {
    await new MetaRepository(ctx.driver).set(
      `${META_KEYS.youtubeRefreshPrefix}${ctx.profileId}`,
      JSON.stringify(summary),
    );
  } catch (error) {
    // Summary persistence is informational only.
    logBestEffortFailure("metadata_refresh_summary_write_failed", error);
  }
  return summary;
}

export async function loadLastMetadataRefresh(): Promise<MetadataRefreshSummary | null> {
  const ctx = await context();
  if (!ctx) return null;
  const raw = await new MetaRepository(ctx.driver).get(
    `${META_KEYS.youtubeRefreshPrefix}${ctx.profileId}`,
  );
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as MetadataRefreshSummary;
    return typeof parsed.checked === "number" ? parsed : null;
  } catch {
    return null;
  }
}

/* Slice 6: FSRS optimizer + leech overview -------------------------- */

export interface FsrsOptimizeOutcome {
  fitted: boolean;
  reason: "fitted" | "insufficient-sample" | "no-improvement" | "not-fsrs";
  reviews: number;
  cards: number;
  leechCount: number;
}

/**
 * Fit FSRS parameters from this profile's review history (gated +
 * shrunk toward defaults in core) and persist them in the
 * scheduling preference, profile-guarded. Below the sample gate
 * nothing changes and the outcome says so honestly.
 */
export async function optimizeFsrsParameters(): Promise<FsrsOptimizeOutcome> {
  const ctx = await context();
  if (!ctx) {
    return { fitted: false, reason: "insufficient-sample", reviews: 0, cards: 0, leechCount: 0 };
  }
  const settings = await loadSchedulingSettings();
  const cards = await new FlashcardRepository(ctx.driver).list(ctx.profileId);
  const reviews = await new FlashcardReviewRepository(ctx.driver).list(ctx.profileId);
  const historyByCard = new Map<string, typeof reviews>();
  for (const review of reviews) {
    const list = historyByCard.get(review.flashcardId) ?? [];
    list.push(review);
    historyByCard.set(review.flashcardId, list);
  }
  const leechCount = cards.filter(
    (card) => assessLeech(card, historyByCard.get(card.id) ?? []).isLeech,
  ).length;
  if (settings.algorithm !== "fsrs") {
    return {
      fitted: false,
      reason: "not-fsrs",
      reviews: reviews.length,
      cards: cards.length,
      leechCount,
    };
  }
  const fit = fitFsrsParameters(
    cards.map((card) =>
      (historyByCard.get(card.id) ?? []).map((review) => ({
        grade: review.grade,
        reviewedAt: review.reviewedAt,
      })),
    ),
  );
  if (fit.fitted) {
    await saveSchedulingSettings(
      {
        ...settings,
        fittedParameters: fit.parameters,
        fittedAt: nowIso(),
        fittedReviewCount: fit.reviews,
      },
      ctx.token,
    );
  }
  return {
    fitted: fit.fitted,
    reason: fit.reason,
    reviews: fit.reviews,
    cards: fit.cards,
    leechCount,
  };
}

/** Leech card ids for this profile (session cap in due queue). */
export async function leechCardIds(): Promise<Set<string>> {
  const ctx = await context();
  if (!ctx) return new Set();
  const cards = await new FlashcardRepository(ctx.driver).list(ctx.profileId);
  const reviews = await new FlashcardReviewRepository(ctx.driver).list(ctx.profileId);
  const historyByCard = new Map<string, typeof reviews>();
  for (const review of reviews) {
    const list = historyByCard.get(review.flashcardId) ?? [];
    list.push(review);
    historyByCard.set(review.flashcardId, list);
  }
  return new Set(
    cards
      .filter((card) => assessLeech(card, historyByCard.get(card.id) ?? []).isLeech)
      .map((card) => card.id),
  );
}
