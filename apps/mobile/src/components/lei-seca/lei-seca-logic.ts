/**
 * Lei seca B+ "Letra da lei, sem spoiler" (Gabriel chose B+,
 * 2026-12-29) — pure decisions behind the reading-first hub.
 *
 * The motor stays untouched (src/content/slice6-logic.ts): 16
 * official excerpts, 3 deterministic exercise kinds, seed sessions
 * of 10 mixed. This module only decides WHICH articles may enter
 * today's session and what the hub says:
 *
 * - Anti-spoiler: an article read today never falls in today's
 *   training. The hero shows the article-of-the-day excerpt teaser,
 *   so the hero article is also excluded today even before the
 *   reading sheet opens — seeing the letter is seeing the answer.
 *   Everything returns another day (the exclusion is date-scoped).
 * - Reading progress is real: read article ids with the local date
 *   they were read, persisted device-local per profile (service
 *   beside this file). Progress by law derives from that record;
 *   nothing is invented and first use has no zero wall.
 * - The article of the day rotates deterministically by date among
 *   unread articles (first use: CF art. 5º, the most charged), and
 *   is pinned for the day once assigned, so reading it does not
 *   swap the hero mid-day and cascade exclusions.
 */
import {
  LEI_SECA_ARTICLES,
  leiSecaSession,
  type LeiSecaArticle,
  type LeiSecaExercise,
} from "../../content/slice6-logic";

/** First-use hero: the most charged device in the pack. */
export const LEI_SECA_FIRST_ARTICLE_ID = "cf-art5-caput";

/** Mixed session size the hub promises (motor seed session). */
export const LEI_SECA_SESSION_SIZE = 10;

export type LeiSecaLawId = "constituicao" | "penal" | "civil" | "leis";

export interface LeiSecaLawGroup {
  id: LeiSecaLawId;
  articles: LeiSecaArticle[];
}

/**
 * Grade groups by law (sketch B+): Constituição 6 (arts. 1º, 5º
 * caput/II/XXXIX, 37 caput/§ 6º), Código Penal 4, Código Civil 4,
 * Leis 9.784 e 8.429 with 1 each. Derived from the pack ids so a
 * future pack expansion lands in its law automatically.
 */
const LAW_OF_ARTICLE = (article: LeiSecaArticle): LeiSecaLawId =>
  article.id.startsWith("cf-")
    ? "constituicao"
    : article.id.startsWith("cp-")
      ? "penal"
      : article.id.startsWith("cc-")
        ? "civil"
        : "leis";

export const LEI_SECA_LAWS: readonly LeiSecaLawGroup[] = (
  ["constituicao", "penal", "civil", "leis"] as const
).map((id) => ({
  id,
  articles: LEI_SECA_ARTICLES.filter((article) => LAW_OF_ARTICLE(article) === id),
}));

export function leiSecaLawOf(article: LeiSecaArticle): LeiSecaLawId {
  return LAW_OF_ARTICLE(article);
}

export function leiSecaArticleById(id: string): LeiSecaArticle | null {
  return LEI_SECA_ARTICLES.find((article) => article.id === id) ?? null;
}

/* ------------------------------------------------------------------ */
/* Reading record (persisted device-local per profile)                 */
/* ------------------------------------------------------------------ */

export interface LeiSecaReadingState {
  /** articleId -> local date key (YYYY-MM-DD) it was read. */
  read: Record<string, string>;
  /** Article of the day pinned for its date, once assigned. */
  hero: { dateKey: string; articleId: string } | null;
}

