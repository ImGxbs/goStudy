/**
 * Persistent question exposure registry — repetition fix part C
 * (Gabriel, 2026-12-25).
 *
 * Attempts only remember questions the student ANSWERED, under the
 * local row id. A question that was shown in a session and abandoned
 * (or drawn on another device, or banked twice under different ids)
 * looked brand-new to the next draw, so sessions kept repeating.
 * This registry remembers every question SHOWN, keyed by identities
 * that survive materialization, export/import and re-banking:
 *
 * - `e:<externalId>` — the bank identity: seed candidates carry it
 *   directly, virtual seed questions as `seed:<externalId>` ids, and
 *   materialized rows in the `ref:<externalId>` provenance line.
 * - `s:<hash>` — a strong hash of the normalized stem
 *   (normalizeQuestionStem, the same identity simulado dedup uses),
 *   so the same question banked as an own/manual/AI copy still
 *   matches. The stem text itself is never stored.
 *
 * A question is recorded under BOTH keys when both are known and
 * looked up by either, so a copy that only shares one identity with
 * the original still counts as exposed.
 *
 * Storage (question-exposure-service.ts): one portable per-profile
 * preference (`questionExposureState`, travels in .studyprofile,
 * last-writer-wins per key on import) mirrored device-locally in
 * schema_meta per profile so an older-backup import cannot roll the
 * registry back. No DB migration, no format-version change: older
 * files simply lack the key and the registry starts empty.
 *
 * The state is capped and pruned (oldest last-seen first, entries
 * unseen for a year dropped) so the preference stays small however
 * much the student practices. Pure module: no Expo/SQLite/React.
 */
import { normalizeQuestionStem } from "@study-platform/core";

/** Stored shape: entries map exposure key -> [count, lastSeenAtMs]. */
export interface QuestionExposureState {
  v: 1;
  entries: Record<string, [number, number]>;
}

export interface QuestionExposure {
  /** How many times the question was shown (recorded sessions). */
  count: number;
  /** Epoch ms of the most recent recorded showing. */
  lastSeenAt: number;
}

/**
 * Hard cap on stored keys. Each question uses at most 2 keys, so
 * this remembers roughly the last 2,000 shown questions (~240 KB of
 * JSON worst case in the preference/export) — far beyond any single
 * session or simulado, bounded however long the app is used.
 */
export const MAX_EXPOSURE_ENTRIES = 4_000;

/** Unseen for this long, a question counts as fresh again. */
export const EXPOSURE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

const MAX_KEY_LENGTH = 240;
const MAX_EXTERNAL_ID_LENGTH = 200;
const MAX_COUNT = 100_000;
/** Stems shorter than this are too generic to key on ("2 + 2 = ?"). */
const MIN_STEM_KEY_LENGTH = 8;

export function emptyExposureState(): QuestionExposureState {
  return { v: 1, entries: {} };
}

/* Identity keys ----------------------------------------------------- */

/**
 * cyrb53-style double hash of an already-normalized stem. Same
 * algorithm/format as practice-logic's stemExposureHash (part A),
 * so stem entries convert 1:1 between the device-local registry
 * and this portable one. A collision can only deprioritize a fresh
 * question into the oldest-first refill, never exclude it.
 */
