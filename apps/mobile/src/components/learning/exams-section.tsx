/**
 * Mock exams section (Stage 5): create (name/subject/difficulty/
 * list/count/time limit), take one question at a time reusing the
 * shared answer input, countdown timer with auto-finish at the
 * limit, score + per-question review, history with resume/abandon,
 * and weak subjects from accuracyBySubject.
 *
 * Answers are recorded as the student navigates (re-answering before
 * finishing relinks the slot; history stays append-only in the DB).
 * Essay questions reveal the expected answer and self-assess, like
 * the solve flow, so they count toward the score.
 *
 * One UI pass: progress bar + timer/answered chips, question
 * navigation chips (current = selected + check, answered = success
 * + check), planning-area score card, status chips in history, and
 * danger + confirm abandon. Exam logic unchanged.
 */
import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Difficulty, Exam, Question } from "@study-platform/core";
import { formatPercent } from "@study-platform/i18n";
import type { ExamQuestionEntry, ExamResult } from "@study-platform/db";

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
  examEntries,
  finishExamById,
  startExam,
  type PracticeData,
} from "../../services/learning-service";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore } from "../../store/ui-store";
import { GlassIconTile } from "../gradient-surface";
import { useTheme, useTypography } from "../../theme-context";
import { listWindowSize } from "../../services/device-profile-logic";
import { isLowEndModeActive } from "../../services/device-profile-service";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { ListRow } from "../list-row";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { useScreenScroll, type MeasurableNode } from "../screen";
import { QuestionAnnotationBar } from "./annotation";
import { AnswerInput, AnswerKeyView, GradeResultView } from "./answer-input";
import { QuestionReadAloud } from "../refinement/read-aloud";
import { DIFFICULTIES, DIFFICULTY_ICONS, DIFFICULTY_KEYS } from "./question-form";
import { QuestionStemCard } from "./question-stem";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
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
  /** Question ids with a recorded attempt in this exam. */
  answered: string[];
  /** JSON of the last saved draft per question (avoid duplicate saves). */
  savedJson: Record<string, string>;
  essayRevealed: Record<string, boolean>;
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
  /** Hub quick action: increments to focus the new-exam name field. */
  focusSignal?: number;
  /** Ferramentas A hero: resume the open mock exam directly. */
  autoResumeOpen?: boolean;
}