export const EMPTY_LEI_SECA_READING: LeiSecaReadingState = { read: {}, hero: null };

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Tolerant parse: unknown ids/dates drop, never a crash. */
export function parseLeiSecaReading(raw: string | null | undefined): LeiSecaReadingState {
  if (!raw) return EMPTY_LEI_SECA_READING;
  try {
    const parsed = JSON.parse(raw) as Partial<LeiSecaReadingState>;
    const read: Record<string, string> = {};
    if (parsed.read && typeof parsed.read === "object") {
      for (const [id, dateKey] of Object.entries(parsed.read)) {
        if (leiSecaArticleById(id) && typeof dateKey === "string" && DATE_KEY_RE.test(dateKey)) {
          read[id] = dateKey;
        }
      }
    }
    const hero =
      parsed.hero &&
      typeof parsed.hero.dateKey === "string" &&
      DATE_KEY_RE.test(parsed.hero.dateKey) &&
      typeof parsed.hero.articleId === "string" &&
      leiSecaArticleById(parsed.hero.articleId)
        ? { dateKey: parsed.hero.dateKey, articleId: parsed.hero.articleId }
        : null;
    return { read, hero };
  } catch {
    return EMPTY_LEI_SECA_READING;
  }
}

/** Mark read on a date; re-reading another day moves the date. */
export function markLeiSecaRead(
  state: LeiSecaReadingState,
  articleId: string,
  dateKey: string,
): LeiSecaReadingState {
  if (!leiSecaArticleById(articleId) || state.read[articleId] === dateKey) return state;
  return { ...state, read: { ...state.read, [articleId]: dateKey } };
}

export function leiSecaReadCount(state: LeiSecaReadingState): number {
  return Object.keys(state.read).length;
}

/** First use = nothing read yet; the hub teaches instead of zeros. */
export function leiSecaIsFirstUse(state: LeiSecaReadingState): boolean {
  return leiSecaReadCount(state) === 0;
}

/** Articles read on the given local date (the anti-spoiler set). */
export function leiSecaReadTodayIds(state: LeiSecaReadingState, dateKey: string): string[] {
  return LEI_SECA_ARTICLES.filter((article) => state.read[article.id] === dateKey).map(
    (article) => article.id,
  );
}

/* ------------------------------------------------------------------ */
/* Article of the day + next unread                                    */
/* ------------------------------------------------------------------ */

function seededIndex(seed: string, length: number): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return length === 0 ? 0 : (hash >>> 0) % length;
}

/**
 * Article of the day: pinned in the record for the date once
 * assigned; otherwise deterministic rotation by date among unread
 * articles (all 16 when everything was read — rereading is fine,
 * it still stays out of today's training). First use is always
 * CF art. 5º. Returns the state to persist when a new pin was
 * assigned (null when the pin already existed).
 */
export function resolveLeiSecaArticleOfDay(
  state: LeiSecaReadingState,
  dateKey: string,
): { article: LeiSecaArticle; pinnedState: LeiSecaReadingState | null } {
  if (state.hero?.dateKey === dateKey) {
    const pinned = leiSecaArticleById(state.hero.articleId);
    if (pinned) return { article: pinned, pinnedState: null };
  }
  let article: LeiSecaArticle;
  if (leiSecaIsFirstUse(state)) {
    article = leiSecaArticleById(LEI_SECA_FIRST_ARTICLE_ID) ?? LEI_SECA_ARTICLES[0]!;
  } else {
    const unread = LEI_SECA_ARTICLES.filter((candidate) => !state.read[candidate.id]);
    const pool = unread.length > 0 ? unread : LEI_SECA_ARTICLES;
    article = pool[seededIndex(`leiseca-hero:${dateKey}`, pool.length)]!;
  }
  return {
    article,
    pinnedState: { ...state, hero: { dateKey, articleId: article.id } },
  };
}

/**
 * Next unread article the app picks (pack order, hero skipped when
 * another unread exists so the row is not the hero repeated).
 * Null when all 16 were read.
 */
