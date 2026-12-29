import type { Subject } from "@study-platform/core";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Easing,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from "react-native";
import { useTranslation } from "react-i18next";

import { normalizeSearchText } from "@study-platform/core";

import { catalogSubjectForProfileSubject } from "../../catalog/auto-track-logic";
import { CATALOG_SUBJECTS } from "../../catalog/catalog-data";
import { trackById } from "../../catalog/catalog-logic";
import { addCatalogSelection } from "../../catalog/catalog-service";
import { loadStudyData } from "../../services/content-service";
import type { ConceptNode } from "../../catalog/concept-graph";
import {
  aggregatedSubjectRelations,
  cameraFlightDistance,
  centeredFocusView,
  childrenOf,
  clampKnowledgeView,
  coverageBySubject,
  DIM_CIRCLE_OPACITY,
  DIM_LABEL_OPACITY,
  displayNodeName,
  displaySubjectName,
  emptyPersonalState,
  exploredWithAncestors,
  filtersForSelectedNode,
  fitBoundsView,
  fitKnowledgeView,
  flightDurationMs,
  focusScaleFor,
  hitTestKnowledge,
  isElasticView,
  knowledgeNodes,
  labelCounterScaleRanges,
  labelFontSizeForScale,
  labelZoomOpacityRanges,
  layoutBounds,
  layoutKnowledge,
  nextZoomTier,
  nodeById,
  nodeMatchesFilters,
  panViewByRaw,
  parentId,
  publishedRelations,
  pushHistory,
  rawViewFromRubberBand,
  recommendationsFor,
  recommendedNodeIds,
  relationDegreeMap,
  relationTypeNodeIds,
  relationsForNode,
  relevantAggregatedEdges,
  relevantRelationEdges,
  resolveKnowledgeCameraMotion,
  rubberBandView,
  searchKnowledge,
  subjectColor,
  trimmedEdge,
  visibleLabelIds,
  zoomViewAtPoint,
  zoomViewAtPointRaw,
  type KnowledgeCameraMoveKind,
  type KnowledgeDimLevel,
  type KnowledgeFilters,
  type KnowledgeLayout,
  type KnowledgeNodeEvidence,
  type KnowledgePackage,
  type KnowledgePersonalState,
  type KnowledgeRelation,
  type KnowledgeRelationType,
  type KnowledgeViewOptions,
  type KnowledgeViewTransform,
  type KnowledgeZoomTier,
  type LearningState,
} from "../../knowledge-web/knowledge-logic";
import { INITIAL_KNOWLEDGE_PACKAGE } from "../../knowledge-web/knowledge-data";
import { nodeIcon, subjectIcon } from "../../knowledge-web/knowledge-icons";
import {
  buildKnowledgeEvidence,
  installStagedKnowledgePackage,
  loadActiveKnowledgePackage,
  loadKnowledgePersonal,
  rollbackKnowledgePackage,
  saveKnowledgePersonal,
  stageKnowledgePackageText,
} from "../../knowledge-web/knowledge-service";
import { useReducedMotion } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { loadRefinementData } from "../../refinement/refinement-service";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { usePreservedState } from "../../store/use-preserved-state";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Text } from "../app-text";
import { Card } from "../card";
import { Chip } from "../chip";
import { Icon, type IconName } from "../icon";
import { FUNCTIONAL_GLASS } from "../glass-logic";
import { GlassSheet } from "../glass-sheet";
import { GlassSurface } from "../glass-surface";
import { SectionHeader } from "../section-header";
import { TextField } from "../text-field";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  activeFilterCount as countActiveFilters,
  resolvePeekNodeId,
  suggestedFocus,
  trackDimLevel,
} from "../../knowledge-web/knowledge-suggestion";

const STATE_COLORS: Record<LearningState, string> = {
  no_evidence: "#9E9E9E",
  in_progress: "#1E88E5",
  consolidating: "#F9A825",
  consolidated: "#2E7D32",
};
const STATE_ICONS: Record<LearningState, string> = {
  no_evidence: "○",
  in_progress: "◐",
  consolidating: "◑",
  consolidated: "●",
};
const EDGE_COLORS: Record<KnowledgeRelationType, string> = {
  prerequisite: "#FF2D96",
  complementary: "#1E88E5",
  interdisciplinary: "#FF8C00",
};
const EXPLORED = "explored" as const;
const ALL_FILTER = "all" as const;
const UNEXPLORED = "unexplored" as const;
const STAR = "★";
const SEP = " · ";
const COLON = ": ";
const SPACE = " ";
const DASH = "-";
const PLUS = "+";
const MINUS = "−";
const CRUMB_SEP = "›";
const BOX_NONE = "box-none" as const;
const ELLIPSIZE_TAIL = "tail" as const;
const SUBJECT_NODES = knowledgeNodes().filter((n) => n.kind === "subject");
const RELATION_TYPES = ["prerequisite", "complementary", "interdisciplinary"] as const;
const INTERDISCIPLINARY = "interdisciplinary" as const;
const ICON_ON_FILL = "#FFFFFF";
const SEARCH_SHEET = "search" as const;
const FILTERS_SHEET = "filters" as const;
const LEGEND_SHEET = "legend" as const;
const PEEK_SHEET = "peek" as const;
const SUGGESTION_TEST_ID = "knowledge-suggestion";
const SUGGESTION_DISMISS_TEST_ID = "knowledge-suggestion-dismiss";
const SKELETON_TEST_ID = "knowledge-skeleton";
const RECENTER_ICON = "crosshairs-gps" as const;
const SUGGESTION_MARK = "◎ ";

/**
 * Teia B+ "Explorar o mapa, guiado sem hero" (Gabriel approved
 * 2026-12-29): no hero, no grade — the map owns the fold. Guidance
 * lives inside the map (yellow ring + glass suggestion chip with
 * the reason stated, dismissible for the session), controls are
 * glass over the canvas, search/filters/legend live in GlassSheets,
 * and the peek sheet is the fixed bar above the island (collapsed)
 * expanding into the node detail. Canvas/graph/camera/symbols and
 * the direct Abrir aulas / Praticar 10 shortcuts are untouched.
 */
interface Props {
  subjects: Subject[];
  /** Catalog ids: the shell materializes the subject/module into
   * the profile when needed, then opens its lessons exactly. */
  onOpenSubject: (catalogSubjectId: string, catalogModuleId: string | null) => void;
}

/** Camera bounds: zoom out a little past fit, never lose content. */
function cameraOptions(
  layout: KnowledgeLayout,
  viewport: { width: number; height: number },
): KnowledgeViewOptions {
  const fitScale = fitKnowledgeView(layout, viewport.width, viewport.height, {
    padding: 0,
    maxScale: Number.POSITIVE_INFINITY,
  }).scale;
  // Cap the floor so a tiny filtered layout (huge fit scale) can
  // never force the camera to max zoom through the clamp.
  return { minScale: Math.min(0.9, fitScale * 0.55), maxScale: 2.2 };
}
function fitAllView(
  layout: KnowledgeLayout,
  viewport: { width: number; height: number },
): KnowledgeViewTransform {
  return fitKnowledgeView(layout, viewport.width, viewport.height, {
    padding: 12,
    maxScale: 1.05,
  });
}

