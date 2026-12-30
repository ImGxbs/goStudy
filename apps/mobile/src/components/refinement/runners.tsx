/**
 * Shared Refinement 1 runners: one-question-at-a-time practice
 * (guided blocks, error-notebook re-practice, placement) and the
 * due-flashcard block. Answers/gabaritos are never rendered before
 * answering; placement hides feedback until the end. Progress
 * callbacks carry exact resume state (index, own drafts, attempt
 * ids) so killing the app mid-block resumes precisely.
 */
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Attempt, Flashcard, FlashcardGrade, Question } from "@study-platform/core";

import {
  draftToAnswer,
  emptyDraft,
  hasDraftAttempt,
  isDraftComplete,
  type AnswerDraft,
} from "../../services/learning-logic";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { clozeFilledText, parseCloze } from "../../product/slice7-logic";
import { gradeFlashcard, solveQuestion } from "../../services/learning-service";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { QuestionAnnotationBar } from "../learning/annotation";
import { ExpandedFlashcard } from "../learning/expanded-flashcard";
import { AnswerInput, AnswerKeyView } from "../learning/answer-input";
import { QuestionStemCard } from "../learning/question-stem";
import {
  AnswerPill,
  Notice,
  NoticeSlot,
  QuestionChips,
  useLearningStyles,
} from "../learning/shared";
import { FeedbackCascade, SaveErrorNotice } from "../answer-session/answer-session";
import { incompleteReasonKey, showConfidence } from "../answer-session/answer-session-logic";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { useScreenScroll, type MeasurableNode } from "../screen";
import {
  CalibrationFeedback,
  ConfidenceChips,
  type ConfidenceValue,
} from "../learning-science/confidence";
import { HintPanel, TutorPanel } from "./ai-tools";
import {
  beginRepairRetry,
  createRepairSession,
  disabledRepairChoices,
  firstWrongChoice,
  giveUpRepair,
  submitRepairChoice,
  type RepairSession,
} from "../../learning-loops/distractor-feedback-logic";
import {
  isRepairQuestion,
  RepairFeedbackPanel,
  repairChoiceFromDraft,
} from "../learning-loops/learning-loops";
import { QuestionReadAloud } from "./read-aloud";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

export interface QuestionRunnerProgress {
  index: number;
  drafts: Record<string, AnswerDraft>;
  attemptIds: Record<string, string>;
  attempts: Record<string, Attempt>;
}

export interface QuestionRunnerFinishMeta {
  repairedIds: string[];
  /** Named trap corrected per repaired question (confident only). */
  repairedTraps: Record<string, string>;
}

export interface QuestionRunnerProps {
  questions: Question[];
  subjectName: (subjectId: string) => string;
  topicName: (topicId: string | null) => string | null;
  /** immediate = gabarito after each answer; atEnd = placement. */
  feedback: "immediate" | "atEnd";
  initial?: Partial<QuestionRunnerProgress> | undefined;
  onProgress?: ((progress: QuestionRunnerProgress) => void) | undefined;
  onFinish: (attempts: Record<string, Attempt>, meta: QuestionRunnerFinishMeta) => void;
  onQuit?: (() => void) | undefined;
  finishLabel?: string | undefined;
  /** Slice 4 attempt context (pretest unscored / placement). */
  attemptContext?: "practice" | "pretest" | "placement" | undefined;
}