export function ExamsSection({
  data,
  run,
  onChanged,
  focusSignal = 0,
  autoResumeOpen = false,
}: ExamsSectionProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  // R2.8: setup filters/drafts survive tab/section switches.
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
  const [nowMs, setNowMs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  // Review renders in pages: a 500-question exam must not mount
  // 500 rich-text cards at once.
  const [reviewVisible, setReviewVisible] = useState(() => listWindowSize(isLowEndModeActive()));
  const finishingRef = useRef(false);
  const sessionRef = useRef<ExamSession | null>(null);
  sessionRef.current = session;

  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;

  const openSession = (exam: Exam, entries: ExamQuestionEntry[]) => {
    const drafts: Record<string, AnswerDraft> = {};
    const answered: string[] = [];
    const savedJson: Record<string, string> = {};
    const essayRevealed: Record<string, boolean> = {};
    for (const entry of entries) {
      drafts[entry.question.id] = entry.attempt
        ? draftFromAnswer(entry.question, entry.attempt.answer)
        : emptyDraft(entry.question);
      if (entry.attempt) {
        answered.push(entry.question.id);
        savedJson[entry.question.id] = JSON.stringify(drafts[entry.question.id]);
        if (entry.question.type === "essay") essayRevealed[entry.question.id] = true;
      }
    }
    setReview(null);
    setSession({ exam, entries, index: 0, drafts, answered, savedJson, essayRevealed });
  };

  // Ferramentas A: hero "Continuar simulado" resumes the most
  // recent open exam once, instead of landing on the history list.
  const autoResumedRef = useRef(false);
  useEffect(() => {
    if (!autoResumeOpen || autoResumedRef.current || session || review) return;
    const open = data.exams.find((exam) => exam.status === "in_progress");
    if (!open) return;
    autoResumedRef.current = true;
    void examEntries(open.id)
      .then((entries) => openSession(open, entries))
      .catch(() => Alert.alert(t("practice.errorGeneric")));
    // openSession/t read current render only; one-shot by ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoResumeOpen, data.exams, session, review]);

  const start = async () => {
    const parsedCount = parsePositiveInt(count, 500);
    const parsedMinutes = minutes.trim() ? parsePositiveInt(minutes, 1440) : null;
    if (!name.trim() || parsedCount === null || (minutes.trim() && parsedMinutes === null)) {
      Alert.alert(t("practice.errorInvalidForm"));
      return;
    }
    setBusy(true);
    try {
      const created = await startExam({
        name,
        subjectId,
        difficulty,
        questionListId: listId,
        count: parsedCount,
        timeLimitMinutes: parsedMinutes,
      });
      openSession(created.exam, await examEntries(created.exam.id));
      onChanged();
    } catch (error) {
      Alert.alert(
        error instanceof Error && error.message === "No questions match the exam filters"
          ? t("practice.errorNoQuestionsExam")
          : t("practice.errorGeneric"),
      );
    } finally {
      setBusy(false);
    }
  };

  /** Persist the current non-essay draft if complete and changed. */
  const saveCurrent = async (current: ExamSession): Promise<ExamSession> => {
    const entry = current.entries[current.index];
    if (!entry || entry.question.type === "essay") return current;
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

  // Countdown tick + auto-finish when the time limit is reached.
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

  const selfAssessEssay = async (question: Question, selfCorrect: boolean) => {
    const current = sessionRef.current;
    if (!current) return;
    const draft = current.drafts[question.id];
    if (!draft || !isDraftComplete(question, draft)) return;
    setBusy(true);
    try {
      await answerExamQuestion(
        current.exam.id,
        question,
        draftToAnswer(question, draft, selfCorrect),
      );
      setSession({
        ...current,
        answered: current.answered.includes(question.id)
          ? current.answered
          : [...current.answered, question.id],
        savedJson: {
          ...current.savedJson,
          [question.id]: JSON.stringify(draft),
        },
      });
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const openReview = async (exam: Exam) => {
    setReviewVisible(listWindowSize(isLowEndModeActive()));
    try {
      const entries = await examEntries(exam.id);
      const answered = entries.filter((entry) => entry.attempt !== null);
      setSession(null);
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

  const weakSubjects = data.accuracyBySubject
    .filter((entry) => entry.graded > 0 && entry.accuracy !== null)
    .sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1))
    .slice(0, 5);

  const statusKey = (exam: Exam) =>
    exam.status === "finished"
      ? "practice.examStatusFinished"
      : exam.status === "abandoned"
        ? "practice.examStatusAbandoned"
        : "practice.examStatusInProgress";

  const statusTone = (exam: Exam) =>
    exam.status === "finished"
      ? ("success" as const)
      : exam.status === "abandoned"
        ? ("error" as const)
        : ("warning" as const);

  const statusIcon = (exam: Exam) =>
    exam.status === "finished"
      ? ("check-circle" as const)
      : exam.status === "abandoned"
        ? ("close-circle" as const)
        : ("timer-outline" as const);

  const entryLabel = (current: ExamSession, entry: ExamQuestionEntry, index: number) =>
    `${index + 1}${current.answered.includes(entry.question.id) ? " ✓" : ""}`;

  const reviewPrompt = (entry: ExamQuestionEntry, index: number) =>
    `${index + 1}. ${entry.question.prompt}`;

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
  // Android back: in a session, confirm leaving (current draft is
  // saved first; the exam stays in progress and resumable from the
  // list — abandoning remains the explicit list action). In the
  // review, back closes it. Both before the section pops.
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

  const reviewScoreLine = review
    ? `${review.exam.name} · ${t("practice.examScore", {
        score: formatPercent(review.score, locale),
        correct: review.correctCount,
        total: review.entries.length,
      })}`
    : "";
  const area = theme.areas.planning;
  const local = StyleSheet.create({
    scoreValue: {
      color: area.onContainer,
      fontSize: typography.display,
      lineHeight: typography.display * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    scoreMeta: {
      color: area.onContainerMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
  });

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.sections}
    >
      <SectionHeader title={t("practice.examsTitle")} icon="timer-outline" />

      {session && currentEntry ? (
        <>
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
              value={(session.index + 1) / session.entries.length}
              accessibilityLabel={t("practice.examProgress", {
                current: session.index + 1,
                total: session.entries.length,
              })}
              color={area.accent}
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
            <View style={styles.rowActions}>
              {session.entries.map((entry, index) => (
                <Chip
                  key={entry.examQuestion.id}
                  label={entryLabel(session, entry, index)}
                  accessibilityLabel={[
                    t("practice.modes.progress", {
                      current: index + 1,
                      total: session.entries.length,
                    }),
                    t(
                      session.answered.includes(entry.question.id)
                        ? "practice.answeredBadge"
                        : "practice.pendingBadge",
                    ),
                  ].join(". ")}
                  icon={session.answered.includes(entry.question.id) ? "check" : undefined}
                  tone={session.answered.includes(entry.question.id) ? "success" : "neutral"}
                  selected={index === session.index}
                  onPress={() => void navigate(index)}
                />
              ))}
            </View>
            {currentEntry.question.type === "essay" ? (
              session.essayRevealed[currentEntry.question.id] ? (
                <View style={styles.actions}>
                  <AnswerKeyView question={currentEntry.question} />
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
                        onPress={() => void selfAssessEssay(currentEntry.question, true)}
                      />
                    </View>
                    <View>
                      <AppButton
                        label={t("practice.essaySelfIncorrect")}
                        icon="close"
                        variant="danger"
                        busy={busy}
                        onPress={() => void selfAssessEssay(currentEntry.question, false)}
                      />
                    </View>
                  </View>
                </View>
              ) : (
                <AppButton
                  label={t("practice.essayReveal")}
                  icon="eye"
                  variant="primary"
                  onPress={() => {
                    const draft = session.drafts[currentEntry.question.id];
                    if (!draft || !isDraftComplete(currentEntry.question, draft)) {
                      Alert.alert(t("practice.errorAnswerRequired"));
                      return;
                    }
                    setSession({
                      ...session,
                      essayRevealed: {
                        ...session.essayRevealed,
                        [currentEntry.question.id]: true,
                      },
                    });
                  }}
                />
              )
            ) : null}
            <View style={styles.actions}>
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
              <AppButton
                label={t("practice.finishExam")}
                icon="flag-checkered"
                variant="primary"
                busy={busy}
                onPress={() => void finish(false)}
              />
            </View>
          </Card>
        </>
      ) : review ? (
        <View style={styles.sections}>
          <Card backgroundColor={area.container}>
            <GlassIconTile area={area} icon="medal-outline" />
            <Text style={local.scoreMeta}>{t("practice.examFinishedTitle")}</Text>
            <Text style={local.scoreValue} accessibilityRole="header">
              {formatPercent(review.score, locale)}
            </Text>
            <Text style={local.scoreMeta}>{reviewScoreLine}</Text>
            <View style={styles.rowActions}>
              <Chip
                label={t("practice.examAnswered", {
                  answered: review.answeredCount,
                  total: review.entries.length,
                })}
                icon="check-circle-outline"
              />
            </View>
          </Card>
          {review.timeUp ? (
            <Notice
              tone="warning"
              icon="timer-off-outline"
              text={t("practice.timeUp")}
              origin="static"
            />
          ) : null}
          <SectionHeader title={t("practice.examReviewTitle")} icon="clipboard-text-outline" />
          {review.entries.slice(0, reviewVisible).map((entry, index) => (
            <Card key={entry.examQuestion.id}>
              <RichText text={reviewPrompt(entry, index)} style={styles.prompt} />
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
              {/* R2.12 note/bookmark act on the live question; the
                  frozen snapshot above keeps history intact (R2.10). */}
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
                setReviewVisible((count) => count + listWindowSize(isLowEndModeActive()))
              }
            />
          ) : null}
          <AppButton
            label={t("practice.close")}
            icon="close"
            variant="secondary"
            onPress={() => setReview(null)}
          />
        </View>
      ) : (
        <Card>
          <TextField
            key={focusSignal}
            value={name}
            onChangeText={setName}
            placeholder={t("practice.examNamePlaceholder")}
            icon="pencil"
            autoFocus={focusSignal > 0}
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
            selected={subjectId ?? ""}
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
            selected={difficulty ?? ""}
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
              selected={listId ?? ""}
              onSelect={(value) => setListId(value || null)}
            />
          ) : null}
          <TextField
            value={count}
            onChangeText={setCount}
            placeholder={t("practice.examCountPlaceholder")}
            icon="numeric"
            numeric
          />
          <TextField
            value={minutes}
            onChangeText={setMinutes}
            placeholder={t("practice.examTimePlaceholder")}
            helper={t("ui.optional")}
            icon="timer-outline"
            numeric
          />
          <AppButton
            label={t("practice.startExam")}
            icon="play"
            variant="primary"
            busy={busy}
            onPress={() => void start()}
          />
        </Card>
      )}

      <SectionHeader title={t("practice.weakSubjectsTitle")} icon="trending-down" />
      <Card>
        {weakSubjects.length === 0 ? (
          <Text style={styles.body}>{t("practice.weakSubjectsEmpty")}</Text>
        ) : (
          weakSubjects.map((entry) => {
            const meta = t("practice.weakSubjectMeta", {
              accuracy: formatPercent(entry.accuracy ?? 0, locale),
              answered: entry.answered,
            });
            const barLabel = `${subjectName(entry.subjectId)}: ${meta}`;
            return (
              <View key={entry.subjectId} style={styles.actions}>
                <ListRow
                  icon={profileSubjectIcon({ name: subjectName(entry.subjectId) })}
                  label={subjectName(entry.subjectId)}
                  subtitle={meta}
                />
                <ProgressBar
                  value={entry.accuracy ?? 0}
                  accessibilityLabel={barLabel}
                  color={theme.colors.warning}
                  seenKey={["weak", "subject", entry.subjectId].join(":")}
                />
              </View>
            );
          })
        )}
      </Card>

      <SectionHeader title={t("practice.examHistory")} icon="history" />
      {data.exams.length === 0 ? (
        <Notice tone="primary" icon="timer-outline" text={t("practice.noExams")} />
      ) : (
        data.exams.map((exam) => (
          <Card key={exam.id}>
            <Text style={styles.heading}>{exam.name}</Text>
            <View style={styles.rowActions}>
              <Chip
                label={t(statusKey(exam))}
                icon={statusIcon(exam)}
                tone={statusTone(exam)}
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
              {exam.startedAt ? (
                <Chip
                  label={new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(
                    new Date(exam.startedAt),
                  )}
                  icon="calendar"
                  size="small"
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
                    onPress={() =>
                      void examEntries(exam.id)
                        .then((entries) => openSession(exam, entries))
                        .catch(() => Alert.alert(t("practice.errorGeneric")))
                    }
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
                <AppButton
                  label={t("practice.reviewExam")}
                  compact
                  icon="eye"
                  variant="tonal"
                  onPress={() => void openReview(exam)}
                />
              ) : null}
            </View>
          </Card>
        ))
      )}
    </View>
  );
}
