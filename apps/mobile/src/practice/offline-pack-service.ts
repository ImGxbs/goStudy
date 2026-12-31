/**
 * Offline question pack service — proactive, foreground-chunked
 * download of official questions into the local bank.
 *
 * Behavior (Gabriel, 2026-12-23):
 * - After a goal is chosen (and on later app foregrounds / Praticar
 *   visits) the pack fills toward OFFLINE_PACK_TARGET usable
 *   official questions, balanced by subject/difficulty/banca for
 *   the goal track, through the existing expanded-bank provider
 *   port and the existing save path (provenance + attribution +
 *   dedup by external id/normalized prompt preserved). Official
 *   only: no AI, no OpenTDB, nothing bundled — runtime device
 *   download only, per the bank license posture.
 * - Automatic runs spend data ONLY on Wi-Fi/Ethernet. On cellular/
 *   unknown the pack stays honestly "pending — waiting for Wi-Fi"
 *   with an estimated size; the student may tap download-now,
 *   confirm the estimate, and only then is mobile data used.
 * - Honest foreground work: Expo Go has no reliable background
 *   scheduler, so chunks run while the app is in the foreground
 *   (checked before every chunk), state is persisted after every
 *   chunk, and an app kill/backgrounding resumes from the recorded
 *   cursor on the next foreground. No background claim is made.
 * - Pause persists; clear deletes only pack-downloaded untouched
 *   questions (attempted/bookmarked/noted/edited/listed/tagged and
 *   all manual/AI/starter/user questions are preserved) and leaves
 *   the pack paused so it does not immediately re-download.
 * - Profile isolation: every run captures a profile token, writes
 *   through the guarded driver, aborts on profile switch (drain
 *   handler + token asserts), and state/ownership are per profile.
 * - Answers are never shown by this service or its UI: it only
 *   counts questions. Local Praticar/Simulado/bank draws already
 *   prefer the local bank, so a stocked pack works fully offline
 *   and the official-first/AI-cap draw logic is untouched.
 */
import { AppState } from "react-native";

import { normalizeSearchText, type Difficulty, type Question } from "@study-platform/core";
import {
  MetaRepository,
  META_KEYS,
  QuestionRepository,
  SubjectRepository,
} from "@study-platform/db";
import {
  EXPANDED_BANCAS,
  VESTIBULINHO_MANIFEST,
  bancasForTrack,
  extractOfficialEdition,
  materiaForCatalogSubject,
  materiasForCatalogSubject,
  type VestibulinhoManifestEntry,
} from "@study-platform/discovery";

import { parseAutoTrackState } from "../catalog/auto-track-logic";
import { findExistingSubject, subjectById, trackById } from "../catalog/catalog-logic";
import { dedupQuestions } from "../catalog/module-prep-logic";
import { getPackNetworkState, type PackNetworkState } from "../services/data-saver-service";
import { utf8ByteLength } from "../services/device-profile-logic";
import { existingExternalIds } from "../services/discovery-logic";
import {
  saveQuestionCandidatesReturning,
  searchQuestionsOnline,
} from "../services/discovery-service";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { prefetchPackImages } from "../services/image-cache-service";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  isProfileTokenCurrent,
  isStaleProfileError,
  registerProfileDrain,
  resolveProfileContext,
  type ProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase } from "../services/profile-service";
import {
  OFFLINE_PACK_CHUNK_REQUEST,
  OFFLINE_PACK_LOW_WATER,
  OFFLINE_PACK_MAX_BYTES,
  OFFLINE_PACK_MAX_QUESTIONS,
  OFFLINE_PACK_RUN_BUDGET_MS,
  OFFLINE_PACK_TARGET,
  estimatePackBytes,
  extractionEditionKey,
  isPackOfficialProvider,
  mostWantedDifficulty,
  nextPackSubject,
  packGateDecision,
  packRetryDelayMs,
  packRoom,
  parsePackState,
  partitionPackClear,
  reconcilePackTrack,
  selectPackCandidates,
  shouldAutoTopUp,
  subjectTargets,
  usableTotal,
  type OfflinePackState,
  type OfflinePackStatus,
  type PackSubjectPlan,
} from "./offline-pack-logic";
import { partitionMaterializedClear } from "./pack-row-refresh-logic";

export type { OfflinePackStatus };

/** Per-chunk network budget (slow endpoint: one batch + margin). */
const CHUNK_TIMEOUT_MS = 60_000;

