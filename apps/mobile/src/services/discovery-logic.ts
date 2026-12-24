/**
 * Pure discovery logic: error localization keys, duplicate
 * detection, and subject-name → ENEM discipline mapping. Free of
 * Expo/SQLite/React imports so it is unit-testable.
 */
import {
  normalizeSearchText,
  planIncomingDedup,
  questionProvenanceTier,
  questionSourceName,
  type Lesson,
  type ProvenanceTier,
  type Question,
} from "@study-platform/core";
import type {
  DiscoveryErrorCode,
  EnemDiscipline,
  LessonCandidate,
  QuestionCandidate,
} from "@study-platform/discovery";

const ERROR_KEYS: Record<DiscoveryErrorCode, string> = {
  auth: "discovery.errorAuth",
  quota: "discovery.errorQuota",
  rate_limit: "discovery.errorRateLimit",
  network: "discovery.errorNetwork",
  invalid_response: "discovery.errorInvalidResponse",
  unavailable: "discovery.errorUnavailable",
  timeout: "discovery.errorTimeout",
  cancelled: "discovery.errorCancelled",
  missing_key: "discovery.errorMissingKey",
  invalid_request: "discovery.errorInvalidRequest",
  no_results: "discovery.errorNoResults",
};

export function discoveryErrorMessageKey(code: DiscoveryErrorCode): string {
  return ERROR_KEYS[code];
}

/** Indexes of lesson candidates already saved (same video id or URL). */
export function duplicateLessonIndexes(
  candidates: readonly LessonCandidate[],
  existing: readonly Lesson[],
): Set<number> {
  const refs = new Set(
    existing
      .filter((lesson) => lesson.provider === "youtube" && lesson.providerRef)
      .map((lesson) => lesson.providerRef as string),
  );
  const urls = new Set(existing.map((lesson) => lesson.url).filter(Boolean));
  const duplicates = new Set<number>();
  candidates.forEach((candidate, index) => {
    if (refs.has(candidate.externalId) || urls.has(candidate.url)) duplicates.add(index);
  });
  return duplicates;
}

/**
 * Explicit provenance of a candidate: its declared tier/source
 * name, else derived from the provider (expanded-bank/enem are
 * official exam sources; Open Trivia DB and any undeclared
 * provider are unofficial banks, labeled as such everywhere).
 */
export function candidateProvenance(candidate: QuestionCandidate): {
  provenanceTier: ProvenanceTier;
  sourceName: string | null;
} {
  const provenanceTier = questionProvenanceTier({
    source: "imported",
    aiProvider: candidate.providerId,
    provenanceTier: candidate.provenanceTier ?? null,
  });
  const sourceName =
    candidate.sourceName?.trim() ||
    candidate.bancaNome?.trim() ||
    questionSourceName({ aiProvider: candidate.providerId, banca: candidate.banca ?? null });
  return { provenanceTier, sourceName };
}

/** Dedup view of a candidate (tier fields the core logic reads). */
export function candidateDedupView(candidate: QuestionCandidate) {
  const { provenanceTier, sourceName } = candidateProvenance(candidate);
  return {
    prompt: candidate.prompt,
    type: candidate.type,
    payload: candidate.payload,
    source: "imported",
    aiProvider: candidate.providerId,
    provenanceTier,
    sourceName,
    banca: candidate.bancaNome ?? candidate.banca ?? null,
    explanation: candidate.explanation,
  };
}

/**
 * Indexes of question candidates that must NOT be saved because
 * they duplicate the bank (cross-source fingerprint + near-dup,
 * core question-dedup) or an earlier/better copy in the batch.
 * An official candidate duplicating an unofficial banked copy is
 * NOT a duplicate here: saving it replaces the unofficial copy
 * in place (official wins, attempts/bookmark preserved).
 * Same external id (provenance ref) always blocks, even when the
 * banked prompt was edited after import.
 */
export function duplicateQuestionIndexes(
  candidates: readonly QuestionCandidate[],
  existing: readonly Question[],
): Set<number> {
  const externalIds = existingExternalIds(existing);
  const wrappers = candidates.map((candidate, index) => ({
    ...candidateDedupView(candidate),
    index,
    externalId: candidate.externalId,
  }));
  const plan = planIncomingDedup(wrappers, existing);
  const duplicates = new Set<number>();
  for (const action of plan.actions) {
    if (action.kind === "block") duplicates.add(action.item.index);
    else if (externalIds.has(action.item.externalId)) duplicates.add(action.item.index);
  }
  return new Set([...duplicates].sort((a, b) => a - b));
}

