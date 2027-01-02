/**
 * Responder questão A+C+B — unified answer shell (pilot approved
 * 2026-12-30). A is the shell everywhere, C the teaching feedback
 * inside it, B the long base-text behavior inside the stem card.
 * Same shell, behavior by mode: practice teaches immediately,
 * exam navigates freely and teaches only in review.
 *
 * Intocável: island unchanged, Responder/Próxima/navigation pinned
 * above it (question chrome), glass only on the floating layer
 * (sheets/map), content opaque, answers never before the attempt,
 * annulled without invented key, selection never color-only.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  findNodeHandle,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { isAnnulledQuestion, type Attempt, type Question } from "@study-platform/core";

import { buildDistractorFeedback } from "../../learning-loops/distractor-feedback-logic";
import { commentaryText } from "../../refinement/refinement2a-logic";
import { useReducedMotion } from "../../motion";
import { ANSWER_CHOREOGRAPHY } from "../../session/session-viva-logic";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Chip } from "../chip";
import { GlassSheet } from "../glass-sheet";
import { resolveMinimalistSignature } from "../minimalist-signature-logic";
import { Icon, type IconName } from "../icon";
import { AnswerInput, AnswerKeyView } from "../learning/answer-input";
import { QuestionStemCard } from "../learning/question-stem";
import { Notice, QuestionChips, useLearningStyles } from "../learning/shared";
import { useScreenScroll, type MeasurableNode } from "../screen";
import {
  blankIndexes,
  draftFromAttempt,
  examCells,
  itemFeedback,
  verdictKey,
  youVsCorrect,
  type ConfidenceValue,
} from "./answer-session-logic";

const COUNTER_TEST_ID = "session-counter";
const MINIMALIST_PROGRESS_HAIRLINE_TEST_ID = "minimalist-progress-hairline";
const NAVIGATOR_TEST_ID = "session-navigator";
const CASCADE_TEST_ID = "feedback-cascade";
const PAUSED_TEST_ID = "paused-session";
const SAVE_ERROR_TEST_ID = "save-error-notice";
const FINISH_TEST_ID = "session-finish";
const MAP_FINISH_TEST_ID = "exam-map-finish";
const FLAG_ICON = "flag" as const;
const MAP_MARKER_ICON = "map-marker" as const;
const EXIT_ICON = "exit-to-app" as const;
const PAUSE_ICON = "pause-circle-outline" as const;
const mapCellTestId = (index: number) => `exam-map-cell-${index}`;

/* ------------------------------------------------------------------ */
/* Single session header                                              */
/* ------------------------------------------------------------------ */

