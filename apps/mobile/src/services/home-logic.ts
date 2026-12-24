/**
 * Pure Home featured-rotation logic (UI pass 2): which functionality
 * Home recommends on this app launch. Kept free of Expo/SQLite/React
 * imports so it is unit-testable; the Home screen feeds it real
 * counts and the persisted launch count, and owns persistence
 * (schema_meta via MetaRepository, device-local, never exported).
 *
 * Rotation rule: the candidate list is composed from the current
 * context, then the pick is `launchCount % candidates.length`.
 * The launch count increments exactly once per cold start, so the
 * featured functionality changes on every launch and wraps around.
 * Context-relevant functionalities (due flashcards, today's agenda,
 * no subjects yet) are interleaved into every other slot, so they
 * surface prominently (about half of all launches, split between
 * them) while neighbouring slots — including the wrap-around pair —
 * always differ, which is what guarantees the change each launch.
 */

/** Functionalities that can be featured on Home. */
export type FeaturedId =
  | "flashcards"
  | "pomodoro"
  | "ai"
  | "exam"
  | "subjects"
  | "agenda"
  | "goals"
  | "search"
  | "discover"
  | "catalog";

/** Base rotation order when nothing in the context is urgent. */
export const FEATURED_BASE_ORDER: readonly FeaturedId[] = [
  "flashcards",
  "pomodoro",
  "ai",
  "exam",
  "subjects",
  "agenda",
  "goals",
  "search",
  "discover",
  "catalog",
];

/**
 * Real counts that shape the rotation. `subjects: null` means
 * "unknown / not loaded yet" and never triggers the empty-subjects
 * priority; negative or non-finite counts are treated as 0.
 */
export interface HomeContext {
  dueFlashcards: number;
  agendaToday: number;
  subjects: number | null;
}

export const EMPTY_HOME_CONTEXT: HomeContext = {
  dueFlashcards: 0,
  agendaToday: 0,
  subjects: null,
};

function sanitizeCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * Context-urgent functionalities, most urgent first: having no
 * subjects at all blocks most of the app, then due flashcards,
 * then today's agenda.
 */
export function featuredPriorities(context: HomeContext): FeaturedId[] {
  const priorities: FeaturedId[] = [];
  if (
    context.subjects !== null &&
    Number.isFinite(context.subjects) &&
    sanitizeCount(context.subjects) === 0
  ) {
    priorities.push("catalog");
  }
  if (sanitizeCount(context.dueFlashcards) > 0) priorities.push("flashcards");
  if (sanitizeCount(context.agendaToday) > 0) priorities.push("agenda");
  return priorities;
}

/**
 * Candidate slots for this context. With no priorities this is the
 * base order. Otherwise priority functionalities alternate with the
 * remaining ones (priority, other, priority, other, ...), cycling
 * through the priorities, so adjacent slots always differ.
 */
export function featuredCandidates(context: HomeContext): FeaturedId[] {
  const priorities = featuredPriorities(context);
  if (priorities.length === 0) return [...FEATURED_BASE_ORDER];
  const rest = FEATURED_BASE_ORDER.filter((id) => !priorities.includes(id));
  const candidates: FeaturedId[] = [];
  rest.forEach((id, index) => {
    const priority = priorities[index % priorities.length];
    if (priority) candidates.push(priority);
    candidates.push(id);
  });
  return candidates;
}

/**
 * Featured functionality for a launch: `launchCount` modulo the
 * candidate count. Non-finite/negative launch counts behave as 0.
 */
export function pickFeatured(launchCount: number, context: HomeContext): FeaturedId {
  const candidates = featuredCandidates(context);
  const count = Number.isFinite(launchCount) && launchCount > 0 ? Math.floor(launchCount) : 0;
  // candidates is never empty (base order has 9 entries).
  return candidates[count % candidates.length] as FeaturedId;
}

/**
 * Parse the persisted launch count. Anything that is not a
 * non-negative safe integer (missing, corrupt, from a newer build)
 * resets to 0 instead of breaking Home.
 */
export function parseLaunchCount(raw: string | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return 0;
  return parsed;
}