export interface OfflinePackSnapshot {
  hasGoal: boolean;
  trackId: string | null;
  status: OfflinePackStatus;
  paused: boolean;
  /** A download run is active in this process right now. */
  running: boolean;
  /** Live pack-downloaded questions (incl. attempted/preserved). */
  packCount: number;
  /** Official unattempted questions usable in track subjects. */
  usableCount: number;
  target: number;
  lowWater: number;
  /** Stored text bytes of live pack questions. */
  packBytes: number;
  capBytes: number;
  capQuestions: number;
  /** Estimated remaining download/storage to reach the target. */
  estimatedDownloadBytes: number;
  estimatedStoredBytes: number;
  network: PackNetworkState;
  /** Download-now needs the size-confirmation dialog first. */
  needsMobileConsent: boolean;
  clearableCount: number;
  preservedCount: number;
  /** Stored text bytes of the clearable (untouched) pack questions. */
  clearableBytes: number;
  lastCompletedAt: string | null;
  nextRetryAt: string | null;
}

interface PackContext {
  ctx: ProfileContext;
  meta: MetaRepository;
  key: string;
  state: OfflinePackState;
  trackId: string | null;
}

async function loadContext(token: ProfileToken): Promise<PackContext | null> {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  const meta = new MetaRepository(ctx.driver);
  const key = `${META_KEYS.offlinePackPrefix}${ctx.profileId}`;
  const [rawState, rawTrack] = await Promise.all([
    meta.get(key).catch(() => null),
    meta.get(`${META_KEYS.autoTrackPrefix}${ctx.profileId}`).catch(() => null),
  ]);
  const trackId = parseAutoTrackState(rawTrack)?.trackId ?? null;
  const state = reconcilePackTrack(
    parsePackState(rawState, new Date().toISOString()),
    trackId,
    new Date().toISOString(),
  );
  return { ctx, meta, key, state, trackId };
}

async function saveState(pack: PackContext, state: OfflinePackState): Promise<void> {
  assertProfileTokenCurrent(pack.ctx.token);
  pack.state = { ...state, updatedAt: new Date().toISOString() };
  await pack.meta.set(pack.key, JSON.stringify(pack.state));
}

function questionBytes(question: Question): number {
  return (
    utf8ByteLength(question.prompt) +
    utf8ByteLength(question.explanation ?? "") +
    utf8ByteLength(JSON.stringify(question.payload))
  );
}

interface BankView {
  questions: Question[];
  attemptedIds: Set<string>;
  listedIds: Set<string>;
  taggedIds: Set<string>;
  plans: PackSubjectPlan[];
  packQuestions: Question[];
  packBytes: number;
}

async function loadBankView(pack: PackContext): Promise<BankView> {
  const { driver, profileId } = pack.ctx;
  const distinctIds = async (sql: string): Promise<Set<string>> => {
    const rows = await driver
      .query<{ id: string }>(sql, [profileId])
      .catch(() => [] as { id: string }[]);
    return new Set(rows.map((row) => row.id));
  };
  const [subjects, questions, attemptedIds, listedIds, taggedIds] = await Promise.all([
    new SubjectRepository(driver).list(profileId),
    new QuestionRepository(driver).listFiltered(profileId, { includeQualityFlagged: true }),
    distinctIds(
      "SELECT DISTINCT question_id AS id FROM attempt WHERE profile_id = ? AND deleted_at IS NULL",
    ),
    distinctIds(
      "SELECT DISTINCT question_id AS id FROM question_list_item WHERE profile_id = ? AND deleted_at IS NULL",
    ),
    distinctIds(
      "SELECT DISTINCT entity_id AS id FROM tag_assignment WHERE profile_id = ? AND entity_type = 'question' AND deleted_at IS NULL",
    ),
  ]);
  const packIdSet = new Set(pack.state.packQuestionIds);
  const packQuestions = questions.filter((question) => packIdSet.has(question.id));
  const packBytes = packQuestions.reduce((sum, question) => sum + questionBytes(question), 0);

  // Subject plans: goal-track subjects with honest official
  // coverage that already exist in the profile (chooseGoal adds
  // them all; a missing subject is skipped, never created here).
  const plans: PackSubjectPlan[] = [];
  const track = pack.trackId ? trackById(pack.trackId) : null;
  if (track) {
    const covered = track.subjectIds
      .map((catalogSubjectId) => ({
        catalogSubjectId,
        materia: materiaForCatalogSubject(catalogSubjectId),
        catalogSubject: subjectById(catalogSubjectId),
      }))
      .filter(
        (
          entry,
        ): entry is {
          catalogSubjectId: string;
          materia: string;
          catalogSubject: NonNullable<ReturnType<typeof subjectById>>;
        } => entry.materia !== null && entry.catalogSubject !== null,
      )
      .map((entry) => ({
        ...entry,
        profileSubject: findExistingSubject(entry.catalogSubject, subjects),
      }))
      .filter((entry) => entry.profileSubject !== null);
    const targets = subjectTargets(covered.length);
    covered.forEach((entry, index) => {
      const subjectTarget = targets[index] ?? 0;
      const usableQuestions = questions.filter(
        (question) =>
          question.subjectId === entry.profileSubject!.id &&
          question.source === "imported" &&
          isPackOfficialProvider(question.aiProvider) &&
          !question.qualityFlaggedAt &&
          !attemptedIds.has(question.id),
      );
      const usableByDifficulty: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
      for (const question of usableQuestions) usableByDifficulty[question.difficulty] += 1;
      plans.push({
        profileSubjectId: entry.profileSubject!.id,
        catalogSubjectId: entry.catalogSubjectId,
        materia: entry.materia,
        usable: usableQuestions.length,
        usableByDifficulty,
        subjectTarget,
        deficit: Math.max(0, subjectTarget - usableQuestions.length),
      });
    });
  }
  return { questions, attemptedIds, listedIds, taggedIds, plans, packQuestions, packBytes };
}

