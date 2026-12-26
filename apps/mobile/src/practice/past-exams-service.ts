/**
 * Past exams service (0.3.1): build the audited catalog from the
 * precomputed slot index (past-exams-index.ts) + locally saved
 * official questions, and materialize one booklet in original
 * order through the normal save path (dedup + provenance) so
 * attempts/exam history work on real rows. Nothing is fetched
 * and nothing is invented: slots that fail to materialize are
 * reported, never replaced.
 *
 * Memory (Gabriel, 2026-12-26): the catalog used to decode the
 * whole 22k-question seed (32M chars retained) just to group
 * booklets, OOM-crashing Expo Go on the S24+. The index carries
 * only slot metadata; starting a booklet decodes only the
 * chunk(s) holding its slots, and opening the tab releases any
 * full-seed retention from bank/session fill first.
 */
import { isAnnulledQuestion, type Question } from "@study-platform/core";

import { saveQuestionCandidatesWithReport } from "../services/discovery-service";
import { listQuestions, type PracticeData } from "../services/learning-service";
import {
  buildPastExamCatalog,
  isolateBatchFailures,
  pastExamTimeLimitSeconds,
  type PastExamCandidate,
  type PastExamEntry,
} from "./past-exams-logic";
import { releaseSeedFillMemory } from "./practice-service";
import {
  loadQuestionSeedCandidatesByRef,
  seedCandidateToCandidate,
  seedSubjectName,
  type SeedCandidate,
} from "./question-seed-logic";

export type PastExamSlotItem =
  { kind: "seed"; externalId: string; chunkIndex: number } | { kind: "local"; question: Question };

export type PastExamCatalogEntry = PastExamEntry<PastExamSlotItem>;

type SeedSlotCandidate = PastExamCandidate<PastExamSlotItem>;

let seedSlotCandidatesCache: SeedSlotCandidate[] | null = null;
let seedSlotCandidatesLoad: Promise<SeedSlotCandidate[]> | null = null;

/**
 * Parse the generated slot index (lazy module, ~1 MB) into catalog
 * candidates in original seed order, so buildPastExamCatalog
 * sees exactly the sequence the full decode used to feed it
 * (local first, then seed; first seed copy wins a slot).
 */
async function loadSeedSlotCandidates(): Promise<SeedSlotCandidate[]> {
  if (seedSlotCandidatesCache) return seedSlotCandidatesCache;
  seedSlotCandidatesLoad ??= import("./past-exams-index")
    .then((index) => {
      const candidates: SeedSlotCandidate[] = [];
      for (const line of index.PAST_EXAM_INDEX_ENTRIES.split("\n")) {
        if (!line) continue;
        const [chunk, banca, year, source, annulled, externalId] = line.split("\t");
        if (!externalId) continue;
        const chunkIndex = Number(chunk);
        candidates.push({
          item: { kind: "seed", externalId, chunkIndex },
          externalId,
          bancaNome: index.PAST_EXAM_INDEX_BANCAS[Number(banca)] ?? null,
          year: Number(year) || null,
          sourceUrl:
            Number(source) >= 0 ? (index.PAST_EXAM_INDEX_SOURCES[Number(source)] ?? null) : null,
          local: false,
          annulled: annulled === "1",
        });
      }
      seedSlotCandidatesCache = candidates;
      return candidates;
    })
    .catch((error) => {
      seedSlotCandidatesLoad = null;
      throw error;
    });
  return seedSlotCandidatesLoad;
}

export async function loadPastExamCatalog(data: PracticeData): Promise<PastExamCatalogEntry[]> {
  // The tab must be light even after bank/fill decoded the seed:
  // drop that retention before building the catalog.
  releaseSeedFillMemory();
  const seed = await loadSeedSlotCandidates();
  const candidates: SeedSlotCandidate[] = [
    ...data.questions
      .filter((question) => question.provenanceTier === "official" && !question.deletedAt)
      .flatMap((question) => {
        const match = question.explanation?.match(/(?:^|\n)ref:([^\n]+)/);
        if (!match) return [];
        return [
          {
            item: { kind: "local", question } as PastExamSlotItem,
            externalId: match[1]!.trim(),
            bancaNome: question.banca,
            year: question.examYear,
            sourceUrl: null,
            local: true,
            annulled: isAnnulledQuestion(question),
          },
        ];
      }),
    ...seed,
  ];
  return buildPastExamCatalog(candidates);
}

export interface PreparedPastExam {
  entry: PastExamCatalogEntry;
  /** Materialized questions in original booklet order. */
  questions: Question[];
  /** Original number labels aligned with `questions` (`8`, `2b`). */
  originalNumbers: string[];
  /** Slots that could not be materialized (dedup/save failure). */
  droppedNumbers: string[];
  timeLimitSeconds: number;
  timeKind: "official" | "proportional" | "training";
}

