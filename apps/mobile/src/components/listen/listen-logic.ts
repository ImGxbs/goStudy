/**
 * Ouvir revisão A · Player pronto (Gabriel chose A, 2026-12-29) —
 * pure derivations for the listening player: queue composition and
 * honest duration estimate, short hero preview (never the answer),
 * next-up rows without spoiler, errors-only filter, deterministic
 * shuffle, continue-where-you-left-off pointer, and which pinned
 * bar the moment owns.
 *
 * Standing rules baked in here:
 * - a flashcard back / error correction only ever rides
 *   `revealText`; previews and next-up rows are built from the
 *   prompt side only, so nothing here can leak an answer;
 * - counts are real (derived from the composed queue) and the
 *   duration is an estimate from text length ÷ rate — the UI
 *   always labels it with "~", never as a promise;
 * - zero is never praised: composition lines simply omit kinds
 *   with no items.
 */
import type { ListenItem, ListenItemKind } from "../../product/slice7-logic";

export type ListenPhase = "idle" | "playing" | "paused" | "waitingReveal" | "done" | "unavailable";

/* ------------------------------------------------------------------ */
/* Composition + duration estimate                                     */
/* ------------------------------------------------------------------ */

export interface ListenComposition {
  total: number;
  summaries: number;
  errors: number;
  flashcards: number;
}

export function listenComposition(queue: readonly ListenItem[]): ListenComposition {
  const composition: ListenComposition = {
    total: queue.length,
    summaries: 0,
    errors: 0,
    flashcards: 0,
  };
  for (const item of queue) {
    if (item.kind === "summary") composition.summaries += 1;
    else if (item.kind === "error") composition.errors += 1;
    else composition.flashcards += 1;
  }
  return composition;
}

/**
 * Rough spoken characters per minute at rate 1.0 for the device
 * voice (~150 wpm × ~5.5 chars/word). Deliberately a round,
 * conservative figure: the UI shows "~X min" (estimate), and the
 * real clock depends on the voice, pauses and reveals.
 */
export const SPOKEN_CHARS_PER_MINUTE = 800;

/** Estimated minutes to hear the whole queue (prompt + reveal). */
export function estimatedListenMinutes(queue: readonly ListenItem[], rate: number): number {
  const chars = queue.reduce(
    (sum, item) => sum + item.promptText.length + (item.revealText?.length ?? 0),
    0,
  );
  if (chars === 0) return 0;
  const safeRate = rate > 0 ? rate : 1;
  return Math.max(1, Math.round(chars / (SPOKEN_CHARS_PER_MINUTE * safeRate)));
}

/* ------------------------------------------------------------------ */
/* Hero preview — short reading, never a wall, never the answer        */
/* ------------------------------------------------------------------ */

export const HERO_PREVIEW_MAX_CHARS = 180;

/**
 * Short prompt-side preview for the hero. Summaries show their
 * opening (the body is the student's own text, no answer at
 * stake); errors/flashcards show the question/front only — the
 * correction/back lives in `revealText` and is never read here.
 */
