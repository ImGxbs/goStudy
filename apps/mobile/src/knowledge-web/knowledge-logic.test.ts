import { describe, expect, it } from "vitest";
import { INITIAL_KNOWLEDGE_PACKAGE } from "./knowledge-data";
import {
  aggregatedSubjectRelations,
  childrenOf,
  clampKnowledgeView,
  displayNodeName,
  displaySubjectName,
  exploredWithAncestors,
  filtersForSelectedNode,
  fitBoundsView,
  fitKnowledgeView,
  hitTestKnowledge,
  knowledgeNodes,
  layoutBounds,
  layoutKnowledge,
  nextZoomTier,
  nodeById,
  nodeMatchesFilters,
  panViewBy,
  recommendationsFor,
  relevantAggregatedEdges,
  relevantRelationEdges,
  relationTypeNodeIds,
  restorePersonalState,
  searchKnowledge,
  subjectColor,
  trimmedEdge,
  validateKnowledgePackage,
  visibleLabelIds,
  zoomViewAtPoint,
  DEFAULT_KNOWLEDGE_FILTERS,
  type KnowledgeLayout,
  type KnowledgeNodeEvidence,
  type KnowledgeRelation,
} from "./knowledge-logic";

const relation = (
  id: string,
  type: KnowledgeRelation["type"],
  fromId: string,
  toId: string,
): KnowledgeRelation => ({
  id,
  fromId,
  toId,
  type,
  justification: { "pt-BR": "justificativa de teste", "en-US": "test justification" },
  provenance: "test",
  validationStatus: "validated",
  editorialReviewed: true,
});