export function KnowledgeWebSection({ subjects, onOpenSubject }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const locale = useUiStore((s) => s.locale);
  const [pkg, setPkg] = useState<KnowledgePackage>(INITIAL_KNOWLEDGE_PACKAGE);
  const [personal, setPersonal] = useState<KnowledgePersonalState>(emptyPersonalState);
  const [evidence, setEvidence] = useState<Map<string, KnowledgeNodeEvidence>>(new Map());
  const [identity, setIdentity] = useState<{
    trackId: string | null;
    topics: { subjectId: string; parentTopicId: string | null; name: string }[];
  }>({ trackId: null, topics: [] });
  const [query, setQuery] = useState("");
  const [listMode, setListMode] = useState(false);
  const [sheet, setSheet] = useState<"search" | "filters" | "legend" | "peek" | null>(null);
  const [scope, setScope] = usePreservedState<"track" | "all">("knowledge:scope", "track");
  // Dismissing the suggestion lasts the session (survives section
  // switches via preserved state, resets on app restart).
  const [dismissedSuggestion, setDismissedSuggestion] = usePreservedState<string | null>(
    "knowledge:dismissedSuggestion",
    null,
  );
  const [selectedRelation, setSelectedRelation] = useState<KnowledgeRelation | null>(null);
  const [notice, setNotice] = useState<{ text: string; retry: "practice" | null } | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);
  const windowHeight = useWindowDimensions().height;
  const [viewport, setViewport] = useState({ width: 360, height: 520 });
  const [tier, setTier] = useState<KnowledgeZoomTier>("mid");
  const loaded = useRef(false);
  const fade = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;

  const { selectedNodeId, expandedSubjectId, expandedModuleId, filters } = personal;
  const committedScale = personal.view.scale;

  useEffect(() => {
    let alive = true;
    setLoadError(false);
    void Promise.all([
      loadActiveKnowledgePackage(),
      loadKnowledgePersonal(),
      loadRefinementData().catch(() => null),
    ])
      .then(([activePkg, saved, refinement]) => {
        if (!alive) return;
        setPkg(activePkg);
        setPersonal(saved);
        setEvidence(buildKnowledgeEvidence(refinement));
        if (refinement)
          setIdentity({
            trackId: refinement.goalTrackId,
            topics: refinement.topics.map((topic) => ({
              subjectId: topic.subjectId,
              parentTopicId: topic.parentTopicId,
              name: topic.name,
            })),
          });
        loaded.current = true;
        setIsLoaded(true);
      })
      .catch(() => {
        if (alive) setLoadError(true);
      });
    if (!reducedMotion)
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    return () => {
      alive = false;
    };
  }, [fade, reducedMotion, loadNonce]);

  useEffect(() => {
    if (!loaded.current) return;
    const timer = setTimeout(() => {
      const learningStates = Object.fromEntries(
        [...evidence.values()]
          .filter((e) => e.state !== "no_evidence")
          .map((e) => [e.nodeId, { state: e.state, scope: e.scope }]),
      );
      void saveKnowledgePersonal({ ...personal, learningStates });
    }, 350);
    return () => clearTimeout(timer);
  }, [personal, evidence]);

  const relations = useMemo(() => publishedRelations(pkg), [pkg]);
  const aggregated = useMemo(() => aggregatedSubjectRelations(relations), [relations]);
  const degree = useMemo(() => relationDegreeMap(relations), [relations]);
  const exploredExact = useMemo(
    () => new Set(personal.exploredNodeIds),
    [personal.exploredNodeIds],
  );
  const explored = useMemo(() => exploredWithAncestors(exploredExact), [exploredExact]);
  const selected = nodeById(selectedNodeId);
  const recommendations = useMemo(
    () => recommendationsFor(selectedNodeId, relations, evidence),
    [selectedNodeId, relations, evidence],
  );
  const recommended = useMemo(
    () => recommendedNodeIds(selectedNodeId, relations, evidence),
    [selectedNodeId, relations, evidence],
  );
  /* Teia B+ guidance: track subjects, suggested focus with stated
   * reason, first visit, and the peek node (never a dead bar). */
  const trackSubjectIds = useMemo(
    () => (identity.trackId ? (trackById(identity.trackId)?.subjectIds ?? []) : []),
    [identity.trackId],
  );
  const suggestion = useMemo(
    () => (isLoaded ? suggestedFocus({ relations, evidence, trackSubjectIds }) : null),
    [isLoaded, relations, evidence, trackSubjectIds],
  );
  const firstVisit =
    isLoaded && personal.exploredNodeIds.length === 0 && personal.history.length === 0;
  const peekNodeId = resolvePeekNodeId({
    selectedNodeId,
    history: personal.history,
    suggestedNodeId: suggestion?.nodeId ?? null,
  });
  const peekNode = nodeById(peekNodeId);
  const showSuggestionChip =
    suggestion !== null &&
    dismissedSuggestion !== suggestion.nodeId &&
    selectedNodeId !== suggestion.nodeId;
  const relationTypeIds = useMemo(
    () => (filters.relationType ? relationTypeNodeIds(relations, filters.relationType) : null),
    [filters.relationType, relations],
  );

  const visibleIds = useMemo(() => {
    const candidates = new Map<string, ConceptNode>();
    const add = (node: ConceptNode | null | undefined) => {
      if (node) candidates.set(node.id, node);
    };
    if (expandedModuleId) {
      add(nodeById(expandedModuleId));
      const subtopics = childrenOf(expandedModuleId);
      subtopics.forEach(add);
      const sources = [...subtopics.map((n) => n.id), ...(selectedNodeId ? [selectedNodeId] : [])];
      for (const sourceId of sources)
        for (const relation of relationsForNode(relations, sourceId))
          add(nodeById(relation.fromId === sourceId ? relation.toId : relation.fromId));
    } else if (expandedSubjectId) {
      add(nodeById(expandedSubjectId));
      childrenOf(expandedSubjectId).forEach(add);
      for (const edge of aggregated) {
        if (edge.fromSubjectId === expandedSubjectId) add(nodeById(edge.toSubjectId));
        if (edge.toSubjectId === expandedSubjectId) add(nodeById(edge.fromSubjectId));
      }
      add(selected);
    } else {
      SUBJECT_NODES.forEach(add);
    }
    const ids = new Set<string>();
    for (const node of candidates.values()) {
      if (nodeMatchesFilters(node, filters, evidence, relations, explored, relationTypeIds))
        ids.add(node.id);
    }
    if (selected) ids.add(selected.id);
    return ids;
  }, [
    expandedModuleId,
    expandedSubjectId,
    selectedNodeId,
    selected,
    relations,
    aggregated,
    filters,
    evidence,
    explored,
    relationTypeIds,
  ]);

  const layout = useMemo(
    () =>
      layoutKnowledge({
        expandedSubjectId,
        expandedModuleId,
        selectedNodeId,
        relations,
        visibleIds,
      }),
    [expandedSubjectId, expandedModuleId, selectedNodeId, relations, visibleIds],
  );
  const layoutById = useMemo(() => new Map(layout.nodes.map((n) => [n.node.id, n])), [layout]);
  const coverage = useMemo(() => coverageBySubject(relations), [relations]);
  const searchGroups = useMemo(() => searchKnowledge(query, locale), [query, locale]);

  /* Direct neighborhood: selection focus fades the rest, never
   * removes it (Kumu showcase / Obsidian local graph). */
  const directIds = useMemo(() => {
    if (!selected) return null;
    const ids = new Set<string>([selected.id]);
    const parent = parentId(selected);
    if (parent) ids.add(parent);
    for (const child of childrenOf(selected.id)) ids.add(child.id);
    for (const relation of relationsForNode(relations, selected.id)) {
      ids.add(relation.fromId);
      ids.add(relation.toId);
    }
    if (selected.kind === "subject")
      for (const edge of aggregated) {
        if (edge.fromSubjectId === selected.id) ids.add(edge.toSubjectId);
        if (edge.toSubjectId === selected.id) ids.add(edge.fromSubjectId);
      }
    if (expandedSubjectId) ids.add(expandedSubjectId);
    if (expandedModuleId) ids.add(expandedModuleId);
    return ids;
  }, [selected, relations, aggregated, expandedSubjectId, expandedModuleId]);

  const labelIds = useMemo(
    () => visibleLabelIds(layout.nodes, tier, directIds),
    [layout, tier, directIds],
  );
  /* Counter-readable labels: type size compensates the committed
   * camera scale so labels stay ~11.5dp on screen. */
  const labelFontSize = labelFontSizeForScale(committedScale);

  const stateLabel = useCallback(
    (state: LearningState) =>
      t(
        `knowledgeWeb.${state === "no_evidence" ? "noEvidence" : state === "in_progress" ? "inProgress" : state}`,
      ),
    [t],
  );

  /* ---- Camera -------------------------------------------------
   * Animated values on the native driver; gesture moves update
   * Animated + refs ONLY (zero setState / re-render per frame).
   * Personal view + semantic tier commit on release, button, or
   * fit — never mid-gesture. */
  const camScale = useRef(new Animated.Value(0.85)).current;
  const camX = useRef(new Animated.Value(0)).current;
  const camY = useRef(new Animated.Value(0)).current;
  /* Pilot C2: one focus progress (0 -> 1) drives the neighborhood
   * dim of nodes/edges in the same rhythm as the flight; the
   * reduced-motion framing swap fades through cameraFade. Both
   * native driver, zero re-render per frame. */
  const focusProgress = useRef(new Animated.Value(1)).current;
  const cameraFade = useRef(new Animated.Value(1)).current;
  const liveCamera = useRef<KnowledgeViewTransform>({ scale: 0.85, x: 0, y: 0 });
  /* Unresisted gesture camera; the screen shows its rubber-band
   * image, commits always go through the hard clamp. */
  const rawCamera = useRef<KnowledgeViewTransform>({ scale: 0.85, x: 0, y: 0 });
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const lowEndRef = useRef(lowEnd);
  lowEndRef.current = lowEnd;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  /* Stable interpolation nodes for dim/label opacity: finite
   * (from, to, ring) combinations, cached so memoized graph
   * nodes/edges never re-render because an object identity moved. */
  const interpCache = useRef(new Map<string, Animated.AnimatedInterpolation<number>>()).current;
  const focusInterp = useCallback(
    (from: number, to: number) => {
      const key = `focus:${from}:${to}`;
      let node = interpCache.get(key);
      if (!node) {
        node = focusProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [from, to],
          extrapolate: "clamp",
        });
        interpCache.set(key, node);
      }
      return node;
    },
    [focusProgress, interpCache],
  );
  const labelOpacityNode = useCallback(
    (fromDim: number, toDim: number, ring: 0 | 1 | 2) => {
      const key = `label:${fromDim}:${toDim}:${ring}`;
      let node = interpCache.get(key);
      if (!node) {
        const zoom = camScale.interpolate({
          ...labelZoomOpacityRanges(ring),
          extrapolate: "clamp",
        });
        node = Animated.multiply(
          focusInterp(fromDim, toDim),
          zoom,
        ) as unknown as Animated.AnimatedInterpolation<number>;
        interpCache.set(key, node);
      }
      return node;
    },
    [camScale, focusInterp, interpCache],
  );
  const continuousCamera = resolveKnowledgeCameraMotion(theme.id, "flight", {
    reducedMotion,
    lowEnd,
  }).continuousDim;
  /* Label counter-scale tracks the live zoom between commits;
   * recreated only when the committed scale (and font) changes. */
  const labelScaleNode = useMemo(
    () =>
      continuousCamera
        ? camScale.interpolate({
            ...labelCounterScaleRanges(committedScale),
            extrapolate: "clamp",
          })
        : null,
    [camScale, committedScale, continuousCamera],
  );

  useEffect(() => {
    const scaleListener = camScale.addListener(({ value }) => {
      liveCamera.current.scale = value;
    });
    const xListener = camX.addListener(({ value }) => {
      liveCamera.current.x = value;
    });
    const yListener = camY.addListener(({ value }) => {
      liveCamera.current.y = value;
    });
    return () => {
      camScale.removeListener(scaleListener);
      camX.removeListener(xListener);
      camY.removeListener(yListener);
    };
  }, [camScale, camX, camY]);

  /* Resolve a named existing motion token against the live theme. */
  const springTokenFor = useCallback((name: string) => {
    const motion = themeRef.current.motion;
    switch (name) {
      case "returnSpring":
        return motion.sheet.returnSpring;
      case "spatialDefault":
        return motion.scheme.spatialDefault;
      case "spatialFast":
        return motion.scheme.spatialFast;
      case "effectsDefault":
        return motion.scheme.effectsDefault;
      default:
        return motion.spring.gentle;
    }
  }, []);
  const curveEasingFor = useCallback((name: string) => {
    const curve = themeRef.current.motion.curve[name as keyof typeof themeRef.current.motion.curve];
    return Easing.bezier(curve[0], curve[1], curve[2], curve[3]);
  }, []);

  /**
   * The single camera animation point (Pilot C2): focus flight,
   * zoom buttons, double-tap, recenter, overview, elastic border
   * return and the inertia landing all inherit the theme voice
   * resolved by resolveKnowledgeCameraMotion. The committed view
   * is always the hard clamp — springs/elasticity are visual only.
   */
  const applyCamera = useCallback(
    (
      target: KnowledgeViewTransform,
      animate: boolean,
      move?: { kind: KnowledgeCameraMoveKind; velocity?: { x: number; y: number } },
    ) => {
      const clamped = clampKnowledgeView(
        target,
        layoutRef.current,
        viewportRef.current.width,
        viewportRef.current.height,
        cameraOptions(layoutRef.current, viewportRef.current),
      );
      const nextTier = nextZoomTier(clamped.scale, tierRef.current);
      tierRef.current = nextTier;
      setTier(nextTier);
      setPersonal((prev) =>
        Math.abs(prev.view.scale - clamped.scale) < 0.001 &&
        Math.abs(prev.view.x - clamped.x) < 0.5 &&
        Math.abs(prev.view.y - clamped.y) < 0.5
          ? prev
          : { ...prev, view: clamped },
      );
      camScale.stopAnimation();
      camX.stopAnimation();
      camY.stopAnimation();
      focusProgress.stopAnimation();
      cameraFade.stopAnimation();
      const settle = (snapFocus = true) => {
        liveCamera.current = clamped;
        rawCamera.current = clamped;
        camScale.setValue(clamped.scale);
        camX.setValue(clamped.x);
        camY.setValue(clamped.y);
        if (snapFocus) focusProgress.setValue(1);
        cameraFade.setValue(1);
      };
      if (!animate) {
        /* Commit only: a dim fade interrupted by the grab resumes
         * via resumeFocusProgress at the release site. */
        settle(false);
        return;
      }
      const motion = resolveKnowledgeCameraMotion(themeRef.current.id, move?.kind ?? "flight", {
        reducedMotion: reducedMotionRef.current,
        lowEnd: lowEndRef.current,
      });
      if (motion.reduced) {
        /* No flight/elastic/inertia: framing swaps in an 80ms
         * fade (40 out, set, 40 in), dim/labels at destination. */
        if (cameraFlightDistance(liveCamera.current, clamped) < 1) {
          settle();
          return;
        }
        const easing = curveEasingFor(motion.curve);
        Animated.timing(cameraFade, {
          toValue: 0,
          duration: 40,
          easing,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (!finished) return;
          liveCamera.current = clamped;
          rawCamera.current = clamped;
          camScale.setValue(clamped.scale);
          camX.setValue(clamped.x);
          camY.setValue(clamped.y);
          focusProgress.setValue(1);
          Animated.timing(cameraFade, {
            toValue: 1,
            duration: 40,
            easing,
            useNativeDriver: true,
          }).start();
        });
        return;
      }
      cameraFade.setValue(1);
      rawCamera.current = clamped;
      const distance = cameraFlightDistance(liveCamera.current, clamped);
      const animationFor = (
        value: Animated.Value,
        toValue: number,
        velocityDpPerMs: number,
        restDisplacement: number,
        restSpeed: number,
      ) =>
        motion.driver === "spring" && motion.spring
          ? Animated.spring(value, {
              toValue,
              ...springTokenFor(motion.spring),
              /* Gesture velocity carries into the landing: no
               * speed break on release (dp/ms -> dp/s). */
              velocity: velocityDpPerMs * 1000,
              restDisplacementThreshold: restDisplacement,
              restSpeedThreshold: restSpeed,
              useNativeDriver: true,
            })
          : Animated.timing(value, {
              toValue,
              duration: flightDurationMs(motion.duration!, distance),
              easing: curveEasingFor(motion.curve),
              useNativeDriver: true,
            });
      const animations: Animated.CompositeAnimation[] = [
        animationFor(camScale, clamped.scale, 0, 0.001, 0.01),
        animationFor(camX, clamped.x, move?.velocity?.x ?? 0, 0.5, 5),
        animationFor(camY, clamped.y, move?.velocity?.y ?? 0, 0.5, 5),
      ];
      if (motion.continuousDim) {
        /* Dim rides the flight progress (Material: effectsDefault). */
        animations.push(
          motion.effectsSpring
            ? Animated.spring(focusProgress, {
                toValue: 1,
                ...springTokenFor(motion.effectsSpring),
                restDisplacementThreshold: 0.001,
                restSpeedThreshold: 0.01,
                useNativeDriver: true,
              })
            : animationFor(focusProgress, 1, 0, 0.001, 0.01),
        );
      } else {
        focusProgress.setValue(1);
      }
      Animated.parallel(animations).start(({ finished }) => {
        /* Snap the spring rest residue so live == committed. */
        if (finished) settle();
      });
    },
    [camScale, camX, camY, focusProgress, cameraFade, springTokenFor, curveEasingFor],
  );
  const applyCameraRef = useRef(applyCamera);
  applyCameraRef.current = applyCamera;

  /* A grab interrupts the focus spring too; releasing without a
   * camera move resumes the dim to its destination. */
  const resumeFocusProgress = useCallback(() => {
    const motion = resolveKnowledgeCameraMotion(themeRef.current.id, "flight", {
      reducedMotion: reducedMotionRef.current,
      lowEnd: lowEndRef.current,
    });
    if (!motion.continuousDim) {
      focusProgress.setValue(1);
      return;
    }
    if (motion.effectsSpring) {
      Animated.spring(focusProgress, {
        toValue: 1,
        ...springTokenFor(motion.effectsSpring),
        restDisplacementThreshold: 0.001,
        restSpeedThreshold: 0.01,
        useNativeDriver: true,
      }).start();
    } else if (motion.driver === "spring" && motion.spring) {
      Animated.spring(focusProgress, {
        toValue: 1,
        ...springTokenFor(motion.spring),
        restDisplacementThreshold: 0.001,
        restSpeedThreshold: 0.01,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(focusProgress, {
        toValue: 1,
        duration: flightDurationMs(motion.duration!, 265),
        easing: curveEasingFor(motion.curve),
        useNativeDriver: true,
      }).start();
    }
  }, [focusProgress, springTokenFor, curveEasingFor]);
  const resumeFocusRef = useRef(resumeFocusProgress);
  resumeFocusRef.current = resumeFocusProgress;

  /* Fit on focus change (Pilot C2): overview fits the whole
   * layout; with a selection the flight centers the tapped node
   * in the NEW layout at neighborhood scale (cap 1.2, never
   * looser than the whole-layout fit), starting from the current
   * camera — no framing cut when expansion reshapes the layout.
   * The hard clamp in applyCamera still respects the borders. */
  const fitKeyRef = useRef("");
  useEffect(() => {
    const key = [
      expandedSubjectId ?? "overview",
      expandedModuleId ?? "",
      selectedNodeId ?? "",
      viewport.width,
      Math.round(layout.width),
      Math.round(layout.height),
    ].join("|");
    if (fitKeyRef.current === key) return;
    const animate = fitKeyRef.current !== "";
    fitKeyRef.current = key;
    const fit = fitAllView(layout, viewport);
    let target = fit;
    const placed = selected ? layoutById.get(selected.id) : undefined;
    if (selected && placed) {
      let neighborhoodScale: number | null = null;
      if (directIds) {
        const bounds = layoutBounds(layout.nodes, directIds);
        if (bounds)
          neighborhoodScale = fitBoundsView(bounds, viewport.width, viewport.height, {
            padding: 18,
            maxScale: 1.2,
          }).scale;
      }
      target = centeredFocusView(
        placed,
        focusScaleFor(fit.scale, neighborhoodScale),
        viewport.width,
        viewport.height,
      );
    }
    applyCamera(target, animate);
  }, [
    expandedSubjectId,
    expandedModuleId,
    selectedNodeId,
    selected,
    directIds,
    layout,
    layoutById,
    viewport,
    applyCamera,
  ]);

  const selectById = useCallback(
    (nodeId: string) => {
      const node = nodeById(nodeId);
      if (!node) return;
      setSelectedRelation(null);
      setPersonal((prev) => ({
        ...prev,
        // A stale filter must never hide the explicitly tapped /
        // searched / recommended node or its hierarchy.
        filters: filtersForSelectedNode(node, prev.filters, evidence, relations, explored),
        selectedNodeId: node.id,
        expandedSubjectId: node.kind === "subject" ? node.id : node.subjectId,
        expandedModuleId:
          node.kind === "module" ? node.id : node.kind === "submodule" ? node.moduleId : null,
        exploredNodeIds: [...new Set([...prev.exploredNodeIds, node.id])],
        history: pushHistory(prev.history, node.id),
      }));
    },
    [evidence, relations, explored],
  );
  const selectNode = useCallback((node: ConceptNode) => selectById(node.id), [selectById]);

  const overview = useCallback(() => {
    setSelectedRelation(null);
    setPersonal((prev) => ({
      ...prev,
      selectedNodeId: null,
      expandedSubjectId: null,
      expandedModuleId: null,
    }));
    // Already in overview but panned away: refit in place.
    if (!expandedSubjectId && !expandedModuleId)
      applyCamera(fitAllView(layoutRef.current, viewportRef.current), true);
  }, [expandedSubjectId, expandedModuleId, applyCamera]);

  const collapse = useCallback(() => {
    if (expandedModuleId) {
      setPersonal((prev) => ({
        ...prev,
        expandedModuleId: null,
        selectedNodeId: prev.expandedSubjectId,
      }));
    } else {
      overview();
    }
  }, [expandedModuleId, overview]);

  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      if (selectedRelation && sheet !== "peek") {
        setSelectedRelation(null);
        return true;
      }
      if (selectedNodeId || expandedSubjectId) {
        collapse();
        return true;
      }
      return false;
    },
    { enabled: true },
  );

  const zoomBy = useCallback(
    (ratio: number) => {
      const vp = viewportRef.current;
      applyCamera(
        zoomViewAtPoint(
          liveCamera.current,
          { x: vp.width / 2, y: vp.height / 2 },
          ratio,
          layoutRef.current,
          vp.width,
          vp.height,
          cameraOptions(layoutRef.current, vp),
        ),
        true,
      );
    },
    [applyCamera],
  );

  const recenter = useCallback(() => {
    applyCamera(fitAllView(layoutRef.current, viewportRef.current), true);
  }, [applyCamera]);

  /* Double-tap on empty canvas: zoom in at the tap, or reset to
   * fit when already zoomed in. Single taps do nothing. */
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const onCanvasTap = useCallback(
    (event: GestureResponderEvent) => {
      const { locationX, locationY } = event.nativeEvent;
      const now = Date.now();
      const previous = lastTap.current;
      lastTap.current = { time: now, x: locationX, y: locationY };
      if (!previous || now - previous.time > 340) return;
      if (Math.hypot(locationX - previous.x, locationY - previous.y) > 48) return;
      lastTap.current = null;
      const vp = viewportRef.current;
      const fitScale = fitAllView(layoutRef.current, vp).scale;
      if (liveCamera.current.scale > fitScale * 1.15) {
        applyCamera(fitAllView(layoutRef.current, vp), true);
      } else {
        applyCamera(
          zoomViewAtPoint(
            liveCamera.current,
            { x: locationX, y: locationY },
            1.35,
            layoutRef.current,
            vp.width,
            vp.height,
            cameraOptions(layoutRef.current, vp),
          ),
          true,
        );
      }
    },
    [applyCamera],
  );

  /* Pan + focal pinch. Captures moves (page never scrolls while
   * dragging the canvas), taps below the movement threshold still
   * reach nodes, touch-count changes rebase so fingers never jump. */
  const viewportOffset = useRef({ x: 0, y: 0 });
  type Measurable = {
    measureInWindow: (callback: (x: number, y: number) => void) => void;
  };
  const containerRef = useRef<Measurable | null>(null);
  const measureViewport = useCallback(() => {
    containerRef.current?.measureInWindow((x, y) => {
      viewportOffset.current = { x, y };
    });
  }, []);
  const gesture = useRef({
    lastX: 0,
    lastY: 0,
    lastDistance: 0,
    touches: 0,
    velocityX: 0,
    velocityY: 0,
    lastTime: 0,
    moved: false,
  });
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      // A second finger means pinch: claim it immediately so the
      // page scroll never wins. Single-finger taps stay with nodes
      // until the movement threshold, then the canvas captures.
      onStartShouldSetPanResponderCapture: (event) => event.nativeEvent.touches.length >= 2,
      onMoveShouldSetPanResponder: (_event, g) => Math.abs(g.dx) + Math.abs(g.dy) > 5,
      onMoveShouldSetPanResponderCapture: (event, g) =>
        event.nativeEvent.touches.length >= 2 || Math.abs(g.dx) + Math.abs(g.dy) > 5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        measureViewport();
        /* Interruptible: grabbing mid-flight stops camera, focus
         * dim and any reduced-motion fade, assuming the framing
         * exactly as displayed (spring overshoot included). */
        camScale.stopAnimation();
        camX.stopAnimation();
        camY.stopAnimation();
        focusProgress.stopAnimation();
        cameraFade.stopAnimation();
        cameraFade.setValue(1);
        const vp = viewportRef.current;
        const options = cameraOptions(layoutRef.current, vp);
        rawCamera.current = reducedMotionRef.current
          ? clampKnowledgeView(liveCamera.current, layoutRef.current, vp.width, vp.height, options)
          : rawViewFromRubberBand(
              liveCamera.current,
              layoutRef.current,
              vp.width,
              vp.height,
              options,
            );
        const touches = event.nativeEvent.touches;
        gesture.current = {
          lastX: touches.reduce((a, touch) => a + touch.pageX, 0) / Math.max(1, touches.length),
          lastY: touches.reduce((a, touch) => a + touch.pageY, 0) / Math.max(1, touches.length),
          lastDistance:
            touches.length >= 2
              ? Math.hypot(
                  touches[0]!.pageX - touches[1]!.pageX,
                  touches[0]!.pageY - touches[1]!.pageY,
                )
              : 0,
          touches: touches.length,
          velocityX: 0,
          velocityY: 0,
          lastTime: Date.now(),
          moved: false,
        };
      },
      onPanResponderMove: (event) => {
        const touches = event.nativeEvent.touches;
        if (!touches.length) return;
        const centroidX = touches.reduce((a, touch) => a + touch.pageX, 0) / touches.length;
        const centroidY = touches.reduce((a, touch) => a + touch.pageY, 0) / touches.length;
        const distance =
          touches.length >= 2
            ? Math.hypot(
                touches[0]!.pageX - touches[1]!.pageX,
                touches[0]!.pageY - touches[1]!.pageY,
              )
            : 0;
        const state = gesture.current;
        const rebased = touches.length !== state.touches;
        const dx = rebased ? 0 : centroidX - state.lastX;
        const dy = rebased ? 0 : centroidY - state.lastY;
        const ratio =
          !rebased && distance > 0 && state.lastDistance > 0
            ? Math.min(1.1, Math.max(0.9, distance / state.lastDistance))
            : 1;
        const now = Date.now();
        const dt = Math.max(1, now - state.lastTime);
        if (rebased) {
          /* Touch-count change: no phantom inertia from the
           * previous finger configuration. */
          state.velocityX = 0;
          state.velocityY = 0;
        } else if (touches.length === 1) {
          state.velocityX = state.velocityX * 0.65 + (dx / dt) * 0.35;
          state.velocityY = state.velocityY * 0.65 + (dy / dt) * 0.35;
        }
        const focal = {
          x: state.lastX - viewportOffset.current.x,
          y: state.lastY - viewportOffset.current.y,
        };
        state.lastX = centroidX;
        state.lastY = centroidY;
        state.lastDistance = distance;
        state.touches = touches.length;
        state.lastTime = now;
        if (Math.abs(dx) + Math.abs(dy) > 0 || ratio !== 1) state.moved = true;
        const vp = viewportRef.current;
        const options = cameraOptions(layoutRef.current, vp);
        /* Raw camera accumulates the full finger travel; the
         * screen shows its rubber-band image (~35% past the
         * border). Reduced motion keeps the hard wall and the raw
         * camera clamped, so reversing never jumps. */
        const raw = panViewByRaw(zoomViewAtPointRaw(rawCamera.current, focal, ratio), dx, dy);
        const next = reducedMotionRef.current
          ? clampKnowledgeView(raw, layoutRef.current, vp.width, vp.height, options)
          : rubberBandView(raw, layoutRef.current, vp.width, vp.height, options);
        rawCamera.current = reducedMotionRef.current ? next : raw;
        liveCamera.current = next;
        camScale.setValue(next.scale);
        camX.setValue(next.x);
        camY.setValue(next.y);
      },
      onPanResponderRelease: () => {
        const state = gesture.current;
        const speed = Math.hypot(state.velocityX, state.velocityY);
        const velocity = { x: state.velocityX, y: state.velocityY };
        state.touches = 0;
        state.lastDistance = 0;
        const vp = viewportRef.current;
        const options = cameraOptions(layoutRef.current, vp);
        if (state.moved && speed > 0.35 && !reducedMotionRef.current) {
          /* Inertia: same projection as before (velocity x 140),
           * landing with the theme spring at the gesture velocity
           * — past the border it settles on the limit, no wall. */
          const projected = panViewByRaw(rawCamera.current, velocity.x * 140, velocity.y * 140);
          applyCameraRef.current(projected, true, { kind: "inertia", velocity });
        } else if (
          state.moved &&
          !reducedMotionRef.current &&
          isElasticView(liveCamera.current, layoutRef.current, vp.width, vp.height, options)
        ) {
          /* Elastic release: spring/timing return to the limit
           * carrying the gesture velocity; commit stays clamped. */
          applyCameraRef.current(liveCamera.current, true, { kind: "return", velocity });
        } else if (state.moved) {
          applyCameraRef.current(liveCamera.current, false);
          resumeFocusRef.current();
        } else {
          resumeFocusRef.current();
        }
        state.moved = false;
        state.velocityX = 0;
        state.velocityY = 0;
      },
      onPanResponderTerminate: () => {
        const state = gesture.current;
        state.touches = 0;
        state.lastDistance = 0;
        const vp = viewportRef.current;
        const options = cameraOptions(layoutRef.current, vp);
        if (
          state.moved &&
          !reducedMotionRef.current &&
          isElasticView(liveCamera.current, layoutRef.current, vp.width, vp.height, options)
        ) {
          applyCameraRef.current(liveCamera.current, true, {
            kind: "return",
            velocity: { x: 0, y: 0 },
          });
        } else if (state.moved) {
          applyCameraRef.current(liveCamera.current, false);
          resumeFocusRef.current();
        } else {
          resumeFocusRef.current();
        }
        state.moved = false;
        state.velocityX = 0;
        state.velocityY = 0;
      },
    }),
  ).current;

  const setFilters = (patch: Partial<KnowledgeFilters>) =>
    setPersonal((prev) => ({ ...prev, filters: { ...prev.filters, ...patch } }));

  const profileSubjectFor = (catalogSubjectId: string | null) => {
    if (!catalogSubjectId) return null;
    const catalogSubject = CATALOG_SUBJECTS.find((entry) => entry.id === catalogSubjectId);
    if (!catalogSubject) return null;
    // Name alone cannot tell Português (EM) from Português (EF):
    // resolve with the chosen track and the profile subject's root
    // modules, and refuse ambiguous matches instead of opening the
    // wrong subject's lessons/practice.
    const duplicateName =
      CATALOG_SUBJECTS.filter(
        (entry) =>
          normalizeSearchText(entry.name["pt-BR"]) ===
            normalizeSearchText(catalogSubject.name["pt-BR"]) ||
          normalizeSearchText(entry.name["en-US"]) ===
            normalizeSearchText(catalogSubject.name["en-US"]),
      ).length > 1;
    const track = identity.trackId ? trackById(identity.trackId) : null;
    const matches = subjects.filter((profileSubject) => {
      const roots = identity.topics
        .filter((topic) => topic.subjectId === profileSubject.id && !topic.parentTopicId)
        .map((topic) => topic.name);
      if (duplicateName && !track && roots.length === 0) return false;
      if (
        duplicateName &&
        !(track?.subjectIds.includes(catalogSubjectId) ?? false) &&
        !catalogSubject.modules.some((mod) =>
          roots.some(
            (root) =>
              normalizeSearchText(root) === normalizeSearchText(mod.name["pt-BR"]) ||
              normalizeSearchText(root) === normalizeSearchText(mod.name["en-US"]),
          ),
        )
      )
        return false;
      return (
        catalogSubjectForProfileSubject(profileSubject.name, track, roots)?.id === catalogSubjectId
      );
    });
    return matches.length === 1 ? matches[0] : null;
  };
  const handoffBusy = useRef(false);
  const openLessons = (node: ConceptNode | null) => {
    const catalogSubjectId = node ? (node.subjectId ?? node.id) : expandedSubjectId;
    if (!catalogSubjectId) return;
    const catalogModuleId = node && node.kind !== "subject" ? node.moduleId : expandedModuleId;
    setSheet(null);
    onOpenSubject(catalogSubjectId, catalogModuleId ?? null);
  };
  const openPractice = async (node: ConceptNode | null) => {
    const catalogSubjectId = node ? (node.subjectId ?? node.id) : expandedSubjectId;
    if (!catalogSubjectId || handoffBusy.current) return;
    const catalogModuleId = node && node.kind !== "subject" ? node.moduleId : expandedModuleId;
    handoffBusy.current = true;
    try {
      // Materialize first: a Teia subject outside the chosen track
      // has no profile subject/topic yet, which used to make
      // Praticar land on a generic screen with no session.
      const outcome = await addCatalogSelection(
        new Map([[catalogSubjectId, catalogModuleId ? new Set([catalogModuleId]) : "all"]]),
        locale,
      );
      const profileSubjectId =
        outcome.subjectIds.get(catalogSubjectId) ?? profileSubjectFor(catalogSubjectId)?.id ?? null;
      if (!profileSubjectId) throw new Error("subject unresolved");
      let profileTopicId: string | null = null;
      if (catalogModuleId) {
        const catalogModule = CATALOG_SUBJECTS.find(
          (entry) => entry.id === catalogSubjectId,
        )?.modules.find((entry) => entry.id === catalogModuleId);
        const data = await loadStudyData();
        profileTopicId =
          data?.topics.find(
            (topic) =>
              topic.subjectId === profileSubjectId &&
              topic.parentTopicId === null &&
              catalogModule !== undefined &&
              (normalizeSearchText(topic.name) ===
                normalizeSearchText(catalogModule.name["pt-BR"]) ||
                normalizeSearchText(topic.name) ===
                  normalizeSearchText(catalogModule.name["en-US"])),
          )?.id ?? null;
      }
      setSheet(null);
      router.navigate({
        pathname: "/practice",
        params: {
          section: "knowledge",
          moduleSubjectId: profileSubjectId,
          moduleTopicId: profileTopicId ?? undefined,
          keyword: node ? displayNodeName(node, locale) : undefined,
        },
      });
    } catch {
      setNotice({ text: t("practice.errorGeneric"), retry: "practice" });
    } finally {
      handoffBusy.current = false;
    }
  };
  const importPackage = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      type: "application/json",
    });
    if (result.canceled || !result.assets[0]) return;
    const text = await new File(result.assets[0].uri).text();
    const staged = await stageKnowledgePackageText(text);
    if (!staged.pkg) {
      setNotice({
        text: t("knowledgeWeb.packageInvalid", { errors: staged.errors.slice(0, 3).join(", ") }),
        retry: null,
      });
      return;
    }
    Alert.alert(
      t("knowledgeWeb.packageConfirmTitle"),
      t("knowledgeWeb.packageConfirmBody", {
        version: staged.pkg.packageVersion,
        count: staged.pkg.relations.length,
      }),
      [
        { text: t("knowledgeWeb.cancel"), style: "cancel" },
        {
          text: t("knowledgeWeb.install"),
          onPress: () =>
            void installStagedKnowledgePackage().then((installed) => {
              setPkg(installed);
              setNotice({ text: t("knowledgeWeb.packageInstalled"), retry: null });
            }),
        },
      ],
    );
  };

  /* Edge descriptors: hierarchy spokes center->ring, faint
   * aggregated subject edges, relevant relation edges only.
   * Count is encoded in thickness/opacity — no badge to decode. */
  const edgeRelationById = useMemo(() => {
    const map = new Map<string, KnowledgeRelation>();
    for (const relation of relations) map.set(relation.id, relation);
    for (const edge of aggregated) map.set(edge.id, edge.representativeRelation);
    return map;
  }, [relations, aggregated]);
  const edgeRelationRef = useRef(edgeRelationById);
  edgeRelationRef.current = edgeRelationById;
  const onEdgePress = useCallback((edgeId: string) => {
    const relation = edgeRelationRef.current.get(edgeId);
    if (relation) {
      setSelectedRelation(relation);
      setSheet("peek");
    }
  }, []);

  const edges = useMemo(() => {
    interface EdgeDescriptor {
      id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      length: number;
      angle: number;
      color: string;
      width: number;
      opacity: number;
      dashed: boolean;
      dotted: boolean;
      arrow: boolean;
      pressable: boolean;
      accessibilityLabel: string;
    }
    const out: EdgeDescriptor[] = [];
    const push = (
      id: string,
      fromId: string,
      toId: string,
      style: Omit<EdgeDescriptor, "id" | "x1" | "y1" | "x2" | "y2" | "length" | "angle">,
    ) => {
      const a = layoutById.get(fromId);
      const b = layoutById.get(toId);
      if (!a || !b) return;
      const trimmed = trimmedEdge(a, b);
      if (!trimmed) return;
      out.push({
        id,
        x1: trimmed.x1,
        y1: trimmed.y1,
        x2: trimmed.x2,
        y2: trimmed.y2,
        length: trimmed.length,
        angle: trimmed.angle,
        ...style,
      });
    };
    const focus = layout.nodes.find((n) => n.ring === 0);
    if (focus) {
      for (const placed of layout.nodes) {
        if (placed.ring !== 1) continue;
        push(`spoke-${placed.node.id}`, focus.node.id, placed.node.id, {
          color: theme.colors.divider,
          width: 1.3,
          opacity: 0.65,
          dashed: false,
          dotted: false,
          arrow: false,
          pressable: false,
          accessibilityLabel: "",
        });
      }
    }
    for (const edge of relevantAggregatedEdges(layout, aggregated, expandedSubjectId)) {
      if (filters.relationType && edge.type !== filters.relationType) continue;
      const active =
        !!selected && (edge.fromSubjectId === selected.id || edge.toSubjectId === selected.id);
      push(edge.id, edge.fromSubjectId, edge.toSubjectId, {
        color: EDGE_COLORS[edge.type],
        width: 1.2 + Math.min(2.2, edge.count * 0.6),
        opacity: expandedSubjectId ? (active ? 0.9 : 0.6) : active ? 0.55 : 0.3,
        dashed: edge.type === "complementary",
        dotted: edge.type === "interdisciplinary",
        arrow: edge.directed,
        pressable: true,
        accessibilityLabel: t("knowledgeWeb.aggregatedEdgeLabel", {
          type: t(`knowledgeWeb.${edge.type}`),
          from: displaySubjectName(edge.fromSubjectId, locale),
          to: displaySubjectName(edge.toSubjectId, locale),
          count: edge.count,
        }),
      });
    }
    for (const relation of relevantRelationEdges(layout, relations)) {
      if (filters.relationType && relation.type !== filters.relationType) continue;
      const active =
        !!selected && (relation.fromId === selected.id || relation.toId === selected.id);
      push(relation.id, relation.fromId, relation.toId, {
        color: EDGE_COLORS[relation.type],
        width: active ? 2.8 : 1.8,
        opacity: selected ? (active ? 0.95 : 0.35) : 0.7,
        dashed: relation.type === "complementary",
        dotted: relation.type === "interdisciplinary",
        arrow: relation.type === "prerequisite",
        pressable: true,
        accessibilityLabel: t("knowledgeWeb.relationEdgeLabel", {
          type: t(`knowledgeWeb.${relation.type}`),
          from: displayNodeName(nodeById(relation.fromId)!, locale),
          to: displayNodeName(nodeById(relation.toId)!, locale),
        }),
      });
    }
    return out;
  }, [
    layout,
    layoutById,
    aggregated,
    relations,
    expandedSubjectId,
    filters.relationType,
    selected,
    theme.colors.divider,
    t,
    locale,
  ]);

  /* Continuous neighborhood dim (Pilot C2): when the selection
   * signature changes, capture the previous dim/edge opacities as
   * the interpolation origin and restart focusProgress at 0 in
   * the same render — the fit effect then animates it to 1 with
   * the flight, so dim and camera share one rhythm with no
   * destination flash. Low-end/reduced keep the static step. */
  const dimLevelFor = (nodeId: string, ring: 0 | 1 | 2): KnowledgeDimLevel => {
    if (selected) return directIds?.has(nodeId) ? 0 : ring <= 1 ? 1 : 2;
    if (ring === 2) return 1;
    const node = nodeById(nodeId);
    return trackDimLevel({
      scope,
      nodeSubjectId: node?.subjectId ?? nodeId,
      trackSubjectIds,
      overview: !expandedSubjectId,
    });
  };
  const lastDimRef = useRef(new Map<string, KnowledgeDimLevel>());
  const dimFromRef = useRef(new Map<string, KnowledgeDimLevel>());
  const lastEdgeOpacityRef = useRef(new Map<string, number>());
  const edgeOpacityFromRef = useRef(new Map<string, number>());
  const focusSignature = `${selectedNodeId ?? ""}|${expandedSubjectId ?? ""}|${expandedModuleId ?? ""}`;
  const focusSignatureRef = useRef(focusSignature);
  if (focusSignatureRef.current !== focusSignature) {
    focusSignatureRef.current = focusSignature;
    dimFromRef.current = lastDimRef.current;
    edgeOpacityFromRef.current = lastEdgeOpacityRef.current;
    focusProgress.stopAnimation();
    focusProgress.setValue(continuousCamera ? 0 : 1);
  }
  useEffect(() => {
    lastDimRef.current = new Map(
      layout.nodes.map((placed) => [placed.node.id, dimLevelFor(placed.node.id, placed.ring)]),
    );
    lastEdgeOpacityRef.current = new Map(edges.map((edge) => [edge.id, edge.opacity]));
  });

  const scopeLabel = (evidenceScope: string) =>
    t(
      `knowledgeWeb.scope${evidenceScope === "subtopic" ? "Subtopic" : evidenceScope === "module" ? "Module" : evidenceScope === "subject" ? "Subject" : "None"}`,
    );
  /* Peek detail follows the peek node, so first visit / no
   * selection already expand into real content, never a dead bar. */
  const explanation = peekNode ? pkg.explanations.find((e) => e.nodeId === peekNode.id) : null;
  const peekRelations = peekNode ? relationsForNode(relations, peekNode.id) : [];
  const peekEvidence = peekNode ? evidence.get(peekNode.id) : null;
  const hint = !expandedSubjectId
    ? t("knowledgeWeb.overviewHint")
    : !expandedModuleId
      ? t("knowledgeWeb.moduleHint")
      : t("knowledgeWeb.subtopicHint");
  const activeFilterCount = countActiveFilters(filters);
  const packageLine = t("knowledgeWeb.packageVersion", {
    version: pkg.packageVersion,
    count: relations.length,
  });
  const relationLine = selectedRelation
    ? t("knowledgeWeb.from") +
      COLON +
      displayNodeName(nodeById(selectedRelation.fromId)!, locale) +
      SEP +
      t("knowledgeWeb.to") +
      COLON +
      displayNodeName(nodeById(selectedRelation.toId)!, locale)
    : "";
  const expandedSubjectNode = nodeById(expandedSubjectId);
  const expandedModuleNode = nodeById(expandedModuleId);
  const clearFilters = () =>
    setFilters({ subjectId: null, state: null, relationType: null, explored: ALL_FILTER });
  const canvasHeight = Math.round(
    Math.min(580, Math.max(420, windowHeight * (lowEnd ? 0.54 : 0.6))),
  );
  const suggestionNode = suggestion ? nodeById(suggestion.nodeId) : null;
  const suggestionReason = suggestion
    ? suggestion.reason === "pending_prerequisite" && suggestion.dependentId
      ? t("knowledgeWeb.suggestedReasonPrerequisite", {
          dependent: displayNodeName(nodeById(suggestion.dependentId)!, locale),
        })
      : suggestion.reason === "in_progress_track"
        ? t("knowledgeWeb.suggestedReasonInProgress")
        : t("knowledgeWeb.suggestedReasonFirstTrack")
    : "";

  /* Peek collapsed = fixed bar above the island (focus-owned,
   * pathname /study, setup B pattern): name + state, honest line,
   * Aulas + Praticar 10; tapping the texts expands the peek. */
  const peekBarRef = useRef<{ lessons: () => void; practice: () => void; expand: () => void }>({
    lessons: () => undefined,
    practice: () => undefined,
    expand: () => undefined,
  });
  peekBarRef.current = {
    lessons: () => openLessons(peekNode),
    practice: () => void openPractice(peekNode),
    expand: () => setSheet("peek"),
  };
  const peekSubtitle = peekNode
    ? [
        peekEvidence && peekEvidence.lessonsTotal > 0
          ? t("knowledgeWeb.peekLessons", {
              done: peekEvidence.lessonsCompleted,
              total: peekEvidence.lessonsTotal,
            })
          : null,
        peekEvidence && peekEvidence.flashcardsDue > 0
          ? t("knowledgeWeb.flashcardsDue", { count: peekEvidence.flashcardsDue })
          : null,
      ]
        .filter(Boolean)
        .join(SEP) ||
      (firstVisit
        ? t("knowledgeWeb.readyModules")
        : displaySubjectName(peekNode.subjectId ?? peekNode.id, locale))
    : "";
  const chrome = useMemo<QuestionChrome | null>(() => {
    if (!isLoaded || !peekNode) return null;
    return {
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: t("knowledgeWeb.practice10"),
        actionLabel: t("knowledgeWeb.practice10"),
        actionIcon: "target",
        summaryTitle:
          displayNodeName(peekNode, locale) +
          SEP +
          (firstVisit && !selectedNodeId
            ? t("knowledgeWeb.fromTrack")
            : stateLabel(peekEvidence?.state ?? "no_evidence")),
        summarySubtitle: peekSubtitle + SPACE + CRUMB_SEP,
        summaryTestID: "knowledge-peek-expand",
        summaryAccessibilityLabel: t("knowledgeWeb.peekExpand", {
          name: displayNodeName(peekNode, locale),
        }),
        onSummaryPress: () => peekBarRef.current.expand(),
        busy: false,
        disabled: false,
        testID: "knowledge-peek-practice",
        onPress: () => peekBarRef.current.practice(),
        secondary: {
          label: t("knowledgeWeb.openLessons"),
          actionLabel: t("knowledgeWeb.lessons"),
          actionIcon: "play-circle-outline",
          testID: "knowledge-peek-lessons",
          onPress: () => peekBarRef.current.lessons(),
        },
      },
    };
  }, [
    isLoaded,
    peekNode,
    peekEvidence,
    peekSubtitle,
    firstVisit,
    selectedNodeId,
    locale,
    stateLabel,
    t,
  ]);
  useOwnedQuestionChrome(chrome);

  const glassIconButton = (input: {
    label: string;
    icon: IconName;
    onPress: () => void;
    badge?: number;
    selected?: boolean;
    testID: string;
  }) => (
    <Pressable
      testID={input.testID}
      accessibilityRole="button"
      accessibilityLabel={input.label}
      accessibilityState={{ selected: input.selected ?? false }}
      onPress={input.onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
    >
      <GlassSurface
        material={FUNCTIONAL_GLASS}
        style={{
          ...styles.glassIcon,
          borderColor: input.selected ? theme.colors.primary : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surfaceContainerLow,
        }}
      >
        <Icon name={input.icon} size={22} color={theme.colors.onSurface} />
        {input.badge ? (
          <View style={[styles.badge, { backgroundColor: theme.colors.primary }]}>
            <Text style={styles.badgeText}>{input.badge}</Text>
          </View>
        ) : null}
      </GlassSurface>
    </Pressable>
  );

  const breadcrumb = (
    <GlassSurface
      material={FUNCTIONAL_GLASS}
      style={{
        ...styles.breadcrumb,
        backgroundColor: theme.colors.surfaceContainerLow,
        borderColor: theme.colors.outlineVariant,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: !expandedSubjectId }}
        onPress={overview}
        style={styles.crumb}
      >
        <Text
          numberOfLines={1}
          style={{ color: theme.colors.onSurface, fontWeight: expandedSubjectId ? "600" : "900" }}
        >
          {t("knowledgeWeb.mapView")}
        </Text>
      </Pressable>
      {expandedSubjectNode ? (
        <>
          <Text style={{ color: theme.colors.onSurfaceMuted }}>{CRUMB_SEP}</Text>
          <Pressable
            accessibilityRole="button"
            style={[styles.crumb, styles.crumbRow]}
            accessibilityState={{ selected: !expandedModuleId }}
            onPress={() => selectById(expandedSubjectNode.id)}
          >
            <Icon
              name={nodeIcon(expandedSubjectNode)}
              size={18}
              color={subjectColor(expandedSubjectNode.id)}
            />
            <Text
              numberOfLines={1}
              style={{
                color: subjectColor(expandedSubjectNode.id),
                fontWeight: expandedModuleId ? "600" : "900",
                maxWidth: 110,
              }}
            >
              {displayNodeName(expandedSubjectNode, locale)}
            </Text>
          </Pressable>
        </>
      ) : null}
      {expandedModuleNode ? (
        <>
          <Text style={{ color: theme.colors.onSurfaceMuted }}>{CRUMB_SEP}</Text>
          <Pressable
            accessibilityRole="button"
            style={[styles.crumb, styles.crumbRow]}
            accessibilityState={{ selected: true }}
            onPress={() => selectById(expandedModuleNode.id)}
          >
            <Text
              numberOfLines={1}
              style={{ color: theme.colors.onSurface, fontWeight: "900", maxWidth: 110 }}
            >
              {displayNodeName(expandedModuleNode, locale)}
            </Text>
          </Pressable>
        </>
      ) : null}
    </GlassSurface>
  );

  const controls = (
    <View style={styles.controlsRow}>
      <View style={{ flexShrink: 1, minWidth: 0 }}>{breadcrumb}</View>
      <View style={styles.controlsIcons}>
        {glassIconButton({
          label: t("knowledgeWeb.openSearch"),
          icon: "magnify",
          testID: "knowledge-open-search",
          onPress: () => setSheet("search"),
        })}
        {glassIconButton({
          label: activeFilterCount
            ? t("knowledgeWeb.filtersActive", { count: activeFilterCount })
            : t("knowledgeWeb.openFilters"),
          icon: "filter-variant",
          badge: activeFilterCount,
          selected: activeFilterCount > 0,
          testID: "knowledge-open-filters",
          onPress: () => setSheet("filters"),
        })}
        {glassIconButton({
          label: listMode ? t("knowledgeWeb.mapView") : t("knowledgeWeb.listView"),
          icon: listMode ? "sitemap-outline" : "format-list-bulleted",
          selected: listMode,
          testID: "knowledge-toggle-list",
          onPress: () => setListMode(!listMode),
        })}
        {glassIconButton({
          label: t("knowledgeWeb.openLegend"),
          icon: "information-outline",
          testID: "knowledge-open-legend",
          onPress: () => setSheet("legend"),
        })}
      </View>
    </View>
  );

  const segmented = (
    <GlassSurface
      material={FUNCTIONAL_GLASS}
      style={{
        ...styles.segmented,
        backgroundColor: theme.colors.surfaceContainerLow,
        borderColor: theme.colors.outlineVariant,
      }}
    >
      {(["track", "all"] as const).map((value) => (
        <Pressable
          key={value}
          testID={value === "track" ? "knowledge-scope-track" : "knowledge-scope-all"}
          accessibilityRole="button"
          accessibilityState={{ selected: scope === value }}
          accessibilityLabel={
            value === "track" ? t("knowledgeWeb.myTrack") : t("knowledgeWeb.allSubjects")
          }
          onPress={() => setScope(value)}
          style={[
            styles.segment,
            scope === value ? { backgroundColor: theme.colors.primary } : null,
          ]}
        >
          <Text
            style={{
              color: scope === value ? theme.colors.onPrimary : theme.colors.onSurface,
              fontWeight: "800",
            }}
          >
            {value === "track" ? t("knowledgeWeb.myTrack") : t("knowledgeWeb.allSubjects")}
          </Text>
        </Pressable>
      ))}
    </GlassSurface>
  );

  const suggestionChip =
    showSuggestionChip && suggestionNode ? (
      <GlassSurface
        material={FUNCTIONAL_GLASS}
        style={{ ...styles.suggestionChip, borderColor: "#FFD54F" }}
      >
        <Pressable
          testID={SUGGESTION_TEST_ID}
          accessibilityRole="button"
          accessibilityLabel={
            (firstVisit
              ? t("knowledgeWeb.startWithTrack")
              : t("knowledgeWeb.suggested", { name: displayNodeName(suggestionNode, locale) })) +
            SEP +
            suggestionReason
          }
          onPress={() => selectById(suggestionNode.id)}
          style={{ flex: 1, minHeight: 48, justifyContent: "center" }}
        >
          <Text numberOfLines={1} style={{ color: "#FFD54F", fontWeight: "900" }}>
            {SUGGESTION_MARK +
              (firstVisit
                ? t("knowledgeWeb.startWithTrack")
                : t("knowledgeWeb.suggested", {
                    name: displayNodeName(suggestionNode, locale),
                  }))}
          </Text>
          <Text numberOfLines={1} style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
            {firstVisit
              ? t("knowledgeWeb.startWithTrackSub", {
                  subject: displayNodeName(suggestionNode, locale),
                })
              : suggestionReason}
          </Text>
        </Pressable>
        <Pressable
          testID={SUGGESTION_DISMISS_TEST_ID}
          accessibilityRole="button"
          accessibilityLabel={t("knowledgeWeb.dismissSuggestion")}
          onPress={() => setDismissedSuggestion(suggestionNode.id)}
          style={styles.dismissButton}
        >
          <Icon name="close" size={20} color={theme.colors.onSurfaceMuted} />
        </Pressable>
      </GlassSurface>
    ) : null;

  const emptyState = (
    <Card>
      <Text style={{ color: theme.colors.onSurface, fontWeight: "800" }}>
        {t("knowledgeWeb.emptyMap")}
      </Text>
      <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
        {t("knowledgeWeb.emptyMapHint")}
      </Text>
      <View style={styles.chips}>
        <AppButton
          compact
          label={t("knowledgeWeb.clearFilters")}
          variant="primary"
          onPress={clearFilters}
        />
        <AppButton
          compact
          label={t("knowledgeWeb.viewAll")}
          variant="ghost"
          onPress={() => {
            clearFilters();
            setScope("all");
          }}
        />
      </View>
    </Card>
  );

  return (
    <Animated.View style={{ opacity: fade, gap: 10, paddingBottom: 8 }}>
      {personal.unresolvedNodeIds.length ? (
        <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
          {t("knowledgeWeb.unresolved", { count: personal.unresolvedNodeIds.length })}
        </Text>
      ) : null}
      {notice ? (
        <Card>
          <Text style={{ color: theme.colors.onSurface }}>{notice.text}</Text>
          {notice.retry === "practice" ? (
            <AppButton
              compact
              label={t("knowledgeWeb.retry")}
              variant="primary"
              onPress={() => {
                setNotice(null);
                void openPractice(peekNode);
              }}
            />
          ) : null}
        </Card>
      ) : null}

      {!isLoaded && loadError ? (
        <Card>
          <Text style={{ color: theme.colors.onSurface, fontWeight: "800" }}>
            {t("knowledgeWeb.loadError")}
          </Text>
          <AppButton
            compact
            label={t("knowledgeWeb.retry")}
            variant="primary"
            onPress={() => setLoadNonce((value) => value + 1)}
          />
        </Card>
      ) : !isLoaded ? (
        <View
          testID={SKELETON_TEST_ID}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t("ui.loading")}
          style={[
            styles.viewport,
            {
              height: canvasHeight,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.divider,
            },
          ]}
        >
          {[0, 1, 2, 3, 4].map((index) => (
            <View
              key={index}
              style={[
                styles.skeletonNode,
                {
                  backgroundColor: theme.colors.surfaceVariant,
                  left: `${18 + index * 16}%`,
                  top: index % 2 === 0 ? "30%" : "58%",
                },
              ]}
            />
          ))}
          <View style={[styles.skeletonBar, { backgroundColor: theme.colors.surfaceVariant }]} />
        </View>
      ) : listMode ? (
        <>
          {controls}
          {layout.nodes.length === 0 ? (
            emptyState
          ) : (
            <Card>
              {layout.nodes.map(({ node }) => (
                <Pressable
                  key={node.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: selected?.id === node.id }}
                  onPress={() => selectNode(node)}
                  style={{
                    minHeight: 52,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: theme.colors.divider,
                  }}
                >
                  <View
                    style={[
                      styles.nodeIconBadge,
                      { backgroundColor: subjectColor(node.subjectId ?? node.id) },
                    ]}
                  >
                    <Icon name={nodeIcon(node)} size={20} color={ICON_ON_FILL} />
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text
                      style={{
                        color: theme.colors.onSurface,
                        fontWeight: selected?.id === node.id ? "800" : "500",
                      }}
                    >
                      {STATE_ICONS[evidence.get(node.id)?.state ?? "no_evidence"] +
                        SPACE +
                        displayNodeName(node, locale)}
                    </Text>
                    <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                      {displaySubjectName(node.subjectId ?? node.id, locale) +
                        SEP +
                        stateLabel(evidence.get(node.id)?.state ?? "no_evidence")}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </Card>
          )}
        </>
      ) : (
        <>
          <View
            ref={(node) => {
              containerRef.current = node as unknown as Measurable | null;
            }}
            {...panResponder.panHandlers}
            onLayout={(event) => {
              const { width, height } = event.nativeEvent.layout;
              measureViewport();
              if (Math.abs(width - viewport.width) > 2 || Math.abs(height - viewport.height) > 2)
                setViewport({ width, height });
            }}
            style={[
              styles.viewport,
              {
                height: canvasHeight,
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.divider,
              },
            ]}
          >
            <Animated.View
              pointerEvents={BOX_NONE}
              style={{
                width: layout.width,
                height: layout.height,
                opacity: cameraFade,
                transformOrigin: "0 0",
                transform: [{ translateX: camX }, { translateY: camY }, { scale: camScale }],
              }}
            >
              {edges.map((edge) => (
                <GraphEdge
                  key={edge.id}
                  id={edge.id}
                  x1={edge.x1}
                  y1={edge.y1}
                  length={edge.length}
                  angle={edge.angle}
                  color={edge.color}
                  width={edge.width}
                  opacity={
                    continuousCamera
                      ? focusInterp(
                          edgeOpacityFromRef.current.get(edge.id) ?? edge.opacity,
                          edge.opacity,
                        )
                      : edge.opacity
                  }
                  dashed={edge.dashed}
                  dotted={edge.dotted}
                  arrow={edge.arrow}
                  pressable={edge.pressable}
                  accessibilityLabel={edge.accessibilityLabel}
                  onPress={onEdgePress}
                />
              ))}
              {layout.nodes.map((placed) => {
                const node = placed.node;
                const state = evidence.get(node.id)?.state ?? "no_evidence";
                const dimLevel = dimLevelFor(node.id, placed.ring);
                const fromDim = dimFromRef.current.get(node.id) ?? dimLevel;
                return (
                  <GraphNode
                    key={node.id}
                    id={node.id}
                    name={displayNodeName(node, locale)}
                    x={placed.x}
                    y={placed.y}
                    r={placed.r}
                    ring={placed.ring}
                    color={subjectColor(node.subjectId ?? node.id)}
                    icon={nodeIcon(node)}
                    stateColor={STATE_COLORS[state]}
                    selected={selected?.id === node.id}
                    expanded={expandedSubjectId === node.id || expandedModuleId === node.id}
                    recommended={recommended.has(node.id)}
                    suggested={showSuggestionChip && suggestion?.nodeId === node.id}
                    pulseSuggested={!reducedMotion && !lowEnd}
                    explored={explored.has(node.id)}
                    hasRelations={(degree.get(node.id) ?? 0) > 0}
                    circleOpacity={
                      continuousCamera
                        ? focusInterp(DIM_CIRCLE_OPACITY[fromDim], DIM_CIRCLE_OPACITY[dimLevel])
                        : DIM_CIRCLE_OPACITY[dimLevel]
                    }
                    labelOpacity={
                      continuousCamera
                        ? labelOpacityNode(
                            DIM_LABEL_OPACITY[fromDim],
                            DIM_LABEL_OPACITY[dimLevel],
                            placed.ring,
                          )
                        : DIM_LABEL_OPACITY[dimLevel]
                    }
                    labelScale={labelScaleNode}
                    labelVisible={labelIds.has(node.id)}
                    labelFontSize={labelFontSize}
                    labelColor={theme.colors.onSurface}
                    accessibilityLabel={
                      t("knowledgeWeb.nodeLabel", {
                        name: displayNodeName(node, locale),
                        subject: displaySubjectName(node.subjectId ?? node.id, locale),
                        state: stateLabel(state),
                      }) +
                      (showSuggestionChip && suggestion?.nodeId === node.id
                        ? SEP + t("knowledgeWeb.suggestedNode")
                        : "") +
                      (recommended.has(node.id) ? SEP + t("knowledgeWeb.recommended") : "") +
                      (!explored.has(node.id) ? SEP + t("knowledgeWeb.unexplored") : "")
                    }
                    onPress={selectById}
                  />
                );
              })}
            </Animated.View>
            {/* Physical taps resolve geometrically (nearest node /
                edge), never by render stacking. Node/edge
                pressables remain for TalkBack activation. */}
            <Pressable
              accessible={false}
              onPress={(event) => {
                const { locationX, locationY } = event.nativeEvent;
                const camera = liveCamera.current;
                const hit = hitTestKnowledge(
                  layout,
                  edges,
                  {
                    x: (locationX - camera.x) / camera.scale,
                    y: (locationY - camera.y) / camera.scale,
                  },
                  labelIds,
                );
                if (hit?.kind === "node") {
                  lastTap.current = null;
                  selectById(hit.id);
                } else if (hit?.kind === "edge") {
                  lastTap.current = null;
                  onEdgePress(hit.id);
                } else {
                  onCanvasTap(event);
                }
              }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.canvasTop}>{controls}</View>
            {visibleIds.size === 0 ? <View style={styles.canvasEmpty}>{emptyState}</View> : null}
            {suggestionChip ? <View style={styles.canvasSuggestion}>{suggestionChip}</View> : null}
            <View style={styles.canvasBottomLeft}>{segmented}</View>
            <View style={styles.canvasBottomRight}>
              {glassIconButton({
                label: t("knowledgeWeb.recenter"),
                icon: "crosshairs-gps",
                testID: "knowledge-recenter",
                onPress: recenter,
              })}
            </View>
          </View>
          <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>{hint}</Text>
        </>
      )}

      {/* Search sheet */}
      <GlassSheet
        visible={sheet === SEARCH_SHEET}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          <SectionHeader title={t("knowledgeWeb.search")} icon="magnify" />
          <TextField
            label={t("knowledgeWeb.search")}
            icon="magnify"
            value={query}
            onChangeText={setQuery}
            placeholder={t("knowledgeWeb.searchPlaceholder")}
          />
          {query.trim() && searchGroups.length === 0 ? (
            <>
              <Text style={{ color: theme.colors.onSurfaceMuted }}>
                {t("knowledgeWeb.noResults")}
              </Text>
              <View style={styles.chips}>
                <AppButton
                  compact
                  label={t("knowledgeWeb.viewAll")}
                  variant="primary"
                  onPress={() => setQuery("")}
                />
                {activeFilterCount ? (
                  <AppButton
                    compact
                    label={t("knowledgeWeb.clearFilters")}
                    variant="ghost"
                    onPress={clearFilters}
                  />
                ) : null}
              </View>
            </>
          ) : null}
          {searchGroups.map((group) => (
            <View key={group.subjectId} style={{ gap: 6 }}>
              <View style={styles.iconRow}>
                <Icon
                  name={subjectIcon(group.subjectId)}
                  size={18}
                  color={subjectColor(group.subjectId)}
                />
                <Text style={{ color: subjectColor(group.subjectId), fontWeight: "800" }}>
                  {group.subjectName}
                </Text>
              </View>
              {group.nodes.map((node) => (
                <Pressable
                  key={node.id}
                  accessibilityRole="button"
                  onPress={() => {
                    selectNode(node);
                    setQuery("");
                    setSheet(null);
                  }}
                  style={{ minHeight: 48, justifyContent: "center" }}
                >
                  <View style={styles.iconRow}>
                    <Icon
                      name={nodeIcon(node)}
                      size={18}
                      color={subjectColor(node.subjectId ?? node.id)}
                    />
                    <Text style={{ color: theme.colors.onSurface }}>
                      {displayNodeName(node, locale)}
                    </Text>
                  </View>
                  <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                    {displaySubjectName(node.subjectId ?? node.id, locale)}
                    {node.moduleName
                      ? SEP + displayNodeName(nodeById(node.moduleId) ?? node, locale)
                      : ""}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>
      </GlassSheet>

      {/* Filters sheet (zoom accessible here, gesture on canvas) */}
      <GlassSheet
        visible={sheet === FILTERS_SHEET}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          <SectionHeader title={t("knowledgeWeb.filters")} icon="filter-variant" />
          {visibleIds.size === 0 ? emptyState : null}
          <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
            {t("knowledgeWeb.zoom")}
          </Text>
          <View style={styles.chips}>
            <Chip
              label={MINUS}
              accessibilityLabel={t("knowledgeWeb.zoomOut")}
              onPress={() => zoomBy(1 / 1.28)}
            />
            <Chip
              label={PLUS}
              accessibilityLabel={t("knowledgeWeb.zoomIn")}
              onPress={() => zoomBy(1.28)}
            />
            <Chip label={t("knowledgeWeb.recenter")} icon={RECENTER_ICON} onPress={recenter} />
          </View>
          <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
            {t("knowledgeWeb.state")}
          </Text>
          <View style={styles.chips}>
            <Chip
              label={t("knowledgeWeb.all")}
              selected={!filters.state}
              onPress={() => setFilters({ state: null })}
            />
            {(Object.keys(STATE_COLORS) as LearningState[]).map((state) => (
              <Chip
                key={state}
                label={STATE_ICONS[state] + SPACE + stateLabel(state)}
                selected={filters.state === state}
                onPress={() => setFilters({ state })}
              />
            ))}
          </View>
          <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
            {t("knowledgeWeb.relationType")}
          </Text>
          <View style={styles.chips}>
            <Chip
              label={t("knowledgeWeb.all")}
              selected={!filters.relationType}
              onPress={() => setFilters({ relationType: null })}
            />
            {RELATION_TYPES.map((type) => (
              <Chip
                key={type}
                label={t(`knowledgeWeb.${type}`)}
                selected={filters.relationType === type}
                onPress={() => setFilters({ relationType: type })}
              />
            ))}
          </View>
          <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
            {t("knowledgeWeb.subject")}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            <Chip
              label={t("knowledgeWeb.all")}
              selected={!filters.subjectId}
              onPress={() => setFilters({ subjectId: null })}
            />
            {SUBJECT_NODES.map((subject) => (
              <Chip
                key={subject.id}
                icon={subjectIcon(subject.id)}
                label={displayNodeName(subject, locale)}
                selected={filters.subjectId === subject.id}
                onPress={() => {
                  setFilters({ subjectId: subject.id });
                  selectNode(subject);
                  setSheet(null);
                }}
              />
            ))}
          </ScrollView>
          <View style={styles.chips}>
            <Chip
              label={t("knowledgeWeb.all")}
              selected={filters.explored === ALL_FILTER}
              onPress={() => setFilters({ explored: ALL_FILTER })}
            />
            <Chip
              label={t("knowledgeWeb.explored")}
              selected={filters.explored === EXPLORED}
              onPress={() => setFilters({ explored: EXPLORED })}
            />
            <Chip
              label={t("knowledgeWeb.unexplored")}
              selected={filters.explored === UNEXPLORED}
              onPress={() => setFilters({ explored: UNEXPLORED })}
            />
            <Chip label={t("knowledgeWeb.clearFilters")} onPress={clearFilters} />
          </View>
        </ScrollView>
      </GlassSheet>

      {/* Legend / suggestions / history / package sheet */}
      <GlassSheet
        visible={sheet === LEGEND_SHEET}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          <SectionHeader title={t("knowledgeWeb.legend")} icon="information-outline" />
          <View style={styles.legendSection}>
            <Text
              accessibilityRole="header"
              style={[styles.legendSectionTitle, { color: theme.colors.onSurfaceMuted }]}
            >
              {t("knowledgeWeb.legendRelations")}
            </Text>
            {RELATION_TYPES.map((type) => (
              <View
                key={type}
                style={[styles.legendRow, { borderTopColor: theme.colors.outlineVariant }]}
              >
                <View style={styles.legendSampleSlot}>
                  <LegendLineSample type={type} />
                </View>
                <View style={styles.legendRowText}>
                  <Text style={[styles.legendRowTitle, { color: theme.colors.onSurface }]}>
                    {t(`knowledgeWeb.${type}`)}
                  </Text>
                  <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                    {t(
                      type === "prerequisite"
                        ? "knowledgeWeb.legendPrerequisiteHint"
                        : type === "complementary"
                          ? "knowledgeWeb.legendComplementaryHint"
                          : "knowledgeWeb.legendInterdisciplinaryHint",
                    )}
                  </Text>
                </View>
              </View>
            ))}
          </View>
          <View style={styles.legendSection}>
            <Text
              accessibilityRole="header"
              style={[styles.legendSectionTitle, { color: theme.colors.onSurfaceMuted }]}
            >
              {t("knowledgeWeb.state")}
            </Text>
            <View style={styles.legendGrid}>
              {(Object.keys(STATE_COLORS) as LearningState[]).map((state) => (
                <View key={state} style={styles.legendCell}>
                  <LegendNodeSample ringColor={STATE_COLORS[state]} />
                  <Text style={[styles.legendCellLabel, { color: theme.colors.onSurface }]}>
                    {stateLabel(state)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
          <View style={styles.legendSection}>
            <Text
              accessibilityRole="header"
              style={[styles.legendSectionTitle, { color: theme.colors.onSurfaceMuted }]}
            >
              {t("knowledgeWeb.legendMarkers")}
            </Text>
            <View style={styles.legendGrid}>
              <View style={styles.legendCell}>
                <LegendNodeSample ringColor={STATE_COLORS.no_evidence} hollow />
                <Text style={[styles.legendCellLabel, { color: theme.colors.onSurface }]}>
                  {t("knowledgeWeb.unexplored")}
                </Text>
              </View>
              <View style={styles.legendCell}>
                <LegendNodeSample ringColor={STATE_COLORS.no_evidence} recommended />
                <Text style={[styles.legendCellLabel, { color: theme.colors.onSurface }]}>
                  {t("knowledgeWeb.recommended")}
                </Text>
              </View>
              <View style={styles.legendCell}>
                <LegendNodeSample ringColor={STATE_COLORS.no_evidence} dashedRing />
                <Text style={[styles.legendCellLabel, { color: theme.colors.onSurface }]}>
                  {t("knowledgeWeb.legendNoRelations")}
                </Text>
              </View>
              <View style={styles.legendCell}>
                <View style={styles.legendSampleSlot}>
                  <LegendLineSample type={INTERDISCIPLINARY} thick />
                </View>
                <Text style={[styles.legendCellLabel, { color: theme.colors.onSurface }]}>
                  {t("knowledgeWeb.legendThickness")}
                </Text>
              </View>
            </View>
          </View>
          <Text
            accessibilityRole="header"
            style={[styles.legendSectionTitle, { color: theme.colors.onSurfaceMuted }]}
          >
            {t("knowledgeWeb.legendIcons")}
          </Text>
          <View style={styles.legendRow}>
            <View style={styles.legendSampleSlot}>
              <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
                <Icon name={subjectIcon("fisica")} size={18} color={subjectColor("fisica")} />
                <Icon name={subjectIcon("geografia")} size={18} color={subjectColor("geografia")} />
                <Icon name={subjectIcon("artes")} size={18} color={subjectColor("artes")} />
              </View>
            </View>
            <View style={styles.legendRowText}>
              <Text style={[styles.legendRowTitle, { color: theme.colors.onSurface }]}>
                {t("knowledgeWeb.legendIconsTitle")}
              </Text>
              <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                {t("knowledgeWeb.legendIconsHint")}
              </Text>
            </View>
          </View>
          <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
            {expandedSubjectId
              ? t(
                  "knowledgeWeb.partialCoverage",
                  coverage.get(expandedSubjectId) ?? { covered: 0, total: 0 },
                )
              : t("knowledgeWeb.coverageNote")}
          </Text>

          {recommendations.length ? (
            <>
              <SectionHeader title={t("knowledgeWeb.recommendations")} icon="star-outline" />
              {recommendations.map((rec) => {
                const node = nodeById(rec.nodeId)!;
                return (
                  <Pressable
                    key={rec.group + DASH + rec.relation.id}
                    accessibilityRole="button"
                    onPress={() => {
                      selectNode(node);
                      setSheet(null);
                    }}
                    style={[
                      styles.recommendationRow,
                      { backgroundColor: theme.colors.surfaceContainerLow },
                    ]}
                  >
                    <View style={styles.iconRow}>
                      <Icon
                        name={nodeIcon(node)}
                        size={18}
                        color={subjectColor(node.subjectId ?? node.id)}
                      />
                      <Text style={{ flex: 1, color: theme.colors.onSurface }}>
                        {STAR + SPACE + displayNodeName(node, locale)}
                      </Text>
                    </View>
                    <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                      {displaySubjectName(node.subjectId ?? node.id, locale) +
                        SEP +
                        t(rec.reasonKey)}
                    </Text>
                  </Pressable>
                );
              })}
            </>
          ) : null}

          <SectionHeader title={t("knowledgeWeb.advanced")} icon="history" />
          {personal.history.length ? (
            <>
              <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                {t("knowledgeWeb.history")}
              </Text>
              <View style={styles.chips}>
                {[...personal.history].reverse().map((id) => {
                  const node = nodeById(id);
                  return node ? (
                    <Chip
                      key={id}
                      icon={nodeIcon(node)}
                      label={
                        node.kind === "subject"
                          ? displayNodeName(node, locale)
                          : displayNodeName(node, locale) +
                            SEP +
                            displaySubjectName(node.subjectId ?? node.id, locale)
                      }
                      onPress={() => {
                        selectNode(node);
                        setSheet(null);
                      }}
                    />
                  ) : null;
                })}
              </View>
            </>
          ) : null}
          <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
            {packageLine}
          </Text>
          <View style={styles.chips}>
            <AppButton
              compact
              label={t("knowledgeWeb.importPackage")}
              icon="package-variant-closed"
              variant="secondary"
              onPress={() => void importPackage()}
            />
            <AppButton
              compact
              label={t("knowledgeWeb.rollbackPackage")}
              icon="backup-restore"
              variant="ghost"
              onPress={() => void rollbackKnowledgePackage().then(setPkg)}
            />
          </View>
        </ScrollView>
      </GlassSheet>

      {/* Peek expanded: node detail, or relation justification */}
      <GlassSheet
        visible={sheet === PEEK_SHEET}
        onClose={() => {
          setSheet(null);
          setSelectedRelation(null);
        }}
        closeLabel={t("ui.close")}
      >
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          {selectedRelation ? (
            <>
              <SectionHeader title={t("knowledgeWeb.relationDetails")} icon="link-variant" />
              <Text style={{ color: theme.colors.onSurface, fontWeight: "800" }}>
                {t(`knowledgeWeb.${selectedRelation.type}`)}
              </Text>
              <Text style={{ color: theme.colors.onSurfaceMuted }}>{relationLine}</Text>
              <Text style={{ color: theme.colors.onSurface }}>
                {selectedRelation.justification[locale === "en-US" ? "en-US" : "pt-BR"]}
              </Text>
              <View style={styles.chips}>
                <AppButton
                  compact
                  label={t("knowledgeWeb.goToOtherNode")}
                  icon="arrow-right"
                  variant="primary"
                  onPress={() => {
                    const otherId =
                      peekNode && selectedRelation.fromId === peekNode.id
                        ? selectedRelation.toId
                        : peekNode && selectedRelation.toId === peekNode.id
                          ? selectedRelation.fromId
                          : selectedRelation.toId;
                    setSelectedRelation(null);
                    selectById(otherId);
                  }}
                />
                <AppButton
                  compact
                  label={t("knowledgeWeb.backToNode")}
                  variant="ghost"
                  onPress={() => setSelectedRelation(null)}
                />
              </View>
            </>
          ) : peekNode ? (
            <>
              <View style={styles.iconRow}>
                <View
                  style={[
                    styles.nodeIconBadge,
                    { backgroundColor: subjectColor(peekNode.subjectId ?? peekNode.id) },
                  ]}
                >
                  <Icon name={nodeIcon(peekNode)} size={20} color={ICON_ON_FILL} />
                </View>
                <Text
                  accessibilityRole="header"
                  style={{
                    flex: 1,
                    color: theme.colors.onSurface,
                    fontSize: typography.title,
                    fontWeight: "900",
                  }}
                >
                  {displayNodeName(peekNode, locale)}
                </Text>
                <Text
                  style={{
                    color: STATE_COLORS[peekEvidence?.state ?? "no_evidence"],
                    fontWeight: "800",
                  }}
                >
                  {stateLabel(peekEvidence?.state ?? "no_evidence")}
                </Text>
              </View>
              <Text
                style={[
                  styles.caption,
                  { color: subjectColor(peekNode.subjectId ?? peekNode.id), fontWeight: "800" },
                ]}
              >
                {displaySubjectName(peekNode.subjectId ?? peekNode.id, locale)}
                {peekNode.moduleId && peekNode.kind === "submodule"
                  ? SEP + displayNodeName(nodeById(peekNode.moduleId) ?? peekNode, locale)
                  : ""}
                {SEP +
                  t("knowledgeWeb.evidenceScope", {
                    scope: scopeLabel(peekEvidence?.scope ?? "none"),
                  })}
              </Text>
              {(peekEvidence?.state ?? "no_evidence") === "no_evidence" ? (
                <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                  {t("knowledgeWeb.noEvidenceNote")}
                </Text>
              ) : null}
              {explanation ? (
                <>
                  <Text style={{ color: theme.colors.onSurface }}>
                    {explanation.overview[locale === "en-US" ? "en-US" : "pt-BR"]}
                  </Text>
                  <Text style={{ color: theme.colors.onSurfaceMuted }}>
                    {t("knowledgeWeb.whyItMatters") +
                      COLON +
                      explanation.whyItMatters[locale === "en-US" ? "en-US" : "pt-BR"]}
                  </Text>
                </>
              ) : null}
              {peekEvidence && peekEvidence.lessonsTotal > 0 ? (
                <Text style={{ color: theme.colors.onSurfaceMuted }}>
                  {t("knowledgeWeb.evidenceLessons", {
                    done: peekEvidence.lessonsCompleted,
                    total: peekEvidence.lessonsTotal,
                  })}
                </Text>
              ) : null}
              {peekEvidence && peekEvidence.attempts > 0 ? (
                <Text style={{ color: theme.colors.onSurfaceMuted }}>
                  {t("knowledgeWeb.attempts", { count: peekEvidence.attempts })}
                </Text>
              ) : null}
              {peekEvidence?.lastEvidenceAt ? (
                <Text style={{ color: theme.colors.onSurfaceMuted }}>
                  {t("knowledgeWeb.lastEvidence", {
                    date: peekEvidence.lastEvidenceAt.slice(0, 10),
                  })}
                </Text>
              ) : null}
              {peekEvidence && peekEvidence.flashcardsDue > 0 ? (
                <View style={[styles.iconRow, { justifyContent: "space-between" }]}>
                  <Text style={{ color: theme.colors.onSurface, fontWeight: "800" }}>
                    {t("knowledgeWeb.flashcardsDue", { count: peekEvidence.flashcardsDue })}
                  </Text>
                  <AppButton
                    compact
                    label={t("knowledgeWeb.reviewNow")}
                    icon="cards-outline"
                    variant="primary"
                    onPress={() => {
                      setSheet(null);
                      router.navigate({
                        pathname: "/practice",
                        params: { section: "flashcards", start: "1", nonce: String(Date.now()) },
                      });
                    }}
                  />
                </View>
              ) : null}
              {peekRelations.length === 0 ? (
                <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                  {t("knowledgeWeb.noRelations")}
                </Text>
              ) : (
                peekRelations.map((relation) => {
                  const other = nodeById(
                    relation.fromId === peekNode.id ? relation.toId : relation.fromId,
                  )!;
                  return (
                    <Pressable
                      key={relation.id}
                      accessibilityRole="button"
                      accessibilityLabel={
                        displayNodeName(other, locale) +
                        SEP +
                        t(`knowledgeWeb.${relation.type}`) +
                        SEP +
                        stateLabel(evidence.get(other.id)?.state ?? "no_evidence")
                      }
                      style={[
                        styles.relationRow,
                        {
                          backgroundColor: theme.colors.surfaceContainerLow,
                          borderLeftColor: EDGE_COLORS[relation.type],
                        },
                      ]}
                      onPress={() => setSelectedRelation(relation)}
                    >
                      <View style={styles.iconRow}>
                        <Icon
                          name={nodeIcon(other)}
                          size={18}
                          color={subjectColor(other.subjectId ?? other.id)}
                        />
                        <Text style={{ flex: 1, color: theme.colors.onSurface, fontWeight: "700" }}>
                          {displayNodeName(other, locale)}
                        </Text>
                        <Text style={[styles.caption, { color: theme.colors.onSurfaceMuted }]}>
                          {t(`knowledgeWeb.${relation.type}`) +
                            SEP +
                            stateLabel(evidence.get(other.id)?.state ?? "no_evidence") +
                            SPACE +
                            CRUMB_SEP}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              )}
              <View style={styles.chips}>
                <AppButton
                  compact
                  label={t("knowledgeWeb.openLessons")}
                  icon="play-circle-outline"
                  variant="secondary"
                  onPress={() => openLessons(peekNode)}
                />
                <AppButton
                  compact
                  label={t("knowledgeWeb.practice10")}
                  icon="target"
                  variant="primary"
                  onPress={() => void openPractice(peekNode)}
                />
              </View>
            </>
          ) : null}
        </ScrollView>
      </GlassSheet>
    </Animated.View>
  );
}

/**
 * Legend samples are drawn with the same shapes as the graph
 * itself (edge colors/dashes/arrowhead, state ring, hollow
 * unexplored core, dashed no-relations ring, recommended star),
 * never with text glyphs, so the legend reads at a glance.
 */
function LegendLineSample({
  type,
  thick = false,
}: {
  type: KnowledgeRelationType;
  thick?: boolean;
}) {
  return (
    <View pointerEvents="none" style={styles.legendLineSample}>
      <View
        style={{
          width: type === "prerequisite" ? 34 : 44,
          height: 0,
          borderTopWidth: thick ? 5 : 3,
          borderTopColor: EDGE_COLORS[type],
          borderStyle:
            type === "interdisciplinary" ? "dotted" : type === "complementary" ? "dashed" : "solid",
        }}
      />
      {type === "prerequisite" ? (
        <View
          style={{
            width: 0,
            height: 0,
            borderTopWidth: 5,
            borderBottomWidth: 5,
            borderLeftWidth: 8,
            borderTopColor: "transparent",
            borderBottomColor: "transparent",
            borderLeftColor: EDGE_COLORS.prerequisite,
          }}
        />
      ) : null}
    </View>
  );
}

function LegendNodeSample({
  ringColor,
  hollow = false,
  dashedRing = false,
  recommended = false,
}: {
  ringColor: string;
  hollow?: boolean;
  dashedRing?: boolean;
  recommended?: boolean;
}) {
  return (
    <View pointerEvents="none" style={styles.legendNodeSample}>
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 14,
          borderWidth: 2.5,
          borderColor: ringColor,
          borderStyle: dashedRing ? "dashed" : "solid",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: hollow ? "transparent" : "#913CFF",
            borderWidth: hollow ? 2 : 0,
            borderColor: "#913CFF",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={subjectIcon("fisica")} size={11} color={hollow ? "#913CFF" : ICON_ON_FILL} />
        </View>
      </View>
      {recommended ? (
        <Text
          style={{
            position: "absolute",
            right: -2,
            top: -6,
            color: "#FFD54F",
            fontSize: 14,
            fontWeight: "900",
          }}
        >
          {STAR}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Small node, label outside below it. Physical taps resolve
 * geometrically on the canvas overlay (nearest node wins); this
 * pressable is the TalkBack target, so its box stays narrow
 * (64 wide) and never overlaps a neighbor's box the way the old
 * 92-wide label box did. The label itself is absolutely placed
 * and may overflow the box visually. State is a ring around the
 * circle, unexplored is hollow, recommended is an offset star.
 */
const GraphNode = memo(function GraphNode(props: {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number;
  ring: 0 | 1 | 2;
  color: string;
  icon: IconName;
  stateColor: string;
  selected: boolean;
  expanded: boolean;
  recommended: boolean;
  /** Teia B+ suggested focus: yellow ring, pulses unless reduced/low-end. */
  suggested: boolean;
  pulseSuggested: boolean;
  explored: boolean;
  hasRelations: boolean;
  /** Dim destination or focus-progress interpolation (C2). */
  circleOpacity: number | Animated.AnimatedInterpolation<number>;
  /** Dim x live-zoom label presence, or the static dim (C2). */
  labelOpacity: number | Animated.AnimatedInterpolation<number>;
  /** Live counter-scale keeping ~11.5dp labels; null = static. */
  labelScale: Animated.AnimatedInterpolation<number> | null;
  labelVisible: boolean;
  labelFontSize: number;
  labelColor: string;
  accessibilityLabel: string;
  onPress: (id: string) => void;
}) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!props.suggested || !props.pulseSuggested) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [props.suggested, props.pulseSuggested, pulse]);
  return (
    <Pressable
      onPress={() => props.onPress(props.id)}
      accessibilityRole="button"
      accessibilityState={{ selected: props.selected, expanded: props.expanded }}
      accessibilityLabel={props.accessibilityLabel}
      style={{
        position: "absolute",
        left: props.x - 32,
        top: props.y - 24,
        width: 64,
        height: 76,
        alignItems: "center",
      }}
    >
      <Animated.View
        style={{
          marginTop: 24 - props.r - 4,
          opacity: props.circleOpacity,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {props.suggested ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: (props.r + 13) * 2,
              height: (props.r + 13) * 2,
              borderRadius: props.r + 13,
              borderWidth: 3,
              borderColor: "#FFD54F",
              opacity: props.pulseSuggested
                ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] })
                : 0.9,
              transform: props.pulseSuggested
                ? [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }]
                : undefined,
            }}
          />
        ) : null}
        {props.selected ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: (props.r + 9) * 2,
              height: (props.r + 9) * 2,
              borderRadius: props.r + 9,
              borderWidth: 3,
              borderColor: "#FFFFFF",
            }}
          />
        ) : null}
        <View
          style={{
            width: (props.r + 4) * 2,
            height: (props.r + 4) * 2,
            borderRadius: props.r + 4,
            borderWidth: 2.5,
            borderColor: props.stateColor,
            borderStyle: props.hasRelations ? "solid" : "dashed",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            style={{
              width: props.r * 2,
              height: props.r * 2,
              borderRadius: props.r,
              backgroundColor: props.explored ? props.color : "transparent",
              borderWidth: props.explored ? 0 : 2,
              borderColor: props.color,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {/* Own glyph per subject/module: shape differentiates
                nodes beyond color+label. White on the explored
                fill, subject color on the hollow unexplored core.
                Decorative — label and TalkBack name carry it. */}
            <Icon
              name={props.icon}
              size={Math.round(props.r * 1.18)}
              color={props.explored ? "#FFFFFF" : props.color}
            />
          </View>
        </View>
        {props.recommended ? (
          <Text
            pointerEvents="none"
            style={{
              position: "absolute",
              right: -14,
              top: -10,
              color: "#FFD54F",
              fontSize: 15,
              fontWeight: "900",
              textShadowColor: "rgba(0,0,0,0.65)",
              textShadowOffset: { width: 0, height: 1 },
              textShadowRadius: 2,
            }}
          >
            {STAR}
          </Text>
        ) : null}
      </Animated.View>
      {props.labelVisible ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: -14,
            top: 24 + props.r + 7,
            width: 92,
            opacity: props.labelOpacity,
            transformOrigin: "50% 0%",
            transform: props.labelScale ? [{ scale: props.labelScale }] : undefined,
          }}
        >
          <Text
            numberOfLines={2}
            ellipsizeMode={ELLIPSIZE_TAIL}
            style={{
              width: 92,
              textAlign: "center",
              color: props.labelColor,
              fontSize: props.labelFontSize,
              lineHeight: props.labelFontSize * 1.15,
              fontWeight: props.ring === 0 || props.selected ? "800" : "600",
            }}
          >
            {props.name}
          </Text>
        </Animated.View>
      ) : null}
    </Pressable>
  );
});

/** Trimmed edge: line + arrowhead at the target rim, no badge. */
const GraphEdge = memo(function GraphEdge(props: {
  id: string;
  x1: number;
  y1: number;
  length: number;
  angle: number;
  color: string;
  width: number;
  /** Static opacity or focus-progress interpolation (C2). */
  opacity: number | Animated.AnimatedInterpolation<number>;
  dashed: boolean;
  dotted: boolean;
  arrow: boolean;
  pressable: boolean;
  accessibilityLabel: string;
  onPress: (id: string) => void;
}) {
  const content = (
    <>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          top: 14 - props.width / 2,
          width: props.length,
          height: 0,
          borderTopWidth: props.width,
          borderTopColor: props.color,
          borderStyle: props.dotted ? "dotted" : props.dashed ? "dashed" : "solid",
        }}
      />
      {props.arrow ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            right: -1,
            top: 8,
            width: 0,
            height: 0,
            borderTopWidth: 6,
            borderBottomWidth: 6,
            borderLeftWidth: 9,
            borderTopColor: "transparent",
            borderBottomColor: "transparent",
            borderLeftColor: props.color,
          }}
        />
      ) : null}
    </>
  );
  const style = {
    position: "absolute" as const,
    left: props.x1,
    top: props.y1 - 14,
    width: props.length,
    height: 28,
    opacity: props.opacity,
    transform: [{ rotate: `${props.angle}rad` }],
    transformOrigin: "0 50%" as const,
  };
  return props.pressable ? (
    <Animated.View style={style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.accessibilityLabel}
        onPress={() => props.onPress(props.id)}
        style={StyleSheet.absoluteFill}
      >
        {content}
      </Pressable>
    </Animated.View>
  ) : (
    <Animated.View pointerEvents="none" style={style}>
      {content}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  caption: { fontSize: 12.5, lineHeight: 17 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  breadcrumb: {
    flexDirection: "row",
    gap: 2,
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    minHeight: 48,
    overflow: "hidden",
  },
  crumb: { minHeight: 48, justifyContent: "center", paddingHorizontal: 4 },
  crumbRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  viewport: { borderRadius: 28, borderWidth: 1, overflow: "hidden" },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  controlsIcons: { flexDirection: "row", gap: 8, flexShrink: 0 },
  glassIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  badgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  canvasTop: { position: "absolute", top: 10, left: 10, right: 10 },
  canvasSuggestion: { position: "absolute", left: 10, right: 10, bottom: 66 },
  canvasBottomLeft: { position: "absolute", left: 10, bottom: 10 },
  canvasBottomRight: { position: "absolute", right: 10, bottom: 10 },
  canvasEmpty: { position: "absolute", left: 16, right: 16, top: "38%" },
  suggestionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 18,
    paddingLeft: 14,
    paddingRight: 4,
    backgroundColor: "rgba(24,20,4,0.88)",
  },
  dismissButton: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  segmented: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  segment: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  skeletonNode: { position: "absolute", width: 52, height: 52, borderRadius: 26, opacity: 0.6 },
  skeletonBar: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    height: 52,
    borderRadius: 18,
    opacity: 0.6,
  },
  relationRow: {
    minHeight: 52,
    justifyContent: "center",
    borderLeftWidth: 4,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  recommendationRow: {
    minHeight: 56,
    justifyContent: "center",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  legendSection: { gap: 2 },
  legendSectionTitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  legendSampleSlot: { width: 52, alignItems: "center", justifyContent: "center" },
  iconRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  nodeIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  legendRowText: { flex: 1, gap: 1 },
  legendRowTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  legendGrid: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4 },
  legendCell: {
    width: "47%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    paddingVertical: 4,
  },
  legendCellLabel: { flex: 1, fontSize: 14, lineHeight: 18, fontWeight: "600" },
  legendLineSample: { flexDirection: "row", alignItems: "center", height: 20 },
  legendNodeSample: { width: 40, height: 34, alignItems: "center", justifyContent: "center" },
});
