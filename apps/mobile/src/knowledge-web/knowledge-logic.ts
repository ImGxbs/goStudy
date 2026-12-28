import { normalizeSearchText } from "@study-platform/core";
import { CATALOG_SUBJECTS, CATALOG_VERSION } from "../catalog/catalog-data";
import { CONCEPT_GRAPH, type ConceptNode } from "../catalog/concept-graph";

export type KnowledgeRelationType = "prerequisite" | "complementary" | "interdisciplinary";
export type KnowledgeValidationStatus = "proposed" | "validated" | "rejected";
export type LearningState = "no_evidence" | "in_progress" | "consolidating" | "consolidated";
export type EvidenceScope = "subtopic" | "module" | "subject" | "none";

export interface KnowledgeRelation {
  id: string;
  fromId: string;
  toId: string;
  type: KnowledgeRelationType;
  justification: { "pt-BR": string; "en-US": string };
  provenance: string;
  validationStatus: KnowledgeValidationStatus;
  editorialReviewed: boolean;
}
export interface KnowledgeExplanation {
  nodeId: string;
  overview: { "pt-BR": string; "en-US": string };
  whyItMatters: { "pt-BR": string; "en-US": string };
}
export interface KnowledgePackage {
  format: "gostudy-knowledge";
  packageVersion: number;
  catalogVersion: number;
  minCatalogVersion: number;
  maxCatalogVersion: number;
  publishedAt: string;
  relations: KnowledgeRelation[];
  explanations: KnowledgeExplanation[];
}
export interface KnowledgeNodeEvidence {
  nodeId: string;
  state: LearningState;
  scope: EvidenceScope;
  attempts: number;
  distinctQuestions: number;
  lastEvidenceAt: string | null;
  lessonsCompleted: number;
  lessonsTotal: number;
  flashcardsDue: number;
  flashcardsTotal: number;
}
export interface KnowledgeFilters {
  subjectId: string | null;
  state: LearningState | null;
  relationType: KnowledgeRelationType | null;
  explored: "all" | "explored" | "unexplored";
}
export interface KnowledgePersonalState {
  version: 1;
  catalogVersion: number;
  exploredNodeIds: string[];
  history: string[];
  selectedNodeId: string | null;
  expandedSubjectId: string | null;
  expandedModuleId: string | null;
  filters: KnowledgeFilters;
  view: { scale: number; x: number; y: number };
  learningStates: Record<string, { state: LearningState; scope: EvidenceScope }>;
  unresolvedNodeIds: string[];
}
export const DEFAULT_KNOWLEDGE_FILTERS: KnowledgeFilters = {
  subjectId: null,
  state: null,
  relationType: null,
  explored: "all",
};
export const emptyPersonalState = (): KnowledgePersonalState => ({
  version: 1,
  catalogVersion: CATALOG_VERSION,
  exploredNodeIds: [],
  history: [],
  selectedNodeId: null,
  expandedSubjectId: null,
  expandedModuleId: null,
  filters: { ...DEFAULT_KNOWLEDGE_FILTERS },
  view: { scale: 0.45, x: 0, y: 0 },
  learningStates: {},
  unresolvedNodeIds: [],
});

export const knowledgeNodes = (): ConceptNode[] => CONCEPT_GRAPH.nodes;
export const nodeById = (id: string | null | undefined) =>
  id ? (CONCEPT_GRAPH.byId.get(id) ?? null) : null;
export function parentId(node: ConceptNode): string | null {
  if (node.kind === "submodule") return node.moduleId;
  if (node.kind === "module") return node.subjectId;
  return null;
}
export function childrenOf(id: string): ConceptNode[] {
  const node = nodeById(id);
  if (!node) return [];
  if (node.kind === "subject")
    return CONCEPT_GRAPH.nodes.filter((n) => n.kind === "module" && n.subjectId === id);
  if (node.kind === "module")
    return CONCEPT_GRAPH.nodes
      .filter((n) => n.kind === "submodule" && n.moduleId === id)
      .sort((a, b) => a.submoduleIndex - b.submoduleIndex);
  return [];
}
/* Precomputed once: rendering a graph must never rescan the whole
 * catalog per node (that was a measured lag source). */
const NODE_NAME_MAP = new Map<string, { "pt-BR": string; "en-US": string }>();
for (const subject of CATALOG_SUBJECTS) {
  NODE_NAME_MAP.set(subject.id, subject.name);
  for (const mod of subject.modules) {
    NODE_NAME_MAP.set(mod.id, mod.name);
    for (const sub of mod.subtopics) NODE_NAME_MAP.set(sub.id, sub.name);
  }
}
export function localizedNodeName(node: ConceptNode, locale: string): string {
  return NODE_NAME_MAP.get(node.id)?.[locale === "en-US" ? "en-US" : "pt-BR"] ?? node.name;
}
/**
 * Display name with Ensino Fundamental disambiguation. Several EF
 * subjects share their name with the high-school subject
 * (Português, Matemática, História, Geografia, Inglês), so every
 * surface — node label, search, list, sheet, breadcrumb — must use
 * this, never the bare name.
 */
export function displayNodeName(node: ConceptNode, locale: string): string {
  const name = localizedNodeName(node, locale);
  const subjectId = node.subjectId ?? node.id;
  return subjectId.endsWith("-ef") ? `${name} (EF)` : name;
}
export function displaySubjectName(subjectId: string | null, locale: string): string {
  const node = nodeById(subjectId);
  return node ? displayNodeName(node, locale) : "";
}
const SUBJECT_PALETTE = [
  "#FF2D96",
  "#913CFF",
  "#FF8C00",
  "#00A6A6",
  "#2E7D32",
  "#1565C0",
  "#6A1B9A",
  "#AD1457",
  "#00838F",
  "#558B2F",
  "#283593",
  "#EF6C00",
  "#5E35B1",
  "#00695C",
  "#C62828",
  "#4527A0",
  "#0277BD",
  "#9E9D24",
  "#6D4C41",
  "#00897B",
  "#7B1FA2",
  "#D84315",
  "#3949AB",
  "#43A047",
  "#8E24AA",
  "#00ACC1",
  "#FB8C00",
  "#7CB342",
  "#26A69A",
  "#EC407A",
] as const;
const SUBJECT_COLOR_MAP = new Map(
  CATALOG_SUBJECTS.map((s, i) => [s.id, SUBJECT_PALETTE[i % SUBJECT_PALETTE.length]!]),
);
export function subjectColor(subjectId: string | null): string {
  return (subjectId ? SUBJECT_COLOR_MAP.get(subjectId) : undefined) ?? SUBJECT_PALETTE[0];
}
/** Relation degree per node id, computed once per package. */
export function relationDegreeMap(relations: readonly KnowledgeRelation[]): Map<string, number> {
  const degree = new Map<string, number>();
  for (const relation of relations) {
    degree.set(relation.fromId, (degree.get(relation.fromId) ?? 0) + 1);
    degree.set(relation.toId, (degree.get(relation.toId) ?? 0) + 1);
  }
  return degree;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}
