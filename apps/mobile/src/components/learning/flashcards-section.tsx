/**
 * Flashcards section: review session over the due queue plus
 * creation redesigned like the question bank (Gabriel,
 * 2026-12-22: creation was "muito complexa"). Creation is centered
 * on what the student is studying: hero + one-tap presets (module
 * / errors / current lesson, keyless AI automatic), quick capture
 * (paste text / photo), and a minimal manual form (front, back,
 * save — subject/topic inferred, everything else behind "Mais
 * opções"). Card management (tags/edit/delete) lives behind a
 * per-card overflow. Scheduling logic unchanged; backs stay
 * hidden until reveal.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";

import { isAIError } from "@study-platform/ai";
import {
  previewSchedule,
  type Flashcard,
  type FlashcardGrade,
  type FlashcardState,
} from "@study-platform/core";

import { intervalDaysUntil, intervalLabel, isDifficultCard } from "../../services/learning-logic";
import {
  createFlashcard,
  deleteFlashcard,
  dueFlashcards,
  gradeFlashcard,
  updateFlashcard,
  type PracticeData,
} from "../../services/learning-service";
import {
  clozeFilledText,
  parseCloze,
  typedAnswerExpected,
  typedAnswerMatches,
} from "../../product/slice7-logic";
import { taggedEntityIds } from "../../refinement/refinement2a-logic";
import { loadBudget } from "../../retention/slice5-logic";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { usePreservedState } from "../../store/use-preserved-state";
import { MatchGame } from "../refinement/match-game";
import { FsrsSettingsCard } from "../refinement/slice-d-cards";
import { loadSchedulingSettings } from "../../refinement/refinement2d-service";
import type { SchedulingSettings } from "../../refinement/refinement2d-logic";
import { TagEditor } from "./annotation";
import { loadContinueWatching, type ContinueWatching } from "../../catalog/auto-track-service";
import {
  applyClozeMarks,
  flashcardPresets,
  flashcardStudyContext,
  hasClozeMarks,
  inferManualTarget,
  type FlashcardPreset,
} from "../../practice/flashcard-creation-logic";
import {
  createFlashcardsFromPhoto,
  createFlashcardsFromText,
  runFlashcardPreset,
} from "../../practice/flashcard-creation-service";
import { aiErrorMessageKey } from "../../services/ai-logic";
import { FeatureCard } from "../feature-card";
import { HeroCard } from "../hero-card";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { FlipIn } from "../../motion";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { listWindowSize } from "../../services/device-profile-logic";
import { isLowEndModeActive } from "../../services/device-profile-service";
import { AppButton, type ButtonVariant } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import type { IconName } from "../icon";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { ChipRow, Notice, TextField, confirmDestructive, useLearningStyles } from "./shared";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const FLASHCARD_ENTITY = "flashcard" as const;
const PHOTO_CREATION_ID = "photo";

const GRADES: FlashcardGrade[] = ["again", "hard", "good", "easy"];

const GRADE_KEYS: Record<FlashcardGrade, string> = {
  again: "practice.gradeAgain",
  hard: "practice.gradeHard",
  good: "practice.gradeGood",
  easy: "practice.gradeEasy",
};

const GRADE_ICONS: Record<FlashcardGrade, IconName> = {
  again: "refresh",
  hard: "alert-circle-outline",
  good: "check",
  easy: "star",
};

const GRADE_VARIANTS: Record<FlashcardGrade, ButtonVariant> = {
  again: "danger",
  hard: "secondary",
  good: "tonal",
  easy: "primary",
};

const STATE_KEYS: Record<FlashcardState, string> = {
  new: "practice.cardStateNew",
  learning: "practice.cardStateLearning",
  review: "practice.cardStateReview",
  relearning: "practice.cardStateRelearning",
};

const STATE_TONES: Record<FlashcardState, "primary" | "warning" | "success" | "error"> = {
  new: "primary",
  learning: "warning",
  review: "success",
  relearning: "error",
};

interface ReviewSession {
  queue: Flashcard[];
  index: number;
  revealed: boolean;
  done: boolean;
  /** Theory slice 8: real grades given, for the peak-end closing. */
  grades: Record<FlashcardGrade, number>;
}

const EMPTY_GRADES: Record<FlashcardGrade, number> = {
  again: 0,
  hard: 0,
  good: 0,
  easy: 0,
};

interface FlashcardsSectionProps {
  data: PracticeData;
  run: (work: () => Promise<void>) => Promise<boolean>;
  onChanged: () => void;
  /** Hub quick action: increments to start the due review. */
  reviewSignal?: number;
  /** R1.2: reopen the exact unfinished review on mount. */
  autoResume?: boolean | undefined;
  /** UX refinement: Home header/second tap starts review directly. */
  autoStartReview?: boolean | undefined;
  /** UX refinement: subject-scoped entry (queue + filter scoped). */
  initialSubjectId?: string | null | undefined;
}