/* Run control: single-flight + cancellation + listeners --------------- */

let activeRun: {
  token: ProfileToken;
  controller: AbortController;
  promise: Promise<OfflinePackRunResult>;
} | null = null;
const listeners = new Set<() => void>();
/**
 * Incremented by pause/clear so a run that started earlier can
 * never overwrite the student's pause when it finalizes (its
 * in-memory state predates the pause).
 */
let pauseEpoch = 0;

export function subscribeOfflinePack(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyPackChanged(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // A broken listener must never break the download.
    }
  }
}

// Profile switch: cancel the in-flight chunk before the generation
// bump; token asserts then guarantee no write lands in either profile.
registerProfileDrain(() => {
  activeRun?.controller.abort();
});

/** Pause/cancel the active run (persisted pause is separate). */
export function cancelOfflinePackRun(): void {
  activeRun?.controller.abort();
}

export function isOfflinePackRunning(): boolean {
  return activeRun !== null;
}

/**
 * Clear partition, complete (fix C, 2026-12-31): offline-pack-
 * owned rows plus untouched materialized official ref rows
 * (opening a past exam / Praticar fill saved them; they are not
 * pack-owned, so the old partition never cleared them and a
 * defective copy survived "Limpar banco local"). Touched rows
 * of both kinds are preserved.
 */
function combinedClearPartition(pack: PackContext, bank: BankView) {
  const owned = partitionPackClear({
    packQuestionIds: pack.state.packQuestionIds,
    questions: bank.questions,
    attemptedQuestionIds: bank.attemptedIds,
    listedQuestionIds: bank.listedIds,
    taggedQuestionIds: bank.taggedIds,
  });
  const materialized = partitionMaterializedClear({
    questions: bank.questions,
    attemptedQuestionIds: bank.attemptedIds,
    listedQuestionIds: bank.listedIds,
    taggedQuestionIds: bank.taggedIds,
    excludeIds: new Set(pack.state.packQuestionIds),
  });
  return {
    owned,
    clearableIds: [...owned.clearableIds, ...materialized.clearableIds],
    preservedIds: [...owned.preservedIds, ...materialized.preservedIds],
  };
}

/* Snapshot ------------------------------------------------------------- */

