/**
 * Praticar five modes (Gabriel's specification, 2026-12-22): the tab
 * home is the approved mockup — hero "Questões do dia" (4 easy + 1
 * medium, streak/done badge), 2x2 grid Fixação / Revisar conteúdos /
 * Desafie-se / Simulado with rule subtitles, and the previous tools
 * (bank, flashcards, search, AI, stats) as a secondary card.
 *
 * The app draws every session automatically (practice-service fills
 * keylessly when the bank is short); the student never reviews or
 * chooses individual questions and never sees an answer before
 * answering. Feedback is immediate except Simulado, which is
 * exam-like: navigation between questions, gabarito only in the
 * result. Attempts persist through the Stage 5 machinery.
 */
import { usePathname } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Keyboard, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { SafeLinearGradient as LinearGradient } from "../safe-linear-gradient";
import { useTranslation } from "react-i18next";

import { isAnnulledQuestion, type Attempt, type Question } from "@study-platform/core";
import { formatPercent } from "@study-platform/i18n";
import { goStudyBrand, type AreaTokens } from "@study-platform/theme";

import { resultCelebration } from "../../celebration-logic";
import { CelebrationHero } from "../celebration-p6";
import { celebrationP6Eligible } from "../celebration-p6-logic";
import {
  AnimatedResultCount,
  ResultDeltaEntrance,
  useResultCountController,
} from "../../result-count";
import { countIntegerAt, countPercentPointsAt } from "../../result-count-logic";
import { catalogName } from "../../catalog/catalog-logic";
import { institutionForTrack } from "../../catalog/vestibulinho-logic";
import { VestibulinhoCard, vestibulinhoFormatLine } from "../catalog/vestibulinho-card";
import {
  feedbackTiming,
  sessionSummary,
  weakAreas,
  type PracticeMode,
  type SessionAnswerResult,
} from "../../practice/practice-logic";
import {
  completeDailySession,
  createExamWithQuestions,
  loadPracticeModesData,
  prepareSession,
  releaseSeedFillMemory,
  type ModeSelection,
  type PracticeModesData,
  type PreparedSession,
  type PrepareProgress,
} from "../../practice/practice-service";
import { loadAttemptsByIds } from "../../refinement/refinement-service";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import { isGenericSimuladoResume } from "../../retention/slice5-logic";
import {
  draftToAnswer,
  emptyDraft,
  formatClock,
  hasDraftAttempt,
  isDraftComplete,
  type AnswerDraft,
} from "../../services/learning-logic";
import {
  answerExamQuestion,
  examEntries,
  finishExamById,
  solveQuestion,
  type PracticeData,
} from "../../services/learning-service";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { usePreservedState } from "../../store/use-preserved-state";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { warmQuestionSeedCandidates } from "../../practice/question-seed-logic";
import { isLowEndModeActive } from "../../services/device-profile-service";
import { AccordionChevron, AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { GlassIconTile } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { SectionBack } from "../hub";
import { Icon, type IconName } from "../icon";
import { QuestionAnnotationBar } from "../learning/annotation";
import { AnswerInput, AnswerKeyView } from "../learning/answer-input";
import { QuestionReadAloud } from "../refinement/read-aloud";
import { QuestionStemCard } from "../learning/question-stem";
import {
  AnswerHiddenNote,
  ChipRow,
  Notice,
  NoticeSlot,
  QuestionChips,
  TextField,
  useLearningStyles,
} from "../learning/shared";
import { ListRow } from "../list-row";
import { CascadeEntrance, usePressMotion } from "../../motion";
import { ProgressBar } from "../progress-bar";
import {
  CalibrationFeedback,
  ConfidenceChips,
  type ConfidenceValue,
} from "../learning-science/confidence";
import { HintPanel, TutorPanel } from "../refinement/ai-tools";
import {
  beginRepairRetry,
  buildDistractorFeedback,
  createRepairSession,
  disabledRepairChoices,
  firstWrongChoice,
  giveUpRepair,
  submitRepairChoice,
  type RepairSession,
} from "../../learning-loops/distractor-feedback-logic";
import {
  completePrediction,
  createPrediction,
  predictionCompareSummary,
  type CompletedPrediction,
} from "../../learning-loops/calibration-logic";
import { appendPrediction } from "../../learning-loops/prediction-store";
import { buildWorkedExampleLadder } from "../../learning-loops/worked-example-logic";
import {
  isRepairQuestion,
  LadderCard,
  RepairFeedbackPanel,
  repairChoiceFromDraft,
} from "../learning-loops/learning-loops";
import { prefetchQuestionImages } from "../../services/image-cache-service";
import { logDiagnostic } from "../../services/diagnostics-service";
import { DelayedSkeleton, MilestoneBanner, QuestionSwap } from "../../session/session-viva";
import { ContentArrival, useContentArrivalSignal } from "../content-arrival";
import {
  SKELETON_DELAY_MS,
  MASTERY_NAME_KEYS,
  isMilestoneSession,
  nextStepSubject,
  questionSwapDirection,
  skillDeltas,
  wrongQuestionIds,
  type QuestionSwapDirection,
} from "../../session/session-viva-logic";
import { useScreenScroll, type MeasurableNode } from "../screen";
import { SectionHeader } from "../section-header";
import { Segmented } from "../segmented";
import { GlassSurface } from "../glass-surface";
import { accentBadge } from "../ui-rhythm";
import {
  CHALLENGE_MIN_HARD,
  FIXATION_SESSION_SIZE,
  SIMULADO_MIN_QUESTIONS,
  orderSetupTiles,
  recommendedChallengeTopicId,
  recommendedFixationSubjectId,
  recommendedSimuladoTrackId,
  setupGridWindow,
} from "../../practice/practice-setup-logic";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { NearMilestoneLine, PeakEndClosingCard } from "../retention/honest-milestones";
import { OfflinePackCard } from "./offline-pack-card";
import { PastExamsSection } from "./past-exams";
import type { PreparedPastExam } from "../../practice/past-exams-service";
import {
  ExamMapSheet,
  ExitSessionSheet,
  FeedbackCascade,
  FinishExamSheet,
  PausedSessionView,
  ReviewQuestionCard,
  SaveErrorNotice,
} from "../answer-session/answer-session";
import {
  blankIndexes,
  incompleteReasonKey,
  showConfidence,
} from "../answer-session/answer-session-logic";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

// Sketch A (Gabriel, 2026-12-27): one distinct icon per mode —
// the five identical targets made the hub read as one repeated row.
const MODE_ICONS: Record<PracticeMode, IconName> = {
  daily: "calendar-check-outline",
  fixation: "pin-outline",
  review: "history",
  challenge: "lightning-bolt",
  simulado: "timer-outline",
};
const TOOLS_ICON: IconName = "toolbox-outline";
const OFFLINE_ICON: IconName = "cloud-download-outline";
const PAST_EXAMS_TEST_ID = "practice-past-exams";
const TOOLS_TEST_ID = "practice-tools";
const OFFLINE_TOGGLE_TEST_ID = "practice-offline-toggle";
const STREAK_ICON: IconName = "fire";
const STEM_ITEM_KEY = "stem";
const ANSWERS_ITEM_KEY = "answers";

function weakKey(entry: { subjectId: string; topicId: string | null }): string {
  return entry.subjectId + ":" + (entry.topicId ?? "");
}

function sessionKey(session: PreparedSession): string {
  return session.mode + ":" + session.questions.map((q) => q.id).join(",");
}

interface SessionResume {
  index: number;
  drafts: Record<string, AnswerDraft>;
  attempts: Record<string, Attempt>;
  startedAt: string;
  /** Responder A+C+B extras, persisted beside the resume pointer
   * (extra JSON fields; old resumes simply lack them). */
  confidences?: Record<string, ConfidenceValue>;
  markedIds?: string[];
  remainingSeconds?: number | null;
  paused?: boolean;
}

type ViewState =
  | { kind: "home" }
  | { kind: "pastExams" }
  | { kind: "setup"; mode: PracticeMode }
  | { kind: "preparing"; mode: PracticeMode; selection: ModeSelection }
  | { kind: "empty"; mode: PracticeMode; selection: ModeSelection }
  | {
      kind: "session";
      session: PreparedSession;
      selection: ModeSelection;
      examId: string | null;
      resume?: SessionResume | undefined;
    }
  | { kind: "result"; result: SessionResult; selection: ModeSelection };

interface SessionResult {
  mode: PracticeMode;
  /** Learning loops: completed score prediction (simulado, optional). */
  prediction?: CompletedPrediction | null;
  /** Question ids repaired on the retry (partial-credit signal). */
  repairedIds?: string[];
  /** Named trap corrected per repaired question (confident only). */
  repairedTraps?: Record<string, string>;
  questions: Question[];
  attempts: Record<string, Attempt | null>;
  timeUsedSeconds: number;
  /**
   * Pilot P6 honest hero clock: capped at the time limit, and
   * null when a non-paused resume without a limit makes the
   * wall clock span time away (no invented stat).
   */
  heroTimeSeconds?: number | null;
  /**
   * Slice 1: composition/provenance notices (official vs similar
   * vs AI fill, bank-first, Fixação relaxation) are read once on
   * the result screen, not repeated above every question.
   */
  composition?: PreparedSession["composition"];
  vestibulinho?: PreparedSession["vestibulinho"];
  bankFirst?: PreparedSession["bankFirst"];
  fixationFill?: PreparedSession["fixationFill"];
  pastExam?: PreparedSession["pastExam"];
  partial: boolean;
  targetCount: number;
  streak: number | null;
  /**
   * Pilot C B: daily questions were already closed earlier today,
   * so this result is a repeat close (static streak text, no second
   * day-close gesture). False = first close today (450ms gesture).
   */
  dailyAlreadyDone?: boolean;
}

/**
 * Responder A+C+B resume extras (confidence, marked-for-review,
 * paused remaining time) ride as extra JSON fields on the practice
 * resume pointer: parseResumeState casts the record through, so
 * they survive, and old resumes without them load with defaults.
 */
function resumeExtras(raw: Record<string, unknown>): Partial<SessionResume> {
  const confidences: Record<string, ConfidenceValue> = {};
  if (raw.confidences && typeof raw.confidences === "object") {
    for (const [id, value] of Object.entries(raw.confidences as Record<string, unknown>)) {
      if (value === "guess" || value === "sure" || value === null) confidences[id] = value;
    }
  }
  return {
    confidences,
    markedIds: Array.isArray(raw.markedIds)
      ? raw.markedIds.filter((id): id is string => typeof id === "string")
      : [],
    remainingSeconds:
      typeof raw.remainingSeconds === "number" && Number.isFinite(raw.remainingSeconds)
        ? Math.max(0, raw.remainingSeconds)
        : null,
    paused: raw.paused === true,
  };
}

interface PracticeModesProps {
  /** Null on cold tab entry: hub paints before PracticeData lands. */
  data: PracticeData | null;
  onChanged: () => void;
  onOpenTools: () => void;
  onGoStudy: () => void;
  /** R1.2: reopen the exact unfinished practice session on mount. */
  autoResume?: boolean | undefined;
  /** UX refinement: Home Questões do dia deep-links straight into
   * the daily session (1 tap, no hub in between). */
  autoStartDaily?: boolean | undefined;
  /** Automatic AI: generated questions open Fixação on the subject
   * immediately (1 tap total, no setup/preview). */
  autoStartFixationSubjectId?: string | null | undefined;
  /** Progresso A+C corrective hero: restrict the short session to
   * the weak module and draw 5 instead of the mode's 10. */
  autoStartFixationTopicId?: string | null | undefined;
  autoStartFixationCount?: number | undefined;
  /** Foto de questão B: banked question opening the Fixação
   * session ("Praticar agora" right after the photo save). */
  autoStartPinnedQuestionId?: string | null | undefined;
  /** Teia: direct 10-question concept/module session, no hub. */
  autoStartKnowledge?:
    | {
        subjectId: string;
        topicId: string | null;
        keyword: string | null;
      }
    | null
    | undefined;
}

export function PracticeModes({
  data,
  onChanged,
  onOpenTools,
  onGoStudy,
  autoResume = false,
  autoStartDaily = false,
  autoStartFixationSubjectId = null,
  autoStartFixationTopicId = null,
  autoStartFixationCount,
  autoStartPinnedQuestionId = null,
  autoStartKnowledge = null,
}: PracticeModesProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const [modesData, setModesData] = useState<PracticeModesData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [view, setView] = useState<ViewState>({ kind: "home" });
  // Pilot C4: the DelayedSkeleton branches (setup/past-exams
  // waiting on modes data, preparing waiting on the fill) fade
  // their content in only if the placeholder actually appeared
  // (250ms). The cold home paints real cards and never fades.
  const arrival = useContentArrivalSignal(
    (!modesData && !loadFailed && view.kind !== "home" && view.kind !== "preparing") ||
      view.kind === "preparing",
    { visibleAfterMs: SKELETON_DELAY_MS },
  );
  const [progress, setProgress] = useState<PrepareProgress | null>(null);
  const prepareAbort = useRef<AbortController | null>(null);
  // Generation guard: a cancelled preparation that settles late
  // must never clobber a newer view (cancel -> home -> start again).
  const prepareGeneration = useRef(0);
  // M4: leaving the tab mid-prepare cancels the fill chain.
  // Leaving Praticar also drops the decoded-seed retention: the
  // 22k bank must not ride along into other surfaces (OOM crash
  // opening Provas anteriores, 2026-12-26).
  useEffect(
    () => () => {
      prepareGeneration.current += 1;
      prepareAbort.current?.abort();
      releaseSeedFillMemory();
    },
    [],
  );

  const reload = useCallback(async () => {
    if (!data) return;
    const loaded = await loadPracticeModesData(locale, undefined, { practice: data });
    setModesData(loaded);
    setLoadFailed(loaded === null);
  }, [locale, data]);

  useEffect(() => {
    if (data) reload().catch(() => setLoadFailed(true));
  }, [reload, data]);

  // R1.2 Continuar de onde parei: rebuild the exact session
  // (questions, index, own drafts, recorded attempts, timer start).
  const openResume = useCallback(async (): Promise<boolean> => {
    if (!modesData) return false;
    const resume = await loadResumeStateRaw().catch(() => null);
    if (!resume || resume.kind !== "practice") return false;
    if (!["daily", "fixation", "review", "challenge", "simulado"].includes(resume.mode)) {
      return false;
    }
    const byId = new Map(modesData.practice.questions.map((q) => [q.id, q]));
    const questions = resume.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => Boolean(q));
    // A resume whose questions were cleared with the local bank
    // must not swallow the tap (Gabriel, 2026-12-31): report
    // failure so the caller opens the booklet fresh instead.
    if (questions.length === 0) return false;
    const attempts = await loadAttemptsByIds(Object.values(resume.attemptIds)).catch(() => ({}));
    setView({
      kind: "session",
      session: {
        mode: resume.mode as PracticeMode,
        questions,
        targetCount: resume.targetCount,
        partial: resume.partial,
        filledCount: 0,
        timeLimitSeconds: resume.timeLimitSeconds,
        dateKey: resume.dateKey,
        pastExam: (resume.selection as ModeSelection).pastExam ?? null,
      },
      selection: resume.selection as ModeSelection,
      examId: resume.examId,
      resume: {
        index: Math.min(resume.index, questions.length - 1),
        drafts: resume.drafts as Record<string, AnswerDraft>,
        attempts,
        startedAt: resume.startedAt,
        ...resumeExtras(resume as unknown as Record<string, unknown>),
      },
    });
    return true;
  }, [modesData]);

  const resumeTried = useRef(false);
  useEffect(() => {
    if (!autoResume || resumeTried.current || !modesData) return;
    resumeTried.current = true;
    void openResume();
  }, [autoResume, modesData, openResume]);

  // Slice 5 (M12 decision): a generic unfinished simulado does not
  // claim the Home hero; its exact-resume slot lives here in Praticar.
  const [simuladoResume, setSimuladoResume] = useState<{
    answered: number;
    total: number;
  } | null>(null);
  useEffect(() => {
    if (!modesData || view.kind !== "home") return;
    let alive = true;
    void loadResumeStateRaw()
      .then((resume) => {
        if (!alive) return;
        if (resume && resume.kind === "practice" && isGenericSimuladoResume(resume)) {
          setSimuladoResume({
            answered: Object.keys(resume.attemptIds).length,
            total: resume.questionIds.length,
          });
        } else {
          setSimuladoResume(null);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [modesData, view.kind]);

  const start = useCallback(
    async (mode: PracticeMode, selection: ModeSelection) => {
      // Session fill may need the embedded bank: decode beside
      // preparation instead of serially inside it.
      warmQuestionSeedCandidates(isLowEndModeActive());
      setView({ kind: "preparing", mode, selection });
      setProgress(null);
      const controller = new AbortController();
      prepareAbort.current = controller;
      const generation = ++prepareGeneration.current;
      const isCurrent = () => prepareGeneration.current === generation;
      try {
        const session = await prepareSession(
          mode,
          selection,
          locale,
          (progress) => {
            if (isCurrent()) setProgress(progress);
          },
          { signal: controller.signal },
        );
        if (!isCurrent()) return;
        onChanged();
        if (session.questions.length === 0) {
          setView({ kind: "empty", mode, selection });
          return;
        }
        let examId: string | null = null;
        if (mode === "simulado") {
          const track = modesData?.tracks.find((entry) => entry.track.id === selection.trackId);
          const created = await createExamWithQuestions({
            name: t("practice.modes.examName", {
              track: track ? catalogName(track.track.name, locale) : "",
            }),
            subjectIds: [...new Set(session.questions.map((q) => q.subjectId))],
            questionIds: session.questions.map((q) => q.id),
            timeLimitSeconds: session.timeLimitSeconds,
          });
          examId = created.exam.id;
        }
        if (!isCurrent()) return;
        setView({ kind: "session", session, selection, examId });
      } catch (error) {
        if (!isCurrent()) return;
        // User cancel / profile switch: go home silently, no
        // scary generic error for a deliberate exit.
        const code = (error as { code?: unknown })?.code;
        if (code !== "cancelled" && code !== "STALE_PROFILE") {
          Alert.alert(t("practice.errorGeneric"));
        }
        setView({ kind: "home" });
      } finally {
        if (prepareAbort.current === controller) prepareAbort.current = null;
      }
    },
    [locale, modesData, onChanged, t],
  );

  const dailyStarted = useRef(false);
  useEffect(() => {
    if (!autoStartDaily || dailyStarted.current) return;
    dailyStarted.current = true;
    void start("daily", {});
  }, [autoStartDaily, start]);

  const fixationStarted = useRef(false);
  useEffect(() => {
    if (!autoStartFixationSubjectId || fixationStarted.current) return;
    fixationStarted.current = true;
    void start("fixation", {
      subjectId: autoStartFixationSubjectId,
      ...(autoStartFixationTopicId ? { topicId: autoStartFixationTopicId } : {}),
      ...(autoStartFixationCount ? { count: autoStartFixationCount } : {}),
      ...(autoStartPinnedQuestionId ? { pinnedQuestionId: autoStartPinnedQuestionId } : {}),
    });
  }, [
    autoStartFixationSubjectId,
    autoStartFixationTopicId,
    autoStartFixationCount,
    autoStartPinnedQuestionId,
    start,
  ]);

  const knowledgeStarted = useRef(false);
  useEffect(() => {
    if (!autoStartKnowledge || knowledgeStarted.current) return;
    knowledgeStarted.current = true;
    void start("fixation", {
      subjectId: autoStartKnowledge.subjectId,
      ...(autoStartKnowledge.topicId ? { topicId: autoStartKnowledge.topicId } : {}),
      ...(autoStartKnowledge.keyword ? { keyword: autoStartKnowledge.keyword } : {}),
      count: 10,
    });
  }, [autoStartKnowledge, start]);

  const backHome = useCallback(() => {
    setView({ kind: "home" });
    // One refresh cycle: onChanged reloads the hub data, which
    // retriggers the modes reload via the [data] effect. Calling
    // reload() too ran the whole derivation twice per return.
    onChanged();
  }, [onChanged]);

  // Android back from the empty state returns to the modes home
  // (setup/preparing/session/result register their own below).
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      backHome();
      return true;
    },
    { enabled: view.kind === "empty" },
  );

  const cancelPreparing = useCallback(() => {
    // Cancel leaves the spinner immediately; the fill chain
    // aborts in the background and its late settle is
    // generation-guarded, so back/cancel can never strand
    // the student on "preparing".
    prepareGeneration.current += 1;
    prepareAbort.current?.abort();
    setView({ kind: "home" });
  }, []);

  const openMode = useCallback(
    (mode: PracticeMode) => {
      // No warmup on mode choice: decoding the full seed while the
      // student is still picking subject/module/track retained
      // ~32M chars before any question existed (OOM, 2026-12-26).
      // start() warms beside actual session preparation.
      if (mode === "daily" || mode === "review") void start(mode, {});
      else setView({ kind: "setup", mode });
    },
    [start],
  );

  const startPastExam = useCallback(
    async (prepared: PreparedPastExam) => {
      const created = await createExamWithQuestions({
        name: prepared.entry.title,
        subjectIds: [...new Set(prepared.questions.map((q) => q.subjectId))],
        questionIds: prepared.questions.map((q) => q.id),
        timeLimitSeconds: prepared.timeLimitSeconds,
      });
      onChanged();
      setView({
        kind: "session",
        session: {
          mode: "simulado",
          questions: prepared.questions,
          targetCount: prepared.entry.expected ?? prepared.questions.length,
          partial: !prepared.entry.complete,
          filledCount: 0,
          timeLimitSeconds: prepared.timeLimitSeconds,
          dateKey: null,
          pastExam: {
            title: prepared.entry.title,
            originalNumbers: prepared.originalNumbers,
            available: prepared.questions.length,
            expected: prepared.entry.expected,
            complete: prepared.entry.complete && prepared.droppedNumbers.length === 0,
            annulledNumbers: prepared.entry.annulledNumbers.map(String),
          },
        },
        selection: {
          pastExam: {
            title: prepared.entry.title,
            originalNumbers: prepared.originalNumbers,
            available: prepared.questions.length,
            expected: prepared.entry.expected,
            complete: prepared.entry.complete && prepared.droppedNumbers.length === 0,
            annulledNumbers: prepared.entry.annulledNumbers.map(String),
          },
        },
        examId: created.exam.id,
      });
    },
    [onChanged],
  );

  if (!modesData) {
    if (loadFailed) {
      return (
        <ContentArrival signal={arrival}>
          <EmptyState
            icon="alert-circle-outline"
            title={t("practice.errorGeneric")}
            body={t("practice.noProfileBody")}
            actionLabel={t("practice.modes.retry")}
            onAction={() => void reload().catch(() => setLoadFailed(true))}
          />
        </ContentArrival>
      );
    }
    // Cold hub paints instantly (Gabriel 2026-12-25): hero + mode
    // cards need no seed decode or derivations. Daily/review can
    // start immediately; setup/session surfaces skeleton only
    // until their data lands. Decisive on low-end phones.
    if (view.kind === "home") {
      return (
        <ModesHome
          modesData={null}
          simuladoResume={null}
          onResumeSimulado={() => undefined}
          onStart={openMode}
          onOpenPastExams={() => setView({ kind: "pastExams" })}
          onOpenTools={onOpenTools}
        />
      );
    }
    if (view.kind === "preparing") {
      return <PreparingView mode={view.mode} progress={progress} onCancel={cancelPreparing} />;
    }
    return (
      <Card>
        <DelayedSkeleton rows={3} />
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t("ui.loading")}
        </Text>
      </Card>
    );
  }

  switch (view.kind) {
    case "home":
      return (
        <ModesHome
          modesData={modesData}
          simuladoResume={simuladoResume}
          onResumeSimulado={() => void openResume()}
          onStart={openMode}
          onOpenPastExams={() => setView({ kind: "pastExams" })}
          onOpenTools={onOpenTools}
        />
      );
    case "pastExams":
      return (
        <ContentArrival signal={arrival} step={0}>
          <PastExamsSection
            data={modesData.practice}
            onBack={backHome}
            onStart={startPastExam}
            onResume={() => openResume()}
          />
        </ContentArrival>
      );
    case "setup":
      return (
        <ContentArrival signal={arrival} step={0}>
          <ModeSetup
            mode={view.mode}
            modesData={modesData}
            onBack={backHome}
            onStart={(selection) => void start(view.mode, selection)}
          />
        </ContentArrival>
      );
    case "preparing":
      return <PreparingView mode={view.mode} progress={progress} onCancel={cancelPreparing} />;
    case "empty":
      return (
        <ContentArrival signal={arrival} step={0}>
          <View style={styles.sections}>
            <SectionBack onBack={backHome} label={t("practice.modes.backToModes")} />
            <EmptyState
              icon={MODE_ICONS[view.mode]}
              title={t("practice.modes.emptyTitle")}
              body={t("practice.modes.emptyBody")}
              actionLabel={t("practice.modes.emptyGoStudy")}
              onAction={onGoStudy}
            />
            <AppButton
              label={t("practice.modes.emptyGoTools")}
              icon={TOOLS_ICON}
              variant="tonal"
              onPress={onOpenTools}
            />
            <AppButton
              label={t("practice.modes.retry")}
              icon="refresh"
              variant="ghost"
              onPress={() => void start(view.mode, view.selection)}
            />
          </View>
        </ContentArrival>
      );
    case "session":
      return (
        <ContentArrival signal={arrival} step={0}>
          <SessionView
            key={sessionKey(view.session)}
            session={view.session}
            selection={view.selection}
            examId={view.examId}
            resume={view.resume}
            modesData={modesData}
            onQuit={backHome}
            onFinish={(result) => {
              if (result.prediction) void appendPrediction(result.prediction);
              setView({ kind: "result", result, selection: view.selection });
              onChanged();
            }}
          />
        </ContentArrival>
      );
    case "result":
      return (
        <ResultView
          result={view.result}
          modesData={modesData}
          onNewSession={() =>
            view.result.pastExam
              ? setView({ kind: "pastExams" })
              : void start(view.result.mode, view.selection)
          }
          onBack={backHome}
        />
      );
  }
}

/* Home -------------------------------------------------------------------- */

function ModesHome({
  modesData,
  simuladoResume,
  onResumeSimulado,
  onStart,
  onOpenPastExams,
  onOpenTools,
}: {
  modesData: Pick<PracticeModesData, "dailyDoneToday" | "nearMilestone" | "streak"> | null;
  simuladoResume: { answered: number; total: number } | null;
  onResumeSimulado: () => void;
  onStart: (mode: PracticeMode) => void;
  onOpenPastExams: () => void;
  onOpenTools: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const dailyDoneToday = modesData?.dailyDoneToday ?? false;
  const streak = modesData?.streak ?? 0;
  const [offlineOpen, setOfflineOpen] = useState(false);
  // Sketch A "Hoje primeiro" (Gabriel chose it 2026-12-27): bigger
  // daily hero with 5 progress dots + real streak badge, 2x2 grid
  // of the other four modes (distinct icon/area each), Provas
  // anteriores as a wide highlighted card, Ferramentas + Offline
  // sharing one slim row. Five approved modes and the island are
  // untouched; every number shown is real or absent.
  return (
    <View style={styles.sections}>
      <HeroCard
        area={theme.areas.ai}
        gradient={theme.effects.brandGradientEnabled ? ["#FF2D96", "#913CFF"] : undefined}
        icon={MODE_ICONS.daily}
        title={t("practice.modes.dailyTitle")}
        subtitle={t("practice.modes.dailySubtitle")}
        badgeLabel={t("declutter.principalBadge")}
        badgeRow
        trailingBadgeLabel={streak > 0 ? t("homeLayout.streakChip", { count: streak }) : undefined}
        trailingBadgeIcon={STREAK_ICON}
        progressDots={{
          filled: dailyDoneToday ? 5 : 0,
          total: 5,
          label: dailyDoneToday
            ? t("practice.modes.dailyDotsDone")
            : t("practice.modes.dailyDotsPending"),
        }}
        ctaLabel={dailyDoneToday ? t("practice.modes.dailyAgain") : t("practice.modes.dailyStart")}
        onPress={() => onStart("daily")}
        testID="practice-mode-daily"
      />
      <View style={homeStyles.gridRow}>
        <FeatureCard
          area={theme.areas.study}
          icon={MODE_ICONS.fixation}
          title={t("practice.modes.fixationTitle")}
          subtitle={t("practice.modes.fixationSubtitle")}
          onPress={() => onStart("fixation")}
          testID="practice-mode-fixation"
        />
        <FeatureCard
          area={theme.areas.home}
          icon={MODE_ICONS.review}
          title={t("practice.modes.reviewTitle")}
          subtitle={t("practice.modes.reviewSubtitle")}
          onPress={() => onStart("review")}
          testID="practice-mode-review"
        />
      </View>
      <View style={homeStyles.gridRow}>
        <FeatureCard
          area={theme.areas.planning}
          icon={MODE_ICONS.challenge}
          title={t("practice.modes.challengeTitle")}
          subtitle={t("practice.modes.challengeSubtitle")}
          onPress={() => onStart("challenge")}
          testID="practice-mode-challenge"
        />
        <FeatureCard
          area={theme.areas.ai}
          icon={MODE_ICONS.simulado}
          title={t("practice.modes.simuladoTitle")}
          subtitle={t("practice.modes.simuladoSubtitle")}
          onPress={() => onStart("simulado")}
          testID="practice-mode-simulado"
        />
      </View>
      <View
        style={[
          homeStyles.pastExamsWrap,
          {
            borderColor: theme.areas.practice.accent,
            borderRadius: theme.shape.card,
          },
        ]}
      >
        <FeatureCard
          area={theme.areas.practice}
          variant="row"
          icon="clipboard-text-outline"
          title={t("practice.pastExams.title")}
          subtitle={t("practice.pastExams.subtitle")}
          onPress={onOpenPastExams}
          testID={PAST_EXAMS_TEST_ID}
        />
      </View>
      {modesData?.nearMilestone ? <NearMilestoneLine milestone={modesData.nearMilestone} /> : null}
      {simuladoResume ? (
        <Card accessibilityLabel={t("retention.simuladoResumeTitle")}>
          <ListRow
            icon={MODE_ICONS.simulado}
            label={t("retention.simuladoResumeTitle")}
            subtitle={[
              t("retention.simuladoResumeBody"),
              t("retention.simuladoResumeMeta", simuladoResume),
            ].join(" ")}
            onPress={onResumeSimulado}
          />
        </Card>
      ) : null}
      <View
        style={[
          homeStyles.toolsCard,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            borderColor: theme.colors.outlineVariant,
            borderRadius: theme.shape.card,
          },
        ]}
      >
        <View style={homeStyles.toolsRow}>
          <Pressable
            testID={TOOLS_TEST_ID}
            onPress={onOpenTools}
            accessibilityRole="button"
            accessibilityLabel={t("practice.modes.toolsTitle")}
            accessibilityHint={t("practice.modes.toolsSubtitle")}
            style={homeStyles.toolsItem}
          >
            <Icon name={TOOLS_ICON} size={20} color={theme.areas.settings.accent} />
            <Text style={[homeStyles.toolsLabel, { color: theme.colors.onSurface }]}>
              {t("practice.modes.toolsTitle")}
            </Text>
          </Pressable>
          <View
            style={[homeStyles.toolsDivider, { backgroundColor: theme.colors.outlineVariant }]}
          />
          <Pressable
            testID={OFFLINE_TOGGLE_TEST_ID}
            onPress={() => setOfflineOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityLabel={t("offlinePack.title")}
            accessibilityState={{ expanded: offlineOpen }}
            style={homeStyles.toolsItem}
          >
            <Icon name={OFFLINE_ICON} size={20} color={theme.areas.practice.accent} />
            <Text style={[homeStyles.toolsLabel, { color: theme.colors.onSurface }]}>
              {t("practice.modes.offlineShort")}
            </Text>
            <AccordionChevron
              expanded={offlineOpen}
              size={18}
              color={theme.colors.onSurfaceMuted}
            />
          </Pressable>
        </View>
      </View>
      {/* Offline pack controls expand under the slim row; mounting
          triggers a Wi-Fi-gated top-up check, so it waits for
          modes data instead of competing with the cold hub.
          Pilot D1: keepMounted preserves that single mount (the
          check never re-fires on open/close) while the reveal
          clips/animates height; no answers render here. */}
      {modesData ? (
        <AccordionReveal expanded={offlineOpen} keepMounted spacing={theme.spacing.md}>
          <OfflinePackCard compact />
        </AccordionReveal>
      ) : null}
      <Text style={styles.footerNote}>{t("declutter.officialFirstFooter")}</Text>
    </View>
  );
}

const homeStyles = StyleSheet.create({
  gridRow: { flexDirection: "row", gap: 12 },
  pastExamsWrap: { borderWidth: 1.5, overflow: "hidden" },
  toolsCard: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4, overflow: "hidden" },
  toolsRow: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  toolsItem: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 8,
  },
  toolsDivider: { width: 1, alignSelf: "stretch", marginVertical: 8 },
  toolsLabel: { fontSize: 15, fontWeight: "700", flexShrink: 1, minWidth: 0 },
});

