/**
 * Redação A+B (Gabriel, 2026-12-29) pure surface logic: the
 * contextual hero (open draft beats the last correction, which
 * beats first-time), the C1–C5 leverage (weakest competency is
 * the next action, never just a number), theme draw, suggested
 * repertório for the current theme, evolution, attempt-first
 * rewrite gating and the pinned-bar state. No React/Expo/SQLite
 * imports, so every rule is unit-testable. The correction engine
 * (ai-tools-service), theme bank and pre-checks stay untouched.
 */
import type { EssayCompetencyId, EssaySubmission } from "@study-platform/core";

import type { EssayTheme, RepertorioCard } from "../../content/slice6-logic";
import { essayReadyToCorrect } from "../../refinement/ai-tools-logic";

/* Contextual hero -------------------------------------------------------- */

export type EssayHeroKind = "draft" | "correction" | "first";

/**
 * A with B's contextual hero: an open draft always owns the hero
 * (Continuar is never lost); without a draft, the last correction
 * with its leverage becomes the hero; with neither, first-time
 * gets a drawn theme and a useful promise — never a wall of zeros.
 */
export function essayHeroKind(input: {
  draftText: string;
  latestCorrected: EssaySubmission | null;
}): EssayHeroKind {
  if (input.draftText.trim().length > 0) return "draft";
  if (input.latestCorrected?.correction) return "correction";
  return "first";
}

/** Newest corrected essay in history (history arrives newest-first,
 * but never trust the order for the hero). */
export function latestCorrectedEssay(history: readonly EssaySubmission[]): EssaySubmission | null {
  const corrected = history.filter((essay) => essay.correction !== null && !essay.deletedAt);
  if (corrected.length === 0) return null;
  return [...corrected].sort((a, b) =>
    (b.correctedAt ?? b.createdAt).localeCompare(a.correctedAt ?? a.createdAt),
  )[0] as EssaySubmission;
}

/* C1–C5 leverage ---------------------------------------------------------- */

export interface EssayLeverage {
  id: EssayCompetencyId;
  score: number;
  /** Next INEP level up (score + 40), capped at 200. */
  target: number;
  /** True when every competency is already 200: maintain, don't chase. */
  maxed: boolean;
}

/**
 * The biggest lever: the lowest competency (first one wins a tie,
 * so 120/120 points at the earlier competency, like the sketch's
 * C3 over C5). All 200s report maxed instead of inventing a gap.
 */
export function essayLeverage(essay: EssaySubmission | null): EssayLeverage | null {
  const correction = essay?.correction;
  if (!correction) return null;
  let weakest = correction.competencies[0];
  for (const competency of correction.competencies) {
    if (weakest === undefined || competency.score < weakest.score) weakest = competency;
  }
  if (!weakest) return null;
  return {
    id: weakest.id,
    score: weakest.score,
    target: Math.min(200, weakest.score + 40),
    maxed: weakest.score >= 200,
  };
}

/* Evolution ---------------------------------------------------------------- */

export interface EssayEvolution {
  /** Corrected essays counted. */
  count: number;
  firstTotal: number;
  latestTotal: number;
}

/** First corrected total → latest, so progress is visible at a
 * glance (640 → 720). Null until at least one correction exists. */
export function essayEvolution(history: readonly EssaySubmission[]): EssayEvolution | null {
  const corrected = history
    .filter((essay) => essay.correction !== null && !essay.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const first = corrected[0];
  const latest = corrected[corrected.length - 1];
  if (!first?.correction || !latest?.correction) return null;
  return {
    count: corrected.length,
    firstTotal: first.correction.total,
    latestTotal: latest.correction.total,
  };
}

/* Theme draw ----------------------------------------------------------------- */

/**
 * The app draws the theme (swapping is an option, never homework):
 * a deterministic pick from a 0..1 random value that never repeats
 * the current theme when the bank has an alternative.
 */
export function drawEssayTheme(
  themes: readonly EssayTheme[],
  currentTitle: string | null,
  random: number,
): EssayTheme | null {
  if (themes.length === 0) return null;
  const pool = themes.filter((theme) => theme.title !== currentTitle);
  const candidates = pool.length > 0 ? pool : themes;
  const index = Math.min(
    candidates.length - 1,
    Math.max(0, Math.floor(random * candidates.length)),
  );
  return candidates[index] as EssayTheme;
}

/** The bank entry matching the editor theme text, if it is one. */
export function essayThemeByTitle(themes: readonly EssayTheme[], title: string): EssayTheme | null {
  return themes.find((theme) => theme.title === title.trim()) ?? null;
}

/* Suggested repertório -------------------------------------------------------- */

/**
 * Two cards linked to the current theme's axis (not six stacked).
 * A custom/unknown theme still gets two broadly useful cards —
 * the sheet is never an empty dead end. "Ver todos" in the sheet
 * reveals the rest.
 */
export function suggestedRepertorio(
  cards: readonly RepertorioCard[],
  theme: EssayTheme | null,
  limit = 2,
): RepertorioCard[] {
  const matched = theme
    ? cards.filter((card) =>
        card.axes.some((axis) => theme.axis.includes(axis) || axis.includes(theme.axis)),
      )
    : [];
  const ordered = [...matched, ...cards.filter((card) => !matched.includes(card))];
  return ordered.slice(0, Math.max(0, limit));
}

/* Attempt-first rewrite -------------------------------------------------------- */

/** Minimum own attempt before the model rewrite may appear. */
export const ESSAY_REWRITE_MIN_CHARS = 60;

export function essayRewriteAttemptReady(attempt: string): boolean {
  return attempt.trim().length >= ESSAY_REWRITE_MIN_CHARS;
}

/**
 * The model rewrite (and its "why") exist only after the student
 * tried: feedback never shows before the attempt. An explicit
 * reveal tap after a real attempt is the only door.
 */
export function essayRewriteModelVisible(input: { attempt: string; revealed: boolean }): boolean {
  return input.revealed && essayRewriteAttemptReady(input.attempt);
}

/** The student's own weakest paragraph (1-based index from the
 * correction), so the rewrite starts from their words. Falls back
 * to the whole text when the index no longer matches. */
export function essayParagraphAt(text: string, index: number): string {
  const paragraphs = text
    .split(/\n\s*\n|\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  return paragraphs[index - 1] ?? text.trim();
}

/* Pinned bar ------------------------------------------------------------------- */

export type EssayBarKind = "busy" | "error" | "result" | "ready" | "short" | "new" | "first";

/**
 * The fixed bar above the island always carries the next step —
 * never a disabled dead end: busy states progress, error retries
 * with the draft safe, a fresh result opens the correction, a
 * ready draft corrects keyless, a short draft continues writing,
 * and first-time/correction states start the next essay.
 */
export function essayBarKind(input: {
  busy: boolean;
  hasError: boolean;
  freshResult: boolean;
  draftText: string;
  hero: EssayHeroKind;
}): EssayBarKind {
  if (input.busy) return "busy";
  if (input.hasError && essayReadyToCorrect(input.draftText)) return "error";
  if (input.freshResult && input.hero === "correction") return "result";
  if (essayReadyToCorrect(input.draftText)) return "ready";
  if (input.draftText.trim().length > 0) return "short";
  if (input.hero === "correction") return "new";
  return "first";
}
