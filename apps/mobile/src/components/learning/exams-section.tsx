/**
 * Simulados B "Continuar e evoluir" (Gabriel chose B, 2026-12-29:
 * it encourages the student to improve), replacing the Stage 5
 * manual-form-first section (6-field form as the door, duplicated
 * title, continue buried in history, weak subjects/history leaking
 * into session and review, draw without memory, silent short
 * delivery, generic alert validation, wall of chips, finish
 * without confirming blanks, essay revealing mid-exam, review
 * dead end, dead first time).
 *
 *  1. Hero is evolution, encouraging and guilt-free: average ·
 *     last, delta vs previous said as information, tappable bars
 *     of the last exams (each opens that review, format said in
 *     the label so different sizes never silently compare).
 *     First time: hero teaches the rhythm, no wall of zeros.
 *  2. Continue the open exam is the highlighted line right below
 *     the hero (answered/missing/remaining real), abandon beside.
 *  3. Grade 2xN tonal: repeat last format (new unseen-first
 *     questions) · reinforce weakest subject (real sample only)
 *     · quick 10 · mixed 20 · my way (form in GlassSheet with the
 *     honest pool count). Automatic names; nothing required.
 *  4. Draw is unseen-first (attempts ∪ exposure registry, so
 *     shown-but-unanswered counts as seen); the pool is counted
 *     before starting and a short pool is confirmed, never
 *     delivered silently. Shown questions are recorded.
 *  5. Clean session: no history/weak subjects inside, map in a
 *     sheet instead of a chip wall, progress = answered, finish
 *     confirms saying the blanks, essay expected answer and
 *     self-assessment only in the review (exam is an exam).
 *  6. Review with destination: score hero, per-subject breakdown,
 *     train the mistakes / redo similar in the fixed bar, close
 *     visible without scrolling. History summarized (format,
 *     score, date), paginated; abandoned can be deleted/redone.
 *
 * Kept from before: frozen question snapshot, save on navigate,
 * auto-finish at the time limit, Android back confirms saving the
 * draft, paginated review, preserved form, key only at the end,
 * Ferramentas hero/subtitle untouched, island intact. Fixed bar
 * above the island, focus-owned, pathname /practice.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, ScrollView, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Difficulty, Exam, Question } from "@study-platform/core";
import { formatPercent } from "@study-platform/i18n";
import type { ExamQuestionEntry, ExamResult } from "@study-platform/db";
import type { AreaTokens } from "@study-platform/theme";

import {
  draftFromAnswer,
  draftToAnswer,
  emptyDraft,
  examRemainingSeconds,
  formatClock,
  isDraftComplete,
  isExamExpired,
  parsePositiveInt,
  type AnswerDraft,
} from "../../services/learning-logic";
import {
  abandonExamById,
  answerExamQuestion,
  deleteExamById,
  examEntries,
  finishExamById,
  startExamWithQuestions,
  type PracticeData,
} from "../../services/learning-service";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { usePressMotion } from "../../motion";
import {
  emptyExposureState,
  exposureForQuestion,
  type QuestionExposureState,
} from "../../practice/question-exposure-logic";
import {
  loadQuestionExposureState,
  recordShownQuestions,
} from "../../practice/question-exposure-service";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { GlassSheet } from "../glass-sheet";
import { HeroCard } from "../hero-card";
import type { IconName } from "../icon";
import { useTheme, useTypography } from "../../theme-context";
import { listWindowSize } from "../../services/device-profile-logic";
import { isLowEndModeActive } from "../../services/device-profile-service";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { gradeRows } from "../catalog/catalog-home-logic";
import { Chip } from "../chip";
import { ListRow } from "../list-row";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { useScreenScroll, type MeasurableNode } from "../screen";
import { QuestionAnnotationBar } from "./annotation";
import { AnswerInput, AnswerKeyView, GradeResultView } from "./answer-input";
import { QuestionReadAloud } from "../refinement/read-aloud";
import { DIFFICULTIES, DIFFICULTY_ICONS, DIFFICULTY_KEYS } from "./question-form";
import { QuestionStemCard } from "./question-stem";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
import {
  drawExamQuestions,
  examEvolution,
  examPool,
  finishedExams,
  formatFromExam,
  MIXED_FORMAT,
  openExam,
  QUICK_FORMAT,
  reinforceFormat,
  reviewBreakdown,
  weakSubjects,
  type ExamFormat,
} from "./exams-logic";
import {
  ChipRow,
  Notice,
  OriginChip,
  TextField,
  confirmDestructive,
  useLearningStyles,
} from "./shared";

interface ExamSession {
  exam: Exam;
  entries: ExamQuestionEntry[];
  index: number;
  drafts: Record<string, AnswerDraft>;
  answered: string[];
  savedJson: Record<string, string>;
}

interface ExamReview {
  exam: Exam;
  entries: ExamQuestionEntry[];
  answeredCount: number;
  correctCount: number;
  score: number;
  timeUp: boolean;
}

interface ExamsSectionProps {
  data: PracticeData;
  run: (work: () => Promise<void>) => Promise<boolean>;
  onChanged: () => void;
  /** Ferramentas A hero: resume the open mock exam directly. */
  autoResumeOpen?: boolean;
}

const HISTORY_PAGE = 10;

const HERO_TEST_ID = "exams-hero";
const REVIEW_HERO_TEST_ID = "exams-review-hero";
const TRAIN_ERRORS_TEST_ID = "exams-train-errors";
const REDO_TEST_ID = "exams-redo-similar";
const CONTINUE_TEST_ID = "exams-continue";
const SHEET_START_TEST_ID = "exams-sheet-start";
const MAP_SHEET = "map" as const;
const MINE_SHEET = "mine" as const;
const EMPTY_VALUE = "";
const mapTestId = (index: number) => `exams-map-${index + 1}`;
const barTestId = (id: string) => `exams-bar-${id}`;
const weakTestId = (id: string) => `exams-weak-${id}`;
const tileTestId = (id: string) => `exams-tile-${id}`;
const colonLabel = (head: string, tail: string) => `${head}: ${tail}`;
const sentenceLabel = (head: string, tail: string) => `${head}. ${tail}`;
const numberedPrompt = (index: number, prompt: string) => `${index + 1}. ${prompt}`;

