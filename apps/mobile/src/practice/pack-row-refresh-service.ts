/**
 * Saved-row refresh from installed content packs (Gabriel,
 * 2026-12-31, fix A): a newer pack must heal questions the
 * student already materialized from an older, defective pack —
 * same row id, attempts/favorite/note/tags/lists preserved,
 * user-edited rows never overwritten. Runs after a pack install
 * AND on an up-to-date check, so devices that installed the
 * corrected pack before this code existed heal on the next
 * "Verificar atualizações" without clearing anything.
 * Idempotent and best-effort: any failure leaves the bank as it
 * was and never blocks studying or the pack check itself.
 */
import { normalizeSearchText } from "@study-platform/core";

import { loadSubjectNames } from "../services/content-service";
import { candidateProvenance } from "../services/discovery-logic";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { listQuestions, replaceQuestionContent } from "../services/learning-service";
import { loadActiveContentPacks, loadContentPackChunkTexts } from "./content-pack-store";
import { planPackRowRefresh, type PackRowCandidate } from "./pack-row-refresh-logic";
import {
  decodeQuestionSeedPart,
  seedCandidateToCandidate,
  seedSubjectName,
  type SeedCandidate,
} from "./question-seed-logic";

export interface PackRowRefreshResult {
  /** Saved rows whose content was replaced from the pack. */
  refreshed: number;
  /** Installed pack version the refresh ran against (0 = none). */
  packVersion: number;
}

export async function refreshSavedRowsFromInstalledPacks(): Promise<PackRowRefreshResult> {
  const active = loadActiveContentPacks();
  if (!active) return { refreshed: 0, packVersion: 0 };
  try {
    const packRows: SeedCandidate[] = [];
    for (const pack of active.packs) {
      for (const chunkText of await loadContentPackChunkTexts(pack)) {
        packRows.push(...decodeQuestionSeedPart(chunkText));
      }
    }
    if (packRows.length === 0) return { refreshed: 0, packVersion: active.version };
    const saved = await listQuestions({ includeQualityFlagged: true });
    const updates = planPackRowRefresh(saved, packRows as PackRowCandidate[]);
    if (updates.length === 0) return { refreshed: 0, packVersion: active.version };

    // Subject corrections ride along (CEFET 2026 Q39–44 were
    // Ciências, are Geografia): resolve the pack row's subject
    // name against the profile's subjects; unknown name keeps
    // the row's current subject, never invents one.
    const subjectNames = await loadSubjectNames().catch(() => ({}) as Record<string, string>);
    const subjectIdByName = new Map(
      Object.entries(subjectNames).map(([id, name]) => [normalizeSearchText(name), id]),
    );
    const savedById = new Map(saved.map((question) => [question.id, question]));
    const seedByRef = new Map(packRows.map((row) => [row.externalId, row]));

    let refreshed = 0;
    for (const update of updates) {
      const existing = savedById.get(update.questionId);
      const seed = seedByRef.get(update.ref);
      if (!existing || !seed) continue;
      const { provenanceTier, sourceName } = candidateProvenance(seedCandidateToCandidate(seed));
      const subjectId =
        subjectIdByName.get(normalizeSearchText(seedSubjectName(seed))) ?? existing.subjectId;
      await replaceQuestionContent(
        update.questionId,
        {
          subjectId,
          topicId: subjectId === existing.subjectId ? existing.topicId : null,
          type: update.candidate.type,
          prompt: update.candidate.prompt,
          explanation: update.explanation,
          difficulty: update.candidate.difficulty,
          payload: update.candidate.payload,
          source: "imported",
          aiProvider: update.candidate.providerId,
          aiModel: update.candidate.license,
          banca: update.candidate.bancaNome,
          examYear: update.candidate.year,
          area: update.candidate.area,
          provenanceTier,
          sourceName,
        },
        { subjectId },
      );
      refreshed += 1;
    }
    return { refreshed, packVersion: active.version };
  } catch (error) {
    logBestEffortFailure("pack_row_refresh_failed", error);
    return { refreshed: 0, packVersion: active.version };
  }
}
