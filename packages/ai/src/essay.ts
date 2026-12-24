/**
 * ENEM essay chunking (Refinement 1, R1.9). A typical ENEM essay
 * (about 30 lines) fits one keyless call comfortably; only very long
 * texts are split by paragraph into analysis chunks whose notes feed
 * one final synthesis call, so the keyless prompt cap (16k chars)
 * and the ~1500-token reply budget are respected without a paywall
 * or a mandatory key. Pure logic, unit-tested.
 */

/** Essay chars that fit a single correction call per provider class. */
export const ESSAY_SINGLE_CALL_MAX_KEYLESS = 9_000;
export const ESSAY_SINGLE_CALL_MAX_BYOK = 30_000;
/** Target size of one analysis chunk when chunking is needed. */
export const ESSAY_CHUNK_MAX_CHARS = 7_000;
/** Hard cap accepted from the student (matches the core schema). */
export const ESSAY_MAX_CHARS = 60_000;

export interface EssayCorrectionPlan {
  /** True when the essay fits one call (the normal ENEM case). */
  singleCall: boolean;
  /** Paragraph-aligned chunks; one entry when singleCall. */
  chunks: string[];
  /** Provider calls the plan needs (chunks + synthesis, or 1). */
  callCount: number;
}

/** Split essay text into paragraphs (blank-line separated). */
export function essayParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

/**
 * Plan a correction: single call when the text fits the provider
 * class budget, otherwise paragraph-aligned chunks of at most
 * ESSAY_CHUNK_MAX_CHARS (a single oversized paragraph is hard-split
 * at sentence/space boundaries) plus one synthesis call.
 */
export function planEssayCorrection(text: string, keyless: boolean): EssayCorrectionPlan {
  const trimmed = text.trim().slice(0, ESSAY_MAX_CHARS);
  const singleMax = keyless ? ESSAY_SINGLE_CALL_MAX_KEYLESS : ESSAY_SINGLE_CALL_MAX_BYOK;
  if (trimmed.length <= singleMax) {
    return { singleCall: true, chunks: [trimmed], callCount: 1 };
  }
  const chunks: string[] = [];
  let current = "";
  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const paragraph of essayParagraphs(trimmed)) {
    if (paragraph.length > ESSAY_CHUNK_MAX_CHARS) {
      pushCurrent();
      let rest = paragraph;
      while (rest.length > ESSAY_CHUNK_MAX_CHARS) {
        const window = rest.slice(0, ESSAY_CHUNK_MAX_CHARS);
        const cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf(" "));
        const at = cut > ESSAY_CHUNK_MAX_CHARS / 2 ? cut + 1 : ESSAY_CHUNK_MAX_CHARS;
        chunks.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) current = rest;
      continue;
    }
    if (current && current.length + paragraph.length + 2 > ESSAY_CHUNK_MAX_CHARS) {
      pushCurrent();
    }
    current = current ? `${current}\n\n${paragraph}` : paragraph;
  }
  pushCurrent();
  const safeChunks = chunks.length > 0 ? chunks : [trimmed];
  return {
    singleCall: safeChunks.length === 1,
    chunks: safeChunks,
    callCount: safeChunks.length === 1 ? 1 : safeChunks.length + 1,
  };
}

/** Snap a raw competency score to the nearest INEP level, clamped. */
export function snapCompetencyScore(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.min(200, Math.max(0, raw));
  const levels = [0, 40, 80, 120, 160, 200];
  return levels.reduce((best, level) =>
    Math.abs(level - clamped) < Math.abs(best - clamped) ? level : best,
  );
}