/**
 * Advance the persisted count for a new launch. Returns the count
 * for THIS launch (used to pick the featured functionality) and the
 * value to persist. Wraps to 1 instead of overflowing.
 */
export function advanceLaunchCount(raw: string | null | undefined): {
  launchCount: number;
  storedValue: string;
} {
  const previous = parseLaunchCount(raw);
  const launchCount = previous >= Number.MAX_SAFE_INTEGER ? 1 : previous + 1;
  return { launchCount, storedValue: String(launchCount) };
}

/* Decluttered Home (today only) ------------------------------------- */

/**
 * The ONE featured hero on the decluttered Home. It is never empty:
 * a loading placeholder while data loads, the goal picker on first
 * use, continue-watching when a next lesson exists, and an
 * all-done celebration otherwise. (The rotation helpers above are
 * retained for compatibility; Home no longer rotates a featured
 * functionality or increments the launch count.)
 */
export type HomeFeaturedState = "loading" | "firstUse" | "continue" | "allDone";

export interface HomeFeaturedInput {
  /** False until the first Home data load settles. */
  loaded: boolean;
  /** A goal track was chosen (auto-track state exists). */
  hasGoal: boolean;
  /** Subject count; null = unknown / load failed. */
  subjects: number | null;
  /** A continue-watching entry (next unwatched lesson) exists. */
  hasContinueEntry: boolean;
}

/**
 * Pick the hero state. Continue-watching wins whenever a next
 * lesson exists (including right after choosing a goal, while the
 * rest of the track is still assembling). First use is exactly
 * "no goal and no subjects" — an unknown subject count with no
 * goal also lands there, since the goal picker is the safe next
 * step. Everything else with no next lesson (goal + subjects all
 * watched, subjects without a goal, goal still assembling its
 * first subjects) is the all-done celebration pointing at
 * practice; the assembly chip explains any in-progress setup.
 */
export function pickHomeFeaturedState(input: HomeFeaturedInput): HomeFeaturedState {
  if (!input.loaded) return "loading";
  if (input.hasContinueEntry) return "continue";
  const subjects =
    input.subjects !== null && Number.isFinite(input.subjects)
      ? sanitizeCount(input.subjects)
      : null;
  if (!input.hasGoal && (subjects === null || subjects === 0)) return "firstUse";
  return "allDone";
}

/** Flashcards section on the decluttered Home; never empty either. */
export type HomeFlashcardsState = "due" | "first" | "allDone";

export interface HomeFlashcardsInput {
  /** Cards due now. */
  dueCount: number;
  /** Total live flashcards. */
  totalFlashcards: number;
  /** Lifetime reviews; 0 means the user has never reviewed. */
  reviewsTotal: number;
}

/**
 * Due cards get the carousel. With nothing due, "all done" is only
 * claimed when cards exist and the user has reviewed before (the
 * queue is genuinely up to date); first use, a just-chosen goal
 * whose cards are still arriving, and never-reviewed cards all
 * get the inviting first-flashcards card instead.
 */
export function pickHomeFlashcardsState(input: HomeFlashcardsInput): HomeFlashcardsState {
  if (sanitizeCount(input.dueCount) > 0) return "due";
  if (sanitizeCount(input.totalFlashcards) > 0 && sanitizeCount(input.reviewsTotal) > 0) {
    return "allDone";
  }
  return "first";
}

/**
 * Home due-flashcard carousel card height (dp). Explicit and
 * compact — never a percentage/flex chain: inside the horizontal
 * ScrollView a `height: "100%"` card resolved against the vertical
 * page and rendered as a giant empty gradient with the front text
 * pushed below the fold (Gabriel's screenshot, 2026-12-22).
 * Grows modestly with the reading font scale, capped so the card
 * stays a carousel card (~180–220dp at default scale).
 */
export const HOME_FLASHCARD_CARD_BASE_HEIGHT = 208;

export function homeFlashcardCardHeight(questionStemSize: number): number {
  const stem = Number.isFinite(questionStemSize) && questionStemSize > 0 ? questionStemSize : 17;
  const scaled = Math.round(HOME_FLASHCARD_CARD_BASE_HEIGHT * (stem / 17));
  return Math.min(252, Math.max(192, scaled));
}

