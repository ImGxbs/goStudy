/**
 * Ouvir revisão A · Player pronto (Gabriel chose A, 2026-12-29),
 * replacing the stacked same-weight buttons + wall of text:
 *  1. Single title (the Screen shell already says "Ouvir
 *     revisão"); offline is one discreet line, not a permanent
 *     notice.
 *  2. Vivid hero = now playing: item X of Y, kind + subject,
 *     short prompt-side preview (never the answer), queue
 *     progress and the real composition + "~X min" estimate.
 *  3. Player transport with large targets: previous, giant
 *     gradient play/pause, next, repeat item. Chips: voice speed
 *     (the persisted read-aloud rate, cycled here), Só erros,
 *     Embaralhar (current item stays first).
 *  4. "Depois na fila": next items by kind + subject only —
 *     never a spoiler; tap jumps and plays from there.
 *  5. Pinned bar above the island (focus-owned, pathname
 *     /practice): waiting on a card/error it becomes Revelar
 *     ("pense na resposta · só revela no seu toque"); playing a
 *     summary it carries pause + speed; idle at a saved place it
 *     offers continue; finished it offers listen again.
 *  6. Errors speak in two parts (question → think → correction
 *     only on Revelar) and leave the queue once answered right
 *     later (composeListenQueue). Stopping/leaving keeps the
 *     place (device-local pointer); heard items are counted,
 *     never rescheduled by listening.
 *  7. Empty = doors (practice 5, summary, flashcard, questions,
 *     Anki), loading = skeleton, never blank.
 * Offline/keyless device voice, school-form math, island and
 * Responder untouched; glass only on the floating bar.
 */
import * as Speech from "expo-speech";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";

import { nowIso } from "@study-platform/core";

import { composeListenQueue, type ListenItem } from "../../product/slice7-logic";
import {
  loadListenProgressRaw,
  loadSlice7Data,
  saveListenProgressRaw,
  type Slice7Data,
} from "../../product/slice7-service";
import {
  chunkSpokenText,
  nextReadAloudRate,
  spokenText,
} from "../../refinement/refinement2c-logic";
import { loadReadAloudRate, saveReadAloudRate } from "../../refinement/refinement2c-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { Card } from "../card";
import { Chip } from "../chip";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";
import { Notice, useLearningStyles } from "../learning/shared";
import { SafeLinearGradient as LinearGradient } from "../safe-linear-gradient";
import { InlineLoading } from "../skeleton";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  errorsOnlyQueue,
  estimatedListenMinutes,
  heroPreviewText,
  itemWaitsReveal,
  listenBarKind,
  listenComposition,
  markHeard,
  nextUpItems,
  parseListenProgress,
  resumeIndex,
  serializeListenProgress,
  shuffleQueueKeepingCurrent,
  type ListenPhase,
  type ListenProgress,
} from "./listen-logic";

const HERO_TEST_ID = "listen-hero";
const PLAY_TEST_ID = "listen-play";
const PREVIOUS_TEST_ID = "listen-previous";
const NEXT_TEST_ID = "listen-next";
const REPEAT_TEST_ID = "listen-repeat";
const LOADING_TEST_ID = "listen-loading";
const nextUpTestId = (id: string) => `listen-next-up-${id}`;
const doorTestId = (id: string) => `listen-door-${id}`;

const SHUFFLE_ICON: IconName = "shuffle";

const KIND_ICONS: Record<ListenItem["kind"], IconName> = {
  summary: "note-text-outline",
  error: "alert-circle-outline",
  flashcard: "cards-outline",
};