export function stemExposureHash(stemKey: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < stemKey.length; i++) {
    const ch = stemKey.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}.${(h1 >>> 0).toString(36)}`;
}

export function exposureKeyForExternalId(externalId: string): string | null {
  const trimmed = externalId.trim();
  if (!trimmed || trimmed.length > MAX_EXTERNAL_ID_LENGTH) return null;
  return `e:${trimmed}`;
}

/** Stem identity key, or null when the stem is too short/generic. */
export function exposureKeyForPrompt(prompt: string): string | null {
  const stem = normalizeQuestionStem(prompt ?? "");
  if (stem.length < MIN_STEM_KEY_LENGTH) return null;
  return `s:${stemExposureHash(stem)}`;
}

/**
 * Anything that can identify a question: a saved/virtual Question
 * (id + prompt + explanation provenance), a seed candidate
 * (externalId + prompt), or a pool entry (id + prompt).
 */
export interface ExposableQuestion {
  id?: string | null;
  externalId?: string | null;
  prompt?: string | null;
  explanation?: string | null;
}

const REF_LINE = /^ref:(.+)$/m;

/** All exposure keys a question answers to (external id and/or stem). */
export function exposureKeysForQuestion(question: ExposableQuestion): string[] {
  const keys = new Set<string>();
  const externalIds: (string | null | undefined)[] = [question.externalId];
  if (question.id?.startsWith("seed:")) externalIds.push(question.id.slice("seed:".length));
  const ref = question.explanation?.match(REF_LINE)?.[1];
  if (ref) externalIds.push(ref);
  for (const externalId of externalIds) {
    if (!externalId) continue;
    const key = exposureKeyForExternalId(externalId);
    if (key) keys.add(key);
  }
  if (question.prompt) {
    const stemKey = exposureKeyForPrompt(question.prompt);
    if (stemKey) keys.add(stemKey);
  }
  return [...keys];
}

/* Parse / prune ----------------------------------------------------- */

function isValidKey(key: string): boolean {
  return key.length >= 3 && key.length <= MAX_KEY_LENGTH && key[1] === ":";
}

/**
 * Defensive parse of a stored/imported value (preference JSON, meta
 * JSON string, or anything else). Invalid entries are dropped, never
 * fabricated; future timestamps (wrong device clock) clamp to now
 * when `nowMs` is given; the result is pruned to the cap so a
 * hostile or bloated import cannot grow the registry unbounded.
 */
export function parseQuestionExposureState(value: unknown, nowMs?: number): QuestionExposureState {
  let raw: unknown = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return emptyExposureState();
    }
  }
  if (!raw || typeof raw !== "object") return emptyExposureState();
  const entriesRaw = (raw as { entries?: unknown }).entries;
  if (!entriesRaw || typeof entriesRaw !== "object" || Array.isArray(entriesRaw)) {
    return emptyExposureState();
  }
  const entries: Record<string, [number, number]> = {};
  for (const [key, tuple] of Object.entries(entriesRaw as Record<string, unknown>)) {
    if (!isValidKey(key) || !Array.isArray(tuple) || tuple.length < 2) continue;
    const [count, lastSeenAt] = tuple as [unknown, unknown];
    if (typeof count !== "number" || !Number.isFinite(count) || count < 1) continue;
    if (typeof lastSeenAt !== "number" || !Number.isFinite(lastSeenAt) || lastSeenAt <= 0) {
      continue;
    }
    entries[key] = [
      Math.min(MAX_COUNT, Math.floor(count)),
      nowMs !== undefined && lastSeenAt > nowMs ? nowMs : Math.floor(lastSeenAt),
    ];
  }
  return pruneExposureState({ v: 1, entries }, nowMs);
}

/**
 * Drop entries unseen for over a year (when `nowMs` is given) and
 * cap the registry, oldest last-seen first (lower count breaks
 * ties: a question seen once long ago is fresher than one seen
 * many times at the same moment). Input is not mutated.
 */
export function pruneExposureState(
  state: QuestionExposureState,
  nowMs?: number,
  maxEntries: number = MAX_EXPOSURE_ENTRIES,
): QuestionExposureState {
  let pairs = Object.entries(state.entries);
  if (nowMs !== undefined) {
    const cutoff = nowMs - EXPOSURE_MAX_AGE_MS;
    pairs = pairs.filter(([, [, lastSeenAt]]) => lastSeenAt >= cutoff);
  }
  if (pairs.length > maxEntries) {
    pairs.sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]);
    pairs = pairs.slice(0, Math.max(0, maxEntries));
  }
  return { v: 1, entries: Object.fromEntries(pairs) };
}

/* Record / merge ---------------------------------------------------- */

/**
 * Record one showing of each given key at `nowMs`. Duplicate keys in
 * the batch count once (a session listing a question twice is still
 * one showing). Returns a new pruned state; input untouched.
 */
export function recordExposureKeys(
  state: QuestionExposureState,
  keys: Iterable<string>,
  nowMs: number,
): QuestionExposureState {
  const entries = { ...state.entries };
  for (const key of new Set(keys)) {
    if (!isValidKey(key)) continue;
    const previous = entries[key];
    entries[key] = [
      Math.min(MAX_COUNT, (previous?.[0] ?? 0) + 1),
      Math.max(previous?.[1] ?? 0, nowMs),
    ];
  }
  return pruneExposureState({ v: 1, entries }, nowMs);
}

/**
 * Record one showing of each question (all of its identity keys).
 * Call when a session is actually presented to the student — not
 * when candidates are merely drawn and discarded.
 */
export function recordQuestionExposures(
  state: QuestionExposureState,
  questions: Iterable<ExposableQuestion>,
  nowMs: number,
): QuestionExposureState {
  const keys: string[] = [];
  for (const question of questions) keys.push(...exposureKeysForQuestion(question));
  return recordExposureKeys(state, keys, nowMs);
}

/**
 * Union of two registries (portable preference + device mirror, or
 * two devices): per key the higher count and the later last-seen
 * win, so merging can never un-see a question. Result is pruned.
 */
export function mergeExposureStates(
  a: QuestionExposureState,
  b: QuestionExposureState,
  nowMs?: number,
): QuestionExposureState {
  const entries: Record<string, [number, number]> = { ...a.entries };
  for (const [key, [count, lastSeenAt]] of Object.entries(b.entries)) {
    const previous = entries[key];
    entries[key] = previous
      ? [Math.max(previous[0], count), Math.max(previous[1], lastSeenAt)]
      : [count, lastSeenAt];
  }
  return pruneExposureState({ v: 1, entries }, nowMs);
}

/* Lookup (draw integration) ----------------------------------------- */

/** Exposure of one question by any of its keys, or null if fresh. */
export function exposureForQuestion(
  state: QuestionExposureState,
  question: ExposableQuestion,
): QuestionExposure | null {
  let result: QuestionExposure | null = null;
  for (const key of exposureKeysForQuestion(question)) {
    const entry = state.entries[key];
    if (!entry) continue;
    result = result
      ? {
          count: Math.max(result.count, entry[0]),
          lastSeenAt: Math.max(result.lastSeenAt, entry[1]),
        }
      : { count: entry[0], lastSeenAt: entry[1] };
  }
  return result;
}

export function isQuestionExposed(
  state: QuestionExposureState,
  question: ExposableQuestion,
): boolean {
  return exposureForQuestion(state, question) !== null;
}

/** Every recorded key — check candidates via exposureKeysForQuestion. */
export function seenExposureKeys(state: QuestionExposureState): ReadonlySet<string> {
  return new Set(Object.keys(state.entries));
}

/** key -> last shown epoch ms (oldest-first refill ordering). */
export function lastSeenAtByExposureKey(state: QuestionExposureState): ReadonlyMap<string, number> {
  return new Map(Object.entries(state.entries).map(([key, [, lastSeenAt]]) => [key, lastSeenAt]));
}

/** key -> times shown (least-shown-first ordering). */
export function exposureCountByKey(state: QuestionExposureState): ReadonlyMap<string, number> {
  return new Map(Object.entries(state.entries).map(([key, [count]]) => [key, count]));
}

/**
 * Split a pool into never-shown vs already-shown, order preserved
 * within each side — fresh questions draw first, exposed ones only
 * refill (oldest last-seen first via lastSeenAtByExposureKey).
 */
export function partitionByExposure<T extends ExposableQuestion>(
  state: QuestionExposureState,
  questions: readonly T[],
): { fresh: T[]; exposed: T[] } {
  const fresh: T[] = [];
  const exposed: T[] = [];
  for (const question of questions) {
    (isQuestionExposed(state, question) ? exposed : fresh).push(question);
  }
  return { fresh, exposed };
}

/* Interop with the device-local registry (part A) ------------------- */

/**
 * Structural shape of practice-logic's QuestionExposureRegistry
 * (device-local schema_meta, keyed by local question id + stem
 * hash, last-seen only). Declared structurally so this module does
 * not import the draw logic.
 */
export interface DeviceExposureRegistry {
  version: 1;
  byQuestionId: Record<string, number>;
  byStemHash: Record<string, number>;
}

/**
 * Portable state -> device registry, so draw code consuming part
 * A's shape also sees exposures recorded on other devices / before
 * an export-import round trip. External ids become virtual seed
 * ids (`seed:<externalId>`); counts are dropped (last-seen only).
 */
export function deviceRegistryFromExposureState(
  state: QuestionExposureState,
): DeviceExposureRegistry {
  const byQuestionId: Record<string, number> = {};
  const byStemHash: Record<string, number> = {};
  for (const [key, [, lastSeenAt]] of Object.entries(state.entries)) {
    if (key.startsWith("e:")) byQuestionId[`seed:${key.slice(2)}`] = lastSeenAt;
    else if (key.startsWith("s:")) byStemHash[key.slice(2)] = lastSeenAt;
  }
  return { version: 1, byQuestionId, byStemHash };
}

/**
 * Device registry -> portable state, so exposures recorded by part
 * A on this device can be promoted into the portable preference.
 * Virtual seed ids become external-id keys and stem hashes carry
 * over; bare local row ids are dropped (meaningless on another
 * device — their stem entry, recorded alongside, still travels).
 * Counts start at 1: part A only stored last-seen.
 */
export function exposureStateFromDeviceRegistry(
  registry: DeviceExposureRegistry,
  nowMs?: number,
): QuestionExposureState {
  const entries: Record<string, [number, number]> = {};
  const put = (key: string, lastSeenAt: number) => {
    if (!Number.isFinite(lastSeenAt) || lastSeenAt <= 0) return;
    const previous = entries[key];
    entries[key] = [1, Math.max(previous?.[1] ?? 0, Math.floor(lastSeenAt))];
  };
  for (const [id, lastSeenAt] of Object.entries(registry.byQuestionId ?? {})) {
    if (id.startsWith("seed:")) {
      const key = exposureKeyForExternalId(id.slice("seed:".length));
      if (key) put(key, lastSeenAt);
    }
  }
  for (const [hash, lastSeenAt] of Object.entries(registry.byStemHash ?? {})) {
    if (hash) put(`s:${hash}`, lastSeenAt);
  }
  return pruneExposureState({ v: 1, entries }, nowMs);
}
