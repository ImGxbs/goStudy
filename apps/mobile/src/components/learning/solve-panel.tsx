/**
 * Single-question solve flow (Stage 5): answer → correction →
 * gabarito/explanation, attempt recorded, repeat allowed. Essay
 * questions reveal the expected answer and self-assess instead of
 * auto-grading. Previous attempts for the question are listed.
 *
 * One UI pass: focused practice-area question card, type/difficulty
 * chips, primary check action with busy state, feedback containers
 * with icon + text, and scannable history rows. Logic unchanged.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Attempt, Question } from "@study-platform/core";
import { formatPercent } from "@study-platform/i18n";

import {
  draftToAnswer,
  emptyDraft,
  hasDraftAttempt,
  isDraftComplete,
  type AnswerDraft,
} from "../../services/learning-logic";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import type { AnswerDraft as DraftShape } from "../../services/learning-logic";
import { questionAttemptHistory, solveQuestion } from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { ListRow } from "../list-row";
import { QuestionStemCard } from "./question-stem";
import {
  CalibrationFeedback,
  ConfidenceChips,
  type ConfidenceValue,
} from "../learning-science/confidence";
import { HintPanel, TutorPanel } from "../refinement/ai-tools";
import { QuestionReadAloud } from "../refinement/read-aloud";
import { SectionHeader } from "../section-header";
import { QuestionAnnotationBar } from "./annotation";
import { AnswerInput, AnswerKeyView, GradeResultView } from "./answer-input";
import { TYPE_KEYS } from "./question-form";
import {
  AnswerHiddenNote,
  AnswerPill,
  Notice,
  NoticeSlot,
  QuestionChips,
  useLearningStyles,
} from "./shared";

interface SolvePanelProps {
  question: Question;
  subjectName?: string;
  topicName?: string | null;
  /** Called after an attempt is recorded (refresh stats/lists). */
  onRecorded: () => void;
  onClose: () => void;
}