export function ListenSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const router = useRouter();
  const locale = useUiStore((state) => state.locale);
  const [data, setData] = useState<Slice7Data | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState<ListenProgress | null>(null);
  const [rate, setRate] = useState(1);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [orderIds, setOrderIds] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<ListenPhase>("idle");
  const [revealed, setRevealed] = useState(false);
  const chunksRef = useRef<string[]>([]);
  const chunkIndexRef = useRef(0);
  const generationRef = useRef(0);
  const rateRef = useRef(1);
  const restartOnResumeRef = useRef(false);
  const resumedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [nextData, rawProgress, loadedRate] = await Promise.all([
        loadSlice7Data().catch((error) => {
          logBestEffortFailure("listen_data_load_failed", error);
          return null;
        }),
        loadListenProgressRaw().catch(() => null),
        loadReadAloudRate().catch(() => 1),
      ]);
      if (!alive) return;
      setData(nextData);
      setProgress(parseListenProgress(rawProgress));
      rateRef.current = loadedRate;
      setRate(loadedRate);
      setLoaded(true);
    })();
    return () => {
      alive = false;
      generationRef.current += 1;
      void Speech.stop().catch(() => undefined);
    };
  }, []);

  const baseQueue = useMemo<ListenItem[]>(
    () =>
      data
        ? composeListenQueue({
            notes: data.notes,
            questions: data.questions,
            attempts: data.attempts,
            flashcards: data.flashcards,
            subjects: data.subjects,
            nowIso: nowIso(),
            labels: {
              trueLabel: t("practice.trueLabel"),
              falseLabel: t("practice.falseLabel"),
              summaryTitle: (title) => t("slice7.listenSummaryTitle", { title }),
              errorTitle: (subject) => t("slice7.listenErrorTitle", { subject }),
              errorIntro: t("slice7.listenErrorIntro"),
              correctAnswerIntro: t("slice7.listenCorrect"),
              cardTitle: (subject) => t("slice7.listenCardTitle", { subject }),
            },
          })
        : [],
    [data, t],
  );

  const queue = useMemo<ListenItem[]>(() => {
    let ordered = baseQueue;
    if (orderIds) {
      const byId = new Map(baseQueue.map((item) => [item.id, item]));
      ordered = orderIds
        .map((id) => byId.get(id))
        .filter((item): item is ListenItem => Boolean(item));
      // Items that joined the queue after the shuffle keep a place.
      const known = new Set(orderIds);
      ordered = [...ordered, ...baseQueue.filter((item) => !known.has(item.id))];
    }
    return onlyErrors ? errorsOnlyQueue(ordered) : ordered;
  }, [baseQueue, orderIds, onlyErrors]);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const item = queue[index] ?? null;
  const composition = useMemo(() => listenComposition(queue), [queue]);
  const minutes = estimatedListenMinutes(queue, rate);
  const heardCount =
    progress?.heardIds.filter((id) => baseQueue.some((entry) => entry.id === id)).length ?? 0;

  // Continue where you left off: land on the saved item once the
  // queue exists; a saved item that left the queue starts at 0.
  useEffect(() => {
    if (!loaded || resumedRef.current || baseQueue.length === 0) return;
    resumedRef.current = true;
    setIndex(resumeIndex(baseQueue, progress));
  }, [loaded, baseQueue, progress]);

  const persistProgress = useCallback((next: ListenProgress | null) => {
    setProgress(next);
    void saveListenProgressRaw(serializeListenProgress(next)).catch(() => undefined);
  }, []);

  const speakChunks = useCallback(
    (chunks: string[], fromChunk: number, generation: number, onFinished: () => void) => {
      const chunk = chunks[fromChunk];
      if (chunk === undefined) {
        if (generationRef.current === generation) onFinished();
        return;
      }
      chunkIndexRef.current = fromChunk;
      Speech.speak(chunk, {
        language: locale,
        rate: rateRef.current,
        onDone: () => {
          if (generationRef.current === generation) {
            speakChunks(chunks, fromChunk + 1, generation, onFinished);
          }
        },
        onStopped: () => undefined,
        onError: () => {
          if (generationRef.current === generation) setPhase("unavailable");
        },
      });
    },
    [locale],
  );

  const playItem = useCallback(
    (at: number, reveal: boolean) => {
      const currentQueue = queueRef.current;
      const next = currentQueue[at];
      if (!next) {
        setPhase("done");
        return;
      }
      setIndex(at);
      setRevealed(reveal);
      // The place is saved as soon as the item starts, so leaving
      // mid-item resumes here — never back at zero.
      setProgress((previous) => {
        const base = previous ?? { itemId: next.id, heardIds: [] };
        const saved = { ...base, itemId: next.id };
        void saveListenProgressRaw(serializeListenProgress(saved)).catch(() => undefined);
        return saved;
      });
      const text = reveal && next.revealText ? next.revealText : next.promptText;
      const chunks = chunkSpokenText(spokenText(text, locale));
      if (chunks.length === 0) {
        setPhase("unavailable");
        return;
      }
      generationRef.current += 1;
      const generation = generationRef.current;
      void Speech.stop().catch(() => undefined);
      chunksRef.current = chunks;
      restartOnResumeRef.current = false;
      setPhase("playing");
      speakChunks(chunks, 0, generation, () => {
        if (next.revealText && !reveal) {
          // Answer stays hidden until the explicit reveal tap.
          setPhase("waitingReveal");
          return;
        }
        setProgress((previous) => {
          const base = previous ?? { itemId: next.id, heardIds: [] };
          const heard = markHeard(base, next.id);
          const following = queueRef.current[at + 1];
          if (following) {
            const saved = { ...heard, itemId: following.id };
            void saveListenProgressRaw(serializeListenProgress(saved)).catch(() => undefined);
            return saved;
          }
          // Finished: the pointer clears, so the next visit starts
          // a fresh queue instead of resuming at the end.
          void saveListenProgressRaw("").catch(() => undefined);
          return heard;
        });
        if (at + 1 < queueRef.current.length) playItem(at + 1, false);
        else setPhase("done");
      });
    },
    [locale, speakChunks],
  );

  const pause = useCallback(() => {
    if (Platform.OS === "android") {
      generationRef.current += 1;
      void Speech.stop().catch(() => undefined);
    } else {
      void Speech.pause().catch(() => undefined);
    }
    setPhase("paused");
  }, []);

  const resume = useCallback(() => {
    const current = queueRef.current[index];
    if (!current) return;
    setPhase("playing");
    if (Platform.OS === "android" || restartOnResumeRef.current) {
      generationRef.current += 1;
      const generation = generationRef.current;
      const at = index;
      const wasReveal = revealed;
      restartOnResumeRef.current = false;
      void Speech.stop().catch(() => undefined);
      speakChunks(chunksRef.current, chunkIndexRef.current, generation, () => {
        if (current.revealText && !wasReveal) setPhase("waitingReveal");
        else if (at + 1 < queueRef.current.length) playItem(at + 1, false);
        else setPhase("done");
      });
    } else {
      void Speech.resume().catch(() => undefined);
    }
  }, [index, playItem, revealed, speakChunks]);

  const reveal = useCallback(() => playItem(index, true), [index, playItem]);

  const togglePlay = useCallback(() => {
    if (phase === "playing") pause();
    else if (phase === "paused") resume();
    else if (phase === "waitingReveal") reveal();
    else if (phase === "done") playItem(0, false);
    else playItem(index, false);
  }, [index, pause, phase, playItem, resume, reveal]);

  const stepTo = useCallback(
    (at: number) => {
      const clamped = Math.max(0, Math.min(queueRef.current.length - 1, at));
      if (phase === "idle" || phase === "done" || phase === "unavailable") {
        const target = queueRef.current[clamped];
        if (!target) return;
        setIndex(clamped);
        setRevealed(false);
        setPhase("idle");
        persistProgress({
          itemId: target.id,
          heardIds: progress?.heardIds ?? [],
        });
        return;
      }
      playItem(clamped, false);
    },
    [persistProgress, phase, playItem, progress?.heardIds],
  );

  const rateLabel = String(rate).replace(".", locale.startsWith("pt") ? "," : ".");

  const cycleSpeed = useCallback(() => {
    const next = nextReadAloudRate(rateRef.current);
    rateRef.current = next;
    setRate(next);
    void saveReadAloudRate(next).catch(() => undefined);
    if (phase === "playing") {
      // New speed now, from the current chunk — never from zero.
      generationRef.current += 1;
      const generation = generationRef.current;
      const at = index;
      const current = queueRef.current[at];
      const wasReveal = revealed;
      void Speech.stop().catch(() => undefined);
      speakChunks(chunksRef.current, chunkIndexRef.current, generation, () => {
        if (current?.revealText && !wasReveal) setPhase("waitingReveal");
        else if (at + 1 < queueRef.current.length) playItem(at + 1, false);
        else setPhase("done");
      });
    } else if (phase === "paused") {
      restartOnResumeRef.current = true;
    }
  }, [index, phase, playItem, revealed, speakChunks]);

  const toggleOnlyErrors = useCallback(() => {
    generationRef.current += 1;
    void Speech.stop().catch(() => undefined);
    setPhase("idle");
    setRevealed(false);
    const currentId = queueRef.current[index]?.id;
    const nextOnly = !onlyErrors;
    setOnlyErrors(nextOnly);
    const ordered = orderIds
      ? orderIds
          .map((id) => baseQueue.find((entry) => entry.id === id))
          .filter((entry): entry is ListenItem => Boolean(entry))
      : baseQueue;
    const nextQueue = nextOnly ? errorsOnlyQueue(ordered) : ordered;
    const at = nextQueue.findIndex((entry) => entry.id === currentId);
    setIndex(at >= 0 ? at : 0);
  }, [baseQueue, index, onlyErrors, orderIds]);

  const shuffle = useCallback(() => {
    const shuffled = shuffleQueueKeepingCurrent(queueRef.current, index, Date.now() % 2147483647);
    const shuffledIds = shuffled.map((entry) => entry.id);
    const rest = baseQueue.map((entry) => entry.id).filter((id) => !shuffledIds.includes(id));
    setOrderIds([...shuffledIds, ...rest]);
    setIndex(0);
  }, [baseQueue, index]);

  const compositionLabel = [
    composition.summaries > 0
      ? t("slice7.listenSummariesCount", { count: composition.summaries })
      : null,
    composition.errors > 0 ? t("slice7.listenErrorsCount", { count: composition.errors }) : null,
    composition.flashcards > 0
      ? t("slice7.listenCardsCount", { count: composition.flashcards })
      : null,
    minutes > 0 ? t("slice7.listenMinutesEstimate", { minutes }) : null,
    heardCount > 0 ? t("slice7.listenHeardCount", { count: heardCount }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const barKind = listenBarKind({
    phase,
    hasQueue: queue.length > 0,
    resumedPlace: index > 0,
  });
  const progressLabel = t("slice7.listenProgress", {
    current: Math.min(index + 1, Math.max(queue.length, 1)),
    total: queue.length,
  });
  const chrome = useMemo<QuestionChrome>(() => {
    const footer: QuestionChrome["footer"] =
      barKind === "reveal" && item
        ? {
            label: t("slice7.listenRevealA11y"),
            actionLabel: t("slice7.listenReveal"),
            actionIcon: "eye-outline",
            summaryTitle: t("slice7.listenThinkFirst"),
            summarySubtitle: item.title,
            busy: false,
            disabled: false,
            onPress: reveal,
            testID: "listen-bar",
          }
        : barKind === "transport" && item
          ? {
              label: phase === "playing" ? t("slice7.listenPause") : t("slice7.listenResume"),
              actionLabel: phase === "playing" ? t("slice7.listenPause") : t("slice7.listenResume"),
              actionIcon: phase === "playing" ? "pause" : "play",
              summaryTitle: item.title,
              summarySubtitle: `${progressLabel} · ${rateLabel}×`,
              busy: false,
              disabled: false,
              onPress: phase === "playing" ? pause : resume,
              testID: "listen-bar",
              secondary: {
                label: t("slice7.listenSpeedA11y", { rate: rateLabel }),
                actionLabel: `${rateLabel}×`,
                actionIcon: "speedometer",
                testID: "listen-bar-speed",
                onPress: cycleSpeed,
              },
            }
          : barKind === "play"
            ? {
                label: t("slice7.listenContinueItem", {
                  current: index + 1,
                  total: queue.length,
                }),
                actionLabel: t("slice7.listenResume"),
                actionIcon: "play",
                summaryTitle: t("slice7.listenContinueFrom"),
                summarySubtitle: progressLabel,
                busy: false,
                disabled: false,
                onPress: () => playItem(index, false),
                testID: "listen-bar",
              }
            : barKind === "again"
              ? {
                  label: t("slice7.listenAgain"),
                  actionLabel: t("slice7.listenAgain"),
                  actionIcon: "play",
                  summaryTitle: t("slice7.listenDoneTitle"),
                  summarySubtitle: compositionLabel,
                  busy: false,
                  disabled: false,
                  onPress: () => playItem(0, false),
                  testID: "listen-bar",
                }
              : null;
    return { pathname: "/practice", hideHeader: false, footer };
  }, [
    barKind,
    compositionLabel,
    cycleSpeed,
    index,
    item,
    pause,
    phase,
    playItem,
    progressLabel,
    queue.length,
    rateLabel,
    resume,
    reveal,
    t,
  ]);
  useOwnedQuestionChrome(chrome);

  if (!loaded) {
    return (
      <View style={styles.sections}>
        <Card>
          <InlineLoading label={t("ui.loading")} testID={LOADING_TEST_ID} />
        </Card>
      </View>
    );
  }

  if (!data || baseQueue.length === 0) {
    const doors: {
      id: string;
      icon: IconName;
      title: string;
      subtitle: string;
      onPress: () => void;
    }[] = [
      {
        id: "summary",
        icon: "note-text-outline",
        title: t("slice7.listenDoorSummary"),
        subtitle: t("slice7.listenDoorSummarySub"),
        onPress: () => router.navigate({ pathname: "/study", params: { section: "notes" } }),
      },
      {
        id: "card",
        icon: "cards-outline",
        title: t("slice7.listenDoorCard"),
        subtitle: t("slice7.listenDoorCardSub"),
        onPress: () =>
          router.navigate({ pathname: "/practice", params: { section: "flashcards" } }),
      },
      {
        id: "questions",
        icon: "help-circle-outline",
        title: t("slice7.listenDoorQuestions"),
        subtitle: t("slice7.listenDoorQuestionsSub"),
        onPress: () =>
          router.navigate({
            pathname: "/practice",
            params: { section: "daily", nonce: String(Date.now()) },
          }),
      },
      {
        id: "anki",
        icon: "import",
        title: t("slice7.listenDoorAnki"),
        subtitle: t("slice7.listenDoorAnkiSub"),
        onPress: () => router.navigate({ pathname: "/practice", params: { section: "anki" } }),
      },
    ];
    const emptyHeroLabel = [t("slice7.listenEmptyTitle"), t("slice7.listenEmptyPractice")].join(
      ". ",
    );
    return (
      <View style={styles.sections}>
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.practice}
          icon="volume-high"
          eyebrow={t("slice7.listenOffline")}
          title={t("slice7.listenEmptyTitle")}
          subtitle={t("slice7.listenEmptyBody")}
          ctaLabel={t("slice7.listenEmptyPractice")}
          accessibilityLabel={emptyHeroLabel}
          onPress={() =>
            router.navigate({
              pathname: "/practice",
              params: { section: "daily", nonce: String(Date.now()) },
            })
          }
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
          {doors.map((door) => (
            <Pressable
              key={door.id}
              testID={doorTestId(door.id)}
              onPress={door.onPress}
              accessibilityRole="button"
              accessibilityLabel={[door.title, door.subtitle].join(". ")}
              style={{
                flexBasis: "48%",
                flexGrow: 1,
                minHeight: 104,
                borderRadius: theme.shape.card,
                borderWidth: theme.effects.cardBorderWidth,
                borderColor: theme.colors.outlineVariant,
                backgroundColor: theme.colors.surfaceContainerLow,
                padding: theme.spacing.md,
                gap: theme.spacing.sm,
                justifyContent: "space-between",
              }}
            >
              <Icon name={door.icon} size={28} color={theme.colors.primary} />
              <View style={{ gap: 2 }}>
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.body,
                    fontWeight: "700",
                  }}
                >
                  {door.title}
                </Text>
                <Text style={styles.caption}>{door.subtitle}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  const done = phase === "done";
  const waiting = phase === "waitingReveal";
  const playLabel =
    phase === "playing"
      ? t("slice7.listenPause")
      : phase === "paused"
        ? t("slice7.listenResume")
        : waiting
          ? t("slice7.listenRevealA11y")
          : done
            ? t("slice7.listenAgain")
            : index > 0
              ? t("slice7.listenContinueItem", { current: index + 1, total: queue.length })
              : t("slice7.listenPlayItem");
  const nextUp = nextUpItems(queue, index);

  const transportButton = (input: {
    testID: string;
    icon: IconName;
    label: string;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <Pressable
      testID={input.testID}
      onPress={input.onPress}
      disabled={input.disabled}
      accessibilityRole="button"
      accessibilityLabel={input.label}
      accessibilityState={{ disabled: Boolean(input.disabled) }}
      style={{
        width: 56,
        height: 56,
        borderRadius: theme.shape.full,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: theme.colors.surfaceContainerLow,
        borderWidth: theme.effects.cardBorderWidth,
        borderColor: theme.colors.outlineVariant,
        opacity: input.disabled ? 0.4 : 1,
      }}
    >
      <Icon name={input.icon} size={26} color={theme.colors.onSurface} />
    </Pressable>
  );

  const heroEyebrow = [progressLabel, t("slice7.listenOffline")].join(" · ");
  const speedChipLabel = [rateLabel, "×"].join("");
  return (
    <View style={styles.sections}>
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.practice}
        icon={item ? KIND_ICONS[item.kind] : "volume-high"}
        eyebrow={heroEyebrow}
        title={done ? t("slice7.listenDoneTitle") : (item?.title ?? "")}
        subtitle={
          done
            ? t("slice7.listenDoneBody", { total: queue.length })
            : item
              ? heroPreviewText(item)
              : undefined
        }
        progress={{
          value: queue.length > 0 ? (index + (done ? 1 : 0)) / queue.length : 0,
          label: progressLabel,
        }}
        footerLabel={compositionLabel || undefined}
        accessibilityLabel={[
          progressLabel,
          done ? t("slice7.listenDoneTitle") : (item?.title ?? ""),
          waiting ? t("slice7.listenWaitingA11y") : null,
          compositionLabel,
        ]
          .filter(Boolean)
          .join(". ")}
      />

      {item && itemWaitsReveal(item) && !revealed && !done ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
            minHeight: 48,
            paddingHorizontal: theme.spacing.md,
            borderRadius: theme.shape.card,
            backgroundColor: theme.colors.surfaceContainerLow,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.colors.outlineVariant,
          }}
        >
          <Icon name="eye-off-outline" size={22} color={theme.colors.onSurfaceMuted} />
          <Text style={[styles.body, { flex: 1 }]} accessibilityLiveRegion="polite">
            {waiting ? t("slice7.listenThinkFirst") : t("slice7.listenHiddenAnswer")}
          </Text>
        </View>
      ) : null}

      {/* Transport: previous · giant play/pause · next · repeat */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: theme.spacing.md,
        }}
      >
        {transportButton({
          testID: PREVIOUS_TEST_ID,
          icon: "skip-previous",
          label: t("slice7.listenPrevious"),
          disabled: index === 0,
          onPress: () => stepTo(index - 1),
        })}
        <Pressable
          testID={PLAY_TEST_ID}
          onPress={togglePlay}
          accessibilityRole="button"
          accessibilityLabel={playLabel}
          style={{ width: 76, height: 76, borderRadius: theme.shape.full, overflow: "hidden" }}
        >
          <LinearGradient
            colors={theme.areas.practice.gradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
          >
            <Icon
              name={phase === "playing" ? "pause" : waiting ? "eye-outline" : "play"}
              size={36}
              color={theme.areas.practice.onContainer}
            />
          </LinearGradient>
        </Pressable>
        {transportButton({
          testID: NEXT_TEST_ID,
          icon: "skip-next",
          label: t("slice7.listenNext"),
          disabled: index >= queue.length - 1,
          onPress: () => stepTo(index + 1),
        })}
        {transportButton({
          testID: REPEAT_TEST_ID,
          icon: "repeat",
          label: t("slice7.listenRepeat"),
          disabled: !item,
          onPress: () => playItem(index, revealed),
        })}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
        <Chip
          label={speedChipLabel}
          icon="speedometer"
          onPress={cycleSpeed}
          accessibilityLabel={t("slice7.listenSpeedA11y", { rate: rateLabel })}
        />
        <Chip
          label={t("slice7.listenOnlyErrors")}
          icon="alert-circle-outline"
          selected={onlyErrors}
          accessibilityRole="switch"
          onPress={toggleOnlyErrors}
        />
        <Chip label={t("slice7.listenShuffle")} icon={SHUFFLE_ICON} onPress={shuffle} />
      </View>
      {phase === "unavailable" ? (
        <Notice tone="error" icon="alert-circle-outline" text={t("slice7.listenUnavailable")} />
      ) : null}

      {revealed && item?.revealText ? (
        <Card>
          <View style={{ gap: theme.spacing.sm }}>
            <Text style={styles.label}>{t("slice7.listenAnswerLabel")}</Text>
            <Text style={styles.body} accessibilityLiveRegion="polite">
              {item.revealText}
            </Text>
          </View>
        </Card>
      ) : null}

      {nextUp.length > 0 && !done ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={styles.label} accessibilityRole="header">
            {t("slice7.listenNextUp")}
          </Text>
          {nextUp.map((next) => (
            <Pressable
              key={next.id}
              testID={nextUpTestId(next.id)}
              onPress={() => playItem(next.index, false)}
              accessibilityRole="button"
              accessibilityLabel={t("slice7.listenJumpTo", { title: next.title })}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: theme.spacing.md,
                minHeight: 56,
                paddingHorizontal: theme.spacing.md,
                borderRadius: theme.shape.card,
                backgroundColor: theme.colors.surfaceContainerLow,
                borderWidth: theme.effects.cardBorderWidth,
                borderColor: theme.colors.outlineVariant,
              }}
            >
              <Icon name={KIND_ICONS[next.kind]} size={22} color={theme.colors.onSurfaceMuted} />
              <Text style={[styles.body, { flex: 1 }]}>{next.title}</Text>
              <Icon name="play" size={20} color={theme.colors.onSurfaceMuted} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