export function FlashcardsSection({
  data,
  run,
  onChanged,
  reviewSignal = 0,
  autoResume = false,
  autoStartReview = false,
  initialSubjectId = null,
}: FlashcardsSectionProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  // R2.8: draft + filters survive tab/section switches.
  const [subjectId, setSubjectId] = usePreservedState<string | null>("cards:subjectId", null);
  const [topicId, setTopicId] = usePreservedState<string | null>("cards:topicId", null);
  const [front, setFront] = usePreservedState("cards:front", "");
  const [back, setBack] = usePreservedState("cards:back", "");
  const [tagFilter, setTagFilter] = usePreservedState<string | null>("cards:tagId", null);
  const [editingId, setEditingId] = usePreservedState<string | null>("cards:editingId", null);
  const [session, setSession] = useState<ReviewSession | null>(null);
  // R2.17: interval previews follow the active algorithm (SM-2/FSRS).
  const [scheduling, setScheduling] = useState<SchedulingSettings | null>(null);
  useEffect(() => {
    loadSchedulingSettings()
      .then(setScheduling)
      .catch(() => undefined);
  }, []);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Card backs stay hidden in the list until explicitly revealed.
  const [revealedBacks, setRevealedBacks] = useState<ReadonlySet<string>>(new Set());
  // Slice 7 typed-answer check (cloze / short backs), never revealing.
  const [typedAnswer, setTypedAnswer] = useState("");
  const [typedResult, setTypedResult] = useState<"correct" | "tryAgain" | null>(null);
  // Incremental rendering (see question bank): never mount the
  // whole deck at once.
  const [visibleCount, setVisibleCount] = useState(() => listWindowSize(isLowEndModeActive()));
  const lastSignal = useRef(reviewSignal);
  // Creation redesign: study context, one-tap presets, quick
  // capture, minimal manual form, overflow management.
  const [continueWatching, setContinueWatching] = useState<ContinueWatching | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadContinueWatching()
      .then((value) => {
        if (!cancelled) setContinueWatching(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [data.flashcards.length]);
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createMessage, setCreateMessage] = useState<string | null>(null);
  const [quickText, setQuickText] = usePreservedState("cards:quickText", "");
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [overrideTouched, setOverrideTouched] = useState(false);
  const [overflowId, setOverflowId] = useState<string | null>(null);
  const [showTagFilter, setShowTagFilter] = useState(false);
  const createAbort = useRef<AbortController | null>(null);
  useEffect(() => () => createAbort.current?.abort(), []);

  const latestAttemptSubjectId = useMemo(() => {
    const byId = new Map(data.questions.map((question) => [question.id, question]));
    const sorted = [...data.attempts].sort((a, b) => b.answeredAt.localeCompare(a.answeredAt));
    for (const attempt of sorted) {
      const question = byId.get(attempt.questionId);
      if (question) return question.subjectId;
    }
    return null;
  }, [data.attempts, data.questions]);
  const studyContext = useMemo(
    () =>
      flashcardStudyContext({
        subjects: data.subjects,
        topics: data.topics,
        continueWatching,
        latestAttemptSubjectId,
      }),
    [continueWatching, data.subjects, data.topics, latestAttemptSubjectId],
  );
  const editingCard = editingId
    ? (data.flashcards.find((card) => card.id === editingId) ?? null)
    : null;
  const manualTarget = inferManualTarget({
    context: studyContext,
    editing: editingCard
      ? { subjectId: editingCard.subjectId, topicId: editingCard.topicId }
      : null,
    overrideSubjectId: subjectId,
    overrideTopicId: topicId,
    overrideTouched,
  });
  const effectiveSubjectId = manualTarget.subjectId ?? data.subjects[0]?.id ?? null;
  const effectiveTopicId = manualTarget.topicId;
  const presets = useMemo(
    () =>
      studyContext
        ? flashcardPresets({
            context: studyContext,
            data,
            cardsInModule: data.flashcards.filter(
              (card) =>
                card.subjectId === studyContext.subjectId &&
                (studyContext.topicId === null || card.topicId === studyContext.topicId),
            ).length,
          })
        : [],
    [data, studyContext],
  );
  const subjectTopics = useMemo(
    () => data.topics.filter((topic) => topic.subjectId === effectiveSubjectId),
    [data.topics, effectiveSubjectId],
  );
  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const nowIso = new Date().toISOString();

  const create = async () => {
    const clozeFront = applyClozeMarks(front.trim());
    const cloze = parseCloze(clozeFront);
    const effectiveBack = back.trim() || (cloze ? cloze.answers.join(". ") : "");
    if (!effectiveSubjectId || !front.trim() || !effectiveBack) {
      Alert.alert(t("practice.errorInvalidForm"));
      return;
    }
    setBusy(true);
    try {
      const ok = await run(async () => {
        if (editingId) {
          // R2.10: edit preserves scheduling + review history.
          await updateFlashcard(editingId, {
            subjectId: effectiveSubjectId,
            topicId: effectiveTopicId,
            front: clozeFront,
            back: effectiveBack,
          });
        } else {
          await createFlashcard({
            subjectId: effectiveSubjectId,
            topicId: effectiveTopicId,
            front: clozeFront,
            back: effectiveBack,
          });
        }
      });
      if (ok) {
        setFront("");
        setBack("");
        setEditingId(null);
        setOverrideTouched(false);
        setCreateMessage(t("cardCreate.created", { count: 1 }));
      }
    } finally {
      setBusy(false);
    }
  };

  const finishCreation = (savedCount: number) => {
    setCreateMessage(
      savedCount > 0 ? t("cardCreate.created", { count: savedCount }) : t("cardCreate.createdNone"),
    );
    onChanged();
  };

  const runCreation = async (
    id: string,
    work: (signal: AbortSignal) => Promise<{ savedCount: number }>,
  ) => {
    if (creatingId) return;
    setCreateError(null);
    setCreateMessage(null);
    setCreatingId(id);
    const controller = new AbortController();
    createAbort.current = controller;
    try {
      const outcome = await work(controller.signal);
      finishCreation(outcome.savedCount);
    } catch (caught) {
      if (!(isAIError(caught) && caught.code === "cancelled")) {
        setCreateError(
          id === "photo"
            ? t("cardCreate.photoFallback")
            : t(isAIError(caught) ? aiErrorMessageKey(caught.code) : "ai.errorUnavailable"),
        );
      }
    } finally {
      setCreatingId(null);
      createAbort.current = null;
    }
  };

  const runPreset = (preset: FlashcardPreset) => {
    if (!studyContext) return;
    void runCreation(preset.id, (signal) =>
      runFlashcardPreset(preset, studyContext, locale, signal),
    );
  };

  const pickPhoto = async (fromCamera: boolean) => {
    if (!studyContext || creatingId) return;
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setCreateError(t("aiTools.photoPermissionDenied"));
        return;
      }
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ["images"],
            quality: 0.7,
            base64: true,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ["images"],
            quality: 0.7,
            base64: true,
          });
      if (result.canceled || !result.assets[0]?.base64) return;
      const dataUrl = `data:image/jpeg;base64,${result.assets[0].base64}`;
      await runCreation("photo", (signal) =>
        createFlashcardsFromPhoto(dataUrl, studyContext, locale, signal),
      );
    } catch {
      setCreateError(t("aiTools.photoPickError"));
    }
  };

  const startEdit = (card: Flashcard) => {
    setEditingId(card.id);
    setSubjectId(card.subjectId);
    setTopicId(card.topicId);
    setOverrideTouched(false);
    setOverflowId(null);
    setFront(card.front);
    setBack(card.back);
  };

  const visibleCards = tagFilter
    ? data.flashcards.filter((card) =>
        taggedEntityIds(data.tagAssignments, "flashcard", tagFilter).has(card.id),
      )
    : data.flashcards;

  const startReview = async () => {
    setBusy(true);
    try {
      const due = await dueFlashcards();
      const scoped = initialSubjectId
        ? due.filter((card) => card.subjectId === initialSubjectId)
        : due;
      // Slice 5 load budget: today's review slice is capped; the
      // rest stays due for tomorrow instead of a debt wall.
      const queue = scoped.slice(
        0,
        loadBudget({ dueCards: due.length, dueWrong: 0 }).reviewCardCap,
      );
      if (queue.length === 0) {
        onChanged();
        return;
      }
      setSession({ queue, index: 0, revealed: false, done: false, grades: { ...EMPTY_GRADES } });
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };
  const startReviewRef = useRef(startReview);
  startReviewRef.current = startReview;

  // Hub "review due" quick action starts the same session as the
  // section button below.
  useEffect(() => {
    if (reviewSignal !== lastSignal.current) {
      lastSignal.current = reviewSignal;
      void startReviewRef.current();
    }
  }, [reviewSignal]);

  // UX refinement: direct-start entry (Home) + subject scoping.
  const autoStartTried = useRef(false);
  useEffect(() => {
    if (initialSubjectId) setSubjectId(initialSubjectId);
    if (!autoStartReview || autoStartTried.current) return;
    autoStartTried.current = true;
    void startReviewRef.current();
    // Mount/entry only: setSubjectId is a preserved-state setter.
  }, [autoStartReview, initialSubjectId]);

  // R1.2: reopen the exact card/revealed state after an app kill.
  const resumeTried = useRef(false);
  useEffect(() => {
    if (!autoResume || resumeTried.current) return;
    resumeTried.current = true;
    void (async () => {
      const resume = await loadResumeStateRaw().catch(() => null);
      if (!resume || resume.kind !== "flashcards") return;
      const byId = new Map(data.flashcards.map((card) => [card.id, card]));
      const queue = resume.queueIds
        .map((id) => byId.get(id))
        .filter((card): card is Flashcard => Boolean(card));
      if (queue.length === 0 || resume.index >= queue.length) return;
      setSession({
        queue,
        index: resume.index,
        revealed: resume.revealed,
        done: false,
        grades: { ...EMPTY_GRADES },
      });
    })();
  }, [autoResume, data.flashcards]);

  // Persist exact review position; finishing clears it, leaving keeps it.
  useEffect(() => {
    if (!session) return;
    if (session.done) {
      saveResumeStateSoon(null);
      return;
    }
    saveResumeStateSoon({
      kind: "flashcards",
      queueIds: session.queue.map((card) => card.id),
      index: session.index,
      revealed: session.revealed,
      updatedAt: new Date().toISOString(),
    });
  }, [session]);

  const grade = async (value: FlashcardGrade) => {
    if (!session) return;
    const card = session.queue[session.index];
    if (!card) return;
    setBusy(true);
    try {
      const { flashcard } = await gradeFlashcard(card.id, value);
      const queue = value === "again" ? [...session.queue, flashcard] : session.queue;
      const nextIndex = session.index + 1;
      setTypedAnswer("");
      setTypedResult(null);
      setSession({
        queue,
        index: nextIndex,
        revealed: false,
        done: nextIndex >= queue.length,
        grades: { ...session.grades, [value]: session.grades[value] + 1 },
      });
      onChanged();
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const gradeLabel = (card: Flashcard, value: FlashcardGrade): string => {
    const preview = previewSchedule(card, new Date(), {
      algorithm: scheduling?.algorithm ?? "sm2",
      retention: scheduling?.retention ?? 0.9,
    })[value];
    const days =
      value === "again"
        ? intervalDaysUntil(preview.scheduling.dueAt, Date.now())
        : preview.scheduling.intervalDays;
    const label = intervalLabel(days);
    return t("practice.gradeWithInterval", {
      grade: t(GRADE_KEYS[value]),
      interval: t(label.kind === "minutes" ? "practice.intervalMinutes" : "practice.intervalDays", {
        count: label.count,
      }),
    });
  };

  // Android back ends the review session first (same as the
  // end-review button; position stays resumable), then cancels an
  // in-progress card edit, before the section itself pops.
  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      setSession(null);
      return true;
    },
    { enabled: session !== null },
  );
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setEditingId(null);
      setFront("");
      setBack("");
      return true;
    },
    { enabled: editingId !== null },
  );

  const currentCard = session && !session.done ? session.queue[session.index] : null;
  const flipKey = currentCard ? currentCard.id + (session?.revealed ? "-back" : "-front") : "none";
  const area = theme.areas.practice;
  const local = StyleSheet.create({
    cardFront: {
      color: theme.colors.onSurface,
      fontSize: typography.questionStem,
      lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
      fontWeight: "600",
      minHeight: 64,
    },
    cardBack: {
      color: theme.colors.onSurface,
      fontSize: typography.questionAlternative,
      lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
    },
    areaDivider: { height: 1, backgroundColor: area.accent },
  });

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("practice.flashcardsTitle")}
        icon="cards"
        subtitle={
          data.stats.dueFlashcards > 0
            ? t("practice.reviewStart", { count: data.stats.dueFlashcards })
            : undefined
        }
      />

      {session ? (
        <View style={styles.sections}>
          <SectionHeader title={t("practice.reviewTitle")} icon="cards-outline" />
          {session.done || !currentCard ? (
            /* Theory slice 8: peak-end closing on the real grades. */
            <PeakEndClosingCard
              closing={peakEndClosing({
                correct: session.grades.good + session.grades.easy,
                total:
                  session.grades.again +
                  session.grades.hard +
                  session.grades.good +
                  session.grades.easy,
              })}
              headlineText={
                session.grades.good + session.grades.easy > 0
                  ? t("honestMilestones.flashcardsHeadline", {
                      remembered: session.grades.good + session.grades.easy,
                    })
                  : undefined
              }
              summaryText={t("honestMilestones.flashcardsSummary", {
                reviewed:
                  session.grades.again +
                  session.grades.hard +
                  session.grades.good +
                  session.grades.easy,
                remembered: session.grades.good + session.grades.easy,
                again: session.grades.again + session.grades.hard,
              })}
              nextText={t("practice.reviewDone")}
              nextLabel={t("practice.close")}
              onNext={() => setSession(null)}
            />
          ) : (
            <>
              <View style={styles.rowActions}>
                <Chip
                  label={t("practice.reviewProgress", {
                    current: session.index + 1,
                    total: session.queue.length,
                  })}
                  icon="cards-outline"
                  tone="primary"
                />
                <Chip
                  label={subjectName(currentCard.subjectId)}
                  icon={profileSubjectIcon({ name: subjectName(currentCard.subjectId) })}
                />
              </View>
              <ProgressBar
                value={session.index / session.queue.length}
                accessibilityLabel={t("practice.reviewProgress", {
                  current: session.index + 1,
                  total: session.queue.length,
                })}
                color={area.accent}
              />
              <FlipIn key={flipKey}>
                <Pressable
                  testID="flashcard-preview"
                  onPress={() => setExpanded(true)}
                  accessibilityRole="button"
                  accessibilityLabel={t("declutter.flashcardExpand")}
                >
                  <Card>
                    <RichText
                      text={
                        session.revealed
                          ? clozeFilledText(currentCard.front)
                          : (parseCloze(currentCard.front)?.blankedText ?? currentCard.front)
                      }
                      style={local.cardFront}
                      accessibilityRole="header"
                    />
                    {session.revealed ? (
                      <View accessibilityLiveRegion="polite">
                        <View style={local.areaDivider} />
                        <RichText text={currentCard.back} style={local.cardBack} />
                      </View>
                    ) : null}
                  </Card>
                </Pressable>
              </FlipIn>
              <ExpandedFlashcard
                visible={expanded && Boolean(currentCard)}
                cards={session.queue}
                initialIndex={session.index}
                initialRevealed={session.revealed}
                subjectName={(card) => subjectName(card.subjectId)}
                onClose={() => setExpanded(false)}
                onPositionChange={(index, revealed) =>
                  setSession((previous) =>
                    previous ? { ...previous, index, revealed, done: false } : previous,
                  )
                }
                onGrade={async (_card, value) => {
                  await grade(value);
                }}
                gradeLabel={gradeLabel}
                busy={busy}
              />
              {session.revealed ? (
                <View style={styles.actions}>
                  <View style={styles.gridRow}>
                    {GRADES.slice(0, 2).map((value) => (
                      <View key={value} style={styles.gridItem}>
                        <AppButton
                          label={gradeLabel(currentCard, value)}
                          icon={GRADE_ICONS[value]}
                          variant={GRADE_VARIANTS[value]}
                          compact
                          busy={busy}
                          onPress={() => void grade(value)}
                        />
                      </View>
                    ))}
                  </View>
                  <View style={styles.gridRow}>
                    {GRADES.slice(2).map((value) => (
                      <View key={value} style={styles.gridItem}>
                        <AppButton
                          label={gradeLabel(currentCard, value)}
                          icon={GRADE_ICONS[value]}
                          variant={GRADE_VARIANTS[value]}
                          compact
                          busy={busy}
                          onPress={() => void grade(value)}
                        />
                      </View>
                    ))}
                  </View>
                </View>
              ) : (
                <View style={styles.actions}>
                  {typedAnswerExpected(currentCard) ? (
                    <>
                      <TextField
                        value={typedAnswer}
                        onChangeText={(value) => {
                          setTypedAnswer(value);
                          setTypedResult(null);
                        }}
                        label={t("slice7.typedLabel")}
                        placeholder={t("slice7.typedLabel")}
                        icon="form-textbox"
                      />
                      <AppButton
                        label={t("slice7.typedCheck")}
                        icon="check"
                        variant="tonal"
                        disabled={!typedAnswer.trim()}
                        onPress={() => {
                          const expected = typedAnswerExpected(currentCard);
                          setTypedResult(
                            expected && typedAnswerMatches(typedAnswer, expected)
                              ? "correct"
                              : "tryAgain",
                          );
                        }}
                      />
                      {typedResult ? (
                        <Text
                          style={typedResult === "correct" ? styles.success : styles.warning}
                          accessibilityLiveRegion="polite"
                        >
                          {t(
                            typedResult === "correct"
                              ? "slice7.typedCorrect"
                              : "slice7.typedTryAgain",
                          )}
                        </Text>
                      ) : null}
                    </>
                  ) : null}
                  <AppButton
                    label={t("practice.revealBack")}
                    icon="eye"
                    variant="primary"
                    onPress={() => setSession({ ...session, revealed: true })}
                  />
                </View>
              )}
              <AppButton
                label={t("practice.endReview")}
                icon="close"
                variant="ghost"
                onPress={() => setSession(null)}
              />
            </>
          )}
        </View>
      ) : data.stats.dueFlashcards > 0 ? (
        <AppButton
          label={t("practice.reviewStart", { count: data.stats.dueFlashcards })}
          icon="play"
          variant="primary"
          busy={busy}
          onPress={() => void startReview()}
        />
      ) : data.flashcards.length > 0 ? (
        <Notice tone="success" icon="check-circle" text={t("practice.reviewNoneDue")} />
      ) : null}

      {/* Creation redesign: hero + presets + quick capture +
          minimal manual, centered on current study. */}
      {data.subjects.length === 0 || !studyContext ? (
        <Notice tone="warning" icon="book-open" text={t("practice.needSubjectHint")} />
      ) : (
        <>
          <HeroCard
            area={area}
            icon={
              studyContext.topicName
                ? profileModuleIcon(studyContext.subjectName, studyContext.topicName)
                : profileSubjectIcon({ name: studyContext.subjectName })
            }
            eyebrow={t(
              studyContext.lessonTitle ? "cardCreate.studyingEyebrow" : "cardCreate.goalEyebrow",
            )}
            title={[studyContext.subjectName, studyContext.topicName].filter(Boolean).join(" · ")}
            subtitle={
              studyContext.lessonTitle
                ? t("cardCreate.heroLesson", { lesson: studyContext.lessonTitle })
                : t("cardCreate.heroSubtitle")
            }
            badgeLabel={t("cardCreate.heroCards", {
              count: presets.find((preset) => preset.id === "module")?.count ?? 0,
            })}
            badgeIcon="cards-outline"
            ctaLabel={t("cardCreate.create")}
            onPress={() => {
              const modulePreset = presets.find((preset) => preset.id === "module");
              if (modulePreset) runPreset(modulePreset);
            }}
          />
          {[presets.slice(0, 2), presets.slice(2)]
            .filter((row) => row.length > 0)
            .map((row) => (
              <View key={row.map((preset) => preset.id).join(":")} style={styles.gridRow}>
                {row.map((preset) => (
                  <View
                    key={preset.id}
                    style={row.length === 1 ? { flex: 1, minWidth: 0 } : styles.gridItem}
                  >
                    <FeatureCard
                      area={area}
                      variant="compact"
                      icon={
                        preset.id === "errors"
                          ? "alert-circle-outline"
                          : preset.id === "lesson"
                            ? "play-circle-outline"
                            : studyContext.topicName
                              ? profileModuleIcon(studyContext.subjectName, studyContext.topicName)
                              : profileSubjectIcon({ name: studyContext.subjectName })
                      }
                      title={t(
                        preset.id === "module"
                          ? "cardCreate.presetModule"
                          : preset.id === "errors"
                            ? "cardCreate.presetErrors"
                            : "cardCreate.presetLesson",
                      )}
                      subtitle={
                        preset.id === "errors"
                          ? preset.count > 0
                            ? t("cardCreate.presetErrorsBody", { count: preset.count })
                            : t("cardCreate.presetErrorsNone")
                          : preset.id === "lesson"
                            ? t("cardCreate.presetLessonBody", {
                                lesson: studyContext.lessonTitle ?? "",
                              })
                            : t("cardCreate.presetModuleBody", {
                                subject: studyContext.subjectName,
                                topic: studyContext.topicName ? ` · ${studyContext.topicName}` : "",
                              })
                      }
                      onPress={
                        preset.id === "errors" && preset.count === 0
                          ? undefined
                          : () => runPreset(preset)
                      }
                    />
                  </View>
                ))}
              </View>
            ))}
          {creatingId ? (
            <Card>
              <View style={styles.rowActions}>
                <ActivityIndicator color={theme.colors.primary} size="small" />
                <Text
                  style={[styles.body, { flex: 1, minWidth: 0 }]}
                  accessibilityLiveRegion="polite"
                >
                  {t("cardCreate.preparing")}
                </Text>
              </View>
              <AppButton
                label={t("practice.cancel")}
                icon="close"
                variant="ghost"
                onPress={() => createAbort.current?.abort()}
              />
            </Card>
          ) : null}
          {createError ? (
            <Notice tone="error" icon="alert-circle-outline" text={createError} />
          ) : null}
          {createMessage ? <Notice tone="success" icon="check" text={createMessage} /> : null}

          <Card>
            <SectionHeader title={t("cardCreate.quickTitle")} icon="clipboard-text-outline" />
            <Text style={styles.body}>{t("cardCreate.quickBody")}</Text>
            <TextField
              value={quickText}
              onChangeText={setQuickText}
              placeholder={t("cardCreate.pastePlaceholder")}
              icon="note-text-outline"
              multiline
            />
            <View style={styles.gridRow}>
              <View style={styles.gridItem}>
                <AppButton
                  label={t("cardCreate.fromText")}
                  icon="text-box-outline"
                  variant="primary"
                  compact
                  busy={creatingId === "text"}
                  disabled={!quickText.trim() || creatingId !== null}
                  onPress={() =>
                    void runCreation("text", async (signal) => {
                      const outcome = await createFlashcardsFromText(
                        quickText,
                        studyContext,
                        locale,
                        signal,
                      );
                      if (outcome.savedCount > 0) setQuickText("");
                      return outcome;
                    })
                  }
                />
              </View>
              <View style={styles.gridItem}>
                <AppButton
                  label={t("cardCreate.fromPhoto")}
                  icon="camera-outline"
                  variant="tonal"
                  compact
                  busy={creatingId === PHOTO_CREATION_ID}
                  disabled={creatingId !== null}
                  onPress={() => void pickPhoto(true)}
                />
              </View>
              <View style={styles.gridItem}>
                <AppButton
                  label={t("cardCreate.fromGallery")}
                  icon="image-outline"
                  variant="tonal"
                  compact
                  disabled={creatingId !== null}
                  onPress={() => void pickPhoto(false)}
                />
              </View>
            </View>
          </Card>

          <Card>
            <SectionHeader title={t("cardCreate.manualTitle")} icon="pencil-outline" />
            <Text style={styles.caption}>
              {t("cardCreate.manualHint", {
                subject: subjectName(effectiveSubjectId ?? studyContext.subjectId),
                topic: effectiveTopicId
                  ? ` · ${data.topics.find((topic) => topic.id === effectiveTopicId)?.name ?? ""}`
                  : "",
              })}
            </Text>
            <TextField
              value={front}
              onChangeText={setFront}
              label={t("cardCreate.front")}
              placeholder={t("practice.cardFrontPlaceholder")}
              icon="help-circle-outline"
              multiline
            />
            <TextField
              value={back}
              onChangeText={setBack}
              label={t("cardCreate.back")}
              placeholder={t("practice.cardBackPlaceholder")}
              icon="key-variant"
              multiline
            />
            <AppButton
              label={t(editingId ? "refinement2.saveEdit" : "cardCreate.save")}
              icon={editingId ? "check" : "plus"}
              variant="primary"
              busy={busy}
              disabled={!front.trim() || (!back.trim() && !hasClozeMarks(front))}
              onPress={() => void create()}
            />
            {editingId ? (
              <AppButton
                label={t("practice.cancel")}
                icon="close"
                variant="ghost"
                onPress={() => {
                  setEditingId(null);
                  setFront("");
                  setBack("");
                  setOverrideTouched(false);
                }}
              />
            ) : null}
            <AppButton
              label={t(showMoreOptions ? "cardCreate.hideOptions" : "cardCreate.moreOptions")}
              icon={showMoreOptions ? "chevron-up" : "chevron-down"}
              variant="ghost"
              onPress={() => setShowMoreOptions((value) => !value)}
            />
            {showMoreOptions ? (
              <View style={styles.sections}>
                <ChipRow
                  label={t("practice.subjectLabel")}
                  options={data.subjects.map((subject) => ({
                    value: subject.id,
                    label: subject.name,
                    icon: profileSubjectIcon(subject),
                  }))}
                  selected={effectiveSubjectId}
                  onSelect={(value) => {
                    setSubjectId(value);
                    setTopicId(null);
                    setOverrideTouched(true);
                  }}
                />
                {subjectTopics.length > 0 ? (
                  <ChipRow
                    label={t("practice.topicLabel")}
                    options={[
                      { value: "", label: t("practice.topicNone") },
                      ...subjectTopics.map((topic) => ({
                        value: topic.id,
                        label: topic.name,
                        icon: profileModuleIcon(subjectName(effectiveSubjectId ?? ""), topic.name),
                      })),
                    ]}
                    selected={effectiveTopicId ?? ""}
                    onSelect={(value) => {
                      setSubjectId(effectiveSubjectId);
                      setTopicId(value || null);
                      setOverrideTouched(true);
                    }}
                  />
                ) : null}
                <Text style={styles.caption}>{t("cardCreate.clozeHint")}</Text>
                <Text style={styles.caption}>{t("cardCreate.imageHint")}</Text>
              </View>
            ) : null}
          </Card>
        </>
      )}

      <SectionHeader title={t("cardCreate.yourCards")} icon="cards-outline" />
      {data.tags.length > 0 ? (
        <>
          <AppButton
            label={t("cardCreate.filterByTag")}
            icon="tag-outline"
            variant="ghost"
            onPress={() => setShowTagFilter((value) => !value)}
          />
          {showTagFilter ? (
            <Card>
              <ChipRow
                label={t("refinement2.filterTag")}
                options={[
                  { value: "", label: t("practice.filterAll") },
                  ...data.tags.map((tag) => ({
                    value: tag.id,
                    label: tag.name,
                    icon: "tag-outline" as const,
                  })),
                ]}
                selected={tagFilter ?? ""}
                onSelect={(value) => {
                  setVisibleCount(listWindowSize(isLowEndModeActive()));
                  setTagFilter(value || null);
                }}
              />
            </Card>
          ) : null}
        </>
      ) : null}

      {data.flashcards.length === 0 ? (
        <EmptyState
          icon="cards-outline"
          title={t("practice.flashcardsTitle")}
          body={t("practice.noCards")}
        />
      ) : visibleCards.length === 0 ? (
        <Notice tone="warning" icon="filter-off" text={t("refinement2.emptyFilter.tagId")} />
      ) : (
        <>
          {visibleCards.slice(0, visibleCount).map((card) => (
            <Card key={card.id}>
              <RichText
                text={
                  revealedBacks.has(card.id)
                    ? clozeFilledText(card.front)
                    : (parseCloze(card.front)?.blankedText ?? card.front)
                }
                style={styles.prompt}
              />
              {revealedBacks.has(card.id) ? (
                <RichText text={card.back} style={styles.body} />
              ) : null}
              <View style={styles.rowActions}>
                <Chip
                  icon={revealedBacks.has(card.id) ? "eye-off-outline" : "eye-outline"}
                  label={
                    revealedBacks.has(card.id)
                      ? t("practice.hideAnswerSpoiler")
                      : t("practice.showAnswerSpoiler")
                  }
                  selected={revealedBacks.has(card.id)}
                  onPress={() =>
                    setRevealedBacks((current) => {
                      const next = new Set(current);
                      if (next.has(card.id)) next.delete(card.id);
                      else next.add(card.id);
                      return next;
                    })
                  }
                />
              </View>
              <View style={styles.rowActions}>
                <Chip
                  label={subjectName(card.subjectId)}
                  icon={profileSubjectIcon({ name: subjectName(card.subjectId) })}
                />
                <Chip
                  label={t("practice.cardMeta", {
                    state: t(STATE_KEYS[card.state]),
                    date: new Intl.DateTimeFormat(locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(new Date(card.dueAt)),
                  })}
                  icon="calendar"
                  tone={STATE_TONES[card.state]}
                />
                {card.dueAt <= nowIso ? (
                  <Chip label={t("practice.dueBadge")} icon="clock-alert-outline" tone="warning" />
                ) : null}
                {isDifficultCard(card) ? (
                  <Chip label={t("practice.difficultCard")} icon="alert-circle" tone="error" />
                ) : null}
                <Chip
                  label={t("practice.lapsesMeta", {
                    lapses: card.lapses,
                    ease: card.easeFactor.toFixed(2),
                  })}
                  icon="refresh"
                />
              </View>
              <AppButton
                label={t("cardCreate.moreOptions")}
                icon="dots-horizontal"
                variant="ghost"
                onPress={() => setOverflowId((current) => (current === card.id ? null : card.id))}
              />
              {overflowId === card.id ? (
                <View style={styles.sections}>
                  <TagEditor
                    entityType={FLASHCARD_ENTITY}
                    entityId={card.id}
                    tags={data.tags}
                    tagAssignments={data.tagAssignments}
                    onChanged={onChanged}
                  />
                  <View style={styles.rowActions}>
                    <AppButton
                      label={t("refinement2.edit")}
                      icon="pencil-outline"
                      variant="tonal"
                      onPress={() => startEdit(card)}
                    />
                    <AppButton
                      label={t("practice.delete")}
                      icon="trash-can-outline"
                      variant="danger"
                      onPress={() =>
                        confirmDestructive({
                          title: t("practice.delete"),
                          message: card.front,
                          cancelLabel: t("practice.cancel"),
                          confirmLabel: t("practice.delete"),
                          onConfirm: () => void run(() => deleteFlashcard(card.id)),
                        })
                      }
                    />
                  </View>
                </View>
              ) : null}
            </Card>
          ))}
          {visibleCards.length > visibleCount ? (
            <AppButton
              label={[
                t("ui.showMore"),
                t("ui.showingCount", {
                  shown: Math.min(visibleCount, visibleCards.length),
                  total: visibleCards.length,
                }),
              ].join(" · ")}
              icon="chevron-down"
              variant="tonal"
              onPress={() =>
                setVisibleCount((count) => count + listWindowSize(isLowEndModeActive()))
              }
            />
          ) : null}
        </>
      )}
      {/* R2.15 match game + FSRS settings demoted below creation. */}
      <MatchGame flashcards={data.flashcards} subjects={data.subjects} onChanged={onChanged} />
      <FsrsSettingsCard />
    </View>
  );
}
