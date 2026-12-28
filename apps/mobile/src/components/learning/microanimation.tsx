/**
 * Micro-animation card (Piloto B — Manim): original goStudy
 * motion artwork shown ONLY post-attempt (inside AnswerKeyView,
 * next to the matched support diagram), clearly labeled as a
 * simplified original — never an official exam figure.
 *
 * Poster first, never autoplay: the bundled poster (or, under
 * reduced motion / data-saver, the bundled static final frame +
 * storyboard) renders offline; the MP4 downloads only on an
 * explicit tap that shows its size first, is hash-verified and
 * cached permanently (services/microanimation-cache.ts), then
 * plays from the local file in a WebView HTML5 player with
 * native controls. Captions are burned in (pt-BR, declared in
 * the note); the descriptive transcript is one tap away.
 */
import { memo, useCallback, useState, type ComponentType } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { microAnimationImages } from "../../assets/microanimations";
import {
  chooseMicroAnimationPresentation,
  formatMicroAnimationSize,
  microAnimationPlayerHtml,
  type MicroAnimationMeta,
} from "../../assets/microanimations-logic";
import { useReducedMotion } from "../../motion";
import {
  cachedMicroAnimationUri,
  ensureMicroAnimationCached,
} from "../../services/microanimation-cache";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Text } from "../app-text";
import { Icon } from "../icon";
import { Notice } from "./shared";

type Phase = "idle" | "downloading" | "playing" | "failed";

/** WebView is loaded lazily on first play: importing
 * react-native-webview at module top would pull its native
 * module into every question screen (and break component tests
 * that render AnswerKeyView without the native binary). */
type WebViewComponent = ComponentType<Record<string, unknown>>;
let webViewComponent: WebViewComponent | null = null;
function loadWebView(): WebViewComponent {
  if (!webViewComponent) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    webViewComponent = require("react-native-webview").WebView as WebViewComponent;
  }
  return webViewComponent;
}