describe("knowledge web package", () => {
  it("initial curated package validates with all three types", () => {
    const result = validateKnowledgePackage(INITIAL_KNOWLEDGE_PACKAGE);
    expect(result).toEqual({ valid: true, errors: [] });
    const types = new Set(INITIAL_KNOWLEDGE_PACKAGE.relations.map((r) => r.type));
    expect(types).toEqual(new Set(["prerequisite", "complementary", "interdisciplinary"]));
    expect(INITIAL_KNOWLEDGE_PACKAGE.relations.length).toBeGreaterThanOrEqual(60);
    for (const r of INITIAL_KNOWLEDGE_PACKAGE.relations) {
      expect(nodeById(r.fromId)).not.toBeNull();
      expect(nodeById(r.toId)).not.toBeNull();
      expect(r.justification["pt-BR"].length).toBeGreaterThan(20);
      if (r.type === "prerequisite") expect(r.editorialReviewed).toBe(true);
    }
  });
  it("rejects cycles, duplicates, missing nodes and unreviewed prerequisites", () => {
    const bad = structuredClone(INITIAL_KNOWLEDGE_PACKAGE);
    bad.relations.push(
      {
        ...bad.relations[0]!,
        id: "x1",
        fromId: bad.relations[0]!.toId,
        toId: bad.relations[0]!.fromId,
      },
      { ...bad.relations[0]!, id: "x2" },
      { ...bad.relations[0]!, id: "x3", fromId: "missing-node" },
      { ...bad.relations[0]!, id: "x4", fromId: "mat-basica-conjuntos", editorialReviewed: false },
    );
    const result = validateKnowledgePackage(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/cycle|contradictory/);
    expect(result.errors.join(" ")).toContain("duplicate_relation");
    expect(result.errors.join(" ")).toContain("missing_from");
    expect(result.errors.join(" ")).toContain("prerequisite_not_reviewed");
  });
  it("overview renders subjects only, expansion stays capped", () => {
    const overview = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations: INITIAL_KNOWLEDGE_PACKAGE.relations,
    });
    expect(overview.nodes).toHaveLength(30);
    expect(overview.nodes.every((n) => n.node.kind === "subject")).toBe(true);
    const expanded = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: "mat-funcoes",
      selectedNodeId: "mat-funcoes-afim",
      relations: INITIAL_KNOWLEDGE_PACKAGE.relations,
    });
    expect(expanded.nodes.length).toBeLessThanOrEqual(80);
    expect(expanded.nodes.some((n) => n.node.id === "fis-cinematica-mru")).toBe(true);
  });
  it("aggregates subtopic relations into subject-level overview edges", () => {
    const relations = INITIAL_KNOWLEDGE_PACKAGE.relations;
    const aggregated = aggregatedSubjectRelations(relations);
    const overview = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations,
    });
    const overviewIds = new Set(overview.nodes.map((n) => n.node.id));
    expect(aggregated.length).toBeGreaterThan(10);
    for (const edge of aggregated) {
      expect(edge.fromSubjectId).not.toBe(edge.toSubjectId);
      expect(overviewIds.has(edge.fromSubjectId)).toBe(true);
      expect(overviewIds.has(edge.toSubjectId)).toBe(true);
      expect(edge.count).toBe(edge.relationIds.length);
      expect(edge.relationIds).toContain(edge.representativeRelation.id);
    }
    // Complementary relations are same-subject, so they never aggregate.
    expect(aggregated.some((e) => e.type === "complementary")).toBe(false);
    const mathPhysics = aggregated.find(
      (e) =>
        e.type === "interdisciplinary" &&
        new Set([e.fromSubjectId, e.toSubjectId]).size === 2 &&
        [e.fromSubjectId, e.toSubjectId].includes("matematica") &&
        [e.fromSubjectId, e.toSubjectId].includes("fisica"),
    );
    expect(mathPhysics).toBeDefined();
    expect(mathPhysics!.count).toBe(3);
    expect(mathPhysics!.directed).toBe(false);
    expect(mathPhysics!.representativeRelation.fromId).toBe("mat-funcoes-afim");
    expect(mathPhysics!.representativeRelation.toId).toBe("fis-cinematica-mru");
    // Unique pair+type, deterministic regardless of input order.
    expect(new Set(aggregated.map((e) => e.id)).size).toBe(aggregated.length);
    expect(aggregatedSubjectRelations([...relations].reverse())).toEqual(aggregated);
  });
  it("aggregation keeps prerequisite direction and merges reversed undirected pairs", () => {
    const aggregated = aggregatedSubjectRelations([
      relation("a", "prerequisite", "mat-funcoes-afim", "fis-cinematica-mru"),
      relation("b", "prerequisite", "fis-cinematica-mru", "mat-funcoes-afim"),
      relation("c", "interdisciplinary", "mat-funcoes-afim", "fis-cinematica-mru"),
      relation("d", "interdisciplinary", "fis-cinematica-mru", "mat-funcoes-afim"),
      relation("e", "complementary", "mat-funcoes-afim", "mat-basica-equacoes"),
      relation("f", "interdisciplinary", "missing-node", "fis-cinematica-mru"),
    ]);
    expect(aggregated).toHaveLength(3);
    const prerequisites = aggregated.filter((e) => e.type === "prerequisite");
    expect(prerequisites.map((e) => `${e.fromSubjectId}->${e.toSubjectId}`).sort()).toEqual([
      "fisica->matematica",
      "matematica->fisica",
    ]);
    expect(prerequisites.every((e) => e.directed && e.count === 1)).toBe(true);
    const interdisciplinary = aggregated.find((e) => e.type === "interdisciplinary")!;
    expect(interdisciplinary).toMatchObject({
      fromSubjectId: "fisica",
      toSubjectId: "matematica",
      directed: false,
      count: 2,
    });
    expect(interdisciplinary.relationIds).toEqual(["c", "d"]);
  });
  it("fitKnowledgeView centers the whole layout and clampKnowledgeView bounds pan/zoom", () => {
    const layout = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations: INITIAL_KNOWLEDGE_PACKAGE.relations,
    });
    const view = fitKnowledgeView(layout, 360, 440);
    expect(layout.width * view.scale).toBeLessThanOrEqual(360 - 32 + 1e-9);
    expect(layout.height * view.scale).toBeLessThanOrEqual(440 - 32 + 1e-9);
    expect(view.x).toBeCloseTo((360 - layout.width * view.scale) / 2);
    expect(view.y).toBeCloseTo((440 - layout.height * view.scale) / 2);
    // The limiting axis sits exactly at the default 16px padding.
    expect(Math.min(view.x, view.y)).toBeCloseTo(16);
    expect(fitKnowledgeView({ width: 0, height: 0 }, 360, 440)).toEqual({ scale: 1, x: 0, y: 0 });

    expect(clampKnowledgeView({ scale: 10, x: 100, y: -9999 }, layout, 360, 440)).toEqual({
      scale: 2.5,
      x: 0,
      y: 440 - layout.height * 2.5,
    });
    const zoomedOut = clampKnowledgeView({ scale: 0.1, x: 9999, y: -9999 }, layout, 360, 440);
    expect(zoomedOut.x).toBeCloseTo((360 - layout.width * 0.1) / 2);
    expect(zoomedOut.y).toBeCloseTo((440 - layout.height * 0.1) / 2);
  });
  it("layout is a compact cluster/radial map, deterministic and duplicate-free", () => {
    const relations = INITIAL_KNOWLEDGE_PACKAGE.relations;
    const overview = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations,
    });
    // Not the old 5x6 grid of huge circles: small nodes, compact
    // world that fits a portrait viewport in both dimensions.
    expect(overview.nodes.every((n) => n.r <= 15)).toBe(true);
    expect(overview.width).toBeLessThan(460);
    expect(overview.height).toBeLessThan(620);
    expect(overview.height).toBeGreaterThan(overview.width);

    const subjectExpanded = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: null,
      selectedNodeId: "matematica",
      relations,
    });
    const focus = subjectExpanded.nodes.find((n) => n.ring === 0)!;
    expect(focus.node.id).toBe("matematica");
    expect(focus.r).toBeLessThanOrEqual(17);
    const modules = subjectExpanded.nodes.filter((n) => n.ring === 1);
    expect(modules.length).toBeGreaterThan(5);
    expect(modules.every((n) => n.node.kind === "module" && n.r <= 12)).toBe(true);
    const neighborSubjects = subjectExpanded.nodes.filter((n) => n.ring === 2);
    expect(neighborSubjects.map((n) => n.node.id)).toContain("fisica");
    expect(neighborSubjects.every((n) => n.node.kind === "subject" && n.r <= 12)).toBe(true);
    expect(subjectExpanded.nodes.some((n) => n.node.kind === "submodule")).toBe(false);
    // Focus sits at the center of its rings.
    const centerX = subjectExpanded.width / 2;
    const centerY = subjectExpanded.height / 2;
    expect(Math.abs(focus.x - centerX)).toBeLessThan(60);
    expect(Math.abs(focus.y - centerY)).toBeLessThan(60);

    // Neighbors of the expanded module's subtopics appear even when
    // the module itself (not a subtopic) is selected.
    const moduleExpanded = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: "mat-funcoes",
      selectedNodeId: "mat-funcoes",
      relations,
    });
    expect(moduleExpanded.nodes.find((n) => n.ring === 0)!.node.id).toBe("mat-funcoes");
    const subtopics = moduleExpanded.nodes.filter((n) => n.ring === 1);
    expect(subtopics.every((n) => n.node.kind === "submodule" && n.r <= 10)).toBe(true);
    const moduleIds = moduleExpanded.nodes.map((n) => n.node.id);
    expect(moduleIds).toContain("fis-cinematica-mru");
    expect(moduleIds).toContain("fis-cinematica-queda");
    expect(moduleIds).toContain("mat-basica-equacoes");
    // Few dozen nodes at most, never a hairball.
    expect(moduleExpanded.nodes.length).toBeLessThanOrEqual(24);
    expect(subjectExpanded.nodes.length).toBeLessThanOrEqual(24);

    const minDistance = (layout: KnowledgeLayout) => {
      let min = Infinity;
      for (let i = 0; i < layout.nodes.length; i += 1)
        for (let j = i + 1; j < layout.nodes.length; j += 1) {
          const a = layout.nodes[i]!;
          const b = layout.nodes[j]!;
          min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y));
        }
      return min;
    };
    for (const layout of [overview, subjectExpanded, moduleExpanded]) {
      const ids = layout.nodes.map((n) => n.node.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBeLessThanOrEqual(80);
      expect(minDistance(layout)).toBeGreaterThanOrEqual(48);
      // Bounds tightly contain nodes + outside labels (10px margin).
      const bounds = layoutBounds(layout.nodes)!;
      expect(bounds.minX).toBeCloseTo(10);
      expect(bounds.minY).toBeCloseTo(10);
      expect(bounds.maxX).toBeCloseTo(layout.width - 10);
      expect(bounds.maxY).toBeCloseTo(layout.height - 10);
      // Fit fills the viewport in both dimensions, centered.
      const view = fitKnowledgeView(layout, 360, 520, { padding: 12, maxScale: 1.05 });
      expect(layout.width * view.scale).toBeLessThanOrEqual(360 - 24 + 1e-9);
      expect(layout.height * view.scale).toBeLessThanOrEqual(520 - 24 + 1e-9);
      expect(
        Math.max((layout.width * view.scale) / 360, (layout.height * view.scale) / 520),
      ).toBeGreaterThan(0.82);
      expect(view.x).toBeCloseTo((360 - layout.width * view.scale) / 2);
      expect(view.y).toBeCloseTo((520 - layout.height * view.scale) / 2);
    }
    // Deterministic: identical input, identical positions.
    expect(
      layoutKnowledge({
        expandedSubjectId: null,
        expandedModuleId: null,
        selectedNodeId: null,
        relations,
      }),
    ).toEqual(overview);
    expect(
      layoutKnowledge({
        expandedSubjectId: "matematica",
        expandedModuleId: "mat-funcoes",
        selectedNodeId: "mat-funcoes",
        relations,
      }),
    ).toEqual(moduleExpanded);
    // Selecting a sibling subtopic does not reshuffle the outer ring.
    const sibling = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: "mat-funcoes",
      selectedNodeId: "mat-funcoes-quadratica",
      relations,
    });
    const outerOf = (layout: KnowledgeLayout) =>
      layout.nodes.filter((n) => n.ring === 2).map((n) => n.node.id);
    expect(outerOf(sibling)).toEqual(outerOf(moduleExpanded));
  });
  it("semantic zoom tiers use hysteresis and a label budget", () => {
    expect(nextZoomTier(0.5, null)).toBe("low");
    expect(nextZoomTier(0.85, null)).toBe("mid");
    expect(nextZoomTier(1.4, null)).toBe("high");
    // Hysteresis: crossing back requires passing the lower band.
    expect(nextZoomTier(0.65, "mid")).toBe("mid");
    expect(nextZoomTier(0.59, "mid")).toBe("low");
    expect(nextZoomTier(0.68, "low")).toBe("low");
    expect(nextZoomTier(0.72, "low")).toBe("mid");
    expect(nextZoomTier(1.2, "high")).toBe("high");
    expect(nextZoomTier(1.1, "high")).toBe("mid");
    expect(nextZoomTier(1.25, "mid")).toBe("mid");
    expect(nextZoomTier(1.3, "mid")).toBe("high");

    const overview = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations: INITIAL_KNOWLEDGE_PACKAGE.relations,
    });
    expect(visibleLabelIds(overview.nodes, "low").size).toBeLessThanOrEqual(15);
    expect(visibleLabelIds(overview.nodes, "mid").size).toBeLessThanOrEqual(25);
    expect(visibleLabelIds(overview.nodes, "high").size).toBe(30);
    // Focus/direct ids always keep their label.
    const always = new Set(["artes"]);
    expect(visibleLabelIds(overview.nodes, "low", always).has("artes")).toBe(true);
  });
  it("focal pinch math anchors the world point under the fingers", () => {
    const layout = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations: INITIAL_KNOWLEDGE_PACKAGE.relations,
    });
    const fit = clampKnowledgeView({ scale: 1.2, x: -50, y: -60 }, layout, 360, 520, {
      maxScale: 2.2,
    });
    const focal = { x: 260, y: 140 };
    const zoomed = zoomViewAtPoint(fit, focal, 1.1, layout, 360, 520, { maxScale: 2.2 });
    expect(zoomed.scale).toBeCloseTo(fit.scale * 1.1);
    const worldBefore = {
      x: (focal.x - fit.x) / fit.scale,
      y: (focal.y - fit.y) / fit.scale,
    };
    expect(zoomed.x + worldBefore.x * zoomed.scale).toBeCloseTo(focal.x, 0);
    expect(zoomed.y + worldBefore.y * zoomed.scale).toBeCloseTo(focal.y, 0);
    // A wild ratio is tamed: no 2.5x jump in one frame.
    const jumped = zoomViewAtPoint(fit, focal, 2.5, layout, 360, 520, { maxScale: 2.2 });
    expect(jumped.scale).toBeLessThanOrEqual(fit.scale * 1.35 + 1e-9);
    // Pan is bounded: content can never be lost off-screen.
    const panned = panViewBy(zoomed, 5000, -5000, layout, 360, 520, { maxScale: 2.2 });
    expect(panned.x).toBeLessThanOrEqual(0);
    expect(panned.y).toBeGreaterThanOrEqual(520 - layout.height * panned.scale);
    // Neighborhood fit centers the selected bounds.
    const subjectLayout = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: null,
      selectedNodeId: "matematica",
      relations: INITIAL_KNOWLEDGE_PACKAGE.relations,
    });
    const bounds = layoutBounds(subjectLayout.nodes, new Set(["matematica"]))!;
    const neighborhood = fitBoundsView(bounds, 360, 520, { padding: 18, maxScale: 1.2 });
    const center = subjectLayout.nodes.find((n) => n.node.id === "matematica")!;
    expect(neighborhood.x + center.x * neighborhood.scale).toBeCloseTo(180, 0);
  });
  it("only relevant edges are drawn and they trim to the rim", () => {
    const relations = INITIAL_KNOWLEDGE_PACKAGE.relations;
    const overview = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations,
    });
    // Overview: no subtopic relations, only aggregated subject edges.
    expect(relevantRelationEdges(overview, relations)).toEqual([]);
    const aggregated = aggregatedSubjectRelations(relations);
    expect(relevantAggregatedEdges(overview, aggregated, null).length).toBe(aggregated.length);

    const subjectExpanded = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: null,
      selectedNodeId: "matematica",
      relations,
    });
    const focusEdges = relevantAggregatedEdges(subjectExpanded, aggregated, "matematica");
    expect(focusEdges.length).toBeGreaterThan(0);
    expect(
      focusEdges.every((e) => e.fromSubjectId === "matematica" || e.toSubjectId === "matematica"),
    ).toBe(true);

    const moduleExpanded = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: "mat-funcoes",
      selectedNodeId: "mat-funcoes-afim",
      relations,
    });
    const ringById = new Map(moduleExpanded.nodes.map((n) => [n.node.id, n.ring]));
    const relevant = relevantRelationEdges(moduleExpanded, relations);
    expect(relevant.length).toBeGreaterThan(0);
    for (const relation of relevant) {
      // No neighbor-neighbor clutter.
      expect(
        Math.min(ringById.get(relation.fromId)!, ringById.get(relation.toId)!),
      ).toBeLessThanOrEqual(1);
    }
    // Trimmed edges start/end at the rims, arrow visible.
    const a = moduleExpanded.nodes.find((n) => n.ring === 0)!;
    const b = moduleExpanded.nodes.find((n) => n.ring === 1)!;
    const trimmed = trimmedEdge(a, b)!;
    expect(Math.hypot(trimmed.x1 - a.x, trimmed.y1 - a.y)).toBeCloseTo(a.r + 2);
    expect(Math.hypot(trimmed.x2 - b.x, trimmed.y2 - b.y)).toBeCloseTo(b.r + 3);
    expect(trimmedEdge(a, a)).toBeNull();
  });
  it("EF subjects are disambiguated and palette colors are unique", () => {
    expect(displayNodeName(nodeById("portugues-ef")!, "pt-BR")).toBe("Português (EF)");
    expect(displayNodeName(nodeById("portugues")!, "pt-BR")).toBe("Português");
    expect(displayNodeName(nodeById("matematica-ef")!, "pt-BR")).toBe("Matemática (EF)");
    expect(displaySubjectName("historia-ef", "pt-BR")).toBe("História (EF)");
    const groups = searchKnowledge("portugues");
    const groupNames = groups.map((g) => g.subjectName);
    expect(groupNames).toContain("Português (EF)");
    expect(groupNames).toContain("Português");
    const colors = knowledgeNodes()
      .filter((n) => n.kind === "subject")
      .map((n) => subjectColor(n.id));
    expect(new Set(colors).size).toBe(colors.length);
  });
  it("layout respects visibleIds and stays a few dozen with many neighbors", () => {
    const relations = INITIAL_KNOWLEDGE_PACKAGE.relations;
    const filtered = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: null,
      selectedNodeId: "matematica",
      relations,
      visibleIds: new Set(["matematica"]),
    });
    expect(filtered.nodes.map((n) => n.node.id)).toEqual(["matematica"]);

    const many = knowledgeNodes()
      .filter((n) => n.kind === "submodule" && n.moduleId !== "mat-funcoes")
      .map((n, i) =>
        relation(
          `many-${String(i).padStart(3, "0")}`,
          "interdisciplinary",
          "mat-funcoes-afim",
          n.id,
        ),
      );
    const capped = layoutKnowledge({
      expandedSubjectId: "matematica",
      expandedModuleId: "mat-funcoes",
      selectedNodeId: "mat-funcoes",
      relations: many,
    });
    // Outer ring is capped: focus + subtopics + at most 14 neighbors.
    expect(capped.nodes.length).toBeLessThanOrEqual(24);
    expect(new Set(capped.nodes.map((n) => n.node.id)).size).toBe(capped.nodes.length);
  });
  it("search supports synonyms and groups by subject", () => {
    const groups = searchKnowledge("funcao afim");
    expect(groups[0]?.nodes.some((n) => n.id === "mat-funcoes-afim")).toBe(true);
    expect(
      searchKnowledge("MRU")
        .flatMap((g) => g.nodes)
        .some((n) => n.id === "fis-cinematica-mru"),
    ).toBe(true);
  });
  it("recommendations prioritize pending prerequisites with reasons", () => {
    const evidence = new Map<string, KnowledgeNodeEvidence>();
    const recs = recommendationsFor(
      "mat-funcoes-afim",
      INITIAL_KNOWLEDGE_PACKAGE.relations,
      evidence,
    );
    expect(recs[0]!.group).toBe("pending_prerequisite");
    expect(recs[0]!.nodeId).toBe("mat-basica-equacoes");
    expect(recs.every((r) => r.reasonKey.startsWith("knowledgeWeb."))).toBe(true);
  });
  it("restore preserves incompatible ids instead of discarding", () => {
    const restored = restorePersonalState({
      exploredNodeIds: ["mat-funcoes-afim", "removed-node"],
      history: ["removed-node"],
      selectedNodeId: "removed-node",
      view: { scale: 0.3, x: 5, y: 6 },
      learningStates: { gone: { state: "consolidated", scope: "subtopic" } },
    });
    expect(restored.view).toEqual({ scale: 0.3, x: 5, y: 6 });
    expect(restored.exploredNodeIds).toEqual(["mat-funcoes-afim"]);
    expect(restored.selectedNodeId).toBeNull();
    expect(restored.unresolvedNodeIds).toContain("removed-node");
    expect(restored.unresolvedNodeIds).toContain("gone");
  });

  it("tap identity: every subject node resolves to itself, never a neighbor", () => {
    const relations = INITIAL_KNOWLEDGE_PACKAGE.relations;
    const overview = layoutKnowledge({
      expandedSubjectId: null,
      expandedModuleId: null,
      selectedNodeId: null,
      relations,
    });
    const aggregated = aggregatedSubjectRelations(relations);
    const byId = new Map(overview.nodes.map((n) => [n.node.id, n]));
    const edges = aggregated.flatMap((edge) => {
      const a = byId.get(edge.fromSubjectId)!;
      const b = byId.get(edge.toSubjectId)!;
      const trimmed = trimmedEdge(a, b);
      return trimmed
        ? [
            {
              id: edge.id,
              x1: trimmed.x1,
              y1: trimmed.y1,
              x2: trimmed.x2,
              y2: trimmed.y2,
              pressable: true,
            },
          ]
        : [];
    });
    const labelIds = visibleLabelIds(overview.nodes, "high");
    // Regression: tapping Português opened Artes because overlapping
    // 92-wide pressable boxes let render order steal the tap.
    for (const placed of overview.nodes) {
      expect(hitTestKnowledge(overview, edges, { x: placed.x, y: placed.y }, labelIds)).toEqual({
        kind: "node",
        id: placed.node.id,
      });
      // Label anchor tap also resolves to the same subject.
      expect(
        hitTestKnowledge(overview, edges, { x: placed.x, y: placed.y + placed.r + 16 }, labelIds),
      ).toEqual({ kind: "node", id: placed.node.id });
    }
    const portugues = byId.get("portugues")!;
    expect(
      hitTestKnowledge(overview, edges, { x: portugues.x, y: portugues.y }, labelIds)?.id,
    ).toBe("portugues");
    expect(
      hitTestKnowledge(overview, edges, { x: portugues.x, y: portugues.y }, labelIds)?.id,
    ).not.toBe("artes");
    // Expanded rings: every module/subtopic center is itself.
    for (const subject of overview.nodes) {
      const expanded = layoutKnowledge({
        expandedSubjectId: subject.node.id,
        expandedModuleId: null,
        selectedNodeId: subject.node.id,
        relations,
      });
      for (const placed of expanded.nodes)
        expect(hitTestKnowledge(expanded, [], { x: placed.x, y: placed.y })).toEqual({
          kind: "node",
          id: placed.node.id,
        });
      for (const mod of childrenOf(subject.node.id)) {
        const moduleLayout = layoutKnowledge({
          expandedSubjectId: subject.node.id,
          expandedModuleId: mod.id,
          selectedNodeId: mod.id,
          relations,
        });
        for (const placed of moduleLayout.nodes)
          expect(hitTestKnowledge(moduleLayout, [], { x: placed.x, y: placed.y })).toEqual({
            kind: "node",
            id: placed.node.id,
          });
      }
    }
    // Empty space resolves to nothing (double-tap zoom territory).
    expect(hitTestKnowledge(overview, edges, { x: -500, y: -500 }, labelIds)).toBeNull();
  });
  it("identity audit: hierarchy, search, filters, recommendations, relations", () => {
    const relations = INITIAL_KNOWLEDGE_PACKAGE.relations;
    const subjects = knowledgeNodes().filter((n) => n.kind === "subject");
    expect(subjects).toHaveLength(30);
    // Breadcrumb/list identity: children always belong to the parent.
    for (const subject of subjects) {
      for (const mod of childrenOf(subject.id)) {
        expect(mod.kind).toBe("module");
        expect(mod.subjectId).toBe(subject.id);
        for (const sub of childrenOf(mod.id)) {
          expect(sub.kind).toBe("submodule");
          expect(sub.moduleId).toBe(mod.id);
          expect(sub.subjectId).toBe(subject.id);
        }
      }
    }
    // Search: exact subject names land in their own group, EF apart.
    for (const subject of subjects) {
      const groups = searchKnowledge(displayNodeName(subject, "pt-BR"));
      const hit = groups.flatMap((g) => g.nodes).find((n) => n.id === subject.id);
      expect(hit, subject.id).toBeDefined();
      const group = groups.find((g) => g.nodes.some((n) => n.id === subject.id))!;
      expect(group.subjectId).toBe(subject.id);
    }
    // Filters: subject filter keeps only that subject; relation-type
    // filter keeps subjects/modules via ancestors (never blanks).
    const evidence = new Map<string, KnowledgeNodeEvidence>();
    for (const subject of subjects) {
      const kept = subjects.filter((n) =>
        nodeMatchesFilters(
          n,
          { ...DEFAULT_KNOWLEDGE_FILTERS, subjectId: subject.id },
          evidence,
          relations,
          new Set(),
        ),
      );
      expect(kept.map((n) => n.id)).toEqual([subject.id]);
    }
    for (const type of ["prerequisite", "complementary", "interdisciplinary"] as const) {
      const ids = relationTypeNodeIds(relations, type);
      const keptSubjects = subjects.filter((n) =>
        nodeMatchesFilters(
          n,
          { ...DEFAULT_KNOWLEDGE_FILTERS, relationType: type },
          evidence,
          relations,
          new Set(),
          ids,
        ),
      );
      expect(keptSubjects.length, type).toBeGreaterThan(0);
      for (const kept of keptSubjects) expect(ids.has(kept.id)).toBe(true);
    }
    // Explored ancestors: exploring a subtopic explores its module/subject.
    const explored = exploredWithAncestors(new Set(["mat-funcoes-afim"]));
    expect(explored.has("mat-funcoes")).toBe(true);
    expect(explored.has("matematica")).toBe(true);
    expect(explored.has("portugues")).toBe(false);
    // Stale filters relax around an explicit selection.
    const adjusted = filtersForSelectedNode(
      nodeById("portugues")!,
      {
        subjectId: "matematica",
        state: "consolidated",
        relationType: null,
        explored: "unexplored",
      },
      evidence,
      relations,
      new Set(["portugues"]),
    );
    expect(adjusted.subjectId).toBe("portugues");
    expect(adjusted.state).toBeNull();
    expect(adjusted.explored).toBe("all");
    // Recommendations/relations: recommended node is a real endpoint.
    for (const subject of subjects) {
      for (const rec of recommendationsFor(subject.id, relations, evidence)) {
        expect([rec.relation.fromId, rec.relation.toId]).toContain(rec.nodeId);
        expect(nodeById(rec.nodeId)).not.toBeNull();
      }
    }
    for (const relation of relations) {
      expect(nodeById(relation.fromId)!.subjectId).not.toBeNull();
      expect(nodeById(relation.toId)!.subjectId).not.toBeNull();
    }
    // Aggregated edges: endpoints are the subjects they claim.
    for (const edge of aggregatedSubjectRelations(relations)) {
      for (const relationId of edge.relationIds) {
        const relation = relations.find((r) => r.id === relationId)!;
        const pair = new Set([
          nodeById(relation.fromId)!.subjectId,
          nodeById(relation.toId)!.subjectId,
        ]);
        expect(pair).toEqual(new Set([edge.fromSubjectId, edge.toSubjectId]));
      }
    }
  });
});
