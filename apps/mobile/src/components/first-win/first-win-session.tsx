/**
 * "Primeira vitória" B · Vitória em uma tela (pilot approved by
 * Gabriel, 2026-12-29): same order as before — offline concept,
 * 3 easy warm-up questions, victory — radically compact.
 *
 * - Concept-hero: one vivid gradient card (title, short concept,
 *   worked example fused inside), the trap as one quiet line
 *   below, a compact "a seguir" tile, Explorar quiet at the top
 *   and the CTA pinned in the fixed bar above the island.
 * - Questions: only "1 de 3" + 3 dots (no duplicated bar, no
 *   invented fraction), tonal alternatives, Responder pinned
 *   above the island (disabled until a choice), answer and
 *   explanation only after the attempt, optional similar
 *   reserve question after a miss.
 * - Victory in one screen, no scroll: trophy hero with the
 *   score and the 7 week dots fused inside, tomorrow's already
 *   decided lesson as a tile, Manhã/Noite segmented intention
 *   with the exact reminder preview updating on switch, and a
 *   fixed Explorar / Ativar lembrete bar. Density defense for
 *   small screens / large fonts (`victoryDensity`): the
 *   tomorrow tile shrinks first, then the preview collapses to
 *   one line — the fixed bar never leaves.
 *
 * Motor untouched: arming/seeding/calibration/tomorrow/intention
 * presets/reminder scheduling are the existing services; the
 * segments map onto the wake (7h30) and after-dinner (19h30)
 * presets. Permission is requested solely from the activate
 * tap, after the exact preview. Skip/explore is always visible;
 * Android back unwinds one level (questions -> concept ->
 * leave, armed state kept for resume). Preview mode (Settings
 * replay) saves nothing: no attempts, no state writes, no
 * seeding, no permission request.
 *
 * The fixed bar rides the Screen shell's pinned footer slot
 * (focus-owned via useOwnedQuestionChrome, pathname-scoped to
 * /first-win), so it sits exactly where Praticar's Responder
 * sits and never leaks to another tab. The route is a stack
 * over the tabs, so the island itself does not render here;
 * the bar keeps the island-clearing position regardless.
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Question } from "@study-platform/core";

import {
  FIRST_WIN_SEGMENTS,
  intentionForSegment,
  questionDots,
  segmentForIntention,
  victoryDensity,
  weekDots,
  type FirstWinSegmentId,
  type QuestionDotState,
} from "../../first-win/first-win-b-logic";
import {
  calibrationFor,
  firstWeekArc,
  packForTrack,
  starterPackById,
  type FirstWinIntentionId,
  type FirstWinState,
  type FirstWinStep,
  type StarterPack,
} from "../../first-win/first-win-logic";
import {
  activateFirstWinReminder,
  chooseFirstWinIntention,
  ensureFirstWinSeeded,
  loadFirstWinQuestions,
  reminderPlanFor,
  todayKey,
  updateFirstWin,
} from "../../first-win/first-win-service";
import { claimCelebrationOnce } from "../../celebration-logic";
import { Entrance, FeedbackPulse, useReducedMotion } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { publicQuestionView } from "../../practice/practice-logic";
import { loadOnboardingState } from "../../refinement/refinement2c-service";
import { solveQuestion } from "../../services/learning-service";
import { richTextPlain } from "../../services/rich-text-logic";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { Icon } from "../icon";
import { Notice, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { Screen } from "../screen";
import { SectionSkeleton } from "../skeleton";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { FirstWinOption } from "./first-win-option";

/**
 * Pilot C B: the victory day-close plays once per app session for
 * a given win; revisiting the victory screen renders the static
 * trophy seal/text instead of replaying the gesture.
 */
const firstWinCelebrationClaims = new Set<string>();

interface AnswerResult {
  correct: boolean;
  explanation: string | null;
  correctIndex: number | null;
}

function previewQuestions(pack: StarterPack, locale: "pt-BR" | "en-US"): Question[] {
  return pack.questions.map(
    (starter, index) =>
      ({
        id: `preview-${pack.id}-${index}`,
        subjectId: pack.catalogSubjectId,
        topicId: pack.catalogModuleId,
        type: "multiple_choice",
        prompt: starter.prompt[locale],
        explanation: starter.explanation[locale],
        difficulty: "easy",
        payload: { options: starter.options[locale], correctIndex: starter.correctIndex },
      }) as Question,
  );
}

/** Quiet Explorar at the top of concept/questions (pilot B):
 * always visible, never behind a scroll, >=48dp target. */