export function validateKnowledgePackage(pkg: unknown): ValidationResult {
  const errors: string[] = [];
  if (!pkg || typeof pkg !== "object") return { valid: false, errors: ["package_not_object"] };
  const p = pkg as Partial<KnowledgePackage>;
  if (p.format !== "gostudy-knowledge") errors.push("invalid_format");
  if (!Number.isInteger(p.packageVersion) || (p.packageVersion ?? 0) < 1)
    errors.push("invalid_package_version");
  if (!Number.isInteger(p.catalogVersion)) errors.push("invalid_catalog_version");
  if (
    !Number.isInteger(p.minCatalogVersion) ||
    !Number.isInteger(p.maxCatalogVersion) ||
    CATALOG_VERSION < (p.minCatalogVersion ?? Infinity) ||
    CATALOG_VERSION > (p.maxCatalogVersion ?? -Infinity)
  )
    errors.push("incompatible_catalog_version");
  if (!Array.isArray(p.relations)) errors.push("relations_not_array");
  if (!Array.isArray(p.explanations)) errors.push("explanations_not_array");
  const relations = Array.isArray(p.relations) ? p.relations : [];
  const ids = new Set<string>();
  const semantic = new Set<string>();
  const prereqEdges = new Map<string, string[]>();
  for (const raw of relations) {
    const r = raw as Partial<KnowledgeRelation>;
    const label = typeof r.id === "string" ? r.id : "unknown";
    if (!r.id || ids.has(r.id)) errors.push(`duplicate_or_missing_id:${label}`);
    if (r.id) ids.add(r.id);
    const from = nodeById(r.fromId);
    const to = nodeById(r.toId);
    if (!from) errors.push(`missing_from:${label}`);
    if (!to) errors.push(`missing_to:${label}`);
    if (r.fromId && r.fromId === r.toId) errors.push(`self_relation:${label}`);
    if (!["prerequisite", "complementary", "interdisciplinary"].includes(r.type ?? ""))
      errors.push(`invalid_type:${label}`);
    if (!r.justification?.["pt-BR"]?.trim() || !r.justification?.["en-US"]?.trim())
      errors.push(`missing_justification:${label}`);
    if (!r.provenance?.trim()) errors.push(`missing_provenance:${label}`);
    if (r.validationStatus !== "validated") errors.push(`not_validated:${label}`);
    if (r.type === "prerequisite" && r.editorialReviewed !== true)
      errors.push(`prerequisite_not_reviewed:${label}`);
    if (r.type === "interdisciplinary" && from && to && from.subjectId === to.subjectId)
      errors.push(`interdisciplinary_same_subject:${label}`);
    if (r.type === "complementary" && from && to && from.subjectId !== to.subjectId)
      errors.push(`complementary_cross_subject:${label}`);
    if (r.fromId && r.toId && r.type) {
      const key =
        r.type === "prerequisite"
          ? `${r.type}:${r.fromId}->${r.toId}`
          : `${r.type}:${[r.fromId, r.toId].sort().join("<->")}`;
      if (semantic.has(key)) errors.push(`duplicate_relation:${label}`);
      semantic.add(key);
      if (r.type === "prerequisite") {
        prereqEdges.set(r.fromId, [...(prereqEdges.get(r.fromId) ?? []), r.toId]);
        if (semantic.has(`prerequisite:${r.toId}->${r.fromId}`))
          errors.push(`contradictory_prerequisite:${label}`);
      }
    }
  }
  // Cycle detection (DFS colors).
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (id: string): boolean => {
    color.set(id, 1);
    for (const next of prereqEdges.get(id) ?? []) {
      if (color.get(next) === 1) return true;
      if (!color.get(next) && visit(next)) return true;
    }
    color.set(id, 2);
    return false;
  };
  for (const id of prereqEdges.keys())
    if (!color.get(id) && visit(id)) {
      errors.push("prerequisite_cycle");
      break;
    }
  const explanationIds = new Set<string>();
  for (const raw of Array.isArray(p.explanations) ? p.explanations : []) {
    const e = raw as Partial<KnowledgeExplanation>;
    if (!e.nodeId || !nodeById(e.nodeId))
      errors.push(`explanation_missing_node:${e.nodeId ?? "unknown"}`);
    if (e.nodeId && explanationIds.has(e.nodeId)) errors.push(`duplicate_explanation:${e.nodeId}`);
    if (e.nodeId) explanationIds.add(e.nodeId);
    if (!e.overview?.["pt-BR"]?.trim() || !e.whyItMatters?.["pt-BR"]?.trim())
      errors.push(`explanation_incomplete:${e.nodeId ?? "unknown"}`);
  }
  return { valid: errors.length === 0, errors };
}

export function publishedRelations(pkg: KnowledgePackage): KnowledgeRelation[] {
  return validateKnowledgePackage(pkg).valid
    ? pkg.relations.filter((r) => r.validationStatus === "validated")
    : [];
}
export function relationsForNode(relations: readonly KnowledgeRelation[], nodeId: string) {
  return relations.filter((r) => r.fromId === nodeId || r.toId === nodeId);
}

/**
 * A subject-level edge derived from one or more subtopic relations.
 * `fromSubjectId`/`toSubjectId` preserve direction only for
 * prerequisites (`directed: true`); for the other types the pair is
 * stored in sorted order so A-B and B-A aggregate into one edge.
 * `representativeRelation` is the member relation with the smallest
 * id, which keeps the result independent of input ordering.
 */
export interface AggregatedSubjectRelation {
  id: string;
  fromSubjectId: string;
  toSubjectId: string;
  type: KnowledgeRelationType;
  directed: boolean;
  count: number;
  relationIds: string[];
  representativeRelation: KnowledgeRelation;
}

/**
 * Derive unique subject-pair + type relations from subtopic
 * relations, for the overview map where only subjects are drawn.
 * Same-subject relations (including every complementary relation)
 * and relations pointing at unknown nodes are skipped.
 */
export function aggregatedSubjectRelations(
  relations: readonly KnowledgeRelation[],
): AggregatedSubjectRelation[] {
  const byKey = new Map<string, AggregatedSubjectRelation>();
  for (const relation of relations) {
    const from = nodeById(relation.fromId);
    const to = nodeById(relation.toId);
    if (!from || !to) continue;
    const fromSubjectId = from.subjectId ?? from.id;
    const toSubjectId = to.subjectId ?? to.id;
    if (fromSubjectId === toSubjectId) continue;
    const directed = relation.type === "prerequisite";
    const [pairFrom, pairTo] = directed
      ? [fromSubjectId, toSubjectId]
      : [fromSubjectId, toSubjectId].sort();
    const id = directed
      ? `subject:${relation.type}:${pairFrom}->${pairTo}`
      : `subject:${relation.type}:${pairFrom}<->${pairTo}`;
    const existing = byKey.get(id);
    if (!existing) {
      byKey.set(id, {
        id,
        fromSubjectId: pairFrom!,
        toSubjectId: pairTo!,
        type: relation.type,
        directed,
        count: 1,
        relationIds: [relation.id],
        representativeRelation: relation,
      });
    } else {
      existing.count += 1;
      existing.relationIds.push(relation.id);
      if (relation.id < existing.representativeRelation.id)
        existing.representativeRelation = relation;
    }
  }
  return [...byKey.values()]
    .map((aggregate) => ({ ...aggregate, relationIds: [...aggregate.relationIds].sort() }))
    .sort(
      (a, b) =>
        a.fromSubjectId.localeCompare(b.fromSubjectId) ||
        a.toSubjectId.localeCompare(b.toSubjectId) ||
        a.type.localeCompare(b.type),
    );
}
export function coverageBySubject(relations: readonly KnowledgeRelation[]) {
  const covered = new Set<string>();
  for (const r of relations) {
    covered.add(r.fromId);
    covered.add(r.toId);
  }
  return new Map(
    CATALOG_SUBJECTS.map((s) => {
      const subs = s.modules.flatMap((m) => m.subtopics);
      const hit = subs.filter((x) => covered.has(x.id)).length;
      return [s.id, { covered: hit, total: subs.length, partial: hit < subs.length }];
    }),
  );
}

export interface SearchGroup {
  subjectId: string;
  subjectName: string;
  nodes: ConceptNode[];
}
export function searchKnowledge(query: string, locale = "pt-BR", limit = 60): SearchGroup[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const scored: { node: ConceptNode; score: number }[] = [];
  for (const node of CONCEPT_GRAPH.nodes) {
    const name = normalizeSearchText(localizedNodeName(node, locale));
    const pt = normalizeSearchText(node.name);
    let score = -1;
    if (name === q || pt === q) score = 100;
    else if (name.startsWith(q) || pt.startsWith(q)) score = 80;
    else if (name.includes(q) || pt.includes(q)) score = 60;
    else if (node.aliases.some((a) => a.phrase === q)) score = 55;
    else if (node.aliases.some((a) => a.phrase.includes(q) || q.includes(a.phrase))) score = 40;
    else if (q.split(" ").every((token) => name.includes(token))) score = 30;
    if (score >= 0) scored.push({ node, score });
  }
  scored.sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name));
  const groups = new Map<string, SearchGroup>();
  for (const { node } of scored.slice(0, limit)) {
    const subjectId = node.subjectId ?? node.id;
    const group = groups.get(subjectId) ?? {
      subjectId,
      subjectName: displaySubjectName(subjectId, locale) || node.subjectName,
      nodes: [],
    };
    group.nodes.push(node);
    groups.set(subjectId, group);
  }
  return [...groups.values()];
}

/**
 * Ids touched by a relation type, including module/subject
 * ancestors. Relations live at subtopic level; without ancestors
 * a relation-type filter would blank the subject overview and
 * the module ring (their node ids are never relation endpoints).
 */
export function relationTypeNodeIds(
  relations: readonly KnowledgeRelation[],
  type: KnowledgeRelationType,
): Set<string> {
  const ids = new Set<string>();
  for (const relation of relations) {
    if (relation.type !== type) continue;
    for (const endpointId of [relation.fromId, relation.toId]) {
      ids.add(endpointId);
      const endpoint = nodeById(endpointId);
      if (endpoint?.moduleId) ids.add(endpoint.moduleId);
      if (endpoint?.subjectId) ids.add(endpoint.subjectId);
    }
  }
  return ids;
}