export async function loadOfflinePackSnapshot(): Promise<OfflinePackSnapshot | null> {
  const token = captureProfileToken();
  const pack = await loadContext(token).catch((error) => {
    logBestEffortFailure("offline_pack_snapshot_failed", error);
    return null;
  });
  if (!pack) return null;
  const [bank, network] = await Promise.all([loadBankView(pack), getPackNetworkState()]);
  const usable = usableTotal(bank.plans);
  const remaining = Math.max(0, OFFLINE_PACK_TARGET - usable);
  const observedPerQuestion =
    bank.packQuestions.length >= 20 ? bank.packBytes / bank.packQuestions.length : null;
  const estimate = estimatePackBytes(remaining, observedPerQuestion);
  const partition = combinedClearPartition(pack, bank);
  const running = activeRun !== null && isProfileTokenCurrent(activeRun.token);
  const status: OfflinePackStatus = running
    ? "downloading"
    : pack.state.paused
      ? "paused"
      : usable >= OFFLINE_PACK_TARGET
        ? "ready"
        : pack.state.status === "downloading"
          ? "pending"
          : pack.state.status;
  return {
    hasGoal: pack.trackId !== null,
    trackId: pack.trackId,
    status,
    paused: pack.state.paused,
    running,
    packCount: bank.packQuestions.length,
    usableCount: usable,
    target: OFFLINE_PACK_TARGET,
    lowWater: OFFLINE_PACK_LOW_WATER,
    packBytes: bank.packBytes,
    capBytes: OFFLINE_PACK_MAX_BYTES,
    capQuestions: OFFLINE_PACK_MAX_QUESTIONS,
    estimatedDownloadBytes: estimate.downloadBytes,
    estimatedStoredBytes: estimate.storedBytes,
    network,
    needsMobileConsent: !network.unmetered && network.networkType !== "none",
    clearableCount: partition.clearableIds.length,
    preservedCount: partition.preservedIds.length,
    clearableBytes: bank.questions
      .filter((question) => partition.clearableIds.includes(question.id))
      .reduce((sum, question) => sum + questionBytes(question), 0),
    lastCompletedAt: pack.state.lastCompletedAt,
    nextRetryAt: pack.state.nextRetryAt,
  };
}

/* Download run --------------------------------------------------------- */

export interface OfflinePackRunResult {
  started: boolean;
  reason: string;
  added: number;
}

/** Track -> manifest bancas whose official cadernos we extract. */
const EXTRACTION_BANCAS_BY_TRACK: Record<string, readonly string[]> = {
  "vestibulinho-etec": ["etec"],
  "vestibulinho-cotuca": ["cotuca"],
  "vestibulinho-cotil": ["cotil"],
  "vestibulinho-ifs": ["ifsp", "ifsc"],
  "vestibulinho-faetec": ["faetec"],
  // Pedro II / Colégio Militar / EPCAR: no verified exact official
  // PDF URLs yet (audit blockers) — similar pool only, no guessing.
};

function nextExtractionEntry(
  trackId: string | null,
  triedKeys: ReadonlySet<string>,
): VestibulinhoManifestEntry | null {
  const bancas = trackId ? EXTRACTION_BANCAS_BY_TRACK[trackId] : undefined;
  if (!bancas) return null;
  // Manifest order is newest-first per banca; for the IFs track the
  // IFSP entry sits after IFSC in the manifest, so scan per banca in
  // priority order instead of raw manifest order.
  for (const banca of bancas) {
    const entry = VESTIBULINHO_MANIFEST.find(
      (candidate) =>
        candidate.banca === banca &&
        !triedKeys.has(extractionEditionKey(candidate.banca, candidate.edition)),
    );
    if (entry) return entry;
  }
  return null;
}

/**
 * One vestibulinho extraction chunk: download ONE official caderno
 * edition (prova + gabarito) from the banca's allowlisted site,
 * dedup-check every candidate against the whole local bank BEFORE
 * saving (official wins over unofficial/own/AI copies), and save
 * the new ones grouped under their classified subject. Returns
 * null when no edition remains for this track. The edition is
 * recorded as tried only on a definitive outcome (extracted or
 * permanently blocked); a transient fetch failure leaves it for a
 * later run. Checked/present/new accounting is persisted for
 * diagnostics and logged.
 */