export function QuestionRunner({
  questions,
  subjectName,
  topicName,
  feedback,
  initial,
  onProgress,
  onFinish,
  onQuit,
  finishLabel,
  attemptContext = "practice",
}: QuestionRunnerProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [index, setIndex] = useState(() =>
    Math.min(initial?.index ?? 0, Math.max(0, questions.length - 1)),
  );
  const [drafts, setDrafts] = useState<Record<string, AnswerDraft>>(() => ({
    ...Object.fromEntries(questions.map((q) => [q.id, emptyDraft(q)])),
    ...(initial?.drafts ?? {}),
  }));
  const [attempts, setAttempts] = useState<Record<string, Attempt>>(initial?.attempts ?? {});
  const [essayRevealed, setEssayRevealed] = useState(false);
  const [needsAnswer, setNeedsAnswer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const pendingRecord = useRef<{
    essaySelfCorrect: boolean | undefined;
    hintOverride: number | undefined;
    draftOverride: AnswerDraft | undefined;
  } | null>(null);
  const [confidences, setConfidences] = useState<Record<string, ConfidenceValue>>({});
  const [hintLevels, setHintLevels] = useState<Record<string, number>>({});
  // Learning loops repair retry (immediate practice only; pretest
  // stays a clean diagnostic, placement stays feedback-free).
  const [repairSessions, setRepairSessions] = useState<Record<string, RepairSession>>({});
  const [repairedIds, setRepairedIds] = useState<string[]>([]);
  const questionStartedAt = useRef(Date.now());
  const screenScroll = useScreenScroll();
  const rootRef = useRef<MeasurableNode | null>(null);
  useEffect(() => {
    screenScroll?.scrollToField(rootRef.current);
  }, [index, screenScroll]);

  // Android back quits the runner (same as its quit button):
  // guided block, error re-practice and placement all resume
  // from saved progress, so no confirmation is needed.
  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      onQuit?.();
      return true;
    },
    { enabled: onQuit !== undefined },
  );

  const question = questions[index];
  if (!question) return null;
  const draft = drafts[question.id] ?? emptyDraft(question);
  const attempt = attempts[question.id] ?? null;
  const isLast = index === questions.length - 1;
  const answeredCount = questions.filter((q) => attempts[q.id]).length;
  const showFeedback = feedback === "immediate" && attempt !== null;
  const repairSession = repairSessions[question.id] ?? null;
  const repairFeedback = repairSession?.phase === "repair_feedback" ? repairSession.feedback : null;
  const disabledChoices = repairSession ? disabledRepairChoices(repairSession) : [];
  const disabledMcIndexes = new Set(
    disabledChoices.flatMap((choice) =>
      choice.type === "multiple_choice" ? [choice.selectedIndex] : [],
    ),
  );
  const disabledTfValue =
    disabledChoices.find((choice) => choice.type === "true_false")?.value ?? null;
  const incompleteKey = incompleteReasonKey(question, draft);
  const confidenceVisible = showConfidence({
    // Placement (atEnd) is exam-like: no confidence, no feedback.
    examMode: feedback === "atEnd",
    question,
    alreadyAnswered: attempt !== null || essayRevealed || repairFeedback !== null,
  });

  const emit = (
    nextIndex: number,
    nextDrafts: Record<string, AnswerDraft>,
    nextAttempts: Record<string, Attempt>,
  ) => {
    onProgress?.({
      index: nextIndex,
      drafts: nextDrafts,
      attemptIds: Object.fromEntries(
        Object.entries(nextAttempts).map(([id, entry]) => [id, entry.id]),
      ),
      attempts: nextAttempts,
    });
  };

  const goTo = (next: number, nextAttempts = attempts) => {
    const clamped = Math.max(0, Math.min(questions.length - 1, next));
    setIndex(clamped);
    setEssayRevealed(false);
    setNeedsAnswer(false);
    setSaveFailed(false);
    questionStartedAt.current = Date.now();
    emit(clamped, drafts, nextAttempts);
  };

  const record = async (
    essaySelfCorrect?: boolean,
    hintOverride?: number,
    draftOverride?: AnswerDraft,
  ) => {
    pendingRecord.current = { essaySelfCorrect, hintOverride, draftOverride };
    setBusy(true);
    setSaveFailed(false);
    try {
      const recorded = await solveQuestion(
        question,
        draftToAnswer(question, draftOverride ?? draft, essaySelfCorrect),
        Date.now() - questionStartedAt.current,
        {
          confidence: confidences[question.id] ?? null,
          context: attemptContext,
          hintLevel: hintOverride ?? hintLevels[question.id] ?? 0,
        },
      );
      const nextAttempts = { ...attempts, [question.id]: recorded };
      setAttempts(nextAttempts);
      emit(index, drafts, nextAttempts);
      if (feedback === "atEnd" && !isLast) goTo(index + 1, nextAttempts);
    } catch {
      // Inline save failure with retry; the answer stays on screen.
      setSaveFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!isDraftComplete(question, draft)) {
      setNeedsAnswer(true);
      return;
    }
    setNeedsAnswer(false);
    if (feedback === "immediate" && question.type === "essay" && !essayRevealed) {
      setEssayRevealed(true);
      return;
    }
    const repairEligible =
      feedback === "immediate" &&
      attemptContext === "practice" &&
      isRepairQuestion(question) &&
      !attempt;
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
          // Record the first WRONG pick before the hinted correct so
          // the question enters spaced return until a hint-free
          // correct (immediate repair alone is not evidence).
          const wrongChoice = firstWrongChoice(next);
          if (wrongChoice) {
            await record(undefined, hintLevels[question.id] ?? 0, {
              ...emptyDraft(question),
              mcIndex: wrongChoice.type === "multiple_choice" ? wrongChoice.selectedIndex : null,
              tfValue: wrongChoice.type === "true_false" ? wrongChoice.value : null,
            });
          }
          await record(undefined, Math.max(1, hintLevels[question.id] ?? 0));
          return;
        }
      }
    }
    await record();
  };

  const finish = () =>
    onFinish(attempts, {
      repairedIds,
      repairedTraps: Object.fromEntries(
        repairedIds.flatMap((id) => {
          const trap = repairSessions[id]?.feedback?.trap;
          return trap && trap.type !== "generic" && trap.confidence !== "low"
            ? [[id, trap.type] as const]
            : [];
        }),
      ),
    });

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.sections}
    >
      {/* Single session header/progress: parents own the title, so
          the runner never duplicates it — counter + bar only. */}
      <View style={styles.rowActions}>
        <Chip
          label={t("answerSessionUi.questionOf", {
            current: index + 1,
            total: questions.length,
          })}
          icon="help-circle-outline"
          tone="primary"
        />
        {feedback === "atEnd" ? (
          <Chip
            label={t("practice.modes.answeredCount", {
              answered: answeredCount,
              total: questions.length,
            })}
            icon="check-circle-outline"
          />
        ) : null}
      </View>
      <ProgressBar
        value={(index + (showFeedback ? 1 : 0)) / questions.length}
        accessibilityLabel={t("answerSessionUi.questionOf", {
          current: index + 1,
          total: questions.length,
        })}
      />
      <QuestionStemCard
        prompt={question.prompt}
        meta={
          <QuestionChips
            question={question}
            subject={subjectName(question.subjectId)}
            topic={topicName(question.topicId)}
          />
        }
      >
        <QuestionReadAloud question={question} />
      </QuestionStemCard>
      {/* Alternatives loose (no extra Card). This runner mounts
          inside tab sections (guided/error/placement/pretest/
          retention), never owning a pathname, so the pill stays
          in-flow directly under the answering controls instead of
          leaking chrome onto other surfaces. */}
      <View style={styles.actions}>
        <AnswerInput
          question={question}
          draft={draft}
          disabled={busy || attempt !== null || repairFeedback !== null || essayRevealed}
          disabledMcIndexes={disabledMcIndexes}
          disabledTfValue={disabledTfValue}
          feedback={
            showFeedback && attempt ? { isCorrect: attempt.isCorrect, signalKey: attempt.id } : null
          }
          onChange={(next) => {
            const nextDrafts = { ...drafts, [question.id]: next };
            setDrafts(nextDrafts);
            if (isDraftComplete(question, next)) setNeedsAnswer(false);
            emit(index, nextDrafts, attempts);
          }}
        />
        <NoticeSlot reserved={false}>
          {needsAnswer && incompleteKey ? (
            <Notice tone="error" icon="alert-circle" text={t(incompleteKey)} />
          ) : null}
        </NoticeSlot>
        {saveFailed ? (
          <SaveErrorNotice
            onRetry={() => {
              const pending = pendingRecord.current;
              void record(pending?.essaySelfCorrect, pending?.hintOverride, pending?.draftOverride);
            }}
          />
        ) : null}
        {confidenceVisible ? (
          <ConfidenceChips
            value={confidences[question.id] ?? null}
            onChange={(value) =>
              setConfidences((previous) => ({ ...previous, [question.id]: value }))
            }
          />
        ) : null}
        {showFeedback && attempt ? (
          <AnswerPill
            label={isLast ? t("answerSessionUi.finish") : t("answerSessionUi.next")}
            accessibilityLabel={
              isLast ? (finishLabel ?? t("refinement.finishBlock")) : t("refinement.nextQuestion")
            }
            onPress={() => (isLast ? finish() : goTo(index + 1))}
          />
        ) : !attempt && !essayRevealed && !repairFeedback ? (
          <AnswerPill
            label={
              feedback === "immediate" && question.type === "essay"
                ? t("practice.essayReveal")
                : feedback === "atEnd"
                  ? t("refinement.placementConfirm")
                  : t("practice.modes.answer")
            }
            accessibilityLabel={
              needsAnswer && incompleteKey
                ? t(incompleteKey)
                : feedback === "immediate" && question.type === "essay"
                  ? t("practice.essayReveal")
                  : feedback === "atEnd"
                    ? t("refinement.placementConfirm")
                    : t("practice.modes.confirmAnswer")
            }
            busy={busy}
            onPress={() => void confirm()}
          />
        ) : null}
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
              const nextDrafts = {
                ...drafts,
                [question.id]: { ...draft, mcIndex: null, tfValue: null },
              };
              setDrafts(nextDrafts);
              emit(index, nextDrafts, attempts);
            }}
            onGiveUp={() => {
              if (!repairSession) return;
              setRepairSessions((previous) => ({
                ...previous,
                [question.id]: giveUpRepair(repairSession),
              }));
              void record(undefined, Math.max(1, hintLevels[question.id] ?? 0));
            }}
          />
        ) : null}
        {repairSession?.phase === "repair_attempt" && !attempt ? (
          <Notice
            tone="primary"
            icon="refresh"
            text={t("learningLoops.repairRetry.retryPrompt")}
            origin="action"
          />
        ) : null}
        {feedback === "immediate" && essayRevealed && !attempt ? (
          <View style={styles.actions}>
            <Notice
              tone="warning"
              icon="lock-outline"
              text={t("answerSessionUi.essayLocked")}
              origin="action"
            />
            <AnswerKeyView question={question} />
            <Notice
              tone="primary"
              icon="information-outline"
              text={t("practice.essaySelfHint")}
              origin="action"
            />
            <View style={styles.actions}>
              <View>
                <AppButton
                  label={t("practice.essaySelfCorrect")}
                  icon="check"
                  variant="primary"
                  busy={busy}
                  onPress={() => void record(true)}
                />
              </View>
              <View>
                <AppButton
                  label={t("practice.essaySelfIncorrect")}
                  icon="close"
                  variant="danger"
                  busy={busy}
                  onPress={() => void record(false)}
                />
              </View>
            </View>
          </View>
        ) : null}
        {showFeedback && attempt ? (
          <FeedbackCascade
            question={question}
            attempt={attempt}
            confidence={confidences[question.id] ?? null}
            conceptLabel={
              [subjectName(question.subjectId), topicName(question.topicId)]
                .filter(Boolean)
                .join(" · ") || null
            }
          >
            {repairedIds.includes(question.id) ? (
              <Notice
                tone="success"
                icon="check-circle-outline"
                text={t("learningLoops.repairRetry.repaired")}
              />
            ) : null}
            <CalibrationFeedback question={question} attempt={attempt} />
            {question.type !== "essay" ? <AnswerKeyView question={question} /> : null}
            {/* Explicit-tap only, cached per question: never
                auto-generates on answer, never blocks Próxima. */}
            <TutorPanel
              question={question}
              attempt={attempt}
              subjectName={subjectName(question.subjectId)}
              topicName={topicName(question.topicId)}
            />
            {/* Named post-answer actions (Anotar/Etiquetar where
                real; no tags data reaches this runner). */}
            <QuestionAnnotationBar question={question} noteVisible />
          </FeedbackCascade>
        ) : (
          /* R2.12: bookmark anytime; note only post-answer. */
          <QuestionAnnotationBar question={question} noteVisible={essayRevealed} />
        )}
        {feedback === "immediate" && !attempt && !essayRevealed && !repairFeedback ? (
          <HintPanel
            question={question}
            attempt={null}
            subjectName={subjectName(question.subjectId)}
            topicName={topicName(question.topicId)}
            hasAttemptDraft={hasDraftAttempt(draft)}
            onHintLevel={(level) =>
              setHintLevels((previous) => ({ ...previous, [question.id]: level }))
            }
          />
        ) : null}
        {feedback === "atEnd" ? (
          <View style={styles.actions}>
            <View style={styles.actions}>
              <View>
                <AppButton
                  label={t("practice.previous")}
                  accessibilityLabel={t("practice.modes.previousQuestion")}
                  compact
                  icon="chevron-left"
                  variant="secondary"
                  disabled={index === 0}
                  onPress={() => goTo(index - 1)}
                />
              </View>
              <View style={styles.gridItem}>
                <AppButton
                  label={t("practice.next")}
                  accessibilityLabel={t("refinement.nextQuestion")}
                  compact
                  icon="chevron-right"
                  variant="secondary"
                  disabled={isLast}
                  onPress={() => goTo(index + 1)}
                />
              </View>
            </View>
            <AppButton
              label={finishLabel ?? t("refinement.placementFinish")}
              icon="flag-checkered"
              variant="primary"
              disabled={answeredCount < questions.length}
              onPress={finish}
            />
          </View>
        ) : null}
        {onQuit ? (
          <AppButton
            label={t("refinement.quitRunner")}
            icon="close"
            variant="ghost"
            onPress={onQuit}
          />
        ) : null}
      </View>
    </View>
  );
}