/** Explored ids plus their module/subject ancestors. */
export function exploredWithAncestors(explored: ReadonlySet<string>): Set<string> {
  const ids = new Set<string>();
  for (const id of explored) {
    ids.add(id);
    const node = nodeById(id);
    if (node?.moduleId) ids.add(node.moduleId);
    if (node?.subjectId) ids.add(node.subjectId);
  }
  return ids;
}

/**
 * Filters adjusted so an explicitly selected node (search result,
 * recommendation, history, relation target) can never be hidden
 * by a stale filter: incompatible dimensions are relaxed, the
 * subject dimension follows the node. Compatible filters stay.
 */
export function filtersForSelectedNode(
  node: ConceptNode,
  filters: KnowledgeFilters,
  evidence: ReadonlyMap<string, KnowledgeNodeEvidence>,
  relations: readonly KnowledgeRelation[],
  explored: ReadonlySet<string>,
): KnowledgeFilters {
  const subjectId = node.subjectId ?? node.id;
  return {
    subjectId: filters.subjectId && filters.subjectId !== subjectId ? subjectId : filters.subjectId,
    state:
      filters.state && (evidence.get(node.id)?.state ?? "no_evidence") !== filters.state
        ? null
        : filters.state,
    relationType:
      filters.relationType && !relationTypeNodeIds(relations, filters.relationType).has(node.id)
        ? null
        : filters.relationType,
    explored:
      (filters.explored === "explored" && !explored.has(node.id)) ||
      (filters.explored === "unexplored" && explored.has(node.id))
        ? "all"
        : filters.explored,
  };
}

export function nodeMatchesFilters(
  node: ConceptNode,
  filters: KnowledgeFilters,
  evidence: ReadonlyMap<string, KnowledgeNodeEvidence>,
  relations: readonly KnowledgeRelation[],
  explored: ReadonlySet<string>,
  /** Precomputed ids touched by `filters.relationType` (avoids a
   * relations scan per node when the caller renders many nodes). */
  relationTypeNodeIds?: ReadonlySet<string> | null,
): boolean {
  if (filters.subjectId && node.subjectId !== filters.subjectId && node.id !== filters.subjectId)
    return false;
  if (filters.state && (evidence.get(node.id)?.state ?? "no_evidence") !== filters.state)
    return false;
  if (filters.relationType) {
    const matches = relationTypeNodeIds
      ? relationTypeNodeIds.has(node.id)
      : relations.some(
          (r) => r.type === filters.relationType && (r.fromId === node.id || r.toId === node.id),
        );
    if (!matches) return false;
  }
  if (filters.explored === "explored" && !explored.has(node.id)) return false;
  if (filters.explored === "unexplored" && explored.has(node.id)) return false;
  return true;
}

export interface Recommendation {
  group: "pending_prerequisite" | "complementary" | "interdisciplinary";
  nodeId: string;
  relation: KnowledgeRelation;
  reasonKey: string;
}
export function recommendationsFor(
  selectedNodeId: string | null,
  relations: readonly KnowledgeRelation[],
  evidence: ReadonlyMap<string, KnowledgeNodeEvidence>,
): Recommendation[] {
  const out: Recommendation[] = [];
  const state = (id: string) => evidence.get(id)?.state ?? "no_evidence";
  for (const relation of relations) {
    if (selectedNodeId && relation.fromId !== selectedNodeId && relation.toId !== selectedNodeId)
      continue;
    if (relation.type === "prerequisite") {
      // from = prerequisite, to = dependent. Recommend pending prerequisite
      // when exploring dependent; recommend dependent when prerequisite consolidated.
      if (selectedNodeId === relation.toId && state(relation.fromId) !== "consolidated")
        out.push({
          group: "pending_prerequisite",
          nodeId: relation.fromId,
          relation,
          reasonKey: "knowledgeWeb.reasonPrerequisite",
        });
      else if (
        !selectedNodeId &&
        state(relation.fromId) !== "consolidated" &&
        state(relation.toId) !== "no_evidence"
      )
        out.push({
          group: "pending_prerequisite",
          nodeId: relation.fromId,
          relation,
          reasonKey: "knowledgeWeb.reasonPrerequisite",
        });
    } else if (selectedNodeId) {
      const other = relation.fromId === selectedNodeId ? relation.toId : relation.fromId;
      out.push({
        group: relation.type === "complementary" ? "complementary" : "interdisciplinary",
        nodeId: other,
        relation,
        reasonKey:
          relation.type === "complementary"
            ? "knowledgeWeb.reasonComplementary"
            : "knowledgeWeb.reasonInterdisciplinary",
      });
    }
  }
  const rank = { pending_prerequisite: 0, complementary: 1, interdisciplinary: 2 };
  return out.sort((a, b) => rank[a.group] - rank[b.group]).slice(0, 18);
}
export function recommendedNodeIds(
  selectedNodeId: string | null,
  relations: readonly KnowledgeRelation[],
  evidence: ReadonlyMap<string, KnowledgeNodeEvidence>,
): Set<string> {
  return new Set(recommendationsFor(selectedNodeId, relations, evidence).map((r) => r.nodeId));
}

export type KnowledgeRing = 0 | 1 | 2;
export interface LayoutNode {
  node: ConceptNode;
  x: number;
  y: number;
  r: number;
  /** 0 = focus center, 1 = primary ring, 2 = neighbor ring.
   * Overview subjects are all ring 1 (no single focus). */
  ring: KnowledgeRing;
  /** Label priority: higher wins the semantic-zoom label budget. */
  labelPriority: number;
}
export interface KnowledgeLayout {
  nodes: LayoutNode[];
  width: number;
  height: number;
}

/** Small world-unit radii; labels live outside the circle. */
export const KNOWLEDGE_RADII = {
  subject: 15,
  focusSubject: 17,
  neighborSubject: 12,
  module: 12,
  focusModule: 15,
  subtopic: 10,
  neighbor: 10,
} as const;
/** Label box width in world units (counter-scaled type inside). */
export const KNOWLEDGE_LABEL_WIDTH = 92;
const LABEL_HALF = KNOWLEDGE_LABEL_WIDTH / 2;
const LABEL_BELOW = 40; // node center -> bottom of a 2-line label

/**
 * Pan/zoom transform for a layout. Convention: a layout point
 * (x, y) lands on screen at (view.x + x * view.scale,
 * view.y + y * view.scale) — i.e. scale about the layout's
 * top-left origin, then translate by (view.x, view.y).
 */
export interface KnowledgeViewTransform {
  scale: number;
  x: number;
  y: number;
}
export interface KnowledgeViewOptions {
  /** Screen-space margin kept around the fitted layout. Default 16. */
  padding?: number;
  minScale?: number;
  maxScale?: number;
}

const finitePositive = (value: number) => Number.isFinite(value) && value > 0;

/**
 * Pure fit: the centered transform that shows the whole layout
 * inside the viewport (with `padding` to spare on the limiting
 * axis), fitting BOTH dimensions. Never upscales past `maxScale`
 * (default 1); a caller supplied `minScale` above the fitting
 * scale will overflow, by the caller's choice. Degenerate
 * layout/viewport sizes return the identity transform.
 */
export function fitKnowledgeView(
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
): KnowledgeViewTransform {
  if (
    !finitePositive(layout.width) ||
    !finitePositive(layout.height) ||
    !finitePositive(viewportW) ||
    !finitePositive(viewportH)
  )
    return { scale: 1, x: 0, y: 0 };
  const maxScale =
    options.maxScale === Number.POSITIVE_INFINITY
      ? Number.POSITIVE_INFINITY
      : finitePositive(options.maxScale ?? NaN)
        ? options.maxScale!
        : 1;
  const minScale = Math.min(
    finitePositive(options.minScale ?? NaN) ? options.minScale! : 0,
    maxScale,
  );
  const padding = Math.max(
    0,
    Math.min(
      Number.isFinite(options.padding) ? options.padding! : 16,
      (Math.min(viewportW, viewportH) - 1) / 2,
    ),
  );
  const fitting = Math.min(
    (viewportW - padding * 2) / layout.width,
    (viewportH - padding * 2) / layout.height,
    maxScale,
  );
  const scale = Math.max(minScale, fitting);
  return {
    scale,
    x: (viewportW - layout.width * scale) / 2,
    y: (viewportH - layout.height * scale) / 2,
  };
}

