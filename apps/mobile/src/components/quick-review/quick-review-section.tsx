/**
 * Revisão rápida A "Sessão relâmpago" (Gabriel chose sketch A,
 * 2026-12-29): one vivid hero with the real package the app
 * mounted from the current module (due cards + module questions,
 * recent errors in the mix), a tonal 2x2 of what enters, the
 * explicit line differentiating it from Praticar's "Revisar
 * conteúdos" (15-20 varied there; short module checkpoint here),
 * and the fixed bar above the island — one tap already reviews.
 * First use is the sketch's first-lesson hero (the review mounts
 * itself, no wall of zeros); empty-but-active is guilt-free "em
 * dia" with a real next action; preparing is honest. The old
 * stack (header + SectionHeader + generic buttons + the whole
 * ModuleHome catalog) is gone from this surface.
 *
 * The mixed session is new: cards and questions interleaved in
 * one flow. Flashcard back only on explicit reveal; question
 * gabarito/explanation only after the attempt is recorded.
 * Island untouched; glass only on the floating bar (chrome
 * footer, focus-owned, pathname /study), content tonal/opaque.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Attempt, FlashcardGrade, Lesson, Subject, Topic } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import type { CatalogTrack } from "../../catalog/catalog-data";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { clozeFilledText, parseCloze } from "../../product/slice7-logic";
import {
  draftToAnswer,
  emptyDraft,
  isDraftComplete,
  type AnswerDraft,
} from "../../services/learning-logic";
import { gradeFlashcard, solveQuestion } from "../../services/learning-service";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { HeroCard } from "../hero-card";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { AnswerInput, AnswerKeyView } from "../learning/answer-input";
import { QuestionAnnotationBar } from "../learning/annotation";
import { FeedbackCascade, SaveErrorNotice } from "../answer-session/answer-session";
import { incompleteReasonKey, showConfidence } from "../answer-session/answer-session-logic";
import { ConfidenceChips, type ConfidenceValue } from "../learning-science/confidence";
import { QuestionStemCard } from "../learning/question-stem";
import { Notice, QuestionChips } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  quickReviewScreenKind,
  type QuickReviewItem,
  type QuickReviewPackage,
} from "./quick-review-logic";
import { loadQuickReviewPackage, recordQuickReviewShown } from "./quick-review-service";

export interface QuickReviewSectionProps {
  subject: Subject;
  /** Current module (root topic); null when the subject has none. */
  topic: Topic | null;
  topics: Topic[];
  lessons: Lesson[];
  track: CatalogTrack | null;
  /** Watch a real lesson (first/next) straight in the player. */
  onWatchLesson: (lesson: Lesson) => void;
  /** Ver aulas / Ver matéria: the subject's lessons (Matéria B+). */
  onOpenSubject: (subjectId: string) => void;
  /** Scoped module practice (Fixação of this module), never a hub. */
  onPracticeModule: () => void;
  /** Done bar: back to the Estudar hub. */
  onBackToStudy: () => void;
}

const HERO_TEST_ID = "quick-review-hero";
const LOADING_TEST_ID = "quick-review-loading";
const REVEAL_TEST_ID = "quick-review-reveal";
const CONFIRM_TEST_ID = "quick-review-confirm";
const NEXT_TEST_ID = "quick-review-next";
const QUIT_TEST_ID = "quick-review-quit";
const NEXT_LESSON_TEST_ID = "quick-review-next-lesson";
const DIFFERENT_TEST_ID = "quick-review-different";
const TILE_TEST_IDS = {
  cards: "quick-review-tile-cards",
  questions: "quick-review-tile-questions",
  errors: "quick-review-tile-errors",
  answer: "quick-review-tile-answer",
  noSetup: "quick-review-tile-no-setup",
  noZeros: "quick-review-tile-no-zeros",
} as const;
const gradeTestId = (grade: FlashcardGrade) => `quick-review-grade-${grade}`;
const GRADES: FlashcardGrade[] = ["again", "hard", "good", "easy"];
const GRADE_KEYS: Record<FlashcardGrade, string> = {
  again: "practice.gradeAgain",
  hard: "practice.gradeHard",
  good: "practice.gradeGood",
  easy: "practice.gradeEasy",
};

type Phase = "loading" | "error" | "landing" | "session" | "done";

interface SessionResults {
  cardsReviewed: number;
  questionsAnswered: number;
  correct: number;
}

