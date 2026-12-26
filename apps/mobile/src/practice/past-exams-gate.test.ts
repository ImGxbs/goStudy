import { describe, expect, it } from "vitest";

import { MultipleChoicePayloadSchema, TrueFalsePayloadSchema } from "@study-platform/core";

import { buildPastExamCatalog, type PastExamCandidate } from "./past-exams-logic";
import {
  PAST_EXAM_INDEX_BANCAS,
  PAST_EXAM_INDEX_CHUNKS,
  PAST_EXAM_INDEX_ENTRIES,
  PAST_EXAM_INDEX_SEED_TOTAL,
  PAST_EXAM_INDEX_SOURCES,
} from "./past-exams-index";
import {
  loadQuestionSeedCandidatesByRef,
  QUESTION_SEED_CHUNK_COUNT,
  QUESTION_SEED_COUNT,
  releaseQuestionSeedMemory,
  seedCandidateToCandidate,
  seedSubjectName,
} from "./question-seed-logic";

/**
 * GATE: every booklet in the catalog must open (Gabriel,
 * 2026-12-26: "Não quero isso acontecendo mais, pode frustrar os
 * usuários").
 *
 * Three regressions landed the same day a banca was completed:
 * the catalog decoded the whole 22k seed and OOM-crashed Expo Go;
 * 8 rows carried redação instructions in the last alternative
 * (>2000 chars), so schema rejection aborted the whole booklet
 * opening; and decode-by-ref required compact tuple JSON while
 * newer chunks are spaced, so every booklet decoded 0 rows.
 *
 * This test simulates opening EVERY catalog booklet exactly the
 * way past-exams-service does — catalog from the precomputed slot
 * index, then decode only that booklet's refs by chunk+externalId
 * with the full-seed cache released so the chunk path is forced —
 * and checks every decoded slot against the materialization
 * validation (prompt bounds + MultipleChoicePayloadSchema, or
 * TrueFalsePayloadSchema for certo/errado booklets, + annulled/
 * gabarito consistency). Completing a banca regenerates
 * seed chunks and the index; if either side drifts, this gate
 * fails here instead of on a student's phone.
 *
 * Failures are collected across all booklets and reported once,
 * booklet + slot + reason, never first-failure abort: one run
 * must show the full damage of a bad regeneration.
 */
