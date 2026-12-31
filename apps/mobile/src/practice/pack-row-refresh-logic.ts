/**
 * Pack-row refresh + materialized clear partition (Gabriel,
 * 2026-12-31, fix A+C).
 *
 * Root cause it closes: opening a past exam materializes its
 * questions as permanent DB rows (`ref:<externalId>` in the
 * provenance). The local copy wins the exam slot forever, dedup
 * blocks same-ref re-save, installing a newer content pack never
 * touched saved rows, and "Limpar banco local" only deleted
 * offline-pack-owned rows. So a corrected pack (CEFET-MG 2026 v5)
 * never reached a device that had opened the defective edition —
 * only wiping all app data in Android settings healed it.
 *
 * A: when a content pack is installed (or already installed and
 * a check runs), every saved row whose ref exists in the pack
 * with different content is planned for in-place content
 * replacement — same id, so attempts/favorite/note/tags/lists
 * survive. User-edited rows (`editedAt`) are never planned.
 *
 * C: "Limpar banco local" also deletes untouched materialized
 * official ref rows (attempted/favorited/noted/edited/listed/
 * tagged/own rows stay, exactly like the offline-pack partition).
 *
 * Pure decisions only: services feed real rows/candidates in.
 */
import type { Question } from "@study-platform/core";

/** Structural subset of a decoded content-pack (seed) row. */
export interface PackRowCandidate {
  providerId: string;
  externalId: string;
  type: Question["type"];
  prompt: string;
  difficulty: Question["difficulty"];
  payload: Question["payload"];
  attribution: string;
  license: string;
  sourceUrl: string | null;
  bancaNome: string | null;
  year: number | null;
  area: string | null;
  provenanceTier: "official" | "unofficial" | null;
  sourceName: string | null;
  provenanceNote: string | null;
}

/** Providers whose materialized rows are official bank content. */
const OFFICIAL_PROVIDERS: readonly string[] = ["expanded-bank", "enem", "official-archive"];

/** External id from the saved provenance `ref:` line, if any. */
export function savedRowRef(question: Pick<Question, "explanation">): string | null {
  const match = question.explanation?.match(/^ref:(.+)$/m);
  return match?.[1]?.trim() || null;
}

/**
 * Provenance block a pack row carries when saved — same format
 * candidateProvenanceLines builds on the normal save path, so a
 * refreshed row is indistinguishable from a freshly saved one.
 */
export function packRowProvenance(candidate: PackRowCandidate): string {
  const lines = [`${candidate.attribution} · ${candidate.license}`];
  if (candidate.provenanceNote?.trim()) lines.push(candidate.provenanceNote.trim());
  if (candidate.sourceUrl) lines.push(`Fonte: ${candidate.sourceUrl}`);
  lines.push(`ref:${candidate.externalId}`);
  return lines.join("\n");
}

export interface PackRowRefreshUpdate {
  questionId: string;
  ref: string;
  candidate: PackRowCandidate;
  /** Full replacement explanation (provenance block). */
  explanation: string;
}

function samePayload(a: Question["payload"], b: Question["payload"]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** True when the saved row already matches the pack row exactly. */
export function packRowMatchesSaved(
  question: Question,
  candidate: PackRowCandidate,
  explanation: string,
): boolean {
  return (
    question.type === candidate.type &&
    question.prompt === candidate.prompt.trim() &&
    question.difficulty === candidate.difficulty &&
    samePayload(question.payload, candidate.payload) &&
    (question.explanation ?? null) === (explanation.trim() || null) &&
    question.aiProvider === candidate.providerId &&
    question.aiModel === candidate.license &&
    question.banca === candidate.bancaNome &&
    question.examYear === candidate.year &&
    question.area === candidate.area &&
    // Null tier/sourceName on the pack row are derived at save
    // time (candidateProvenance); comparing them literally would
    // re-plan the same refresh on every check forever.
    (candidate.provenanceTier === null || question.provenanceTier === candidate.provenanceTier) &&
    (candidate.sourceName === null && candidate.bancaNome === null
      ? true
      : question.sourceName === (candidate.sourceName ?? candidate.bancaNome))
  );
}

/**
 * Plan in-place refreshes: saved, non-deleted, imported,
 * never-user-edited rows whose ref is in the pack with different
 * content. Later pack rows win per ref (pack order). Idempotent:
 * an already-refreshed bank plans zero updates.
 */
export function planPackRowRefresh(
  saved: readonly Question[],
  packRows: readonly PackRowCandidate[],
): PackRowRefreshUpdate[] {
  const byRef = new Map<string, PackRowCandidate>();
  for (const row of packRows) byRef.set(row.externalId, row);
  const updates: PackRowRefreshUpdate[] = [];
  for (const question of saved) {
    if (question.deletedAt || question.editedAt) continue;
    if (question.source !== "imported") continue;
    const ref = savedRowRef(question);
    if (!ref) continue;
    const candidate = byRef.get(ref);
    if (!candidate) continue;
    const explanation = packRowProvenance(candidate);
    if (packRowMatchesSaved(question, candidate, explanation)) continue;
    updates.push({ questionId: question.id, ref, candidate, explanation });
  }
  return updates;
}

export interface MaterializedClearPartition {
  /** Untouched materialized official ref rows clearing deletes. */
  clearableIds: string[];
  /** Materialized official ref rows kept because touched. */
  preservedIds: string[];
}

/**
 * Partition materialized official ref rows for "Limpar banco
 * local" (fix C). Rows already owned by the offline pack are
 * excluded — partitionPackClear owns those. Own/manual/AI/
 * unofficial rows are never clearable here; attempted,
 * favorited, noted, edited, listed, tagged and quality-flagged
 * rows are preserved with the student's progress.
 */
export function partitionMaterializedClear(input: {
  questions: readonly Question[];
  attemptedQuestionIds: ReadonlySet<string>;
  listedQuestionIds: ReadonlySet<string>;
  taggedQuestionIds: ReadonlySet<string>;
  excludeIds?: ReadonlySet<string>;
}): MaterializedClearPartition {
  const clearableIds: string[] = [];
  const preservedIds: string[] = [];
  for (const question of input.questions) {
    if (question.deletedAt || input.excludeIds?.has(question.id)) continue;
    if (question.source !== "imported") continue;
    if (!question.aiProvider || !OFFICIAL_PROVIDERS.includes(question.aiProvider)) continue;
    if (question.provenanceTier !== "official") continue;
    if (!savedRowRef(question)) continue;
    const untouched =
      !input.attemptedQuestionIds.has(question.id) &&
      !input.listedQuestionIds.has(question.id) &&
      !input.taggedQuestionIds.has(question.id) &&
      !question.bookmarked &&
      !question.personalNote &&
      !question.editedAt &&
      !question.qualityFlaggedAt;
    (untouched ? clearableIds : preservedIds).push(question.id);
  }
  return { clearableIds, preservedIds };
}
