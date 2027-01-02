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
 * Responder questão A+C+B (2026-12-30): EXAM mode on the unified
 * shell — select auto-saves, free navigation (Anterior · Próxima ·
 * Finalizar pinned above the island), ExamMapSheet with
 * respondida/branco/marcada/atual + pendentes filter, mark for
 * review, pause hides the question and freezes the clock in
 * session (the exam record has no paused-remaining field, so
 * leaving keeps answers/resume but the wall clock from startedAt
 * keeps counting — exit copy says only what is true), finish
 * sheet naming the blanks, exit sheet, SaveErrorNotice with
 * retry, input locked while saving, no confidence/feedback
 * during, review = ReviewQuestionCard (stem + alternatives +
 * você × correta + cascade; conceptLabel from subject · topic,
 * explanation from attached/cached commentary only — never live
 * AI, never blocking). No Alert.alert left in this file.
 *
 * Kept from before: frozen question snapshot, save on navigate,
 * auto-finish at the time limit, Android back confirms saving the
 * draft, paginated review, preserved form, key only at the end,
 * Ferramentas hero/subtitle untouched, island intact. Fixed bar
 * above the island, focus-owned, pathname /practice.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  isAnnulledQuestion,
  type Difficulty,
  type Exam,
  type Question,
} from "@study-platform/core";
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
import { SectionHeader } from "../section-header";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { useScreenScroll, type MeasurableNode } from "../screen";
import { QuestionAnnotationBar } from "./annotation";
import { AnswerInput } from "./answer-input";
import {
  AnswerSessionHeader,
  ExamMapSheet,
  ExitSessionSheet,
  FinishExamSheet,
  PausedSessionView,
  ReviewQuestionCard,
  SaveErrorNotice,
} from "../answer-session/answer-session";
import { blankIndexes } from "../answer-session/answer-session-logic";
import { CelebrationHero } from "../celebration-p6";
import { celebrationP6Eligible } from "../celebration-p6-logic";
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
import { ChipRow, Notice, QuestionChips, TextField, useLearningStyles } from "./shared";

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
  /** Pilot P6: arrived by finishing now (hero first); history
   * opens the review directly, never replays the celebration. */
  justFinished: boolean;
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
const FINISH_SHEET = "finish" as const;
const PAUSE_ICON = "pause-circle-outline" as const;
const EXIT_SHEET = "exit" as const;
const MINE_SHEET = "mine" as const;
const EMPTY_VALUE = "";
const barTestId = (id: string) => `exams-bar-${id}`;
const weakTestId = (id: string) => `exams-weak-${id}`;
const tileTestId = (id: string) => `exams-tile-${id}`;
const colonLabel = (head: string, tail: string) => `${head}: ${tail}`;
const sentenceLabel = (head: string, tail: string) => `${head}. ${tail}`;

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
  // Pilot P6: exam id whose hero already handed over to the
  // review ("Ver resultado" tapped); keyed so a later finish of
  // another exam celebrates again.
  const [heroDoneFor, setHeroDoneFor] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"mine" | "map" | "finish" | "exit" | null>(null);
  const [markedIds, setMarkedIds] = useState<ReadonlySet<string>>(new Set());
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [homeNotice, setHomeNotice] = useState<string | null>(null);
  const [poolPrompt, setPoolPrompt] = useState<{
    kind: "empty" | "short";
    format: ExamFormat;
    ids: string[];
    name: string;
    available: number;
  } | null>(null);
  const [confirmPrompt, setConfirmPrompt] = useState<{
    title: string;
    body: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);
  const [formErrors, setFormErrors] = useState<{ count?: string; minutes?: string }>({});
  const [nowMs, setNowMs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(HISTORY_PAGE);
  const [openAnswered, setOpenAnswered] = useState<Record<string, number>>({});
  const [essaySelf, setEssaySelf] = useState<Record<string, boolean>>({});
  const [exposureState, setExposureState] = useState<QuestionExposureState>(emptyExposureState);
  const [reviewVisible, setReviewVisible] = useState(() => listWindowSize(isLowEndModeActive()));
  const finishingRef = useRef(false);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const savedJsonRef = useRef<Record<string, string>>({});
  const saveRetryRef = useRef<(() => Promise<boolean>) | null>(null);
  const saveFailedRef = useRef(false);
  const savingCountRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pausedAtRef = useRef<number | null>(null);
  const pauseShiftRef = useRef(0);
  const lastTimeUpRetryRef = useRef(0);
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
  const topicName = (id: string | null) =>
    id ? (data.topics.find((topic) => topic.id === id)?.name ?? null) : null;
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
    setMarkedIds(new Set());
    setPaused(false);
    pausedAtRef.current = null;
    pauseShiftRef.current = 0;
    saveFailedRef.current = false;
    setSaveFailed(false);
    saveRetryRef.current = null;
    savedJsonRef.current = savedJson;
    // Resume where the student left: first still-blank question.
    const firstBlank = entries.findIndex((entry) => entry.attempt === null);
    setSession({
      exam,
      entries,
      index: firstBlank === -1 ? 0 : firstBlank,
      drafts,
      answered,
      savedJson,
    });
  };

  const resume = (exam: Exam) => {
    void examEntries(exam.id)
      .then((entries) => openSession(exam, entries))
      .catch(() => setHomeNotice(t("practice.errorGeneric")));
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
      setHomeNotice(null);
      onChanged();
    } catch {
      setSheet(null);
      setHomeNotice(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  /** 1-tap preset / repeat / reinforce: pool counted first. */
  const startFormat = (format: ExamFormat, nameOverride?: string) => {
    if (busy) return;
    const pool = examPool(data.questions, data.questionListItems, format);
    if (pool.length === 0) {
      setSheet(null);
      setPoolPrompt({ kind: "empty", format, ids: [], name: "", available: 0 });
      return;
    }
    const draw = drawExamQuestions(pool, lastSeenForPool(pool), format.count);
    const ids = draw.questions.map((question) => question.id);
    const examName = nameOverride?.trim() || autoName(format, ids.length);
    if (pool.length < format.count) {
      setSheet(null);
      setPoolPrompt({
        kind: "short",
        format,
        ids,
        name: examName,
        available: pool.length,
      });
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

  /* Session engine: EXAM mode, free navigation ----------------------
   * Selecting auto-saves (serialized queue; essay/fill-blank
   * debounce while typing). Selection is never lost on map jump,
   * finish, timer or exit: every transition flushes first, and a
   * failed save keeps the draft + SaveErrorNotice retry instead
   * of a native Alert. Input locks while a save is in flight. */

  const persistDraft = (
    examId: string,
    question: Question,
    draft: AnswerDraft,
  ): Promise<boolean> => {
    const json = JSON.stringify(draft);
    if (savedJsonRef.current[question.id] === json) return Promise.resolve(true);
    const runSave = async (): Promise<boolean> => {
      if (savedJsonRef.current[question.id] === json) return true;
      savingCountRef.current += 1;
      setSaving(true);
      try {
        await answerExamQuestion(examId, question, draftToAnswer(question, draft));
        savedJsonRef.current = { ...savedJsonRef.current, [question.id]: json };
        saveFailedRef.current = false;
        setSaveFailed(false);
        saveRetryRef.current = null;
        setSession((current) =>
          current && current.exam.id === examId
            ? {
                ...current,
                answered: current.answered.includes(question.id)
                  ? current.answered
                  : [...current.answered, question.id],
                savedJson: { ...current.savedJson, [question.id]: json },
              }
            : current,
        );
        return true;
      } catch {
        saveFailedRef.current = true;
        setSaveFailed(true);
        saveRetryRef.current = () => persistDraft(examId, question, draft);
        return false;
      } finally {
        savingCountRef.current -= 1;
        if (savingCountRef.current <= 0) setSaving(false);
      }
    };
    const result = saveQueueRef.current.then(runSave, runSave);
    saveQueueRef.current = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  /** Flush pending/failed saves + the current complete draft. */
  const flushCurrent = async (current: ExamSession): Promise<boolean> => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (saveFailedRef.current && saveRetryRef.current) {
      const ok = await saveRetryRef.current();
      if (!ok) return false;
    }
    const entry = current.entries[current.index];
    const draft = entry ? current.drafts[entry.question.id] : undefined;
    if (entry && draft && isDraftComplete(entry.question, draft)) {
      return persistDraft(current.exam.id, entry.question, draft);
    }
    await saveQueueRef.current;
    return !saveFailedRef.current;
  };

  const onDraftChange = (entry: ExamQuestionEntry, draft: AnswerDraft) => {
    const current = sessionRef.current;
    if (!current) return;
    setSession((previous) =>
      previous
        ? { ...previous, drafts: { ...previous.drafts, [entry.question.id]: draft } }
        : previous,
    );
    if (!isDraftComplete(entry.question, draft)) return;
    if (entry.question.type === "essay" || entry.question.type === "fill_blank") {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        void persistDraft(current.exam.id, entry.question, draft);
      }, 700);
      return;
    }
    void persistDraft(current.exam.id, entry.question, draft);
  };

  const navigate = async (index: number) => {
    const current = sessionRef.current;
    if (!current || paused) return;
    setBusy(true);
    try {
      const ok = await flushCurrent(current);
      setSheet(null);
      if (!ok) return; // stay; SaveErrorNotice carries the retry
      setSession((previous) =>
        previous
          ? {
              ...previous,
              index: Math.max(0, Math.min(index, previous.entries.length - 1)),
            }
          : previous,
      );
    } finally {
      setBusy(false);
    }
  };
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const finish = async (timeUp: boolean) => {
    const current = sessionRef.current;
    if (!current || finishingRef.current) return;
    finishingRef.current = true;
    setBusy(true);
    try {
      const ok = await flushCurrent(current);
      if (!ok) {
        // Never finish over an unsaved selection; the timer path
        // retries at most every 5s instead of spamming saves.
        if (timeUp) lastTimeUpRetryRef.current = Date.now();
        setSheet(null);
        return;
      }
      const result: ExamResult = await finishExamById(current.exam.id);
      const entries = await examEntries(current.exam.id);
      setSession(null);
      setSheet(null);
      setPaused(false);
      pausedAtRef.current = null;
      setEssaySelf({});
      setReviewVisible(listWindowSize(isLowEndModeActive()));
      setReview({
        exam: result.exam,
        entries,
        answeredCount: result.answeredCount,
        correctCount: result.correctCount,
        score: result.score,
        timeUp,
        justFinished: true,
      });
      onChanged();
    } catch {
      saveFailedRef.current = true;
      setSaveFailed(true);
      saveRetryRef.current = () => {
        saveFailedRef.current = false;
        setSaveFailed(false);
        saveRetryRef.current = null;
        return finish(timeUp).then(() => !saveFailedRef.current);
      };
      setSheet(null);
    } finally {
      finishingRef.current = false;
      setBusy(false);
    }
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  /** Finish opens the sheet naming the blanks (view them first). */
  const confirmFinish = () => {
    if (!sessionRef.current || paused) return;
    setSheet(FINISH_SHEET);
  };
  const confirmFinishRef = useRef(confirmFinish);
  confirmFinishRef.current = confirmFinish;

  const leaveExam = async () => {
    const current = sessionRef.current;
    if (!current) return;
    // A save already failed and the retry notice is on screen:
    // leaving now is the student's conscious discard, never a
    // trap inside the session.
    if (saveFailedRef.current) {
      setSheet(null);
      setSession(null);
      setPaused(false);
      pausedAtRef.current = null;
      onChanged();
      return;
    }
    setBusy(true);
    try {
      const ok = await flushCurrent(current);
      setSheet(null);
      if (!ok) return; // stay; nothing is lost, retry is on screen
      setSession(null);
      setPaused(false);
      pausedAtRef.current = null;
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  const leaveExamRef = useRef(leaveExam);
  leaveExamRef.current = leaveExam;

  /** Pause hides the question and freezes the clock in session.
   * The exam record has no paused-remaining field: leaving while
   * paused keeps answers + resume, but the wall clock from
   * startedAt keeps counting (honest, reported). */
  const togglePause = async () => {
    if (paused) {
      if (pausedAtRef.current !== null) {
        pauseShiftRef.current += Date.now() - pausedAtRef.current;
        pausedAtRef.current = null;
      }
      setPaused(false);
      return;
    }
    const current = sessionRef.current;
    if (!current) return;
    const ok = await flushCurrent(current);
    if (!ok) return;
    pausedAtRef.current = Date.now();
    setSheet(null);
    setPaused(true);
  };
  const togglePauseRef = useRef(togglePause);
  togglePauseRef.current = togglePause;

  useEffect(() => {
    if (!session || session.exam.timeLimitSeconds === null || paused) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
      const current = sessionRef.current;
      if (
        current &&
        Date.now() - lastTimeUpRetryRef.current > 5_000 &&
        isExamExpired(
          current.exam.startedAt,
          current.exam.timeLimitSeconds,
          Date.now() - pauseShiftRef.current,
        )
      ) {
        void finishRef.current(true);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [session, paused]);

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
        justFinished: false,
      });
    } catch {
      setHomeNotice(t("practice.errorGeneric"));
    }
  };
  const openReviewRef = useRef(openReview);
  openReviewRef.current = openReview;

  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      if (sheet !== null) {
        setSheet(null);
      } else {
        setSheet(EXIT_SHEET);
      }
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
    ? examRemainingSeconds(
        session.exam.startedAt,
        session.exam.timeLimitSeconds,
        (paused && pausedAtRef.current !== null ? pausedAtRef.current : nowMs) -
          pauseShiftRef.current,
      )
    : null;

  // Effective answered = saved ∪ complete draft not yet flushed
  // (auto-save in flight), so map/finish never call a selected
  // answer blank. Annulled slots never count as blank.
  const answeredIndexes = new Set<number>();
  const markedIndexes = new Set<number>();
  const annulledIndexes = new Set<number>();
  session?.entries.forEach((entry, index) => {
    const draft = session.drafts[entry.question.id];
    if (
      session.answered.includes(entry.question.id) ||
      (draft && isDraftComplete(entry.question, draft))
    ) {
      answeredIndexes.add(index);
    }
    if (markedIds.has(entry.question.id)) markedIndexes.add(index);
    if (isAnnulledQuestion(entry.question)) annulledIndexes.add(index);
  });
  const blankList = session
    ? blankIndexes({ total: session.entries.length, answeredIndexes, annulledIndexes })
    : [];

  const setNowBar = useUiStore((state) => state.setNowBar);
  const ownsNowBarRef = useRef(false);
  useEffect(() => {
    if (!session || session.exam.timeLimitSeconds === null) {
      if (ownsNowBarRef.current) {
        ownsNowBarRef.current = false;
        setNowBar(null);
      }
      return;
    }
    ownsNowBarRef.current = true;
    setNowBar({
      label: session.exam.name,
      detail: t("answerSessionUi.questionOf", {
        current: session.index + 1,
        total: session.entries.length,
      }),
      remainingSeconds,
      progress: session.entries.length > 0 ? answeredIndexes.size / session.entries.length : 0,
      paused,
      onTogglePause: () => void togglePauseRef.current(),
    });
    // answeredIndexes is rebuilt per render; size is the signal.
  }, [session, remainingSeconds, paused, answeredIndexes.size, setNowBar, t]);
  useEffect(
    () => () => {
      if (ownsNowBarRef.current) setNowBar(null);
    },
    [setNowBar],
  );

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
      // EXAM bar: Anterior · Próxima only, pinned above the
      // island — frequent navigation separated from the terminal
      // action (Finalizar quiet in header flag + Mapa, Gabriel
      // 2026-12-30); last question Próxima becomes Revisar e
      // finalizar. Secondary label = full accessibility
      // sentence, actionLabel = short visible text.
      if (paused) return { pathname: "/practice", hideHeader: false, footer: null };
      const isLast = session.index >= session.entries.length - 1;
      barActionRef.current = () =>
        isLast ? confirmFinishRef.current() : void navigateRef.current(session.index + 1);
      barSecondaryRef.current = () => void navigateRef.current(session.index - 1);
      return {
        pathname: "/practice",
        hideHeader: false,
        footer: {
          label: isLast ? t("answerSessionUi.reviewAndFinish") : t("answerSessionUi.next"),
          accessibilityLabel: isLast
            ? t("answerSessionUi.reviewAndFinishLabel")
            : t("practice.modes.nextQuestion"),
          actionLabel: isLast ? t("answerSessionUi.reviewAndFinish") : t("answerSessionUi.next"),
          actionIcon: "chevron-right",
          busy,
          disabled: busy,
          testID: "exams-bar-next",
          onPress: () => barActionRef.current(),
          secondary: {
            label: t("practice.modes.previousQuestion"),
            actionLabel: t("answerSessionUi.previous"),
            actionIcon: "chevron-left",
            testID: "exams-bar-previous",
            disabled: busy || session.index === 0,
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
  }, [
    session,
    review,
    open,
    busy,
    paused,
    answeredIndexes.size,
    remainingSeconds,
    evolution,
    wrongCount,
    locale,
    t,
  ]);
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
    const mapPillLabel = [
      t("answerSessionUi.map"),
      `${session.index + 1}/${session.entries.length}`,
    ].join(" ");
    const currentMarked = markedIds.has(currentEntry.question.id);
    const currentAnswered = answeredIndexes.has(session.index);
    return (
      <View
        ref={(node) => {
          rootRef.current = node as unknown as MeasurableNode | null;
        }}
        style={styles.sections}
      >
        <AnswerSessionHeader
          title={session.exam.name}
          counter={t("answerSessionUi.questionOf", {
            current: session.index + 1,
            total: session.entries.length,
          })}
          progressLabel={t("examsUi.sessionAnswered", {
            answered: answeredIndexes.size,
            total: session.entries.length,
          })}
          fraction={
            session.entries.length === 0 ? 0 : answeredIndexes.size / session.entries.length
          }
          backLabel={t("practice.modes.quitSession")}
          onBack={() => setSheet(EXIT_SHEET)}
          mapLabel={mapPillLabel}
          mapAccessibilityLabel={t("answerSessionUi.mapLabel", {
            current: session.index + 1,
            total: session.entries.length,
            pending: session.entries.length - answeredIndexes.size,
          })}
          onMap={() => setSheet(MAP_SHEET)}
          finishAccessibilityLabel={t("answerSessionUi.finishTitle")}
          onFinish={() => confirmFinish()}
          timerLabel={remainingSeconds !== null ? formatClock(remainingSeconds) : null}
          timerUrgent={remainingSeconds !== null && remainingSeconds <= 60}
        />
        {saveFailed ? <SaveErrorNotice onRetry={() => void saveRetryRef.current?.()} /> : null}
        {paused ? (
          <PausedSessionView
            onResume={() => void togglePauseRef.current()}
            onLeave={() => void leaveExamRef.current()}
          />
        ) : (
          <>
            <View style={styles.rowActions}>
              <Chip
                label={t(
                  currentMarked ? "answerSessionUi.unmarkReview" : "answerSessionUi.markForReview",
                )}
                icon={currentMarked ? "flag" : "flag-outline"}
                tone="warning"
                selected={currentMarked}
                onPress={() =>
                  setMarkedIds((previous) => {
                    const next = new Set(previous);
                    if (next.has(currentEntry.question.id)) {
                      next.delete(currentEntry.question.id);
                    } else {
                      next.add(currentEntry.question.id);
                    }
                    return next;
                  })
                }
              />
              <Chip
                label={t("answerSessionUi.pause")}
                icon={PAUSE_ICON}
                onPress={() => void togglePauseRef.current()}
              />
              <Chip
                label={
                  saving
                    ? t("answerSessionUi.saving")
                    : currentAnswered
                      ? t("answerSessionUi.savedAuto")
                      : t("practice.pendingBadge")
                }
                icon={saving ? "sync" : currentAnswered ? "check-circle" : "clock-outline"}
                tone={currentAnswered && !saving ? "success" : "neutral"}
                size="small"
              />
            </View>
            <QuestionStemCard
              prompt={currentEntry.question.prompt}
              meta={
                <QuestionChips
                  question={currentEntry.question}
                  subject={subjectName(currentEntry.question.subjectId)}
                  topic={topicName(currentEntry.question.topicId)}
                />
              }
            >
              <QuestionReadAloud question={currentEntry.question} />
            </QuestionStemCard>
            {/* Alternatives loose under the stem, no extra Card.
                No feedback/confidence during the exam. */}
            <AnswerInput
              key={currentEntry.question.id}
              question={currentEntry.question}
              draft={session.drafts[currentEntry.question.id] ?? emptyDraft(currentEntry.question)}
              disabled={saving || busy}
              onChange={(draft) => onDraftChange(currentEntry, draft)}
            />
            {currentEntry.question.type === "essay" ? (
              <Notice
                origin="static"
                tone="primary"
                icon="information-outline"
                text={t("examsUi.essaySessionHint")}
              />
            ) : null}
          </>
        )}
        <ExamMapSheet
          visible={sheet === MAP_SHEET}
          total={session.entries.length}
          currentIndex={session.index}
          answeredIndexes={answeredIndexes}
          markedIndexes={markedIndexes}
          annulledIndexes={annulledIndexes}
          onSelect={(index) => void navigate(index)}
          onFinish={() => confirmFinish()}
          onClose={() => setSheet(null)}
        />
        <FinishExamSheet
          visible={sheet === FINISH_SHEET}
          blankDisplayNumbers={blankList.map((index) => String(index + 1))}
          busy={busy}
          onViewBlanks={() => {
            const first = blankList[0];
            if (first !== undefined) void navigate(first);
          }}
          onFinish={() => void finish(false)}
          onClose={() => setSheet(null)}
        />
        <ExitSessionSheet
          visible={sheet === EXIT_SHEET}
          title={t("refinement2b.enemQuitTitle")}
          body={t("answerSessionUi.exitBody")}
          stayLabel={t("practice.modes.stay")}
          leaveLabel={t("practice.modes.quitConfirm")}
          onStay={() => setSheet(null)}
          onLeave={() => void leaveExam()}
        />
      </View>
    );
  }

  /* Review view -------------------------------------------------------- */

  if (review) {
    // Pilot P6 gate: fresh finish celebrates first; score and
    // gabarito below exist only after "Ver resultado". No time
    // stat: the exam wall clock spans pauses (see header note).
    if (
      review.justFinished &&
      heroDoneFor !== review.exam.id &&
      // QA 2027-01-01: quick/reinforce (10) and tiny custom
      // exams keep the everyday gesture — hero is rare only.
      celebrationP6Eligible({
        mode: "simulado",
        pastExamComplete: null,
        total: review.entries.length,
      })
    ) {
      return (
        <View style={styles.sections}>
          <CelebrationHero
            title={review.exam.name}
            answered={review.answeredCount}
            total={review.entries.length}
            blank={Math.max(0, review.entries.length - review.answeredCount)}
            onSeeResult={() => setHeroDoneFor(review.exam.id)}
            onReviewLater={() => setReview(null)}
          />
        </View>
      );
    }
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
        {homeNotice ? (
          <Notice
            tone="error"
            icon="alert-circle"
            text={homeNotice}
            origin="action"
            actionLabel={t("ui.close")}
            onAction={() => setHomeNotice(null)}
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
          <ReviewQuestionCard
            key={entry.examQuestion.id}
            question={entry.question}
            attempt={entry.attempt}
            subjectName={subjectName(entry.question.subjectId)}
            topicName={topicName(entry.question.topicId)}
            extra={String(index + 1)}
          >
            {entry.question.type === "essay" && entry.attempt ? (
              <View style={styles.actions}>
                <Notice
                  origin="static"
                  tone="primary"
                  icon="information-outline"
                  text={t("examsUi.essayReviewHint")}
                />
                <Notice
                  origin="static"
                  tone="warning"
                  icon="lock-outline"
                  text={t("answerSessionUi.essayLocked")}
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
          </ReviewQuestionCard>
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
              setConfirmPrompt({
                title: t("practice.abandonExam"),
                body: open.name,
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
      {homeNotice ? (
        <Notice
          tone="error"
          icon="alert-circle"
          text={homeNotice}
          origin="action"
          actionLabel={t("ui.close")}
          onAction={() => setHomeNotice(null)}
        />
      ) : null}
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
                        setConfirmPrompt({
                          title: t("practice.abandonExam"),
                          body: exam.name,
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
                        setConfirmPrompt({
                          title: t("examsUi.deleteTitle"),
                          body: t("examsUi.deleteBody"),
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
        visible={poolPrompt !== null}
        onClose={() => setPoolPrompt(null)}
        closeLabel={t("ui.close")}
      >
        {poolPrompt ? (
          <View style={styles.actions}>
            <Text
              accessibilityRole="header"
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {poolPrompt.kind === "empty"
                ? t("examsUi.poolEmptyTitle")
                : t("examsUi.poolShortTitle", { available: poolPrompt.available })}
            </Text>
            <Text style={styles.body}>
              {poolPrompt.kind === "empty"
                ? t("examsUi.poolEmptyBody")
                : t("examsUi.poolShortBody", {
                    requested: poolPrompt.format.count,
                    available: poolPrompt.available,
                  })}
            </Text>
            <AppButton
              label={
                poolPrompt.kind === "empty"
                  ? t("examsUi.poolEmptyQuick")
                  : t("examsUi.poolShortConfirm", { available: poolPrompt.available })
              }
              icon="play"
              variant="primary"
              busy={busy}
              onPress={() => {
                const prompt = poolPrompt;
                setPoolPrompt(null);
                if (prompt.kind === "empty") {
                  startFormat(QUICK_FORMAT);
                } else {
                  void doStart(prompt.format, prompt.ids, prompt.name);
                }
              }}
            />
            <AppButton
              label={t("practice.cancel")}
              icon="close"
              variant="ghost"
              onPress={() => setPoolPrompt(null)}
            />
          </View>
        ) : null}
      </GlassSheet>

      <GlassSheet
        visible={confirmPrompt !== null}
        onClose={() => setConfirmPrompt(null)}
        closeLabel={t("ui.close")}
      >
        {confirmPrompt ? (
          <View style={styles.actions}>
            <Text
              accessibilityRole="header"
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {confirmPrompt.title}
            </Text>
            <Text style={styles.body}>{confirmPrompt.body}</Text>
            <AppButton
              label={confirmPrompt.confirmLabel}
              icon="close-circle-outline"
              variant="danger"
              onPress={() => {
                const prompt = confirmPrompt;
                setConfirmPrompt(null);
                prompt.onConfirm();
              }}
            />
            <AppButton
              label={t("practice.cancel")}
              icon="close"
              variant="ghost"
              onPress={() => setConfirmPrompt(null)}
            />
          </View>
        ) : null}
      </GlassSheet>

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