function InfoTile({
  area,
  icon,
  title,
  meta,
  testID,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  meta: string;
  testID: string;
}) {
  const theme = useTheme();
  const typography = useTypography();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={[title, meta].join(". ")}
      style={{
        flex: 1,
        minHeight: 104,
        padding: 14,
        justifyContent: "space-between",
        gap: theme.spacing.sm,
        borderRadius: theme.shape.card,
        borderCurve: theme.effects.cornerCurve,
        borderWidth: theme.effects.cardBorderWidth,
        borderColor: theme.effects.translucent
          ? theme.colors.glassBorder
          : theme.colors.outlineVariant,
        backgroundColor: theme.colors.surfaceContainerLow,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: theme.shape.tile,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: area.container,
        }}
      >
        <Icon name={icon} size={20} color={area.onContainer} />
      </View>
      <View style={{ gap: 2, minWidth: 0 }}>
        <Text
          numberOfLines={2}
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.label + 2,
            lineHeight: (typography.label + 2) * 1.2,
            fontWeight: "800",
          }}
        >
          {title}
        </Text>
        <Text
          numberOfLines={2}
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
            fontWeight: "500",
          }}
        >
          {meta}
        </Text>
      </View>
    </View>
  );
}

function InfoRow({
  area,
  icon,
  title,
  meta,
  testID,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  meta: string;
  testID?: string;
}) {
  const theme = useTheme();
  const typography = useTypography();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={[title, meta].join(". ")}
      style={{
        minHeight: 64,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        borderRadius: theme.shape.card,
        borderCurve: theme.effects.cornerCurve,
        borderWidth: theme.effects.cardBorderWidth,
        borderColor: theme.effects.translucent
          ? theme.colors.glassBorder
          : theme.colors.outlineVariant,
        backgroundColor: theme.colors.surfaceContainerLow,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: theme.shape.tile,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: area.container,
        }}
      >
        <Icon name={icon} size={22} color={area.onContainer} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.label + 2,
            fontWeight: "800",
          }}
        >
          {title}
        </Text>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            fontWeight: "500",
          }}
        >
          {meta}
        </Text>
      </View>
    </View>
  );
}

