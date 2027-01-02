/**
 * Flashcards section, sketch A "Revisar primeiro" (Gabriel,
 * 2026-12-28): one review hero (real due count split by subject,
 * one tap into the same session), creation as a 2x2 one-tap grid
 * (module / errors / current lesson presets, keyless AI
 * automatic, plus "+ Outro jeito"), and wide rows for the match
 * game and card management. Quick capture + manual form live in
 * a GlassSheet (edit opens the same sheet prefilled); FSRS
 * settings live behind "Ajustes da revisão". Scheduling/session
 * logic unchanged; backs stay hidden until reveal.
 *
 * Pilot P5 review motion: the compact card sits on a visible
 * pile, tapping it flies the measured card to center (~450ms,
 * focus veil, island dematerializing), the attempt pause keeps
 * the answer out of the tree, "Virar cartão" is intentional
 * (true perspective flip ~450ms inline and expanded), grades
 * cascade in with intervals, the graded card exits with a
 * slight rotation and the next is born from the pile front
 * only. Reduced motion is a pure crossfade throughout.
 */
import { useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Easing, Pressable, ScrollView, StyleSheet, View } from "react-native";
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
import { GlassSheet } from "../glass-sheet";
import { HeroCard } from "../hero-card";
import { cleanLessonTitle, dueSplitBySubject } from "./flashcards-home-logic";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { EntranceCascadeProvider, useReducedMotion } from "../../motion";
import type { CarouselOriginRect } from "./carousel-motion-logic";
import { gradeThrowDirection } from "./card-stack-logic";
import { resolveFlashcardP5Motion } from "./flashcard-p5-motion-logic";
import { P5CompactStack, P5GradeCascadeItem, P5InlineCard } from "./flashcard-p5-motion";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import { useUiStore } from "../../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AccordionReveal } from "../accordion";
import { AppButton, type ButtonVariant } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EMPTY_STATE_ART, EmptyState } from "../empty-state";
import { Icon, type IconName } from "../icon";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { InlineLoading } from "../skeleton";
import { richTextPlain } from "../../services/rich-text-logic";
import { SectionHeader } from "../section-header";
import {
  ChipRow,
  Notice,
  NoticeSlot,
  TextField,
  confirmDestructive,
  useLearningStyles,
} from "./shared";
import { SectionFlashList } from "../section-flash-list";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const FLASHCARD_ENTITY = "flashcard" as const;
const PLUS_ICON = "plus-circle-outline" as const;
const PUZZLE_ICON = "puzzle-outline" as const;
const OTHER_WAY_KEY = "other-way";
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

const EMPTY_TAGS: PracticeData["tags"] = [];
const EMPTY_TAG_ASSIGNMENTS: PracticeData["tagAssignments"] = [];

interface FlashcardRowProps {
  card: Flashcard;
  revealed: boolean;
  overflow: boolean;
  subjectLabel: string;
  /** Pre-formatted due date (one cached Intl formatter per locale). */
  dueLabel: string;
  isDue: boolean;
  tags: PracticeData["tags"];
  tagAssignments: PracticeData["tagAssignments"];
  onToggleReveal: (id: string) => void;
  onToggleOverflow: (id: string) => void;
  onEdit: (card: Flashcard) => void;
  onDelete: (card: Flashcard) => void;
  onChanged: () => void;
}

/**
 * One deck row, memoized with primitive/stable props. Before this,
 * the row was an inline closure in the section body and FlashList
 * got a fresh extraData object (containing all of PracticeData) on
 * every render — so every keystroke in the creation form, every
 * busy/session flip and every grade re-rendered every visible row
 * (RichText parse + 5-7 chips/icons + a new Intl.DateTimeFormat
 * each). That was the absurd lag. Now unrelated state changes skip
 * rows entirely; only the row whose revealed/overflow/card changed
 * re-renders. Entrance cascade is suppressed inside rows: recycled
 * cells mounting mid-scroll must appear settled, not fade/rise
 * with stagger delay while the finger is moving.
 */
