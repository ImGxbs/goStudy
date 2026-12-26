/**
 * Past exams service (0.3.1): build the audited catalog from the
 * embedded official seed + locally saved official questions, and
 * materialize one booklet in original order through the normal
 * save path (dedup + provenance) so attempts/exam history work on
 * real rows. Nothing is fetched and nothing is invented: slots
 * that fail to materialize are reported, never replaced.
 */
import { isAnnulledQuestion, type Question } from "@study-platform/core";

import { saveQuestionCandidatesWithReport } from "../services/discovery-service";
import type { PracticeData } from "../services/learning-service";
import {
  buildPastExamCatalog,
  pastExamTimeLimitSeconds,
  type PastExamEntry,
} from "./past-exams-logic";
import {
  loadQuestionSeedCandidates,
  seedCandidateToCandidate,
  seedSubjectName,
  type SeedCandidate,
} from "./question-seed-logic";

export type PastExamSlotItem =
  { kind: "seed"; candidate: SeedCandidate } | { kind: "local"; question: Question };

export type PastExamCatalogEntry = PastExamEntry<PastExamSlotItem>;

export async function loadPastExamCatalog(data: PracticeData): Promise<PastExamCatalogEntry[]> {
  const seed = await loadQuestionSeedCandidates();
  const candidates = [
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
    ...seed
      .filter((candidate) => candidate.provenanceTier === "official" && !candidate.merged)
      .map((candidate) => ({
        item: { kind: "seed", candidate } as PastExamSlotItem,
        externalId: candidate.externalId,
        bancaNome: candidate.bancaNome,
        year: candidate.year,
        sourceUrl: candidate.sourceUrl,
        local: false,
        annulled: candidate.annulled === true,
      })),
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
  const seedGroups = new Map<string, { label: string; candidate: SeedCandidate }[]>();
  for (const slot of entry.slots) {
    if (slot.item.kind === "local") {
      byLabel.set(slot.label, slot.item.question);
    } else {
      const subjectName = seedSubjectName(slot.item.candidate);
      const group = seedGroups.get(subjectName) ?? [];
      group.push({ label: slot.label, candidate: slot.item.candidate });
      seedGroups.set(subjectName, group);
    }
  }
  for (const [subjectName, group] of seedGroups) {
    const report = await saveQuestionCandidatesWithReport(
      group.map((item) => seedCandidateToCandidate(item.candidate)),
      { subjectId: null, subjectName, topicId: null, topicName: null },
    );
    for (const item of group) {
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