export function QuickReviewSection(props: QuickReviewSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const { subject, topic, topics, lessons, track } = props;
  const moduleName = topic?.name ?? subject.name;

  const moduleLessons = useMemo(
    () =>
      lessons
        .filter((lesson) =>
          topic
            ? lesson.topicId === topic.id
            : lesson.subjectId === subject.id && lesson.topicId !== null,
        )
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt)),
    [lessons, topic, subject.id],
  );
  const watchedCount = moduleLessons.filter((lesson) => lesson.completedAt).length;
  const hasModuleActivity = moduleLessons.some(
    (lesson) => lesson.completedAt || lesson.lastOpenedAt,
  );
  const firstLesson = moduleLessons[0] ?? null;
  const nextLesson = moduleLessons.find((lesson) => !lesson.completedAt) ?? firstLesson;

  const [phase, setPhase] = useState<Phase>("loading");
  const [pkg, setPkg] = useState<QuickReviewPackage | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    loadQuickReviewPackage({
      subjectId: subject.id,
      moduleTopicId: topic?.id ?? null,
      topics,
    })
      .then((loaded) => {
        if (cancelled) return;
        if (!loaded) {
          setPhase("error");
          return;
        }
        setPkg(loaded);
        setPhase("landing");
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [subject.id, topic?.id, topics, loadNonce]);

  const kind = quickReviewScreenKind({
    packageItemCount: pkg?.items.length ?? 0,
    moduleLessonCount: moduleLessons.length,
    hasModuleActivity,
  });

  /* Mixed session state ------------------------------------------- */
  const [items, setItems] = useState<QuickReviewItem[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState<AnswerDraft | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [essayRevealed, setEssayRevealed] = useState(false);
  const [needsAnswer, setNeedsAnswer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confidence, setConfidence] = useState<ConfidenceValue>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const pendingRetryRef = useRef<(() => void) | null>(null);
  const [results, setResults] = useState<SessionResults>({
    cardsReviewed: 0,
    questionsAnswered: 0,
    correct: 0,
  });
  const requeuedRef = useRef<Set<string>>(new Set());
  const itemStartedAtRef = useRef(Date.now());

  const startSession = useCallback(() => {
    if (!pkg || pkg.items.length === 0) return;
    recordQuickReviewShown(
      pkg.items.flatMap((item) => (item.kind === "question" ? [item.question] : [])),
    );
    setItems(pkg.items);
    setIndex(0);
    setRevealed(false);
    setAttempt(null);
    setEssayRevealed(false);
    setNeedsAnswer(false);
    setConfidence(null);
    setSaveFailed(false);
    setResults({ cardsReviewed: 0, questionsAnswered: 0, correct: 0 });
    requeuedRef.current = new Set();
    const first = pkg.items[0];
    setDraft(first?.kind === "question" ? emptyDraft(first.question) : null);
    itemStartedAtRef.current = Date.now();
    setPhase("session");
  }, [pkg]);

  const quitSession = useCallback(() => {
    // Answers/grades already recorded stay recorded; the landing
    // remounts the package from fresh data.
    setPhase("loading");
    setLoadNonce((nonce) => nonce + 1);
  }, []);

  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      quitSession();
      return true;
    },
    { enabled: phase === "session" },
  );

  const advance = useCallback(
    (nextItems: QuickReviewItem[]) => {
      const nextIndex = index + 1;
      if (nextIndex >= nextItems.length) {
        setPhase("done");
        return;
      }
      const next = nextItems[nextIndex];
      setItems(nextItems);
      setIndex(nextIndex);
      setRevealed(false);
      setAttempt(null);
      setEssayRevealed(false);
      setNeedsAnswer(false);
      setConfidence(null);
      setSaveFailed(false);
      setDraft(next?.kind === "question" ? emptyDraft(next.question) : null);
      itemStartedAtRef.current = Date.now();
    },
    [index],
  );

  const current = items[index] ?? null;

  const gradeCard = async (grade: FlashcardGrade) => {
    if (!current || current.kind !== "card" || busy) return;
    pendingRetryRef.current = () => void gradeCard(grade);
    setBusy(true);
    setSaveFailed(false);
    try {
      await gradeFlashcard(current.card.id, grade, Date.now() - itemStartedAtRef.current);
      setResults((previous) => ({
        ...previous,
        cardsReviewed: previous.cardsReviewed + 1,
      }));
      // "De novo" returns once at the end of the checkpoint; a
      // second miss just reschedules (the session stays short).
      if (grade === "again" && !requeuedRef.current.has(current.card.id)) {
        requeuedRef.current.add(current.card.id);
        advance([...items, current]);
      } else {
        advance(items);
      }
    } catch {
      setSaveFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const confirmQuestion = async (essaySelfCorrect?: boolean) => {
    if (!current || current.kind !== "question" || busy) return;
    const question = current.question;
    if (!draft || !isDraftComplete(question, draft)) {
      setNeedsAnswer(true);
      return;
    }
    if (question.type === "essay" && !essayRevealed && essaySelfCorrect === undefined) {
      setNeedsAnswer(false);
      setEssayRevealed(true);
      return;
    }
    pendingRetryRef.current = () => void confirmQuestion(essaySelfCorrect);
    setBusy(true);
    setSaveFailed(false);
    try {
      const recorded = await solveQuestion(
        question,
        draftToAnswer(question, draft, essaySelfCorrect),
        Date.now() - itemStartedAtRef.current,
        { confidence },
      );
      setAttempt(recorded);
      setNeedsAnswer(false);
      setResults((previous) => ({
        ...previous,
        questionsAnswered: previous.questionsAnswered + 1,
        correct: previous.correct + (recorded.isCorrect ? 1 : 0),
      }));
    } catch {
      // Inline save failure with retry; answer preserved.
      setSaveFailed(true);
    } finally {
      setBusy(false);
    }
  };

  /* Fixed bar above the island (focus-owned, pathname /study) ---- */
  const startRef = useRef(startSession);
  startRef.current = startSession;
  const watchRef = useRef(props.onWatchLesson);
  watchRef.current = props.onWatchLesson;
  const openSubjectRef = useRef(props.onOpenSubject);
  openSubjectRef.current = props.onOpenSubject;
  const practiceRef = useRef(props.onPracticeModule);
  practiceRef.current = props.onPracticeModule;
  const backRef = useRef(props.onBackToStudy);
  backRef.current = props.onBackToStudy;
  const firstLessonRef = useRef(firstLesson);
  firstLessonRef.current = firstLesson;
  const nextLessonRef = useRef(nextLesson);
  nextLessonRef.current = nextLesson;
  const confirmRef = useRef(confirmQuestion);
  confirmRef.current = confirmQuestion;
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  const quitRef = useRef(quitSession);
  quitRef.current = quitSession;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const chrome = useMemo<QuestionChrome | null>(() => {
    if (phase === "landing" && pkg) {
      if (kind === "ready") {
        return {
          pathname: "/study",
          hideHeader: false,
          footer: {
            label: t("quickReviewUi.barStart"),
            actionLabel: t("quickReviewUi.barStart"),
            accessibilityLabel: t("quickReviewUi.startLabel", {
              module: moduleName,
              count: pkg.items.length,
              minutes: pkg.estimatedMinutes,
            }),
            actionIcon: "play",
            summaryTitle: t("quickReviewUi.barTitle", {
              count: pkg.items.length,
              minutes: pkg.estimatedMinutes,
            }),
            summarySubtitle: t("quickReviewUi.barSubtitle"),
            busy: false,
            disabled: false,
            testID: "quick-review-bar-start",
            onPress: () => startRef.current(),
            secondary: {
              label: t("quickReviewUi.viewLessons"),
              actionLabel: t("quickReviewUi.viewLessons"),
              actionIcon: "book-open-outline",
              testID: "quick-review-bar-lessons",
              onPress: () => openSubjectRef.current(subject.id),
            },
          },
        };
      }
      if (kind === "firstTime" && firstLesson) {
        return {
          pathname: "/study",
          hideHeader: false,
          footer: {
            label: t("quickReviewUi.barWatch"),
            actionLabel: t("quickReviewUi.barWatch"),
            accessibilityLabel: firstLesson
              ? t("quickReviewUi.watchFirstLabel", {
                  module: moduleName,
                  lesson: firstLesson.title,
                })
              : t("quickReviewUi.barWatch"),
            actionIcon: "play",
            summaryTitle: t("quickReviewUi.firstBarTitle"),
            summarySubtitle: t("quickReviewUi.firstBarSubtitle"),
            busy: false,
            disabled: false,
            testID: "quick-review-bar-watch",
            onPress: () => {
              const lesson = firstLessonRef.current;
              if (lesson) watchRef.current(lesson);
            },
            secondary: {
              label: t("quickReviewUi.viewSubject"),
              actionLabel: t("quickReviewUi.viewSubject"),
              actionIcon: "book-open-outline",
              testID: "quick-review-bar-subject",
              onPress: () => openSubjectRef.current(subject.id),
            },
          },
        };
      }
      if (kind === "inDay") {
        return {
          pathname: "/study",
          hideHeader: false,
          footer: {
            label: t("quickReviewUi.viewLessons"),
            actionLabel: t("quickReviewUi.viewLessons"),
            actionIcon: "book-open-outline",
            summaryTitle: t("quickReviewUi.inDayBarTitle", { module: moduleName }),
            summarySubtitle: t("quickReviewUi.inDayBarSubtitle"),
            busy: false,
            disabled: false,
            testID: "quick-review-bar-lessons",
            onPress: () => openSubjectRef.current(subject.id),
            secondary: {
              label: t("quickReviewUi.practiceModule"),
              actionLabel: t("quickReviewUi.practiceModule"),
              actionIcon: "target",
              testID: "quick-review-bar-practice",
              onPress: () => practiceRef.current(),
            },
          },
        };
      }
      return {
        pathname: "/study",
        hideHeader: false,
        footer: {
          label: t("quickReviewUi.viewSubject"),
          actionLabel: t("quickReviewUi.viewSubject"),
          actionIcon: "book-open-outline",
          summaryTitle: t("quickReviewUi.preparingBarTitle"),
          summarySubtitle: t("quickReviewUi.preparingBarSubtitle"),
          busy: false,
          disabled: false,
          testID: "quick-review-bar-subject",
          onPress: () => openSubjectRef.current(subject.id),
        },
      };
    }
    if (phase === "done") {
      return {
        pathname: "/study",
        hideHeader: false,
        footer: {
          label: t("quickReviewUi.backToStudy"),
          actionLabel: t("quickReviewUi.backToStudy"),
          actionIcon: "check",
          summaryTitle: t("quickReviewUi.doneBarTitle"),
          summarySubtitle: t("quickReviewUi.doneBarSubtitle"),
          busy: false,
          disabled: false,
          testID: "quick-review-bar-back",
          onPress: () => backRef.current(),
          secondary: {
            label: t("quickReviewUi.reviewAgain"),
            actionLabel: t("quickReviewUi.reviewAgain"),
            actionIcon: "refresh",
            testID: "quick-review-bar-again",
            onPress: () => {
              setPhase("loading");
              setLoadNonce((nonce) => nonce + 1);
            },
          },
        },
      };
    }
    if (phase === "session" && current?.kind === "question") {
      // This section owns pathname /study (landing bar already
      // pins here), so Responder/Próxima pin above the island;
      // flashcard items keep their in-flow reveal/grades.
      const question = current.question;
      const incompleteKey = draft ? incompleteReasonKey(question, draft) : null;
      const quit = {
        label: t("quickReviewUi.quitSession"),
        actionLabel: t("answerSessionUi.leave"),
        actionIcon: "close",
        testID: QUIT_TEST_ID,
        onPress: () => quitRef.current(),
      };
      if (attempt) {
        return {
          pathname: "/study",
          hideHeader: false,
          footer: {
            label:
              index + 1 >= items.length
                ? t("quickReviewUi.finishSession")
                : t("quickReviewUi.nextItem"),
            actionLabel:
              index + 1 >= items.length
                ? t("quickReviewUi.finishSession")
                : t("quickReviewUi.nextItem"),
            actionIcon: "chevron-right",
            busy: false,
            disabled: false,
            testID: NEXT_TEST_ID,
            onPress: () => advanceRef.current(itemsRef.current),
            secondary: quit,
          },
        };
      }
      if (essayRevealed) {
        return {
          pathname: "/study",
          hideHeader: false,
          footer: {
            label: t("practice.essaySelfCorrect"),
            actionLabel: t("practice.essaySelfCorrect"),
            actionIcon: "check",
            busy,
            disabled: false,
            testID: CONFIRM_TEST_ID,
            onPress: () => void confirmRef.current(true),
            secondary: {
              label: t("practice.essaySelfIncorrect"),
              actionLabel: t("practice.essaySelfIncorrect"),
              actionIcon: "close",
              onPress: () => void confirmRef.current(false),
            },
            tertiary: quit,
          },
        };
      }
      return {
        pathname: "/study",
        hideHeader: false,
        footer: {
          label: question.type === "essay" ? t("practice.essayReveal") : t("practice.modes.answer"),
          actionLabel:
            question.type === "essay" ? t("practice.essayReveal") : t("practice.modes.answer"),
          accessibilityLabel:
            needsAnswer && incompleteKey
              ? t(incompleteKey)
              : question.type === "essay"
                ? t("practice.essayReveal")
                : t("practice.modes.confirmAnswer"),
          actionIcon: "check",
          busy,
          disabled: false,
          testID: CONFIRM_TEST_ID,
          onPress: () => void confirmRef.current(),
          secondary: quit,
        },
      };
    }
    return null;
  }, [
    phase,
    pkg,
    kind,
    firstLesson,
    moduleName,
    subject.id,
    t,
    current,
    attempt,
    essayRevealed,
    busy,
    needsAnswer,
    draft,
    index,
    items.length,
  ]);
  useOwnedQuestionChrome(chrome);

  /* Faces ---------------------------------------------------------- */
  if (phase === "loading") {
    return (
      <View
        testID={LOADING_TEST_ID}
        accessible
        accessibilityLabel={t("quickReviewUi.loading")}
        style={{
          minHeight: 184,
          alignItems: "center",
          justifyContent: "center",
          gap: theme.spacing.md,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: theme.colors.surfaceContainerLow,
          padding: theme.spacing.lg,
        }}
      >
        <ActivityIndicator color={theme.colors.primary} />
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.body,
            fontWeight: "600",
          }}
        >
          {t("quickReviewUi.loading")}
        </Text>
      </View>
    );
  }

  if (phase === "error") {
    return (
      <EmptyState
        icon="alert-circle-outline"
        title={t("quickReviewUi.errorTitle")}
        body={t("quickReviewUi.errorBody")}
        actionLabel={t("practice.modes.retry")}
        actionIcon="refresh"
        onAction={() => setLoadNonce((nonce) => nonce + 1)}
      />
    );
  }

  if (phase === "session" && current) {
    const progressLabel = t("quickReviewUi.sessionProgress", {
      current: index + 1,
      total: items.length,
    });
    return (
      <View style={{ gap: 16 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip label={progressLabel} icon="timer-outline" tone="primary" />
          {current.kind === "card" ? (
            <Chip
              label={t("quickReviewUi.sessionCardLabel", { module: moduleName })}
              icon="cards-outline"
            />
          ) : null}
          {current.kind === "question" && current.fromRecentError ? (
            <Chip label={t("quickReviewUi.fromError")} icon="refresh" tone="warning" />
          ) : null}
        </View>
        <ProgressBar
          value={(index + (attempt || revealed ? 1 : 0)) / Math.max(1, items.length)}
          accessibilityLabel={progressLabel}
          color={theme.areas.study.accent}
        />
        {current.kind === "card" ? (
          <>
            <Card>
              <View style={{ gap: theme.spacing.md }}>
                <RichText
                  text={
                    revealed
                      ? clozeFilledText(current.card.front)
                      : (parseCloze(current.card.front)?.blankedText ?? current.card.front)
                  }
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.questionStem,
                    lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
                    fontWeight: "600",
                    minHeight: 56,
                  }}
                  accessibilityRole="header"
                />
                {revealed ? (
                  <>
                    <View style={{ height: 1, backgroundColor: theme.areas.study.accent }} />
                    <RichText
                      text={current.card.back}
                      style={{
                        color: theme.colors.onSurface,
                        fontSize: typography.questionAlternative,
                        lineHeight:
                          typography.questionAlternative * typography.readingLineHeightMultiplier,
                      }}
                    />
                  </>
                ) : null}
              </View>
            </Card>
            {saveFailed ? <SaveErrorNotice onRetry={() => pendingRetryRef.current?.()} /> : null}
            {revealed ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {GRADES.map((grade) => (
                  <View key={grade} style={{ flexGrow: 1, flexBasis: "45%" }}>
                    <AppButton
                      testID={gradeTestId(grade)}
                      label={t(GRADE_KEYS[grade])}
                      icon={grade === "again" ? "refresh" : grade === "easy" ? "star" : "check"}
                      variant={
                        grade === "easy" ? "primary" : grade === "again" ? "danger" : "tonal"
                      }
                      busy={busy}
                      onPress={() => void gradeCard(grade)}
                    />
                  </View>
                ))}
              </View>
            ) : (
              <AppButton
                testID={REVEAL_TEST_ID}
                label={t("practice.revealBack")}
                icon="eye"
                variant="primary"
                onPress={() => setRevealed(true)}
              />
            )}
          </>
        ) : (
          <>
            <QuestionStemCard
              prompt={current.question.prompt}
              meta={
                <QuestionChips
                  question={current.question}
                  subject={subject.name}
                  topic={moduleName}
                />
              }
            />
            {/* Alternatives loose; Responder/Próxima pin above the
                island via chrome (this section owns /study). */}
            <View style={{ gap: theme.spacing.md }}>
              {draft ? (
                <AnswerInput
                  question={current.question}
                  draft={draft}
                  disabled={busy || attempt !== null || essayRevealed}
                  feedback={
                    attempt ? { isCorrect: attempt.isCorrect, signalKey: attempt.id } : null
                  }
                  onChange={(next) => {
                    setDraft(next);
                    if (isDraftComplete(current.question, next)) setNeedsAnswer(false);
                  }}
                />
              ) : null}
              {needsAnswer && draft && incompleteReasonKey(current.question, draft) ? (
                <Notice
                  tone="error"
                  icon="alert-circle"
                  text={t(incompleteReasonKey(current.question, draft) as string)}
                />
              ) : null}
              {saveFailed ? <SaveErrorNotice onRetry={() => pendingRetryRef.current?.()} /> : null}
              {showConfidence({
                examMode: false,
                question: current.question,
                alreadyAnswered: attempt !== null || essayRevealed,
              }) ? (
                <ConfidenceChips value={confidence} onChange={setConfidence} />
              ) : null}
              {essayRevealed && !attempt ? (
                <>
                  <Notice
                    tone="warning"
                    icon="lock-outline"
                    text={t("answerSessionUi.essayLocked")}
                    origin="action"
                  />
                  <AnswerKeyView question={current.question} subjectName={subject.name} />
                  <Notice
                    tone="primary"
                    icon="information-outline"
                    text={t("practice.essaySelfHint")}
                    origin="action"
                  />
                </>
              ) : null}
              {attempt ? (
                <FeedbackCascade
                  question={current.question}
                  attempt={attempt}
                  confidence={confidence}
                  conceptLabel={[subject.name, moduleName].filter(Boolean).join(" · ") || null}
                >
                  {current.question.type !== "essay" ? (
                    <AnswerKeyView question={current.question} subjectName={subject.name} />
                  ) : null}
                  {/* Named post-answer actions (Anotar where real;
                      no tags data reaches quick review). Feedback
                      never depends on live AI and never blocks the
                      pinned Próxima. */}
                  <QuestionAnnotationBar question={current.question} noteVisible />
                </FeedbackCascade>
              ) : (
                <QuestionAnnotationBar question={current.question} noteVisible={essayRevealed} />
              )}
            </View>
          </>
        )}
        {current.kind === "card" ? (
          <AppButton
            testID={QUIT_TEST_ID}
            label={t("quickReviewUi.quitSession")}
            icon="close"
            variant="ghost"
            onPress={quitSession}
          />
        ) : null}
      </View>
    );
  }

  if (phase === "done") {
    const doneSubtitle =
      results.cardsReviewed > 0 && results.questionsAnswered > 0
        ? t("quickReviewUi.doneSubtitle", {
            cards: results.cardsReviewed,
            questions: results.questionsAnswered,
            correct: results.correct,
          })
        : results.cardsReviewed > 0
          ? t("quickReviewUi.doneSubtitleCardsOnly", { cards: results.cardsReviewed })
          : t("quickReviewUi.doneSubtitleQuestionsOnly", {
              questions: results.questionsAnswered,
              correct: results.correct,
            });
    return (
      <View style={{ gap: 22 }}>
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.study}
          icon="check-circle-outline"
          badgeRow
          badgeLabel={t("quickReviewUi.doneBadge")}
          title={t("quickReviewUi.doneTitle")}
          subtitle={doneSubtitle}
          footerLabel={t("quickReviewUi.doneBody")}
          ctaLabel={t("quickReviewUi.backToStudy")}
          secondaryCtaLabel={t("quickReviewUi.viewLessons")}
          onSecondaryPress={() => props.onOpenSubject(subject.id)}
          onPress={props.onBackToStudy}
          accessibilityLabel={[t("quickReviewUi.doneTitle"), doneSubtitle].join(". ")}
        />
      </View>
    );
  }

  /* Landing (ready / firstTime / inDay / preparing) --------------- */
  if (!pkg) return null;
  const heroIcon = topic
    ? profileModuleIcon(subject.name, topic.name, track)
    : profileSubjectIcon(subject, track);
  const heroBadge =
    moduleLessons.length > 0
      ? t("quickReviewUi.heroBadge", {
          subject: subject.name,
          module: moduleName,
          watched: watchedCount,
          total: moduleLessons.length,
        })
      : t("quickReviewUi.heroBadgeNoLessons", {
          subject: subject.name,
          module: moduleName,
        });

  if (kind === "firstTime" && firstLesson) {
    return (
      <View style={{ gap: 22 }}>
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.study}
          icon={heroIcon}
          badgeRow
          badgeLabel={t("quickReviewUi.firstBadge", { subject: subject.name })}
          title={t("quickReviewUi.firstTitle", { module: moduleName })}
          subtitle={t("quickReviewUi.firstSubtitle")}
          ctaLabel={t("quickReviewUi.watchFirst")}
          secondaryCtaLabel={t("quickReviewUi.viewSubject")}
          onSecondaryPress={() => props.onOpenSubject(subject.id)}
          onPress={() => props.onWatchLesson(firstLesson)}
          accessibilityLabel={t("quickReviewUi.watchFirstLabel", {
            module: moduleName,
            lesson: firstLesson.title,
          })}
        />
        <View style={{ gap: 13 }}>
          <SectionHeader title={t("quickReviewUi.howTitle")} icon="timer-outline" />
          <InfoRow
            area={theme.areas.study}
            icon="play-circle-outline"
            title={t("quickReviewUi.howWatchTitle")}
            meta={t("quickReviewUi.howWatchMeta")}
          />
          <InfoRow
            area={theme.areas.planning}
            icon="cards-outline"
            title={t("quickReviewUi.howAppTitle")}
            meta={t("quickReviewUi.howAppMeta")}
          />
          <InfoRow
            area={theme.areas.home}
            icon="check-circle-outline"
            title={t("quickReviewUi.howYouTitle")}
            meta={t("quickReviewUi.howYouMeta")}
          />
          <CardRow>
            <InfoTile
              area={theme.areas.practice}
              icon="timer-outline"
              title={t("quickReviewUi.tileNoSetupTitle")}
              meta={t("quickReviewUi.tileNoSetupMeta")}
              testID={TILE_TEST_IDS.noSetup}
            />
            <InfoTile
              area={theme.areas.planning}
              icon="cards-outline"
              title={t("quickReviewUi.tileNoZerosTitle")}
              meta={t("quickReviewUi.tileNoZerosMeta")}
              testID={TILE_TEST_IDS.noZeros}
            />
          </CardRow>
        </View>
      </View>
    );
  }

  if (kind === "inDay" || kind === "preparing") {
    const preparing = kind === "preparing";
    return (
      <View style={{ gap: 22 }}>
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.study}
          icon={preparing ? "progress-clock" : "check-circle-outline"}
          badgeRow
          badgeLabel={heroBadge}
          title={
            preparing
              ? t("quickReviewUi.preparingTitle", { module: moduleName })
              : t("quickReviewUi.inDayTitle")
          }
          subtitle={
            preparing ? t("quickReviewUi.preparingSubtitle") : t("quickReviewUi.inDaySubtitle")
          }
          ctaLabel={preparing ? t("quickReviewUi.viewSubject") : t("quickReviewUi.viewLessons")}
          secondaryCtaLabel={preparing ? undefined : t("quickReviewUi.practiceModule")}
          onSecondaryPress={preparing ? undefined : props.onPracticeModule}
          onPress={() => props.onOpenSubject(subject.id)}
          accessibilityLabel={
            preparing
              ? t("quickReviewUi.preparingTitle", { module: moduleName })
              : t("quickReviewUi.inDayTitle")
          }
        />
        {!preparing && nextLesson ? (
          <InfoRow
            area={theme.areas.study}
            icon="play-circle-outline"
            title={nextLesson.title}
            meta={t("quickReviewUi.inDayBarSubtitle")}
            testID={NEXT_LESSON_TEST_ID}
          />
        ) : null}
      </View>
    );
  }

  const heroSubtitle =
    pkg.cardCount > 0 && pkg.questionCount > 0
      ? t("quickReviewUi.heroSubtitle", {
          cards: pkg.cardCount,
          questions: pkg.questionCount,
        })
      : pkg.cardCount > 0
        ? t("quickReviewUi.heroSubtitleCardsOnly", { cards: pkg.cardCount })
        : t("quickReviewUi.heroSubtitleQuestionsOnly", { questions: pkg.questionCount });

  return (
    <View style={{ gap: 22 }}>
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.study}
        icon={heroIcon}
        badgeRow
        badgeLabel={heroBadge}
        title={t("quickReviewUi.heroTitle", { minutes: pkg.estimatedMinutes })}
        subtitle={heroSubtitle}
        ctaLabel={t("quickReviewUi.start")}
        secondaryCtaLabel={t("quickReviewUi.viewLessons")}
        onSecondaryPress={() => props.onOpenSubject(subject.id)}
        onPress={startSession}
        accessibilityLabel={t("quickReviewUi.startLabel", {
          module: moduleName,
          count: pkg.items.length,
          minutes: pkg.estimatedMinutes,
        })}
      />
      <View style={{ gap: 13 }}>
        <SectionHeader
          title={t("quickReviewUi.whatEnters")}
          icon="timer-outline"
          subtitle={t("quickReviewUi.mountedByApp")}
        />
        <CardRow>
          <InfoTile
            area={theme.areas.planning}
            icon="cards-outline"
            title={t("quickReviewUi.tileCardsTitle")}
            meta={
              pkg.cardCount === 0
                ? t("quickReviewUi.tileCardsMetaNone")
                : pkg.dueCardTotal < pkg.cardTotal
                  ? t("quickReviewUi.tileCardsMeta", {
                      due: pkg.dueCardTotal,
                      total: pkg.cardTotal,
                    })
                  : t("quickReviewUi.tileCardsMetaAll", { due: pkg.dueCardTotal })
            }
            testID={TILE_TEST_IDS.cards}
          />
          <InfoTile
            area={theme.areas.study}
            icon="help-circle-outline"
            title={t("quickReviewUi.tileQuestionsTitle")}
            meta={
              pkg.questionCount === 0
                ? t("quickReviewUi.tileQuestionsMetaNone")
                : t("quickReviewUi.tileQuestionsMeta", { count: pkg.questionCount })
            }
            testID={TILE_TEST_IDS.questions}
          />
        </CardRow>
        <CardRow>
          <InfoTile
            area={theme.areas.practice}
            icon="refresh"
            title={t("quickReviewUi.tileErrorsTitle")}
            meta={
              pkg.errorQuestionCount === 0
                ? t("quickReviewUi.tileErrorsMetaNone")
                : t("quickReviewUi.tileErrorsMeta", { count: pkg.errorQuestionCount })
            }
            testID={TILE_TEST_IDS.errors}
          />
          <InfoTile
            area={theme.areas.home}
            icon="check-circle-outline"
            title={t("quickReviewUi.tileAnswerTitle")}
            meta={t("quickReviewUi.tileAnswerMeta")}
            testID={TILE_TEST_IDS.answer}
          />
        </CardRow>
      </View>
      <View style={{ gap: 13 }}>
        <SectionHeader title={t("quickReviewUi.differentTitle")} icon="target" />
        <InfoRow
          area={theme.areas.ai}
          icon="target"
          title={t("quickReviewUi.differentRowTitle")}
          meta={t("quickReviewUi.differentRowMeta", { module: moduleName })}
          testID={DIFFERENT_TEST_ID}
        />
      </View>
    </View>
  );
}
