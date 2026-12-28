/**
 * R2.2 in-app lesson playback: the OFFICIAL YouTube embed player
 * (react-native-webview, bundled in Expo Go SDK 58 at 14.0.1 —
 * verified against expo's bundledNativeModules) hosting the
 * youtube-nocookie iframe via the IFrame Player API. No stream
 * extraction, no download, ads/terms exactly as YouTube serves
 * them. Completion comes from embed progress (>=90%/ENDED) or the
 * stated playing-time heuristic; owner-disabled embeds fall back
 * gracefully to external open. Manual mark stays available.
 *
 * Player A+B redesign (Gabriel, 2026-12-28): A "Cinema + trilha"
 * spine — context line with a single close, title once, video
 * hero, progress with real remaining time, "A seguir na trilha"
 * always visible, "Já assisti" primary beside a quiet YouTube —
 * with B "Folha de estudo" in the middle: segmented Apoio /
 * Praticar / Cartões swapping only the content card. Apoio exists
 * only on a conservative diagram match (no empty tab); Praticar
 * and Cartões are entry cards into the normal flows, never a
 * second practice/review screen inside the player, and no answer
 * shows before the attempt (card front only, topics + count).
 */
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { useTranslation } from "react-i18next";

import { nowIso, type Flashcard, type Lesson } from "@study-platform/core";

import {
  applyWatchMessage,
  embedErrorKind,
  emptyWatchProgress,
  parseEmbedMessage,
  watchFraction,
  youtubeEmbedHtml,
  youtubeVideoId,
  YT_STATE,
  type WatchProgress,
} from "../../refinement/refinement2c-logic";
import { loadWatchProgress, saveWatchProgress } from "../../refinement/refinement2c-service";
import { parseCloze } from "../../product/slice7-logic";
import { markLessonOpened, openLesson, setLessonCompleted } from "../../services/content-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { dueFlashcards } from "../../services/learning-service";
import { markLessonEmbedUnavailable } from "../../services/video-health-service";
import { CascadeEntrance, FadeThrough, usePressMotion, useReducedMotion } from "../../motion";
import { useUiStore } from "../../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Icon } from "../icon";
import { IconButton } from "../icon-button";
import { SupportDiagramView } from "../learning/support-diagram";
import { lessonSupportDiagramId } from "../learning/support-diagram-surfaces-logic";
import { Notice } from "../learning/shared";
import { MetaLine } from "../meta-line";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { Segmented } from "../segmented";
import { InlineLoading } from "../skeleton";
import {
  initialLessonPlayerTab,
  lessonPlayerTabs,
  moduleDueCards,
  remainingMinutes,
  type LessonPlayerTab,
} from "./lesson-player-logic";

/** Video letterbox stays black in every theme (player convention). */
const VIDEO_LETTERBOX = "#000000";
const CLOSE_TEST_ID = "lesson-player-close";

export interface LessonPlayerProps {
  lesson: Lesson;
  /** Display names for the Piloto D visual-support match (title +
   * module, subject must agree) and the context line. Optional:
   * without them the match runs on the title alone, still
   * conservative, and the context line simply omits them. */
  subjectName?: string | null | undefined;
  moduleName?: string | null | undefined;
  onClose: () => void;
  /** Called after completion state changes so lists refresh. */
  onChanged: () => void;
  /** End-of-lesson chain (UX refinement): next lesson in the line.
   * Shown from the start ("A seguir na trilha"), not only after
   * completing. */
  nextLesson?: Lesson | null | undefined;
  onNextLesson?: ((lesson: Lesson) => void) | undefined;
  /** Entry into the normal Practice flow (5 module questions). */
  onPractice?: (() => void) | undefined;
  /** Entry into the normal flashcard review. */
  onReviewFlashcards?: (() => void) | undefined;
}