function moduleSubtitle(subjectName: string, meta: string): string {
  return subjectName + " · " + meta;
}

/* Setup B (Gabriel chose it 2026-12-28): grade de matérias -------
   The hub is the new generation; the setup behind it was still
   the 0.1 form (every subject as a giant row in one card, no
   pre-selection, Começar after the whole list). B follows the
   tab language instead: direct question, search, 2-column grid
   of colorful tiles (Estudar/Provas anteriores geometry) with
   the recommended choice pre-selected and checked, thin choices
   last with an honest count, "ver todas" for the long tail, and
   the summary bar pinned above the island by the Screen shell
   (questionChrome footer) so starting is always one tap.
   Desafie-se keeps subject chips above its module grid plus a
   5/10 segmented; Simulado grids the tracks (vestibulinhos
   behind "ver todas" unless chosen/searched) and folds count /
   language / essay / prediction into "Ajustar". Mode recipes,
   official/unseen-first draws and hidden answers are untouched. */

const SETUP_SEARCH_TEST_ID = "practice-setup-search";

function setupAreas(theme: ReturnType<typeof useTheme>): AreaTokens[] {
  return [
    theme.areas.practice,
    theme.areas.study,
    theme.areas.settings,
    theme.areas.planning,
    theme.areas.ai,
    theme.areas.home,
  ];
}