async function runExtractionChunk(
  pack: PackContext,
  bank: BankView,
  room: number,
  signal: AbortSignal,
  triedThisRun: Set<string>,
): Promise<{ added: number; attempted: boolean }> {
  const entry = nextExtractionEntry(
    pack.trackId,
    new Set([...pack.state.extractedEditionKeys, ...triedThisRun]),
  );
  if (!entry) return { added: 0, attempted: false };
  // A transient blocker (gabarito not published yet, fetch failure)
  // is retried on a LATER run, never looped inside this one.
  triedThisRun.add(extractionEditionKey(entry.banca, entry.edition));
  const existingBank = bank.questions.map((question) => ({
    prompt: question.prompt,
    type: question.type,
    payload: question.payload,
    source: question.source,
    aiProvider: question.aiProvider,
    banca: question.banca,
  }));
  const result = await extractOfficialEdition(entry, existingBank, { signal });
  assertProfileTokenCurrent(pack.ctx.token);
  const { report } = result;
  logBestEffortFailure(
    "offline_pack_extraction_report",
    new Error(
      `${report.banca} ${report.edition} checked=${report.checked} ` +
        `present=${report.alreadyPresent} new=${report.newlyExtractable} ` +
        `replaces=${report.replacesUnofficial} unclassified=${report.unclassified} blocker=${report.blocker ?? "none"}`,
    ),
  );
  const transient =
    report.blocker !== null &&
    (report.blocker.startsWith("fetch-") ||
      report.blocker.startsWith("http-") ||
      report.blocker.includes("official-pdf-http-") ||
      // Gabarito may be published after the caderno (COTUCA 2027
      // arquivo has no quadro yet): retry on a later run instead
      // of recording the edition as permanently tried.
      report.blocker === "combined-gabarito-not-found" ||
      report.blocker === "comentada-gabarito-not-found" ||
      report.blocker.startsWith("gabarito-incomplete-"));
  const key = extractionEditionKey(entry.banca, entry.edition);

  // Save grouped by classified subject. The banca-scoped classifier
  // labels ETEC/COTIL candidates inside the declared subject set, so
  // official questions are no longer discarded unclassified; any
  // residual unlabeled candidate (unknown banca) is skipped rather
  // than dumped under a wrong subject and counted in the report.
  const byPlan = new Map<string, typeof result.toSave>();
  const planFor = (materia: string | null) =>
    materia
      ? bank.plans.find((plan) =>
          materiasForCatalogSubject(plan.catalogSubjectId).includes(materia),
        )
      : undefined;
  let budget = room;
  for (const candidate of [...result.toSave, ...result.toReplace.map((r) => r.candidate)]) {
    if (budget <= 0) break;
    const plan = planFor(candidate.subjects?.[0] ?? null);
    if (!plan) continue;
    const list = byPlan.get(plan.profileSubjectId) ?? [];
    list.push(candidate);
    byPlan.set(plan.profileSubjectId, list);
    budget -= 1;
  }
  let added = 0;
  const createdIds: string[] = [];
  for (const [profileSubjectId, candidates] of byPlan) {
    assertProfileTokenCurrent(pack.ctx.token);
    const plan = bank.plans.find((entry2) => entry2.profileSubjectId === profileSubjectId)!;
    // Existing save path re-runs dedup (official replaces lower
    // tiers in place, preserving id/history).
    const created = await saveQuestionCandidatesReturning(candidates, {
      subjectId: plan.profileSubjectId,
      subjectName: plan.catalogSubjectId,
      topicId: null,
      topicName: null,
    });
    added += created.length;
    void prefetchPackImages(
      created.flatMap((q) => [
        q.prompt,
        q.explanation,
        ...(q.type === "multiple_choice" ? q.payload.options : []),
      ]),
    );
    createdIds.push(...created.map((question) => question.id));
  }
  pack.state = {
    ...pack.state,
    packQuestionIds: [...new Set([...pack.state.packQuestionIds, ...createdIds])],
    extractedEditionKeys: transient
      ? pack.state.extractedEditionKeys
      : [...new Set([...pack.state.extractedEditionKeys, key])],
    lastExtraction: {
      banca: report.banca,
      edition: report.edition,
      checked: report.checked,
      alreadyPresent: report.alreadyPresent,
      newlyExtractable: report.newlyExtractable,
      blocker: report.blocker,
      at: new Date().toISOString(),
    },
    chunkIndex: pack.state.chunkIndex + 1,
    status: "downloading",
  };
  await saveState(pack, pack.state);
  notifyPackChanged();
  return { added, attempted: true };
}