export function heroPreviewText(item: ListenItem): string {
  let text = item.promptText.replace(/\s+/g, " ").trim();
  // Summary prompt opens with its spoken title ("Resumo: X. …");
  // the hero already titles it, so preview the body opening.
  if (item.kind === "summary") {
    const dot = text.indexOf(". ");
    if (dot > 0 && dot < 120) text = text.slice(dot + 2);
  }
  if (text.length <= HERO_PREVIEW_MAX_CHARS) return text;
  const cut = text.slice(0, HERO_PREVIEW_MAX_CHARS);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Whether this item holds an answer back for the reveal tap. */
export function itemWaitsReveal(item: ListenItem | null): boolean {
  return Boolean(item?.revealText);
}

/* ------------------------------------------------------------------ */
/* Next up — kind + subject only, never a spoiler                      */
/* ------------------------------------------------------------------ */

export interface ListenNextUp {
  /** Index in the (possibly filtered) queue, for the tap-to-jump. */
  index: number;
  id: string;
  kind: ListenItemKind;
  /** Type + subject label ("Erro de Física"); summary = its title. */
  title: string;
}

export function nextUpItems(
  queue: readonly ListenItem[],
  index: number,
  count = 2,
): ListenNextUp[] {
  return queue.slice(index + 1, index + 1 + count).map((item, offset) => ({
    index: index + 1 + offset,
    id: item.id,
    kind: item.kind,
    title: item.title,
  }));
}

/* ------------------------------------------------------------------ */
/* Queue shaping: Só erros + Embaralhar                                */
/* ------------------------------------------------------------------ */

export function errorsOnlyQueue(queue: readonly ListenItem[]): ListenItem[] {
  return queue.filter((item) => item.kind === "error");
}

/** Small deterministic PRNG so shuffle is testable and stable. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shuffle the queue keeping the current item first (the student
 * never loses the item in their ears); everything after it is
 * reordered. A fresh seed per tap gives a fresh order.
 */
export function shuffleQueueKeepingCurrent(
  queue: readonly ListenItem[],
  index: number,
  seed: number,
): ListenItem[] {
  const current = queue[index];
  if (!current || queue.length < 3) return [...queue];
  const rest = queue.filter((_, at) => at !== index);
  const random = mulberry32(seed);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const a = rest[i] as ListenItem;
    rest[i] = rest[j] as ListenItem;
    rest[j] = a;
  }
  return [current, ...rest];
}

/* ------------------------------------------------------------------ */
/* Continue where you left off                                         */
/* ------------------------------------------------------------------ */

/**
 * Device-local pointer (schema_meta per profile, never exported):
 * the queue item the student stopped on, plus the ids already
 * heard in that run. Stopping/leaving never zeroes the place;
 * finishing clears it. Heard ids only mark progress — hearing an
 * item never changes scheduling or removes an error (that stays
 * governed by real attempts; see composeListenQueue).
 */
export interface ListenProgress {
  itemId: string;
  heardIds: string[];
}

const MAX_HEARD_IDS = 60;

export function parseListenProgress(raw: string | null | undefined): ListenProgress | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.itemId !== "string" || record.itemId.length === 0) return null;
    const heardIds = Array.isArray(record.heardIds)
      ? record.heardIds.filter((id): id is string => typeof id === "string").slice(-MAX_HEARD_IDS)
      : [];
    return { itemId: record.itemId, heardIds };
  } catch {
    return null;
  }
}

export function serializeListenProgress(progress: ListenProgress | null): string {
  return progress ? JSON.stringify(progress) : "";
}

/**
 * Where a returning student resumes: the saved item's index in
 * today's queue, or 0 when it left the queue (card reviewed,
 * error mastered, summary deleted) — never a stale position.
 */
export function resumeIndex(queue: readonly ListenItem[], progress: ListenProgress | null): number {
  if (!progress) return 0;
  const at = queue.findIndex((item) => item.id === progress.itemId);
  return at >= 0 ? at : 0;
}

/** Mark an item heard (deduped, capped, order preserved). */
export function markHeard(progress: ListenProgress, itemId: string): ListenProgress {
  if (progress.heardIds.includes(itemId)) return progress;
  return {
    ...progress,
    heardIds: [...progress.heardIds, itemId].slice(-MAX_HEARD_IDS),
  };
}

/* ------------------------------------------------------------------ */
/* Pinned bar: the action of the moment                                */
/* ------------------------------------------------------------------ */

/**
 * Which pinned bar owns the space above the island:
 * - "reveal": a card/error waits — think first, reveal on tap;
 * - "transport": playing/paused a summary (or a revealed answer)
 *   — pause/resume + speed within thumb reach;
 * - "play": idle with a place saved — continue from there;
 * - "again": queue finished — hear it again from the top;
 * - null: nothing to pin (empty/loading/unavailable).
 */
export type ListenBarKind = "reveal" | "transport" | "play" | "again" | null;

export function listenBarKind(input: {
  phase: ListenPhase;
  hasQueue: boolean;
  /** Idle at a saved place beyond the first item. */
  resumedPlace: boolean;
}): ListenBarKind {
  if (!input.hasQueue) return null;
  switch (input.phase) {
    case "waitingReveal":
      return "reveal";
    case "playing":
    case "paused":
      return "transport";
    case "done":
      return "again";
    case "idle":
      return input.resumedPlace ? "play" : null;
    default:
      return null;
  }
}
