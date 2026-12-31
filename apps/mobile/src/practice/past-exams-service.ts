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
  resolveFreshPastExamEntry,
  stalePastExamPackVersions,
  type PastExamCandidate,
  type PastExamBoardFormat,
  type PastExamEntry,
} from "./past-exams-logic";
import { parseContentPackBoards, parseContentPackPastExamIndex } from "./content-pack-logic";
import {
  loadActiveContentPacks,
  loadContentPackBoardsText,
  loadContentPackPastExamIndexText,
} from "./content-pack-store";
import { releaseSeedFillMemory } from "./practice-service";
import {
  PAST_EXAM_INDEX_BANCAS,
  PAST_EXAM_INDEX_ENTRIES,
  PAST_EXAM_INDEX_SOURCES,
} from "./past-exams-index";
import {
  loadQuestionSeedCandidatesByRef,
  seedCandidateToCandidate,
  seedSubjectName,
  type SeedCandidate,
} from "./question-seed-logic";

export type PastExamSlotItem =
  | { kind: "seed"; externalId: string; chunkIndex: number; packVersion?: number | undefined }
  | { kind: "local"; question: Question };

export type PastExamCatalogEntry = PastExamEntry<PastExamSlotItem>;

type SeedSlotCandidate = PastExamCandidate<PastExamSlotItem>;

let seedSlotCandidatesCache: SeedSlotCandidate[] | null = null;

/**
 * Parse the generated slot index into catalog candidates in
 * original seed order, so buildPastExamCatalog sees exactly the
 * sequence the full decode used to feed it (local first, then
 * seed; first seed copy wins a slot).
 *
 * The index is a STATIC import on purpose (2026-12-27): as a
 * lazy split bundle it was fetched from the dev server on first
 * use in Expo Go, and the tunnel dropped at that moment twice
 * in one night (00:42 and 00:50 BRT) — retrying the import did
 * not save it, because a failed split-bundle load is not
 * reliably re-fetched by Metro and each restart also cold-
 * bundles for ~55s. The catalog must paint with zero network:
 * the index rides in the main bundle (~1.3M chars, versus the
 * 32M-char full-seed retention it replaced). Seed chunks stay
 * lazy; only starting a booklet fetches one, with retry.
 */
function loadSeedSlotCandidates(): SeedSlotCandidate[] {
  if (seedSlotCandidatesCache) return seedSlotCandidatesCache;
  const candidates: SeedSlotCandidate[] = [];
  for (const line of PAST_EXAM_INDEX_ENTRIES.split("\n")) {
    if (!line) continue;
    const [chunk, banca, year, source, annulled, externalId] = line.split("\t");
    if (!externalId) continue;
    candidates.push({
      item: { kind: "seed", externalId, chunkIndex: Number(chunk) },
      externalId,
      bancaNome: PAST_EXAM_INDEX_BANCAS[Number(banca)] ?? null,
      year: Number(year) || null,
      sourceUrl: Number(source) >= 0 ? (PAST_EXAM_INDEX_SOURCES[Number(source)] ?? null) : null,
      local: false,
      annulled: annulled === "1",
    });
  }
  seedSlotCandidatesCache = candidates;
  return candidates;
}

/**
 * Catalog cache (lag fix, Gabriel 2026-12-31): the section
 * effect depends on `data`, whose identity changes on every
 * attempt save — rebuilding meant re-parsing every pack index
 * (CEFET v1–v5 + IFSC ≈ 3.7k slots) and re-filtering the seed
 * index on the JS thread. Keyed by installed content version +
 * saved-question count; a pack install/clear changes the
 * version, materializing a booklet changes the count.
 */
let catalogCache: { key: string; catalog: PastExamCatalogEntry[] } | null = null;