export function AnswerSessionHeader({
  title,
  counter,
  progressLabel,
  fraction,
  backLabel,
  onBack,
  mapLabel,
  mapAccessibilityLabel,
  onMap,
  finishAccessibilityLabel,
  onFinish,
  timerLabel,
  timerUrgent = false,
}: {
  title: string;
  counter: string;
  progressLabel: string;
  fraction: number;
  backLabel: string;
  onBack: () => void;
  /** Short visible map pill text. */
  mapLabel?: string | null | undefined;
  /** Full accessibility sentence for the map pill. */
  mapAccessibilityLabel?: string | undefined;
  onMap?: (() => void) | undefined;
  /** Quiet terminal action, separated from frequent navigation
   * (Gabriel, 2026-12-30): flag icon in the header, full
   * sentence for TalkBack, never beside Próxima. */
  finishAccessibilityLabel?: string | undefined;
  onFinish?: (() => void) | undefined;
  timerLabel?: string | null | undefined;
  timerUrgent?: boolean;
}) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Minimalist signature scene 5: session progress is a
  // 2dp hairline (ink on divider), not a capsule bar.
  const minimalistSignature = resolveMinimalistSignature({
    themeId: theme.id,
    reducedMotion,
    lowEnd,
  });
  const clamped = Math.max(0, Math.min(1, fraction));
  return (
    <View style={headerStyles.wrap}>
      <View style={headerStyles.row}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          hitSlop={8}
          style={headerStyles.back}
        >
          <Icon name="chevron-left" size={26} color={theme.colors.onSurface} />
        </Pressable>
        <Text
          style={[headerStyles.title, { color: theme.colors.onSurface }]}
          accessibilityRole="header"
          numberOfLines={1}
        >
          {title}
        </Text>
        {timerLabel ? (
          <Text
            style={[
              headerStyles.timer,
              { color: timerUrgent ? theme.colors.error : theme.colors.warning },
            ]}
          >
            {timerLabel}
          </Text>
        ) : null}
        <Text
          testID={COUNTER_TEST_ID}
          style={[headerStyles.counter, { color: theme.colors.onSurfaceMuted }]}
        >
          {counter}
        </Text>
        {onFinish ? (
          <Pressable
            testID={FINISH_TEST_ID}
            onPress={onFinish}
            accessibilityRole="button"
            accessibilityLabel={finishAccessibilityLabel}
            hitSlop={4}
            style={[
              headerStyles.finish,
              {
                backgroundColor: theme.colors.surfaceContainerHigh,
                borderColor: theme.colors.outlineVariant,
              },
            ]}
          >
            <Icon name="flag-checkered" size={20} color={theme.colors.onSurfaceMuted} />
          </Pressable>
        ) : null}
        {mapLabel && onMap ? (
          <Pressable
            testID={NAVIGATOR_TEST_ID}
            onPress={onMap}
            accessibilityRole="button"
            accessibilityLabel={mapAccessibilityLabel ?? mapLabel}
            hitSlop={4}
            style={[
              headerStyles.map,
              {
                backgroundColor: theme.colors.surfaceContainerHigh,
                borderColor: theme.colors.outlineVariant,
              },
            ]}
          >
            <Icon name="format-list-numbered" size={18} color={theme.colors.onSurface} />
            <Text style={[headerStyles.mapLabel, { color: theme.colors.onSurface }]}>
              {mapLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View
        testID={minimalistSignature.active ? MINIMALIST_PROGRESS_HAIRLINE_TEST_ID : undefined}
        style={[
          headerStyles.track,
          minimalistSignature.active
            ? {
                height: minimalistSignature.progressHairlineHeightDp,
                borderRadius: 0,
                backgroundColor: theme.colors.divider,
              }
            : { backgroundColor: theme.colors.surfaceContainerHigh },
        ]}
        accessibilityRole="progressbar"
        accessibilityLabel={progressLabel}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      >
        <View
          style={[
            headerStyles.fill,
            minimalistSignature.active ? { borderRadius: 0 } : null,
            {
              width: `${Math.round(clamped * 100)}%`,
              backgroundColor: minimalistSignature.active
                ? theme.colors.onSurface
                : theme.colors.primary,
            },
          ]}
        />
      </View>
    </View>
  );
}

const headerStyles = StyleSheet.create({
  wrap: { gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  back: { width: 36, minHeight: 48, alignItems: "flex-start", justifyContent: "center" },
  title: { flex: 1, minWidth: 0, fontSize: 18, fontWeight: "700" },
  timer: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  counter: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  map: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  mapLabel: { fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] },
  finish: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
  },
  track: { height: 8, borderRadius: 999, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
});

/* ------------------------------------------------------------------ */
/* Feedback cascade (C)                                               */
/* ------------------------------------------------------------------ */

export interface FeedbackAction {
  label: string;
  icon: IconName;
  onPress: () => void;
}

/**
 * Post-attempt teaching cascade: verdict with confidence context,
 * você marcou × correta, why the distractor attracts (only when a
 * named trap is honestly classifiable — never invented), then the
 * caller's explanation/diagram/tutor as children, then named
 * study actions. Collapsible; Próxima stays pinned by the caller.
 * On mount it scrolls into view and takes TalkBack focus.
 */
export function FeedbackCascade({
  question,
  attempt,
  confidence,
  conceptLabel,
  actions,
  children,
  focusOnMount = true,
}: {
  question: Question;
  attempt: Attempt;
  confidence?: ConfidenceValue;
  /** Deterministic fallback concept (subject · topic), no AI. */
  conceptLabel?: string | null | undefined;
  actions?: FeedbackAction[] | undefined;
  children?: ReactNode;
  focusOnMount?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = useLearningStyles();
  const [resolutionOpen, setResolutionOpen] = useState(false);
  const screenScroll = useScreenScroll();
  const rootRef = useRef<MeasurableNode | null>(null);

  useEffect(() => {
    if (!focusOnMount) return;
    const timer = setTimeout(() => {
      screenScroll?.scrollToField(rootRef.current as unknown as MeasurableNode | null);
      try {
        const handle = rootRef.current
          ? findNodeHandle(rootRef.current as unknown as Parameters<typeof findNodeHandle>[0])
          : null;
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      } catch {
        // Focus is an enhancement; never break feedback for it.
      }
    }, 80);
    return () => clearTimeout(timer);
    // Once per attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt.id]);

  const verdict = verdictKey({
    isCorrect: attempt.isCorrect,
    score: attempt.score,
    confidence: confidence ?? attempt.confidence ?? null,
  });
  const versus = youVsCorrect(question, attempt, {
    trueLabel: t("practice.trueLabel"),
    falseLabel: t("practice.falseLabel"),
  });
  // Why the distractor attracts: only a named, non-generic trap.
  // No source → the cascade degrades honestly (verdict + você ×
  // correta + existing explanation), never invents a diagnosis.
  const why = useMemo(() => {
    if (attempt.isCorrect !== false) return null;
    const choice =
      question.type === "multiple_choice" && attempt.answer.type === "multiple_choice"
        ? { type: "multiple_choice" as const, selectedIndex: attempt.answer.selectedIndex }
        : question.type === "true_false" && attempt.answer.type === "true_false"
          ? { type: "true_false" as const, value: attempt.answer.value }
          : null;
    if (!choice || (question.type !== "multiple_choice" && question.type !== "true_false")) {
      return null;
    }
    try {
      const feedback = buildDistractorFeedback(question, choice);
      if (!feedback || feedback.trap.type === "generic" || feedback.trap.confidence === "low") {
        return null;
      }
      return feedback.messages.slice(0, 2);
    } catch {
      return null;
    }
  }, [attempt, question]);
  const items = itemFeedback(question, draftFromAttempt(question, attempt));

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.actions}
      testID={CASCADE_TEST_ID}
    >
      {verdict ? (
        <Notice
          tone={attempt.isCorrect ? "success" : "warning"}
          icon={attempt.isCorrect ? "check-circle" : "alert-circle-outline"}
          text={t(verdict)}
          origin="action"
          feedbackSignal={
            attempt.isCorrect ? "correct" : attempt.isCorrect === false ? "wrong" : null
          }
        />
      ) : null}
      {versus ? (
        <Text
          style={[cascadeStyles.versus, { color: theme.colors.onSurface }]}
          accessibilityRole="text"
        >
          {versus.marked
            ? t("answerSessionUi.youMarked", { marked: versus.marked, correct: versus.correct })
            : t("answerSessionUi.correctIs", { correct: versus.correct })}
        </Text>
      ) : null}
      {items ? (
        <View style={cascadeStyles.itemRow}>
          {items.items.map((ok, index) => (
            <Chip
              key={index}
              label={[
                index + 1,
                t(
                  items.kind === "matching"
                    ? ok
                      ? "answerSessionUi.matchingItemCorrect"
                      : "answerSessionUi.matchingItemWrong"
                    : ok
                      ? "answerSessionUi.blankItemCorrect"
                      : "answerSessionUi.blankItemWrong",
                ),
              ].join(" · ")}
              icon={ok ? "check" : "close"}
              tone={ok ? "success" : "warning"}
              selected={ok}
            />
          ))}
        </View>
      ) : null}
      {why ? (
        <View style={styles.subCard}>
          <Text style={[cascadeStyles.whyTitle, { color: theme.colors.onSurface }]}>
            {t("answerSessionUi.whyAttracts")}
          </Text>
          {why.map((message) => (
            <Text key={message.key} style={styles.body}>
              {t(message.key, {
                ...message.params,
                choice:
                  attempt.answer.type === "true_false"
                    ? attempt.answer.value
                      ? t("practice.trueLabel")
                      : t("practice.falseLabel")
                    : "",
              })}
            </Text>
          ))}
        </View>
      ) : null}
      {conceptLabel ? (
        <Notice
          origin="static"
          tone="primary"
          icon="book-open-variant"
          text={t("answerSessionUi.conceptReview", { concept: conceptLabel })}
        />
      ) : null}
      {!why && commentaryText(question) === null ? (
        <Notice
          origin="static"
          tone="primary"
          icon="information-outline"
          text={t("answerSessionUi.noExplanationYet")}
        />
      ) : null}
      {children ? (
        <AppButton
          label={t(
            resolutionOpen ? "answerSessionUi.hideResolution" : "answerSessionUi.showResolution",
          )}
          icon="chevron-down"
          expanded={resolutionOpen}
          variant="tonal"
          onPress={() => setResolutionOpen((value) => !value)}
        />
      ) : null}
      {resolutionOpen ? <ResolutionReveal>{children}</ResolutionReveal> : null}
      {actions && actions.length > 0 ? (
        <View style={cascadeStyles.actionRow}>
          {actions.map((action) => (
            <AppButton
              key={action.label}
              label={action.label}
              icon={action.icon}
              compact
              variant="tonal"
              onPress={action.onPress}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Pilot P4 step-by-step reveal: the short explanation is already
 * visible above; tapping "Ver passo a passo" reveals the full
 * resolution by fade + a small rise (theme curve voice: Liquid
 * Glass sheet, decelerate elsewhere). Reduced motion is a pure
 * 80ms crossfade — no rise, no animated expansion. Layout is
 * instant (transform/opacity only, native driver), so a tall
 * resolution never janks a JS-driver height animation and
 * Próxima stays tappable from frame zero.
 */
function ResolutionReveal({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const styles = useLearningStyles();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const curve = theme.id.startsWith("liquid-glass")
      ? theme.motion.curve.sheet
      : theme.motion.curve.decelerate;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: reducedMotion ? 80 : lowEnd ? 160 : ANSWER_CHOREOGRAPHY.resolutionRevealMs,
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // Reveal runs once on mount (the tap); tokens don't replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress]);
  return (
    <Animated.View
      style={[
        styles.actions,
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [
                  reducedMotion || lowEnd ? 0 : ANSWER_CHOREOGRAPHY.resolutionRiseDp,
                  0,
                ],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const cascadeStyles = StyleSheet.create({
  versus: { fontSize: 15, fontWeight: "800" },
  whyTitle: { fontSize: 14, fontWeight: "800" },
  itemRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});

/* ------------------------------------------------------------------ */
/* Exam map / finish / exit / pause / save error                      */
/* ------------------------------------------------------------------ */

export function ExamMapSheet({
  visible,
  total,
  currentIndex,
  answeredIndexes,
  markedIndexes,
  annulledIndexes,
  displayNumbers,
  onSelect,
  onFinish,
  onClose,
}: {
  visible: boolean;
  total: number;
  currentIndex: number;
  answeredIndexes: ReadonlySet<number>;
  markedIndexes?: ReadonlySet<number> | undefined;
  annulledIndexes?: ReadonlySet<number> | undefined;
  displayNumbers?: readonly (string | number)[] | undefined;
  onSelect: (index: number) => void;
  /** Quiet finish entry inside the map (separated from the
   * frequent Anterior/Próxima footer). Caller closes the map
   * and opens the finish sheet naming blanks. */
  onFinish?: (() => void) | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [pendingOnly, setPendingOnly] = useState(false);
  const blanks = blankIndexes({ total, answeredIndexes, annulledIndexes });
  const cells = examCells({
    total,
    currentIndex,
    answeredIndexes,
    markedIndexes,
    annulledIndexes,
    displayNumbers,
    pendingOnly,
  });
  const stateKey = {
    current: "answerSessionUi.stateCurrent",
    answered: "answerSessionUi.stateAnswered",
    blank: "answerSessionUi.stateBlank",
    marked: "answerSessionUi.stateMarked",
    annulled: "answerSessionUi.stateAnnulled",
  } as const;
  return (
    <GlassSheet visible={visible} onClose={onClose} closeLabel={t("ui.close")}>
      <View style={{ gap: theme.spacing.sm }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {t("answerSessionUi.mapTitle")}
        </Text>
        <View style={mapStyles.legend}>
          <Chip label={t("answerSessionUi.mapLegendAnswered")} icon="check" tone="success" />
          <Chip label={t("answerSessionUi.mapLegendBlank")} icon="circle-outline" />
          <Chip label={t("answerSessionUi.mapLegendMarked")} icon={FLAG_ICON} tone="warning" />
          <Chip
            label={t("answerSessionUi.mapLegendCurrent")}
            icon={MAP_MARKER_ICON}
            tone="primary"
          />
        </View>
        <Chip
          label={t("answerSessionUi.pendingFilter", { count: blanks.length })}
          icon="filter-variant"
          selected={pendingOnly}
          onPress={() => setPendingOnly((value) => !value)}
        />
        <ScrollView style={mapStyles.scroll}>
          <View style={mapStyles.grid}>
            {cells.map((cell) => (
              <Pressable
                key={cell.index}
                testID={mapCellTestId(cell.index)}
                onPress={() => onSelect(cell.index)}
                accessibilityRole="button"
                accessibilityState={{ selected: cell.current }}
                accessibilityLabel={t("answerSessionUi.mapCell", {
                  number: cell.display,
                  state: t(stateKey[cell.state]),
                })}
                style={[
                  mapStyles.cell,
                  {
                    backgroundColor: cell.current
                      ? theme.colors.primary
                      : cell.annulled
                        ? theme.colors.surfaceContainerHighest
                        : cell.answered
                          ? theme.colors.successContainer
                          : theme.colors.surfaceContainerHigh,
                    borderColor: cell.marked
                      ? theme.colors.warning
                      : cell.current
                        ? theme.colors.primary
                        : theme.colors.outlineVariant,
                    borderWidth: cell.marked || cell.current ? 2.5 : 1.5,
                  },
                ]}
              >
                <Text
                  style={[
                    mapStyles.cellLabel,
                    {
                      color: cell.current ? theme.colors.onFilledButton : theme.colors.onSurface,
                    },
                  ]}
                >
                  {cell.display}
                </Text>
                {cell.marked ? (
                  <Icon
                    name={FLAG_ICON}
                    size={12}
                    color={cell.current ? theme.colors.onFilledButton : theme.colors.warning}
                  />
                ) : cell.answered ? (
                  <Icon name="check" size={12} color={theme.colors.onSuccessContainer} />
                ) : null}
              </Pressable>
            ))}
          </View>
        </ScrollView>
        {onFinish ? (
          <AppButton
            testID={MAP_FINISH_TEST_ID}
            label={t("answerSessionUi.finish")}
            icon="flag-checkered"
            variant="ghost"
            onPress={onFinish}
          />
        ) : null}
      </View>
    </GlassSheet>
  );
}

const mapStyles = StyleSheet.create({
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  scroll: { maxHeight: 420 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 4 },
  cell: {
    width: 52,
    minHeight: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  cellLabel: { fontSize: 15, fontWeight: "800", fontVariant: ["tabular-nums"] },
});

export function FinishExamSheet({
  visible,
  blankDisplayNumbers,
  busy = false,
  onViewBlanks,
  onFinish,
  onClose,
}: {
  visible: boolean;
  /** Display numbers of blank questions, already formatted. */
  blankDisplayNumbers: string[];
  busy?: boolean;
  onViewBlanks: () => void;
  onFinish: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  return (
    <GlassSheet visible={visible} onClose={onClose} closeLabel={t("ui.close")}>
      <View style={styles.actions}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {t("answerSessionUi.finishTitle")}
        </Text>
        <Text style={styles.body}>
          {blankDisplayNumbers.length > 0
            ? t("answerSessionUi.finishBlanks", {
                count: blankDisplayNumbers.length,
                numbers: blankDisplayNumbers.join(", "),
              })
            : t("answerSessionUi.finishNoBlanks")}
        </Text>
        {blankDisplayNumbers.length > 0 ? (
          <AppButton
            label={t("answerSessionUi.viewBlanksFirst")}
            icon="format-list-numbered"
            variant="primary"
            onPress={onViewBlanks}
          />
        ) : null}
        <AppButton
          label={t(
            blankDisplayNumbers.length > 0
              ? "answerSessionUi.finishAnyway"
              : "answerSessionUi.finish",
          )}
          icon="flag-checkered"
          variant={blankDisplayNumbers.length > 0 ? "tonal" : "primary"}
          busy={busy}
          onPress={onFinish}
        />
        <AppButton
          label={t("answerSessionUi.keepGoing")}
          icon="pencil"
          variant="ghost"
          onPress={onClose}
        />
      </View>
    </GlassSheet>
  );
}

export function ExitSessionSheet({
  visible,
  title,
  body,
  stayLabel,
  leaveLabel,
  onStay,
  onLeave,
}: {
  visible: boolean;
  title: string;
  body: string;
  stayLabel: string;
  leaveLabel: string;
  onStay: () => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  return (
    <GlassSheet visible={visible} onClose={onStay} closeLabel={t("ui.close")}>
      <View style={styles.actions}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {title}
        </Text>
        <Text style={styles.body}>{body}</Text>
        <AppButton label={stayLabel} icon="play" variant="primary" onPress={onStay} />
        <AppButton label={leaveLabel} icon={EXIT_ICON} variant="tonal" onPress={onLeave} />
      </View>
    </GlassSheet>
  );
}

/** Paused exam: question hidden, remaining time persisted by caller. */
export function PausedSessionView({
  onResume,
  onLeave,
  remainingPersisted = false,
}: {
  onResume: () => void;
  onLeave?: (() => void) | undefined;
  /** True only where remaining time truly persists (Praticar). */
  remainingPersisted?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  return (
    <View style={styles.actions} testID={PAUSED_TEST_ID}>
      <Notice
        tone="warning"
        icon={PAUSE_ICON}
        text={[
          t("answerSessionUi.pauseTitle"),
          t(remainingPersisted ? "answerSessionUi.pauseBodySaved" : "answerSessionUi.pauseBody"),
        ].join(". ")}
        origin="action"
      />
      <AppButton
        label={t("answerSessionUi.resume")}
        icon="play"
        variant="primary"
        onPress={onResume}
      />
      {onLeave ? (
        <AppButton
          label={t("answerSessionUi.pauseAndLeave")}
          icon={EXIT_ICON}
          variant="tonal"
          onPress={onLeave}
        />
      ) : null}
    </View>
  );
}

/** Save failure inline with retry — never a native Alert. */
export function SaveErrorNotice({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <Notice
      tone="error"
      icon="alert-circle"
      text={t("answerSessionUi.saveFailed")}
      origin="action"
      actionLabel={t("answerSessionUi.retry")}
      onAction={onRetry}
      testID={SAVE_ERROR_TEST_ID}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Review (teaching layer returns, stem + alternatives inherited)     */
/* ------------------------------------------------------------------ */

export function ReviewQuestionCard({
  question,
  attempt,
  subjectName,
  topicName,
  extra,
  children,
}: {
  question: Question;
  attempt: Attempt | null;
  subjectName?: string | null | undefined;
  topicName?: string | null | undefined;
  extra?: string | null | undefined;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const draft = draftFromAttempt(question, attempt);
  return (
    <View style={styles.actions}>
      <QuestionStemCard
        prompt={question.prompt}
        meta={
          <QuestionChips
            question={question}
            subject={subjectName}
            topic={topicName}
            extra={extra}
          />
        }
      />
      <AnswerInput
        question={question}
        draft={draft}
        disabled
        feedback={
          attempt && !isAnnulledQuestion(question)
            ? { isCorrect: attempt.isCorrect, signalKey: attempt.id }
            : null
        }
        onChange={() => undefined}
      />
      {isAnnulledQuestion(question) ? (
        <Notice
          origin="static"
          tone="warning"
          icon="alert-circle-outline"
          text={t("answerSessionUi.annulledReview")}
        />
      ) : attempt ? (
        <FeedbackCascade
          question={question}
          attempt={attempt}
          conceptLabel={[subjectName, topicName].filter(Boolean).join(" · ") || null}
          focusOnMount={false}
        >
          <AnswerKeyView question={question} subjectName={subjectName} />
          {children}
        </FeedbackCascade>
      ) : (
        <Notice
          origin="static"
          tone="warning"
          icon="alert-circle"
          text={t("answerSessionUi.unanswered")}
        />
      )}
      {!attempt || isAnnulledQuestion(question) ? (
        <>
          <AnswerKeyView question={question} subjectName={subjectName} />
          {children}
        </>
      ) : null}
    </View>
  );
}
