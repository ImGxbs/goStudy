/**
 * R2.2 in-app lesson playback: the OFFICIAL YouTube embed player
 * (react-native-webview, bundled in Expo Go SDK 58 at 14.0.1 —
 * verified against expo's bundledNativeModules) hosting the
 * youtube-nocookie iframe via the IFrame Player API. No stream
 * extraction, no download, ads/terms exactly as YouTube serves
 * them. Completion comes from embed progress (>=90%/ENDED) or the
 * stated playing-time heuristic; owner-disabled embeds fall back
 * gracefully to external open. Manual mark stays available.
 */
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { useTranslation } from "react-i18next";

import { nowIso, type Lesson } from "@study-platform/core";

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
import { markLessonOpened, openLesson, setLessonCompleted } from "../../services/content-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { markLessonEmbedUnavailable } from "../../services/video-health-service";
import { CascadeEntrance } from "../../motion";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Chip } from "../chip";
import { LessonSupportDiagram } from "../learning/lesson-support-diagram";
import { Notice } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";

/** Video letterbox stays black in every theme (player convention). */
const VIDEO_LETTERBOX = "#000000";

export interface LessonPlayerProps {
  lesson: Lesson;
  /** Display names for the Piloto D visual-support match (title +
   * module, subject must agree). Optional: without them the match
   * runs on the title alone, still conservative. */
  subjectName?: string | null | undefined;
  moduleName?: string | null | undefined;
  onClose: () => void;
  /** Called after completion state changes so lists refresh. */
  onChanged: () => void;
  /** End-of-lesson chain (UX refinement): next lesson in the line. */
  nextLesson?: Lesson | null | undefined;
  onNextLesson?: ((lesson: Lesson) => void) | undefined;
  onPractice?: (() => void) | undefined;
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
  const insets = useSafeAreaInsets();
  const videoId = youtubeVideoId(lesson);
  const [loading, setLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<"disabled" | "unavailable" | "other" | null>(null);
  const [progress, setProgress] = useState<WatchProgress>(() =>
    emptyWatchProgress(lesson.durationSeconds, nowIso()),
  );
  const [completed, setCompleted] = useState(lesson.completedAt !== null);
  // Pilot B: chip/next-lesson entrance only when completion
  // happens in this session — reopening a watched lesson is calm.
  const completedAtOpen = useRef(lesson.completedAt !== null);
  const progressRef = useRef(progress);
  const playingSinceRef = useRef<number | null>(null);
  const completedRef = useRef(completed);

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
    return () => {
      alive = false;
    };
    // Mount-only: lesson identity is fixed for this player instance.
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
    loadingText: { textAlign: "center" },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    // Stacked full-width: intrinsic side-by-side buttons ("Praticar
    // questões do módulo" + "Revisar flashcards", "Marcar como
    // assistida" + "Abrir no YouTube") shrink/wrap mid-word at 1.3.
    actions: { gap: theme.spacing.sm },
    headerRow: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing.sm },
    headerTitle: { flex: 1, minWidth: 0 },
  });

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.headerRow}>
            <View style={styles.headerTitle}>
              <SectionHeader title={lesson.title} icon="play-circle-outline" />
            </View>
            <AppButton
              label={t("refinement2c.playerClose")}
              icon="close"
              variant="ghost"
              compact
              onPress={close}
            />
          </View>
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
                  <ActivityIndicator color={theme.colors.primary} />
                  <Text style={[styles.body, styles.loadingText]} accessibilityLiveRegion="polite">
                    {t("refinement2c.playerLoading")}
                  </Text>
                  <Text style={[styles.body, styles.loadingText]}>
                    {t("refinement2c.playerOffline")}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {/* Piloto D: collapsible visual support right below the
              player, only when a diagram conservatively matches
              this lesson (title + module, subject agreeing).
              No match renders nothing — no placeholder. */}
          <LessonSupportDiagram
            title={lesson.title}
            moduleName={moduleName}
            subjectName={subjectName}
          />
          {errorKind || !videoId ? (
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
          ) : (
            <Text style={styles.body}>{t("refinement2c.playerOfficial")}</Text>
          )}
          {fraction !== null && fraction > 0 ? (
            <>
              <ProgressBar
                value={fraction}
                accessibilityLabel={t("refinement2c.playerProgress", {
                  percent: Math.round(fraction * 100),
                })}
                color={theme.colors.success}
              />
              <Text style={styles.body}>
                {t("refinement2c.playerProgress", { percent: Math.round(fraction * 100) })}
              </Text>
            </>
          ) : null}
          {completed ? (
            <CascadeEntrance step={0} animate={!completedAtOpen.current}>
              <View style={styles.actions}>
                <Chip label={t("refinement2c.playerDone")} tone="success" selected />
              </View>
            </CascadeEntrance>
          ) : null}
          {completed && (nextLesson || onPractice || onReviewFlashcards) ? (
            <CascadeEntrance step={1} animate={!completedAtOpen.current}>
              <View style={{ gap: theme.spacing.sm }}>
                <SectionHeader title={t("ux.nextLesson")} icon="play-circle-outline" />
                {nextLesson && onNextLesson ? (
                  <>
                    <Text style={styles.body}>{nextLesson.title}</Text>
                    <AppButton
                      label={t("ux.nextLesson")}
                      accessibilityLabel={[t("ux.nextLesson"), nextLesson.title].join(": ")}
                      icon="play"
                      variant="cta"
                      onPress={() => onNextLesson(nextLesson)}
                    />
                  </>
                ) : null}
                <View style={styles.actions}>
                  {onPractice ? (
                    <AppButton
                      label={t("declutter.reviewPractice")}
                      icon="target"
                      variant={nextLesson ? "tonal" : "cta"}
                      onPress={onPractice}
                    />
                  ) : null}
                  {onReviewFlashcards ? (
                    <AppButton
                      label={t("declutter.reviewFlashcards")}
                      icon="cards-outline"
                      variant="secondary"
                      onPress={onReviewFlashcards}
                    />
                  ) : null}
                </View>
              </View>
            </CascadeEntrance>
          ) : null}
          <View style={styles.actions}>
            {!completed ? (
              <AppButton
                label={t("refinement2c.playerMarkDone")}
                icon="check"
                variant="tonal"
                onPress={markDone}
              />
            ) : null}
            {lesson.url ? (
              <AppButton
                label={t("refinement2c.playerOpenExternal")}
                icon="open-in-new"
                variant={errorKind ? "cta" : "secondary"}
                onPress={() =>
                  void openLesson(lesson).catch(() => setErrorKind((current) => current ?? "other"))
                }
              />
            ) : null}
            <AppButton
              label={t("refinement2c.playerClose")}
              icon="close"
              variant="ghost"
              onPress={close}
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