const FlashcardRow = memo(function FlashcardRow({
  card,
  revealed,
  overflow,
  subjectLabel,
  dueLabel,
  isDue,
  tags,
  tagAssignments,
  onToggleReveal,
  onToggleOverflow,
  onEdit,
  onDelete,
  onChanged,
}: FlashcardRowProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const frontText = useMemo(
    () =>
      revealed ? clozeFilledText(card.front) : (parseCloze(card.front)?.blankedText ?? card.front),
    [card.front, revealed],
  );
  const subjectIcon = useMemo(() => profileSubjectIcon({ name: subjectLabel }), [subjectLabel]);
  return (
    <EntranceCascadeProvider suppressed>
      <Card>
        <RichText text={frontText} style={styles.prompt} />
        {revealed ? <RichText key={card.id} text={card.back} style={styles.body} /> : null}
        <View style={styles.rowActions}>
          <Chip
            icon={revealed ? "eye-off-outline" : "eye-outline"}
            label={revealed ? t("practice.hideAnswerSpoiler") : t("practice.showAnswerSpoiler")}
            selected={revealed}
            onPress={() => onToggleReveal(card.id)}
          />
        </View>
        <View style={styles.rowActions}>
          <Chip label={subjectLabel} icon={subjectIcon} />
          <Chip
            label={t("practice.cardMeta", { state: t(STATE_KEYS[card.state]), date: dueLabel })}
            icon="calendar"
            tone={STATE_TONES[card.state]}
          />
          {isDue ? (
            <Chip label={t("practice.dueBadge")} icon="clock-alert-outline" tone="warning" />
          ) : null}
          {isDifficultCard(card) ? (
            <Chip label={t("practice.difficultCard")} icon="alert-circle" tone="error" />
          ) : null}
        </View>
        <AppButton
          label={t("cardCreate.moreOptions")}
          icon="dots-horizontal"
          variant="ghost"
          onPress={() => onToggleOverflow(card.id)}
        />
        {overflow ? (
          <View style={styles.sections}>
            <TagEditor
              entityType={FLASHCARD_ENTITY}
              entityId={card.id}
              tags={tags}
              tagAssignments={tagAssignments}
              onChanged={onChanged}
            />
            <View style={styles.rowActions}>
              <AppButton
                label={t("refinement2.edit")}
                icon="pencil-outline"
                variant="tonal"
                onPress={() => onEdit(card)}
              />
              <AppButton
                label={t("practice.delete")}
                icon="trash-can-outline"
                variant="danger"
                onPress={() => onDelete(card)}
              />
            </View>
          </View>
        ) : null}
      </Card>
    </EntranceCascadeProvider>
  );
});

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
  /** Buscar C+ deep link: open the deck focused on this card
   * (front only; the back stays behind the spoiler tap). */
  initialCardId?: string | null | undefined;
}