export function leiSecaNextUnread(
  state: LeiSecaReadingState,
  excludeId?: string | undefined,
): LeiSecaArticle | null {
  const unread = LEI_SECA_ARTICLES.filter((article) => !state.read[article.id]);
  return unread.find((article) => article.id !== excludeId) ?? unread[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Progress by law                                                     */
/* ------------------------------------------------------------------ */

export interface LeiSecaLawProgress {
  id: LeiSecaLawId;
  total: number;
  read: number;
  articles: LeiSecaArticle[];
}

export function leiSecaProgressByLaw(state: LeiSecaReadingState): LeiSecaLawProgress[] {
  return LEI_SECA_LAWS.map((law) => ({
    id: law.id,
    total: law.articles.length,
    read: law.articles.filter((article) => state.read[article.id]).length,
    articles: law.articles,
  }));
}

/* ------------------------------------------------------------------ */
/* Anti-spoiler training pool + session                                */
/* ------------------------------------------------------------------ */

/**
 * Ids kept out of today's training: everything read today plus the
 * hero article (its excerpt teaser is on the hub). Deduped, pack
 * order, so the bar can name the exclusion honestly.
 */
export function leiSecaExcludedTodayIds(
  state: LeiSecaReadingState,
  dateKey: string,
  heroArticleId: string,
): string[] {
  const excluded = new Set([...leiSecaReadTodayIds(state, dateKey), heroArticleId]);
  return LEI_SECA_ARTICLES.filter((article) => excluded.has(article.id)).map(
    (article) => article.id,
  );
}

/** Articles that may train today, optionally inside one law. */
export function leiSecaTrainableToday(
  state: LeiSecaReadingState,
  dateKey: string,
  heroArticleId: string,
  lawId?: LeiSecaLawId | undefined,
): LeiSecaArticle[] {
  const excluded = new Set(leiSecaExcludedTodayIds(state, dateKey, heroArticleId));
  return LEI_SECA_ARTICLES.filter(
    (article) => !excluded.has(article.id) && (!lawId || LAW_OF_ARTICLE(article) === lawId),
  );
}

/**
 * Honest session size: 10 mixed, fewer when today's reading left
 * fewer trainable articles — the CTA says the real number, never
 * a promised 10 that delivers less. Law sessions train the whole
 * law minus today's exclusions (Constituição up to 6, Penal/Civil
 * up to 4, Leis up to 2), also said on the button.
 */
export function leiSecaSessionSize(
  state: LeiSecaReadingState,
  dateKey: string,
  heroArticleId: string,
  lawId?: LeiSecaLawId | undefined,
): number {
  const trainable = leiSecaTrainableToday(state, dateKey, heroArticleId, lawId).length;
  return lawId ? trainable : Math.min(LEI_SECA_SESSION_SIZE, trainable);
}

/**
 * One training session with the anti-spoiler exclusion applied.
 * Built from the motor's own seed session over the whole pack
 * (same deterministic order and lacuna/certo-errado/qual-artigo
 * rotation), then filtered — the motor itself is untouched.
 */
export function leiSecaTrainingSession(input: {
  seed: string;
  state: LeiSecaReadingState;
  dateKey: string;
  heroArticleId: string;
  lawId?: LeiSecaLawId | undefined;
}): LeiSecaExercise[] {
  const trainable = new Set(
    leiSecaTrainableToday(input.state, input.dateKey, input.heroArticleId, input.lawId).map(
      (article) => article.id,
    ),
  );
  const size = leiSecaSessionSize(input.state, input.dateKey, input.heroArticleId, input.lawId);
  return leiSecaSession(input.seed, undefined, LEI_SECA_ARTICLES.length)
    .filter((exercise) => trainable.has(exercise.articleId))
    .slice(0, size);
}

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

/** "Art. 37, caput" -> "Art. 37"; "Art. 5º, XXXIX" -> "Art. 5º". */
export function leiSecaArticleShort(article: LeiSecaArticle): string {
  return article.article.split(",")[0]?.trim() ?? article.article;
}

/**
 * Hero teaser: the opening of the official excerpt, cut on a word
 * boundary. It is still the letter of the law, so the hero article
 * stays out of today's training (see leiSecaExcludedTodayIds).
 */
export function leiSecaExcerptTeaser(article: LeiSecaArticle, maxLength = 96): string {
  const excerpt = article.excerpt.trim();
  if (excerpt.length <= maxLength) return excerpt;
  const cut = excerpt.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:]$/, "")}…`;
}