export async function loadPastExamCatalog(
  data: PracticeData,
  options: { force?: boolean } = {},
): Promise<PastExamCatalogEntry[]> {
  // QA 2026-12-31: count+version alone served pre-heal local
  // rows after a pack refresh changed content in place. The
  // key carries a cheap revision hash of official rows
  // (id+updatedAt), so any content change rebuilds.
  let revision = 0;
  for (const question of data.questions) {
    if (question.provenanceTier !== "official") continue;
    const stamp = `${question.id}:${question.updatedAt ?? ""}`;
    for (let i = 0; i < stamp.length; i += 1) {
      revision = (revision * 31 + stamp.charCodeAt(i)) | 0;
    }
  }
  const cacheKey = `${loadActiveContentPacks()?.version ?? 0}:${data.questions.length}:${revision}`;
  if (!options.force && catalogCache?.key === cacheKey) return catalogCache.catalog;
  // The tab must be light even after bank/fill decoded the seed:
  // drop that retention before building the catalog.
  releaseSeedFillMemory();
  const seed = loadSeedSlotCandidates();
  // Content packs: delta slots join the catalog; tombstoned
  // embedded slots leave it (a replacement slot with the same
  // external id arrives through the pack delta and wins).
  const activePacks = loadActiveContentPacks();
  const tombstoned = new Set<string>();
  const packCandidates: SeedSlotCandidate[] = [];
  const boardFormats: PastExamBoardFormat[] = [];
  for (const pack of [...(activePacks?.packs ?? [])].sort((a, b) => b.version - a.version)) {
    for (const tombstone of pack.tombstones) tombstoned.add(tombstone.externalId);
    // Board format metadata rides in the pack: completeness
    // seal + official timer for a board with no code branch.
    const boardsText = await loadContentPackBoardsText(pack);
    if (boardsText) boardFormats.push(...(parseContentPackBoards(boardsText) ?? []));
    const indexText = await loadContentPackPastExamIndexText(pack);
    if (!indexText) continue;
    for (const slot of parseContentPackPastExamIndex(indexText, pack.version, pack.chunks.length)) {
      packCandidates.push({
        item: {
          kind: "seed",
          externalId: slot.externalId,
          chunkIndex: slot.chunkIndex,
          packVersion: slot.packVersion,
        },
        externalId: slot.externalId,
        bancaNome: slot.bancaNome,
        year: slot.year,
        sourceUrl: slot.sourceUrl,
        local: false,
        annulled: slot.annulled,
      });
    }
  }
  // Tombstoned embedded slots always leave; a replacement with
  // the same external id is the pack candidate below.
  const seedVisible = seed.filter((candidate) => !tombstoned.has(candidate.externalId));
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
    // Pack slots win their slot over the embedded copy, newest
    // pack first (first candidate wins a slot in the catalog
    // builder): v2/v3 repairs must reach Provas anteriores,
    // not the pre-repair v1 rows (Gabriel, 2026-12-31).
    ...packCandidates,
    ...seedVisible,
  ];
  const catalog = buildPastExamCatalog(candidates, { boardFormats });
  catalogCache = { key: cacheKey, catalog };
  return catalog;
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

export async function preparePastExam(
  entry: PastExamCatalogEntry,
  options: { freshRetry?: boolean } = {},
): Promise<PreparedPastExam> {
  // Stale catalog guard (Gabriel, 2026-12-31): a catalog built
  // before "Limpar banco local" points at pack files that no
  // longer exist; decoding yields nothing and the tap died
  // silently. Rebuild the catalog against the bank as it is
  // now and open the same booklet from there (embedded partial
  // after a clear, labeled partial). Local slots are not lost:
  // seed slots materialize through the dedup save path, which
  // matches already-saved copies by provenance ref.
  if (!options.freshRetry) {
    const activeVersions = (loadActiveContentPacks()?.packs ?? []).map((pack) => pack.version);
    if (stalePastExamPackVersions(entry, activeVersions).length > 0) {
      const freshCatalog = await loadPastExamCatalog(
        { questions: [] } as unknown as PracticeData,
        { force: true },
      );
      const freshEntry = resolveFreshPastExamEntry(entry, freshCatalog);
      if (freshEntry && freshEntry.available >= 5) {
        return preparePastExam(freshEntry, { freshRetry: true });
      }
    }
  }
  const byLabel = new Map<string, Question>();
  const seedRefs: {
    label: string;
    externalId: string;
    chunkIndex: number;
    packVersion?: number | undefined;
  }[] = [];
  for (const slot of entry.slots) {
    if (slot.item.kind === "local") {
      byLabel.set(slot.label, slot.item.question);
    } else {
      seedRefs.push({
        label: slot.label,
        externalId: slot.item.externalId,
        chunkIndex: slot.item.chunkIndex,
        packVersion: slot.item.packVersion,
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
  // Last-resort stale guard (Gabriel, 2026-12-31, CEFET-MG
  // still not opening after the version-based guard): whatever
  // made this entry's slots undecodable — pack files gone,
  // pointer/cache disagreement, a catalog built in a previous
  // app state — a booklet that materializes almost nothing
  // must rebuild the catalog against the bank as it is NOW and
  // open the same booklet from there, never die on the tap.
  if (ordered.length < 5 && !options.freshRetry) {
    const freshCatalog = await loadPastExamCatalog(
      { questions: [] } as unknown as PracticeData,
      { force: true },
    );
    const freshEntry = resolveFreshPastExamEntry(entry, freshCatalog);
    if (freshEntry && freshEntry.available >= 5) {
      return preparePastExam(freshEntry, { freshRetry: true });
    }
  }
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