export function FlashcardsSection({
  data,
  run,
  onChanged,
  reviewSignal = 0,
  autoResume = false,
  autoStartReview = false,
  initialSubjectId = null,
  initialCardId = null,
}: FlashcardsSectionProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Pilot P5 review motion decisions for this surface.
  const p5 = useMemo(
    () => resolveFlashcardP5Motion(theme.id, { reducedMotion, lowEnd }),
    [lowEnd, reducedMotion, theme.id],
  );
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
  // P5: measured compact-card rect the expansion flies from.
  const [expandedOrigin, setExpandedOrigin] = useState<CarouselOriginRect | null>(null);
  const previewRef = useRef<{ measureInWindow?: unknown } | null>(null);
  // P5 graded exit (inline): slight rotation + fade, then the
  // next card is born from the pile. Guarded against double
  // taps and against the session ending mid-exit.
  const exitProgress = useRef(new Animated.Value(0)).current;
  const [exitDirection, setExitDirection] = useState<-1 | 1>(1);
  const exitingRef = useRef(false);
  const sessionTokenRef = useRef(0);
  // Card backs stay hidden in the list until explicitly revealed.
  const [revealedBacks, setRevealedBacks] = useState<ReadonlySet<string>>(new Set());
  // Slice 7 typed-answer check (cloze / short backs), never revealing.
  const [typedAnswer, setTypedAnswer] = useState("");
  const [typedResult, setTypedResult] = useState<"correct" | "tryAgain" | null>(null);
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
  // Sketch A shell: home (hero + grid + wide rows), manage list,
  // or match game — one panel at a time, session above all.
  const [panel, setPanel] = useState<"home" | "cards" | "game">("home");
  // Buscar C+: card opened from search, shown alone in the deck
  // until "Ver todos os cartões" clears the focus.
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  const focusedInitialRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialCardId || focusedInitialRef.current === initialCardId) return;
    if (!data.flashcards.some((card) => card.id === initialCardId)) return;
    focusedInitialRef.current = initialCardId;
    setFocusedCardId(initialCardId);
    setPanel("cards");
  }, [initialCardId, data.flashcards]);
  const [createSheet, setCreateSheet] = useState(false);
  const [settingsSheet, setSettingsSheet] = useState(false);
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
  const subjectNames = useMemo(
    () => new Map(data.subjects.map((subject) => [subject.id, subject.name])),
    [data.subjects],
  );
  const subjectName = useCallback((id: string) => subjectNames.get(id) ?? id, [subjectNames]);
  // One cached formatter instead of a new Intl.DateTimeFormat per
  // row per render (notoriously expensive on Hermes/Android).
  const dueFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }),
    [locale],
  );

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
        setCreateSheet(false);
        setCreateMessage(t("cardCreate.created", { count: 1 }));
      }
    } finally {
      setBusy(false);
    }
  };

  const finishCreation = (savedCount: number) => {
    setCreateSheet(false);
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

  const startEdit = useCallback(
    (card: Flashcard) => {
      setEditingId(card.id);
      setSubjectId(card.subjectId);
      setTopicId(card.topicId);
      setOverrideTouched(false);
      setOverflowId(null);
      setFront(card.front);
      setBack(card.back);
      // Edit opens the creation sheet prefilled — no scrolling
      // back up to a form (sketch A).
      setCreateSheet(true);
    },
    [setBack, setEditingId, setFront, setSubjectId, setTopicId],
  );

  const toggleReveal = useCallback((id: string) => {
    setRevealedBacks((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleOverflow = useCallback((id: string) => {
    setOverflowId((current) => (current === id ? null : id));
  }, []);
  const deleteCard = useCallback(
    (card: Flashcard) => {
      confirmDestructive({
        title: t("practice.delete"),
        message: richTextPlain(card.front) || card.front,
        cancelLabel: t("practice.cancel"),
        confirmLabel: t("practice.delete"),
        onConfirm: () => void run(() => deleteFlashcard(card.id)),
      });
    },
    [run, t],
  );

  const visibleCards = useMemo(() => {
    if (focusedCardId) {
      return data.flashcards.filter((card) => card.id === focusedCardId);
    }
    return tagFilter
      ? data.flashcards.filter((card) =>
          taggedEntityIds(data.tagAssignments, "flashcard", tagFilter).has(card.id),
        )
      : data.flashcards;
  }, [data.flashcards, data.tagAssignments, tagFilter, focusedCardId]);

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

  const grade = async (value: FlashcardGrade): Promise<boolean> => {
    if (!session) return false;
    const card = session.queue[session.index];
    if (!card) return false;
    const token = sessionTokenRef.current;
    setBusy(true);
    try {
      const { flashcard } = await gradeFlashcard(card.id, value);
      if (sessionTokenRef.current !== token) {
        // The session ended while the grade recorded: the grade
        // is saved, but resurrecting the ended session (or its
        // peak-end) would undo the user's explicit exit.
        onChanged();
        return true;
      }
      const queue = value === "again" ? [...session.queue, flashcard] : session.queue;
      const nextIndex = session.index + 1;
      setTypedAnswer("");
      setTypedResult(null);
      const done = nextIndex >= queue.length;
      setSession({
        queue,
        index: nextIndex,
        revealed: false,
        done,
        grades: { ...session.grades, [value]: session.grades[value] + 1 },
      });
      // Perf: NO full PracticeData reload per grade. onChanged()
      // re-ran loadPracticeData (13 queries: every question,
      // attempt, flashcard, exam, tag…) plus a full section
      // re-render in the middle of the throw/settle — the freeze
      // after each card. The session queue already carries the
      // graded card; the deck/stats refresh once when the session
      // finishes or ends (same deferral the Home carousel uses).
      if (done) onChanged();
      return true;
    } catch {
      Alert.alert(t("practice.errorGeneric"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /**
   * P5 inline graded exit: the card leaves with a slight
   * rotation (direction by grade, as in the expanded pile)
   * while the grade records after it; the next card then mounts
   * front-only and is born from the pile. Reduced motion fades
   * only. Abuse-safe: one exit at a time, and ending the
   * session mid-exit cancels the pending grade instead of
   * resurrecting the session. A failed grade returns the card.
   */
  const gradeWithExit = async (value: FlashcardGrade) => {
    if (exitingRef.current || busy || expanded) return;
    exitingRef.current = true;
    const token = sessionTokenRef.current;
    setExitDirection(gradeThrowDirection(value));
    setBusy(true);
    exitProgress.setValue(0);
    await new Promise<void>((resolve) => {
      Animated.timing(exitProgress, {
        toValue: 1,
        duration: p5.exitMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => resolve());
    });
    if (sessionTokenRef.current !== token) {
      exitProgress.setValue(0);
      exitingRef.current = false;
      setBusy(false);
      return;
    }
    const recorded = await grade(value);
    if (recorded) {
      exitProgress.setValue(0);
    } else {
      await new Promise<void>((resolve) => {
        Animated.timing(exitProgress, {
          toValue: 0,
          duration: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start(() => resolve());
      });
    }
    exitingRef.current = false;
    setBusy(false);
  };

  /** Measure the compact card for the P5 expansion flight. */
  const measurePreview = useCallback((): Promise<CarouselOriginRect | null> => {
    const node = previewRef.current;
    if (!node || typeof node.measureInWindow !== "function") return Promise.resolve(null);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (rect: CarouselOriginRect | null) => {
        if (settled) return;
        settled = true;
        resolve(rect);
      };
      const timer = setTimeout(() => finish(null), 120);
      try {
        (
          node.measureInWindow as (cb: (x: number, y: number, w: number, h: number) => void) => void
        )((x, y, width, height) => {
          clearTimeout(timer);
          finish({ x, y, width, height });
        });
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
  }, []);

  /** Tap compact card: fly it to center (P5), origin measured. */
  const openExpanded = useCallback(() => {
    if (exitingRef.current) return;
    void measurePreview().then((rect) => {
      setExpandedOrigin(rect);
      setExpanded(true);
    });
  }, [measurePreview]);

  const gradeLabel = useCallback(
    (card: Flashcard, value: FlashcardGrade): string => {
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
        interval: t(
          label.kind === "minutes" ? "practice.intervalMinutes" : "practice.intervalDays",
          { count: label.count },
        ),
      });
    },
    [scheduling, t],
  );

  // Ending a session with grades recorded refreshes deck/stats
  // once (the per-grade reload was deferred — see grade()).
  const endReview = useCallback(() => {
    sessionTokenRef.current += 1;
    setSession((previous) => {
      const graded = previous
        ? previous.grades.again + previous.grades.hard + previous.grades.good + previous.grades.easy
        : 0;
      if (graded > 0 && !previous?.done) {
        // Deferred out of the state updater.
        queueMicrotask(onChanged);
      }
      return null;
    });
  }, [onChanged]);

  // Stable ExpandedFlashcard props so the memoized modal does not
  // re-render (3 gradient surfaces + RichText) on every section
  // render behind it.
  const gradeRef = useRef(grade);
  gradeRef.current = grade;
  const closeExpanded = useCallback(() => setExpanded(false), []);
  const expandedSubjectName = useCallback(
    (card: Flashcard) => subjectName(card.subjectId),
    [subjectName],
  );
  const expandedPositionChange = useCallback((index: number, revealed: boolean) => {
    setSession((previous) =>
      previous && (previous.index !== index || previous.revealed !== revealed)
        ? { ...previous, index, revealed, done: false }
        : previous,
    );
  }, []);
  const expandedGrade = useCallback(async (_card: Flashcard, value: FlashcardGrade) => {
    // grade() reports failure as `false` (it already alerted);
    // the expanded pile only returns the card onto the stack
    // when onGrade rejects — swallowing the false here threw
    // the ungraded card away and advanced the session past it.
    const recorded = await gradeRef.current(value);
    if (!recorded) throw new Error("flashcard-grade-not-recorded");
  }, []);

  // Android back ends the review session first (same as the
  // end-review button; position stays resumable), then cancels an
  // in-progress card edit, before the section itself pops.
  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      endReview();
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
      setCreateSheet(false);
      return true;
    },
    { enabled: editingId !== null },
  );
  // Sketch A panels unwind one level: manage/game back to home
  // before the section itself pops.
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setPanel("home");
      return true;
    },
    { enabled: panel !== "home" && session === null },
  );

  const currentCard = session && !session.done ? session.queue[session.index] : null;
  const area = theme.areas.practice;
  const local = useMemo(
    () =>
      StyleSheet.create({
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
      }),
    [area, theme, typography],
  );

  // "Your cards" are the virtualized rows (FlashList): the whole
  // deck scrolls with only the visible window mounted. Review/
  // creation above is the list header, match game + FSRS settings
  // are the footer. Rows are memoized (FlashcardRow) and
  // renderItem/extraData only change when row-relevant state
  // changes — typing/busy/session flips no longer re-render the
  // visible deck. Backs stay hidden until the per-card reveal
  // (id-keyed state, recycling safe).
  const renderCardRow = useCallback(
    (card: Flashcard) => (
      <FlashcardRow
        card={card}
        revealed={revealedBacks.has(card.id)}
        overflow={overflowId === card.id}
        subjectLabel={subjectName(card.subjectId)}
        dueLabel={dueFormatter.format(new Date(card.dueAt))}
        isDue={card.dueAt <= new Date().toISOString()}
        tags={overflowId === card.id ? data.tags : EMPTY_TAGS}
        tagAssignments={overflowId === card.id ? data.tagAssignments : EMPTY_TAG_ASSIGNMENTS}
        onToggleReveal={toggleReveal}
        onToggleOverflow={toggleOverflow}
        onEdit={startEdit}
        onDelete={deleteCard}
        onChanged={onChanged}
      />
    ),
    [
      data.tagAssignments,
      data.tags,
      deleteCard,
      dueFormatter,
      onChanged,
      overflowId,
      revealedBacks,
      startEdit,
      subjectName,
      toggleOverflow,
      toggleReveal,
    ],
  );
  const cardKeyExtractor = useCallback((card: Flashcard) => card.id, []);
  const listExtraData = useMemo(() => ({ revealedBacks, overflowId }), [overflowId, revealedBacks]);
  // Sketch A hero data: real due split by subject + cleaned
  // lesson title for display (original still feeds generation).
  const dueSplit = useMemo(
    () => dueSplitBySubject(data.flashcards, new Date().toISOString()),
    [data.flashcards],
  );
  const cleanedLessonTitle = studyContext?.lessonTitle
    ? cleanLessonTitle(studyContext.lessonTitle)
    : null;
  const dueSplitLabel = [
    ...dueSplit.top.map((entry) => `${subjectName(entry.subjectId)} ${entry.count}`),
    ...(dueSplit.restCount > 0
      ? [t("cardCreate.dueSplitRest", { count: dueSplit.restCount })]
      : []),
  ].join(" · ");
  const backRow = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
      <Pressable
        onPress={() => setPanel("home")}
        accessibilityRole="button"
        accessibilityLabel={t("cardCreate.backToFlashcards")}
        style={{
          width: 48,
          height: 48,
          borderRadius: 999,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.surfaceContainerHighest,
        }}
      >
        <Icon name="arrow-left" size={22} color={theme.colors.onSurface} />
      </Pressable>
      <Text style={styles.heading}>
        {t(panel === "game" ? "cardCreate.matchGame" : "cardCreate.yourCards")}
      </Text>
    </View>
  );
  const createNotices = (
    <NoticeSlot reserved={false}>
      {createError ? <Notice tone="error" icon="alert-circle-outline" text={createError} /> : null}
      {createMessage ? <Notice tone="success" icon="check" text={createMessage} /> : null}
    </NoticeSlot>
  );
  return (
    <>
      <SectionFlashList
        data={panel === "cards" && !session ? visibleCards : []}
        keyExtractor={cardKeyExtractor}
        renderItem={renderCardRow}
        extraData={listExtraData}
        header={
          <View style={styles.sections}>
            {session ? (
              <View style={styles.sections}>
                <SectionHeader title={t("practice.reviewTitle")} icon="cards-outline" />
                <ExpandedFlashcard
                  // Hoisted above the done conditional: grading
                  // the last card flips the session to done while
                  // the throw is still flying, and the modal must
                  // survive its exit and close instead of
                  // vanishing mid-throw (onClose clears expanded).
                  visible={expanded && (Boolean(currentCard) || session.done)}
                  cards={session.queue}
                  initialIndex={session.index}
                  initialRevealed={session.revealed}
                  subjectName={expandedSubjectName}
                  onClose={closeExpanded}
                  onPositionChange={expandedPositionChange}
                  onGrade={expandedGrade}
                  gradeLabel={gradeLabel}
                  busy={busy}
                  reviewMotion
                  originRect={expandedOrigin}
                  onMeasureOriginRect={measurePreview}
                />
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
                    {/* P5: visible pile, next card born from it
                        front-only, intentional flip (back node
                        exists only past profile). Tap expands the
                        measured card to center. */}
                    <P5CompactStack
                      remainingAfterTop={session.queue.length - session.index - 1}
                      lowEnd={lowEnd}
                    >
                      <Animated.View
                        style={{
                          opacity: exitProgress.interpolate({
                            inputRange: [0, 1],
                            outputRange: [1, 0],
                          }),
                          transform: [
                            {
                              translateX: exitProgress.interpolate({
                                inputRange: [0, 1],
                                outputRange: [0, reducedMotion ? 0 : exitDirection * 56],
                              }),
                            },
                            {
                              rotate: exitProgress.interpolate({
                                inputRange: [0, 1],
                                outputRange: ["0deg", `${exitDirection * p5.exitRotationDeg}deg`],
                              }),
                            },
                          ],
                        }}
                      >
                        <P5InlineCard
                          // Occurrence, not just id: "De novo"
                          // re-queues the same card, and keying by
                          // id alone flipped it back to the front
                          // with the answer still mounted/visible
                          // for the new attempt.
                          key={[session.index, currentCard.id].join("-")}
                          revealed={session.revealed}
                          motion={p5}
                          front={
                            <Pressable
                              ref={(node) => {
                                previewRef.current = node;
                              }}
                              testID="flashcard-preview"
                              onPress={openExpanded}
                              accessibilityRole="button"
                              // TalkBack hears the question (cloze
                              // blanked — never the answer) plus
                              // the expand action, not just "expand".
                              accessibilityLabel={[
                                richTextPlain(
                                  parseCloze(currentCard.front)?.blankedText ?? currentCard.front,
                                ),
                                t("declutter.flashcardExpand"),
                              ].join(". ")}
                            >
                              <Card>
                                <RichText
                                  text={
                                    parseCloze(currentCard.front)?.blankedText ?? currentCard.front
                                  }
                                  style={local.cardFront}
                                  accessibilityRole="header"
                                />
                                <Text style={styles.caption}>
                                  {t("declutter.flashcardAttemptHint")}
                                </Text>
                              </Card>
                            </Pressable>
                          }
                          back={
                            <Pressable
                              ref={(node) => {
                                previewRef.current = node;
                              }}
                              testID="flashcard-preview"
                              onPress={openExpanded}
                              accessibilityRole="button"
                              accessibilityLabel={[
                                richTextPlain(clozeFilledText(currentCard.front)),
                                richTextPlain(currentCard.back),
                                t("declutter.flashcardExpand"),
                              ].join(". ")}
                            >
                              <Card>
                                <RichText
                                  text={clozeFilledText(currentCard.front)}
                                  style={local.cardFront}
                                  accessibilityRole="header"
                                />
                                <View accessibilityLiveRegion="polite">
                                  <View style={local.areaDivider} />
                                  <RichText text={currentCard.back} style={local.cardBack} />
                                </View>
                              </Card>
                            </Pressable>
                          }
                        />
                      </Animated.View>
                    </P5CompactStack>
                    {session.revealed ? (
                      <View style={styles.actions}>
                        {[GRADES.slice(0, 2), GRADES.slice(2)].map((row, rowIndex) => (
                          <View key={rowIndex} style={styles.gridRow}>
                            {row.map((value, columnIndex) => (
                              <P5GradeCascadeItem
                                key={[session.index, currentCard.id, value].join("-")}
                                index={rowIndex * 2 + columnIndex}
                                motion={p5}
                                baseDelayMs={p5.flipCrossfade ? 0 : 320}
                                style={styles.gridItem}
                              >
                                <AppButton
                                  label={gradeLabel(currentCard, value)}
                                  icon={GRADE_ICONS[value]}
                                  variant={GRADE_VARIANTS[value]}
                                  compact
                                  busy={busy}
                                  onPress={() => void gradeWithExit(value)}
                                />
                              </P5GradeCascadeItem>
                            ))}
                          </View>
                        ))}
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
                        {/* P5: intentional flip — the answer
                            appears only after this deliberate tap. */}
                        <AppButton
                          testID="flashcard-flip-inline"
                          label={t("declutter.flashcardFlip")}
                          icon="swap-horizontal"
                          variant="primary"
                          onPress={() => setSession({ ...session, revealed: true })}
                        />
                      </View>
                    )}
                    <AppButton
                      label={t("practice.endReview")}
                      icon="close"
                      variant="ghost"
                      onPress={endReview}
                    />
                  </>
                )}
              </View>
            ) : panel === "cards" ? (
              <View style={styles.sections}>
                {backRow}
                <SectionHeader title={t("cardCreate.yourCards")} icon="cards-outline" />
                {focusedCardId ? (
                  <View style={styles.rowActions}>
                    <Chip label={t("cardCreate.focusedFromSearch")} icon="magnify" tone="primary" />
                    <AppButton
                      label={t("cardCreate.showAllCards")}
                      icon="cards-outline"
                      variant="tonal"
                      compact
                      onPress={() => setFocusedCardId(null)}
                    />
                  </View>
                ) : null}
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
                  <Notice
                    tone="warning"
                    icon="filter-off"
                    text={t("refinement2.emptyFilter.tagId")}
                    origin="static"
                  />
                ) : null}
              </View>
            ) : panel === "game" ? (
              <View style={styles.sections}>
                {backRow}
                <MatchGame
                  flashcards={data.flashcards}
                  subjects={data.subjects}
                  onChanged={onChanged}
                />
              </View>
            ) : (
              <View style={styles.sections}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: theme.spacing.sm,
                  }}
                >
                  <Text style={styles.caption}>
                    {data.flashcards.length > 0
                      ? t("cardCreate.totalCards", { count: data.flashcards.length })
                      : ""}
                  </Text>
                  <Pressable
                    onPress={() => setSettingsSheet(true)}
                    accessibilityRole="button"
                    accessibilityLabel={t("cardCreate.reviewSettings")}
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 999,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: theme.colors.surfaceContainerHighest,
                    }}
                  >
                    <Icon name="tune" size={22} color={theme.colors.onSurface} />
                  </Pressable>
                </View>

                {data.stats.dueFlashcards > 0 ? (
                  <HeroCard
                    area={area}
                    icon="cards"
                    eyebrow={t("cardCreate.reviewEyebrow")}
                    title={
                      data.stats.dueFlashcards === 1
                        ? t("cardCreate.dueCardOne")
                        : t("cardCreate.dueCards", { count: data.stats.dueFlashcards })
                    }
                    subtitle={dueSplitLabel || undefined}
                    ctaLabel={t("cardCreate.reviewNow")}
                    onPress={() => void startReview()}
                  />
                ) : data.flashcards.length > 0 ? (
                  <EmptyState
                    illustration={EMPTY_STATE_ART.flashcards}
                    title={t("emptyStates.flashcardsTitle")}
                    body={t("emptyStates.flashcardsBody")}
                    actionLabel={t("emptyStates.practiceDailyAction")}
                    actionIcon="play"
                    onAction={() =>
                      router.navigate({
                        pathname: "/practice",
                        params: { section: "daily", nonce: String(Date.now()) },
                      })
                    }
                  />
                ) : studyContext ? (
                  <HeroCard
                    area={area}
                    icon="cards-outline"
                    eyebrow={t(
                      studyContext.lessonTitle
                        ? "cardCreate.studyingEyebrow"
                        : "cardCreate.goalEyebrow",
                    )}
                    title={t("cardCreate.firstCardsTitle")}
                    subtitle={
                      cleanedLessonTitle
                        ? t("cardCreate.heroLesson", { lesson: cleanedLessonTitle })
                        : t("cardCreate.firstCardsBody")
                    }
                    ctaLabel={t("cardCreate.create")}
                    onPress={() => {
                      const modulePreset = presets.find((preset) => preset.id === "module");
                      if (modulePreset) runPreset(modulePreset);
                    }}
                  />
                ) : null}

                {data.subjects.length === 0 || !studyContext ? (
                  <Notice
                    tone="warning"
                    icon="book-open"
                    text={t("practice.needSubjectHint")}
                    origin="static"
                  />
                ) : (
                  <>
                    <SectionHeader title={t("cardCreate.createGridTitle")} icon={PLUS_ICON} />
                    {[presets.slice(0, 2), [...presets.slice(2), null]]
                      .filter((row) => row.length > 0)
                      .map((row, rowIndex) => (
                        <View key={rowIndex} style={styles.gridRow}>
                          {row.map((preset) =>
                            preset ? (
                              <View key={preset.id} style={styles.gridItem}>
                                <FeatureCard
                                  area={area}
                                  variant="compact"
                                  icon={
                                    preset.id === "errors"
                                      ? "alert-circle-outline"
                                      : preset.id === "lesson"
                                        ? "play-circle-outline"
                                        : studyContext.topicName
                                          ? profileModuleIcon(
                                              studyContext.subjectName,
                                              studyContext.topicName,
                                            )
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
                                        ? (cleanedLessonTitle ?? "")
                                        : t("cardCreate.presetModuleBody", {
                                            subject: studyContext.subjectName,
                                            topic: studyContext.topicName
                                              ? ` · ${studyContext.topicName}`
                                              : "",
                                          })
                                  }
                                  onPress={
                                    preset.id === "errors" && preset.count === 0
                                      ? undefined
                                      : () => runPreset(preset)
                                  }
                                />
                              </View>
                            ) : (
                              <View key={OTHER_WAY_KEY} style={styles.gridItem}>
                                <FeatureCard
                                  area={area}
                                  variant="compact"
                                  icon={PLUS_ICON}
                                  title={t("cardCreate.otherWay")}
                                  subtitle={t("cardCreate.otherWayBody")}
                                  onPress={() => setCreateSheet(true)}
                                />
                              </View>
                            ),
                          )}
                        </View>
                      ))}
                    {creatingId ? (
                      <Card>
                        <InlineLoading label={t("cardCreate.preparing")} />
                        <AppButton
                          label={t("practice.cancel")}
                          icon="close"
                          variant="ghost"
                          onPress={() => createAbort.current?.abort()}
                        />
                      </Card>
                    ) : null}
                    {createSheet ? null : createNotices}
                  </>
                )}

                {data.flashcards.length > 0 ? (
                  <>
                    <FeatureCard
                      area={area}
                      variant="row"
                      icon={PUZZLE_ICON}
                      title={t("cardCreate.matchGame")}
                      subtitle={t("cardCreate.matchGameBody")}
                      onPress={() => setPanel("game")}
                    />
                    <FeatureCard
                      area={area}
                      variant="row"
                      icon="cards-outline"
                      title={t("cardCreate.yourCards")}
                      subtitle={t("cardCreate.yourCardsBody", {
                        count: data.flashcards.length,
                      })}
                      onPress={() => setPanel("cards")}
                    />
                  </>
                ) : null}
              </View>
            )}
          </View>
        }
      />
      <GlassSheet
        visible={createSheet && studyContext !== null}
        onClose={() => setCreateSheet(false)}
        closeLabel={t("cardCreate.otherWay")}
      >
        <ScrollView nestedScrollEnabled>
          {studyContext ? (
            <View style={styles.sections}>
              {createNotices}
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
                      setCreateSheet(false);
                    }}
                  />
                ) : null}
                <AppButton
                  label={t(showMoreOptions ? "cardCreate.hideOptions" : "cardCreate.moreOptions")}
                  icon="chevron-down"
                  expanded={showMoreOptions}
                  variant="ghost"
                  onPress={() => setShowMoreOptions((value) => !value)}
                />
                <AccordionReveal expanded={showMoreOptions} spacing={theme.spacing.sm}>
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
                            icon: profileModuleIcon(
                              subjectName(effectiveSubjectId ?? ""),
                              topic.name,
                            ),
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
                </AccordionReveal>
              </Card>
            </View>
          ) : null}
        </ScrollView>
      </GlassSheet>
      <GlassSheet
        visible={settingsSheet}
        onClose={() => setSettingsSheet(false)}
        closeLabel={t("cardCreate.reviewSettings")}
      >
        <ScrollView nestedScrollEnabled>
          <FsrsSettingsCard />
        </ScrollView>
      </GlassSheet>
    </>
  );
}