function chunkPairs<T>(items: readonly T[]): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += 2) {
    rows.push(items.slice(index, index + 2));
  }
  return rows;
}

function SetupTile({
  area,
  icon,
  title,
  meta,
  selected,
  recommended,
  testID,
  onPress,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  meta: string;
  selected: boolean;
  recommended: boolean;
  testID?: string | undefined;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const lowEnd = useLowEndMode();
  const press = usePressMotion({ haptic: "selection" });
  const badge = accentBadge(theme, area.accent);
  const titleColor = selected ? area.onContainer : theme.colors.onSurface;
  const metaColor = selected ? area.onContainerMuted : theme.colors.onSurfaceMuted;
  const content = (
    <View style={setupStyles.tileContent}>
      <View style={setupStyles.tileTop}>
        {theme.effects.gradientEnabled && !selected ? (
          <LinearGradient
            colors={
              lowEnd ? [area.container, area.container] : [area.gradient[0], area.gradient[1]]
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={setupStyles.tileBadge}
          >
            <Icon name={icon} size={20} color={area.onContainer} />
          </LinearGradient>
        ) : (
          <View
            style={[
              setupStyles.tileBadge,
              selected
                ? {
                    backgroundColor: area.glassSurface,
                    borderWidth: theme.effects.glassBorderWidth,
                    borderColor: area.glassBorder,
                  }
                : {
                    backgroundColor: badge.backgroundColor,
                    borderWidth: 1,
                    borderColor: badge.borderColor,
                  },
            ]}
          >
            <Icon name={icon} size={20} color={selected ? area.onContainer : area.accent} />
          </View>
        )}
        {selected ? (
          <View
            style={[setupStyles.tileCheck, { backgroundColor: area.onContainer }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Icon name="check" size={16} color={area.container} />
          </View>
        ) : recommended ? (
          <Text
            style={[
              setupStyles.tileRecommended,
              { color: area.accent, fontSize: typography.caption },
            ]}
          >
            {t("practice.modes.setupRecommended")}
          </Text>
        ) : null}
      </View>
      <View style={setupStyles.tileTexts}>
        <Text
          numberOfLines={2}
          style={[
            setupStyles.tileTitle,
            {
              color: titleColor,
              fontSize: typography.label + 2,
              lineHeight: (typography.label + 2) * 1.2,
            },
          ]}
        >
          {title}
        </Text>
        <Text
          numberOfLines={2}
          style={[
            setupStyles.tileMeta,
            {
              color: metaColor,
              fontSize: typography.caption,
              lineHeight: typography.caption * typography.lineHeightMultiplier,
            },
          ]}
        >
          {meta}
        </Text>
      </View>
    </View>
  );
  return (
    <Pressable
      {...press.handlers}
      testID={testID}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={[title, meta, recommended ? t("practice.modes.setupRecommended") : null]
        .filter(Boolean)
        .join(". ")}
      style={setupStyles.tilePressable}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        {selected ? (
          <LinearGradient
            colors={
              theme.effects.gradientEnabled && !lowEnd
                ? [area.gradient[0], area.gradient[1]]
                : [area.container, area.container]
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              setupStyles.tileSurface,
              {
                borderRadius: theme.shape.card,
                borderCurve: theme.effects.cornerCurve,
                borderWidth: theme.effects.cardBorderWidth,
                borderColor: theme.effects.translucent
                  ? theme.colors.glassBorder
                  : theme.colors.outlineVariant,
              },
            ]}
          >
            {content}
          </LinearGradient>
        ) : (
          <GlassSurface
            style={{
              ...setupStyles.tileSurface,
              borderRadius: theme.shape.card,
              borderCurve: theme.effects.cornerCurve,
              borderWidth: theme.effects.cardBorderWidth,
              borderColor: theme.effects.translucent
                ? theme.colors.glassBorder
                : theme.colors.outlineVariant,
              backgroundColor: theme.colors.surfaceContainerLow,
            }}
          >
            {content}
          </GlassSurface>
        )}
      </Animated.View>
    </Pressable>
  );
}

const setupStyles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  modeLabel: { fontWeight: "700" },
  question: { fontWeight: "800" },
  grid: { gap: 12 },
  gridRow: { flexDirection: "row", gap: 12 },
  tilePressable: { flex: 1, minWidth: 0, minHeight: 118 },
  tileSurface: { flex: 1, minHeight: 118, overflow: "hidden" },
  tileContent: {
    flex: 1,
    padding: 14,
    justifyContent: "space-between",
    gap: 12,
  },
  tileTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tileBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  tileCheck: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  tileRecommended: { fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6 },
  tileTexts: { gap: 3, minWidth: 0 },
  tileTitle: { fontWeight: "800" },
  tileMeta: { fontWeight: "500", fontVariant: ["tabular-nums"] },
  chipScroll: { flexDirection: "row", gap: 8, paddingVertical: 4 },
  seeAllWrap: { alignItems: "center" },
});

function ModeSetup({
  mode,
  modesData,
  onBack,
  onStart,
}: {
  mode: PracticeMode;
  modesData: PracticeModesData;
  onBack: () => void;
  onStart: (selection: ModeSelection) => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const pathname = usePathname();
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  // Attempts carry no subject/topic: resolve both through the
  // question they answered (local bank rows only — a seed question
  // answered once is banked by then).
  const attemptFacts = useMemo(() => {
    const questionById = new Map(modesData.practice.questions.map((q) => [q.id, q]));
    return modesData.practice.attempts.flatMap((attempt) => {
      const question = questionById.get(attempt.questionId);
      return question
        ? [
            {
              subjectId: question.subjectId,
              topicId: question.topicId,
              answeredAt: attempt.answeredAt,
            },
          ]
        : [];
    });
  }, [modesData]);
  const recommendedSubjectId = useMemo(
    () =>
      recommendedFixationSubjectId(
        modesData.practice.subjects,
        modesData.subjectQuestionCounts,
        attemptFacts,
      ),
    [modesData, attemptFacts],
  );
  const recommendedTopicId = useMemo(
    () =>
      recommendedChallengeTopicId(
        modesData.modules,
        attemptFacts,
        new Map(modesData.practice.topics.map((topic) => [topic.id, topic.parentTopicId])),
      ),
    [modesData, attemptFacts],
  );
  const recommendedTrackId = useMemo(
    () =>
      recommendedSimuladoTrackId(
        modesData.tracks.map((entry) => ({
          id: entry.track.id,
          group: entry.track.group ?? "",
        })),
        modesData.goalTrackId,
      ),
    [modesData],
  );

  const [subjectId, setSubjectId] = usePreservedState<string | null>(
    `modeSetup:${mode}:subjectId`,
    () => recommendedSubjectId,
  );
  const [moduleSubjectId, setModuleSubjectId] = usePreservedState<string | null>(
    `modeSetup:${mode}:moduleSubjectId`,
    () =>
      modesData.modules.find((module) => module.topicId === recommendedTopicId)?.subjectId ??
      modesData.modules[0]?.subjectId ??
      null,
  );
  const [topicId, setTopicId] = usePreservedState<string | null>(
    `modeSetup:${mode}:topicId`,
    () => recommendedTopicId,
  );
  const [trackId, setTrackId] = usePreservedState<string | null>(
    `modeSetup:${mode}:trackId`,
    () => recommendedTrackId,
  );
  const [challengeCount, setChallengeCount] = usePreservedState(
    `modeSetup:${mode}:challengeCount`,
    "5",
  );
  const [simuladoCount, setSimuladoCount] = usePreservedState(
    `modeSetup:${mode}:simuladoCount`,
    "40",
  );
  // Slice 6: língua estrangeira choice + essay slot in simulado.
  const [language, setLanguage] = usePreservedState(`modeSetup:${mode}:language`, "ingles");
  const [includeEssay, setIncludeEssay] = usePreservedState(
    `modeSetup:${mode}:includeEssay`,
    "yes",
  );
  // Learning loops calibration: optional score prediction (percent
  // bucket), never blocking and never changing the simulado draw.
  const [predictionPercent, setPredictionPercent] = usePreservedState(
    `modeSetup:${mode}:predictionPercent`,
    "skip",
  );

  // Android back from setup returns to the modes home.
  useBackHandler(BACK_PRIORITY.view, () => {
    onBack();
    return true;
  });

  const areas = setupAreas(theme);
  const areaOf = (index: number) => areas[index % areas.length] ?? theme.areas.study;

  // A preserved choice from an older profile state may point at a
  // subject/module/track that no longer exists: fall back to the
  // recommendation instead of opening with nothing selected.
  const effectiveSubjectId = modesData.practice.subjects.some((s) => s.id === subjectId)
    ? subjectId
    : recommendedSubjectId;
  const effectiveTopicId = modesData.modules.some((m) => m.topicId === topicId)
    ? topicId
    : recommendedTopicId;
  const moduleSubjects = modesData.practice.subjects.filter((subject) =>
    modesData.modules.some((module) => module.subjectId === subject.id),
  );
  const effectiveModuleSubjectId = moduleSubjects.some((s) => s.id === moduleSubjectId)
    ? moduleSubjectId
    : (modesData.modules.find((m) => m.topicId === effectiveTopicId)?.subjectId ??
      moduleSubjects[0]?.id ??
      null);
  const effectiveTrackId = modesData.tracks.some((entry) => entry.track.id === trackId)
    ? trackId
    : recommendedTrackId;

  const selectedSubject = modesData.practice.subjects.find((s) => s.id === effectiveSubjectId);
  const selectedModule = modesData.modules.find((m) => m.topicId === effectiveTopicId);
  const selectedTrack = modesData.tracks.find((entry) => entry.track.id === effectiveTrackId);
  const institution = institutionForTrack(effectiveTrackId);

  const title =
    mode === "fixation"
      ? t("practice.modes.fixationTitle")
      : mode === "challenge"
        ? t("practice.modes.challengeTitle")
        : t("practice.modes.simuladoTitle");
  const question =
    mode === "fixation"
      ? t("practice.modes.setupFixationQuestion")
      : mode === "challenge"
        ? t("practice.modes.setupChallengeQuestion")
        : t("practice.modes.setupSimuladoQuestion");
  const recipe =
    mode === "fixation"
      ? t("practice.modes.setupFixationRecipe")
      : mode === "challenge"
        ? t("practice.modes.setupChallengeRecipe")
        : t("practice.modes.setupSimuladoRecipe");

  const canStart =
    mode === "fixation"
      ? effectiveSubjectId !== null
      : mode === "challenge"
        ? effectiveTopicId !== null
        : effectiveTrackId !== null;
  const summaryTitle =
    mode === "fixation"
      ? (selectedSubject?.name ?? title)
      : mode === "challenge"
        ? (selectedModule?.topicName ?? title)
        : selectedTrack
          ? catalogName(selectedTrack.track.name, locale)
          : title;
  const summarySubtitle =
    mode === "fixation"
      ? t("practice.modes.setupSummaryFixation")
      : mode === "challenge"
        ? t("practice.modes.setupSummaryChallenge", {
            count: Number(challengeCount),
            time: challengeCount === "10" ? "1h20" : "40 min",
          })
        : institution
          ? vestibulinhoFormatLine(institution, t)
          : t("practice.modes.setupSummarySimulado", { count: Number(simuladoCount) });

  const startSelected = () => {
    if (mode === "fixation" && effectiveSubjectId) onStart({ subjectId: effectiveSubjectId });
    else if (mode === "challenge" && effectiveTopicId)
      onStart({ topicId: effectiveTopicId, count: Number(challengeCount) });
    else if (mode === "simulado" && effectiveTrackId)
      onStart({
        trackId: effectiveTrackId,
        count: institution ? institution.format.questions : Number(simuladoCount),
        language: language === "espanhol" ? "espanhol" : "ingles",
        includeEssay: includeEssay === "yes",
        predictedCorrect:
          predictionPercent === "skip"
            ? null
            : Math.round(
                ((institution ? institution.format.questions : Number(simuladoCount)) *
                  Number(predictionPercent)) /
                  100,
              ),
      });
  };
  const startRef = useRef(startSelected);
  startRef.current = startSelected;

  // Fixed summary bar above the island (Screen shell footer slot,
  // same pin as the session Responder; island untouched). The
  // header stays: this is a setup, not a running question.
  // Focus-owned: switching tabs with the setup open must not
  // carry the bar onto other screens.
  const setupChrome = useMemo<QuestionChrome>(
    () => ({
      pathname,
      hideHeader: false,
      footer: {
        label: t("practice.modes.setupStartNamed", { name: summaryTitle }),
        actionLabel: t("practice.modes.setupStart"),
        summaryTitle,
        summarySubtitle,
        busy: false,
        disabled: !canStart,
        testID: "practice-mode-start",
        onPress: () => startRef.current(),
      },
    }),
    [pathname, summaryTitle, summarySubtitle, canStart, t],
  );
  useOwnedQuestionChrome(setupChrome);

  const seeAllButton = (label: string) => (
    <View style={setupStyles.seeAllWrap}>
      <AppButton
        label={expanded ? t("practice.modes.setupSeeLess") : label}
        icon={expanded ? "chevron-up" : "chevron-down"}
        variant="tonal"
        onPress={() => setExpanded((open) => !open)}
      />
    </View>
  );

  const fixationGrid = () => {
    const ordered = orderSetupTiles(modesData.practice.subjects, {
      idOf: (subject) => subject.id,
      countOf: (subject) => modesData.subjectQuestionCounts[subject.id] ?? 0,
      thinBelow: FIXATION_SESSION_SIZE,
      firstId: recommendedSubjectId,
    });
    const window = setupGridWindow(ordered, {
      search,
      expanded,
      selectedId: effectiveSubjectId,
      idOf: (subject) => subject.id,
      searchTextOf: (subject) => subject.name,
    });
    if (window.searching && window.matchCount === 0) {
      return (
        <EmptyState
          icon="magnify"
          title={t("practice.modes.setupNoResultsSubject")}
          body={t("practice.modes.setupNoResultsBody")}
        />
      );
    }
    return (
      <>
        <View style={setupStyles.grid} accessibilityRole="radiogroup">
          {chunkPairs(window.visible).map((row) => (
            <View key={row.map((subject) => subject.id).join(":")} style={setupStyles.gridRow}>
              {row.map((subject) => {
                const count = modesData.subjectQuestionCounts[subject.id] ?? 0;
                const meta = [
                  t("practice.modes.fixationMeta", { count }),
                  count < FIXATION_SESSION_SIZE ? t("practice.modes.setupThin") : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <SetupTile
                    key={subject.id}
                    area={areaOf(modesData.practice.subjects.indexOf(subject))}
                    icon={profileSubjectIcon(subject)}
                    title={subject.name}
                    meta={meta}
                    selected={effectiveSubjectId === subject.id}
                    recommended={recommendedSubjectId === subject.id}
                    testID={"fixation-subject-" + modesData.practice.subjects.indexOf(subject)}
                    onPress={() => {
                      Keyboard.dismiss();
                      setSubjectId(subject.id);
                    }}
                  />
                );
              })}
              {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
            </View>
          ))}
        </View>
        {window.hiddenCount > 0 || (expanded && !window.searching && window.matchCount > 6)
          ? seeAllButton(t("practice.modes.setupSeeAllSubjects"))
          : null}
      </>
    );
  };

  const challengeGrid = () => {
    const subjectModules = orderSetupTiles(
      modesData.modules.filter((module) => module.subjectId === effectiveModuleSubjectId),
      {
        idOf: (module) => module.topicId,
        countOf: (module) => module.hardCount,
        thinBelow: CHALLENGE_MIN_HARD,
        firstId: recommendedTopicId,
      },
    );
    const window = setupGridWindow(subjectModules, {
      search,
      expanded,
      selectedId: effectiveTopicId,
      idOf: (module) => module.topicId,
      searchTextOf: (module) => `${module.topicName} ${module.subjectName}`,
    });
    return (
      <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={setupStyles.chipScroll} accessibilityRole="radiogroup">
            {moduleSubjects.map((subject, index) => (
              <Chip
                key={subject.id}
                label={subject.name}
                icon={profileSubjectIcon(subject)}
                selected={effectiveModuleSubjectId === subject.id}
                accessibilityRole="radio"
                position={{ index, total: moduleSubjects.length }}
                onPress={() => {
                  setModuleSubjectId(subject.id);
                  setSearch("");
                  setExpanded(false);
                  // Automation-first: switching subject pre-selects
                  // its first viable module, never a dead Começar.
                  const next = orderSetupTiles(
                    modesData.modules.filter((module) => module.subjectId === subject.id),
                    {
                      idOf: (module) => module.topicId,
                      countOf: (module) => module.hardCount,
                      thinBelow: CHALLENGE_MIN_HARD,
                      firstId: null,
                    },
                  )[0];
                  if (next) setTopicId(next.topicId);
                }}
              />
            ))}
          </View>
        </ScrollView>
        {window.searching && window.matchCount === 0 ? (
          <EmptyState
            icon="magnify"
            title={t("practice.modes.setupNoResultsModule")}
            body={t("practice.modes.setupNoResultsBody")}
          />
        ) : (
          <>
            <View style={setupStyles.grid} accessibilityRole="radiogroup">
              {chunkPairs(window.visible).map((row) => (
                <View
                  key={row.map((module) => module.topicId).join(":")}
                  style={setupStyles.gridRow}
                >
                  {row.map((module) => {
                    const meta = [
                      moduleSubtitle(
                        module.subjectName,
                        t("practice.modes.challengeMeta", { count: module.hardCount }),
                      ),
                      module.hardCount < CHALLENGE_MIN_HARD ? t("practice.modes.setupThin") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <SetupTile
                        key={module.topicId}
                        area={areaOf(modesData.modules.indexOf(module))}
                        icon={profileModuleIcon(module.subjectName, module.topicName)}
                        title={module.topicName}
                        meta={meta}
                        selected={effectiveTopicId === module.topicId}
                        recommended={recommendedTopicId === module.topicId}
                        onPress={() => {
                          Keyboard.dismiss();
                          setTopicId(module.topicId);
                        }}
                      />
                    );
                  })}
                  {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
                </View>
              ))}
            </View>
            {window.hiddenCount > 0 || (expanded && !window.searching && window.matchCount > 6)
              ? seeAllButton(t("practice.modes.setupSeeAllModules"))
              : null}
          </>
        )}
        <View style={styles.actions}>
          <Text style={styles.label}>{t("practice.modes.challengeCount")}</Text>
          <Segmented
            accessibilityLabel={t("practice.modes.challengeCount")}
            options={[
              { value: "5", label: t("practice.modes.challengeOption5") },
              { value: "10", label: t("practice.modes.challengeOption10") },
            ]}
            value={challengeCount}
            onChange={setChallengeCount}
          />
        </View>
      </>
    );
  };

  const trackTile = (entry: (typeof modesData.tracks)[number]) => {
    const entryInstitution = institutionForTrack(entry.track.id);
    const meta = entryInstitution
      ? vestibulinhoFormatLine(entryInstitution, t)
      : [
          t("practice.modes.simuladoMeta", { count: entry.questionCount }),
          entry.questionCount < SIMULADO_MIN_QUESTIONS ? t("practice.modes.setupThin") : null,
        ]
          .filter(Boolean)
          .join(" · ");
    return (
      <SetupTile
        key={entry.track.id}
        area={areaOf(modesData.tracks.indexOf(entry))}
        icon={entry.track.icon}
        title={catalogName(entry.track.name, locale)}
        meta={meta}
        selected={effectiveTrackId === entry.track.id}
        recommended={recommendedTrackId === entry.track.id}
        testID={"simulado-track-" + modesData.tracks.indexOf(entry)}
        onPress={() => {
          Keyboard.dismiss();
          setTrackId(entry.track.id);
        }}
      />
    );
  };

  const simuladoGrid = () => {
    const regular = orderSetupTiles(
      modesData.tracks.filter((entry) => entry.track.group !== "vestibulinhos"),
      {
        idOf: (entry) => entry.track.id,
        countOf: (entry) => entry.questionCount,
        thinBelow: SIMULADO_MIN_QUESTIONS,
        firstId: recommendedTrackId,
      },
    );
    const vestibulinhos = orderSetupTiles(
      modesData.tracks.filter((entry) => entry.track.group === "vestibulinhos"),
      {
        idOf: (entry) => entry.track.id,
        countOf: (entry) => entry.questionCount,
        thinBelow: SIMULADO_MIN_QUESTIONS,
        firstId: recommendedTrackId,
      },
    );
    const searchTextOf = (entry: (typeof modesData.tracks)[number]) =>
      catalogName(entry.track.name, locale);
    const regularWindow = setupGridWindow(regular, {
      search,
      expanded: true,
      selectedId: effectiveTrackId,
      idOf: (entry) => entry.track.id,
      searchTextOf,
    });
    const vestibulinhoWindow = setupGridWindow(vestibulinhos, {
      search,
      expanded: true,
      selectedId: effectiveTrackId,
      idOf: (entry) => entry.track.id,
      searchTextOf,
    });
    const searching = regularWindow.searching;
    const showVestibulinhos =
      searching || expanded || vestibulinhos.some((entry) => entry.track.id === effectiveTrackId);
    if (searching && regularWindow.matchCount + vestibulinhoWindow.matchCount === 0) {
      return (
        <EmptyState
          icon="magnify"
          title={t("practice.modes.setupNoResultsTrack")}
          body={t("practice.modes.setupNoResultsBody")}
        />
      );
    }
    const gridOf = (entries: typeof regular) => (
      <View style={setupStyles.grid} accessibilityRole="radiogroup">
        {chunkPairs(entries).map((row) => (
          <View key={row.map((entry) => entry.track.id).join(":")} style={setupStyles.gridRow}>
            {row.map(trackTile)}
            {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ))}
      </View>
    );
    return (
      <>
        {regularWindow.visible.length > 0 ? gridOf(regularWindow.visible) : null}
        {showVestibulinhos && vestibulinhoWindow.visible.length > 0 ? (
          <>
            <SectionHeader
              title={t("vestibulinho.sectionTitle")}
              icon="school-outline"
              subtitle={t("vestibulinho.sectionSubtitle")}
            />
            {gridOf(vestibulinhoWindow.visible)}
          </>
        ) : null}
        {!searching &&
        vestibulinhos.length > 0 &&
        !vestibulinhos.some((entry) => entry.track.id === effectiveTrackId)
          ? seeAllButton(t("practice.modes.setupSeeAllTracks"))
          : null}
        {selectedTrack && selectedTrack.missingSubjectNames.length > 0 ? (
          <Notice
            tone="warning"
            icon="information-outline"
            text={t("practice.modes.simuladoMissing", {
              names: selectedTrack.missingSubjectNames.join(", "),
            })}
          />
        ) : null}
        {institution ? <VestibulinhoCard institution={institution} /> : null}
        <View style={styles.actions}>
          <AppButton
            label={t("practice.modes.setupAdjust")}
            icon="chevron-down"
            expanded={adjustOpen}
            variant="tonal"
            onPress={() => setAdjustOpen((open) => !open)}
          />
          <AccordionReveal expanded={adjustOpen} spacing={theme.spacing.md}>
            <Card>
              {!institution ? (
                <>
                  <ChipRow
                    label={t("practice.modes.simuladoCount")}
                    options={["40", "50", "60"].map((value) => ({
                      value,
                      label: t("practice.modes.simuladoOption", { count: Number(value) }),
                    }))}
                    selected={simuladoCount}
                    onSelect={setSimuladoCount}
                  />
                  <ChipRow
                    label={t("content.languageChoice")}
                    options={[
                      { value: "ingles", label: t("content.languageIngles") },
                      { value: "espanhol", label: t("content.languageEspanhol") },
                    ]}
                    selected={language}
                    onSelect={setLanguage}
                  />
                  <ChipRow
                    label={t("content.simuladoEssay")}
                    options={[
                      { value: "yes", label: t("content.simuladoEssayYes") },
                      { value: "no", label: t("content.simuladoEssayNo") },
                    ]}
                    selected={includeEssay}
                    onSelect={setIncludeEssay}
                  />
                </>
              ) : null}
              <SectionHeader
                title={t("learningLoops.calibration.predictTitle")}
                icon="target"
                subtitle={t("learningLoops.calibration.predictPrompt")}
              />
              <ChipRow
                options={[
                  { value: "skip", label: t("learningLoops.calibration.predictSkip") },
                  ...["40", "60", "80"].map((value) => {
                    const total = institution
                      ? institution.format.questions
                      : Number(simuladoCount);
                    return {
                      value,
                      label: t("learningLoops.calibration.predictOption", {
                        count: Math.round((total * Number(value)) / 100),
                        total,
                      }),
                    };
                  }),
                ]}
                selected={predictionPercent}
                onSelect={setPredictionPercent}
              />
            </Card>
          </AccordionReveal>
        </View>
      </>
    );
  };

  const searchPlaceholder =
    mode === "fixation"
      ? t("practice.modes.setupSearchSubject")
      : mode === "challenge"
        ? t("practice.modes.setupSearchModule")
        : t("practice.modes.setupSearchTrack");

  return (
    <View style={styles.sections}>
      <View style={setupStyles.topRow}>
        <SectionBack onBack={onBack} label={t("practice.modes.backToModes")} />
        <Text
          style={[
            setupStyles.modeLabel,
            { color: theme.colors.onSurfaceMuted, fontSize: typography.label },
          ]}
        >
          {title}
        </Text>
      </View>
      <View style={styles.actions}>
        <Text
          style={[
            setupStyles.question,
            {
              color: theme.colors.onSurface,
              fontSize: typography.title,
              lineHeight: typography.title * typography.lineHeightMultiplier,
            },
          ]}
          accessibilityRole="header"
        >
          {question}
        </Text>
        <Text style={styles.body}>{recipe}</Text>
      </View>
      <TextField
        value={search}
        onChangeText={setSearch}
        placeholder={searchPlaceholder}
        label={searchPlaceholder}
        icon="magnify"
        testID={SETUP_SEARCH_TEST_ID}
      />
      {mode === "fixation" ? fixationGrid() : null}
      {mode === "challenge" ? challengeGrid() : null}
      {mode === "simulado" ? simuladoGrid() : null}
    </View>
  );
}

/* Preparing ----------------------------------------------------------------- */

function PreparingView({
  mode,
  progress,
  onCancel,
}: {
  mode: PracticeMode;
  progress: PrepareProgress | null;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  // M4: Android back cancels the preparation (fill chain aborts,
  // banked questions stay) instead of being swallowed.
  useBackHandler(BACK_PRIORITY.session, () => {
    onCancel();
    return true;
  });
  const styles = useLearningStyles();
  const theme = useTheme();
  const phaseKey =
    progress?.phase === "expanded"
      ? "practice.modes.preparingExpanded"
      : progress?.phase === "enem"
        ? "practice.modes.preparingEnem"
        : progress?.phase === "unofficial"
          ? "practice.modes.preparingUnofficial"
          : progress?.phase === "opentdb"
            ? "practice.modes.preparingOpentdb"
            : progress?.phase === "ai"
              ? "practice.modes.preparingAi"
              : "practice.modes.preparingPool";
  return (
    <Card>
      <GlassIconTile area={theme.areas.practice} icon={MODE_ICONS[mode]} />
      <Text style={styles.heading} accessibilityRole="header">
        {t("practice.modes.preparing")}
      </Text>
      <Text style={styles.body} accessibilityLiveRegion="polite">
        {t(phaseKey)}
      </Text>
      {progress ? (
        <>
          <ProgressBar
            value={progress.target > 0 ? progress.have / progress.target : 0}
            accessibilityLabel={t("practice.modes.preparingProgress", {
              have: progress.have,
              target: progress.target,
            })}
          />
          <Text style={styles.caption}>
            {t("practice.modes.preparingProgress", {
              have: progress.have,
              target: progress.target,
            })}
          </Text>
        </>
      ) : null}
      <DelayedSkeleton rows={2} />
      <AppButton
        label={t("practice.preparingCancel")}
        icon="close"
        variant="ghost"
        onPress={onCancel}
      />
    </Card>
  );
}

/* Session ------------------------------------------------------------------- */

/**
 * Print question header (generator screen_questao, PW920 / 2.23):
 * plain back chevron + 18sp bold mode title + "3 de 5" counter,
 * then an 11dp g-gradient progress bar on the ELEV track.
 * Fill springs on the native driver (scaleX, transform origin
 * left); reduced motion / low-end set it instantly.
 */
function SessionHeader({
  title,
  counter,
  progressLabel,
  fraction,
  timerLabel,
  timerUrgent,
  backLabel,
  onBack,
  navigatorLabel,
  navigatorAccessibilityLabel,
  onNavigator,
  finishAccessibilityLabel,
  onFinish,
}: {
  title: string;
  counter: string;
  progressLabel: string;
  fraction: number;
  timerLabel: string | null;
  timerUrgent: boolean;
  backLabel: string;
  onBack: () => void;
  /** Responder A+C+B: short visible "Mapa" beside the counter;
   * the full sentence rides accessibilityLabel only. */
  navigatorLabel?: string | null;
  navigatorAccessibilityLabel?: string | null;
  onNavigator?: (() => void) | undefined;
  /** Quiet terminal action in the header, separated from the
   * frequent Anterior/Próxima footer (Gabriel, 2026-12-30). */
  finishAccessibilityLabel?: string | null;
  onFinish?: (() => void) | undefined;
}) {
  const theme = useTheme();
  const clamped = Math.max(0, Math.min(1, fraction));
  const animated = useRef(new Animated.Value(clamped)).current;
  useEffect(() => {
    const animation = Animated.spring(animated, {
      toValue: clamped,
      damping: 22,
      stiffness: 260,
      mass: 1,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [animated, clamped]);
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
          testID="session-counter"
          style={[headerStyles.counter, { color: theme.colors.onSurfaceMuted }]}
        >
          {counter}
        </Text>
        {onFinish ? (
          <Pressable
            testID="session-finish"
            onPress={onFinish}
            accessibilityRole="button"
            accessibilityLabel={finishAccessibilityLabel ?? undefined}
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
        {navigatorLabel && onNavigator ? (
          <Pressable
            testID="session-navigator"
            onPress={onNavigator}
            accessibilityRole="button"
            accessibilityLabel={navigatorAccessibilityLabel ?? navigatorLabel}
            hitSlop={4}
            style={[
              headerStyles.navigator,
              {
                backgroundColor: theme.colors.surfaceContainerHigh,
                borderColor: theme.colors.outlineVariant,
              },
            ]}
          >
            <Icon name="format-list-numbered" size={18} color={theme.colors.onSurface} />
            <Text style={[headerStyles.navigatorLabel, { color: theme.colors.onSurface }]}>
              {navigatorLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View
        style={[headerStyles.track, { backgroundColor: theme.colors.surfaceContainerHigh }]}
        accessibilityRole="progressbar"
        accessibilityLabel={progressLabel}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      >
        <Animated.View
          style={[headerStyles.fill, { transform: [{ scaleX: animated }] }]}
          pointerEvents="none"
        >
          <LinearGradient
            colors={
              theme.effects.brandGradientEnabled
                ? [goStudyBrand.gGradient[0], goStudyBrand.gGradient[1]]
                : [theme.colors.primary, theme.colors.primary]
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>
    </View>
  );
}

const headerStyles = StyleSheet.create({
  wrap: { gap: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 32 },
  back: {
    width: 32,
    height: 48,
    marginVertical: -8,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  title: { flex: 1, minWidth: 0, fontSize: 18, fontWeight: "700" },
  timer: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  counter: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  navigator: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  navigatorLabel: { fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] },
  finish: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
  },
  track: { height: 11, borderRadius: 999, overflow: "hidden" },
  fill: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 999,
    overflow: "hidden",
    transformOrigin: "0% 50%",
  },
});

const extrasRowStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
});

function SessionView({
  session,
  selection,
  examId,
  resume,
  modesData,
  onQuit,
  onFinish,
}: {
  session: PreparedSession;
  selection: ModeSelection;
  examId: string | null;
  resume?: SessionResume | undefined;
  modesData: PracticeModesData;
  onQuit: () => void;
  onFinish: (result: SessionResult) => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const pathname = usePathname();
  const immediate = feedbackTiming(session.mode) === "immediate";

  const [index, setIndex] = useState(resume?.index ?? 0);
  // Pilot A1: direction of the last question swap (+1 advance,
  // -1 back, navigator jumps by sign); same question keeps it and
  // QuestionSwap does not animate on an unchanged key.
  const [swapDirection, setSwapDirection] = useState<QuestionSwapDirection>(1);
  const [drafts, setDrafts] = useState<Record<string, AnswerDraft>>(() => ({
    ...Object.fromEntries(session.questions.map((q) => [q.id, emptyDraft(q)])),
    ...(resume?.drafts ?? {}),
  }));
  const [attempts, setAttempts] = useState<Record<string, Attempt | null>>(resume?.attempts ?? {});
  const [essayRevealed, setEssayRevealed] = useState(false);
  const [needsAnswer, setNeedsAnswer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confidences, setConfidences] = useState<Record<string, ConfidenceValue>>(
    resume?.confidences ?? {},
  );
  // Responder A+C+B exam state: marked-for-review flags, sheets,
  // inline save failure (draft kept, retry inline — no Alert).
  const [markedIds, setMarkedIds] = useState<ReadonlySet<string>>(
    () => new Set(resume?.markedIds ?? []),
  );
  const [exitOpen, setExitOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveRetryRef = useRef<(() => void) | null>(null);
  const failSave = useCallback((retry: () => void) => {
    saveRetryRef.current = retry;
    setSaveFailed(true);
  }, []);
  // Exam auto-save: complete drafts queue here and flush debounced
  // + serialized, so selecting never waits and changing an answer
  // never races an older save over a newer one.
  const examPendingRef = useRef(new Map<string, AnswerDraft>());
  const examSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const examSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [examSaving, setExamSaving] = useState(false);
  const [examSavedForId, setExamSavedForId] = useState<string | null>(null);
  // Learning loops: repair-retry sessions per question, repaired ids,
  // and the worked-example ladder gate before Fixação.
  const [repairSessions, setRepairSessions] = useState<Record<string, RepairSession>>({});
  const [repairedIds, setRepairedIds] = useState<string[]>([]);
  const [ladderDone, setLadderDone] = useState(false);
  const ladderPlan = useMemo(() => {
    if (session.mode !== "fixation" || !selection.subjectId || resume) return null;
    const mastery = modesData.ladderMasteryBySubject.get(selection.subjectId);
    if (!mastery) return null;
    const sessionIds = new Set(session.questions.map((q) => q.id));
    const plan = buildWorkedExampleLadder({
      questions: modesData.practice.questions.filter((q) => !sessionIds.has(q.id)),
      mastery,
      skill: { subjectId: selection.subjectId },
    });
    return plan.steps.some((step) => step.kind !== "independent") ? plan : null;
  }, [modesData, resume, selection.subjectId, session.mode, session.questions]);
  const [hintLevels, setHintLevels] = useState<Record<string, number>>({});
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(
    resume?.paused && resume.remainingSeconds != null
      ? resume.remainingSeconds
      : session.timeLimitSeconds,
  );
  // Sessão viva Now Bar pause: freezing shifts the deadline on
  // resume, so paused time never counts against the student.
  // Responder A+C+B: a paused resume reopens paused, question
  // hidden, remaining time exactly as persisted.
  const [paused, setPaused] = useState(Boolean(resume?.paused));
  const pausedAtRef = useRef<number | null>(resume?.paused ? Date.now() : null);
  const setNowBar = useUiStore((state) => state.setNowBar);
  const startedAt = useRef(
    resume?.paused && resume.remainingSeconds != null && session.timeLimitSeconds !== null
      ? Date.now() - (session.timeLimitSeconds - resume.remainingSeconds) * 1000
      : resume
        ? Date.parse(resume.startedAt)
        : Date.now(),
  );
  const questionStartedAt = useRef(Date.now());
  const examIdRef = useRef<string | null>(examId);
  const finishingRef = useRef(false);
  const stateRef = useRef({ attempts, drafts, index });
  stateRef.current = { attempts, drafts, index };

  // Figures download on demand (none preinstalled): prefetch this
  // session's figures once on mount. The service gates itself —
  // data saver blocks it, and by default it only runs on
  // Wi-Fi/Ethernet; on mobile data each figure loads when its
  // question opens (tap-to-load under data saver).
  useEffect(() => {
    // Let the first question paint before background figure work
    // competes for JS/network/memory with rendering + seed warmup.
    const timer = setTimeout(() => {
      // Lag fix (Gabriel, 2026-12-31): prefetching up to 40
      // figures (download + base64 decode + write each) during
      // the exam competed with rendering/answering. Only the
      // opening stretch; later figures load on demand when
      // their question opens, as designed.
      void prefetchQuestionImages(
        session.questions
          .slice(0, 12)
          .flatMap((q) => [q.prompt, ...(q.type === "multiple_choice" ? q.payload.options : [])]),
        { limit: 12 },
      );
    }, 1500);
    return () => clearTimeout(timer);
  }, [session.questions]);

  // R1.2: persist the exact position on every change (device-local;
  // own drafts only, never gabaritos). Finishing clears it below;
  // quitting keeps it so Continuar de onde parei can reopen here.
  useEffect(() => {
    saveResumeStateSoon({
      kind: "practice",
      mode: session.mode,
      selection: selection as Record<string, unknown>,
      questionIds: session.questions.map((q) => q.id),
      index,
      drafts: drafts as Record<string, unknown>,
      attemptIds: Object.fromEntries(
        Object.entries(attempts)
          .filter(([, entry]) => entry !== null)
          .map(([id, entry]) => [id, entry!.id]),
      ),
      examId,
      // While paused, shift startedAt by the paused span so even a
      // loader without the extras sees the remaining time from the
      // save moment instead of an already-expired deadline; the
      // extras below carry the exact frozen remaining time.
      startedAt: new Date(
        startedAt.current +
          (paused && pausedAtRef.current !== null ? Date.now() - pausedAtRef.current : 0),
      ).toISOString(),
      timeLimitSeconds: session.timeLimitSeconds,
      partial: session.partial,
      targetCount: session.targetCount,
      dateKey: session.dateKey,
      updatedAt: new Date().toISOString(),
      // Responder A+C+B extras (see resumeExtras): confidence,
      // marked-for-review and paused remaining time persist beside
      // the pointer; old resumes without them still load.
      confidences,
      markedIds: [...markedIds],
      remainingSeconds: paused ? remaining : null,
      paused,
    } as Parameters<typeof saveResumeStateSoon>[0]);
    // `remaining` is read at pause/save moments only; ticking it
    // into deps would rewrite the pointer every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempts, confidences, drafts, examId, index, markedIds, paused, selection, session]);

  const question = session.questions[index]!;
  // Crash breadcrumb (local diagnostics only, no content): if the
  // process reloads/crashes while loading a question, the last
  // question_rendered entry names it exactly instead of guesswork.
  const questionTexts = [
    question.prompt,
    ...(question.type === "multiple_choice" ? question.payload.options : []),
  ];
  const questionImageCount = questionTexts.reduce(
    (sum, text) => sum + (text.match(/\.(?:png|jpe?g|gif|webp)(?:[?#\s)\]]|$)/gi) ?? []).length,
    0,
  );
  const questionChars = questionTexts.reduce((sum, text) => sum + text.length, 0);
  // Figure-dense/long questions swap with a 140ms fade and no
  // exiting overlay duplicating every RichImage (Pilot A1);
  // COTUCA reload audit 2026-12-26.
  const questionHeavy = questionImageCount >= 2 || questionChars > 2500;
  useEffect(() => {
    logDiagnostic(
      "info",
      "question_rendered",
      undefined,
      `${session.mode} ${index + 1}/${session.questions.length} id=${question.id} banca=${question.banca ?? "-"} year=${question.examYear ?? "-"} chars=${questionChars} images=${questionImageCount} heavy=${questionHeavy ? 1 : 0}`,
    );
  }, [
    index,
    question,
    questionChars,
    questionHeavy,
    questionImageCount,
    session.mode,
    session.questions.length,
  ]);
  const draft = drafts[question.id] ?? emptyDraft(question);
  const attempt = attempts[question.id] ?? null;
  const answeredCount = session.questions.filter(
    (q) => attempts[q.id] || isAnnulledQuestion(q),
  ).length;
  const subjectName = (id: string) =>
    modesData.practice.subjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string | null) =>
    id ? (modesData.practice.topics.find((topic) => topic.id === id)?.name ?? null) : null;

  const finish = useCallback(async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setBusy(true);
    const timeUsedSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    let finalAttempts = { ...stateRef.current.attempts };
    try {
      if (session.mode === "simulado" && examIdRef.current) {
        // Responder A+C+B free navigation: flush EVERY unsaved or
        // changed complete draft (auto-save debounce may still be
        // pending, and timer expiry must not lose the current
        // selection), serialized after any in-flight auto-save.
        if (examSaveTimerRef.current) clearTimeout(examSaveTimerRef.current);
        await examSaveChainRef.current.catch(() => undefined);
        finalAttempts = { ...stateRef.current.attempts };
        for (const entry of session.questions) {
          const entryDraft = stateRef.current.drafts[entry.id];
          if (!entryDraft || !isDraftComplete(entry, entryDraft)) continue;
          if (isAnnulledQuestion(entry)) continue;
          const answer = draftToAnswer(entry, entryDraft);
          const recorded = finalAttempts[entry.id];
          if (recorded && JSON.stringify(recorded.answer) === JSON.stringify(answer)) continue;
          finalAttempts[entry.id] = await answerExamQuestion(examIdRef.current, entry, answer);
        }
        examPendingRef.current.clear();
        await finishExamById(examIdRef.current);
        const entries = await examEntries(examIdRef.current);
        finalAttempts = Object.fromEntries(
          entries.map((entry) => [entry.question.id, entry.attempt]),
        );
      }
    } catch {
      if (session.mode === "simulado" && examIdRef.current) {
        // Keep the resume pointer and stay in the session so the
        // student can retry finishing instead of losing the exam:
        // inline SaveErrorNotice with retry, never a native Alert.
        finishingRef.current = false;
        setBusy(false);
        setFinishOpen(false);
        failSave(() => void finish());
        return;
      }
      /* non-exam result still shows what was recorded locally */
    }
    let streak: number | null = null;
    let dailyAlreadyDone = false;
    if (session.mode === "daily" && session.dateKey) {
      const correct = session.questions.filter(
        (q) => finalAttempts[q.id]?.isCorrect === true,
      ).length;
      try {
        const completed = await completeDailySession({
          dateKey: session.dateKey,
          questionIds: session.questions.map((q) => q.id),
          correct,
        });
        streak = completed.streak;
        dailyAlreadyDone = completed.alreadyDone;
      } catch {
        streak = null;
      }
    }
    saveResumeStateSoon(null);
    // Learning loops calibration: close the optional prediction with
    // the real result; the draw was never influenced by it.
    let prediction: CompletedPrediction | null = null;
    if (session.mode === "simulado" && selection.predictedCorrect != null) {
      const created = createPrediction({
        id: `simulado-${startedAt.current}`,
        context: "simulado",
        predictedCorrect: selection.predictedCorrect,
        totalQuestions: session.questions.length,
        predictedAt: new Date(startedAt.current).toISOString(),
        examId: examIdRef.current,
      });
      if (created) {
        const correct = session.questions.filter(
          (q) => finalAttempts[q.id]?.isCorrect === true,
        ).length;
        prediction = completePrediction(created, correct, new Date().toISOString());
      }
    }
    onFinish({
      mode: session.mode,
      prediction,
      repairedIds,
      // Theory slice 8: name the corrected trap only when the
      // classifier was confident; generic stays unnamed.
      repairedTraps: Object.fromEntries(
        repairedIds.flatMap((id) => {
          const trap = repairSessions[id]?.feedback?.trap;
          return trap && trap.type !== "generic" && trap.confidence !== "low"
            ? [[id, trap.type] as const]
            : [];
        }),
      ),
      questions: session.questions,
      attempts: finalAttempts,
      timeUsedSeconds,
      heroTimeSeconds:
        resume && !resume.paused && session.timeLimitSeconds === null
          ? null
          : Math.min(timeUsedSeconds, session.timeLimitSeconds ?? timeUsedSeconds),
      composition: session.composition,
      vestibulinho: session.vestibulinho,
      bankFirst: session.bankFirst,
      fixationFill: session.fixationFill,
      pastExam: session.pastExam ?? null,
      partial: session.partial,
      targetCount: session.targetCount,
      streak,
      dailyAlreadyDone,
    });
  }, [
    failSave,
    onFinish,
    repairSessions,
    repairedIds,
    resume,
    selection.predictedCorrect,
    session,
  ]);

  // Countdown (Desafie-se / Simulado): auto-finish at zero. While
  // paused (Now Bar) the clock freezes; resume shifts startedAt by
  // the paused span so the deadline moves with it.
  useEffect(() => {
    if (session.timeLimitSeconds === null || paused) return;
    const deadline = startedAt.current + session.timeLimitSeconds * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      // Perf: 500ms tick for deadline accuracy, but state (and the
      // whole session re-render) only changes once per second.
      setRemaining((previous) => (previous === left ? previous : left));
      if (left <= 0) void finish();
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [finish, paused, session.timeLimitSeconds]);

  const togglePause = useCallback(() => {
    if (paused) {
      if (pausedAtRef.current !== null) {
        startedAt.current += Date.now() - pausedAtRef.current;
        pausedAtRef.current = null;
      }
      setPaused(false);
    } else {
      pausedAtRef.current = Date.now();
      setPaused(true);
    }
  }, [paused]);

  // Sessão viva: timed sessions morph the island into the Now Bar
  // (timer + progress + pause); clearing on unmount morphs it back
  // to the 4 tabs. Untimed sessions keep the tabs.
  useEffect(() => {
    if (session.timeLimitSeconds === null) return;
    setNowBar({
      label: t(`practice.modes.${session.mode}Title`),
      detail: t("practice.modes.progress", {
        current: index + 1,
        total: session.questions.length,
      }),
      remainingSeconds: remaining,
      progress:
        session.questions.length > 0
          ? (immediate ? index + (attempt ? 1 : 0) : answeredCount) / session.questions.length
          : 0,
      paused,
      onTogglePause: togglePause,
    });
  }, [
    answeredCount,
    attempt,
    immediate,
    index,
    paused,
    remaining,
    session.mode,
    session.questions.length,
    session.timeLimitSeconds,
    setNowBar,
    t,
    togglePause,
  ]);
  useEffect(() => () => setNowBar(null), [setNowBar]);

  const goTo = (next: number) => {
    // Free navigation never waits on the auto-save debounce:
    // leaving a question flushes its complete draft right away.
    flushExamSaves();
    const clamped = Math.max(0, Math.min(session.questions.length - 1, next));
    const direction = questionSwapDirection(index, clamped);
    if (direction !== 0) setSwapDirection(direction);
    setIndex(clamped);
    setEssayRevealed(false);
    setNeedsAnswer(false);
    questionStartedAt.current = Date.now();
  };

  /**
   * Exam auto-save (Responder A+C+B): selecting a complete draft
   * records it without a confirm gate. Saves are serialized on one
   * chain and debounced per burst of changes; failure keeps the
   * draft queued and surfaces SaveErrorNotice with retry — the
   * selection is never dropped silently.
   */
  const flushExamSaves = useCallback(() => {
    if (examSaveTimerRef.current) {
      clearTimeout(examSaveTimerRef.current);
      examSaveTimerRef.current = null;
    }
    if (examPendingRef.current.size === 0 || !examIdRef.current) return;
    const entries = [...examPendingRef.current.entries()];
    examPendingRef.current.clear();
    setExamSaving(true);
    examSaveChainRef.current = examSaveChainRef.current
      .catch(() => undefined)
      .then(async () => {
        for (const [questionId, pendingDraft] of entries) {
          const target = session.questions.find((entry) => entry.id === questionId);
          if (!target || !examIdRef.current) continue;
          try {
            const recorded = await answerExamQuestion(
              examIdRef.current,
              target,
              draftToAnswer(target, pendingDraft),
            );
            setAttempts((previous) => ({ ...previous, [target.id]: recorded }));
            setExamSavedForId(target.id);
            setSaveFailed(false);
          } catch {
            // Re-queue the exact draft; retry flushes it again.
            // A newer selection queued meanwhile wins — never let
            // the failed older draft overwrite it.
            if (!examPendingRef.current.has(questionId)) {
              examPendingRef.current.set(questionId, pendingDraft);
            }
            failSave(() => flushExamSaves());
          }
        }
      })
      .finally(() => setExamSaving(false));
  }, [failSave, session.questions]);

  const queueExamSave = useCallback(
    (target: Question, next: AnswerDraft) => {
      if (!examIdRef.current || isAnnulledQuestion(target)) return;
      if (!isDraftComplete(target, next)) {
        examPendingRef.current.delete(target.id);
        return;
      }
      examPendingRef.current.set(target.id, next);
      if (examSaveTimerRef.current) clearTimeout(examSaveTimerRef.current);
      examSaveTimerRef.current = setTimeout(flushExamSaves, 350);
    },
    [flushExamSaves],
  );

  const recordImmediate = async (
    essaySelfCorrect?: boolean,
    draftOverride?: AnswerDraft,
    hintOverride?: number,
  ) => {
    setBusy(true);
    try {
      const recorded = await solveQuestion(
        question,
        draftToAnswer(question, draftOverride ?? draft, essaySelfCorrect),
        Date.now() - questionStartedAt.current,
        {
          confidence: confidences[question.id] ?? null,
          hintLevel: hintOverride ?? hintLevels[question.id] ?? 0,
        },
      );
      setAttempts((previous) => ({ ...previous, [question.id]: recorded }));
      setSaveFailed(false);
    } catch {
      // Draft stays exactly as chosen; retry records the same
      // answer (essay self-assessment included) inline.
      failSave(() => void recordImmediate(essaySelfCorrect, draftOverride, hintOverride));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (busy) return;
    // Annulled booklet slot: no gabarito, no attempt recorded
    // (mastery/Elo/FSRS stay clean), excluded from the result
    // denominator. Answering or leaving blank both just advance.
    if (isAnnulledQuestion(question)) {
      setNeedsAnswer(false);
      if (index < session.questions.length - 1) goTo(index + 1);
      else void finish();
      return;
    }
    if (!isDraftComplete(question, draft)) {
      setNeedsAnswer(true);
      return;
    }
    setNeedsAnswer(false);
    if (immediate) {
      if (question.type === "essay" && !essayRevealed) {
        setEssayRevealed(true);
        return;
      }
      // Learning loops repair retry (daily/fixation/review; Desafie-se
      // stays timed-pressure, simulado stays exam-like): first wrong
      // MC/TF pick gets distractor feedback + one hinted retry before
      // anything is recorded or revealed.
      const repairEligible = session.mode !== "challenge" && isRepairQuestion(question) && !attempt;
      const choice = repairEligible ? repairChoiceFromDraft(question, draft) : null;
      if (repairEligible && choice) {
        const current = repairSessions[question.id] ?? createRepairSession(question);
        if (current.phase === "first_attempt" || current.phase === "repair_attempt") {
          const next = submitRepairChoice(current, question, choice);
          setRepairSessions((previous) => ({ ...previous, [question.id]: next }));
          if (next.phase === "repair_feedback") return;
          if (next.outcome === "repaired") {
            setRepairedIds((previous) =>
              previous.includes(question.id) ? previous : [...previous, question.id],
            );
            // Record the first WRONG pick before the hinted correct:
            // otherwise the error vanishes from history and the
            // question never enters spaced return (it must return
            // until answered correctly without a hint).
            const wrongChoice = firstWrongChoice(next);
            if (wrongChoice) {
              await recordImmediate(
                undefined,
                {
                  ...emptyDraft(question),
                  mcIndex:
                    wrongChoice.type === "multiple_choice" ? wrongChoice.selectedIndex : null,
                  tfValue: wrongChoice.type === "true_false" ? wrongChoice.value : null,
                },
                hintLevels[question.id] ?? 0,
              );
            }
            await recordImmediate(undefined, undefined, Math.max(1, hintLevels[question.id] ?? 0));
            return;
          }
        }
      }
      await recordImmediate();
    }
    // Exam mode never reaches confirm: the footer navigates freely
    // (Anterior/Próxima/Finalizar) and selecting auto-saves.
  };

  const quit = () => setExitOpen(true);

  // Android back opens the same exit sheet as the header button
  // (open glass sheets close first at overlay priority).
  useBackHandler(BACK_PRIORITY.session, () => {
    quit();
    return true;
  });

  const isLast = index === session.questions.length - 1;
  const showFeedback = immediate && attempt !== null;
  const repairSession = repairSessions[question.id] ?? null;
  const repairFeedback = repairSession?.phase === "repair_feedback" ? repairSession.feedback : null;
  // Perf: stable identities so memoized stem/alternatives skip
  // re-renders on timer ticks and unrelated session state.
  const disabledMcIndexes = useMemo(
    () =>
      new Set(
        (repairSession ? disabledRepairChoices(repairSession) : []).flatMap((choice) =>
          choice.type === "multiple_choice" ? [choice.selectedIndex] : [],
        ),
      ),
    [repairSession],
  );
  const disabledTfValue = useMemo(
    () =>
      (repairSession ? disabledRepairChoices(repairSession) : []).find(
        (choice) => choice.type === "true_false",
      )?.value ?? null,
    [repairSession],
  );
  const answerFeedback = useMemo(
    () =>
      showFeedback && attempt ? { isCorrect: attempt.isCorrect, signalKey: attempt.id } : null,
    [attempt, showFeedback],
  );
  const onDraftChange = useCallback(
    (next: AnswerDraft) => {
      setDrafts((previous) => ({ ...previous, [question.id]: next }));
      // Explainable incomplete clears as soon as the draft is whole.
      if (isDraftComplete(question, next)) setNeedsAnswer(false);
      // Exam free navigation: a complete selection auto-saves.
      if (!immediate) queueExamSave(question, next);
    },
    [immediate, question, queueExamSave],
  );
  const onConfidenceChange = useCallback(
    (value: ConfidenceValue) =>
      setConfidences((previous) => ({ ...previous, [question.id]: value })),
    [question.id],
  );
  const onHintLevel = useCallback(
    (level: number) => setHintLevels((previous) => ({ ...previous, [question.id]: level })),
    [question.id],
  );
  // Slice 1 question chrome: SessionHeader is the single header
  // (Screen title/subtitle hidden) and Responder is pinned fixed
  // above the island by the Screen shell, morphing label/action
  // in place. The press handler reads the latest render through a
  // ref, so the store only updates when label/busy/disabled change
  // (timer ticks never churn it). The ladder pre-step keeps the
  // Screen header and no pill: it is not a question yet.
  const ladderActive = Boolean(ladderPlan && !ladderDone);
  // Responder A+C+B footer, pinned above the island (unchanged):
  // immediate = Responder/Próxima (incomplete stays tappable and
  // explains itself); exam = Anterior · Próxima only (frequent
  // navigation separated from the terminal action — Finalizar
  // lives quiet in the header flag + inside the Mapa, Gabriel
  // 2026-12-30), last question Próxima becomes Revisar e
  // finalizar opening the finish sheet. Paused hides the bar.
  const incompleteKey =
    immediate && !showFeedback && !essayRevealed && !repairFeedback
      ? incompleteReasonKey(question, draft)
      : null;
  const footerVisible =
    !ladderActive &&
    !paused &&
    (!immediate || (showFeedback && attempt !== null) || (!essayRevealed && !repairFeedback));
  const footerLabel = !immediate
    ? isLast
      ? t("answerSessionUi.reviewAndFinish")
      : t("answerSessionUi.next")
    : showFeedback
      ? isLast
        ? t("practice.modes.finishSession")
        : t("practice.modes.nextQuestion")
      : question.type === "essay"
        ? t("practice.essayReveal")
        : t("practice.modes.answer");
  const footerAccessibilityLabel = !immediate
    ? isLast
      ? t("answerSessionUi.reviewAndFinishLabel")
      : [
          t("answerSessionUi.next"),
          t("answerSessionUi.questionOf", {
            current: index + 2,
            total: session.questions.length,
          }),
        ].join(". ")
    : incompleteKey
      ? t(incompleteKey)
      : undefined;
  const footerBusy = showFeedback ? false : busy;
  const footerHandlerRef = useRef<() => void>(() => undefined);
  footerHandlerRef.current = () => {
    if (!immediate) {
      if (isLast) setFinishOpen(true);
      else goTo(index + 1);
    } else if (showFeedback) {
      if (isLast) void finish();
      else goTo(index + 1);
    } else {
      void confirm();
    }
  };
  const examSecondary = !immediate
    ? {
        label: [
          t("answerSessionUi.previous"),
          t("answerSessionUi.questionOf", {
            current: Math.max(1, index),
            total: session.questions.length,
          }),
        ].join(". "),
        actionLabel: t("answerSessionUi.previous"),
        actionIcon: "chevron-left",
        testID: "exam-previous",
        disabled: index === 0,
        onPress: () => goTo(index - 1),
      }
    : undefined;
  const sessionChrome = useMemo<QuestionChrome>(
    () => ({
      pathname,
      hideHeader: !ladderActive,
      footer: footerVisible
        ? {
            label: footerLabel,
            ...(footerAccessibilityLabel ? { accessibilityLabel: footerAccessibilityLabel } : {}),
            busy: footerBusy,
            disabled: false,
            onPress: () => footerHandlerRef.current(),
            ...(examSecondary ? { secondary: examSecondary } : {}),
          }
        : null,
    }),
    // goTo/exam buttons read the latest render through closure
    // values captured in the deps below (index/isLast/labels).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      pathname,
      ladderActive,
      footerVisible,
      footerLabel,
      footerAccessibilityLabel,
      footerBusy,
      index,
      isLast,
      immediate,
    ],
  );
  useOwnedQuestionChrome(sessionChrome);

  // Next/previous/map jumps land on the new stem, not wherever the
  // previous question's confirm button left the scroll position.
  const screenScroll = useScreenScroll();
  const rootRef = useRef<MeasurableNode | null>(null);
  useEffect(() => {
    screenScroll?.scrollToField(rootRef.current);
  }, [index, screenScroll]);

  const answeredIndexes = new Set(session.questions.flatMap((q, i) => (attempts[q.id] ? [i] : [])));
  const markedIndexes = new Set(
    session.questions.flatMap((q, i) => (markedIds.has(q.id) ? [i] : [])),
  );
  const annulledIndexes = new Set(
    session.questions.flatMap((q, i) => (isAnnulledQuestion(q) ? [i] : [])),
  );
  const examBlanks = blankIndexes({
    total: session.questions.length,
    answeredIndexes,
    annulledIndexes,
  });
  const displayNumber = (at: number) => String(session.pastExam?.originalNumbers[at] ?? at + 1);
  // Lag fix (Gabriel, 2026-12-31): the countdown ticks state
  // every second and re-renders this whole session; a fresh
  // stem element (new meta/children JSX) defeated
  // QuestionStemCard's memo, re-parsing rich/math text per
  // tick inside exams. Stable per question.
  const stemSubject = subjectName(question.subjectId);
  const stemTopic = topicName(question.topicId);
  const stemElement = useMemo(
    () => (
      <QuestionStemCard
        key={STEM_ITEM_KEY}
        prompt={question.prompt}
        meta={<QuestionChips question={question} subject={stemSubject} topic={stemTopic} />}
      >
        <QuestionReadAloud question={question} />
      </QuestionStemCard>
    ),
    [question, stemSubject, stemTopic],
  );

  if (ladderPlan && !ladderDone) {
    return (
      <LadderCard
        plan={ladderPlan}
        questionsById={new Map(modesData.practice.questions.map((q) => [q.id, q]))}
        onDone={() => setLadderDone(true)}
      />
    );
  }

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.sections}
    >
      <SessionHeader
        title={session.pastExam?.title ?? t(`practice.modes.${session.mode}Title`)}
        counter={t("practice.modes.progressShort", {
          current: index + 1,
          total: session.questions.length,
        })}
        progressLabel={t("practice.modes.progress", {
          current: index + 1,
          total: session.questions.length,
        })}
        fraction={(index + 1) / session.questions.length}
        timerLabel={null}
        timerUrgent={false}
        backLabel={t("practice.modes.quitSession")}
        onBack={quit}
        navigatorLabel={immediate ? null : t("answerSessionUi.map")}
        navigatorAccessibilityLabel={
          immediate
            ? null
            : t("answerSessionUi.mapLabel", {
                current: index + 1,
                total: session.questions.length,
                pending: examBlanks.length + markedIndexes.size,
              })
        }
        onNavigator={immediate ? undefined : () => setNavigatorOpen(true)}
        finishAccessibilityLabel={immediate ? null : t("answerSessionUi.finishTitle")}
        onFinish={immediate ? undefined : () => setFinishOpen(true)}
      />

      {saveFailed ? (
        <SaveErrorNotice
          onRetry={() => {
            setSaveFailed(false);
            saveRetryRef.current?.();
          }}
        />
      ) : null}
      {paused ? (
        // Pause hides the question entirely (stem, alternatives,
        // feedback) and the remaining time is persisted in resume.
        <PausedSessionView onResume={togglePause} onLeave={onQuit} remainingPersisted />
      ) : (
        <>
          {/* Sessão viva (Pilot A1): stem + alternatives swap
          directionally in the theme's voice; progress bar above
          and the Responder pill below persist, so the next tap
          never waits. */}
          {session.pastExam ? (
            <Notice
              tone="primary"
              icon="clipboard-text-outline"
              text={t("practice.pastExams.originalNumber", {
                number: session.pastExam.originalNumbers[index] ?? index + 1,
              })}
            />
          ) : null}
          {isAnnulledQuestion(question) ? (
            <Notice
              origin="static"
              tone="warning"
              icon="alert-circle-outline"
              text={t("practice.pastExams.annulledSession")}
            />
          ) : null}
          {!immediate ? (
            <View style={extrasRowStyles.row}>
              <Chip
                label={t(
                  markedIds.has(question.id)
                    ? "answerSessionUi.unmarkReview"
                    : "answerSessionUi.markForReview",
                )}
                icon={markedIds.has(question.id) ? "flag" : "flag-outline"}
                selected={markedIds.has(question.id)}
                tone="warning"
                onPress={() =>
                  setMarkedIds((previous) => {
                    const next = new Set(previous);
                    if (next.has(question.id)) next.delete(question.id);
                    else next.add(question.id);
                    return next;
                  })
                }
              />
              {examSaving ? (
                <Notice
                  origin="action"
                  tone="primary"
                  icon="content-save-outline"
                  text={t("answerSessionUi.saving")}
                />
              ) : examSavedForId === question.id && attempt ? (
                <Notice
                  origin="action"
                  tone="success"
                  icon="check-circle-outline"
                  text={t("answerSessionUi.savedAuto")}
                />
              ) : null}
            </View>
          ) : null}
          <QuestionSwap
            swapKey={question.id}
            direction={swapDirection}
            heavy={questionHeavy}
            items={[
              stemElement,
              <View key={ANSWERS_ITEM_KEY} style={[styles.actions, { marginTop: 5 }]}>
                <AnswerInput
                  question={question}
                  draft={draft}
                  disabled={
                    showFeedback || repairFeedback !== null || paused || busy || essayRevealed
                  }
                  disabledMcIndexes={disabledMcIndexes}
                  disabledTfValue={disabledTfValue}
                  feedback={answerFeedback}
                  onChange={onDraftChange}
                />
                {repairFeedback ? (
                  <RepairFeedbackPanel
                    feedback={repairFeedback}
                    busy={busy}
                    onRetry={() => {
                      if (!repairSession) return;
                      setRepairSessions((previous) => ({
                        ...previous,
                        [question.id]: beginRepairRetry(repairSession),
                      }));
                      setDrafts((previous) => ({
                        ...previous,
                        [question.id]: { ...draft, mcIndex: null, tfValue: null },
                      }));
                    }}
                    onGiveUp={() => {
                      if (!repairSession) return;
                      setRepairSessions((previous) => ({
                        ...previous,
                        [question.id]: giveUpRepair(repairSession),
                      }));
                      void recordImmediate(
                        undefined,
                        undefined,
                        Math.max(1, hintLevels[question.id] ?? 0),
                      );
                    }}
                  />
                ) : null}
                {repairSession?.phase === "repair_attempt" && !attempt ? (
                  <Notice
                    origin="action"
                    tone="primary"
                    icon="refresh"
                    text={t("learningLoops.repairRetry.retryPrompt")}
                  />
                ) : null}
                <NoticeSlot reserved={false}>
                  {needsAnswer && incompleteKey ? (
                    <Notice tone="error" icon="alert-circle" text={t(incompleteKey)} />
                  ) : null}
                </NoticeSlot>
                {showFeedback && repairedIds.includes(question.id) ? (
                  <Notice
                    tone="success"
                    icon="check-circle-outline"
                    text={t("learningLoops.repairRetry.repaired")}
                  />
                ) : null}
                {immediate && essayRevealed && !attempt ? (
                  <View style={styles.actions}>
                    <CascadeEntrance
                      step={0}
                      onceKey={["essay-explanation", question.id].join("-")}
                    >
                      <AnswerKeyView
                        question={question}
                        subjectName={subjectName(question.subjectId)}
                      />
                    </CascadeEntrance>
                    <Notice
                      origin="action"
                      tone="primary"
                      icon="lock-outline"
                      text={t("answerSessionUi.essayLocked")}
                    />
                    <Notice
                      origin="action"
                      tone="primary"
                      icon="information-outline"
                      text={t("practice.essaySelfHint")}
                    />
                    <View style={styles.actions}>
                      <View>
                        <AppButton
                          label={t("practice.essaySelfCorrect")}
                          icon="check"
                          variant="primary"
                          busy={busy}
                          onPress={() => void recordImmediate(true)}
                        />
                      </View>
                      <View>
                        <AppButton
                          label={t("practice.essaySelfIncorrect")}
                          icon="close"
                          variant="danger"
                          busy={busy}
                          onPress={() => void recordImmediate(false)}
                        />
                      </View>
                    </View>
                  </View>
                ) : null}
              </View>,
            ]}
          />

          {/* Responder A+C+B: confidence is named and optional before
          answering (immediate only — never exam/annulled/after);
          bookmark/hint stay a quiet icon row pre-attempt, and the
          named Anotar/Etiquetar actions live in the feedback
          cascade post-answer (R2.12). */}
          {showConfidence({
            examMode: !immediate,
            question,
            alreadyAnswered: attempt !== null,
          }) &&
          !essayRevealed &&
          !repairFeedback ? (
            <ConfidenceChips
              value={confidences[question.id] ?? null}
              onChange={onConfidenceChange}
            />
          ) : null}
          {!showFeedback ? (
            <View style={extrasRowStyles.row}>
              <QuestionAnnotationBar question={question} noteVisible={essayRevealed} iconOnly />
              {immediate && !attempt && !essayRevealed && !repairFeedback ? (
                <HintPanel
                  question={question}
                  attempt={null}
                  subjectName={subjectName(question.subjectId)}
                  topicName={topicName(question.topicId)}
                  hasAttemptDraft={hasDraftAttempt(draft)}
                  onHintLevel={onHintLevel}
                  iconOnly
                />
              ) : null}
            </View>
          ) : null}
          {!showFeedback && !essayRevealed && !repairFeedback ? <AnswerHiddenNote /> : null}
          {/* Essay slot stays in-session: theme + extra minutes are
          task instructions for the simulado being taken, not a
          composition notice. */}
          {session.essaySlot ? (
            <Notice
              tone="primary"
              icon="file-document-edit-outline"
              text={
                session.essaySlot.extraMinutes > 0
                  ? t("content.simuladoEssaySlot", {
                      theme: session.essaySlot.theme.title,
                      minutes: session.essaySlot.extraMinutes,
                    })
                  : t("vestibulinho.essaySlotInFormat", { theme: session.essaySlot.theme.title })
              }
            />
          ) : null}
          {showFeedback && attempt ? (
            // Responder C cascade: verdict (confidence-aware) →
            // você marcou × correta → why the distractor attracts
            // (only when honestly classifiable) → attached/cached
            // explanation → named actions. Feedback never depends on
            // live AI and never blocks Próxima (pinned above the
            // island): AnswerKeyView renders attached + cached tutor
            // commentary, TutorPanel stays explicit-tap only and
            // caches per question — nothing auto-generates on answer.
            // No real Caderno de erros / Tentar parecida destination
            // exists in this surface's context, so those named actions
            // are omitted rather than faked; Anotar/Etiquetar ride the
            // named annotation bar below.
            <CascadeEntrance step={0} onceKey={["explanation", question.id].join("-")}>
              <Card>
                <FeedbackCascade
                  question={question}
                  attempt={attempt}
                  confidence={confidences[question.id] ?? attempt.confidence ?? null}
                  conceptLabel={
                    [subjectName(question.subjectId), topicName(question.topicId)]
                      .filter(Boolean)
                      .join(" · ") || null
                  }
                >
                  {question.type !== "essay" ? (
                    <AnswerKeyView
                      question={question}
                      subjectName={subjectName(question.subjectId)}
                    />
                  ) : null}
                  <CascadeEntrance step={1} onceKey={["explanation-tutor", question.id].join("-")}>
                    <TutorPanel
                      question={question}
                      attempt={attempt}
                      subjectName={subjectName(question.subjectId)}
                      topicName={topicName(question.topicId)}
                    />
                  </CascadeEntrance>
                </FeedbackCascade>
                {/* Short-first format: cascade children (AnswerKey
                    + explicit-tap Tutor) sit behind "Ver resolução
                    passo a passo", collapsed; calibration and the
                    named Anotar/Etiquetar actions stay visible. */}
                <CalibrationFeedback question={question} attempt={attempt} />
                <QuestionAnnotationBar question={question} noteVisible />
              </Card>
            </CascadeEntrance>
          ) : null}
        </>
      )}

      {!immediate ? (
        <>
          <ExamMapSheet
            visible={navigatorOpen}
            total={session.questions.length}
            currentIndex={index}
            answeredIndexes={answeredIndexes}
            markedIndexes={markedIndexes}
            annulledIndexes={annulledIndexes}
            displayNumbers={session.pastExam?.originalNumbers}
            onSelect={(next) => {
              setNavigatorOpen(false);
              goTo(next);
            }}
            onFinish={() => {
              setNavigatorOpen(false);
              setFinishOpen(true);
            }}
            onClose={() => setNavigatorOpen(false)}
          />
          <FinishExamSheet
            visible={finishOpen}
            blankDisplayNumbers={examBlanks.map(displayNumber)}
            busy={busy}
            onViewBlanks={() => {
              setFinishOpen(false);
              if (examBlanks.length > 0) goTo(examBlanks[0]!);
            }}
            onFinish={() => void finish()}
            onClose={() => setFinishOpen(false)}
          />
        </>
      ) : null}
      <ExitSessionSheet
        visible={exitOpen}
        title={t("practice.modes.quitConfirmTitle")}
        body={t("answerSessionUi.pauseAndLeave")}
        stayLabel={t("answerSessionUi.stay")}
        leaveLabel={t("answerSessionUi.leave")}
        onStay={() => setExitOpen(false)}
        onLeave={() => {
          setExitOpen(false);
          onQuit();
        }}
      />
    </View>
  );
}

/* Result -------------------------------------------------------------------- */

function ResultView({
  result,
  modesData,
  onNewSession,
  onBack,
}: {
  result: SessionResult;
  modesData: PracticeModesData;
  onNewSession: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const results: SessionAnswerResult[] = result.questions.map((question) => ({
    questionId: question.id,
    subjectId: question.subjectId,
    topicId: question.topicId,
    isCorrect: result.attempts[question.id]?.isCorrect ?? null,
    score: result.attempts[question.id]?.score ?? null,
    annulled: isAnnulledQuestion(question),
  }));
  const summary = sessionSummary(results);
  const resultSubtitle =
    t("practice.modes.resultTitle") +
    " · " +
    formatPercent(summary.score, locale) +
    " · " +
    t("practice.modes.resultTime", { time: formatClock(result.timeUsedSeconds) });
  // Pilot E1: score counts up to the real value (percent together,
  // whole percent on the way, exact at the end; time/streak are
  // context and never count). The accessible label is born final;
  // any touch on the surface settles the count instantly.
  const countController = useResultCountController();
  const resultTitle = t("practice.modes.resultScore", {
    correct: summary.correct,
    total: summary.total,
  });
  const resultAccessibilityLabel = `${resultTitle}. ${resultSubtitle}`;
  const countingSubtitle = (progress: number) =>
    progress >= 1
      ? resultSubtitle
      : t("practice.modes.resultTitle") +
        " · " +
        new Intl.NumberFormat(locale, {
          style: "percent",
          maximumFractionDigits: 0,
        }).format(countPercentPointsAt(progress, summary.score) / 100) +
        " · " +
        t("practice.modes.resultTime", { time: formatClock(result.timeUsedSeconds) });
  const [visibleCount, setVisibleCount] = useState(5);
  const [reviewWrongOnly, setReviewWrongOnly] = useState(false);
  // Pilot P6: finishing a simulado / complete booklet lands on
  // the hero celebration first; score/explanations below exist
  // only after the deliberate "Ver resultado" tap. "Revisar
  // depois" leaves (result already recorded). Partial booklets
  // and the other modes keep their proportional gestures.
  const [heroDone, setHeroDone] = useState(false);
  const heroEligible = celebrationP6Eligible({
    mode: result.mode,
    pastExamComplete: result.pastExam ? result.pastExam.complete : null,
    total: result.questions.length,
  });
  // Sessão viva result: honest skill delta (pre-session ladder
  // evidence + this session), per-area hits, next step, milestone.
  const deltas = skillDeltas(modesData.ladderMasteryBySubject, results);
  const wrongIds = wrongQuestionIds(results);
  const nextStepId = nextStepSubject(deltas);
  const milestone = isMilestoneSession({
    correct: summary.correct,
    total: summary.total,
    streak: result.streak,
  });
  const milestoneText =
    result.streak !== null && result.streak > 0 && (result.streak % 30 === 0 || result.streak === 7)
      ? t("sessionViva.milestoneStreak", { count: result.streak })
      : summary.correct === summary.total
        ? t("sessionViva.milestonePerfect", { total: summary.total })
        : t("sessionViva.milestoneStrong", { correct: summary.correct, total: summary.total });
  // Pilot C B proportional celebrations, one gesture on this
  // surface (resultCelebration): a complete past exam celebrates
  // finishing the booklet at 520ms whatever the grade (a high
  // grade only adds its milestone wording to the same banner);
  // a partial booklet gets no complete gesture, only the honest
  // static notice below; closing the daily questions first time
  // today is the 450ms day-close, a repeat stays static. This
  // screen only exists after the result was recorded.
  // One gesture per moment: when the P6 hero owns the completion,
  // the 520ms banner does not stack a second celebration after
  // "Ver resultado".
  const celebration = heroEligible
    ? null
    : resultCelebration({
        pastExam: result.pastExam ? (result.pastExam.complete ? "complete" : "partial") : null,
        milestone,
        dailyFirstClose:
          result.mode === "daily" && result.streak !== null && !result.dailyAlreadyDone,
      });
  const celebrationText =
    celebration?.reason === "exam-complete"
      ? milestone
        ? `${t("practice.pastExams.resultComplete")} ${milestoneText}`
        : t("practice.pastExams.resultComplete")
      : celebration?.reason === "daily-close"
        ? t("practice.modes.dailyResultStreak", { count: result.streak ?? 0 })
        : milestoneText;
  const reviewQuestions = (
    reviewWrongOnly
      ? result.questions.filter((question) => wrongIds.includes(question.id))
      : result.questions
  ).slice(0, visibleCount);
  const screenScroll = useScreenScroll();
  const rootRef = useRef<MeasurableNode | null>(null);
  useEffect(() => {
    screenScroll?.scrollToField(rootRef.current);
  }, [screenScroll]);
  const weak = weakAreas(results);
  const subjectName = (id: string) =>
    modesData.practice.subjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string | null) =>
    id ? (modesData.practice.topics.find((topic) => topic.id === id)?.name ?? null) : null;

  // Theory slice 8: peak-end closing — real win + one-line summary
  // + already-decided next step; celebration only at milestones.
  const strongestDelta = [...deltas]
    .filter((delta) => delta.total >= 3)
    .sort((a, b) => b.correct / b.total - a.correct / a.total || b.total - a.total)[0];
  const weakestDelta = nextStepId
    ? deltas.find((delta) => delta.subjectId === nextStepId)
    : undefined;
  const leveledDelta = deltas.find((delta) => delta.leveledUp);
  const closing = peakEndClosing({
    correct: summary.correct,
    total: summary.total,
    repairedCount: result.repairedIds?.length ?? 0,
    correctedTrap: Object.values(result.repairedTraps ?? {})[0] ?? null,
    leveledUpLabel: leveledDelta ? subjectName(leveledDelta.subjectId) : null,
    strongest: strongestDelta
      ? {
          label: subjectName(strongestDelta.subjectId),
          correct: strongestDelta.correct,
          total: strongestDelta.total,
        }
      : null,
    weakest: weakestDelta
      ? {
          label: subjectName(weakestDelta.subjectId),
          correct: weakestDelta.correct,
          total: weakestDelta.total,
        }
      : null,
    milestone,
  });
  const modeTitle = t(
    result.mode === "daily"
      ? "practice.modes.dailyTitle"
      : result.mode === "fixation"
        ? "practice.modes.fixationTitle"
        : result.mode === "review"
          ? "practice.modes.reviewTitle"
          : result.mode === "challenge"
            ? "practice.modes.challengeTitle"
            : "practice.modes.simuladoTitle",
  );

  // Android back from the result returns to the modes home.
  useBackHandler(BACK_PRIORITY.view, () => {
    onBack();
    return true;
  });

  if (heroEligible && !heroDone) {
    const answeredCount = result.questions.filter(
      (question) => result.attempts[question.id],
    ).length;
    const annulledCount = result.questions.filter((question) =>
      isAnnulledQuestion(question),
    ).length;
    return (
      <View style={styles.sections}>
        <CelebrationHero
          title={result.pastExam?.title ?? t("practice.modes.simuladoTitle")}
          answered={answeredCount}
          total={result.questions.length}
          blank={Math.max(0, result.questions.length - answeredCount - annulledCount)}
          timeLabel={
            result.heroTimeSeconds === null
              ? null
              : formatClock(result.heroTimeSeconds ?? result.timeUsedSeconds)
          }
          onSeeResult={() => setHeroDone(true)}
          onReviewLater={onBack}
        />
      </View>
    );
  }

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.sections}
      // Pilot E1: a tap or scroll start anywhere settles the
      // count on the real value; capture only observes, buttons
      // stay tappable from frame 1 and keep their own press.
      onTouchStartCapture={() => countController.settle()}
    >
      <AnimatedResultCount controller={countController} celebration={celebration !== null}>
        {(progress) => (
          <HeroCard
            area={theme.areas.practice}
            icon={MODE_ICONS[result.mode]}
            title={t("practice.modes.resultScore", {
              correct: countIntegerAt(progress, summary.correct),
              total: summary.total,
            })}
            subtitle={countingSubtitle(progress)}
            accessibilityLabel={resultAccessibilityLabel}
            tabularNumbers
            badgeLabel={
              result.streak !== null && result.streak > 0
                ? t("practice.modes.streak", { count: result.streak })
                : undefined
            }
            badgeIcon={STREAK_ICON}
          />
        )}
      </AnimatedResultCount>
      {result.pastExam && !result.pastExam.complete ? (
        // Partial booklet: honest static text, no complete gesture.
        // (Complete: the celebration banner below carries the text.)
        <Notice
          origin="static"
          tone="warning"
          icon="alert-circle-outline"
          text={t("practice.pastExams.resultPartial", {
            available: result.pastExam.available,
            expected: result.pastExam.expected ?? result.pastExam.available,
          })}
        />
      ) : null}
      {result.pastExam?.annulledNumbers && result.pastExam.annulledNumbers.length > 0 ? (
        <Notice
          origin="static"
          tone="warning"
          icon="alert-circle-outline"
          text={t("practice.pastExams.annulledResult", {
            count: result.pastExam.annulledNumbers.length,
            numbers: result.pastExam.annulledNumbers.join(", "),
          })}
        />
      ) : null}
      {result.partial && !result.pastExam ? (
        <Notice
          origin="static"
          tone="warning"
          icon="information-outline"
          text={t("practice.modes.partialNote", {
            have: result.questions.length,
            target: result.targetCount,
          })}
        />
      ) : null}
      {result.mode === "daily" &&
      result.streak !== null &&
      celebration?.reason !== "daily-close" ? (
        // Static streak text when the day-close banner is not the
        // gesture carrying it (repeat close, or milestone won).
        <Notice
          origin="static"
          tone="success"
          icon={STREAK_ICON}
          text={t("practice.modes.dailyResultStreak", { count: result.streak })}
        />
      ) : null}
      {/* Slice 1: composition/provenance notices, read once here
          instead of above every question. */}
      {result.vestibulinho ? (
        <Notice
          tone="primary"
          icon="information-outline"
          text={t(
            result.mode === "simulado"
              ? result.vestibulinho.ownCount > 0
                ? "vestibulinho.simuladoComposition"
                : "vestibulinho.simuladoCompositionSimilar"
              : result.vestibulinho.ownCount > 0
                ? "vestibulinho.sessionComposition"
                : "vestibulinho.sessionCompositionSimilar",
            result.vestibulinho,
          )}
        />
      ) : null}
      {result.composition ? (
        <Notice
          tone="primary"
          icon="information-outline"
          text={t("practice.modes.compositionNote", { ...result.composition })}
        />
      ) : null}
      {result.composition &&
      (result.composition.certoErradoCount > 0 || result.composition.relaxedCount > 0) ? (
        <Notice
          tone="primary"
          icon="information-outline"
          text={t("practice.modes.compositionOfficialDetail", { ...result.composition })}
        />
      ) : null}
      {result.bankFirst ? (
        <Notice
          tone="primary"
          icon="information-outline"
          text={t("practice.modes.bankFirstNote", { ...result.bankFirst })}
        />
      ) : null}
      {result.fixationFill && result.fixationFill.difficultyRelaxedCount > 0 ? (
        <Notice
          tone="primary"
          icon="information-outline"
          text={t("practice.modes.fixationRelaxedNote", {
            difficultyRelaxedCount: result.fixationFill.difficultyRelaxedCount,
          })}
        />
      ) : null}
      {result.fixationFill && result.fixationFill.adjacentCount > 0 ? (
        <Notice
          tone="primary"
          icon="information-outline"
          text={t("practice.modes.fixationAdjacentNote", {
            adjacentCount: result.fixationFill.adjacentCount,
            adjacentSubjects: result.fixationFill.adjacentSubjectNames.join(", "),
          })}
        />
      ) : null}
      {celebration ? (
        <MilestoneBanner
          text={celebrationText}
          level={celebration.signal}
          signalKey={[
            result.mode,
            celebration.reason,
            summary.correct,
            summary.total,
            result.streak ?? 0,
          ].join("-")}
        />
      ) : null}
      <PeakEndClosingCard
        closing={closing}
        nextText={
          closing.wrong > 0
            ? undefined
            : result.mode === "daily"
              ? t("honestMilestones.nextTomorrow")
              : t("honestMilestones.nextNewSession", { mode: modeTitle })
        }
        nextLabel={
          closing.wrong > 0
            ? undefined
            : result.mode === "daily"
              ? t("practice.modes.backToModes")
              : t("practice.modes.newSession")
        }
        onNext={
          closing.wrong > 0
            ? () => setReviewWrongOnly(true)
            : result.mode === "daily"
              ? onBack
              : onNewSession
        }
      />
      {deltas.length > 0 ? (
        <Card>
          <SectionHeader title={t("sessionViva.resultDeltaTitle")} icon="trending-up" />
          {deltas.map((delta, deltaIndex) => (
            // Pilot E1: delta rows stagger in behind the score
            // (visual only; accessible from mount).
            <ResultDeltaEntrance key={delta.subjectId} index={deltaIndex}>
              <ListRow
                icon={profileSubjectIcon({ name: subjectName(delta.subjectId) })}
                label={
                  delta.leveledUp
                    ? t("sessionViva.resultDeltaUp", {
                        subject: subjectName(delta.subjectId),
                        before: t(MASTERY_NAME_KEYS[delta.before]),
                        after: t(MASTERY_NAME_KEYS[delta.after]),
                      })
                    : t("sessionViva.resultDeltaSame", {
                        subject: subjectName(delta.subjectId),
                        level: t(MASTERY_NAME_KEYS[delta.after]),
                      })
                }
                subtitle={t("sessionViva.resultAreaHits", {
                  subject: subjectName(delta.subjectId),
                  correct: delta.correct,
                  total: delta.total,
                })}
              />
            </ResultDeltaEntrance>
          ))}
          {nextStepId ? (
            <Notice
              tone="primary"
              icon={profileSubjectIcon({ name: subjectName(nextStepId) })}
              text={t("sessionViva.nextStep", { subject: subjectName(nextStepId) })}
            />
          ) : null}
          {wrongIds.length > 0 && !reviewWrongOnly ? (
            <AppButton
              label={t("sessionViva.reviewWrongCount", { count: wrongIds.length })}
              icon="history"
              variant="primary"
              onPress={() => setReviewWrongOnly(true)}
            />
          ) : null}
          {reviewWrongOnly ? (
            <AppButton
              label={t("sessionViva.showAllReview")}
              icon="format-list-bulleted"
              variant="secondary"
              onPress={() => setReviewWrongOnly(false)}
            />
          ) : null}
        </Card>
      ) : null}
      {weak.length > 0 ? (
        <Card>
          <SectionHeader title={t("practice.modes.resultWeakTitle")} icon="target" />
          {weak.map((entry) => (
            <ListRow
              key={weakKey(entry)}
              icon={
                topicName(entry.topicId)
                  ? profileModuleIcon(subjectName(entry.subjectId), topicName(entry.topicId)!)
                  : profileSubjectIcon({ name: subjectName(entry.subjectId) })
              }
              label={
                topicName(entry.topicId)
                  ? `${subjectName(entry.subjectId)} · ${topicName(entry.topicId)}`
                  : subjectName(entry.subjectId)
              }
              subtitle={t("practice.modes.resultWeakItem", {
                subject: subjectName(entry.subjectId),
                wrong: entry.wrong,
                count: entry.wrong,
              })}
            />
          ))}
        </Card>
      ) : null}
      {result.prediction ? (
        <Card>
          <SectionHeader title={t("learningLoops.calibration.resultTitle")} icon="target" />
          <View style={styles.actions}>
            {predictionCompareSummary({
              completed: result.prediction,
              history: [...modesData.predictions, result.prediction],
              areas: modesData.calibrationAreas,
              areaLabels: new Map(
                [...modesData.calibrationAreas.values()].map((area) => [
                  area.areaKey,
                  area.subjectId
                    ? topicName(area.topicId)
                      ? `${subjectName(area.subjectId)} · ${topicName(area.topicId)}`
                      : subjectName(area.subjectId)
                    : area.areaKey,
                ]),
              ),
            }).map((item) => (
              <Notice
                key={item.key}
                tone="primary"
                icon="information-outline"
                text={t(item.key, item.params)}
              />
            ))}
          </View>
        </Card>
      ) : null}
      <Card>
        <SectionHeader title={t("practice.modes.resultReviewTitle")} icon="history" />
        <View style={styles.actions}>
          {reviewQuestions.map((question) => {
            const attempt = result.attempts[question.id] ?? null;
            const originalIndex = result.questions.indexOf(question);
            return (
              <View key={["review", question.id, originalIndex].join(":")} style={styles.subCard}>
                {/* Responder A+C+B review: stem + alternatives +
                    você marcou × correta + gabarito, teaching
                    layer back; distractor notices, annotation and
                    explicit-tap tutor stay as children. */}
                <ReviewQuestionCard
                  question={question}
                  attempt={attempt}
                  subjectName={subjectName(question.subjectId)}
                  topicName={topicName(question.topicId)}
                  extra={String(
                    result.pastExam?.originalNumbers[originalIndex] ?? originalIndex + 1,
                  )}
                >
                  {attempt && attempt.isCorrect === false && isRepairQuestion(question)
                    ? (() => {
                        const draftForAttempt: AnswerDraft = {
                          mcIndex:
                            attempt.answer.type === "multiple_choice"
                              ? attempt.answer.selectedIndex
                              : null,
                          tfValue:
                            attempt.answer.type === "true_false" ? attempt.answer.value : null,
                          essayText: "",
                          matching: [],
                          fillValues: [],
                        };
                        const choice = repairChoiceFromDraft(question, draftForAttempt);
                        const feedback = choice ? buildDistractorFeedback(question, choice) : null;
                        if (!feedback) return null;
                        return feedback.messages.slice(0, 2).map((message) => (
                          <Notice
                            origin="static"
                            key={message.key}
                            tone="warning"
                            icon="alert-circle-outline"
                            text={t(message.key, {
                              ...message.params,
                              choice:
                                "value" in feedback.chosen
                                  ? feedback.chosen.value
                                    ? t("practice.trueLabel")
                                    : t("practice.falseLabel")
                                  : "",
                            })}
                          />
                        ));
                      })()
                    : null}
                  {result.repairedIds?.includes(question.id) ? (
                    <Notice
                      origin="static"
                      tone="success"
                      icon="check-circle-outline"
                      text={t("learningLoops.repairRetry.repaired")}
                    />
                  ) : null}
                  {/* R2.12: note visible in post-answer review. */}
                  <QuestionAnnotationBar question={question} noteVisible />
                  {attempt ? (
                    <TutorPanel
                      question={question}
                      attempt={attempt}
                      subjectName={subjectName(question.subjectId)}
                      topicName={topicName(question.topicId)}
                    />
                  ) : null}
                </ReviewQuestionCard>
              </View>
            );
          })}
        </View>
      </Card>
      {(reviewWrongOnly ? wrongIds.length : result.questions.length) > visibleCount ? (
        <AppButton
          label={[
            t("ui.showMore"),
            t("ui.showingCount", {
              shown: Math.min(visibleCount, result.questions.length),
              total: result.questions.length,
            }),
          ].join(" · ")}
          icon="chevron-down"
          variant="tonal"
          onPress={() => setVisibleCount((count) => count + 5)}
        />
      ) : null}
      <AppButton
        label={t("practice.modes.newSession")}
        icon="refresh"
        variant="primary"
        onPress={onNewSession}
      />
      <AppButton
        label={t("practice.modes.backToModes")}
        icon="arrow-left"
        variant="secondary"
        onPress={onBack}
      />
    </View>
  );
}