async function runPackDownload(
  token: ProfileToken,
  options: { manualConsent: boolean; controller: AbortController; epochAtStart: number },
): Promise<OfflinePackRunResult> {
  const pack = await loadContext(token);
  if (!pack) return { started: false, reason: "no-profile", added: 0 };
  let bank = await loadBankView(pack);
  const usable = usableTotal(bank.plans);
  const network = await getPackNetworkState();
  const gate = packGateDecision({
    hasGoal: pack.trackId !== null,
    paused: pack.state.paused,
    usable,
    networkType: network.networkType,
    isConnected: network.isConnected,
    manualConsent: options.manualConsent,
    nextRetryAt: pack.state.nextRetryAt,
    nowMs: Date.now(),
  });
  if (!options.manualConsent && pauseEpoch !== options.epochAtStart) {
    return { started: false, reason: "paused", added: 0 };
  }
  if (!gate.allowed) {
    // Persist the honest pending state so Praticar/Settings can say
    // "waiting for Wi-Fi" instead of silently doing nothing.
    if (gate.reason === "waiting-wifi" || gate.reason === "offline") {
      await saveState(pack, {
        ...pack.state,
        status: pack.state.paused ? "paused" : "pending",
      }).catch((error) => logBestEffortFailure("offline_pack_pending_save_failed", error));
      notifyPackChanged();
    }
    return { started: false, reason: gate.reason, added: 0 };
  }
  if (options.manualConsent) {
    // Explicit download-now: clear pause + exhaustion + backoff so
    // the student's tap always means "try now".
    pack.state = {
      ...pack.state,
      paused: false,
      exhaustedSubjectIds: [],
      consecutiveFailures: 0,
      nextRetryAt: null,
    };
  }
  await saveState(pack, {
    ...pack.state,
    status: "downloading",
    lastRunAt: new Date().toISOString(),
  });
  notifyPackChanged();

  const { epochAtStart } = options;
  const bancas = bancasForTrack(pack.trackId ?? "");
  const triedSubjectIds = new Set<string>();
  const extractionTriedThisRun = new Set<string>();
  const startedAt = Date.now();
  let added = 0;
  let stoppedReason = "target";

  try {
    for (;;) {
      if (
        options.controller.signal.aborted ||
        pauseEpoch !== epochAtStart ||
        !isProfileTokenCurrent(token)
      ) {
        stoppedReason = "cancelled";
        break;
      }
      // Goal changed mid-run: stop; the next run rebalances for
      // the new track instead of stocking the old one.
      const rawTrack = await pack.meta
        .get(`${META_KEYS.autoTrackPrefix}${pack.ctx.profileId}`)
        .catch(() => null);
      if ((parseAutoTrackState(rawTrack)?.trackId ?? null) !== pack.trackId) {
        stoppedReason = "goal-changed";
        break;
      }
      // Honest foreground-only: backgrounding stops between chunks;
      // persisted state resumes on the next foreground.
      if (AppState.currentState !== "active") {
        stoppedReason = "background";
        break;
      }
      if (Date.now() - startedAt > OFFLINE_PACK_RUN_BUDGET_MS) {
        stoppedReason = "budget";
        break;
      }
      bank = await loadBankView(pack);
      const currentUsable = usableTotal(bank.plans);
      if (currentUsable >= OFFLINE_PACK_TARGET) {
        stoppedReason = "target";
        break;
      }
      const room = packRoom({ packCount: bank.packQuestions.length, packBytes: bank.packBytes });
      if (room <= 0) {
        stoppedReason = "capped";
        break;
      }
      // Vestibulinho tracks first stock the institution's OWN
      // official cadernos (extraction), one edition per chunk;
      // the expanded-bank similar pool fills what remains.
      const extraction = await runExtractionChunk(
        pack,
        bank,
        room,
        options.controller.signal,
        extractionTriedThisRun,
      );
      if (extraction.attempted) {
        added += extraction.added;
        continue;
      }
      const plan = nextPackSubject(bank.plans, {
        exhaustedSubjectIds: new Set(pack.state.exhaustedSubjectIds),
        triedSubjectIds,
      });
      if (!plan) {
        stoppedReason = currentUsable >= OFFLINE_PACK_LOW_WATER ? "target" : "exhausted";
        break;
      }
      // Re-check the network before every chunk: leaving Wi-Fi
      // mid-run must not silently continue on mobile data.
      const chunkNetwork = await getPackNetworkState();
      const chunkGate = packGateDecision({
        hasGoal: true,
        paused: false,
        usable: currentUsable,
        networkType: chunkNetwork.networkType,
        isConnected: chunkNetwork.isConnected,
        manualConsent: options.manualConsent,
        nextRetryAt: null,
        nowMs: Date.now(),
      });
      if (!chunkGate.allowed) {
        stoppedReason = chunkGate.reason;
        break;
      }

      triedSubjectIds.add(plan.catalogSubjectId);
      const want = Math.min(plan.deficit, OFFLINE_PACK_TARGET - currentUsable, room);
      const requestCount = Math.min(OFFLINE_PACK_CHUNK_REQUEST, want + 15);
      const result = await searchQuestionsOnline(
        "expanded-bank",
        {
          count: requestCount,
          minCount: Math.min(requestCount, want + 5),
          bancas,
          materia: plan.materia,
          difficulty: mostWantedDifficulty(
            plan.usableByDifficulty,
            pack.trackId,
            plan.subjectTarget,
          ),
          formato: "multipla_escolha",
          seed: `offline-pack:${pack.trackId}:${plan.catalogSubjectId}:${pack.state.chunkIndex}`,
          excludeExternalIds: [...existingExternalIds(bank.questions)],
        },
        options.controller.signal,
        { totalTimeoutMs: CHUNK_TIMEOUT_MS },
      );
      assertProfileTokenCurrent(token);

      // Fresh dedup snapshot right before saving: a concurrent
      // Praticar fill may have banked some of these meanwhile.
      const freshBank = await loadBankView(pack);
      const fresh = dedupQuestions(
        result.candidates.filter(
          (candidate) =>
            candidate.providerId === "expanded-bank" && candidate.type === "multiple_choice",
        ),
        new Set(freshBank.questions.map((question) => normalizeSearchText(question.prompt))),
        requestCount,
        existingExternalIds(freshBank.questions),
      );
      const bancaCounts = new Map<string, number>();
      const codeByBancaName = new Map(
        EXPANDED_BANCAS.flatMap((banca) => [
          [banca.nome, banca.code] as const,
          [banca.code, banca.code] as const,
        ]),
      );
      for (const question of freshBank.questions) {
        if (question.subjectId === plan.profileSubjectId && question.banca) {
          const code = codeByBancaName.get(question.banca) ?? question.banca;
          bancaCounts.set(code, (bancaCounts.get(code) ?? 0) + 1);
        }
      }
      const selected = selectPackCandidates(fresh, {
        limit: want,
        trackId: pack.trackId,
        subjectTarget: plan.subjectTarget,
        currentByDifficulty: plan.usableByDifficulty,
        currentBancaCounts: bancaCounts,
        preferredBancas: bancas,
      });
      if (selected.length === 0) {
        // Pool gave nothing new for this subject: mark exhausted
        // for this cycle and move on (never loop on a thin pool).
        pack.state = {
          ...pack.state,
          exhaustedSubjectIds: [
            ...new Set([...pack.state.exhaustedSubjectIds, plan.catalogSubjectId]),
          ],
          chunkIndex: pack.state.chunkIndex + 1,
        };
        await saveState(pack, pack.state);
        notifyPackChanged();
        continue;
      }
      assertProfileTokenCurrent(token);
      const created = await saveQuestionCandidatesReturning(selected, {
        subjectId: plan.profileSubjectId,
        subjectName: plan.catalogSubjectId,
        topicId: null,
        topicName: null,
      });
      added += created.length;
      void prefetchPackImages(
        created.flatMap((q) => [
          q.prompt,
          q.explanation,
          ...(q.type === "multiple_choice" ? q.payload.options : []),
        ]),
      );
      pack.state = {
        ...pack.state,
        packQuestionIds: [...new Set([...pack.state.packQuestionIds, ...created.map((q) => q.id)])],
        chunkIndex: pack.state.chunkIndex + 1,
        consecutiveFailures: 0,
        nextRetryAt: null,
        lastErrorCode: null,
        status: "downloading",
      };
      await saveState(pack, pack.state);
      notifyPackChanged();
      // A productive chunk may be retried for the same subject in
      // this run (new seed offset); zero-yield already excluded it.
      triedSubjectIds.delete(plan.catalogSubjectId);
    }
  } catch (error) {
    if (isStaleProfileError(error) || options.controller.signal.aborted) {
      stoppedReason = "cancelled";
    } else {
      logBestEffortFailure("offline_pack_chunk_failed", error);
      const failures = pack.state.consecutiveFailures + 1;
      await saveState(pack, {
        ...pack.state,
        status: "error",
        consecutiveFailures: failures,
        nextRetryAt: new Date(Date.now() + packRetryDelayMs(failures)).toISOString(),
        lastErrorCode:
          typeof error === "object" && error !== null && "code" in error
            ? String((error as { code: unknown }).code)
            : "unknown",
      }).catch((saveError) => logBestEffortFailure("offline_pack_error_save_failed", saveError));
      notifyPackChanged();
      return { started: true, reason: "error", added };
    }
  }

  // Final status from the bank as it stands now.
  try {
    const finalBank = await loadBankView(pack);
    const finalUsable = usableTotal(finalBank.plans);
    const pausedExternally = pauseEpoch !== epochAtStart;
    const status: OfflinePackStatus = pausedExternally
      ? "paused"
      : stoppedReason === "capped"
        ? "capped"
        : stoppedReason === "exhausted"
          ? "exhausted"
          : finalUsable >= OFFLINE_PACK_TARGET || stoppedReason === "target"
            ? "ready"
            : pack.state.paused
              ? "paused"
              : "pending";
    await saveState(pack, {
      ...pack.state,
      paused: pausedExternally ? true : pack.state.paused,
      status,
      lastCompletedAt: status === "ready" ? new Date().toISOString() : pack.state.lastCompletedAt,
    });
  } catch (error) {
    if (!isStaleProfileError(error)) {
      logBestEffortFailure("offline_pack_finalize_failed", error);
    }
  }
  notifyPackChanged();
  return { started: true, reason: stoppedReason, added };
}