export interface KnowledgeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounds of placed nodes including their outside labels. */
export function layoutBounds(
  nodes: readonly LayoutNode[],
  ids?: ReadonlySet<string> | null,
): KnowledgeBounds | null {
  let bounds: KnowledgeBounds | null = null;
  for (const placed of nodes) {
    if (ids && !ids.has(placed.node.id)) continue;
    const next = {
      minX: placed.x - LABEL_HALF,
      minY: placed.y - placed.r - 6,
      maxX: placed.x + LABEL_HALF,
      maxY: placed.y + LABEL_BELOW,
    };
    bounds = bounds
      ? {
          minX: Math.min(bounds.minX, next.minX),
          minY: Math.min(bounds.minY, next.minY),
          maxX: Math.max(bounds.maxX, next.maxX),
          maxY: Math.max(bounds.maxY, next.maxY),
        }
      : next;
  }
  return bounds;
}

/** Fit an arbitrary world rect (e.g. a selected neighborhood). */
export function fitBoundsView(
  bounds: KnowledgeBounds,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
): KnowledgeViewTransform {
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  if (
    !finitePositive(width) ||
    !finitePositive(height) ||
    !finitePositive(viewportW) ||
    !finitePositive(viewportH)
  )
    return { scale: 1, x: 0, y: 0 };
  const fitted = fitKnowledgeView({ width, height }, viewportW, viewportH, options);
  return {
    scale: fitted.scale,
    x: fitted.x - bounds.minX * fitted.scale,
    y: fitted.y - bounds.minY * fitted.scale,
  };
}

/**
 * Pure clamp for pan/zoom gestures: scale is kept inside
 * [minScale, maxScale] (defaults: at most the fitting scale, so
 * clamping never undoes a fit, and 2.5), an axis where the scaled
 * layout is smaller than the viewport stays centered, and on a
 * larger axis the layout edge cannot be panned past the viewport
 * edge (no blank gap, layout never lost off-screen).
 */
export function clampKnowledgeView(
  view: KnowledgeViewTransform,
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
): KnowledgeViewTransform {
  if (
    !finitePositive(layout.width) ||
    !finitePositive(layout.height) ||
    !finitePositive(viewportW) ||
    !finitePositive(viewportH)
  )
    return { scale: 1, x: 0, y: 0 };
  const { fitScale, minScale, maxScale } = viewScaleBounds(layout, viewportW, viewportH, options);
  const scale = Math.min(
    maxScale,
    Math.max(minScale, finitePositive(view.scale) ? view.scale : fitScale),
  );
  return {
    scale,
    x: clampAxisAt(view.x, layout.width, viewportW, scale),
    y: clampAxisAt(view.y, layout.height, viewportH, scale),
  };
}

/** Scale limits shared by the hard clamp and the elastic border. */
function viewScaleBounds(
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions,
): { fitScale: number; minScale: number; maxScale: number } {
  const fitScale = fitKnowledgeView(layout, viewportW, viewportH, {
    padding: 0,
    maxScale: Number.POSITIVE_INFINITY,
  }).scale;
  const maxScale = finitePositive(options.maxScale ?? NaN) ? options.maxScale! : 2.5;
  const minScale = Math.min(
    finitePositive(options.minScale ?? NaN) ? options.minScale! : Math.min(0.1, fitScale),
    maxScale,
  );
  return { fitScale, minScale, maxScale };
}

/** One axis of the hard clamp at a given (possibly elastic) scale. */
function clampAxisAt(
  value: number,
  layoutSize: number,
  viewportSize: number,
  scale: number,
): number {
  const scaled = layoutSize * scale;
  if (scaled <= viewportSize) return (viewportSize - scaled) / 2;
  const safe = Number.isFinite(value) ? value : 0;
  return Math.min(0, Math.max(viewportSize - scaled, safe));
}

const degenerateView = (
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
) =>
  !finitePositive(layout.width) ||
  !finitePositive(layout.height) ||
  !finitePositive(viewportW) ||
  !finitePositive(viewportH);

/**
 * Focal-point zoom: the world point under `focal` (viewport
 * coordinates — the pinch centroid or the viewport center for
 * buttons) stays under `focal` after scaling by `ratio`, then
 * the result is clamped to the pan/zoom bounds. `ratio` is
 * incremental (distance now / distance at the previous move),
 * so a pinch can never jump in one frame.
 */
export function zoomViewAtPoint(
  view: KnowledgeViewTransform,
  focal: { x: number; y: number },
  ratio: number,
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
): KnowledgeViewTransform {
  const safeRatio = finitePositive(ratio) ? Math.min(1.35, Math.max(0.74, ratio)) : 1;
  const scale = view.scale * safeRatio;
  const worldX = (focal.x - view.x) / view.scale;
  const worldY = (focal.y - view.y) / view.scale;
  return clampKnowledgeView(
    { scale, x: focal.x - worldX * scale, y: focal.y - worldY * scale },
    layout,
    viewportW,
    viewportH,
    options,
  );
}

/** Pan by a screen-space delta, clamped so content is never lost. */
export function panViewBy(
  view: KnowledgeViewTransform,
  dx: number,
  dy: number,
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
): KnowledgeViewTransform {
  return clampKnowledgeView(
    { scale: view.scale, x: view.x + dx, y: view.y + dy },
    layout,
    viewportW,
    viewportH,
    options,
  );
}

/* ---- Pilot C2: camera voice, elastic border, continuous focus ----
 * Pure decisions only. The gesture keeps a RAW (unclamped) camera;
 * what is drawn is rubberBandView(raw) and what is committed or
 * persisted is always clampKnowledgeView(...) — elasticity is a
 * visual-only overshoot during the touch, never stored state. */

/** Beyond the border the camera follows ~35% of the finger. */
export const RUBBER_BAND_FACTOR = 0.35;

const resist = (value: number, bound: number, factor: number) => bound + (value - bound) * factor;

/**
 * Elastic variant of the clamp: inside the limits this is the
 * identity; beyond them (pan past an edge, pinch past min/max
 * scale) only `factor` of the excess shows. Axis bounds are taken
 * at the elastic scale, so a zoomed-past-max layout still centers
 * or edges correctly. Release springs back to the hard clamp.
 */
export function rubberBandView(
  view: KnowledgeViewTransform,
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
  factor: number = RUBBER_BAND_FACTOR,
): KnowledgeViewTransform {
  if (degenerateView(layout, viewportW, viewportH)) return { scale: 1, x: 0, y: 0 };
  const safeFactor = finitePositive(factor) ? Math.min(1, factor) : RUBBER_BAND_FACTOR;
  const { fitScale, minScale, maxScale } = viewScaleBounds(layout, viewportW, viewportH, options);
  const rawScale = finitePositive(view.scale) ? view.scale : fitScale;
  const scale =
    rawScale > maxScale
      ? resist(rawScale, maxScale, safeFactor)
      : rawScale < minScale
        ? resist(rawScale, minScale, safeFactor)
        : rawScale;
  const axis = (value: number, layoutSize: number, viewportSize: number) => {
    const bound = clampAxisAt(value, layoutSize, viewportSize, scale);
    return Number.isFinite(value) ? resist(value, bound, safeFactor) : bound;
  };
  return {
    scale,
    x: axis(view.x, layout.width, viewportW),
    y: axis(view.y, layout.height, viewportH),
  };
}

/**
 * Inverse of rubberBandView: recover the raw camera from what is
 * on screen, so grabbing the canvas mid-flight (spring overshoot
 * included) continues from exactly the displayed framing.
 */
export function rawViewFromRubberBand(
  displayed: KnowledgeViewTransform,
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
  factor: number = RUBBER_BAND_FACTOR,
): KnowledgeViewTransform {
  if (degenerateView(layout, viewportW, viewportH)) return { scale: 1, x: 0, y: 0 };
  const safeFactor = finitePositive(factor) ? Math.min(1, factor) : RUBBER_BAND_FACTOR;
  const { fitScale, minScale, maxScale } = viewScaleBounds(layout, viewportW, viewportH, options);
  const shownScale = finitePositive(displayed.scale) ? displayed.scale : fitScale;
  const scale =
    shownScale > maxScale
      ? maxScale + (shownScale - maxScale) / safeFactor
      : shownScale < minScale
        ? minScale - (minScale - shownScale) / safeFactor
        : shownScale;
  const axis = (value: number, layoutSize: number, viewportSize: number) => {
    const bound = clampAxisAt(value, layoutSize, viewportSize, shownScale);
    return Number.isFinite(value) ? bound + (value - bound) / safeFactor : bound;
  };
  return {
    scale,
    x: axis(displayed.x, layout.width, viewportW),
    y: axis(displayed.y, layout.height, viewportH),
  };
}