describe("past-exams gate: every booklet opens (2026-12-26)", () => {
  it("decodes and validates every slot of every catalog booklet", async () => {
    const failures: string[] = [];

    // Staleness guard: the index must describe the seed it ships
    // with. A banca completion that regenerates chunks without
    // regenerating the index (or vice versa) breaks opening.
    if (PAST_EXAM_INDEX_SEED_TOTAL !== QUESTION_SEED_COUNT) {
      failures.push(
        `index: PAST_EXAM_INDEX_SEED_TOTAL=${PAST_EXAM_INDEX_SEED_TOTAL} ` +
          `!== QUESTION_SEED_COUNT=${QUESTION_SEED_COUNT} (stale index or seed counts)`,
      );
    }
    if (PAST_EXAM_INDEX_CHUNKS !== QUESTION_SEED_CHUNK_COUNT) {
      failures.push(
        `index: PAST_EXAM_INDEX_CHUNKS=${PAST_EXAM_INDEX_CHUNKS} ` +
          `!== QUESTION_SEED_CHUNK_COUNT=${QUESTION_SEED_CHUNK_COUNT} (stale index)`,
      );
    }

    // Catalog candidates exactly as past-exams-service
    // loadSeedSlotCandidates builds them (seed side; a fresh
    // install has no local rows, so this is the opening path
    // every student hits first).
    type SlotRef = { externalId: string; chunkIndex: number };
    const candidates: PastExamCandidate<SlotRef>[] = [];
    for (const line of PAST_EXAM_INDEX_ENTRIES.split("\n")) {
      if (!line) continue;
      const [chunk, banca, year, source, annulled, externalId] = line.split("\t");
      if (!externalId) {
        failures.push(`index: malformed entry line ${JSON.stringify(line.slice(0, 120))}`);
        continue;
      }
      candidates.push({
        item: { externalId, chunkIndex: Number(chunk) },
        externalId,
        bancaNome: PAST_EXAM_INDEX_BANCAS[Number(banca)] ?? null,
        year: Number(year) || null,
        sourceUrl: Number(source) >= 0 ? (PAST_EXAM_INDEX_SOURCES[Number(source)] ?? null) : null,
        local: false,
        annulled: annulled === "1",
      });
    }

    const catalog = buildPastExamCatalog(candidates);
    const totalSlots = catalog.reduce((sum, entry) => sum + entry.slots.length, 0);
    // Sanity floors: a truncated/emptied index must fail loudly
    // instead of letting the gate pass vacuously over nothing.
    if (catalog.length <= 300) {
      failures.push(`catalog: only ${catalog.length} booklets (expected >300)`);
    }
    if (totalSlots <= 10_000) {
      failures.push(`catalog: only ${totalSlots} slots (expected >10000)`);
    }

    let completeBooklets = 0;
    let annulledSlots = 0;
    let multipleChoiceSlots = 0;
    let trueFalseSlots = 0;
    const uniqueRefs = new Set<string>();

    for (const entry of catalog) {
      if (entry.complete) completeBooklets += 1;
      if (entry.complete && entry.missingNumbers.length > 0) {
        failures.push(
          `${entry.id}: marked complete but missingNumbers=[${entry.missingNumbers.join(",")}]`,
        );
      }
      if (entry.complete && entry.available !== entry.expected) {
        failures.push(
          `${entry.id}: marked complete but available=${entry.available} ` +
            `!== expected=${entry.expected}`,
        );
      }
      if (entry.slots.length !== entry.available) {
        failures.push(`${entry.id}: slots=${entry.slots.length} !== available=${entry.available}`);
      }

      // Simulate opening: force the chunk decode path (never the
      // full-bank cache another surface may have warmed), then
      // decode exactly this booklet's refs.
      releaseQuestionSeedMemory();
      const refs = entry.slots.map((slot) => slot.item);
      let decoded: Awaited<ReturnType<typeof loadQuestionSeedCandidatesByRef>>;
      try {
        decoded = await loadQuestionSeedCandidatesByRef(refs);
      } catch (error) {
        failures.push(
          `${entry.id}: decode-by-ref threw: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }
      if (decoded.size !== entry.slots.length) {
        failures.push(
          `${entry.id}: decoded ${decoded.size} of ${entry.slots.length} slots ` +
            `(opening would drop ${entry.slots.length - decoded.size} question(s))`,
        );
      }

      for (const slot of entry.slots) {
        uniqueRefs.add(slot.item.externalId);
        if (slot.annulled) annulledSlots += 1;
        const where = `${entry.id} slot ${slot.label} (${slot.item.externalId})`;
        if (
          !Number.isInteger(slot.item.chunkIndex) ||
          slot.item.chunkIndex < 0 ||
          slot.item.chunkIndex >= QUESTION_SEED_CHUNK_COUNT
        ) {
          failures.push(`${where}: chunkIndex ${slot.item.chunkIndex} out of range`);
        }
        const candidate = decoded.get(slot.item.externalId);
        if (!candidate) {
          failures.push(`${where}: ref did not decode (stale index row or chunk scan miss)`);
          continue;
        }
        if (candidate.externalId !== slot.item.externalId) {
          failures.push(`${where}: decoded externalId ${candidate.externalId} !== slot ref`);
        }
        if (candidate.bancaNome !== entry.bancaNome) {
          failures.push(
            `${where}: decoded bancaNome ${JSON.stringify(candidate.bancaNome)} ` +
              `!== catalog banca ${JSON.stringify(entry.bancaNome)} (index drift)`,
          );
        }
        if (candidate.provenanceTier !== "official" || candidate.merged) {
          failures.push(
            `${where}: decoded provenanceTier=${candidate.provenanceTier} ` +
              `merged=${candidate.merged === true} (past-exam slots are official, unmerged)`,
          );
        }

        // Materialization input, as preparePastExam builds it:
        // conversion + subject grouping must not throw and must
        // yield a groupable subject.
        let materialized: ReturnType<typeof seedCandidateToCandidate>;
        try {
          materialized = seedCandidateToCandidate(candidate);
          if (!seedSubjectName(candidate).trim()) {
            failures.push(`${where}: seedSubjectName is empty (cannot group for saving)`);
          }
        } catch (error) {
          failures.push(
            `${where}: seedCandidateToCandidate threw: ` +
              `${error instanceof Error ? error.message : String(error)}`,
          );
          continue;
        }

        const promptLength =
          typeof materialized.prompt === "string" ? materialized.prompt.trim().length : -1;
        if (promptLength < 1 || promptLength > 10_000) {
          failures.push(`${where}: prompt trimmed length ${promptLength} outside 1..10000`);
        }
        // Annulled flags must agree between index and seed row,
        // whatever the question type.
        const candidateAnnulled = candidate.annulled === true;
        if (slot.annulled !== candidateAnnulled) {
          failures.push(
            `${where}: index annulled=${slot.annulled} !== seed annulled=${candidateAnnulled}`,
          );
        }

        if (materialized.type === "true_false") {
          trueFalseSlots += 1;
          // Certo/errado booklets (UnB/PAS) materialize as
          // true_false; validate against that schema instead.
          const payloadResult = TrueFalsePayloadSchema.safeParse(materialized.payload);
          if (!payloadResult.success) {
            for (const issue of payloadResult.error.issues) {
              failures.push(
                `${where}: payload ${issue.path.join(".") || "(root)"}: ${issue.message}`,
              );
            }
          }
          if (candidateAnnulled) {
            // TrueFalsePayload has no null-key representation, so
            // an annulled certo/errado slot could only open with
            // a fake gabarito — that must fail here, not ship.
            failures.push(
              `${where}: annulled true_false slot has no null-key representation ` +
                `(opening would present a fake gabarito)`,
            );
          }
          continue;
        }
        if (materialized.type !== "multiple_choice") {
          failures.push(
            `${where}: type ${JSON.stringify(materialized.type)} cannot materialize ` +
              `as a booklet question`,
          );
          continue;
        }
        multipleChoiceSlots += 1;
        const payloadResult = MultipleChoicePayloadSchema.safeParse(materialized.payload);
        if (!payloadResult.success) {
          for (const issue of payloadResult.error.issues) {
            failures.push(
              `${where}: payload ${issue.path.join(".") || "(root)"}: ${issue.message}`,
            );
          }
        }

        // Annulled consistency with the payload: correctIndex is
        // null exactly for an annulled slot — never a fake
        // gabarito, never a keyless question presented as
        // answerable.
        const payload = materialized.payload as { correctIndex?: unknown };
        if (candidateAnnulled && payload.correctIndex !== null) {
          failures.push(
            `${where}: annulled slot carries correctIndex=${JSON.stringify(payload.correctIndex)} ` +
              `(must be null)`,
          );
        }
        if (!candidateAnnulled && payload.correctIndex === null) {
          failures.push(`${where}: correctIndex is null but the slot is not annulled`);
        }
      }
    }

    releaseQuestionSeedMemory();
    // One self-reporting line so a seed/index regeneration shows
    // exactly what the gate covered, pass or fail.
    console.info(
      `past-exams gate: ${catalog.length} booklets (${completeBooklets} complete), ` +
        `${totalSlots} slots (${uniqueRefs.size} unique refs, ` +
        `${multipleChoiceSlots} multiple_choice, ${trueFalseSlots} true_false, ` +
        `${annulledSlots} annulled), ${failures.length} failure(s)`,
    );
    expect(catalog.length).toBeGreaterThan(0);
    if (failures.length > 0) {
      throw new Error(
        `Past-exams gate: ${failures.length} failure(s) across ` +
          `${catalog.length} booklets / ${totalSlots} slots — ` +
          `these booklets would not open cleanly:\n${failures.join("\n")}`,
      );
    }
  }, 300_000);
});