export function LessonPlayer({
  lesson,
  subjectName,
  moduleName,
  onClose,
  onChanged,
  nextLesson = null,
  onNextLesson,
  onPractice,
  onReviewFlashcards,
}: LessonPlayerProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const insets = useSafeAreaInsets();
  const videoId = youtubeVideoId(lesson);
  const [loading, setLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<"disabled" | "unavailable" | "other" | null>(null);
  const [progress, setProgress] = useState<WatchProgress>(() =>
    emptyWatchProgress(lesson.durationSeconds, nowIso()),
  );
  const [completed, setCompleted] = useState(lesson.completedAt !== null);
  // Chip/next-lesson emphasis only when completion happens in this
  // session — reopening a watched lesson is calm.
  const completedAtOpen = useRef(lesson.completedAt !== null);
  const progressRef = useRef(progress);
  const playingSinceRef = useRef<number | null>(null);
  const completedRef = useRef(completed);

  // A+B middle: tabs that can actually render. Apoio only on a
  // conservative diagram match; initial tab Apoio, else Praticar.
  const diagramId = lessonSupportDiagramId({ title: lesson.title, moduleName, subjectName });
  const tabs = lessonPlayerTabs({
    hasSupportDiagram: diagramId !== null,
    hasPractice: onPractice !== undefined,
    hasCards: onReviewFlashcards !== undefined,
  });
  const [tab, setTab] = useState<LessonPlayerTab | null>(() => initialLessonPlayerTab(tabs));
  const activeTab = tab !== null && tabs.includes(tab) ? tab : initialLessonPlayerTab(tabs);
  const [dueCards, setDueCards] = useState<Flashcard[] | null>(null);

  // Entrance in the theme's sheet voice instead of the generic
  // Modal slide: short rise + fade, reduced = fade only, low-end
  // capped timing. Never a dry cut.
  const entrance = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const sheet = theme.motion.sheet;
    const animation = Animated.timing(entrance, {
      toValue: 1,
      duration: reduced ? sheet.reducedMs : lowEnd ? sheet.lowEndMs : sheet.enterMs,
      easing: Easing.bezier(...theme.motion.curve.sheet),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // Entrance runs once on mount; token changes don't replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let alive = true;
    void markLessonOpened(lesson).catch((error) =>
      logBestEffortFailure("lesson_opened_mark_failed", error),
    );
    loadWatchProgress(lesson.id)
      .then((stored) => {
        if (!alive || !stored) return;
        progressRef.current = stored;
        setProgress(stored);
        if (stored.completed && !completedRef.current) {
          completedRef.current = true;
          completedAtOpen.current = true;
          setCompleted(true);
        }
      })
      .catch((error) => logBestEffortFailure("watch_progress_load_failed", error));
    if (onReviewFlashcards) {
      dueFlashcards()
        .then((due) => {
          if (alive) setDueCards(moduleDueCards(due, lesson));
        })
        .catch((error) => {
          logBestEffortFailure("lesson_player_due_cards_failed", error);
          if (alive) setDueCards([]);
        });
    }
    return () => {
      alive = false;
    };
    // Mount-only: lesson identity is fixed for this player instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Offline / blocked embed: the iframe subresource can fail
  // without firing WebView onError, leaving the spinner forever.
  // After a grace period with no player message, show the error
  // state (external open + manual mark remain available).
  useEffect(() => {
    if (!loading || errorKind || !videoId) return;
    const timer = setTimeout(() => {
      setLoading(false);
      setErrorKind((current) => current ?? "other");
    }, 20_000);
    return () => clearTimeout(timer);
  }, [loading, errorKind, videoId]);

  const persist = (next: WatchProgress) => {
    progressRef.current = next;
    setProgress(next);
    void saveWatchProgress(lesson.id, next).catch((error) =>
      logBestEffortFailure("watch_progress_save_failed", error),
    );
    if (next.completed && !completedRef.current) {
      completedRef.current = true;
      setCompleted(true);
      void setLessonCompleted(lesson, true)
        .then(onChanged)
        .catch((error) => logBestEffortFailure("lesson_complete_save_failed", error));
    }
  };

  const handleMessage = (raw: string) => {
    const message = parseEmbedMessage(raw);
    if (!message) return;
    if (message.type === "error") {
      const kind = embedErrorKind(message.code);
      setErrorKind(kind);
      setLoading(false);
      // Pre-APK: error 100 = video gone/private. Mark suspect/dead
      // and kick silent replacement (progress preserved).
      // Embed-disabled (101/150) is alive — never marked.
      if (kind === "unavailable") {
        void markLessonEmbedUnavailable(lesson.id, useUiStore.getState().locale).catch((error) =>
          logBestEffortFailure("video_health_embed_mark_failed", error),
        );
      }
      return;
    }
    setLoading(false);
    const now = Date.now();
    let playedDelta = 0;
    if (playingSinceRef.current !== null) {
      playedDelta = (now - playingSinceRef.current) / 1000;
      playingSinceRef.current = now;
    }
    if (message.type === "state") {
      playingSinceRef.current = message.state === YT_STATE.playing ? now : null;
    }
    persist(applyWatchMessage(progressRef.current, message, playedDelta, nowIso()));
  };

  const close = () => {
    // Flush the playing-time heuristic before leaving.
    if (playingSinceRef.current !== null) {
      const delta = (Date.now() - playingSinceRef.current) / 1000;
      playingSinceRef.current = null;
      persist(
        applyWatchMessage(
          progressRef.current,
          { type: "ready", duration: progressRef.current.durationSeconds ?? 0 },
          delta,
          nowIso(),
        ),
      );
    }
    onClose();
  };

  const markDone = () => {
    const next = { ...progressRef.current, completed: true, updatedAt: nowIso() };
    persist(next);
  };

  const fraction = watchFraction(progress);
  const remaining = remainingMinutes({
    durationSeconds: progress.durationSeconds ?? lesson.durationSeconds,
    fraction,
  });
  const contextLine = [subjectName, moduleName].filter(Boolean).join(" · ");
  const nextPress = usePressMotion({ kind: "card" });
  const firstDue = dueCards?.[0] ?? null;
  const firstDueFront = firstDue
    ? (parseCloze(firstDue.front)?.blankedText ?? firstDue.front)
    : null;

  const styles = StyleSheet.create({
    // Opaque Modal windows already sit below the status bar on
    // Android, so insets.top would double-count it into a giant
    // empty band; iOS full-screen modals cover it and need it.
    root: {
      flex: 1,
      backgroundColor: theme.colors.background,
      paddingTop: Platform.OS === "ios" ? insets.top : 0,
    },
    content: {
      padding: theme.spacing.lg,
      gap: theme.spacing.md,
      paddingBottom: (Platform.OS === "ios" ? insets.bottom : 0) + theme.spacing.lg,
    },
    contextRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    context: {
      flex: 1,
      minWidth: 0,
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    title: {
      color: theme.colors.onSurface,
      fontSize: typography.title,
      lineHeight: typography.title * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    playerBox: {
      aspectRatio: 16 / 9,
      backgroundColor: VIDEO_LETTERBOX,
      borderRadius: theme.shape.large,
      overflow: "hidden",
    },
    // Loading overlays the player box; a second 16:9 box under the
    // video was a giant empty card for the whole embed load, and
    // with no videoId it spun forever instead of showing the error.
    loadingOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center",
      gap: theme.spacing.sm,
      padding: theme.spacing.lg,
      backgroundColor: theme.colors.surfaceElevated,
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    progressRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
    },
    tabCard: { gap: theme.spacing.sm },
    tabTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    cardFront: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    nextLabel: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      lineHeight: typography.caption * typography.lineHeightMultiplier,
      fontWeight: "800",
      textTransform: "uppercase",
    },
    nextTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    nextRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    nextText: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
    // "Já assisti" primary + quiet YouTube beside it; the seal
    // keeps the same slot after completing so nothing moves.
    actionsRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    actionGrow: { flex: 1, minWidth: 0 },
  });

  const tabOptions = tabs.map((value) => ({
    value,
    label: t(
      value === "support"
        ? "refinement2c.playerTabSupport"
        : value === "practice"
          ? "refinement2c.playerTabPractice"
          : "refinement2c.playerTabCards",
    ),
    icon:
      value === "support"
        ? ("image-outline" as const)
        : value === "practice"
          ? ("target" as const)
          : ("cards-outline" as const),
  }));

  return (
    <Modal visible animationType="none" onRequestClose={close}>
      <Animated.View
        style={[
          styles.root,
          {
            opacity: entrance,
            transform: [
              {
                translateY: entrance.interpolate({
                  inputRange: [0, 1],
                  outputRange: [reduced ? 0 : theme.motion.sheet.riseDp, 0],
                }),
              },
            ],
          },
        ]}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.contextRow}>
            <Text style={styles.context} numberOfLines={1}>
              {contextLine ? `‹ ${contextLine}` : t("refinement2c.playerTitle")}
            </Text>
            <IconButton
              icon="close"
              label={t("refinement2c.playerClose")}
              glass
              testID={CLOSE_TEST_ID}
              onPress={close}
            />
          </View>
          <Text style={styles.title} accessibilityRole="header">
            {lesson.title}
          </Text>
          {videoId && !errorKind ? (
            <View style={styles.playerBox}>
              <WebView
                source={{
                  html: youtubeEmbedHtml(videoId),
                  baseUrl: "https://www.youtube-nocookie.com",
                }}
                allowsFullscreenVideo
                mediaPlaybackRequiresUserAction
                javaScriptEnabled
                domStorageEnabled
                onMessage={(event) => handleMessage(event.nativeEvent.data)}
                onError={() => {
                  setErrorKind("other");
                  setLoading(false);
                }}
                onHttpError={() => {
                  setErrorKind("other");
                  setLoading(false);
                }}
                accessibilityLabel={t("refinement2c.playerTitle")}
                style={{ flex: 1 }}
              />
              {loading ? (
                <View style={styles.loadingOverlay} pointerEvents="none">
                  <InlineLoading
                    label={t("refinement2c.playerLoading")}
                    detail={t("refinement2c.playerOffline")}
                  />
                </View>
              ) : null}
            </View>
          ) : (
            <Notice
              tone="warning"
              icon="alert-circle-outline"
              text={t(
                errorKind === "disabled"
                  ? "refinement2c.playerDisabled"
                  : errorKind === "unavailable"
                    ? "study.videoUnavailableReplacing"
                    : "refinement2c.playerError",
              )}
            />
          )}
          {fraction !== null && fraction > 0 ? (
            <View style={{ gap: theme.spacing.xs }}>
              <ProgressBar
                value={fraction}
                accessibilityLabel={t("refinement2c.playerProgress", {
                  percent: Math.round(fraction * 100),
                })}
                color={theme.colors.success}
              />
              <View style={styles.progressRow}>
                <Text style={styles.body}>
                  {t("refinement2c.playerProgress", { percent: Math.round(fraction * 100) })}
                </Text>
                {remaining !== null ? (
                  <Text style={styles.body}>
                    {t("refinement2c.playerRemaining", { minutes: remaining })}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
          {activeTab !== null ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Segmented
                options={tabOptions}
                value={activeTab}
                onChange={setTab}
                accessibilityLabel={t("refinement2c.playerTabsLabel")}
              />
              <FadeThrough swapKey={activeTab}>
                {activeTab === "support" && diagramId ? (
                  <SupportDiagramView diagramId={diagramId} />
                ) : activeTab === "practice" && onPractice ? (
                  <Card>
                    <View style={styles.tabCard}>
                      <Text style={styles.tabTitle}>{t("refinement2c.playerPracticeTitle")}</Text>
                      <MetaLine parts={[subjectName, moduleName]} />
                      <Text style={styles.body}>{t("refinement2c.playerPracticeBody")}</Text>
                      <AppButton
                        label={t("refinement2c.playerPracticeStart")}
                        icon="target"
                        variant="cta"
                        onPress={onPractice}
                      />
                    </View>
                  </Card>
                ) : activeTab === "cards" && onReviewFlashcards ? (
                  <Card>
                    <View style={styles.tabCard}>
                      <Text style={styles.tabTitle}>{t("refinement2c.playerCardsTitle")}</Text>
                      {firstDueFront ? (
                        <RichText text={firstDueFront} style={styles.cardFront} numberOfLines={3} />
                      ) : null}
                      <Text style={styles.body}>
                        {dueCards === null
                          ? t("refinement2c.playerCardsTitle")
                          : dueCards.length > 0
                            ? t("refinement2c.playerCardsDue", { count: dueCards.length })
                            : t("refinement2c.playerCardsNone")}
                      </Text>
                      <AppButton
                        label={t("refinement2c.playerCardsStart")}
                        icon="cards-outline"
                        variant="cta"
                        onPress={onReviewFlashcards}
                      />
                    </View>
                  </Card>
                ) : null}
              </FadeThrough>
            </View>
          ) : null}
          {nextLesson ? (
            <CascadeEntrance step={0} animate={completed && !completedAtOpen.current}>
              <Pressable
                {...(onNextLesson ? nextPress.handlers : {})}
                disabled={!onNextLesson}
                onPress={onNextLesson ? () => onNextLesson(nextLesson) : undefined}
                accessibilityRole={onNextLesson ? "button" : undefined}
                accessibilityLabel={[t("refinement2c.playerNextInTrack"), nextLesson.title].join(
                  ": ",
                )}
              >
                <Animated.View style={onNextLesson ? nextPress.style : undefined}>
                  <Card area={completed ? theme.areas.study : undefined}>
                    <View style={styles.nextRow}>
                      <View style={styles.nextText}>
                        <Text style={styles.nextLabel}>{t("refinement2c.playerNextInTrack")}</Text>
                        <Text style={styles.nextTitle} numberOfLines={2}>
                          {nextLesson.title}
                        </Text>
                      </View>
                      <Icon name="play-circle-outline" size={32} color={theme.colors.onSurface} />
                    </View>
                  </Card>
                </Animated.View>
              </Pressable>
            </CascadeEntrance>
          ) : null}
          <View style={styles.actionsRow}>
            <View style={styles.actionGrow}>
              {completed ? (
                <Chip label={t("refinement2c.playerDoneSeal")} tone="success" selected />
              ) : (
                <AppButton
                  label={t("refinement2c.playerMarkDoneShort")}
                  accessibilityLabel={t("refinement2c.playerMarkDone")}
                  icon="check"
                  variant="cta"
                  onPress={markDone}
                />
              )}
            </View>
            {lesson.url ? (
              <View style={styles.actionGrow}>
                <AppButton
                  label={t("refinement2c.playerOpenExternal")}
                  icon="open-in-new"
                  variant={errorKind || !videoId ? "cta" : "ghost"}
                  onPress={() =>
                    void openLesson(lesson).catch(() =>
                      setErrorKind((current) => current ?? "other"),
                    )
                  }
                />
              </View>
            ) : null}
          </View>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}