export function ExamsSection({ data, run, onChanged, autoResumeOpen = false }: ExamsSectionProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  // Form (in the sheet now) still survives tab/section switches.
  const [name, setName] = usePreservedState("exams:name", "");
  const [count, setCount] = usePreservedState("exams:count", "10");
  const [minutes, setMinutes] = usePreservedState("exams:minutes", "");
  const [subjectId, setSubjectId] = usePreservedState<string | null>("exams:subjectId", null);
  const [difficulty, setDifficulty] = usePreservedState<Difficulty | null>(
    "exams:difficulty",
    null,
  );
  const [listId, setListId] = usePreservedState<string | null>("exams:listId", null);
  const [session, setSession] = useState<ExamSession | null>(null);
  const [review, setReview] = useState<ExamReview | null>(null);
  const [sheet, setSheet] = useState<"mine" | "map" | null>(null);
  const [formErrors, setFormErrors] = useState<{ count?: string; minutes?: string }>({});
  const [nowMs, setNowMs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(HISTORY_PAGE);
  const [openAnswered, setOpenAnswered] = useState<Record<string, number>>({});
  const [essaySelf, setEssaySelf] = useState<Record<string, boolean>>({});
  const [exposureState, setExposureState] = useState<QuestionExposureState>(emptyExposureState);
  const [reviewVisible, setReviewVisible] = useState(() => listWindowSize(isLowEndModeActive()));
  const finishingRef = useRef(false);
  const sessionRef = useRef<ExamSession | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    let cancelled = false;
    void loadQuestionExposureState()
      .then((state) => {
        if (!cancelled) setExposureState(state);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [data.profileId]);

  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const evolution = useMemo(() => examEvolution(data.exams), [data.exams]);
  const open = useMemo(() => openExam(data.exams), [data.exams]);
  const lastFinished = useMemo(() => finishedExams(data.exams)[0] ?? null, [data.exams]);
  const weak = useMemo(
    () =>
      weakSubjects(data.accuracyBySubject).filter(
        (entry) =>
          examPool(data.questions, data.questionListItems, {
            subjectId: entry.subjectId,
            difficulty: null,
            questionListId: null,
          }).length > 0,
      ),
    [data.accuracyBySubject, data.questions, data.questionListItems],
  );
  const firstTime = data.exams.length === 0;

  // Real answered count for the highlighted continue line.
  useEffect(() => {
    if (!open || session || review) return;
    let cancelled = false;
    void examEntries(open.id)
      .then((entries) => {
        if (!cancelled) {
          setOpenAnswered((current) => ({
            ...current,
            [open.id]: entries.filter((entry) => entry.attempt !== null).length,
          }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, session, review]);

  const recordShown = (questions: readonly Question[]) => {
    void recordShownQuestions(questions, Date.now())
      .then((next) => {
        if (next) setExposureState(next);
      })
      .catch(() => undefined);
  };

  const openSession = (exam: Exam, entries: ExamQuestionEntry[]) => {
    const drafts: Record<string, AnswerDraft> = {};
    const answered: string[] = [];
    const savedJson: Record<string, string> = {};
    for (const entry of entries) {
      drafts[entry.question.id] = entry.attempt
        ? draftFromAnswer(entry.question, entry.attempt.answer)
        : emptyDraft(entry.question);
      if (entry.attempt) {
        answered.push(entry.question.id);
        savedJson[entry.question.id] = JSON.stringify(drafts[entry.question.id]);
      }
    }
    recordShown(entries.map((entry) => entry.question));
    setSheet(null);
    setReview(null);
    setSession({ exam, entries, index: 0, drafts, answered, savedJson });
  };

  const resume = (exam: Exam) => {
    void examEntries(exam.id)
      .then((entries) => openSession(exam, entries))
      .catch(() => Alert.alert(t("practice.errorGeneric")));
  };

  // Ferramentas hero resumes the most recent open exam once.
  const autoResumedRef = useRef(false);
  useEffect(() => {
    if (!autoResumeOpen || autoResumedRef.current || session || review || !open) return;
    autoResumedRef.current = true;
    resume(open);
    // resume reads current render only; one-shot by ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoResumeOpen, open, session, review]);

  /* Starting: honest pool + unseen-first --------------------------- */

  const lastSeenForPool = (pool: readonly Question[]): Map<string, number> => {
    const poolIds = new Set(pool.map((question) => question.id));
    const lastSeen = new Map<string, number>();
    for (const attempt of data.attempts) {
      if (!poolIds.has(attempt.questionId)) continue;
      const ms = Date.parse(attempt.createdAt);
      if (!Number.isNaN(ms)) {
        lastSeen.set(attempt.questionId, Math.max(lastSeen.get(attempt.questionId) ?? 0, ms));
      }
    }
    for (const question of pool) {
      const exposed = exposureForQuestion(exposureState, question);
      if (exposed) {
        lastSeen.set(question.id, Math.max(lastSeen.get(question.id) ?? 0, exposed.lastSeenAt));
      }
    }
    return lastSeen;
  };

  const autoName = (format: ExamFormat, actualCount: number): string => {
    const what = format.subjectId
      ? subjectName(format.subjectId)
      : format.questionListId
        ? (data.questionLists.find((list) => list.id === format.questionListId)?.name ??
          t("examsUi.formatMixed"))
        : t("examsUi.formatMixed");
    return t("examsUi.autoName", { what, count: actualCount });
  };

  const doStart = async (
    format: ExamFormat,
    questionIds: string[],
    examName: string,
  ): Promise<void> => {
    setBusy(true);
    try {
      const created = await startExamWithQuestions({
        name: examName,
        subjectId: format.subjectId,
        difficulty: format.difficulty,
        questionListId: format.questionListId,
        requestedCount: format.count,
        timeLimitMinutes: format.minutes,
        questionIds,
      });
      recordShown(created.questions);
      openSession(created.exam, await examEntries(created.exam.id));
      onChanged();
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  /** 1-tap preset / repeat / reinforce: pool counted first. */
  const startFormat = (format: ExamFormat, nameOverride?: string) => {
    if (busy) return;
    const pool = examPool(data.questions, data.questionListItems, format);
    if (pool.length === 0) {
      Alert.alert(t("examsUi.poolEmptyTitle"), t("examsUi.poolEmptyBody"), [
        { text: t("practice.cancel"), style: "cancel" },
        {
          text: t("examsUi.poolEmptyQuick"),
          onPress: () => startFormat(QUICK_FORMAT),
        },
      ]);
      return;
    }
    const draw = drawExamQuestions(pool, lastSeenForPool(pool), format.count);
    const ids = draw.questions.map((question) => question.id);
    const examName = nameOverride?.trim() || autoName(format, ids.length);
    if (pool.length < format.count) {
      Alert.alert(
        t("examsUi.poolShortTitle", { available: pool.length }),
        t("examsUi.poolShortBody", { requested: format.count, available: pool.length }),
        [
          { text: t("practice.cancel"), style: "cancel" },
          {
            text: t("examsUi.poolShortConfirm", { available: pool.length }),
            onPress: () => void doStart(format, ids, examName),
          },
        ],
      );
      return;
    }
    void doStart(format, ids, examName);
  };

  const startFromSheet = () => {
    const parsedCount = parsePositiveInt(count, 500);
    const parsedMinutes = minutes.trim() ? parsePositiveInt(minutes, 1440) : null;
    const errors: { count?: string; minutes?: string } = {};
    if (parsedCount === null) errors.count = t("examsUi.sheetInvalidCount");
    if (minutes.trim() && parsedMinutes === null) {
      errors.minutes = t("examsUi.sheetInvalidTime");
    }
    setFormErrors(errors);
    if (parsedCount === null || (minutes.trim() && parsedMinutes === null)) return;
    startFormat(
      {
        subjectId,
        difficulty,
        questionListId: listId,
        count: parsedCount,
        minutes: parsedMinutes,
      },
      name.trim() || undefined,
    );
  };

  const trainErrors = (current: ExamReview) => {
    const liveIds = new Set(data.questions.map((question) => question.id));
    const wrongIds = current.entries
      .filter((entry) => entry.attempt?.isCorrect !== true)
      .map((entry) => entry.question.id)
      .filter((id) => liveIds.has(id));
    if (wrongIds.length === 0 || busy) return;
    void doStart(
      {
        subjectId: null,
        difficulty: null,
        questionListId: null,
        count: wrongIds.length,
        minutes: null,
      },
      wrongIds,
      t("examsUi.trainErrorsName", { count: wrongIds.length }),
    );
  };

  /* Session engine (semantics kept) --------------------------------- */

  /** Persist the current draft if complete and changed (essay too:
   * written text saves, judgment waits for the review). */
  const saveCurrent = async (current: ExamSession): Promise<ExamSession> => {
    const entry = current.entries[current.index];
    if (!entry) return current;
    const draft = current.drafts[entry.question.id];
    if (!draft || !isDraftComplete(entry.question, draft)) return current;
    const json = JSON.stringify(draft);
    if (current.savedJson[entry.question.id] === json) return current;
    await answerExamQuestion(current.exam.id, entry.question, draftToAnswer(entry.question, draft));
    return {
      ...current,
      answered: current.answered.includes(entry.question.id)
        ? current.answered
        : [...current.answered, entry.question.id],
      savedJson: { ...current.savedJson, [entry.question.id]: json },
    };
  };

  const navigate = async (index: number) => {
    const current = sessionRef.current;
    if (!current) return;
    setBusy(true);
    try {
      const saved = await saveCurrent(current);
      setSheet(null);
      setSession({
        ...saved,
        index: Math.max(0, Math.min(index, saved.entries.length - 1)),
      });
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const finish = async (timeUp: boolean) => {
    const current = sessionRef.current;
    if (!current || finishingRef.current) return;
    finishingRef.current = true;
    setBusy(true);
    try {
      await saveCurrent(current);
      const result: ExamResult = await finishExamById(current.exam.id);
      const entries = await examEntries(current.exam.id);
      setSession(null);
      setSheet(null);
      setEssaySelf({});
      setReviewVisible(listWindowSize(isLowEndModeActive()));
      setReview({
        exam: result.exam,
        entries,
        answeredCount: result.answeredCount,
        correctCount: result.correctCount,
        score: result.score,
        timeUp,
      });
      onChanged();
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      finishingRef.current = false;
      setBusy(false);
    }
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  /** Finish always confirms, saying how many are still blank. */
  const confirmFinish = () => {
    const current = sessionRef.current;
    if (!current) return;
    const entry = current.entries[current.index];
    const draft = entry ? current.drafts[entry.question.id] : undefined;
    const effectiveAnswered = new Set(current.answered);
    if (entry && draft && isDraftComplete(entry.question, draft)) {
      effectiveAnswered.add(entry.question.id);
    }
    const blank = current.entries.length - effectiveAnswered.size;
    Alert.alert(
      t("examsUi.finishConfirmTitle"),
      blank > 0 ? t("examsUi.finishBlank", { count: blank }) : t("examsUi.finishAllAnswered"),
      [
        { text: t("practice.cancel"), style: "cancel" },
        { text: t("examsUi.finishConfirm"), onPress: () => void finish(false) },
      ],
    );
  };
  const confirmFinishRef = useRef(confirmFinish);
  confirmFinishRef.current = confirmFinish;

  useEffect(() => {
    if (!session || session.exam.timeLimitSeconds === null) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
      const current = sessionRef.current;
      if (
        current &&
        isExamExpired(current.exam.startedAt, current.exam.timeLimitSeconds, Date.now())
      ) {
        void finishRef.current(true);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [session]);

  const openReview = async (exam: Exam) => {
    setReviewVisible(listWindowSize(isLowEndModeActive()));
    setEssaySelf({});
    try {
      const entries = await examEntries(exam.id);
      const answered = entries.filter((entry) => entry.attempt !== null);
      setSession(null);
      setSheet(null);
      setReview({
        exam,
        entries,
        answeredCount: answered.length,
        correctCount:
          exam.correctCount ?? answered.filter((entry) => entry.attempt?.isCorrect === true).length,
        score: exam.score ?? 0,
        timeUp: false,
      });
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    }
  };
  const openReviewRef = useRef(openReview);
  openReviewRef.current = openReview;

  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      Alert.alert(t("practice.modes.quitConfirmTitle"), t("practice.modes.quitConfirmBody"), [
        { text: t("practice.modes.stay"), style: "cancel" },
        {
          text: t("practice.modes.quitConfirm"),
          style: "destructive",
          onPress: () =>
            void (async () => {
              const current = sessionRef.current;
              if (current) await saveCurrent(current).catch(() => undefined);
              setSession(null);
              onChanged();
            })(),
        },
      ]);
      return true;
    },
    { enabled: session !== null },
  );
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setReview(null);
      return true;
    },
    { enabled: review !== null },
  );

  // Keep the continue line's remaining time honest on the home.
  useEffect(() => {
    if (!open || session || review) return;
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [open, session, review]);

  const currentEntry = session?.entries[session.index] ?? null;
  const screenScroll = useScreenScroll();
  const rootRef = useRef<MeasurableNode | null>(null);
  const currentQuestionId = currentEntry?.question.id ?? null;
  useEffect(() => {
    if (currentQuestionId !== null || review !== null) {
      screenScroll?.scrollToField(rootRef.current);
    }
  }, [currentQuestionId, review, screenScroll]);
  const remainingSeconds = session
    ? examRemainingSeconds(session.exam.startedAt, session.exam.timeLimitSeconds, nowMs)
    : null;

  /* Labels ------------------------------------------------------------ */

  const formatLabel = (format: ExamFormat): string => {
    const what = format.subjectId
      ? subjectName(format.subjectId)
      : format.questionListId
        ? (data.questionLists.find((list) => list.id === format.questionListId)?.name ??
          t("examsUi.formatMixed"))
        : t("examsUi.formatMixed");
    return [
      what,
      t("examsUi.formatQuestions", { count: format.count }),
      format.minutes === null
        ? t("examsUi.formatNoTime")
        : t("examsUi.formatMinutes", { count: format.minutes }),
    ].join(" · ");
  };
  const examFormatLabel = (exam: Exam) => formatLabel(formatFromExam(exam));
  const dateLabel = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(new Date(iso)) : "";

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };
  const sectionHint = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "600" as const,
  };

  /* Fixed bar above the island (focus-owned, /practice) -------------- */

  const barActionRef = useRef<() => void>(() => undefined);
  const barSecondaryRef = useRef<() => void>(() => undefined);
  const wrongCount = review
    ? review.entries.filter((entry) => entry.attempt?.isCorrect !== true).length
    : 0;
  const chrome = useMemo<QuestionChrome>(() => {
    if (session) {
      barActionRef.current = () => confirmFinishRef.current();
      barSecondaryRef.current = () => setSheet("map");
      return {
        pathname: "/practice",
        hideHeader: false,
        footer: {
          label: t("examsUi.sessionFinish"),
          actionLabel: t("examsUi.sessionFinish"),
          actionIcon: "flag-checkered",
          summaryTitle: t("examsUi.sessionAnswered", {
            answered: session.answered.length,
            total: session.entries.length,
          }),
          summarySubtitle:
            remainingSeconds !== null
              ? `${formatClock(remainingSeconds)} · ${t("examsUi.barSessionSub")}`
              : t("examsUi.barSessionSub"),
          busy,
          disabled: busy,
          testID: "exams-bar-finish",
          onPress: () => barActionRef.current(),
          secondary: {
            label: t("examsUi.sessionMap"),
            actionLabel: t("examsUi.sessionMap"),
            actionIcon: "map-outline",
            testID: "exams-bar-map",
            disabled: busy,
            onPress: () => barSecondaryRef.current(),
          },
        },
      };
    }
    if (review) {
      barActionRef.current = () =>
        wrongCount > 0 ? trainErrors(review) : startFormat(formatFromExam(review.exam));
      barSecondaryRef.current = () => startFormat(formatFromExam(review.exam));
      return {
        pathname: "/practice",
        hideHeader: false,
        footer: {
          label: wrongCount > 0 ? t("examsUi.trainErrors") : t("examsUi.redoSimilar"),
          actionLabel: wrongCount > 0 ? t("examsUi.trainErrors") : t("examsUi.redoSimilar"),
          actionIcon: wrongCount > 0 ? "target" : "repeat",
          summaryTitle: t("examsUi.barReviewTitle", {
            score: formatPercent(review.score, locale),
            correct: review.correctCount,
            total: review.entries.length,
          }),
          summarySubtitle: t("examsUi.barReviewSub"),
          busy,
          disabled: busy,
          testID: "exams-bar-review",
          onPress: () => barActionRef.current(),
          ...(wrongCount > 0
            ? {
                secondary: {
                  label: t("examsUi.redoSimilar"),
                  actionLabel: t("examsUi.redoSimilar"),
                  actionIcon: "repeat",
                  testID: "exams-bar-redo",
                  disabled: busy,
                  onPress: () => barSecondaryRef.current(),
                },
              }
            : {}),
        },
      };
    }
    if (open) {
      barActionRef.current = () => resume(open);
      return {
        pathname: "/practice",
        hideHeader: false,
        footer: {
          label: t("examsUi.barContinue"),
          actionLabel: t("examsUi.barContinue"),
          actionIcon: "play",
          summaryTitle: t("examsUi.barOpenTitle"),
          summarySubtitle: t("examsUi.barOpenSub"),
          busy,
          disabled: busy,
          testID: "exams-bar-continue",
          onPress: () => barActionRef.current(),
        },
      };
    }
    barActionRef.current = () => startFormat(QUICK_FORMAT);
    const hasEvolution = evolution.average !== null && evolution.last !== null;
    return {
      pathname: "/practice",
      hideHeader: false,
      footer: {
        label: hasEvolution ? t("examsUi.barQuick") : t("examsUi.barStart"),
        actionLabel: hasEvolution ? t("examsUi.barQuick") : t("examsUi.barStart"),
        actionIcon: "play",
        summaryTitle: hasEvolution
          ? t("examsUi.barEvolutionTitle", {
              average: formatPercent(evolution.average ?? 0, locale),
              last: formatPercent(evolution.last?.score ?? 0, locale),
            })
          : t("examsUi.barFirstTitle"),
        summarySubtitle: hasEvolution ? t("examsUi.barEvolutionSub") : t("examsUi.barFirstSub"),
        busy,
        disabled: busy,
        testID: "exams-bar-quick",
        onPress: () => barActionRef.current(),
      },
    };
    // startFormat/resume/trainErrors read current render via refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, review, open, busy, remainingSeconds, evolution, wrongCount, locale, t]);
  useOwnedQuestionChrome(chrome);

  // Pool/unseen only depend on the filters — typing name/count/
  // minutes must not re-hash the whole bank on every keystroke.
  const sheetPoolInfo = useMemo(() => {
    if (sheet !== "mine") return { pool: 0, unseen: 0 };
    const pool = examPool(data.questions, data.questionListItems, {
      subjectId,
      difficulty,
      questionListId: listId,
    });
    return { pool: pool.length, unseen: pool.length - lastSeenForPool(pool).size };
    // lastSeenForPool reads attempts/exposureState, listed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sheet,
    subjectId,
    difficulty,
    listId,
    data.questions,
    data.questionListItems,
    data.attempts,
    exposureState,
  ]);
  const sheetPool = { length: sheetPoolInfo.pool };
  const sheetUnseen = sheetPoolInfo.unseen;

  /* Session view ------------------------------------------------------- */

  if (session && currentEntry) {
    return (
      <View
        ref={(node) => {
          rootRef.current = node as unknown as MeasurableNode | null;
        }}
        style={styles.sections}
      >
        <Card>
          <Text style={styles.heading} accessibilityRole="header">
            {session.exam.name}
          </Text>
          <View style={styles.rowActions}>
            <Chip
              label={t("practice.examProgress", {
                current: session.index + 1,
                total: session.entries.length,
              })}
              icon="format-list-numbered"
              tone="primary"
            />
            <Chip
              label={
                remainingSeconds !== null
                  ? t("practice.examTimeLeft", { time: formatClock(remainingSeconds) })
                  : t("practice.examNoTimeLimit")
              }
              icon="timer-outline"
              tone={remainingSeconds !== null && remainingSeconds <= 60 ? "error" : "neutral"}
            />
            <Chip
              label={t("practice.examAnswered", {
                answered: session.answered.length,
                total: session.entries.length,
              })}
              icon="check-circle-outline"
              tone="success"
            />
          </View>
          <ProgressBar
            value={
              session.entries.length === 0 ? 0 : session.answered.length / session.entries.length
            }
            accessibilityLabel={t("practice.examAnswered", {
              answered: session.answered.length,
              total: session.entries.length,
            })}
            color={theme.areas.planning.accent}
          />
        </Card>
        <QuestionStemCard
          prompt={currentEntry.question.prompt}
          meta={
            session.answered.includes(currentEntry.question.id) ? (
              <Chip
                label={t("practice.answeredBadge")}
                icon="check-circle"
                tone="success"
                size="small"
              />
            ) : (
              <Chip
                label={t("practice.pendingBadge")}
                icon="clock-outline"
                tone="warning"
                size="small"
              />
            )
          }
        >
          <QuestionReadAloud question={currentEntry.question} />
          <OriginChip question={currentEntry.question} />
        </QuestionStemCard>
        <Card>
          <AnswerInput
            key={currentEntry.question.id}
            question={currentEntry.question}
            draft={session.drafts[currentEntry.question.id] ?? emptyDraft(currentEntry.question)}
            onChange={(draft) =>
              setSession({
                ...session,
                drafts: { ...session.drafts, [currentEntry.question.id]: draft },
              })
            }
          />
          {currentEntry.question.type === "essay" ? (
            <Notice
              origin="static"
              tone="primary"
              icon="information-outline"
              text={t("examsUi.essaySessionHint")}
            />
          ) : null}
          <View style={styles.gridRow}>
            <View style={styles.gridItem}>
              <AppButton
                label={t("practice.previous")}
                accessibilityLabel={t("practice.modes.previousQuestion")}
                compact
                icon="chevron-left"
                variant="secondary"
                busy={busy}
                disabled={session.index === 0}
                onPress={() => void navigate(session.index - 1)}
              />
            </View>
            <View style={styles.gridItem}>
              <AppButton
                label={t("practice.next")}
                accessibilityLabel={t("practice.modes.nextQuestion")}
                compact
                icon="chevron-right"
                variant="tonal"
                busy={busy}
                disabled={session.index >= session.entries.length - 1}
                onPress={() => void navigate(session.index + 1)}
              />
            </View>
          </View>
        </Card>
        <GlassSheet
          visible={sheet === MAP_SHEET}
          onClose={() => setSheet(null)}
          closeLabel={t("ui.close")}
        >
          <View style={{ gap: theme.spacing.sm }}>
            <Text
              accessibilityRole="header"
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {t("examsUi.mapTitle")}
            </Text>
            <Text style={sectionHint}>{t("examsUi.mapHint")}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
              {session.entries.map((entry, index) => {
                const answered = session.answered.includes(entry.question.id);
                return (
                  <Pressable
                    key={entry.examQuestion.id}
                    testID={mapTestId(index)}
                    onPress={() => void navigate(index)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: index === session.index }}
                    accessibilityLabel={[
                      t("examsUi.mapQuestion", {
                        current: index + 1,
                        total: session.entries.length,
                      }),
                      t(answered ? "practice.answeredBadge" : "practice.pendingBadge"),
                    ].join(". ")}
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: theme.shape.medium,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor:
                        index === session.index
                          ? theme.areas.planning.accent
                          : answered
                            ? (theme.colors.successContainer ?? theme.colors.surface)
                            : (theme.colors.surfaceContainerHigh ?? theme.colors.surface),
                    }}
                  >
                    <Text
                      style={{
                        color:
                          index === session.index
                            ? (theme.colors.onPrimary ?? "#fff")
                            : theme.colors.onSurface,
                        fontWeight: "800",
                        fontSize: typography.label + 1,
                      }}
                    >
                      {answered ? `${index + 1} ✓` : `${index + 1}`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </GlassSheet>
      </View>
    );
  }

  /* Review view -------------------------------------------------------- */

  if (review) {
    const breakdown = reviewBreakdown(review.entries);
    const aboveAverage =
      evolution.average !== null && evolution.finishedCount > 1 && review.score > evolution.average;
    return (
      <View
        ref={(node) => {
          rootRef.current = node as unknown as MeasurableNode | null;
        }}
        style={styles.sections}
      >
        <HeroCard
          testID={REVIEW_HERO_TEST_ID}
          area={theme.areas.planning}
          icon="medal-outline"
          eyebrow={t("examsUi.reviewHeroEyebrow")}
          title={formatPercent(review.score, locale)}
          subtitle={[
            review.exam.name,
            t("examsUi.reviewMeta", {
              correct: review.correctCount,
              total: review.entries.length,
              answered: review.answeredCount,
            }),
            aboveAverage ? t("examsUi.reviewUp") : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          ctaLabel={t("examsUi.closeReview")}
          onPress={() => setReview(null)}
        />
        {review.timeUp ? (
          <Notice
            tone="warning"
            icon="timer-off-outline"
            text={t("practice.timeUp")}
            origin="static"
          />
        ) : null}
        {breakdown.length > 1 ? (
          <Card>
            <Text style={sectionLabel}>{t("examsUi.breakdownLabel")}</Text>
            {breakdown.map((row) => (
              <View key={row.subjectId} style={styles.actions}>
                <ListRow
                  icon={profileSubjectIcon({ name: subjectName(row.subjectId) })}
                  label={subjectName(row.subjectId)}
                  subtitle={t("examsUi.breakdownMeta", { correct: row.correct, total: row.total })}
                />
                <ProgressBar
                  value={row.total === 0 ? 0 : row.correct / row.total}
                  accessibilityLabel={colonLabel(
                    subjectName(row.subjectId),
                    t("examsUi.breakdownMeta", { correct: row.correct, total: row.total }),
                  )}
                  color={theme.areas.planning.accent}
                />
              </View>
            ))}
          </Card>
        ) : null}
        <View style={styles.gridRow}>
          <View style={styles.gridItem}>
            <AppButton
              testID={TRAIN_ERRORS_TEST_ID}
              label={t("examsUi.trainErrors")}
              accessibilityLabel={
                wrongCount > 0
                  ? sentenceLabel(
                      t("examsUi.trainErrors"),
                      t("examsUi.trainErrorsMeta", { count: wrongCount }),
                    )
                  : t("examsUi.noErrors")
              }
              compact
              icon="target"
              variant="primary"
              busy={busy}
              disabled={wrongCount === 0}
              onPress={() => trainErrors(review)}
            />
          </View>
          <View style={styles.gridItem}>
            <AppButton
              testID={REDO_TEST_ID}
              label={t("examsUi.redoSimilar")}
              accessibilityLabel={sentenceLabel(
                t("examsUi.redoSimilar"),
                t("examsUi.redoSimilarMeta"),
              )}
              compact
              icon="repeat"
              variant="tonal"
              busy={busy}
              onPress={() => startFormat(formatFromExam(review.exam))}
            />
          </View>
        </View>
        {wrongCount === 0 ? (
          <Notice tone="success" icon="check-circle" text={t("examsUi.noErrors")} origin="static" />
        ) : null}
        <SectionHeader title={t("practice.examReviewTitle")} icon="clipboard-text-outline" />
        {review.entries.slice(0, reviewVisible).map((entry, index) => (
          <Card key={entry.examQuestion.id}>
            <RichText text={numberedPrompt(index, entry.question.prompt)} style={styles.prompt} />
            <OriginChip question={entry.question} />
            {entry.attempt ? (
              <GradeResultView
                isCorrect={entry.attempt.isCorrect}
                score={entry.attempt.score}
                origin="static"
              />
            ) : (
              <Notice
                tone="error"
                icon="alert-circle"
                text={t("practice.unanswered")}
                origin="static"
              />
            )}
            <AnswerKeyView question={entry.question} />
            {entry.question.type === "essay" && entry.attempt ? (
              <View style={styles.actions}>
                <Notice
                  origin="static"
                  tone="primary"
                  icon="information-outline"
                  text={t("examsUi.essayReviewHint")}
                />
                <View style={styles.gridRow}>
                  <View style={styles.gridItem}>
                    <AppButton
                      label={t("practice.essaySelfCorrect")}
                      compact
                      icon="check"
                      variant={essaySelf[entry.question.id] === true ? "primary" : "tonal"}
                      onPress={() =>
                        setEssaySelf((current) => ({ ...current, [entry.question.id]: true }))
                      }
                    />
                  </View>
                  <View style={styles.gridItem}>
                    <AppButton
                      label={t("practice.essaySelfIncorrect")}
                      compact
                      icon="close"
                      variant={essaySelf[entry.question.id] === false ? "danger" : "secondary"}
                      onPress={() =>
                        setEssaySelf((current) => ({ ...current, [entry.question.id]: false }))
                      }
                    />
                  </View>
                </View>
              </View>
            ) : null}
            <QuestionAnnotationBar
              question={data.questions.find((q) => q.id === entry.question.id) ?? entry.question}
              noteVisible
              onChanged={onChanged}
            />
          </Card>
        ))}
        {review.entries.length > reviewVisible ? (
          <AppButton
            label={[
              t("ui.showMore"),
              t("ui.showingCount", {
                shown: Math.min(reviewVisible, review.entries.length),
                total: review.entries.length,
              }),
            ].join(" · ")}
            icon="chevron-down"
            variant="tonal"
            onPress={() =>
              setReviewVisible((value) => value + listWindowSize(isLowEndModeActive()))
            }
          />
        ) : null}
        <AppButton
          label={t("examsUi.closeReview")}
          icon="close"
          variant="secondary"
          onPress={() => setReview(null)}
        />
      </View>
    );
  }

  /* Home (B): evolution hero + continue + grade + weak + history ------ */

  const subtitle = open
    ? t("examsUi.subtitleOpen")
    : firstTime
      ? t("examsUi.subtitleFirst")
      : t("examsUi.subtitleEvolution");

  const deltaPoints =
    evolution.deltaVsPrevious === null ? null : Math.round(evolution.deltaVsPrevious * 100);
  const heroBody =
    evolution.finishedCount <= 1
      ? t("examsUi.heroFirst")
      : deltaPoints !== null && deltaPoints > 0
        ? t("examsUi.heroUp", { points: deltaPoints })
        : deltaPoints !== null && deltaPoints < 0
          ? t("examsUi.heroDown")
          : t("examsUi.heroSame");

  const heroSubtitle =
    evolution.average !== null && evolution.last !== null
      ? sentenceLabel(
          heroBody,
          t("examsUi.heroMeta", {
            count: evolution.finishedCount,
            best: formatPercent(evolution.best ?? evolution.last.score, locale),
          }),
        )
      : heroBody;
  const hero =
    evolution.average !== null && evolution.last !== null && lastFinished ? (
      <View style={{ gap: theme.spacing.sm }}>
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.planning}
          icon="trending-up"
          eyebrow={t("examsUi.heroEyebrow")}
          title={t("examsUi.heroTitle", {
            average: formatPercent(evolution.average, locale),
            last: formatPercent(evolution.last.score, locale),
          })}
          subtitle={heroSubtitle}
          ctaLabel={t("examsUi.heroCta")}
          onPress={() => void openReview(lastFinished)}
        />
        <Card>
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-end",
              gap: theme.spacing.sm,
              minHeight: 88,
            }}
          >
            {evolution.bars.map((bar) => {
              const barExam = data.exams.find((exam) => exam.id === bar.examId);
              return (
                <Pressable
                  key={bar.examId}
                  testID={barTestId(bar.examId)}
                  onPress={() => {
                    if (barExam) void openReview(barExam);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t("examsUi.barLabel", {
                    date: dateLabel(barExam?.finishedAt ?? barExam?.startedAt ?? null),
                    score: formatPercent(bar.score, locale),
                    correct: bar.correctCount,
                    total: bar.totalQuestions,
                  })}
                  style={{
                    flex: 1,
                    minHeight: 88,
                    alignItems: "center",
                    justifyContent: "flex-end",
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.onSurface,
                      fontWeight: "800",
                      fontSize: typography.caption + 1,
                    }}
                  >
                    {formatPercent(bar.score, locale)}
                  </Text>
                  <View
                    style={{
                      width: "100%",
                      maxWidth: 44,
                      height: Math.max(10, Math.round(bar.score * 56)),
                      borderRadius: theme.shape.small,
                      backgroundColor:
                        bar.examId === evolution.last?.examId
                          ? theme.areas.planning.accent
                          : (theme.colors.surfaceContainerHigh ?? theme.colors.surface),
                    }}
                  />
                  <Text style={sectionHint}>
                    {t("examsUi.formatQuestions", { count: bar.totalQuestions })}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>
      </View>
    ) : (
      <View style={{ gap: theme.spacing.sm }}>
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.planning}
          icon="timer-outline"
          eyebrow={firstTime ? t("examsUi.firstEyebrow") : t("examsUi.heroEyebrow")}
          title={t("examsUi.firstTitle")}
          subtitle={t("examsUi.firstBody")}
          ctaLabel={t("examsUi.firstCta")}
          onPress={() => startFormat(QUICK_FORMAT)}
        />
        <Card>
          {[t("examsUi.rhythm1"), t("examsUi.rhythm2"), t("examsUi.rhythm3")].map((line, index) => (
            <ListRow
              key={line}
              icon={
                (["pencil-outline", "medal-outline", "trending-up"] as IconName[])[
                  index
                ] as IconName
              }
              label={line}
            />
          ))}
        </Card>
      </View>
    );

  const openRemaining = open
    ? examRemainingSeconds(open.startedAt, open.timeLimitSeconds, nowMs)
    : null;
  const continueLine = open ? (
    <Card backgroundColor={theme.areas.planning.container}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
        <GlassIconTile area={theme.areas.planning} icon="play" />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text
            numberOfLines={1}
            style={{
              color: theme.areas.planning.onContainer,
              fontWeight: "800",
              fontSize: typography.label + 2,
            }}
          >
            {t("examsUi.continueTitle")}
          </Text>
          <Text
            numberOfLines={2}
            style={{
              color: theme.areas.planning.onContainerMuted,
              fontSize: typography.caption + 1,
              fontWeight: "600",
            }}
          >
            {[
              open.name,
              openAnswered[open.id] !== undefined
                ? t("examsUi.continueMeta", {
                    answered: openAnswered[open.id],
                    total: open.totalQuestions,
                    missing: Math.max(0, open.totalQuestions - (openAnswered[open.id] ?? 0)),
                  })
                : t("examsUi.formatQuestions", { count: open.totalQuestions }),
              openRemaining !== null
                ? openRemaining <= 0
                  ? t("examsUi.continueExpired")
                  : t("examsUi.continueTime", { time: formatClock(openRemaining) })
                : t("examsUi.continueNoTime"),
            ].join(" · ")}
          </Text>
        </View>
      </View>
      <View style={styles.gridRow}>
        <View style={styles.gridItem}>
          <AppButton
            testID={CONTINUE_TEST_ID}
            label={t("examsUi.continueCta")}
            compact
            icon="play"
            variant="primary"
            busy={busy}
            onPress={() => resume(open)}
          />
        </View>
        <View style={styles.gridItem}>
          <AppButton
            label={t("examsUi.abandon")}
            compact
            icon="close-circle-outline"
            variant="danger"
            onPress={() =>
              confirmDestructive({
                title: t("practice.abandonExam"),
                message: open.name,
                cancelLabel: t("practice.cancel"),
                confirmLabel: t("practice.abandonExam"),
                onConfirm: () =>
                  void run(async () => {
                    await abandonExamById(open.id);
                  }),
              })
            }
          />
        </View>
      </View>
    </Card>
  ) : null;

  const tileArea = (index: number): AreaTokens =>
    [theme.areas.planning, theme.areas.practice, theme.areas.study, theme.areas.ai][
      index % 4
    ] as AreaTokens;

  interface Tile {
    id: string;
    icon: IconName;
    title: string;
    meta: string;
    onPress: () => void;
  }
  const tiles: Tile[] = [
    ...(lastFinished
      ? [
          {
            id: "repeat",
            icon: "repeat" as IconName,
            title: t("examsUi.tileRepeat"),
            meta: t("examsUi.tileRepeatMeta", { format: examFormatLabel(lastFinished) }),
            onPress: () => startFormat(formatFromExam(lastFinished)),
          },
        ]
      : []),
    ...(weak[0]
      ? [
          {
            id: "reinforce",
            icon: "target" as IconName,
            title: t("examsUi.tileReinforce", { subject: subjectName(weak[0].subjectId) }),
            meta: t("examsUi.tileReinforceMeta", {
              accuracy: formatPercent(weak[0].accuracy, locale),
            }),
            onPress: () =>
              startFormat(reinforceFormat((weak[0] as (typeof weak)[number]).subjectId)),
          },
        ]
      : []),
    {
      id: "quick",
      icon: "flash-outline",
      title: t("examsUi.tileQuick"),
      meta: t("examsUi.tileQuickMeta"),
      onPress: () => startFormat(QUICK_FORMAT),
    },
    ...(!lastFinished || !weak[0]
      ? [
          {
            id: "mixed",
            icon: "shuffle-variant" as IconName,
            title: t("examsUi.tileMixed"),
            meta: t("examsUi.tileMixedMeta"),
            onPress: () => startFormat(MIXED_FORMAT),
          },
        ]
      : []),
    {
      id: "mine",
      icon: "tune-variant",
      title: t("examsUi.tileMine"),
      meta: t("examsUi.tileMineMeta"),
      onPress: () => setSheet("mine"),
    },
  ];

  const sheetFormat: ExamFormat = {
    subjectId,
    difficulty,
    questionListId: listId,
    count: parsePositiveInt(count, 500) ?? 0,
    minutes: minutes.trim() ? parsePositiveInt(minutes, 1440) : null,
  };

  const statusKey = (exam: Exam) =>
    exam.status === "finished"
      ? "practice.examStatusFinished"
      : exam.status === "abandoned"
        ? "practice.examStatusAbandoned"
        : "practice.examStatusInProgress";

  return (
    <View style={styles.sections}>
      <Text style={sectionHint}>{subtitle}</Text>
      {hero}
      {continueLine}
      <View style={{ gap: theme.spacing.sm }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: theme.spacing.sm,
          }}
        >
          <Text style={sectionLabel}>{t("examsUi.gradeLabel")}</Text>
          <Text style={sectionHint}>{t("examsUi.gradeHint")}</Text>
        </View>
        {gradeRows(tiles).map((row, rowIndex) => (
          <View key={rowIndex} style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            {row.map((tile, tileIndex) => (
              <ExamTile
                key={tile.id}
                tile={tile}
                area={tileArea(rowIndex * 2 + tileIndex)}
                busy={busy}
              />
            ))}
            {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ))}
      </View>

      {weak.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: theme.spacing.sm,
            }}
          >
            <Text style={sectionLabel}>{t("examsUi.weakLabel")}</Text>
            <Text style={sectionHint}>{t("examsUi.weakHint")}</Text>
          </View>
          <Card>
            {weak.map((entry) => (
              <Pressable
                key={entry.subjectId}
                testID={weakTestId(entry.subjectId)}
                onPress={() => startFormat(reinforceFormat(entry.subjectId))}
                accessibilityRole="button"
                accessibilityLabel={colonLabel(
                  subjectName(entry.subjectId),
                  t("examsUi.weakMeta", {
                    accuracy: formatPercent(entry.accuracy, locale),
                    answered: entry.answered,
                  }),
                )}
                style={{ minHeight: 56, justifyContent: "center", gap: 6 }}
              >
                <ListRow
                  icon={profileSubjectIcon({ name: subjectName(entry.subjectId) })}
                  label={subjectName(entry.subjectId)}
                  subtitle={t("examsUi.weakMeta", {
                    accuracy: formatPercent(entry.accuracy, locale),
                    answered: entry.answered,
                  })}
                />
                <ProgressBar
                  value={entry.accuracy}
                  accessibilityLabel={colonLabel(
                    subjectName(entry.subjectId),
                    formatPercent(entry.accuracy, locale),
                  )}
                  color={theme.colors.warning}
                  seenKey={["weak", "subject", entry.subjectId].join(":")}
                />
              </Pressable>
            ))}
          </Card>
        </View>
      ) : null}

      <View style={{ gap: theme.spacing.sm }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: theme.spacing.sm,
          }}
        >
          <Text style={sectionLabel}>{t("examsUi.historyLabel")}</Text>
          <Text style={sectionHint}>{t("examsUi.historyHint", { count: data.exams.length })}</Text>
        </View>
        {data.exams.length === 0 ? (
          <Notice
            tone="primary"
            icon="timer-outline"
            text={t("examsUi.historyEmpty")}
            origin="static"
          />
        ) : (
          data.exams.slice(0, historyVisible).map((exam) => (
            <Card key={exam.id}>
              <Text style={styles.heading}>{exam.name}</Text>
              <Text style={sectionHint}>
                {[examFormatLabel(exam), dateLabel(exam.finishedAt ?? exam.startedAt)]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              <View style={styles.rowActions}>
                <Chip
                  label={t(statusKey(exam))}
                  icon={
                    exam.status === "finished"
                      ? "check-circle"
                      : exam.status === "abandoned"
                        ? "close-circle"
                        : "timer-outline"
                  }
                  tone={
                    exam.status === "finished"
                      ? "success"
                      : exam.status === "abandoned"
                        ? "error"
                        : "warning"
                  }
                  size="small"
                />
                {exam.status === "finished" && exam.score !== null ? (
                  <Chip
                    label={t("practice.examScore", {
                      score: formatPercent(exam.score, locale),
                      correct: exam.correctCount ?? 0,
                      total: exam.totalQuestions,
                    })}
                    icon="medal-outline"
                    tone="primary"
                  />
                ) : null}
              </View>
              <View style={styles.rowActions}>
                {exam.status === "in_progress" ? (
                  <>
                    <AppButton
                      label={t("practice.resumeExam")}
                      compact
                      icon="play"
                      variant="primary"
                      onPress={() => resume(exam)}
                    />
                    <AppButton
                      label={t("practice.abandonExam")}
                      compact
                      icon="close-circle-outline"
                      variant="danger"
                      onPress={() =>
                        confirmDestructive({
                          title: t("practice.abandonExam"),
                          message: exam.name,
                          cancelLabel: t("practice.cancel"),
                          confirmLabel: t("practice.abandonExam"),
                          onConfirm: () =>
                            void run(async () => {
                              await abandonExamById(exam.id);
                            }),
                        })
                      }
                    />
                  </>
                ) : null}
                {exam.status === "finished" ? (
                  <>
                    <AppButton
                      label={t("examsUi.viewReview")}
                      compact
                      icon="eye"
                      variant="tonal"
                      onPress={() => void openReview(exam)}
                    />
                    <AppButton
                      label={t("examsUi.redo")}
                      compact
                      icon="repeat"
                      variant="secondary"
                      busy={busy}
                      onPress={() => startFormat(formatFromExam(exam))}
                    />
                  </>
                ) : null}
                {exam.status === "abandoned" ? (
                  <>
                    <AppButton
                      label={t("examsUi.redo")}
                      compact
                      icon="repeat"
                      variant="tonal"
                      busy={busy}
                      onPress={() => startFormat(formatFromExam(exam))}
                    />
                    <AppButton
                      label={t("examsUi.deleteAbandoned")}
                      compact
                      icon="trash-can-outline"
                      variant="danger"
                      onPress={() =>
                        confirmDestructive({
                          title: t("examsUi.deleteTitle"),
                          message: t("examsUi.deleteBody"),
                          cancelLabel: t("practice.cancel"),
                          confirmLabel: t("examsUi.deleteAbandoned"),
                          onConfirm: () =>
                            void run(async () => {
                              await deleteExamById(exam.id);
                            }),
                        })
                      }
                    />
                  </>
                ) : null}
              </View>
            </Card>
          ))
        )}
        {data.exams.length > historyVisible ? (
          <AppButton
            label={t("examsUi.showMoreHistory")}
            icon="chevron-down"
            variant="tonal"
            onPress={() => setHistoryVisible((value) => value + HISTORY_PAGE)}
          />
        ) : null}
      </View>

      <GlassSheet
        visible={sheet === MINE_SHEET}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        <ScrollView
          contentContainerStyle={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}
        >
          <View style={{ gap: 2 }}>
            <Text
              accessibilityRole="header"
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {t("examsUi.sheetTitle")}
            </Text>
            <Text style={sectionHint}>{t("examsUi.sheetBody")}</Text>
          </View>
          <TextField
            value={name}
            onChangeText={setName}
            placeholder={t("practice.examNamePlaceholder")}
            label={t("examsUi.sheetNameLabel")}
            icon="pencil"
          />
          <ChipRow
            label={t("practice.filterSubject")}
            options={[
              { value: "", label: t("practice.examSubjectAll") },
              ...data.subjects.map((subject) => ({
                value: subject.id,
                label: subject.name,
                icon: profileSubjectIcon(subject),
              })),
            ]}
            selected={subjectId ?? EMPTY_VALUE}
            onSelect={(value) => setSubjectId(value || null)}
          />
          <ChipRow
            label={t("practice.filterDifficulty")}
            options={[
              { value: "", label: t("practice.examDifficultyAll") },
              ...DIFFICULTIES.map((value) => ({
                value,
                label: t(DIFFICULTY_KEYS[value]),
                icon: DIFFICULTY_ICONS[value],
              })),
            ]}
            selected={difficulty ?? EMPTY_VALUE}
            onSelect={(value) => setDifficulty((value || null) as Difficulty | null)}
          />
          {data.questionLists.length > 0 ? (
            <ChipRow
              label={t("practice.examListLabel")}
              options={[
                { value: "", label: t("practice.examListAll") },
                ...data.questionLists.map((list) => ({
                  value: list.id,
                  label: list.name,
                  icon: "format-list-bulleted" as const,
                })),
              ]}
              selected={listId ?? EMPTY_VALUE}
              onSelect={(value) => setListId(value || null)}
            />
          ) : null}
          <View style={{ gap: theme.spacing.sm }}>
            <Text style={sectionLabel}>{t("examsUi.sheetCountLabel")}</Text>
            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              {[10, 20, 40].map((preset) => (
                <Chip
                  key={preset}
                  label={String(preset)}
                  selected={count === String(preset)}
                  onPress={() => setCount(String(preset))}
                />
              ))}
            </View>
            <TextField
              value={count}
              onChangeText={setCount}
              placeholder={t("practice.examCountPlaceholder")}
              label={t("examsUi.sheetCountLabel")}
              {...(formErrors.count ? { error: formErrors.count } : {})}
              icon="numeric"
              numeric
            />
          </View>
          <View style={{ gap: theme.spacing.sm }}>
            <Text style={sectionLabel}>{t("examsUi.sheetTimeLabel")}</Text>
            <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
              <Chip
                label={t("examsUi.sheetTimeNone")}
                selected={minutes.trim() === EMPTY_VALUE}
                onPress={() => setMinutes(EMPTY_VALUE)}
              />
              {[20, 40, 60].map((preset) => (
                <Chip
                  key={preset}
                  label={t("examsUi.formatMinutes", { count: preset })}
                  selected={minutes === String(preset)}
                  onPress={() => setMinutes(String(preset))}
                />
              ))}
            </View>
            <TextField
              value={minutes}
              onChangeText={setMinutes}
              placeholder={t("practice.examTimePlaceholder")}
              label={t("examsUi.sheetTimeLabel")}
              helper={t("ui.optional")}
              {...(formErrors.minutes ? { error: formErrors.minutes } : {})}
              icon="timer-outline"
              numeric
            />
          </View>
          <Notice
            origin="static"
            tone={sheetPool.length === 0 ? "warning" : "primary"}
            icon="layers-outline"
            text={
              sheetPool.length === 0
                ? t("examsUi.sheetPoolEmpty")
                : sheetFormat.count > 0 && sheetPool.length < sheetFormat.count
                  ? t("examsUi.sheetPoolShort", {
                      pool: sheetPool.length,
                      requested: sheetFormat.count,
                    })
                  : t("examsUi.sheetPool", { pool: sheetPool.length, unseen: sheetUnseen })
            }
          />
          <AppButton
            testID={SHEET_START_TEST_ID}
            label={t("examsUi.sheetStart")}
            icon="play"
            variant="primary"
            glass="prominent"
            busy={busy}
            disabled={sheetPool.length === 0}
            onPress={startFromSheet}
          />
        </ScrollView>
      </GlassSheet>
    </View>
  );
}

function ExamTile({
  tile,
  area,
  busy,
}: {
  tile: { id: string; icon: IconName; title: string; meta: string; onPress: () => void };
  area: AreaTokens;
  busy: boolean;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0, minHeight: 148 }, press.style]}>
      <GradientSurface
        area={area}
        decorativeIcon={tile.icon}
        emphasis="supporting"
        style={{ flex: 1 }}
      >
        <Pressable
          {...press.handlers}
          testID={tileTestId(tile.id)}
          onPress={tile.onPress}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={[tile.title, tile.meta].join(". ")}
          style={{ flex: 1, minWidth: 0, padding: 16, justifyContent: "space-between", gap: 10 }}
        >
          <GlassIconTile area={area} icon={tile.icon} />
          <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
            <Text
              numberOfLines={2}
              style={{
                color: area.onContainer,
                fontSize: typography.label + 3,
                lineHeight: (typography.label + 3) * 1.2,
                fontWeight: "800",
              }}
            >
              {tile.title}
            </Text>
            <Text
              numberOfLines={3}
              style={{
                color: area.onContainerMuted,
                fontSize: typography.caption + 1,
                lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                fontWeight: "600",
              }}
            >
              {tile.meta}
            </Text>
          </View>
        </Pressable>
      </GradientSurface>
    </Animated.View>
  );
}
