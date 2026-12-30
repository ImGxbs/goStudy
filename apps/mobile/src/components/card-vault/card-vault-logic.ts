/**
 * Anki e cloze C · Cofre dos cartões (Gabriel chose sketch C,
 * pure, 2026-12-29): state first — real total/due/cloze counts
 * and the biggest decks by subject — with import/export/cloze
 * as the bridge tiles. This module is the pure counting layer;
 * the import/export/cloze engine (src/anki, slice7) is untouched.
 *
 * Anti-hub rule (the sketch's known risk): the vault only
 * guards and moves cards. Reviewing lives in Flashcards; every
 * count here either opens the scoped review or a bridge sheet,
 * never a second library.
 */
import type { Flashcard, Subject } from "@study-platform/core";

import { makeClozeFront, parseCloze } from "../../product/slice7-logic";

/** Deck rows shown before the overflow row into Flashcards. */
export const VAULT_DECK_LIMIT = 4;

export interface VaultDeck {
  subjectId: string;
  subjectName: string;
  total: number;
  due: number;
  cloze: number;
}

export interface VaultSummary {
  total: number;
  due: number;
  cloze: number;
  /** Subjects that actually hold cards, biggest deck first. */
  decks: VaultDeck[];
  /** Decks past VAULT_DECK_LIMIT (0 when everything fits). */
  hiddenDecks: number;
  hiddenCards: number;
}

type VaultCard = Pick<Flashcard, "subjectId" | "front" | "dueAt" | "deletedAt">;
type VaultSubject = Pick<Subject, "id" | "name">;

/**
 * Real counts from the device data, nothing invented: deleted
 * cards never count, due is `dueAt <= now` (the same rule the
 * review queue uses), cloze is a parseable `{{c1::…}}` front.
 * Cards whose subject vanished still count in the totals but
 * get no deck row (there is no scoped destination to open).
 */
export function vaultSummary(
  cards: readonly VaultCard[],
  subjects: readonly VaultSubject[],
  nowIso: string,
): VaultSummary {
  const alive = cards.filter((card) => card.deletedAt === null);
  const bySubject = new Map<string, VaultDeck>();
  for (const subject of subjects) {
    bySubject.set(subject.id, {
      subjectId: subject.id,
      subjectName: subject.name,
      total: 0,
      due: 0,
      cloze: 0,
    });
  }
  let due = 0;
  let cloze = 0;
  for (const card of alive) {
    const isDue = card.dueAt <= nowIso;
    const isCloze = parseCloze(card.front) !== null;
    if (isDue) due += 1;
    if (isCloze) cloze += 1;
    const deck = bySubject.get(card.subjectId);
    if (!deck) continue;
    deck.total += 1;
    if (isDue) deck.due += 1;
    if (isCloze) deck.cloze += 1;
  }
  const decks = [...bySubject.values()]
    .filter((deck) => deck.total > 0)
    .sort(
      (a, b) => b.total - a.total || b.due - a.due || a.subjectName.localeCompare(b.subjectName),
    );
  const hidden = decks.slice(VAULT_DECK_LIMIT);
  return {
    total: alive.length,
    due,
    cloze,
    decks,
    hiddenDecks: hidden.length,
    hiddenCards: hidden.reduce((sum, deck) => sum + deck.total, 0),
  };
}

export type VaultScreenKind = "firstTime" | "ready";

/** Empty vault is its own useful face, never a wall of zeros. */
export function vaultScreenKind(totalCards: number): VaultScreenKind {
  return totalCards === 0 ? "firstTime" : "ready";
}

/**
 * The app picks the subject for .txt/.csv import and cloze
 * creation (the .apkg maps decks by itself): the biggest deck
 * the user already keeps, else the first subject. The sheet
 * shows the pick and lets it change — choosing is never the
 * door. Null only when there are no subjects at all.
 */
export function vaultDefaultSubjectId(
  summary: VaultSummary,
  subjects: readonly VaultSubject[],
): string | null {
  return summary.decks[0]?.subjectId ?? subjects[0]?.id ?? null;
}

/** Due cards in one scope (null = whole vault), for result CTAs. */
export function vaultDueInScope(
  cards: readonly VaultCard[],
  subjectId: string | null,
  nowIso: string,
): number {
  return cards.filter(
    (card) =>
      card.deletedAt === null &&
      card.dueAt <= nowIso &&
      (subjectId === null || card.subjectId === subjectId),
  ).length;
}

export interface ClozeDraft {
  /** Blanked preview — the term itself never renders here. */
  preview: string | null;
  /** Sentence and term both typed, but the term is not in it. */
  termMissing: boolean;
  ready: boolean;
}

/**
 * Live cloze check while typing, so the "term not in the
 * sentence" error is visible before the create tap (the old
 * form only said it after). The preview is the blanked front
 * exactly as review will show it pre-attempt.
 */
export function clozeDraft(sentence: string, term: string): ClozeDraft {
  const front = makeClozeFront(sentence, term);
  const preview = front ? (parseCloze(front)?.blankedText ?? null) : null;
  return {
    preview,
    termMissing: sentence.trim().length > 0 && term.trim().length > 0 && front === null,
    ready: front !== null,
  };
}