/* Flashcard block -------------------------------------------------------- */

const GRADES: FlashcardGrade[] = ["again", "hard", "good", "easy"];
const GRADE_KEYS: Record<FlashcardGrade, string> = {
  again: "practice.gradeAgain",
  hard: "practice.gradeHard",
  good: "practice.gradeGood",
  easy: "practice.gradeEasy",
};

export interface FlashcardRunnerProps {
  cards: Flashcard[];
  subjectName: (subjectId: string) => string;
  initialIndex?: number | undefined;
  initialRevealed?: boolean | undefined;
  onProgress?: ((index: number, revealed: boolean, queueIds: string[]) => void) | undefined;
  onFinish: () => void;
  onQuit?: (() => void) | undefined;
}

export function FlashcardRunner({
  cards,
  subjectName,
  initialIndex = 0,
  initialRevealed = false,
  onProgress,
  onFinish,
  onQuit,
}: FlashcardRunnerProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const [queue, setQueue] = useState<Flashcard[]>(cards);
  const [index, setIndex] = useState(() => Math.min(initialIndex, Math.max(0, cards.length - 1)));
  const [revealed, setRevealed] = useState(initialRevealed);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const lastGrade = useRef<FlashcardGrade | null>(null);
  const [expanded, setExpanded] = useState(false);

  // Android back quits the runner (same as its quit button).
  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      onQuit?.();
      return true;
    },
    { enabled: onQuit !== undefined },
  );

  const card = queue[index];
  if (!card) return null;
  const area = theme.areas.practice;
  const local = StyleSheet.create({
    front: {
      color: theme.colors.onSurface,
      fontSize: typography.questionStem,
      lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
      fontWeight: "600",
      minHeight: 56,
    },
    back: {
      color: theme.colors.onSurface,
      fontSize: typography.questionAlternative,
      lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
    },
    divider: { height: 1, backgroundColor: area.accent },
  });

  const grade = async (value: FlashcardGrade) => {
    lastGrade.current = value;
    setBusy(true);
    setSaveFailed(false);
    try {
      const { flashcard } = await gradeFlashcard(card.id, value);
      const nextQueue = value === "again" ? [...queue, flashcard] : queue;
      const nextIndex = index + 1;
      if (nextIndex >= nextQueue.length) {
        onFinish();
        return;
      }
      setQueue(nextQueue);
      setIndex(nextIndex);
      setRevealed(false);
      onProgress?.(
        nextIndex,
        false,
        nextQueue.map((entry) => entry.id),
      );
    } catch {
      setSaveFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sections}>
      <View style={styles.rowActions}>
        <Chip
          label={t("refinement.flashcardProgress", {
            current: index + 1,
            total: queue.length,
          })}
          icon="cards-outline"
          tone="primary"
        />
        <Chip
          label={subjectName(card.subjectId)}
          icon={profileSubjectIcon({ name: subjectName(card.subjectId) })}
        />
      </View>
      <ProgressBar
        value={index / queue.length}
        accessibilityLabel={t("refinement.flashcardProgress", {
          current: index + 1,
          total: queue.length,
        })}
        color={area.accent}
      />
      <Pressable
        onPress={() => setExpanded(true)}
        accessibilityRole="button"
        accessibilityLabel={t("declutter.flashcardExpand")}
      >
        <Card>
          <RichText
            text={
              revealed
                ? clozeFilledText(card.front)
                : (parseCloze(card.front)?.blankedText ?? card.front)
            }
            style={local.front}
            accessibilityRole="header"
          />
          {revealed ? (
            <>
              <View style={local.divider} />
              <RichText text={card.back} style={local.back} />
            </>
          ) : null}
        </Card>
      </Pressable>
      <ExpandedFlashcard
        visible={expanded}
        cards={queue}
        initialIndex={index}
        initialRevealed={revealed}
        subjectName={(entry) => subjectName(entry.subjectId)}
        onClose={() => setExpanded(false)}
        onPositionChange={(nextIndex, nextRevealed) => {
          setIndex(nextIndex);
          setRevealed(nextRevealed);
          onProgress?.(
            nextIndex,
            nextRevealed,
            queue.map((entry) => entry.id),
          );
        }}
        onGrade={async (_card, value) => {
          await grade(value);
        }}
        busy={busy}
      />
      {saveFailed ? (
        <SaveErrorNotice
          onRetry={() => {
            if (lastGrade.current) void grade(lastGrade.current);
          }}
        />
      ) : null}
      {revealed ? (
        <View style={styles.gridRow}>
          {GRADES.map((value) => (
            <View key={value} style={styles.gridItem}>
              <AppButton
                label={t(GRADE_KEYS[value])}
                icon={value === "again" ? "refresh" : value === "easy" ? "star" : "check"}
                variant={value === "easy" ? "primary" : value === "again" ? "danger" : "tonal"}
                busy={busy}
                onPress={() => void grade(value)}
              />
            </View>
          ))}
        </View>
      ) : (
        <AppButton
          label={t("practice.revealBack")}
          icon="eye"
          variant="primary"
          onPress={() => {
            setRevealed(true);
            onProgress?.(
              index,
              true,
              queue.map((entry) => entry.id),
            );
          }}
        />
      )}
      {onQuit ? (
        <AppButton
          label={t("refinement.quitRunner")}
          icon="close"
          variant="ghost"
          onPress={onQuit}
        />
      ) : null}
    </View>
  );
}