export function SolvePanel({
  question,
  subjectName,
  topicName,
  onRecorded,
  onClose,
}: SolvePanelProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const [draft, setDraft] = useState<AnswerDraft>(() => emptyDraft(question));
  const [phase, setPhase] = useState<"answering" | "essayRevealed" | "done">("answering");
  const [result, setResult] = useState<Attempt | null>(null);
  const [history, setHistory] = useState<Attempt[]>([]);
  const [needsAnswer, setNeedsAnswer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confidence, setConfidence] = useState<ConfidenceValue>(null);
  const [hintLevel, setHintLevel] = useState(0);
  const startedAt = useRef(Date.now());
  const resumeLoaded = useRef(false);

  const loadHistory = useCallback(async () => {
    try {
      setHistory(await questionAttemptHistory(question.id));
    } catch {
      setHistory([]);
    }
  }, [question.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // R1.2: restore this question's own in-progress draft, and keep
  // the resume pointer current while answering (never the gabarito).
  useEffect(() => {
    let cancelled = false;
    void loadResumeStateRaw()
      .then((resume) => {
        resumeLoaded.current = true;
        if (cancelled || !resume || resume.kind !== "question") return;
        if (resume.questionId === question.id && resume.draft) {
          setDraft({ ...emptyDraft(question), ...(resume.draft as DraftShape) });
        }
      })
      .catch(() => {
        resumeLoaded.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [question.id]);

  useEffect(() => {
    if (phase !== "answering" || !resumeLoaded.current) return;
    saveResumeStateSoon({
      kind: "question",
      questionId: question.id,
      subjectId: question.subjectId,
      topicId: question.topicId,
      draft,
      updatedAt: new Date().toISOString(),
    });
  }, [draft, phase, question.id, question.subjectId, question.topicId]);

  const record = async (essaySelfCorrect?: boolean) => {
    setBusy(true);
    try {
      const attempt = await solveQuestion(
        question,
        draftToAnswer(question, draft, essaySelfCorrect),
        Date.now() - startedAt.current,
        { confidence, hintLevel },
      );
      setResult(attempt);
      setPhase("done");
      saveResumeStateSoon(null);
      await loadHistory();
      onRecorded();
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const check = () => {
    if (!isDraftComplete(question, draft)) {
      setNeedsAnswer(true);
      return;
    }
    setNeedsAnswer(false);
    if (question.type === "essay") {
      setPhase("essayRevealed");
      return;
    }
    void record();
  };

  const retry = () => {
    setDraft(emptyDraft(question));
    setResult(null);
    setPhase("answering");
    setNeedsAnswer(false);
    setConfidence(null);
    setHintLevel(0);
    startedAt.current = Date.now();
  };

  const historyResult = (attempt: Attempt): string => {
    if (attempt.isCorrect === true) return t("practice.resultCorrect");
    if (attempt.score !== null && attempt.score > 0) {
      return t("practice.resultPartial", { score: formatPercent(attempt.score, locale) });
    }
    if (attempt.isCorrect === false) return t("practice.resultIncorrect");
    return t("practice.resultRecorded");
  };

  const historyIcon = (attempt: Attempt) =>
    attempt.isCorrect === true
      ? ("check-circle" as const)
      : attempt.score !== null && attempt.score > 0
        ? ("alert-circle" as const)
        : attempt.isCorrect === false
          ? ("close-circle" as const)
          : ("history" as const);

  const showClose = phase !== "done";
  const isDone = phase === "done";
  const isAnswering = phase === "answering";
  const isEssayRevealed = phase === "essayRevealed";
  const isEssay = question.type === "essay";

  return (
    <View style={styles.sections}>
      <QuestionStemCard
        prompt={question.prompt}
        meta={
          <QuestionChips
            question={question}
            subject={subjectName}
            topic={topicName}
            extra={t(TYPE_KEYS[question.type])}
          />
        }
      >
        <QuestionReadAloud question={question} />
      </QuestionStemCard>

      <View style={styles.actions}>
        <AnswerInput
          question={question}
          draft={draft}
          onChange={setDraft}
          disabled={isDone}
          feedback={isDone && result ? { isCorrect: result.isCorrect, signalKey: result.id } : null}
        />
        <NoticeSlot reserved={false}>
          {needsAnswer ? (
            <Notice tone="error" icon="alert-circle" text={t("practice.errorAnswerRequired")} />
          ) : null}
        </NoticeSlot>

        {isAnswering ? <AnswerHiddenNote /> : null}
        {isAnswering || (isDone && result) ? (
          <AnswerPill
            label={
              isDone
                ? t("practice.modes.stay")
                : t(isEssay ? "practice.essayReveal" : "practice.modes.answer")
            }
            busy={isDone ? false : busy}
            onPress={isDone ? onClose : check}
          />
        ) : null}

        {/* R2.12: bookmark anytime; note only after answering. */}
        <QuestionAnnotationBar
          question={question}
          noteVisible={isDone || isEssayRevealed}
          onChanged={onRecorded}
        />
        {isAnswering ? <ConfidenceChips value={confidence} onChange={setConfidence} /> : null}
        {isAnswering ? (
          <HintPanel
            question={question}
            attempt={null}
            subjectName={subjectName ?? question.subjectId}
            topicName={topicName ?? null}
            hasAttemptDraft={hasDraftAttempt(draft)}
            onHintLevel={setHintLevel}
          />
        ) : null}
        {isEssayRevealed ? (
          <View style={styles.actions}>
            <AnswerKeyView question={question} subjectName={subjectName} />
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

        {isDone && result ? (
          <View style={styles.actions}>
            <GradeResultView isCorrect={result.isCorrect} score={result.score} />
            <CalibrationFeedback question={question} attempt={result} />
            <View style={styles.rowActions}>
              <Chip label={t("practice.resultRecorded")} icon="check" tone="success" />
            </View>
            {!isEssay ? <AnswerKeyView question={question} subjectName={subjectName} /> : null}
            <TutorPanel
              question={question}
              attempt={result}
              subjectName={subjectName ?? question.subjectId}
              topicName={topicName ?? null}
            />
            <View style={styles.actions}>
              <View>
                <AppButton
                  label={t("practice.tryAgain")}
                  compact
                  icon="refresh"
                  variant="tonal"
                  onPress={retry}
                />
              </View>
              <View style={styles.gridItem}>
                <AppButton
                  label={t("practice.close")}
                  compact
                  icon="close"
                  variant="secondary"
                  onPress={onClose}
                />
              </View>
            </View>
          </View>
        ) : null}

        {showClose ? (
          <AppButton label={t("practice.close")} icon="close" variant="ghost" onPress={onClose} />
        ) : null}
      </View>

      <Card>
        <SectionHeader title={t("practice.historyTitle")} icon="history" />
        {history.length === 0 ? (
          <Text style={styles.body}>{t("practice.historyEmpty")}</Text>
        ) : (
          history.map((attempt) => (
            <ListRow
              key={attempt.id}
              icon={historyIcon(attempt)}
              label={t("practice.historyItem", {
                date: new Intl.DateTimeFormat(locale, {
                  dateStyle: "short",
                  timeStyle: "short",
                }).format(new Date(attempt.answeredAt)),
                result: historyResult(attempt),
              })}
            />
          ))
        )}
      </Card>
    </View>
  );
}