export async function preparePastExam(entry: PastExamCatalogEntry): Promise<PreparedPastExam> {
  const byLabel = new Map<string, Question>();
  const seedRefs: { label: string; externalId: string; chunkIndex: number }[] = [];
  for (const slot of entry.slots) {
    if (slot.item.kind === "local") {
      byLabel.set(slot.label, slot.item.question);
    } else {
      seedRefs.push({
        label: slot.label,
        externalId: slot.item.externalId,
        chunkIndex: slot.item.chunkIndex,
      });
    }
  }
  // Decode only this booklet's rows from only its chunk(s); the
  // full seed is never materialized to start one exam.
  const decoded = await loadQuestionSeedCandidatesByRef(seedRefs);
  const seedGroups = new Map<string, { label: string; candidate: SeedCandidate }[]>();
  for (const ref of seedRefs) {
    const candidate = decoded.get(ref.externalId);
    if (!candidate) continue; // stale index row: slot drops, reported below
    const subjectName = seedSubjectName(candidate);
    const group = seedGroups.get(subjectName) ?? [];
    group.push({ label: ref.label, candidate });
    seedGroups.set(subjectName, group);
  }
  // One bank snapshot for every subject group, folded forward as
  // groups save: re-listing/re-normalizing the bank per group was
  // the delay before the first question.
  let existingSnapshot: Question[] | null = null;
  for (const [subjectName, group] of seedGroups) {
    const saveBatch = async (items: readonly { label: string; candidate: SeedCandidate }[]) => {
      existingSnapshot ??= await listQuestions({ includeQualityFlagged: true });
      const report = await saveQuestionCandidatesWithReport(
        items.map((item) => seedCandidateToCandidate(item.candidate)),
        { subjectId: null, subjectName, topicId: null, topicName: null },
        { existingQuestions: existingSnapshot },
      );
      const snapshotById = new Map<string, Question>();
      for (const question of existingSnapshot) snapshotById.set(question.id, question);
      for (const question of report.questions) snapshotById.set(question.id, question);
      existingSnapshot = [...snapshotById.values()];
      return report;
    };
    // One bad slot must never kill the booklet opening
    // (2026-12-26): a batch failure retries item by item, the
    // failing slot lands in droppedNumbers, the exam opens.
    // The failed batch may have saved a prefix, so refresh the
    // snapshot from the bank before the isolated retries.
    const { saved } = await isolateBatchFailures(group, saveBatch, async () => {
      existingSnapshot = await listQuestions({ includeQualityFlagged: true });
    });
    for (const { items, result: report } of saved) {
      for (const item of items) {
        const match = report.questions.find((question) =>
          question.explanation?.includes(`ref:${item.candidate.externalId}`),
        );
        if (match) {
          byLabel.set(item.label, match);
          continue;
        }
        // Repeated across years: dedup blocked the save because the
        // same question is already banked under another edition.
        // The slot still occupies its place through that banked
        // copy (same stem/options/key) — never silently dropped.
        // Guard: one question id cannot occupy two slots of the
        // same booklet (session state keys by id).
        const blocked = report.blockedDuplicates.find(
          (entry) => entry.candidate.externalId === item.candidate.externalId,
        );
        const fallback =
          blocked?.existing ??
          (blocked
            ? report.questions.find(
                (question) =>
                  question.prompt === item.candidate.prompt &&
                  question.type === "multiple_choice" &&
                  item.candidate.type === "multiple_choice" &&
                  JSON.stringify([...question.payload.options].sort()) ===
                    JSON.stringify(
                      [...(item.candidate.payload as { options: string[] }).options].sort(),
                    ) &&
                  ![...byLabel.values()].some((used) => used.id === question.id),
              )
            : undefined);
        if (
          fallback &&
          // An annulled slot never borrows a keyed copy (and a
          // keyed slot never borrows an annulled one).
          isAnnulledQuestion(fallback) === (item.candidate.annulled === true) &&
          ![...byLabel.values()].some((used) => used.id === fallback.id)
        ) {
          byLabel.set(item.label, fallback);
        }
      }
    }
  }
  const ordered = entry.slots
    .map((slot) => ({ label: slot.label, question: byLabel.get(slot.label) }))
    .filter((slot): slot is { label: string; question: Question } => Boolean(slot.question));
  const droppedNumbers = entry.slots
    .map((slot) => slot.label)
    .filter((label) => !byLabel.has(label));
  const time = pastExamTimeLimitSeconds(entry);
  return {
    entry,
    questions: ordered.map((slot) => slot.question),
    originalNumbers: ordered.map((slot) => slot.label),
    droppedNumbers,
    timeLimitSeconds: time.seconds,
    timeKind: time.kind,
  };
}