function startRun(options: { manualConsent: boolean }): Promise<OfflinePackRunResult> {
  if (activeRun) {
    return activeRun.promise.then(() => ({ started: false, reason: "already-running", added: 0 }));
  }
  const token = captureProfileToken();
  const controller = new AbortController();
  const promise = runPackDownload(token, { ...options, controller, epochAtStart: pauseEpoch })
    .catch((error): OfflinePackRunResult => {
      if (!isStaleProfileError(error)) {
        logBestEffortFailure("offline_pack_run_failed", error);
      }
      return { started: false, reason: "error", added: 0 };
    })
    .finally(() => {
      if (activeRun?.controller === controller) activeRun = null;
      notifyPackChanged();
    });
  activeRun = { token, controller, promise };
  return promise;
}

/**
 * Automatic top-up entry point (app foreground, goal choice,
 * Praticar/Settings mount). Cheap when there is nothing to do:
 * no goal / paused / ready above low water / backoff / cellular
 * all return without spending data.
 */
export async function maybeAutoTopUpOfflinePack(): Promise<OfflinePackRunResult> {
  if (activeRun) return { started: false, reason: "already-running", added: 0 };
  const token = captureProfileToken();
  const pack = await loadContext(token).catch(() => null);
  if (!pack) return { started: false, reason: "no-profile", added: 0 };
  const bank = await loadBankView(pack);
  const usable = usableTotal(bank.plans);
  if (
    !shouldAutoTopUp({
      usable,
      status: pack.state.status,
      paused: pack.state.paused,
      hasGoal: pack.trackId !== null,
    })
  ) {
    return { started: false, reason: "not-needed", added: 0 };
  }
  return startRun({ manualConsent: false });
}