/** True when the displayed camera sits beyond the hard limits. */
export function isElasticView(
  view: KnowledgeViewTransform,
  layout: Pick<KnowledgeLayout, "width" | "height">,
  viewportW: number,
  viewportH: number,
  options: KnowledgeViewOptions = {},
): boolean {
  const clamped = clampKnowledgeView(view, layout, viewportW, viewportH, options);
  return (
    Math.abs(clamped.scale - view.scale) > 0.0005 ||
    Math.abs(clamped.x - view.x) > 0.5 ||
    Math.abs(clamped.y - view.y) > 0.5
  );
}

/** Raw focal zoom with no clamp: the gesture's unresisted camera. */
export function zoomViewAtPointRaw(
  view: KnowledgeViewTransform,
  focal: { x: number; y: number },
  ratio: number,
): KnowledgeViewTransform {
  if (!finitePositive(view.scale)) return { scale: 1, x: 0, y: 0 };
  const safeRatio = finitePositive(ratio) ? Math.min(1.35, Math.max(0.74, ratio)) : 1;
  const scale = view.scale * safeRatio;
  const worldX = (focal.x - view.x) / view.scale;
  const worldY = (focal.y - view.y) / view.scale;
  return { scale, x: focal.x - worldX * scale, y: focal.y - worldY * scale };
}

/** Raw pan with no clamp: the gesture's unresisted camera. */
export function panViewByRaw(
  view: KnowledgeViewTransform,
  dx: number,
  dy: number,
): KnowledgeViewTransform {
  return {
    scale: view.scale,
    x: view.x + (Number.isFinite(dx) ? dx : 0),
    y: view.y + (Number.isFinite(dy) ? dy : 0),
  };
}

/**
 * Focus flight target: the tapped node lands at the viewport
 * center (the hard clamp in applyCamera still has the last word
 * near the borders, so content is never lost).
 */
export function centeredFocusView(
  point: { x: number; y: number },
  scale: number,
  viewportW: number,
  viewportH: number,
): KnowledgeViewTransform {
  const safeScale = finitePositive(scale) ? scale : 1;
  return {
    scale: safeScale,
    x: viewportW / 2 - point.x * safeScale,
    y: viewportH / 2 - point.y * safeScale,
  };
}

/**
 * Focus scale: the neighborhood fit (capped at 1.2, as before)
 * when it is tighter than fitting the whole layout, never looser
 * than the whole-layout fit.
 */
export function focusScaleFor(fitScale: number, neighborhoodScale: number | null): number {
  const fit = finitePositive(fitScale) ? fitScale : 1;
  if (neighborhoodScale === null || !finitePositive(neighborhoodScale)) return fit;
  return Math.max(fit, Math.min(1.2, neighborhoodScale));
}

/** Neighborhood dim destinations (unchanged values, now animated). */
export const DIM_CIRCLE_OPACITY = [1, 0.75, 0.4] as const;
export const DIM_LABEL_OPACITY = [1, 0.9, 0.72] as const;
export type KnowledgeDimLevel = 0 | 1 | 2;

/**
 * Continuous label presence by live zoom, inside the existing
 * tier/budget selection of WHICH labels exist: ring 0 always,
 * ring 1 fades in over scale 0.55 -> 1.0, ring 2 over 0.95 -> 1.4.
 * Multiplies the dim label opacity; driven by camScale
 * interpolation on the native driver, never per-frame setState.
 */
export function labelZoomOpacity(ring: KnowledgeRing, scale: number): number {
  if (ring === 0) return 1;
  const safe = finitePositive(scale) ? scale : 0;
  const [from, to] = ring === 1 ? [0.55, 1.0] : [0.95, 1.4];
  return Math.min(1, Math.max(0, (safe - from) / (to - from)));
}

export interface KnowledgeInterpolationRanges {
  inputRange: number[];
  outputRange: number[];
}

/** labelZoomOpacity as native-driver interpolation ranges. */
export function labelZoomOpacityRanges(ring: KnowledgeRing): KnowledgeInterpolationRanges {
  if (ring === 0) return { inputRange: [0.3, 2.6], outputRange: [1, 1] };
  if (ring === 1) return { inputRange: [0.55, 1.0], outputRange: [0, 1] };
  return { inputRange: [0.95, 1.4], outputRange: [0, 1] };
}

/** Counter-readable label size: ~11.5dp on screen, clamped. */
export function labelFontSizeForScale(scale: number): number {
  return Math.min(17, Math.max(10.5, 11.5 / Math.max(0.3, scale)));
}

/**
 * Live counter-scale for a label rendered at the committed font
 * size: transform scale = fontSize(live) / fontSize(committed),
 * so the on-screen size tracks the live zoom between commits
 * with no jump when the commit lands (native driver transform).
 */
export function labelCounterScaleRanges(committedScale: number): KnowledgeInterpolationRanges {
  const committed = labelFontSizeForScale(committedScale);
  /* The committed scale is itself a sample (output exactly 1), so
   * landing the commit never jumps the label size. */
  const committedSample = Math.min(2.6, Math.max(0.3, committedScale));
  const inputRange = [
    ...new Set([0.3, 0.45, 0.6, 0.75, 0.9, 1.1, 1.4, 1.8, 2.6, committedSample]),
  ].sort((a, b) => a - b);
  return {
    inputRange,
    outputRange: inputRange.map((scale) => labelFontSizeForScale(scale) / committed),
  };
}

/**
 * Flight distance in screen dp: translation plus the scale change
 * expressed as equivalent travel, so a pure zoom-in still earns a
 * longer flight than a nudge.
 */
export function cameraFlightDistance(
  from: KnowledgeViewTransform,
  to: KnowledgeViewTransform,
): number {
  const fromScale = finitePositive(from.scale) ? from.scale : 1;
  const toScale = finitePositive(to.scale) ? to.scale : 1;
  return Math.hypot(to.x - from.x, to.y - from.y) + Math.abs(Math.log(toScale / fromScale)) * 260;
}

export interface KnowledgeDurationBand {
  minMs: number;
  baseMs: number;
  maxMs: number;
}

/**
 * Timing-voice duration by flight distance: short hops near
 * minMs, long flights up to maxMs, baseMs mid-distance. Spring
 * voices need no table — physics stretches with distance itself.
 */
export function flightDurationMs(band: KnowledgeDurationBand, distance: number): number {
  const safe = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  const t = Math.min(1, Math.max(0, (safe - 30) / 470));
  const ms =
    t < 0.5
      ? band.minMs + (band.baseMs - band.minMs) * (t * 2)
      : band.baseMs + (band.maxMs - band.baseMs) * ((t - 0.5) * 2);
  return Math.round(ms);
}

/* Camera voice per theme, naming EXISTING motion tokens only
 * (no new token): the section resolves spring/curve names against
 * theme.motion. Voice is read from the theme id family, the same
 * prefixes the chip/island logic already use. */
export type KnowledgeCameraVoice = "gostudy" | "oneui" | "liquid-glass" | "material" | "minimalist";
export type KnowledgeCameraMoveKind = "flight" | "return" | "inertia";
export type KnowledgeCameraSpringName =
  "gentle" | "returnSpring" | "spatialDefault" | "spatialFast" | "effectsDefault";
export type KnowledgeCameraCurveName = "oneUi" | "sheet" | "standard" | "emphasized";

export function knowledgeCameraVoiceFor(themeId: string): KnowledgeCameraVoice {
  if (themeId.startsWith("liquid-glass")) return "liquid-glass";
  if (themeId.startsWith("material")) return "material";
  if (themeId.startsWith("minimalist")) return "minimalist";
  if (themeId.startsWith("one-ui")) return "oneui";
  return "gostudy";
}

export interface KnowledgeCameraMotion {
  voice: KnowledgeCameraVoice;
  moveKind: KnowledgeCameraMoveKind;
  driver: "spring" | "timing";
  /** Spring token name when driver is spring, else null. */
  spring: KnowledgeCameraSpringName | null;
  /** Curve token name for timing (and the low-end fallback). */
  curve: KnowledgeCameraCurveName;
  /** Duration band when driver is timing, else null. */
  duration: KnowledgeDurationBand | null;
  /** Material dim rides effectsDefault; others ride the flight. */
  effectsSpring: KnowledgeCameraSpringName | null;
  /** Dim interpolates with the flight (full tier only). */
  continuousDim: boolean;
  /** Labels fade/counter-scale with live zoom (full tier only). */
  continuousLabels: boolean;
  /** Rubber-band border (off only under reduced motion). */
  elastic: boolean;
  reduced: boolean;
  lowEnd: boolean;
}