const DISCIPLINE_KEYWORDS: { discipline: EnemDiscipline; keywords: string[] }[] = [
  {
    discipline: "matematica",
    keywords: ["matematica", "algebra", "geometria", "calculo", "estatistica", "trigonometria"],
  },
  {
    discipline: "ciencias-natureza",
    keywords: [
      "biologia",
      "quimica",
      "fisica",
      "ciencias da natureza",
      "ciencias naturais",
      "natureza",
    ],
  },
  {
    discipline: "ciencias-humanas",
    keywords: ["historia", "geografia", "filosofia", "sociologia", "ciencias humanas", "humanas"],
  },
  {
    discipline: "linguagens",
    keywords: [
      "portugues",
      "literatura",
      "ingles",
      "espanhol",
      "linguagens",
      "redacao",
      "artes",
      "educacao fisica",
    ],
  },
];

/**
 * Map a subject name to the ENEM knowledge area for one-tap question
 * search ("learn a subject" flow). Null when nothing matches — the
 * UI then keeps the user's chosen area and uses the name as keyword.
 */
export function enemDisciplineForSubject(subjectName: string): EnemDiscipline | null {
  const normalized = normalizeSearchText(subjectName);
  if (!normalized) return null;
  for (const entry of DISCIPLINE_KEYWORDS) {
    if (entry.keywords.some((keyword) => normalized.includes(keyword))) {
      return entry.discipline;
    }
  }
  return null;
}

/** Human duration label value: "12:30" / "1:02:03"; null when unknown. */
export function formatDuration(totalSeconds: number | null): string | null {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds <= 0) return null;
  const seconds = Math.trunc(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(rest).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/* Expanded-bank provenance --------------------------------------------- */

/**
 * Saved-question provenance format (no schema change): the
 * explanation ends with an attribution line ("FUVEST 2023 · Banco
 * de Questões (bsvaz) · ..."), the official source URL, and a
 * `ref:<externalId>` line. The ref line is the dedup key against
 * the local bank across sessions; the attribution line feeds the
 * banca+year chip. Both survive .studyprofile export.
 */
export function candidateProvenanceLines(candidate: QuestionCandidate): string {
  const lines = [`${candidate.attribution} · ${candidate.license}`];
  // Last-resort relaxation caveat (pre-2005 / reduced-confidence
  // official rows) is part of the saved provenance, so the label
  // survives export and the draw can deprioritize relaxed rows.
  if (candidate.provenanceNote?.trim()) lines.push(candidate.provenanceNote.trim());
  if (candidate.sourceUrl) lines.push(`Fonte: ${candidate.sourceUrl}`);
  lines.push(`ref:${candidate.externalId}`);
  return lines.join("\n");
}

/** External ids already in the local bank (from provenance refs). */
export function existingExternalIds(questions: readonly Question[]): Set<string> {
  const ids = new Set<string>();
  for (const question of questions) {
    const match = question.explanation?.match(/^ref:(.+)$/m);
    if (match?.[1]) ids.add(match[1].trim());
  }
  return ids;
}

/**
 * Banca + year label for expanded-bank questions ("FUVEST 2023"),
 * parsed from the saved attribution line. Null for other sources.
 */
export function expandedOriginLabel(question: Question): string | null {
  if (question.aiProvider !== "expanded-bank") return null;
  const firstLine = question.explanation?.split("\n").find((line) => line.includes(" · "));
  const label = firstLine?.split(" · ")[0]?.trim();
  return label && /\d{4}$/.test(label) ? label : null;
}

/** i18n key for a question's origin chip (expanded bank uses its label). */
export function questionOriginKey(question: Question): string {
  if (question.aiProvider === "gostudy-starter") return "firstWin.origin";
  if (question.aiProvider === "expanded-bank") return "practice.modes.originExpanded";
  if (question.aiProvider === "enem") return "practice.modes.originEnem";
  if (question.aiProvider === "opentdb") return "practice.modes.originOpentdb";
  if (question.aiProvider === "mmmlu") return "practice.modes.originMmmlu";
  if (question.aiProvider === "trivia-api") return "practice.modes.originTriviaApi";
  if (question.aiProvider === "oab") return "practice.modes.originOab";
  if (question.aiProvider === "poscomp") return "practice.modes.originPoscomp";
  if (question.source === "ai") return "practice.modes.originAi";
  if (question.source === "imported") return "practice.modes.originImported";
  return "practice.modes.originManual";
}