/**
 * Explicit download-now (student tapped, size estimate shown and
 * confirmed by the UI when on mobile data). Clears pause/backoff/
 * exhaustion; still foreground-chunked and profile-guarded.
 */
export async function downloadOfflinePackNow(): Promise<OfflinePackRunResult> {
  return startRun({ manualConsent: true });
}

/** Persist pause and stop the active run between chunks. */
export async function pauseOfflinePack(): Promise<void> {
  pauseEpoch += 1;
  cancelOfflinePackRun();
  const token = captureProfileToken();
  const pack = await loadContext(token);
  if (!pack) return;
  await saveState(pack, { ...pack.state, paused: true, status: "paused" });
  notifyPackChanged();
}

/** Resume automatic behavior and try a top-up right away. */
export async function resumeOfflinePack(): Promise<OfflinePackRunResult> {
  const token = captureProfileToken();
  const pack = await loadContext(token);
  if (!pack) return { started: false, reason: "no-profile", added: 0 };
  await saveState(pack, { ...pack.state, paused: false, status: "pending" });
  notifyPackChanged();
  return maybeAutoTopUpOfflinePack();
}

export interface OfflinePackClearResult {
  removed: number;
  preserved: number;
}

/**
 * Clear the pack: deletes only pack-downloaded untouched questions
 * (see partitionPackClear), preserves everything the student
 * touched, and leaves the pack paused so clearing is respected
 * until the student explicitly downloads again.
 */
export async function clearOfflinePack(): Promise<OfflinePackClearResult> {
  pauseEpoch += 1;
  cancelOfflinePackRun();
  if (activeRun) await activeRun.promise.catch(() => undefined);
  const token = captureProfileToken();
  const pack = await loadContext(token);
  if (!pack) return { removed: 0, preserved: 0 };
  const bank = await loadBankView(pack);
  const partition = combinedClearPartition(pack, bank);
  const repo = new QuestionRepository(pack.ctx.driver);
  const now = new Date().toISOString();
  let removed = 0;
  for (const id of partition.clearableIds) {
    assertProfileTokenCurrent(token);
    await repo.softDelete(id, now);
    removed += 1;
  }
  await saveState(pack, {
    ...pack.state,
    // Preserved pack-owned questions stay recorded as pack-owned
    // (still counted, still protected); deleted/missing ids drop
    // out. Materialized preserved rows were never pack-owned.
    packQuestionIds: partition.owned.preservedIds,
    paused: true,
    status: "paused",
    exhaustedSubjectIds: [],
  });
  notifyPackChanged();
  return { removed, preserved: partition.preservedIds.length };
}