const CAMERA_VOICE_TABLE: Record<
  KnowledgeCameraVoice,
  {
    curve: KnowledgeCameraCurveName;
    flight: { spring: KnowledgeCameraSpringName } | { duration: KnowledgeDurationBand };
    border: { spring: KnowledgeCameraSpringName } | { duration: KnowledgeDurationBand };
    inertia: { spring: KnowledgeCameraSpringName } | { duration: KnowledgeDurationBand };
    effectsSpring: KnowledgeCameraSpringName | null;
  }
> = {
  // goStudy: gentle spring (24/260) for flight, border and the
  // inertia landing alike; distance stretches it naturally.
  gostudy: {
    curve: "oneUi",
    flight: { spring: "gentle" },
    border: { spring: "gentle" },
    inertia: { spring: "gentle" },
    effectsSpring: null,
  },
  // One UI: calm 340ms path-curve flight, 260ms border return.
  oneui: {
    curve: "oneUi",
    flight: { duration: { minMs: 240, baseMs: 340, maxMs: 420 } },
    border: { duration: { minMs: 260, baseMs: 260, maxMs: 260 } },
    inertia: { duration: { minMs: 200, baseMs: 260, maxMs: 340 } },
    effectsSpring: null,
  },
  // Liquid Glass: 320ms Apple sheet-curve flight, contained
  // returnSpring (28/300) at the border / inertia landing.
  "liquid-glass": {
    curve: "sheet",
    flight: { duration: { minMs: 230, baseMs: 320, maxMs: 400 } },
    border: { spring: "returnSpring" },
    inertia: { spring: "returnSpring" },
    effectsSpring: null,
  },
  // Material 3 Expressive: spatialDefault flight/inertia,
  // spatialFast border, effectsDefault for the dim effect.
  material: {
    curve: "emphasized",
    flight: { spring: "spatialDefault" },
    border: { spring: "spatialFast" },
    inertia: { spring: "spatialDefault" },
    effectsSpring: "effectsDefault",
  },
  // Minimalist: short 220ms standard flight, 180ms border, no
  // spring and no overshoot anywhere.
  minimalist: {
    curve: "standard",
    flight: { duration: { minMs: 180, baseMs: 220, maxMs: 260 } },
    border: { duration: { minMs: 180, baseMs: 180, maxMs: 180 } },
    inertia: { duration: { minMs: 180, baseMs: 180, maxMs: 220 } },
    effectsSpring: null,
  },
};

/**
 * Resolve the camera motion for a theme + move + device tier.
 * Priority: reduced motion > low-end > full voice.
 * - Reduced: no flight, no elasticity, no inertia — the framing
 *   swaps in an 80ms fade and dim/labels sit at destination.
 * - Low-end: 200ms timing flight / 160ms border return on the
 *   theme curve, elasticity kept, but dim stays a step and labels
 *   stay tier-driven (no per-frame interpolation).
 */
export function resolveKnowledgeCameraMotion(
  themeId: string,
  moveKind: KnowledgeCameraMoveKind,
  options: { reducedMotion: boolean; lowEnd: boolean },
): KnowledgeCameraMotion {
  const voice = knowledgeCameraVoiceFor(themeId);
  const table = CAMERA_VOICE_TABLE[voice];
  if (options.reducedMotion) {
    return {
      voice,
      moveKind,
      driver: "timing",
      spring: null,
      curve: table.curve,
      duration: { minMs: 80, baseMs: 80, maxMs: 80 },
      effectsSpring: null,
      continuousDim: false,
      continuousLabels: false,
      elastic: false,
      reduced: true,
      lowEnd: options.lowEnd,
    };
  }
  if (options.lowEnd) {
    const ms = moveKind === "return" ? 160 : 200;
    return {
      voice,
      moveKind,
      driver: "timing",
      spring: null,
      curve: table.curve,
      duration: { minMs: ms, baseMs: ms, maxMs: ms },
      effectsSpring: null,
      continuousDim: false,
      continuousLabels: false,
      elastic: true,
      reduced: false,
      lowEnd: true,
    };
  }
  const move =
    moveKind === "flight" ? table.flight : moveKind === "return" ? table.border : table.inertia;
  return {
    voice,
    moveKind,
    driver: "spring" in move ? "spring" : "timing",
    spring: "spring" in move ? move.spring : null,
    curve: table.curve,
    duration: "duration" in move ? move.duration : null,
    effectsSpring: table.effectsSpring,
    continuousDim: true,
    continuousLabels: true,
    elastic: true,
    reduced: false,
    lowEnd: false,
  };
}

/* Semantic zoom bands with hysteresis, committed on gesture
 * release / button / fit — never per gesture frame. Low shows
 * subjects/dots with few labels, mid adds modules, high adds
 * subtopics and the full label set. */
export type KnowledgeZoomTier = "low" | "mid" | "high";
export function nextZoomTier(scale: number, previous: KnowledgeZoomTier | null): KnowledgeZoomTier {
  if (previous === "low") return scale >= 1.3 ? "high" : scale >= 0.72 ? "mid" : "low";
  if (previous === "high") return scale < 0.6 ? "low" : scale < 1.12 ? "mid" : "high";
  if (previous === "mid") return scale >= 1.3 ? "high" : scale < 0.6 ? "low" : "mid";
  return scale >= 1.21 ? "high" : scale >= 0.66 ? "mid" : "low";
}
export const LABEL_BUDGET: Record<KnowledgeZoomTier, number> = {
  low: 15,
  mid: 25,
  high: 40,
};
/**
 * Which placed nodes get a text label at this tier. Focus and
 * direct-neighborhood ids always win; the rest fill the budget
 * by label priority (ring, then relation degree). Faded nodes
 * keep their label when budgeted — dimming never removes.
 */
export function visibleLabelIds(
  nodes: readonly LayoutNode[],
  tier: KnowledgeZoomTier,
  alwaysIds?: ReadonlySet<string> | null,
): Set<string> {
  const budget = LABEL_BUDGET[tier];
  const ranked = [...nodes].sort(
    (a, b) =>
      Number(alwaysIds?.has(b.node.id) ?? false) - Number(alwaysIds?.has(a.node.id) ?? false) ||
      b.labelPriority - a.labelPriority ||
      a.node.id.localeCompare(b.node.id),
  );
  const out = new Set<string>();
  for (const placed of ranked) {
    if (out.size >= budget && !alwaysIds?.has(placed.node.id)) continue;
    out.add(placed.node.id);
  }
  return out;
}

/**
 * Trim an edge to both node rims so the arrowhead sits visible
 * at the target rim instead of hidden under the node face.
 */
export function trimmedEdge(
  a: Pick<LayoutNode, "x" | "y" | "r">,
  b: Pick<LayoutNode, "x" | "y" | "r">,
): { x1: number; y1: number; x2: number; y2: number; length: number; angle: number } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (distance < a.r + b.r + 6) return null;
  const ux = dx / distance;
  const uy = dy / distance;
  const x1 = a.x + ux * (a.r + 2);
  const y1 = a.y + uy * (a.r + 2);
  const x2 = b.x - ux * (b.r + 3);
  const y2 = b.y - uy * (b.r + 3);
  return { x1, y1, x2, y2, length: Math.hypot(x2 - x1, y2 - y1), angle: Math.atan2(dy, dx) };
}

export interface KnowledgeHitEdge {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  pressable: boolean;
}
export type KnowledgeHit = { kind: "node"; id: string } | { kind: "edge"; id: string };

/**
 * Geometric tap resolution — the fix for "tapping Português opens
 * Artes". Node pressable boxes (92 wide, label included) overlap
 * heavily at the layout's ~66-unit minimum center distance, so
 * React Native stacking order, not the tapped node, used to win.
 * Here the winner is the nearest node center / visible-label
 * anchor, or the nearest pressable edge segment when no node is
 * closer. Render order never decides identity.
 */