export const MicroAnimationView = memo(function MicroAnimationView({
  meta,
}: {
  meta: MicroAnimationMeta;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const dataSaver = useUiStore((state) => state.wifiOnlyFills);
  const reducedMotion = useReducedMotion();
  const [cachedUri, setCachedUri] = useState<string | null>(() => cachedMicroAnimationUri(meta));
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [storyboardFullscreen, setStoryboardFullscreen] = useState(false);

  const images = microAnimationImages(meta.id);
  const title = meta.title[locale] ?? meta.title["pt-BR"];
  const altText = meta.altText[locale] ?? meta.altText["pt-BR"];
  const storyboardAltText = meta.storyboardAltText[locale] ?? meta.storyboardAltText["pt-BR"];
  const transcript = meta.transcript[locale] ?? meta.transcript["pt-BR"];
  const heading = `${t("practice.microAnimationLabel")}: ${title}`;
  const duration = Math.round(meta.durationSeconds);
  const size = formatMicroAnimationSize(meta.video.bytes, locale);
  const presentation = chooseMicroAnimationPresentation({
    reducedMotion,
    dataSaver,
    cached: cachedUri !== null,
  });
  const showStatic = presentation === "static" || phase === "failed";
  const testID = `microanimation-${meta.id}`;
  const playTestID = `microanimation-play-${meta.id}`;
  const transcriptTestID = `microanimation-transcript-${meta.id}`;
  const isDownloading = phase === "downloading";
  const playLabel = cachedUri
    ? presentation === "static"
      ? t("practice.microAnimationWatchAnyway")
      : t("practice.microAnimationPlay", { duration })
    : t("practice.microAnimationDownloadPlay", { size, duration });

  const posterLabel = `${playLabel}. ${altText}`;
  const play = useCallback(async () => {
    if (cachedUri) {
      loadWebView();
      setPhase("playing");
      return;
    }
    setPhase("downloading");
    const uri = await ensureMicroAnimationCached(meta);
    if (uri) {
      loadWebView();
      setCachedUri(uri);
      setPhase("playing");
    } else {
      // Static alternative stays on screen; retry is explicit.
      setPhase("failed");
    }
  }, [cachedUri, meta]);

  const styles = StyleSheet.create({
    container: {
      backgroundColor: theme.colors.surfaceVariant,
      borderRadius: theme.shape.large,
      padding: theme.spacing.md,
      gap: theme.spacing.sm,
    },
    header: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    title: {
      flex: 1,
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    note: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      lineHeight: typography.caption * typography.lineHeightMultiplier,
    },
    body: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.readingLineHeightMultiplier,
    },
    portrait: {
      width: "100%",
      aspectRatio: meta.width / meta.height,
      maxHeight: 600,
      alignSelf: "center",
      borderRadius: theme.shape.medium,
      overflow: "hidden",
      backgroundColor: "#0B0714",
    },
    portraitImage: { width: "100%", height: "100%" },
    storyboardThumb: {
      width: "100%",
      height: 220,
      borderRadius: theme.shape.medium,
      overflow: "hidden",
      backgroundColor: "#0B0714",
    },
    fullscreenRoot: { flex: 1, backgroundColor: "#0B0714" },
    fullscreenScroll: { flex: 1 },
    fullscreenImage: {
      width: "100%",
      aspectRatio: meta.storyboard.width / meta.storyboard.height,
    },
    closeButton: {
      position: "absolute",
      top: theme.spacing.lg,
      right: theme.spacing.md,
      minWidth: 48,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: theme.shape.large,
      backgroundColor: theme.colors.surfaceVariant,
    },
  });

  const PlayerWebView = phase === "playing" ? loadWebView() : null;

  return (
    <View style={styles.container} testID={testID}>
      <View style={styles.header}>
        <Icon name="play-circle-outline" size={22} color={theme.colors.onSurface} />
        <Text style={styles.title} accessibilityRole="header">
          {heading}
        </Text>
      </View>
      <Text style={styles.note}>{t("practice.microAnimationNote")}</Text>

      {phase === "playing" && cachedUri && PlayerWebView ? (
        <View style={styles.portrait}>
          <PlayerWebView
            source={{
              html: microAnimationPlayerHtml({ videoUri: cachedUri, title: heading }),
              baseUrl: cachedUri.slice(0, cachedUri.lastIndexOf("/") + 1),
            }}
            allowFileAccess
            allowFileAccessFromFileURLs
            allowsFullscreenVideo
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction
            javaScriptEnabled={false}
            domStorageEnabled={false}
            onError={() => setPhase("failed")}
            accessibilityLabel={t("practice.microAnimationPlayerLabel")}
            style={{ flex: 1, backgroundColor: "#0B0714" }}
          />
        </View>
      ) : showStatic ? (
        <>
          <View style={styles.portrait}>
            <Image
              source={images.finalFrame}
              style={styles.portraitImage}
              resizeMode="contain"
              accessibilityLabel={altText}
            />
          </View>
          <Text style={styles.note}>{t("practice.microAnimationStaticNote")}</Text>
          <Pressable
            onPress={() => setStoryboardFullscreen(true)}
            accessibilityRole="button"
            accessibilityLabel={storyboardAltText}
            accessibilityHint={t("practice.microAnimationStoryboardHint")}
            style={styles.storyboardThumb}
          >
            <Image
              source={images.storyboard}
              style={styles.portraitImage}
              resizeMode={"cover" as const}
              accessibilityLabel={storyboardAltText}
            />
          </Pressable>
        </>
      ) : (
        <Pressable
          onPress={() => void play()}
          accessibilityRole="button"
          accessibilityLabel={posterLabel}
          style={styles.portrait}
        >
          <Image
            source={images.poster}
            style={styles.portraitImage}
            resizeMode="contain"
            accessibilityLabel={altText}
          />
        </Pressable>
      )}

      {phase === "failed" ? (
        <Notice
          tone="warning"
          icon="alert-circle-outline"
          text={t("practice.microAnimationDownloadFailed")}
        />
      ) : null}
      {phase !== "playing" ? (
        <AppButton
          label={
            isDownloading
              ? t("practice.microAnimationDownloading")
              : phase === "failed"
                ? t("practice.microAnimationRetry")
                : playLabel
          }
          icon={cachedUri ? "play-circle-outline" : "download-outline"}
          variant="primary"
          busy={isDownloading}
          disabled={isDownloading}
          onPress={() => void play()}
          testID={playTestID}
        />
      ) : null}

      <AppButton
        label={t("practice.microAnimationTranscript")}
        icon="text-box-outline"
        variant="ghost"
        selected={transcriptOpen}
        onPress={() => setTranscriptOpen((open) => !open)}
        testID={transcriptTestID}
      />
      {transcriptOpen ? <Text style={styles.body}>{transcript}</Text> : null}

      {storyboardFullscreen ? (
        <Modal
          visible={storyboardFullscreen}
          animationType="none"
          onRequestClose={() => setStoryboardFullscreen(false)}
          accessibilityViewIsModal
        >
          <View style={styles.fullscreenRoot}>
            <ScrollView style={styles.fullscreenScroll}>
              <Image
                source={images.storyboard}
                style={styles.fullscreenImage}
                resizeMode="contain"
                accessibilityLabel={storyboardAltText}
              />
            </ScrollView>
            <Pressable
              onPress={() => setStoryboardFullscreen(false)}
              accessibilityRole="button"
              accessibilityLabel={t("common.imageCloseFullscreen")}
              style={styles.closeButton}
              hitSlop={8}
            >
              <Icon name="close" size={26} color={theme.colors.onSurface} />
            </Pressable>
          </View>
        </Modal>
      ) : null}
    </View>
  );
});
