/**
 * Teia B+ guided focus (Gabriel approved sketch, 2026-12-29):
 * no hero — the suggestion lives inside the map. One simple,
 * stated rule, in order:
 *   1. pending prerequisite of something already touched
 *      (dependent has evidence, prerequisite not consolidated);
 *   2. in-progress node of the chosen track (most recent first);
 *   3. first subject of the chosen track.
 * The chip always says the reason and never navigates by itself;
 * tapping it only focuses the node. Pure logic, no rendering.
 */
import type { ConceptNode } from "../catalog/concept-graph";
import {
  nodeById,
  type KnowledgeFilters,
  type KnowledgeNodeEvidence,
  type KnowledgeRelation,
} from "./knowledge-logic";

export type SuggestionReason = "pending_prerequisite" | "in_progress_track" | "first_track_subject";

export interface SuggestedFocus {
  nodeId: string;
  reason: SuggestionReason;
  /** For pending_prerequisite: the dependent the reason names. */
  dependentId: string | null;
}

const subjectOf = (node: ConceptNode) => node.subjectId ?? node.id;

export function suggestedFocus(input: {
  relations: readonly KnowledgeRelation[];
  evidence: ReadonlyMap<string, KnowledgeNodeEvidence>;
  trackSubjectIds: readonly string[];
}): SuggestedFocus | null {
  const { relations, evidence, trackSubjectIds } = input;
  const track = new Set(trackSubjectIds);
  const state = (id: string) => evidence.get(id)?.state ?? "no_evidence";

  // 1. Pending prerequisite: dependent touched, base not consolidated.
  // Track dependents first, then track bases, then catalog order.
  const pending = relations.filter(
    (relation) =>
      relation.type === "prerequisite" &&
      state(relation.toId) !== "no_evidence" &&
      state(relation.fromId) !== "consolidated",
  );
  const rank = (relation: KnowledgeRelation) => {
    const dependent = nodeById(relation.toId);
    const base = nodeById(relation.fromId);
    if (dependent && track.has(subjectOf(dependent))) return 0;
    if (base && track.has(subjectOf(base))) return 1;
    return 2;
  };
  const bestPending = [...pending].sort((a, b) => rank(a) - rank(b))[0];
  if (bestPending)
    return {
      nodeId: bestPending.fromId,
      reason: "pending_prerequisite",
      dependentId: bestPending.toId,
    };

  // 2. In-progress node of the track, most recent evidence first.
  const inProgress = [...evidence.values()]
    .filter((entry) => entry.state === "in_progress" || entry.state === "consolidating")
    .map((entry) => ({ entry, node: nodeById(entry.nodeId) }))
    .filter(
      (item): item is { entry: KnowledgeNodeEvidence; node: ConceptNode } =>
        item.node !== null && track.has(subjectOf(item.node)),
    )
    .sort((a, b) => (b.entry.lastEvidenceAt ?? "").localeCompare(a.entry.lastEvidenceAt ?? ""))[0];
  if (inProgress)
    return { nodeId: inProgress.node.id, reason: "in_progress_track", dependentId: null };

  // 3. First subject of the track (first visit lands here).
  const first = trackSubjectIds.find((id) => nodeById(id)?.kind === "subject");
  if (first) return { nodeId: first, reason: "first_track_subject", dependentId: null };
  return null;
}

/**
 * Peek sheet node: the bar is never dead. Selection wins, then the
 * last explored node (real history), then the suggestion (which
 * already falls back to the first track subject on first visit).
 */
export function resolvePeekNodeId(input: {
  selectedNodeId: string | null;
  history: readonly string[];
  suggestedNodeId: string | null;
}): string | null {
  if (input.selectedNodeId && nodeById(input.selectedNodeId)) return input.selectedNodeId;
  for (let index = input.history.length - 1; index >= 0; index -= 1) {
    const id = input.history[index]!;
    if (nodeById(id)) return id;
  }
  return input.suggestedNodeId && nodeById(input.suggestedNodeId) ? input.suggestedNodeId : null;
}

/** Active filter dimensions, for the glass filter badge. */
export function activeFilterCount(filters: KnowledgeFilters): number {
  return (
    (filters.subjectId ? 1 : 0) +
    (filters.state ? 1 : 0) +
    (filters.relationType ? 1 : 0) +
    (filters.explored !== "all" ? 1 : 0)
  );
}

/**
 * Track scope dimming: in "Minha trilha" overview, subjects outside
 * the track recede (level 2) while track subjects stay vivid;
 * "Tudo" lights the whole map. Selection neighborhood always wins
 * (the caller keeps direct nodes at level 0 before consulting this).
 */
export function trackDimLevel(input: {
  scope: "track" | "all";
  nodeSubjectId: string;
  trackSubjectIds: readonly string[];
  overview: boolean;
}): 0 | 2 {
  if (input.scope !== "track" || !input.overview) return 0;
  if (input.trackSubjectIds.length === 0) return 0;
  return input.trackSubjectIds.includes(input.nodeSubjectId) ? 0 : 2;
}