/**
 * Adaptive Home flashcard height (Gabriel's 2026-12-22 screenshot):
 * the fixed 208dp card left only ~52dp for front+back stacked in a
 * centered, overflow-hidden box, so both clipped (front cut at the
 * top under the header, back truncated above the CTA). The card now
 * shows front OR back only and grows with the longer side, within
 * bounds; truly long text clamps with ellipsis at
 * HOME_FLASHCARD_MAX_LINES and tapping opens the full review.
 * Chrome reserved: padding 24×2 + header 44 + gaps 8×2 + footer 48.
 */
export const HOME_FLASHCARD_MAX_LINES = 7;
export const HOME_FLASHCARD_MAX_HEIGHT = 380;
const HOME_FLASHCARD_CHROME_DP = 48 + 44 + 16 + 48;

export interface HomeFlashcardContentInput {
  front: string;
  back: string;
  cardWidth: number;
  stemSize: number;
  alternativeSize: number;
  lineHeightMultiplier?: number;
  /** OS font scale (useWindowDimensions().fontScale): RN multiplies
   * every Text by it on top of the in-app scale, so a height sized
   * only from typography tokens clips at OS 1.3. */
  osFontScale?: number;
}

/** Rough wrapped-line estimate for plain/math/image flashcard text. */
export function estimateFlashcardLines(text: string, cardWidth: number, fontSize: number): number {
  const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 17;
  const width = Number.isFinite(cardWidth) && cardWidth > 96 ? cardWidth : 300;
  // ~0.52em average glyph advance for pt-BR reading text; padding 24×2.
  const charsPerLine = Math.max(12, Math.floor((width - 48) / (size * 0.52)));
  const images = (text.match(/!\[[^\]]*\]\([^)]*\)/g) ?? []).length;
  const plain = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\$\$?/g, "")
    .replace(/\\[a-zA-Z]+/g, "x")
    .trim();
  if (!plain && images === 0) return 1;
  const lines = plain
    .split(/\n+/)
    .reduce(
      (sum, paragraph) => sum + Math.max(1, Math.ceil(paragraph.trim().length / charsPerLine)),
      0,
    );
  // An inline image needs roughly a 4-line block in the carousel.
  return lines + images * 4;
}

export function homeFlashcardContentHeight(input: HomeFlashcardContentInput): number {
  const multiplier =
    Number.isFinite(input.lineHeightMultiplier) && (input.lineHeightMultiplier ?? 0) > 0
      ? (input.lineHeightMultiplier as number)
      : 1.45;
  const stem = Number.isFinite(input.stemSize) && input.stemSize > 0 ? input.stemSize : 17;
  const alternative =
    Number.isFinite(input.alternativeSize) && input.alternativeSize > 0
      ? input.alternativeSize
      : stem - 1;
  const osForLines =
    Number.isFinite(input.osFontScale) && (input.osFontScale ?? 0) > 0
      ? Math.min(input.osFontScale as number, 1.6)
      : 1;
  const frontLines = Math.min(
    HOME_FLASHCARD_MAX_LINES,
    estimateFlashcardLines(input.front, input.cardWidth, stem * osForLines),
  );
  const backLines = Math.min(
    HOME_FLASHCARD_MAX_LINES,
    estimateFlashcardLines(input.back, input.cardWidth, alternative * osForLines),
  );
  const osScale =
    Number.isFinite(input.osFontScale) && (input.osFontScale ?? 0) > 0
      ? Math.min(input.osFontScale as number, 1.6)
      : 1;
  const textHeight =
    Math.max(frontLines * stem * multiplier, backLines * alternative * multiplier) * osScale;
  // Header/footer text also grows with the OS scale; padding does not.
  const chrome = HOME_FLASHCARD_CHROME_DP + Math.round(56 * (osScale - 1));
  const needed = Math.ceil(chrome + textHeight);
  const cap = Math.round(HOME_FLASHCARD_MAX_HEIGHT * Math.max(1, osScale));
  return Math.min(cap, Math.max(homeFlashcardCardHeight(stem * osScale), needed));
}