export function hitTestKnowledge(
  layout: KnowledgeLayout,
  edges: readonly KnowledgeHitEdge[],
  point: { x: number; y: number },
  labelIds?: ReadonlySet<string> | null,
): KnowledgeHit | null {
  let best = null as { hit: KnowledgeHit; score: number } | null;
  const consider = (hit: KnowledgeHit, score: number) => {
    if (
      !best ||
      score < best.score - 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 &&
        (hit.kind !== best.hit.kind ? hit.kind === "node" : hit.id < best.hit.id))
    )
      best = { hit, score };
  };
  for (const placed of layout.nodes) {
    const centerDistance = Math.hypot(point.x - placed.x, point.y - placed.y);
    let score = centerDistance <= 36 ? centerDistance : Infinity;
    const labelVisible = !labelIds || labelIds.has(placed.node.id);
    if (labelVisible) {
      const inLabel =
        Math.abs(point.x - placed.x) <= LABEL_HALF &&
        point.y >= placed.y + placed.r &&
        point.y <= placed.y + LABEL_BELOW + 18;
      if (inLabel) {
        const anchorDistance = Math.hypot(point.x - placed.x, point.y - (placed.y + placed.r + 16));
        score = Math.min(score, anchorDistance + 4);
      }
    }
    if (Number.isFinite(score)) consider({ kind: "node", id: placed.node.id }, score);
  }
  for (const edge of edges) {
    if (!edge.pressable) continue;
    const dx = edge.x2 - edge.x1;
    const dy = edge.y2 - edge.y1;
    const lengthSquared = dx * dx + dy * dy;
    const t =
      lengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((point.x - edge.x1) * dx + (point.y - edge.y1) * dy) / lengthSquared),
          );
    const distance = Math.hypot(point.x - (edge.x1 + t * dx), point.y - (edge.y1 + t * dy));
    // Penalty: a tap on/near a node selects the node, a tap on a
    // line away from nodes selects the relation.
    if (distance <= 16) consider({ kind: "edge", id: edge.id }, distance + 20);
  }
  return best?.hit ?? null;
}

/**
 * Only relevant relation edges are drawn: both endpoints placed
 * and at least one endpoint in the focus/primary ring. Edges
 * between two outer neighbors (the old neighbor-neighbor clutter)
 * and, in overview, subtopic relations between subjects are not
 * drawn — overview uses faint aggregated subject edges instead.
 */
export function relevantRelationEdges(
  layout: KnowledgeLayout,
  relations: readonly KnowledgeRelation[],
): KnowledgeRelation[] {
  const ringById = new Map(layout.nodes.map((n) => [n.node.id, n.ring]));
  const hasFocus = layout.nodes.some((n) => n.ring === 0);
  if (!hasFocus) return [];
  return relations.filter((relation) => {
    const fromRing = ringById.get(relation.fromId);
    const toRing = ringById.get(relation.toId);
    if (fromRing === undefined || toRing === undefined) return false;
    return fromRing <= 1 || toRing <= 1;
  });
}

/**
 * Aggregated subject edges worth drawing: every pair faintly in
 * overview; only edges touching the focus subject when expanded.
 */
export function relevantAggregatedEdges(
  layout: KnowledgeLayout,
  aggregated: readonly AggregatedSubjectRelation[],
  focusSubjectId: string | null,
): AggregatedSubjectRelation[] {
  const placed = new Set(layout.nodes.map((n) => n.node.id));
  return aggregated.filter((edge) => {
    if (!placed.has(edge.fromSubjectId) || !placed.has(edge.toSubjectId)) return false;
    if (!focusSubjectId) return true;
    return edge.fromSubjectId === focusSubjectId || edge.toSubjectId === focusSubjectId;
  });
}

const KNOWLEDGE_LAYOUT_CAP = 80;
const RELATION_TYPE_RANK: Record<KnowledgeRelationType, number> = {
  prerequisite: 0,
  interdisciplinary: 1,
  complementary: 2,
};
const GOLDEN_ANGLE = 2.399963229728653;

/* Overview clusters by knowledge area (ENEM discipline, Ensino
 * Fundamental, professional/exam subjects). Centers form a tall
 * ellipse matching the portrait viewport, so the fitted world
 * fills both dimensions instead of leaving most of it empty. */
interface SubjectCluster {
  key: string;
  cx: number;
  cy: number;
}
const SUBJECT_CLUSTERS: SubjectCluster[] = [
  { key: "linguagens", cx: -88, cy: -195 },
  { key: "ciencias-humanas", cx: 88, cy: -195 },
  { key: "ciencias-natureza", cx: 98, cy: -45 },
  { key: "matematica", cx: -98, cy: -45 },
  { key: "profissional", cx: 88, cy: 145 },
  { key: "ensino-fundamental", cx: -88, cy: 145 },
];
function clusterKeyForSubject(subjectId: string): string {
  if (subjectId.endsWith("-ef")) return "ensino-fundamental";
  const subject = CATALOG_SUBJECTS.find((s) => s.id === subjectId);
  return subject?.enemDiscipline ?? "profissional";
}

/**
 * Deterministic precomputed cluster/radial layout — never a live
 * force simulation, never a grid or columns. Positions are a pure
 * function of the inputs (seeded phyllotaxis + fixed-iteration
 * relaxation for overview; elliptical rings for expansion), so
 * the same focus always lands in the same place. `width`/`height`
 * tightly bound the placed nodes including outside labels.
 *
 * Overview: 30 subjects only, clustered by area.
 * Expanded subject: subject center, modules on the primary ring,
 * neighbor subjects smaller/faded on the outer ring.
 * Expanded module: module center, subtopics on the primary ring,
 * relation neighbors on the outer ring.
 * `visibleIds`, when given, filters every ring. The visible set
 * is capped well below 80 by construction (never all 554).
 */