function ExploreLink({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  return (
    <Pressable
      testID={["first-win", "explore"].join("-")}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={4}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        paddingHorizontal: theme.spacing.sm,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text
        style={{
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.body,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
      <Icon name="chevron-right" size={18} color={theme.colors.onSurfaceMuted} />
    </Pressable>
  );
}

/** The 3 warm-up dots beside "1 de 3" (decorative; the text and
 * its accessibility label carry the progress). */
function QuestionDots({ states }: { states: QuestionDotState[] }) {
  const theme = useTheme();
  return (
    <View
      style={{ flexDirection: "row", gap: 6, alignItems: "center" }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {states.map((state, index) => (
        <View
          key={index}
          style={{
            width: state === "current" ? 14 : 12,
            height: state === "current" ? 14 : 12,
            borderRadius: theme.shape.full,
            borderWidth: state === "current" ? 2 : 0,
            borderColor: theme.colors.primary,
            backgroundColor:
              state === "correct"
                ? theme.colors.success
                : state === "missed"
                  ? theme.colors.warning
                  : state === "current"
                    ? "transparent"
                    : theme.colors.surfaceVariant,
          }}
        />
      ))}
    </View>
  );
}

/**
 * Manhã/Noite segmented intention (pilot B). Unlike the shared
 * Segmented, "nothing chosen yet" is a real state: the reminder
 * only appears after the student picks a moment, so no segment
 * may look pre-chosen. The thumb slides on switch (pilot beat);
 * reduced motion settles it instantly. Each segment is a >=48dp
 * radio with the full spoken label (moment + exact time).
 */
function IntentionSegmented({
  value,
  labels,
  accessibilityLabel,
  onChange,
}: {
  value: FirstWinSegmentId | null;
  labels: Record<FirstWinSegmentId, { visible: string; spoken: string }>;
  accessibilityLabel: string;
  onChange: (segment: FirstWinSegmentId) => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = value === "night" ? 1 : 0;
  const position = useRef(new Animated.Value(index)).current;
  const settled = useRef(value !== null);
  useEffect(() => {
    if (value === null) return;
    if (!settled.current || reduced) {
      position.setValue(index);
      settled.current = true;
      return;
    }
    const animation = Animated.timing(position, {
      toValue: index,
      duration: 220,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [value, index, position, reduced]);

  const padding = 4;
  const gap = 4;
  const segmentWidth = width > 0 ? (width - padding * 2 - gap) / 2 : 0;
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      onLayout={onLayout}
      style={{
        flexDirection: "row",
        gap,
        padding,
        borderRadius: theme.shape.full,
        backgroundColor: theme.colors.surfaceContainerLow,
        borderWidth: theme.effects.cardBorderWidth,
        borderColor: theme.colors.outlineVariant,
      }}
    >
      {value !== null && segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: padding,
            bottom: padding,
            left: padding,
            width: segmentWidth,
            borderRadius: theme.shape.full,
            backgroundColor: theme.colors.filledButton,
            transform: [
              {
                translateX: position.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, segmentWidth + gap],
                }),
              },
            ],
          }}
        />
      ) : null}
      {FIRST_WIN_SEGMENTS.map((segment) => {
        const selected = value === segment.id;
        const fg = selected ? theme.colors.onFilledButton : theme.colors.onSurfaceMuted;
        return (
          <Pressable
            key={segment.id}
            testID={["first-win", "segment", segment.id].join("-")}
            onPress={() => onChange(segment.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={labels[segment.id].spoken}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: theme.spacing.xs,
              paddingHorizontal: theme.spacing.sm,
              borderRadius: theme.shape.full,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Icon
              name={segment.id === "morning" ? "weather-sunny" : "moon-waning-crescent"}
              size={20}
              color={fg}
            />
            <Text
              numberOfLines={1}
              style={{
                color: fg,
                fontSize: typography.body,
                fontWeight: selected ? "800" : "600",
                flexShrink: 1,
              }}
            >
              {labels[segment.id].visible}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function FirstWinSession({ preview }: { preview: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const [loaded, setLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [fw, setFw] = useState<FirstWinState | null>(null);
  const [pack, setPack] = useState<StarterPack | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [step, setStep] = useState<FirstWinStep>("concept");
  const [qIndex, setQIndex] = useState(0);
  const [reserveMode, setReserveMode] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [needsSelection, setNeedsSelection] = useState(false);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [answered, setAnswered] = useState<boolean[]>([]);
  const [reserveAnswered, setReserveAnswered] = useState<boolean[]>([]);
  const [intention, setIntention] = useState<FirstWinIntentionId | null>(null);
  const [reminderStatus, setReminderStatus] = useState<"idle" | "activated" | "denied">("idle");
  const [busy, setBusy] = useState(false);
  const questionStartedAt = useRef(Date.now());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (preview) {
        const onboarding = await loadOnboardingState().catch(() => null);
        const trackId = onboarding?.firstWin?.trackId ?? onboarding?.trackId ?? "enem";
        const previewPack = packForTrack(trackId) ?? starterPackById("mat-operacoes");
        if (cancelled || !previewPack) return;
        setPack(previewPack);
        setQuestions(previewQuestions(previewPack, locale));
        setLoaded(true);
        return;
      }
      const state = await ensureFirstWinSeeded(locale).catch(() => null);
      if (cancelled) return;
      if (!state || state.status === "skipped") {
        setLoaded(true);
        return;
      }
      const seeded = await loadFirstWinQuestions(state).catch(() => []);
      if (cancelled) return;
      setFw(state);
      setPack(starterPackById(state.packId));
      setQuestions(seeded);
      setAnswered(state.answered);
      setReserveAnswered(state.reserveAnswered);
      setIntention(state.intentionId);
      if (state.reminder) setReminderStatus("activated");
      if (state.status === "won" || state.answered.length >= 3) setStep("victory");
      else if (state.step === "questions" || state.answered.length > 0) {
        setStep("questions");
        setQIndex(Math.min(state.answered.length, 2));
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [preview, locale, loadAttempt]);

  const leave = () => {
    if (preview && router.canGoBack()) router.back();
    else router.replace("/");
  };

  const skip = async () => {
    if (!preview && fw && fw.status !== "won") {
      await updateFirstWin({ status: "skipped" }, "skipped").catch(() => undefined);
    }
    leave();
  };

  // Back unwinds exactly one level; leaving from the concept keeps
  // the armed state, so Home's hero CTA resumes the session.
  useBackHandler(BACK_PRIORITY.session, () => {
    if (step === "victory") {
      leave();
      return true;
    }
    if (step === "questions") {
      if (reserveMode) {
        setReserveMode(false);
        setResult(null);
        setSelected(null);
      } else {
        setStep("concept");
        setResult(null);
        setSelected(null);
      }
      return true;
    }
    leave();
    return true;
  });

  const density = victoryDensity({ windowHeight, fontScale });
  const local = StyleSheet.create({
    reading: {
      color: theme.colors.onSurface,
      fontSize: typography.questionStem,
      lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    quiet: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
    },
    topRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
      minHeight: 48,
    },
    progressText: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      fontWeight: "800",
      fontVariant: ["tabular-nums"],
    },
    eyebrow: {
      color: theme.colors.primary,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    tile: {
      backgroundColor: theme.colors.surfaceContainerLow,
      borderRadius: theme.shape.card,
      borderCurve: theme.effects.cornerCurve,
      borderWidth: theme.effects.cardBorderWidth,
      borderColor: theme.colors.outlineVariant,
      padding: theme.spacing.md,
      gap: theme.spacing.xs,
    },
    tileTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    heroContent: {
      padding: density === "tight" ? theme.spacing.md : theme.spacing.lg,
      gap: theme.spacing.sm,
    },
    heroEyebrow: {
      alignSelf: "flex-start",
      backgroundColor: theme.colors.badgeSurface,
      borderRadius: theme.shape.chip,
      paddingHorizontal: 12,
      paddingVertical: 5,
      overflow: "hidden",
    },
    heroEyebrowText: {
      color: theme.colors.onBadgeSurface,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    heroTitle: {
      color: theme.areas.study.onContainer,
      fontSize: typography.title,
      lineHeight: typography.title * 1.15,
      fontWeight: "800",
    },
    heroBody: {
      color: theme.areas.study.onContainer,
      fontSize: typography.body,
      lineHeight: typography.body * typography.readingLineHeightMultiplier,
    },
    heroExample: {
      backgroundColor: theme.colors.ctaSurface,
      borderRadius: theme.shape.medium,
      padding: theme.spacing.md,
    },
    heroExampleText: {
      color: theme.colors.onCtaSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    trapRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.xs,
    },
    victoryTitle: {
      color: theme.areas.practice.onContainer,
      fontSize: typography.title,
      lineHeight: typography.title * 1.15,
      fontWeight: "800",
    },
    victoryScore: {
      color: theme.areas.practice.onContainer,
      fontSize: typography.body,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },
    weekRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
    },
    weekLabel: {
      color: theme.areas.practice.onContainerMuted,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    weekDots: { flexDirection: "row", gap: 6, flexShrink: 1 },
    weekDot: {
      width: 28,
      height: 28,
      borderRadius: theme.shape.full,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: theme.areas.practice.onContainerMuted,
    },
    weekDotDone: {
      backgroundColor: theme.areas.practice.onContainer,
      borderColor: theme.areas.practice.onContainer,
    },
    weekDotText: {
      color: theme.areas.practice.onContainerMuted,
      fontSize: typography.caption,
      fontWeight: "800",
    },
    weekDotTextDone: { color: theme.areas.practice.container },
    intentionTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      fontWeight: "800",
    },
    previewRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
    },
    previewTexts: { flex: 1, minWidth: 0, gap: 2 },
    reminderTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      fontWeight: "800",
    },
  });

  const subjectName = pack ? pack.subjectName[locale] : "";
  const currentQuestion = questions[reserveMode ? 3 + qIndex : qIndex] ?? null;
  const calibration = calibrationFor(answered);
  const arc = fw
    ? firstWeekArc({
        chosenDateKey: fw.chosenDateKey,
        todayKey: todayKey(),
        won: fw.status === "won" || step === "victory",
        flashcardsReviewed: false,
      })
    : null;
  const dayOfSeven = arc?.dayOfSeven ?? 1;
  const correctCount = answered.filter(Boolean).length;
  const unavailable = loaded && (!pack || (!preview && !fw));

  const startQuestions = async () => {
    setStep("questions");
    setQIndex(Math.min(answered.length, 2));
    setResult(null);
    setSelected(null);
    questionStartedAt.current = Date.now();
    if (!preview) {
      await updateFirstWin({ status: "in-progress", step: "questions" }, "concept-done").catch(
        () => undefined,
      );
    }
  };

  const answer = async () => {
    // Incomplete state is explainable, never a mute disabled pill
    // (Responder A+C+B state inheritance; geometry unchanged).
    if (currentQuestion && selected === null && !result && !busy) {
      setNeedsSelection(true);
      return;
    }
    if (!currentQuestion || selected === null || result || busy) return;
    setNeedsSelection(false);
    setBusy(true);
    try {
      let correct: boolean;
      if (preview) {
        correct =
          currentQuestion.type === "multiple_choice" &&
          selected === currentQuestion.payload.correctIndex;
      } else {
        const attempt = await solveQuestion(
          currentQuestion,
          { type: "multiple_choice", selectedIndex: selected },
          Date.now() - questionStartedAt.current,
          { context: "practice" },
        );
        correct = attempt.isCorrect === true;
      }
      const nextAnswered = reserveMode ? answered : [...answered, correct];
      const nextReserve = reserveMode ? [...reserveAnswered, correct] : reserveAnswered;
      setAnswered(nextAnswered);
      setReserveAnswered(nextReserve);
      setResult({
        correct,
        explanation: currentQuestion.explanation,
        correctIndex:
          currentQuestion.type === "multiple_choice" ? currentQuestion.payload.correctIndex : null,
      });
      if (!preview) {
        await updateFirstWin(
          {
            status: "in-progress",
            step: "questions",
            answered: nextAnswered,
            reserveAnswered: nextReserve,
          },
          "first-action",
        ).catch(() => undefined);
      }
    } catch {
      // A failed attempt write keeps the question answerable.
    } finally {
      setBusy(false);
    }
  };

  const advance = async () => {
    setResult(null);
    setSelected(null);
    setReserveMode(false);
    questionStartedAt.current = Date.now();
    if (qIndex >= 2) {
      setStep("victory");
      if (!preview) {
        const next = await updateFirstWin(
          { status: "won", step: "victory", wonAt: new Date().toISOString() },
          "won",
        ).catch(() => null);
        if (next) setFw(next);
      }
      return;
    }
    setQIndex(qIndex + 1);
  };

  const trySimilar = () => {
    setReserveMode(true);
    setResult(null);
    setSelected(null);
    questionStartedAt.current = Date.now();
  };

  const pickSegment = async (segmentId: FirstWinSegmentId) => {
    const next = intentionForSegment(segmentId);
    setIntention(next);
    // Changing the moment changes the previewed reminder; the
    // previously activated one stays scheduled verbatim until the
    // new preview is activated (same retention identifier).
    setReminderStatus("idle");
    if (!preview) {
      const updated = await chooseFirstWinIntention(next).catch(() => null);
      if (updated) setFw(updated);
    }
  };

  const reminderPlan = intention ? reminderPlanFor(intention, todayKey()) : null;
  const tomorrowTitle = fw?.tomorrowLesson?.title ?? null;
  const reminderCopy =
    reminderPlan && pack
      ? {
          ...reminderPlan,
          title: t("firstWin.reminderTitle", {
            subject: fw?.tomorrowLesson?.subjectName || subjectName,
          }),
          body: t("firstWin.reminderBody", {
            title: tomorrowTitle ?? pack.moduleName[locale],
          }),
          lessonTitle: tomorrowTitle ?? pack.moduleName[locale],
        }
      : null;

  const activateReminder = async () => {
    if (!reminderCopy || preview || busy) return;
    setBusy(true);
    try {
      const permission = await activateFirstWinReminder(reminderCopy, t("planning.remindersTitle"));
      setReminderStatus(permission === "granted" ? "activated" : "denied");
    } finally {
      setBusy(false);
    }
  };

  const formatTime = (hour: number, minute: number) =>
    new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
      new Date(2026, 0, 1, hour, minute),
    );
  const formatDateKey = (dateKey: string) => {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(new Date(year ?? 2026, (month ?? 1) - 1, day ?? 1));
  };
  // Week initials fused into the hero, from the choice day
  // (today in preview): S T Q Q S S D in pt-BR, as the pilot.
  const weekInitials = (() => {
    const base = fw?.chosenDateKey ?? todayKey();
    const [year, month, day] = base.split("-").map(Number);
    return Array.from({ length: 7 }, (_, offset) =>
      new Intl.DateTimeFormat(locale, { weekday: "narrow" })
        .format(new Date(year ?? 2026, (month ?? 1) - 1, (day ?? 1) + offset))
        .toUpperCase(),
    );
  })();

  const victoryBadge = [correctCount, 3].join("/");
  // Pilot C B: first victory was sub-celebrated at a plain correct
  // (300ms). It closes day 1 of the arc, so it gets the day-close
  // level (450ms, once) — above a common achievement, below the
  // celebration ceiling reserved for booklets/marcos maiores.
  // Preview (Settings replay) always shows the gesture.
  const victoryClaimKey = `first-win:${fw?.chosenAt ?? "preview"}`;
  const [victoryClaim, setVictoryClaim] = useState<{ key: string; celebrate: boolean } | null>(
    null,
  );
  if (step === "victory" && victoryClaim?.key !== victoryClaimKey) {
    setVictoryClaim({
      key: victoryClaimKey,
      celebrate: preview || claimCelebrationOnce(firstWinCelebrationClaims, victoryClaimKey),
    });
  }
  const victoryCelebrates = step === "victory" && (victoryClaim?.celebrate ?? false);
  const reminderWhen = reminderCopy
    ? [
        formatDateKey(reminderCopy.dateKey),
        formatTime(reminderCopy.hour, reminderCopy.minute),
      ].join(" · ")
    : "";
  const reminderA11y = reminderCopy
    ? [reminderCopy.title, reminderCopy.body, reminderWhen].join(". ")
    : "";
  const segmentLabels = Object.fromEntries(
    FIRST_WIN_SEGMENTS.map((segment) => {
      const name = t(
        segment.id === "morning" ? "firstWin.segmentMorning" : "firstWin.segmentNight",
      );
      const time = formatTime(segment.hour, segment.minute);
      return [
        segment.id,
        {
          visible: `${name} · ${time}`,
          spoken: `${name} ${t("firstWin.intentionTime", { time })}`,
        },
      ];
    }),
  ) as Record<FirstWinSegmentId, { visible: string; spoken: string }>;

  /* Fixed bar above the island (focus-owned, /first-win) -------- */
  const victoryPrimaryIsFinish = preview || reminderStatus !== "idle";
  const footerLabel =
    !loaded || unavailable
      ? t("firstWin.finishCta")
      : step === "concept"
        ? t("firstWin.warmupCta")
        : step === "questions"
          ? !currentQuestion
            ? t("firstWin.finishCta")
            : result
              ? t("firstWin.nextCta")
              : t("firstWin.answerCta")
          : victoryPrimaryIsFinish
            ? t("firstWin.finishCta")
            : t("firstWin.activateShort");
  const footerDisabled =
    step === "victory" && !victoryPrimaryIsFinish ? reminderCopy === null : false;
  const footerAccessibilityLabel =
    step === "questions" && currentQuestion && !result && selected === null
      ? t("answerSessionUi.incompleteChoose")
      : undefined;
  const footerBusy = busy && step !== "concept";
  const footerHasExplore = loaded && !unavailable && step === "victory" && !preview;
  // The press handler reads the latest render through a ref, so
  // the store only updates when label/busy/disabled change.
  const footerHandlerRef = useRef<() => void>(() => undefined);
  footerHandlerRef.current = () => {
    if (!loaded || unavailable) {
      leave();
    } else if (step === "concept") {
      void startQuestions();
    } else if (step === "questions") {
      if (!currentQuestion) leave();
      else if (result) void advance();
      else void answer();
    } else if (victoryPrimaryIsFinish) {
      leave();
    } else {
      void activateReminder();
    }
  };
  const exploreHandlerRef = useRef<() => void>(() => undefined);
  exploreHandlerRef.current = () => leave();
  const exploreLabel = t("firstWin.exploreShort");
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/first-win",
      hideHeader: false,
      footer: {
        label: footerLabel,
        accessibilityLabel: footerAccessibilityLabel,
        busy: footerBusy,
        disabled: footerDisabled,
        testID: "first-win-footer-primary",
        onPress: () => footerHandlerRef.current(),
        ...(footerHasExplore
          ? {
              secondary: {
                label: exploreLabel,
                actionLabel: exploreLabel,
                actionIcon: "compass-outline",
                testID: "first-win-footer-explore",
                onPress: () => exploreHandlerRef.current(),
              },
            }
          : null),
      },
    }),
    [
      footerLabel,
      footerAccessibilityLabel,
      footerBusy,
      footerDisabled,
      footerHasExplore,
      exploreLabel,
    ],
  );
  useOwnedQuestionChrome(chrome);

  return (
    <Screen
      title={t("firstWin.title")}
      subtitle={
        pack
          ? t("firstWin.sessionSubtitle", {
              subject: subjectName,
              module: pack.moduleName[locale],
            })
          : undefined
      }
    >
      <View style={styles.sections}>
        {preview ? <Chip label={t("firstWin.previewChip")} icon="eye-outline" /> : null}

        {!loaded ? (
          <SectionSkeleton />
        ) : unavailable || !pack ? (
          <Card>
            <Text style={local.body}>{t("firstWin.sessionUnavailable")}</Text>
            <AppButton
              label={t("firstWin.retry")}
              icon="refresh"
              variant="tonal"
              onPress={() => {
                setLoaded(false);
                setLoadAttempt((attempt) => attempt + 1);
              }}
            />
          </Card>
        ) : step === "concept" ? (
          <Entrance>
            <View style={styles.sections}>
              <View style={local.topRow}>
                <Text style={local.quiet}>{t("firstWin.conceptMinutes")}</Text>
                <ExploreLink
                  label={t("firstWin.exploreShort")}
                  accessibilityLabel={t("firstWin.skipSession")}
                  onPress={() => void skip()}
                />
              </View>
              <GradientSurface area={theme.areas.study} decorativeIcon="sprout-outline">
                <View style={local.heroContent}>
                  <View style={local.heroEyebrow}>
                    <Text style={local.heroEyebrowText}>{t("firstWin.conceptToday")}</Text>
                  </View>
                  <Text style={local.heroTitle} accessibilityRole="header">
                    {pack.conceptTitle[locale]}
                  </Text>
                  <RichText text={pack.concept[locale]} style={local.heroBody} />
                  <View style={local.heroExample}>
                    <RichText text={pack.workedExample[locale]} style={local.heroExampleText} />
                  </View>
                </View>
              </GradientSurface>
              <View style={local.trapRow}>
                <Icon name="alert-circle-outline" size={18} color={theme.colors.warning} />
                <RichText text={pack.trap[locale]} style={[local.body, { flex: 1, minWidth: 0 }]} />
              </View>
              <View style={[local.tile, local.previewRow]}>
                <View style={local.previewTexts}>
                  <Text style={local.eyebrow}>{t("firstWin.nextUp")}</Text>
                  <Text style={local.tileTitle}>{t("firstWin.nextUpBody")}</Text>
                </View>
                <QuestionDots states={questionDots({ answered, currentIndex: -1 })} />
              </View>
              <Text style={local.quiet}>{t("firstWin.canChangeLater")}</Text>
            </View>
          </Entrance>
        ) : step === "questions" ? (
          currentQuestion ? (
            <Entrance key={currentQuestion.id} repeat>
              <View style={styles.sections}>
                <View style={local.topRow}>
                  <View
                    style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}
                    accessible
                    accessibilityLabel={t("refinement.questionProgress", {
                      current: qIndex + 1,
                      total: 3,
                    })}
                  >
                    <Text style={local.progressText}>
                      {t("firstWin.questionOf", { current: qIndex + 1, total: 3 })}
                    </Text>
                    <QuestionDots states={questionDots({ answered, currentIndex: qIndex })} />
                    {reserveMode ? (
                      <Chip label={t("firstWin.reserveChip")} icon="refresh" size="small" />
                    ) : null}
                  </View>
                  <ExploreLink
                    label={t("firstWin.exploreShort")}
                    accessibilityLabel={t("firstWin.skipSession")}
                    onPress={() => void skip()}
                  />
                </View>
                <Text style={local.eyebrow}>
                  {[subjectName, pack.moduleName[locale]].join(" · ")}
                </Text>
                <RichText text={publicQuestionView(currentQuestion).prompt} style={local.reading} />
                <View style={styles.actions} accessibilityRole="radiogroup">
                  {publicQuestionView(currentQuestion).options.map((option, index) => {
                    const isSelected = selected === index;
                    const showCorrect = result !== null && result.correctIndex === index;
                    const showWrong = result !== null && isSelected && !result.correct;
                    const optionKey = [currentQuestion.id, index].join("-");
                    const optionTestID = ["first-win-option", index].join("-");
                    const optionLabel = [
                      `${String.fromCharCode(65 + index)}) ${richTextPlain(option) || option}`,
                      t("practice.alternativePosition", {
                        position: index + 1,
                        total: publicQuestionView(currentQuestion).options.length,
                      }),
                    ].join(". ");
                    return (
                      <FirstWinOption
                        key={optionKey}
                        testID={optionTestID}
                        label={option}
                        letter={String.fromCharCode(65 + index)}
                        selected={isSelected}
                        showCorrect={showCorrect}
                        showWrong={showWrong}
                        disabled={result !== null || busy}
                        onPress={() => {
                          setSelected(index);
                          setNeedsSelection(false);
                        }}
                        accessibilityLabel={optionLabel}
                      />
                    );
                  })}
                </View>
                {needsSelection && !result ? (
                  <Notice
                    tone="error"
                    icon="alert-circle"
                    text={t("answerSessionUi.incompleteChoose")}
                    origin="action"
                  />
                ) : null}
                {result ? (
                  /* Pilot P4 calm settle, same banner grammar as
                     the main session: correct fades in behind
                     the option gesture, wrong settles with the
                     amber seal — no correct/pop spring bounce. */
                  <FeedbackPulse
                    signal={result.correct ? "banner-correct" : "banner-wrong"}
                    signalKey={currentQuestion.id}
                  >
                    <View style={styles.actions}>
                      <Notice
                        tone={result.correct ? "success" : "warning"}
                        icon={result.correct ? "check-circle" : "lightbulb-outline"}
                        text={t(result.correct ? "firstWin.correctTitle" : "firstWin.wrongTitle")}
                      />
                      {result.explanation ? (
                        <View style={local.tile}>
                          <RichText text={result.explanation} style={local.body} />
                        </View>
                      ) : null}
                      {!result.correct && !reserveMode && questions[3 + qIndex] ? (
                        <AppButton
                          label={t("firstWin.trySimilar")}
                          icon="refresh"
                          variant="tonal"
                          onPress={trySimilar}
                        />
                      ) : null}
                    </View>
                  </FeedbackPulse>
                ) : null}
              </View>
            </Entrance>
          ) : (
            <Card>
              <Text style={local.body}>{t("firstWin.sessionUnavailable")}</Text>
              <AppButton
                label={t("firstWin.retry")}
                icon="refresh"
                variant="tonal"
                onPress={() => {
                  setLoaded(false);
                  setLoadAttempt((attempt) => attempt + 1);
                }}
              />
            </Card>
          )
        ) : (
          <View style={styles.sections}>
            <FeedbackPulse signal={victoryCelebrates ? "day-close" : null} signalKey={victoryBadge}>
              <GradientSurface area={theme.areas.practice} decorativeIcon="trophy-outline">
                <View style={local.heroContent}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: theme.spacing.md,
                    }}
                  >
                    <GlassIconTile
                      area={theme.areas.practice}
                      icon="trophy-outline"
                      size={56}
                      iconSize={30}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={local.victoryTitle} accessibilityRole="header">
                        {t("firstWin.victoryShort")}
                      </Text>
                      <Text style={local.victoryScore}>
                        {t("firstWin.victoryScore", { correct: correctCount, total: 3 })}
                      </Text>
                    </View>
                    <View style={local.heroEyebrow}>
                      <Text style={local.heroEyebrowText}>{t("firstWin.firstDayDone")}</Text>
                    </View>
                  </View>
                  <View
                    style={local.weekRow}
                    accessible
                    accessibilityLabel={t("firstWin.dayOfSeven", { day: dayOfSeven })}
                  >
                    <Text style={local.weekLabel}>{t("firstWin.weekLabel")}</Text>
                    <View
                      style={local.weekDots}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      {weekDots(dayOfSeven).map((done, index) => (
                        <View key={index} style={[local.weekDot, done ? local.weekDotDone : null]}>
                          <Text style={[local.weekDotText, done ? local.weekDotTextDone : null]}>
                            {weekInitials[index]}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                </View>
              </GradientSurface>
            </FeedbackPulse>
            <Text style={local.body}>
              {t(
                calibration === "steady"
                  ? "firstWin.victorySteady"
                  : calibration === "building"
                    ? "firstWin.victoryBuilding"
                    : "firstWin.victorySupported",
                { subject: subjectName },
              )}
            </Text>

            <View style={local.tile}>
              <Text style={local.eyebrow}>{t("firstWin.tomorrowTitle")}</Text>
              <Text style={local.tileTitle}>{tomorrowTitle ?? pack.moduleName[locale]}</Text>
              {density === "full" ? (
                <Text style={local.body}>
                  {fw?.tomorrowLesson
                    ? [fw.tomorrowLesson.subjectName, fw.tomorrowLesson.moduleName]
                        .filter(Boolean)
                        .join(" · ")
                    : t("firstWin.tomorrowBody")}
                </Text>
              ) : null}
              {calibration === "supported" ? (
                <Text style={local.body}>{t("firstWin.tomorrowFlashcardsFirst")}</Text>
              ) : null}
            </View>

            <Text style={local.intentionTitle}>{t("firstWin.intentionTitle")}</Text>
            <IntentionSegmented
              value={segmentForIntention(intention)}
              labels={segmentLabels}
              accessibilityLabel={t("firstWin.intentionTitle")}
              onChange={(segmentId) => void pickSegment(segmentId)}
            />
            {reminderCopy ? (
              <View
                style={[local.tile, local.previewRow]}
                accessible
                accessibilityLabel={reminderA11y}
                accessibilityLiveRegion="polite"
              >
                <GlassIconTile icon="bell-outline" size={42} iconSize={21} />
                {density === "tight" ? (
                  <Text style={[local.reminderTitle, { flex: 1, minWidth: 0 }]} numberOfLines={1}>
                    {[
                      t("firstWin.reminderPreviewWhen", {
                        time: formatTime(reminderCopy.hour, reminderCopy.minute),
                      }),
                      reminderCopy.title,
                    ].join(" · ")}
                  </Text>
                ) : (
                  <View style={local.previewTexts}>
                    <Text style={local.reminderTitle}>
                      {[
                        t("firstWin.reminderPreviewWhen", {
                          time: formatTime(reminderCopy.hour, reminderCopy.minute),
                        }),
                        reminderCopy.title,
                      ].join(" — ")}
                    </Text>
                    <Text style={local.body}>{reminderCopy.body}</Text>
                  </View>
                )}
              </View>
            ) : (
              <View style={[local.tile, local.previewRow]}>
                <GlassIconTile icon="bell-outline" size={42} iconSize={21} />
                <Text style={[local.body, { flex: 1, minWidth: 0 }]}>
                  {t("firstWin.chooseMomentHint")}
                </Text>
              </View>
            )}
            {reminderCopy && reminderStatus === "activated" ? (
              <Notice
                tone="success"
                icon="bell-check-outline"
                text={t("firstWin.reminderActivated", {
                  date: formatDateKey(reminderCopy.dateKey),
                  time: formatTime(reminderCopy.hour, reminderCopy.minute),
                })}
              />
            ) : reminderCopy && reminderStatus === "denied" ? (
              <Notice
                origin="action"
                tone="primary"
                icon="bell-off-outline"
                text={t("firstWin.reminderDenied")}
              />
            ) : (
              <Text style={local.quiet}>{t("firstWin.changeLaterShort")}</Text>
            )}
          </View>
        )}
      </View>
    </Screen>
  );
}
