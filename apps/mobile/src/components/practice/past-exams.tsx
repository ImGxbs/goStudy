/**
 * Past exams catalog (0.3.1), two screens (Gabriel, 2026-12-27):
 * screen 1 chooses the board, screen 2 chooses the booklet.
 * A board is a destination, not a filter — tapping ETEC opens
 * the ETEC page, back returns to the entry with search intact.
 * Complete boards (every booklet complete) form the grid;
 * partial boards live behind "Outras bancas", labeled amber,
 * never disguised. Search jumps straight to matching booklets,
 * Continuar only appears with a real resumable session, and
 * Feita/Em andamento come from real exam history. Starting one
 * hands the ordered questions to the simulado session machinery
 * (timer, question map, answer key only at the end).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";

import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import {
  filterPastExamsByLevel,
  formatPastExamDuration,
  groupPastExamBoards,
  pastExamLevels,
  pastExamTimeLimitSeconds,
  searchPastExams,
  type PastExamBoard,
} from "../../practice/past-exams-logic";
import {
  loadPastExamCatalog,
  preparePastExam,
  type PastExamCatalogEntry,
  type PreparedPastExam,
} from "../../practice/past-exams-service";
import {
  loadContentPackSnapshot,
  subscribeContentPacks,
} from "../../practice/content-pack-service";
import { loadResumeStateRaw } from "../../refinement/resume-store";
import { logDiagnostic } from "../../services/diagnostics-service";
import type { PracticeData } from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { useReducedMotion } from "../../motion";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EMPTY_STATE_ART, EmptyState } from "../empty-state";
import { captureSheetOrigin, GlassSheet, useSheetOrigin } from "../glass-sheet";
import { LiquidHeroMorphOverlay, type LiquidHeroMorphState } from "../liquid-hero-morph";
import { resolveLiquidGlassSignature, type LiquidHeroRect } from "../liquid-glass-signature-logic";
import { SectionBack } from "../hub";
import { Icon } from "../icon";
import { IconButton } from "../icon-button";
import { MetaLine } from "../meta-line";
import { ProgressBar } from "../progress-bar";
import { useScreenScroll, type MeasurableNode } from "../screen";
import { DelayedSkeleton } from "../../session/session-viva";
import { SKELETON_DELAY_MS } from "../../session/session-viva-logic";
import { ContentArrival, useContentArrivalSignal } from "../content-arrival";
import { Notice, TextField, useLearningStyles } from "../learning/shared";
import { BusyRing } from "../quick-motion";

const PAGE_SIZE = 20;
const FILTER_COMPLETE = "complete";
const FILTER_ALL = "all";

type Screen =
  { kind: "entry" } | { kind: "other" } | { kind: "board"; name: string; from: "entry" | "other" };

type ExamStatus =
  | { kind: "continue"; answered: number; total: number }
  | { kind: "done" }
  | { kind: "inProgress" }
  | { kind: "notStarted" };

interface ResumeInfo {
  title: string;
  answered: number;
  total: number;
}

export function PastExamsSection({
  data,
  onBack,
  onStart,
  onResume,
}: {
  data: PracticeData;
  onBack: () => void;
  onStart: (prepared: PreparedPastExam) => Promise<void>;
  /** Resume the exact unfinished past-exam session, when one exists. */
  onResume?: (() => Promise<boolean>) | undefined;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Liquid Glass signature scene 2 (card becomes hero): tapping
  // a board card travels it into the board page header instead
  // of a dry cut. Other themes resolve neutral and open exactly
  // as before (no capture delay); reduced motion crossfades the
  // page; low-end travels shorter without the sweep.
  // Memoized (QA médio): a fresh spec identity per render
  // restarted the hero clock effect on every re-render.
  const liquidSignature = useMemo(
    () => resolveLiquidGlassSignature({ themeId: theme.id, reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );
  // Generation token for the async card measure (QA médio, the
  // glass-sheet closeGenerationRef pattern): a second tap or a
  // back press during captureSheetOrigin invalidates the older
  // open, so it can neither open the wrong board nor resurrect
  // this screen after leaving.
  const openBoardGenerationRef = useRef(0);
  useEffect(
    () => () => {
      openBoardGenerationRef.current += 1;
    },
    [],
  );
  const [heroMorph, setHeroMorph] = useState<LiquidHeroMorphState | null>(null);
  const [heroTarget, setHeroTarget] = useState<{
    to: LiquidHeroRect;
    root: LiquidHeroRect;
  } | null>(null);
  const heroProgress = useRef(new Animated.Value(1)).current;
  const boardCardNodesRef = useRef(new Map<string, unknown>());
  const heroRootRef = useRef<unknown>(null);
  const heroTitleRef = useRef<unknown>(null);
  const locale = useUiStore((state) => state.locale);
  const [catalog, setCatalog] = useState<PastExamCatalogEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Pilot C4: catalog content fades in only if the
  // DelayedSkeleton actually appeared (250ms); the back/title
  // already on screen during the wait never fade.
  const arrival = useContentArrivalSignal(catalog === null && !failed, {
    visibleAfterMs: SKELETON_DELAY_MS,
  });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [screen, setScreen] = useState<Screen>({ kind: "entry" });
  const [search, setSearch] = useState("");
  const [boardSearch, setBoardSearch] = useState("");
  const [boardFilter, setBoardFilter] = useState<string>(FILTER_COMPLETE);
  const [levelFilter, setLevelFilter] = useState<string | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const [details, setDetails] = useState<PastExamCatalogEntry | null>(null);
  // Pilot P3: the details sheet morphs from the exam card that
  // opened it and returns to it on dismiss.
  const detailsOrigin = useSheetOrigin();
  // Last shown details: content survives the exit morph after
  // `details` clears (visible=false drives the return; unmounting
  // on close would dry-cut it).
  const [sheetDetails, setSheetDetails] = useState<PastExamCatalogEntry | null>(null);
  const rowNodesRef = useRef(new Map<string, unknown>());
  const [resume, setResume] = useState<ResumeInfo | null>(null);
  // First-exam invite waits for the resume check so it never
  // flashes for someone with a session to continue.
  const [resumeChecked, setResumeChecked] = useState(false);
  const screenScroll = useScreenScroll();
  const boardGridRef = useRef<MeasurableNode | null>(null);
  // A catalog built before "Limpar banco local" (or a pack
  // install) points at pack files that changed underneath it
  // and booklets stopped opening (Gabriel, 2026-12-31). Reload
  // whenever the installed content version actually changes;
  // status-only notifications (checking/downloading) do not.
  const packVersionRef = useRef(loadContentPackSnapshot().version);
  useEffect(
    () =>
      subscribeContentPacks(() => {
        const version = loadContentPackSnapshot().version;
        if (version !== packVersionRef.current) {
          packVersionRef.current = version;
          setReloadNonce((nonce) => nonce + 1);
        }
      }),
    [],
  );

  useEffect(() => {
    let alive = true;
    // A failed load must never latch: retrying (or fresh data)
    // clears the error and shows the loading state again.
    setFailed(false);
    loadPastExamCatalog(data)
      .then((loaded) => {
        if (alive) {
          setCatalog(loaded);
          setFailed(false);
        }
      })
      .catch((error) => {
        // Never silent again (2026-12-27): the catalog error
        // screen carried no trace of why it failed locally.
        logDiagnostic("error", "past_exam_catalog_load_failed", error);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [data, reloadNonce]);

  // Continuar is real or absent: only an unfinished practice
  // session whose selection is a past exam counts.
  useEffect(() => {
    let alive = true;
    void loadResumeStateRaw()
      .then((state) => {
        if (!alive) return;
        if (state?.kind === "practice") {
          const pastExam = (state.selection as { pastExam?: { title?: unknown } }).pastExam;
          if (typeof pastExam?.title === "string" && state.questionIds.length > 0) {
            setResume({
              title: pastExam.title,
              answered: Object.keys(state.attemptIds).length,
              total: state.questionIds.length,
            });
            setResumeChecked(true);
            return;
          }
        }
        setResume(null);
        setResumeChecked(true);
      })
      .catch(() => {
        if (alive) setResumeChecked(true);
      });
    return () => {
      alive = false;
    };
  }, [data]);

  const statusByTitle = useMemo(() => {
    const map = new Map<string, ExamStatus>();
    for (const exam of data.exams) {
      if (exam.status === "finished") map.set(exam.name, { kind: "done" });
      else if (exam.status === "in_progress" && !map.has(exam.name)) {
        map.set(exam.name, { kind: "inProgress" });
      }
    }
    if (resume) {
      map.set(resume.title, { kind: "continue", answered: resume.answered, total: resume.total });
    }
    return map;
  }, [data.exams, resume]);

  // Learned board order: the board of the most recent real exam
  // (or the resumable session) comes first, no setting to manage.
  const lastUsedAtByBoard = useMemo(() => {
    const boardByTitle = new Map((catalog ?? []).map((entry) => [entry.title, entry.bancaNome]));
    const map = new Map<string, number>();
    for (const exam of data.exams) {
      const board = boardByTitle.get(exam.name);
      if (!board) continue;
      const at = Date.parse(exam.finishedAt ?? exam.startedAt ?? exam.updatedAt);
      if (Number.isFinite(at)) map.set(board, Math.max(map.get(board) ?? 0, at));
    }
    if (resume) {
      const board = boardByTitle.get(resume.title);
      if (board) map.set(board, Number.MAX_SAFE_INTEGER);
    }
    return map;
  }, [catalog, data.exams, resume]);

  const { completeBoards, otherBoards } = useMemo(
    () => groupPastExamBoards(catalog ?? [], lastUsedAtByBoard),
    [catalog, lastUsedAtByBoard],
  );
  const completeCount = (catalog ?? []).filter((entry) => entry.complete).length;
  const resumeEntry = resume
    ? (catalog ?? []).find((entry) => entry.title === resume.title)
    : undefined;

  const goBackOneLevel = () => {
    // Any back press cancels a board open still measuring its card.
    openBoardGenerationRef.current += 1;
    if (details) {
      setDetails(null);
      return;
    }
    if (screen.kind === "board") {
      setHeroMorph(null);
      setHeroTarget(null);
      heroProgress.setValue(1);
      setScreen(screen.from === "other" ? { kind: "other" } : { kind: "entry" });
    } else if (screen.kind === "other") {
      setScreen({ kind: "entry" });
    }
  };
  // Leaving the section entirely also cancels a pending open:
  // the measure resolving afterwards must not resurrect it.
  const handleExit = () => {
    openBoardGenerationRef.current += 1;
    onBack();
  };
  // Android back unwinds exactly one level: details sheet, then
  // board page, then Outras bancas, then the entry (hub handler).
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      goBackOneLevel();
      return true;
    },
    { enabled: screen.kind !== "entry" || details !== null },
  );

  const openBoard = (
    board: PastExamBoard<PastExamCatalogEntry["slots"][number]["item"]>,
    from: "entry" | "other",
    originNode?: unknown,
    accent?: string,
  ) => {
    // Every tap supersedes the previous pending open.
    const generation = (openBoardGenerationRef.current += 1);
    const enter = (morph: LiquidHeroMorphState | null) => {
      setBoardSearch("");
      setBoardFilter(board.completeCount > 0 ? FILTER_COMPLETE : FILTER_ALL);
      setLevelFilter(null);
      setVisible(PAGE_SIZE);
      setHeroTarget(null);
      setHeroMorph(morph);
      heroProgress.setValue(morph || liquidSignature.crossfadeOnly ? 0 : 1);
      setScreen({ kind: "board", name: board.name, from });
    };
    if (!liquidSignature.active) {
      enter(null);
      return;
    }
    if (liquidSignature.crossfadeOnly || !originNode) {
      // Reduced motion: same destination, page crossfade only.
      enter(null);
      return;
    }
    // Measure the tapped card first: it becomes the hero. A
    // newer tap or a back press during the measure wins; this
    // resolution then opens nothing.
    void captureSheetOrigin(originNode).then((rect) => {
      if (openBoardGenerationRef.current !== generation) return;
      enter(rect ? { from: rect, name: board.name, accent: accent ?? theme.colors.primary } : null);
    });
  };

  // Hero morph clock: starts once the board page header and its
  // positioning root are measured; a failed measure settles the
  // page instantly instead of leaving it faded. Deps are
  // primitives (QA médio): a plain re-render never restarts it,
  // only a real signature/constraint change re-aims it.
  const signatureActive = liquidSignature.active;
  const signatureCrossfadeOnly = liquidSignature.crossfadeOnly;
  const signatureHeroMorphMs = liquidSignature.heroMorphMs;
  const decelerateCurve = theme.motion.curve.decelerate;
  const sheetCurve = theme.motion.curve.sheet;
  useEffect(() => {
    if (screen.kind !== "board") return undefined;
    if (!signatureActive) {
      heroProgress.setValue(1);
      return undefined;
    }
    if (signatureCrossfadeOnly) {
      const animation = Animated.timing(heroProgress, {
        toValue: 1,
        duration: signatureHeroMorphMs,
        easing: Easing.bezier(...decelerateCurve),
        useNativeDriver: true,
      });
      animation.start();
      return () => animation.stop();
    }
    if (!heroMorph) {
      heroProgress.setValue(1);
      return undefined;
    }
    if (!heroTarget) return undefined;
    const animation = Animated.timing(heroProgress, {
      toValue: 1,
      duration: signatureHeroMorphMs,
      easing: Easing.bezier(...sheetCurve),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setHeroMorph(null);
    });
    return () => animation.stop();
  }, [
    decelerateCurve,
    heroMorph,
    heroProgress,
    heroTarget,
    screen.kind,
    sheetCurve,
    signatureActive,
    signatureCrossfadeOnly,
    signatureHeroMorphMs,
  ]);

  const start = async (entry: PastExamCatalogEntry) => {
    setStartingId(entry.id);
    setStartFailed(false);
    try {
      const prepared = await preparePastExam(entry);
      if (prepared.questions.length < 5) throw new Error("too-few-materialized");
      if (prepared.droppedNumbers.length > 0) {
        logDiagnostic(
          "warn",
          "past_exam_slots_dropped",
          undefined,
          `${entry.id} dropped=${prepared.droppedNumbers.join(",")}`,
        );
      }
      setDetails(null);
      await onStart(prepared);
    } catch (error) {
      logDiagnostic(
        "error",
        "past_exam_start_failed",
        error,
        `${entry.id} available=${entry.available}`,
      );
      setStartFailed(true);
      // Never leave a stale catalog behind a failed tap: the
      // next tap must see the bank as it is now.
      setReloadNonce((nonce) => nonce + 1);
    } finally {
      setStartingId(null);
    }
  };

  const openEntry = async (entry: PastExamCatalogEntry, status: ExamStatus) => {
    if (status.kind === "continue" && onResume && (await onResume())) return;
    await start(entry);
  };

  const accents = [
    theme.colors.primary,
    theme.colors.secondary,
    theme.colors.tertiary,
    theme.colors.success,
    theme.colors.warning,
    theme.areas.practice.accent,
    theme.areas.study.accent,
    theme.areas.ai.accent,
  ];

  const local = useMemo(
    () =>
      StyleSheet.create({
        title: {
          color: theme.colors.onSurface,
          fontSize: typography.title,
          lineHeight: typography.title * typography.lineHeightMultiplier,
          fontWeight: "800",
        },
        completeLine: {
          color: theme.colors.success,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "700",
        },
        sectionRow: {
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: theme.spacing.sm,
        },
        grid: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
        gridItem: { flexBasis: "47%", flexGrow: 1, minWidth: 0 },
        boardCard: {
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          minHeight: 64,
        },
        accentBar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
        boardTexts: { flex: 1, minWidth: 0, gap: 2 },
        boardName: {
          color: theme.colors.onSurface,
          fontSize: typography.heading,
          lineHeight: typography.heading * typography.lineHeightMultiplier,
          fontWeight: "800",
        },
        boardMeta: {
          color: theme.colors.success,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
        },
        boardMetaPartial: { color: theme.colors.warning },
        continueCard: { gap: theme.spacing.xs },
        continueLabel: {
          color: theme.colors.onPrimaryContainer,
          fontSize: typography.label,
          letterSpacing: typography.letterSpacingLabel,
          fontWeight: "800",
        },
        continueRow: {
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: theme.spacing.sm,
        },
        continueTitle: {
          color: theme.colors.onPrimaryContainer,
          fontSize: typography.heading,
          lineHeight: typography.heading * typography.lineHeightMultiplier,
          fontWeight: "800",
          flex: 1,
          minWidth: 0,
        },
        continueCount: {
          color: theme.colors.onPrimaryContainer,
          fontSize: typography.body,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
        },
        breadcrumb: {
          color: theme.colors.primary,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "600",
        },
        chipScroll: { flexDirection: "row", gap: theme.spacing.xs, paddingRight: theme.spacing.md },
        row: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
        rowMain: { flex: 1, minWidth: 0, gap: 2, minHeight: 48, justifyContent: "center" },
        rowTitle: {
          color: theme.colors.onSurface,
          fontSize: typography.heading,
          lineHeight: typography.heading * typography.lineHeightMultiplier,
          fontWeight: "700",
        },
        rowMeta: {
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontVariant: ["tabular-nums"],
        },
        status: {
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
        },
        play: {
          width: 48,
          height: 48,
          borderRadius: theme.shape.full,
          backgroundColor: theme.colors.primary,
          alignItems: "center",
          justifyContent: "center",
        },
        hint: {
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.label,
          textAlign: "center",
        },
        sheetHeader: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
      }),
    [theme, typography],
  );

  const statusLabel = (status: ExamStatus) =>
    status.kind === "continue"
      ? t("practice.pastExams.statusContinue", { answered: status.answered, total: status.total })
      : status.kind === "done"
        ? t("practice.pastExams.statusDone")
        : status.kind === "inProgress"
          ? t("practice.pastExams.statusInProgress")
          : t("practice.pastExams.statusNotStarted");
  const statusColor = (status: ExamStatus) =>
    status.kind === "done"
      ? theme.colors.success
      : status.kind === "continue" || status.kind === "inProgress"
        ? theme.colors.primary
        : theme.colors.onSurfaceMuted;

  const renderRow = (entry: PastExamCatalogEntry, showBoard: boolean) => {
    const time = pastExamTimeLimitSeconds(entry);
    const status = statusByTitle.get(entry.title) ?? { kind: "notStarted" as const };
    const edition = entry.editionLabel.replace(" · /", "/");
    const busy = startingId === entry.id;
    const rowLabel = `${entry.title}. ${statusLabel(status)}`;
    const rowMeta = [
      t("practice.pastExams.questionsShort", { count: entry.available }),
      formatPastExamDuration(Math.round(time.seconds / 60)),
      entry.complete
        ? null
        : t("practice.pastExams.partialShort", {
            available: entry.available,
            expected: entry.expected ?? entry.available + entry.missingNumbers.length,
          }),
    ]
      .filter(Boolean)
      .join(" · ");
    const rowStatus = `● ${statusLabel(status)}`;
    return (
      <View
        key={entry.id}
        ref={(node) => {
          if (node) rowNodesRef.current.set(entry.id, node);
          else rowNodesRef.current.delete(entry.id);
        }}
      >
        <Card accessibilityLabel={entry.title}>
          <View style={local.row}>
            <Pressable
              style={local.rowMain}
              accessibilityRole="button"
              accessibilityLabel={rowLabel}
              disabled={startingId !== null}
              onPress={() => void openEntry(entry, status)}
            >
              <Text style={local.rowTitle}>{showBoard ? entry.title : edition || entry.title}</Text>
              <Text style={local.rowMeta}>{rowMeta}</Text>
              <Text style={[local.status, { color: statusColor(status) }]}>{rowStatus}</Text>
            </Pressable>
            <IconButton
              icon="information-outline"
              label={t("practice.pastExams.details", { title: entry.title })}
              onPress={() => {
                // Measure the card first: the sheet is born from it.
                void detailsOrigin.capture(rowNodesRef.current.get(entry.id)).then(() => {
                  setSheetDetails(entry);
                  setDetails(entry);
                });
              }}
            />
            <Pressable
              style={local.play}
              accessibilityRole="button"
              accessibilityLabel={t("practice.pastExams.start")}
              accessibilityState={{ busy, disabled: startingId !== null }}
              disabled={startingId !== null}
              onPress={() => void openEntry(entry, status)}
            >
              {busy ? (
                <BusyRing
                  label={t("practice.pastExams.start")}
                  color={theme.colors.onPrimary}
                  trackColor={theme.colors.primaryContainer}
                />
              ) : (
                <Icon name="play" size={24} color={theme.colors.onPrimary} />
              )}
            </Pressable>
          </View>
        </Card>
      </View>
    );
  };

  const detailsSheet = sheetDetails ? (
    <GlassSheet
      visible={details !== null}
      onClose={() => setDetails(null)}
      closeLabel={t("practice.close")}
      bodyDraggable
      origin={detailsOrigin.origin}
      recaptureOrigin={detailsOrigin.recapture}
    >
      <View style={local.sheetHeader}>
        <Text style={[styles.heading, { flex: 1, minWidth: 0 }]} accessibilityRole="header">
          {sheetDetails.title}
        </Text>
        <IconButton
          icon="close"
          label={t("practice.close")}
          glass
          onPress={() => setDetails(null)}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip
          label={
            sheetDetails.complete
              ? t("practice.pastExams.completeBadge")
              : t("practice.pastExams.partialBadge")
          }
          icon={sheetDetails.complete ? "check-circle" : "alert-circle-outline"}
          tone={sheetDetails.complete ? "success" : "warning"}
          size="small"
        />
        <Chip
          label={t("practice.pastExams.coverage", {
            available: sheetDetails.available,
            expected:
              sheetDetails.expected ?? sheetDetails.available + sheetDetails.missingNumbers.length,
            percent: formatPercent(sheetDetails.coverage, locale),
          })}
          icon="format-list-numbered"
          size="small"
        />
        {sheetDetails.annulledNumbers.length > 0 ? (
          <Chip
            label={t("practice.pastExams.annulledBadge", {
              count: sheetDetails.annulledNumbers.length,
            })}
            icon="alert-circle-outline"
            tone="warning"
            size="small"
          />
        ) : null}
        <Chip
          label={t(
            pastExamTimeLimitSeconds(sheetDetails).kind === "official"
              ? "practice.pastExams.timeOfficial"
              : pastExamTimeLimitSeconds(sheetDetails).kind === "proportional"
                ? "practice.pastExams.timeProportional"
                : "practice.pastExams.timeTraining",
            {
              duration: formatPastExamDuration(
                Math.round(pastExamTimeLimitSeconds(sheetDetails).seconds / 60),
              ),
            },
          )}
          icon="timer-outline"
          size="small"
        />
      </View>
      {sheetDetails.annulledNumbers.length > 0 ? (
        <MetaLine
          parts={[
            t("practice.pastExams.annulledBody", {
              numbers: sheetDetails.annulledNumbers.join(", "),
            }),
          ]}
        />
      ) : null}
      <MetaLine
        parts={[
          sheetDetails.complete
            ? t("practice.pastExams.completeBody")
            : t("practice.pastExams.partialBody", {
                missing: sheetDetails.missingNumbers.length,
                numbers: sheetDetails.missingNumbers.slice(0, 8).join(", "),
                more:
                  sheetDetails.missingNumbers.length > 8
                    ? t("practice.pastExams.missingMore", {
                        count: sheetDetails.missingNumbers.length - 8,
                      })
                    : "",
              }),
        ]}
      />
      <AppButton
        label={
          startingId === sheetDetails.id
            ? t("practice.pastExams.preparing")
            : t("practice.pastExams.start")
        }
        icon="play"
        variant="primary"
        glass="prominent"
        busy={startingId === sheetDetails.id}
        disabled={startingId !== null}
        onPress={() => void start(sheetDetails)}
      />
      {sheetDetails.sourceUrl ? (
        <AppButton
          label={t("practice.pastExams.officialSource")}
          icon="open-in-new"
          variant="ghost"
          compact
          onPress={() => void Linking.openURL(sheetDetails.sourceUrl!).catch(() => undefined)}
        />
      ) : null}
    </GlassSheet>
  ) : null;

  if (failed) {
    return (
      <View style={styles.sections}>
        <SectionBack onBack={handleExit} label={t("practice.modes.backToModes")} />
        <ContentArrival signal={arrival}>
          <EmptyState
            icon="alert-circle-outline"
            title={t("practice.errorGeneric")}
            body={t("practice.pastExams.loadFailedBody")}
            actionLabel={t("practice.modes.retry")}
            onAction={() => setReloadNonce((nonce) => nonce + 1)}
          />
        </ContentArrival>
      </View>
    );
  }
  if (catalog === null) {
    return (
      <View style={styles.sections}>
        <SectionBack onBack={handleExit} label={t("practice.modes.backToModes")} />
        <Text style={local.title} accessibilityRole="header">
          {t("practice.pastExams.title")}
        </Text>
        <Card>
          <DelayedSkeleton rows={4} />
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {t("practice.pastExams.loading")}
          </Text>
        </Card>
      </View>
    );
  }

  const startFailedNotice = startFailed ? (
    <Notice tone="error" icon="alert-circle" text={t("practice.errorGeneric")} />
  ) : null;

  /* Screen 2 · inside a board ------------------------------------- */
  if (screen.kind === "board") {
    const board =
      completeBoards.find((candidate) => candidate.name === screen.name) ??
      otherBoards.find((candidate) => candidate.name === screen.name);
    const entries = board?.entries ?? [];
    const years = [...new Set(entries.map((entry) => entry.year).filter(Boolean))] as number[];
    years.sort((a, b) => b - a);
    const levels = pastExamLevels(entries);
    const filtered = filterPastExamsByLevel(
      searchPastExams(entries, boardSearch),
      levels.length > 1 ? levelFilter : null,
    ).filter((entry) => {
      if (boardFilter === FILTER_COMPLETE) return entry.complete;
      if (boardFilter === FILTER_ALL) return true;
      return entry.year === Number(boardFilter);
    });
    return (
      <View
        style={[styles.sections, liquidSignature.active ? { position: "relative" } : null]}
        ref={(node) => {
          heroRootRef.current = node;
        }}
      >
        {/* Reduced motion: the back button joins the page
            crossfade instead of popping in dry (QA leve); the
            travelling hero keeps it immediate. */}
        <Animated.View
          style={
            liquidSignature.active && liquidSignature.crossfadeOnly
              ? { opacity: heroProgress }
              : undefined
          }
        >
          <SectionBack
            onBack={goBackOneLevel}
            label={t(
              screen.from === "other"
                ? "practice.pastExams.backToOtherBoards"
                : "practice.pastExams.backToBoards",
            )}
          />
        </Animated.View>
        <Animated.View
          ref={(node) => {
            heroTitleRef.current = node;
          }}
          onLayout={() => {
            if (!heroMorph || heroTarget) return;
            // Same generation guard as the open: a back press (or
            // a newer open) during this measure voids the target.
            const generation = openBoardGenerationRef.current;
            void Promise.all([
              captureSheetOrigin(heroTitleRef.current),
              captureSheetOrigin(heroRootRef.current),
            ]).then(([to, root]) => {
              if (openBoardGenerationRef.current !== generation) return;
              if (to && root) setHeroTarget({ to, root });
              else {
                // No measurable hero: settle, never leave it faded.
                setHeroMorph(null);
                heroProgress.setValue(1);
              }
            });
          }}
          style={
            liquidSignature.active
              ? {
                  opacity: liquidSignature.crossfadeOnly
                    ? heroProgress
                    : heroMorph
                      ? heroProgress.interpolate({
                          inputRange: [0, 0.55, 1],
                          outputRange: [0, 0, 1],
                          extrapolate: "clamp",
                        })
                      : 1,
                }
              : undefined
          }
        >
          <Text style={local.title} accessibilityRole="header">
            {screen.name}
          </Text>
          <Text style={styles.body}>
            {board && board.partialCount === 0
              ? t("practice.pastExams.boardSubtitleComplete", { count: board.total })
              : t("practice.pastExams.boardSubtitlePartial", {
                  complete: board?.completeCount ?? 0,
                  partial: board?.partialCount ?? 0,
                })}
          </Text>
          <Text style={local.breadcrumb}>
            {t("practice.pastExams.breadcrumb", { board: screen.name })}
          </Text>
        </Animated.View>
        <Animated.View
          style={[
            { gap: theme.spacing.md },
            liquidSignature.active
              ? {
                  opacity: liquidSignature.crossfadeOnly
                    ? heroProgress
                    : heroMorph
                      ? heroProgress.interpolate({
                          // Content arrives after heroContentDelayMs
                          // of the morph (spec constant, consumed).
                          inputRange: [
                            liquidSignature.heroMorphMs > 0
                              ? Math.min(
                                  0.9,
                                  liquidSignature.heroContentDelayMs / liquidSignature.heroMorphMs,
                                )
                              : 0,
                            1,
                          ],
                          outputRange: [0, 1],
                          extrapolate: "clamp",
                        })
                      : 1,
                  transform: liquidSignature.crossfadeOnly
                    ? []
                    : [
                        {
                          translateY: heroMorph
                            ? heroProgress.interpolate({
                                inputRange: [0, 1],
                                outputRange: [liquidSignature.heroContentRiseDp, 0],
                                extrapolate: "clamp",
                              })
                            : 0,
                        },
                      ],
                }
              : null,
          ]}
        >
          {startFailedNotice}
          <TextField
            value={boardSearch}
            onChangeText={(value) => {
              setBoardSearch(value);
              setVisible(PAGE_SIZE);
            }}
            placeholder={t("practice.pastExams.searchYear")}
            icon="magnify"
          />
          {levels.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View
                style={local.chipScroll}
                accessibilityRole="radiogroup"
                accessibilityLabel={t("practice.pastExams.filterLevel")}
              >
                <Chip
                  label={t("practice.pastExams.filterAllLevels")}
                  selected={levelFilter === null}
                  accessibilityRole="radio"
                  position={{ index: 1, total: levels.length + 1 }}
                  onPress={() => {
                    setLevelFilter(null);
                    setVisible(PAGE_SIZE);
                  }}
                />
                {levels.map((level, index) => (
                  <Chip
                    key={level}
                    label={t("practice.pastExams.level", { level })}
                    selected={levelFilter === level}
                    accessibilityRole="radio"
                    position={{ index: index + 2, total: levels.length + 1 }}
                    onPress={() => {
                      setLevelFilter(level);
                      setVisible(PAGE_SIZE);
                    }}
                  />
                ))}
              </View>
            </ScrollView>
          ) : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={local.chipScroll} accessibilityRole="radiogroup">
              <Chip
                label={t("practice.pastExams.filterComplete")}
                selected={boardFilter === FILTER_COMPLETE}
                accessibilityRole="radio"
                onPress={() => {
                  setBoardFilter(FILTER_COMPLETE);
                  setVisible(PAGE_SIZE);
                }}
              />
              <Chip
                label={t("practice.pastExams.filterAllExams")}
                selected={boardFilter === FILTER_ALL}
                accessibilityRole="radio"
                onPress={() => {
                  setBoardFilter(FILTER_ALL);
                  setVisible(PAGE_SIZE);
                }}
              />
              {years.map((year) => (
                <Chip
                  key={year}
                  label={String(year)}
                  selected={boardFilter === String(year)}
                  accessibilityRole="radio"
                  onPress={() => {
                    setBoardFilter(String(year));
                    setVisible(PAGE_SIZE);
                  }}
                />
              ))}
            </View>
          </ScrollView>
          {filtered.length === 0 ? (
            <EmptyState
              icon="clipboard-text-outline"
              title={t("practice.pastExams.emptyTitle")}
              body={t("practice.pastExams.emptyBody")}
            />
          ) : (
            <>
              {filtered.slice(0, visible).map((entry) => renderRow(entry, false))}
              {filtered.length > visible ? (
                <AppButton
                  label={t("ui.showMore")}
                  icon="chevron-down"
                  variant="tonal"
                  onPress={() => setVisible((count) => count + PAGE_SIZE)}
                />
              ) : null}
            </>
          )}
        </Animated.View>
        {heroMorph && heroTarget ? (
          <LiquidHeroMorphOverlay
            morph={heroMorph}
            to={heroTarget.to}
            root={heroTarget.root}
            progress={heroProgress}
            spec={liquidSignature}
          />
        ) : null}
        {detailsSheet}
      </View>
    );
  }

  /* Screen 2 · other (partial) boards ------------------------------ */
  if (screen.kind === "other") {
    const otherBoardMeta = (board: (typeof otherBoards)[number]) =>
      [
        t("practice.pastExams.boardExams", { count: board.total }),
        t("practice.pastExams.partialShort", {
          available: board.completeCount,
          expected: board.total,
        }),
      ].join(" · ");
    return (
      <View style={styles.sections}>
        <SectionBack onBack={goBackOneLevel} label={t("practice.pastExams.backToBoards")} />
        <View>
          <Text style={local.title} accessibilityRole="header">
            {t("practice.pastExams.otherBoards")}
          </Text>
          <Text style={styles.body}>
            {t("practice.pastExams.otherBoardsSubtitle", { boards: otherBoards.length })}
          </Text>
          <Text style={local.breadcrumb}>
            {t("practice.pastExams.breadcrumb", { board: t("practice.pastExams.otherBoards") })}
          </Text>
        </View>
        {startFailedNotice}
        {otherBoards.map((board) => (
          <View
            key={board.name}
            ref={(node) => {
              if (node) boardCardNodesRef.current.set(board.name, node);
              else boardCardNodesRef.current.delete(board.name);
            }}
          >
            <Card
              accessibilityLabel={board.name}
              onPress={() =>
                openBoard(
                  board,
                  "other",
                  boardCardNodesRef.current.get(board.name),
                  theme.colors.warning,
                )
              }
            >
              <View style={local.boardCard}>
                <View
                  style={[local.accentBar, { backgroundColor: theme.colors.warning }]}
                  accessibilityElementsHidden
                />
                <View style={local.boardTexts}>
                  <Text style={local.boardName}>{board.name}</Text>
                  <Text style={[local.boardMeta, local.boardMetaPartial]}>
                    {otherBoardMeta(board)}
                  </Text>
                </View>
                <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
              </View>
            </Card>
          </View>
        ))}
        {detailsSheet}
      </View>
    );
  }

  /* Screen 1 · entry: choose the board ----------------------------- */
  const continueLabel = resume
    ? `${t("practice.pastExams.continueWhereLeft")} ${resume.title}`
    : "";
  const continueCount = resume ? `${resume.answered}/${resume.total}` : "";
  const completeBoardMeta = (total: number) =>
    `${t("practice.pastExams.boardExams", { count: total })} ✓`;
  const searching = search.trim().length > 0;
  const searchResults = searching ? searchPastExams(catalog, search) : [];
  // First past exam (Piloto C B): no catalog exam in history and
  // no resumable session. A plain simulado in history does not
  // count — this is still their first past exam.
  const catalogTitles = new Set(catalog.map((entry) => entry.title));
  const firstPastExam =
    resumeChecked && !resume && !data.exams.some((exam) => catalogTitles.has(exam.name));
  return (
    <View style={styles.sections}>
      <SectionBack onBack={handleExit} label={t("practice.modes.backToModes")} />
      <View>
        <Text style={local.title} accessibilityRole="header">
          {t("practice.pastExams.title")}
        </Text>
        <Text style={local.completeLine}>
          {t("practice.pastExams.completeBooklets", { count: completeCount })}
        </Text>
      </View>
      {startFailedNotice}
      <ContentArrival signal={arrival} step={0}>
        <TextField
          value={search}
          onChangeText={(value) => {
            setSearch(value);
            setVisible(PAGE_SIZE);
          }}
          placeholder={t("practice.pastExams.searchExamples")}
          icon="magnify"
        />
      </ContentArrival>
      <ContentArrival signal={arrival} step={1} style={{ gap: theme.spacing.md }}>
        {searching ? (
          searchResults.length === 0 ? (
            <EmptyState
              icon="clipboard-text-outline"
              title={t("practice.pastExams.emptyTitle")}
              body={t("practice.pastExams.emptyBody")}
            />
          ) : (
            <>
              <Text style={styles.label}>
                {t("practice.pastExams.searchResults", { count: searchResults.length })}
              </Text>
              {searchResults.slice(0, visible).map((entry) => renderRow(entry, true))}
              {searchResults.length > visible ? (
                <AppButton
                  label={t("ui.showMore")}
                  icon="chevron-down"
                  variant="tonal"
                  onPress={() => setVisible((count) => count + PAGE_SIZE)}
                />
              ) : null}
            </>
          )
        ) : (
          <>
            {firstPastExam ? (
              <EmptyState
                illustration={EMPTY_STATE_ART.firstExam}
                title={t("emptyStates.firstExamTitle")}
                body={t("emptyStates.firstExamBody")}
                actionLabel={t("emptyStates.firstExamAction")}
                actionIcon="play"
                onAction={() => screenScroll?.scrollToField(boardGridRef.current)}
              />
            ) : null}
            {resume && resumeEntry ? (
              <Card
                backgroundColor={theme.colors.primaryContainer}
                accessibilityLabel={continueLabel}
                onPress={() => {
                  void (async () => {
                    if (onResume && (await onResume())) return;
                    {
                      const board =
                        completeBoards.find(
                          (candidate) => candidate.name === resumeEntry.bancaNome,
                        ) ??
                        otherBoards.find((candidate) => candidate.name === resumeEntry.bancaNome);
                      if (board) openBoard(board, board.allComplete ? "entry" : "other");
                    }
                  })();
                }}
              >
                <View style={local.continueCard}>
                  <Text style={local.continueLabel}>
                    {t("practice.pastExams.continueWhereLeft")}
                  </Text>
                  <View style={local.continueRow}>
                    <Text style={local.continueTitle}>{resume.title}</Text>
                    <Text style={local.continueCount}>{continueCount}</Text>
                  </View>
                  <ProgressBar
                    value={resume.total > 0 ? resume.answered / resume.total : 0}
                    accessibilityLabel={t("practice.pastExams.statusContinue", {
                      answered: resume.answered,
                      total: resume.total,
                    })}
                    color={theme.colors.primary}
                  />
                </View>
              </Card>
            ) : null}
            <View
              style={local.sectionRow}
              ref={(node) => {
                boardGridRef.current = node as unknown as MeasurableNode | null;
              }}
            >
              <Text style={styles.heading} accessibilityRole="header">
                {t("practice.pastExams.completeBoards")}
              </Text>
              <Text style={styles.caption}>
                {t("practice.pastExams.boardCount", { count: completeBoards.length })}
              </Text>
            </View>
            <View style={local.grid}>
              {completeBoards.map((board, index) => (
                <View
                  key={board.name}
                  style={local.gridItem}
                  ref={(node) => {
                    if (node) boardCardNodesRef.current.set(board.name, node);
                    else boardCardNodesRef.current.delete(board.name);
                  }}
                >
                  <Card
                    accessibilityLabel={board.name}
                    onPress={() =>
                      openBoard(
                        board,
                        "entry",
                        boardCardNodesRef.current.get(board.name),
                        accents[index % accents.length],
                      )
                    }
                  >
                    <View style={local.boardCard}>
                      <View
                        style={[
                          local.accentBar,
                          { backgroundColor: accents[index % accents.length] },
                        ]}
                        accessibilityElementsHidden
                      />
                      <View style={local.boardTexts}>
                        <Text style={local.boardName}>{board.name}</Text>
                        <Text style={local.boardMeta}>{completeBoardMeta(board.total)}</Text>
                      </View>
                      <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
                    </View>
                  </Card>
                </View>
              ))}
            </View>
            {otherBoards.length > 0 ? (
              <Card
                accessibilityLabel={t("practice.pastExams.otherBoards")}
                onPress={() => {
                  openBoardGenerationRef.current += 1;
                  setScreen({ kind: "other" });
                }}
              >
                <View style={local.boardCard}>
                  <View style={local.boardTexts}>
                    <Text style={local.boardName}>{t("practice.pastExams.otherBoards")}</Text>
                    <Text style={[local.boardMeta, local.boardMetaPartial]}>
                      {t("practice.pastExams.otherBoardsSubtitle", {
                        boards: otherBoards.length,
                      })}
                    </Text>
                  </View>
                  <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
                </View>
              </Card>
            ) : null}
            <Text style={local.hint}>{t("practice.pastExams.tapBoardHint")}</Text>
          </>
        )}
      </ContentArrival>
      {detailsSheet}
    </View>
  );
}