export function layoutKnowledge(input: {
  expandedSubjectId: string | null;
  expandedModuleId: string | null;
  selectedNodeId: string | null;
  relations: readonly KnowledgeRelation[];
  visibleIds?: ReadonlySet<string> | null;
}): KnowledgeLayout {
  const visible = (n: ConceptNode) => !input.visibleIds || input.visibleIds.has(n.id);
  const degree = relationDegreeMap(input.relations);
  const margin = 10;

  const finish = (placed: LayoutNode[]): KnowledgeLayout => {
    if (placed.length === 0) return { nodes: [], width: 0, height: 0 };
    const bounds = layoutBounds(placed)!;
    const shiftX = margin - bounds.minX;
    const shiftY = margin - bounds.minY;
    return {
      nodes: placed.map((n) => ({ ...n, x: n.x + shiftX, y: n.y + shiftY })),
      width: bounds.maxX - bounds.minX + margin * 2,
      height: bounds.maxY - bounds.minY + margin * 2,
    };
  };
  /* Subject label priority uses aggregated relation strength —
   * relations live at subtopic level, so a subject node's own
   * degree is always zero. */
  const subjectDegree = new Map<string, number>();
  for (const relation of input.relations) {
    for (const endpoint of [relation.fromId, relation.toId]) {
      const subjectId = nodeById(endpoint)?.subjectId;
      if (subjectId) subjectDegree.set(subjectId, (subjectDegree.get(subjectId) ?? 0) + 1);
    }
  }
  const priority = (node: ConceptNode, ring: KnowledgeRing) =>
    (2 - ring) * 100 +
    (node.kind === "subject"
      ? Math.min(60, (subjectDegree.get(node.id) ?? 0) * 2)
      : Math.min(60, (degree.get(node.id) ?? 0) * 8));

  if (!input.expandedSubjectId && !input.expandedModuleId) {
    const subjects = CONCEPT_GRAPH.subjects.filter(visible).slice(0, KNOWLEDGE_LAYOUT_CAP);
    if (subjects.length === 0) return { nodes: [], width: 0, height: 0 };
    const clusterIndex = new Map(SUBJECT_CLUSTERS.map((c, i) => [c.key, i]));
    const perClusterCount = new Map<string, number>();
    const points = subjects.map((node) => {
      const key = clusterKeyForSubject(node.id);
      const cluster = SUBJECT_CLUSTERS[clusterIndex.get(key) ?? 0]!;
      const k = perClusterCount.get(key) ?? 0;
      perClusterCount.set(key, k + 1);
      const radius = 30 * Math.sqrt(k);
      const angle = k * GOLDEN_ANGLE + (clusterIndex.get(key) ?? 0) * 0.7;
      return {
        node,
        x: cluster.cx + radius * Math.cos(angle) * 0.85,
        y: cluster.cy + radius * Math.sin(angle) * 1.15,
        cx: cluster.cx,
        cy: cluster.cy,
      };
    });
    /* Seeded relaxation: fixed iterations, fixed order — the same
     * input always produces byte-identical positions. Repulsion
     * enforces a minimum center distance; a weak spring keeps
     * each subject inside its area cluster. */
    const MIN_DISTANCE = 66;
    for (let iteration = 0; iteration < 220; iteration += 1) {
      for (const point of points) {
        point.x += (point.cx - point.x) * 0.015;
        point.y += (point.cy - point.y) * 0.015;
      }
      for (let i = 0; i < points.length; i += 1) {
        for (let j = i + 1; j < points.length; j += 1) {
          const a = points[i]!;
          const b = points[j]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distance = Math.hypot(dx, dy) || 0.01;
          if (distance >= MIN_DISTANCE) continue;
          const push = (MIN_DISTANCE - distance) / 2;
          const ux = dx / distance;
          const uy = dy / distance;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
      for (const point of points) {
        point.x = Math.max(-155, Math.min(155, point.x));
        point.y = Math.max(-252, Math.min(238, point.y));
      }
    }
    return finish(
      points.map((point) => ({
        node: point.node,
        x: point.x,
        y: point.y,
        r: KNOWLEDGE_RADII.subject,
        ring: 1 as const,
        labelPriority: priority(point.node, 1),
      })),
    );
  }

  // Tolerate a module/subtopic id passed where a subject/module id
  // is expected by deriving the owning subject/module.
  const rawSubject = nodeById(input.expandedSubjectId);
  const rawModule = nodeById(input.expandedModuleId);
  const expandedModuleId =
    rawModule?.kind === "module"
      ? rawModule.id
      : rawModule?.kind === "submodule"
        ? rawModule.moduleId
        : null;
  const expandedSubjectId =
    rawSubject?.kind === "subject"
      ? rawSubject.id
      : (rawSubject?.subjectId ?? rawModule?.subjectId ?? input.expandedSubjectId);

  const catalogOrder = new Map(CATALOG_SUBJECTS.map((s, i) => [s.id, i]));
  const byCatalogThenId = (a: ConceptNode, b: ConceptNode) =>
    (catalogOrder.get(a.subjectId ?? a.id) ?? 0) - (catalogOrder.get(b.subjectId ?? b.id) ?? 0) ||
    a.id.localeCompare(b.id);

  let focus: ConceptNode | null;
  let primary: ConceptNode[];
  let outer: ConceptNode[];
  if (expandedModuleId) {
    const moduleNode = nodeById(expandedModuleId);
    focus = moduleNode && visible(moduleNode) ? moduleNode : null;
    primary = childrenOf(expandedModuleId).filter(visible);
    // Relation neighbors of every subtopic in the module, plus the
    // selected node's neighbors — ordered by catalog position so
    // selecting a different subtopic never reshuffles the ring.
    const coreIds = new Set([expandedModuleId, ...primary.map((n) => n.id)]);
    const sourceIds = [
      ...childrenOf(expandedModuleId).map((n) => n.id),
      ...(input.selectedNodeId ? [input.selectedNodeId] : []),
    ];
    const neighbors = new Map<string, { node: ConceptNode; rank: number }>();
    for (const sourceId of sourceIds) {
      for (const relation of relationsForNode(input.relations, sourceId)) {
        const other = nodeById(relation.fromId === sourceId ? relation.toId : relation.fromId);
        if (!other || coreIds.has(other.id) || !visible(other)) continue;
        const rank = RELATION_TYPE_RANK[relation.type];
        const existing = neighbors.get(other.id);
        if (!existing || rank < existing.rank) neighbors.set(other.id, { node: other, rank });
      }
    }
    outer = [...neighbors.values()]
      .sort((a, b) => a.rank - b.rank || byCatalogThenId(a.node, b.node))
      .map((entry) => entry.node)
      .slice(0, 14);
  } else {
    const subjectNode = nodeById(expandedSubjectId);
    focus = subjectNode && visible(subjectNode) ? subjectNode : null;
    primary = expandedSubjectId ? childrenOf(expandedSubjectId).filter(visible) : [];
    const strength = new Map<string, { node: ConceptNode; total: number; rank: number }>();
    if (expandedSubjectId) {
      for (const aggregate of aggregatedSubjectRelations(input.relations)) {
        const otherId =
          aggregate.fromSubjectId === expandedSubjectId
            ? aggregate.toSubjectId
            : aggregate.toSubjectId === expandedSubjectId
              ? aggregate.fromSubjectId
              : null;
        if (!otherId) continue;
        const node = nodeById(otherId);
        if (!node || !visible(node)) continue;
        const entry = strength.get(otherId) ?? { node, total: 0, rank: Infinity };
        entry.total += aggregate.count;
        entry.rank = Math.min(entry.rank, RELATION_TYPE_RANK[aggregate.type]);
        strength.set(otherId, entry);
      }
    }
    outer = [...strength.values()]
      .sort((a, b) => b.total - a.total || a.rank - b.rank || byCatalogThenId(a.node, b.node))
      .map((entry) => entry.node)
      .slice(0, 10);
    // A selected node outside the subject/modules (e.g. reached via
    // search) still appears on the outer ring.
    const selected = nodeById(input.selectedNodeId);
    if (
      selected &&
      visible(selected) &&
      selected.id !== focus?.id &&
      !primary.some((n) => n.id === selected.id) &&
      !outer.some((n) => n.id === selected.id)
    )
      outer = [...outer.slice(0, 9), selected];
  }

  const placed: LayoutNode[] = [];
  if (focus) {
    placed.push({
      node: focus,
      x: 0,
      y: 0,
      r: focus.kind === "subject" ? KNOWLEDGE_RADII.focusSubject : KNOWLEDGE_RADII.focusModule,
      ring: 0,
      labelPriority: priority(focus, 0) + 100,
    });
  }
  /* Elliptical rings (taller than wide) fill the portrait
   * viewport; radius grows with count so arc spacing — and thus
   * minimum center distance — stays readable. */
  const ringRadius = (count: number, base: number, arc: number) =>
    Math.max(base, (count * arc) / (2 * Math.PI));
  const placeRing = (
    nodes: ConceptNode[],
    radius: number,
    ring: KnowledgeRing,
    r: (n: ConceptNode) => number,
  ) => {
    nodes.forEach((node, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, nodes.length);
      placed.push({
        node,
        x: radius * 0.82 * Math.cos(angle),
        y: radius * 1.12 * Math.sin(angle),
        r: r(node),
        ring,
        labelPriority: priority(node, ring),
      });
    });
  };
  const primaryRadius = ringRadius(primary.length, 104, 72);
  placeRing(primary, primaryRadius, 1, (node) =>
    node.kind === "module" ? KNOWLEDGE_RADII.module : KNOWLEDGE_RADII.subtopic,
  );
  const outerRadius = Math.max(
    primary.length ? primaryRadius + 76 : 150,
    ringRadius(outer.length, 150, 68),
  );
  placeRing(outer, outerRadius, 2, (node) =>
    node.kind === "subject" ? KNOWLEDGE_RADII.neighborSubject : KNOWLEDGE_RADII.neighbor,
  );
  return finish(placed.slice(0, KNOWLEDGE_LAYOUT_CAP));
}

export function restorePersonalState(raw: unknown): KnowledgePersonalState {
  const base = emptyPersonalState();
  if (!raw || typeof raw !== "object") return base;
  const value = raw as Partial<KnowledgePersonalState>;
  const ids = (list: unknown) =>
    Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  const explored = ids(value.exploredNodeIds);
  const history = ids(value.history).slice(-12);
  const unresolved = new Set(ids(value.unresolvedNodeIds));
  for (const id of [...explored, ...history]) if (!nodeById(id)) unresolved.add(id);
  const safe = (id: unknown) => (typeof id === "string" && nodeById(id) ? id : null);
  if (typeof value.selectedNodeId === "string" && !nodeById(value.selectedNodeId))
    unresolved.add(value.selectedNodeId);
  const learningStates: KnowledgePersonalState["learningStates"] = {};
  if (value.learningStates && typeof value.learningStates === "object") {
    for (const [id, entry] of Object.entries(value.learningStates)) {
      if (!nodeById(id)) {
        unresolved.add(id);
        continue;
      }
      const e = entry as { state?: unknown; scope?: unknown };
      if (["no_evidence", "in_progress", "consolidating", "consolidated"].includes(String(e.state)))
        learningStates[id] = {
          state: e.state as LearningState,
          scope: (e.scope as EvidenceScope) ?? "none",
        };
    }
  }
  return {
    ...base,
    catalogVersion:
      typeof value.catalogVersion === "number" ? value.catalogVersion : CATALOG_VERSION,
    exploredNodeIds: explored.filter((id) => nodeById(id)),
    history: history.filter((id) => nodeById(id)),
    selectedNodeId: safe(value.selectedNodeId),
    expandedSubjectId: safe(value.expandedSubjectId),
    expandedModuleId: safe(value.expandedModuleId),
    filters: { ...DEFAULT_KNOWLEDGE_FILTERS, ...(value.filters ?? {}) },
    view: {
      // Lower bound stays below fit scales for tall expanded layouts.
      scale: Math.min(2.5, Math.max(0.1, Number(value.view?.scale) || 1)),
      x: Number(value.view?.x) || 0,
      y: Number(value.view?.y) || 0,
    },
    learningStates,
    unresolvedNodeIds: [...unresolved],
  };
}
export function pushHistory(history: readonly string[], nodeId: string): string[] {
  return [...history.filter((id) => id !== nodeId), nodeId].slice(-12);
}
