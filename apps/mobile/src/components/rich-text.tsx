/**
 * Rich text renderer for question/flashcard content: plain text with
 * inline images (markdown image syntax or bare image URLs, including
 * legacy ENEM imports that stored bare links in the prompt) and
 * markdown tables rendered as real school-style tables (bold header,
 * borders, horizontal scroll when wide, cell bold/italic/math kept).
 *
 * Images are hosted externally and download on demand (Gabriel,
 * 2026-12-24: no preinstalled figures): the frame reserves its
 * aspect space before load (declared `![alt|800x600](url)` size,
 * else 4:3) so layout never jumps; the figure downloads ONCE into
 * the permanent cache and renders from that download (remote only
 * if the cache download fails); data saver (Wi-Fi-only fills while
 * off Wi-Fi) shows tap-to-load instead of auto-downloading;
 * failure shows an in-question retry, never a browser link; a
 * loaded figure taps open to a fullscreen zoom viewer. The raw
 * URL is never dumped into the reading flow.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { Text } from "./app-text";
import { FUNCTIONAL_GLASS } from "./glass-logic";
import { GlassSurface } from "./glass-surface";
import { useTranslation } from "react-i18next";

import {
  nodesHaveMath,
  parseMathText,
  RADICAL_SIGN,
  spokenMathNodes,
  type MathNode,
} from "../services/math-logic";
import {
  frameAspectAfterLoad,
  isRenderableImageUrl,
  limitPreviewImages,
  parseInlineFormatting,
  parseRichText,
  type InlineRun,
  type RichTable,
  reservedImageAspectRatio,
  reservedImageHeight,
  richTableCellAlignment,
  richTableColumnMinWidths,
  richTablePreview,
  richTextImageMaxHeight,
  stripInlineFormatting,
} from "../services/rich-text-logic";
import {
  cachedImageUri,
  ensureImageCached,
  forgetCachedImage,
  isImageAutoDownloadBlocked,
} from "../services/image-cache-service";
import { Entrance, usePressMotion } from "../motion";
import { FigureFullscreenViewer, useFigureViewer } from "./figure-viewer";
import { useTheme, useTypography } from "../theme-context";
import { Icon } from "./icon";

interface RichTextProps {
  text: string;
  /** Style for the text segments. */
  style?: StyleProp<TextStyle>;
  accessibilityRole?: "header" | "text" | undefined;
  /**
   * Clamp plain text with ellipsis (carousel cards); tap opens
   * full. Also marks a preview context for images: at most the
   * first figure, height-capped (see maxImageHeight).
   */
  numberOfLines?: number | undefined;
  /**
   * Explicit image height cap. Default: 440dp full rendering,
   * 120dp when numberOfLines marks a preview.
   */
  maxImageHeight?: number | undefined;
  /**
   * Package 2F: tapping the figure itself opens zoom. Only for
   * stem/support contexts — alternatives and flashcards keep the
   * tap for select/flip (expand pill still works there).
   */
  imageTapToExpand?: boolean | undefined;
}

const FULLSCREEN_CLOSE_COLOR = "#ffffff";
const FULLSCREEN_BACKDROP_COLOR = "#000000";

type RichImagePhase = "checking" | "tap-to-load" | "downloading" | "ready" | "failed";

function RichImage({
  url,
  alt,
  maxHeight,
  declaredWidth,
  declaredHeight,
  tapToExpand = false,
}: {
  url: string;
  alt: string | null;
  maxHeight: number;
  declaredWidth?: number | undefined;
  declaredHeight?: number | undefined;
  tapToExpand?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "selection" });
  const label = alt ?? t("common.imageAlt");

  // Reserve the frame before anything loads: declared size when the
  // markdown carries it, else 4:3. Height locks once the container
  // width is known; a loaded aspect close to the reservation keeps
  // it exactly (zero jump), a far one adjusts once for legibility.
  const [frameAspect, setFrameAspect] = useState(() =>
    reservedImageAspectRatio(declaredWidth, declaredHeight),
  );
  const aspectLockedRef = useRef(false);
  const [width, setWidth] = useState(0);
  const height = reservedImageHeight(width, maxHeight, frameAspect);

  // Cache once: render from the cache download result. The remote
  // URL is only a fallback when the cache download itself fails —
  // never a parallel second download beside ensureImageCached.
  const [localUri, setLocalUri] = useState<string | null>(
    () => cachedImageUri(url, "full") ?? cachedImageUri(url, "thumb"),
  );
  const [phase, setPhase] = useState<RichImagePhase>(() =>
    cachedImageUri(url, "full") || cachedImageUri(url, "thumb") ? "ready" : "checking",
  );
  const [imageLoaded, setImageLoaded] = useState(false);
  const [remoteFallback, setRemoteFallback] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Real (unclamped) figure aspect for the fullscreen flight:
  // the frame aspect is clamped for layout, but the contain rect
  // the flight lands on must match the displayed figure exactly.
  const [figureAspect, setFigureAspect] = useState(() =>
    declaredWidth && declaredHeight ? declaredWidth / declaredHeight : frameAspect,
  );
  const viewer = useFigureViewer({ aspectRatio: figureAspect });
  // One automatic corrupt-cache re-download, then the retry state:
  // a host serving non-image bytes must not loop download->error.
  const autoRedownloadRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const download = useCallback(async () => {
    if (!isRenderableImageUrl(url)) {
      setPhase("failed");
      return;
    }
    setPhase("downloading");
    setImageLoaded(false);
    const uri = await ensureImageCached(url, "full");
    if (!mountedRef.current) return;
    if (uri) {
      setLocalUri(uri);
      setRemoteFallback(false);
    } else {
      // Cache failed (offline, oversize, host error): one remote
      // attempt as fallback; its onError lands in the retry state.
      setRemoteFallback(true);
    }
    setAttempt((value) => value + 1);
    setPhase("ready");
  }, [url]);

  useEffect(() => {
    let cancelled = false;
    const full = cachedImageUri(url, "full");
    const thumb = cachedImageUri(url, "thumb");
    if (full || thumb) {
      setLocalUri(full ?? thumb);
      setPhase("ready");
      if (!full && thumb && isRenderableImageUrl(url)) {
        // Pack thumbnail on screen now; upgrade to the full figure
        // in the background (same aspect, no jump) unless data
        // saver blocks automatic downloads.
        void isImageAutoDownloadBlocked().then(async (blocked) => {
          if (blocked || cancelled) return;
          const uri = await ensureImageCached(url, "full");
          if (!cancelled && uri) setLocalUri(uri);
        });
      }
      return () => {
        cancelled = true;
      };
    }
    if (!isRenderableImageUrl(url)) {
      setPhase("failed");
      return;
    }
    setPhase("checking");
    void isImageAutoDownloadBlocked().then((blocked) => {
      if (cancelled) return;
      // Data saver: Wi-Fi-only fills while off Wi-Fi -> the student
      // decides with a tap; explicit tap/retry always downloads.
      if (blocked) setPhase("tap-to-load");
      else void download();
    });
    return () => {
      cancelled = true;
    };
  }, [url, download]);

  const retry = useCallback(() => {
    autoRedownloadRef.current = 0;
    const cached = cachedImageUri(url, "full") ?? cachedImageUri(url, "thumb");
    if (cached) {
      setLocalUri(cached);
      setRemoteFallback(false);
      setImageLoaded(false);
      setAttempt((value) => value + 1);
      setPhase("ready");
      return;
    }
    void download();
  }, [url, download]);

  const sourceUri = localUri ?? (remoteFallback ? url : null);
  const failedLabel = [t("common.imageLoadFailed"), t("common.imageRetry")].join(" ");
  const expandLabel = [label, t("common.imageOpenFullscreen")].join(". ");
  const imageKey = [sourceUri ?? "none", attempt].join(":");

  const styles = StyleSheet.create({
    frame: {
      borderRadius: theme.shape.large,
      backgroundColor: theme.colors.surfaceVariant,
      overflow: "hidden",
      width: "100%",
      // aspectRatio reserves the space before first layout; once
      // width is known the explicit height (same value) locks it.
      ...(width > 0 ? { height } : { aspectRatio: frameAspect, maxHeight }),
    },
    image: { width: "100%", height: "100%" },
    placeholder: {
      alignItems: "center",
      justifyContent: "center",
      gap: theme.spacing.sm,
      padding: theme.spacing.md,
    },
    placeholderText: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      lineHeight: typography.caption * typography.lineHeightMultiplier,
      textAlign: "center",
    },
    fallback: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      padding: theme.spacing.md,
    },
    fallbackText: {
      flex: 1,
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    retryText: {
      color: theme.colors.primary,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    expandButtonPosition: {
      position: "absolute",
      bottom: theme.spacing.sm,
      right: theme.spacing.sm,
    },
    expandButton: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: "rgba(0,0,0,0.62)",
    },
    expandLabel: { color: FULLSCREEN_CLOSE_COLOR, fontSize: 13, fontWeight: "800" },
    closeButton: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.55)",
    },
  });

  if (phase === "failed") {
    return (
      <Pressable
        {...press.handlers}
        onPress={retry}
        accessibilityRole="button"
        accessibilityLabel={failedLabel}
        style={{ minHeight: 48 }}
      >
        <Animated.View style={[styles.frame, styles.fallback, press.style]}>
          <Icon name="image-off-outline" size={26} color={theme.colors.onSurfaceMuted} />
          <Text style={styles.fallbackText}>{t("common.imageLoadFailed")}</Text>
          <Icon name="refresh" size={22} color={theme.colors.primary} />
          <Text style={styles.retryText}>{t("common.imageRetry")}</Text>
        </Animated.View>
      </Pressable>
    );
  }

  if (phase === "tap-to-load") {
    return (
      <Pressable
        {...press.handlers}
        onPress={() => void download()}
        accessibilityRole="button"
        accessibilityLabel={t("common.imageTapToLoad")}
        style={{ minHeight: 48 }}
      >
        <Animated.View
          style={[styles.frame, styles.placeholder, press.style]}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        >
          <Icon name="download-outline" size={26} color={theme.colors.onSurfaceMuted} />
          <Text style={styles.placeholderText}>{t("common.imageTapToLoad")}</Text>
        </Animated.View>
      </Pressable>
    );
  }

  const waiting = phase !== "ready" || !imageLoaded;
  // Package 2F: visible "Ampliar" pill on every loaded figure;
  // whole-figure tap only where the caller opts in (stem), never
  // in alternatives/flashcards where tap means select/flip.
  return (
    <Entrance>
      <View
        ref={viewer.originRef}
        // Hidden (not unmounted) while the flight copy owns the
        // figure, so two figures are never visible at once.
        style={[styles.frame, viewer.inlineHidden ? { opacity: 0 } : null]}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessibilityRole="image"
        accessibilityLabel={label}
      >
        {waiting ? (
          <View style={[styles.placeholder, StyleSheet.absoluteFill]}>
            <Icon name="image-outline" size={26} color={theme.colors.onSurfaceMuted} />
            <Text style={styles.placeholderText}>{t("common.imageLoading")}</Text>
          </View>
        ) : null}
        {sourceUri ? (
          <Image
            key={imageKey}
            source={{ uri: sourceUri }}
            style={styles.image}
            resizeMode="contain"
            accessibilityLabel={label}
            onLoad={(event) => {
              const { width: w, height: h } = event.nativeEvent.source;
              if (w > 0 && h > 0) setFigureAspect(w / h);
              if (!aspectLockedRef.current && w > 0 && h > 0) {
                aspectLockedRef.current = true;
                setFrameAspect((reserved) => frameAspectAfterLoad(reserved, w, h));
              }
              setImageLoaded(true);
            }}
            onError={() => {
              // A stale/corrupt cached file is forgotten and
              // re-downloaded; a remote failure is the
              // in-question retry state.
              if (localUri && !remoteFallback && autoRedownloadRef.current < 1) {
                autoRedownloadRef.current += 1;
                forgetCachedImage(url);
                setLocalUri(null);
                void download();
              } else {
                setPhase("failed");
              }
            }}
          />
        ) : null}
        {imageLoaded && sourceUri && tapToExpand ? (
          <Pressable
            onPress={viewer.open}
            accessibilityRole="button"
            accessibilityLabel={expandLabel}
            accessibilityHint={t("common.imageZoomHint")}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {imageLoaded && sourceUri ? (
          <Pressable
            onPress={viewer.open}
            accessibilityRole="button"
            accessibilityLabel={expandLabel}
            accessibilityHint={t("common.imageZoomHint")}
            style={styles.expandButtonPosition}
            hitSlop={4}
          >
            {/* Clear glass over media (Apple) + dark dimming fill;
                fallback specular/rim only — in-scroll, never native
                capture. */}
            <GlassSurface material={FUNCTIONAL_GLASS} style={styles.expandButton}>
              <Icon name="magnify" size={20} color={FULLSCREEN_CLOSE_COLOR} />
              <Text style={styles.expandLabel}>{t("common.imageExpandBadge")}</Text>
            </GlassSurface>
          </Pressable>
        ) : null}
      </View>
      {/* Pilot A3: shared-element flight to fullscreen (see
          figure-viewer.tsx). Mounted only while open: a
          figure-dense question mounts up to 8 RichImages, each
          previously carrying a Modal subtree. */}
      {sourceUri ? (
        <FigureFullscreenViewer
          controller={viewer}
          source={{ uri: sourceUri }}
          label={label}
          closeLabel={t("common.imageCloseFullscreen")}
          zoomHint={t("common.imageZoomHint")}
          backdropColor={FULLSCREEN_BACKDROP_COLOR}
          cornerRadius={16}
          closeButtonStyle={styles.closeButton}
          closeIconColor={FULLSCREEN_CLOSE_COLOR}
          glassClose
        />
      ) : null}
    </Entrance>
  );
}

/**
 * School-style math rendering with native components. Math glyphs use
 * the Android "serif" family (Noto Serif: Greek, \u2264 \u2265 \u2260 \u00b1 \u221e \u221a \u03c0
 * coverage, textbook italic variables) with per-glyph system fallback
 * (Noto Sans Symbols) for anything serif lacks \u2014 no bundled font, no
 * WebView, works in Expo Go. Fractions stack with a horizontal bar,
 * exponents raise, subscripts lower, roots carry an overline.
 */
const MATH_FONT = "serif";

interface MathStyle {
  fontSize: number;
  color?: ColorValue | undefined;
  fontWeight?: TextStyle["fontWeight"] | undefined;
  /** Inline emphasis from the booklet (**bold**, *italic*, <u>...). */
  italic?: boolean | undefined;
  underline?: boolean | undefined;
  strike?: boolean | undefined;
  code?: boolean | undefined;
}

/** RN style for one emphasis run; inherits size/color from parent. */
function inlineRunStyle(run: InlineRun): TextStyle {
  const decorations: string[] = [];
  if (run.underline) decorations.push("underline");
  if (run.strike) decorations.push("line-through");
  return {
    ...(run.bold ? { fontWeight: "700" as const } : null),
    ...(run.italic ? { fontStyle: "italic" as const } : null),
    ...(decorations.length > 0
      ? { textDecorationLine: decorations.join(" ") as TextStyle["textDecorationLine"] }
      : null),
    ...(run.code ? { fontFamily: "monospace" } : null),
  };
}

function MathNodes({ nodes, base }: { nodes: MathNode[]; base: MathStyle }) {
  return (
    <>
      {nodes.map((node, index) => (
        <MathNodeView key={index} node={node} base={base} />
      ))}
    </>
  );
}

function MathNodeView({ node, base }: { node: MathNode; base: MathStyle }) {
  const theme = useTheme();
  const small: MathStyle = { ...base, fontSize: Math.max(10, base.fontSize * 0.72) };
  const fracStyle: MathStyle = { ...base, fontSize: Math.max(11, base.fontSize * 0.88) };
  switch (node.kind) {
    case "text": {
      const isVariable = Boolean(node.math) && /^[a-zA-Z]$/.test(node.text.trim());
      return (
        <Text
          style={{
            fontSize: base.fontSize,
            color: base.color,
            fontWeight: base.fontWeight,
            ...(base.italic ? { fontStyle: "italic" as const } : null),
            ...(base.underline || base.strike
              ? {
                  textDecorationLine: [
                    base.underline ? "underline" : null,
                    base.strike ? "line-through" : null,
                  ]
                    .filter(Boolean)
                    .join(" ") as TextStyle["textDecorationLine"],
                }
              : null),
            ...(base.code && !node.math ? { fontFamily: "monospace" } : null),
            ...(node.math
              ? {
                  fontFamily: MATH_FONT,
                  fontStyle: isVariable || base.italic ? "italic" : "normal",
                }
              : null),
          }}
        >
          {node.text}
        </Text>
      );
    }
    case "frac":
      return (
        <View style={{ alignItems: "center", paddingHorizontal: 3, marginHorizontal: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 2 }}>
            <MathNodes nodes={node.numerator} base={fracStyle} />
          </View>
          <View
            style={{
              alignSelf: "stretch",
              height: 1.5,
              minWidth: 14,
              backgroundColor: base.color ?? theme.colors.onSurface,
              marginVertical: 1,
            }}
          />
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 2 }}>
            <MathNodes nodes={node.denominator} base={fracStyle} />
          </View>
        </View>
      );
    case "sup":
      return (
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <MathNodes nodes={node.base} base={base} />
          <View
            style={{ flexDirection: "row", alignItems: "center", marginTop: -base.fontSize * 0.18 }}
          >
            <MathNodes nodes={node.exponent} base={small} />
          </View>
        </View>
      );
    case "sub":
      return (
        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
          <MathNodes nodes={node.base} base={base} />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              marginBottom: -base.fontSize * 0.12,
            }}
          >
            <MathNodes nodes={node.subscript} base={small} />
          </View>
        </View>
      );
    case "sqrt":
      return (
        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
          {node.index ? (
            <View
              style={{ marginRight: -base.fontSize * 0.28, marginBottom: base.fontSize * 0.55 }}
            >
              <MathNodes nodes={node.index} base={small} />
            </View>
          ) : null}
          <Text
            style={{
              fontFamily: MATH_FONT,
              fontSize: base.fontSize * 1.15,
              color: base.color,
              lineHeight: base.fontSize * 1.3,
            }}
          >
            {RADICAL_SIGN}
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              borderTopWidth: 1.5,
              borderTopColor: base.color,
              paddingTop: 1,
              paddingHorizontal: 2,
              marginBottom: base.fontSize * 0.12,
            }}
          >
            <MathNodes nodes={node.content} base={base} />
          </View>
        </View>
      );
    case "group":
      return (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ fontFamily: MATH_FONT, fontSize: base.fontSize, color: base.color }}>
            {node.open}
          </Text>
          <MathNodes nodes={node.children} base={base} />
          <Text style={{ fontFamily: MATH_FONT, fontSize: base.fontSize, color: base.color }}>
            {node.close}
          </Text>
        </View>
      );
  }
}

/**
 * Split top-level nodes into wrap units. Prose is chunked into
 * ~64-char runs (one shrinkable Text each) instead of one native
 * View+Text per word: a long base text with one fraction used to
 * mount 800+ views. Math nodes stay atomic so fractions/scripts
 * never split.
 */
function wrapUnits(nodes: MathNode[]): MathNode[][] {
  const units: MathNode[][] = [];
  for (const node of nodes) {
    if (node.kind === "text" && !node.math) {
      let chunk = "";
      for (const part of node.text.split(/(\s+)/)) {
        if (!part) continue;
        if (chunk.length > 0 && chunk.length + part.length > 64) {
          units.push([{ kind: "text", text: chunk }]);
          chunk = part;
        } else {
          chunk += part;
        }
      }
      if (chunk) units.push([{ kind: "text", text: chunk }]);
    } else {
      units.push([node]);
    }
  }
  return units;
}

function MathText({
  text: value,
  style,
  accessibilityRole,
  numberOfLines,
  textAlign,
}: {
  text: string;
  style?: StyleProp<TextStyle> | undefined;
  accessibilityRole?: "header" | "text" | undefined;
  numberOfLines?: number | undefined;
  /** Table-cell alignment; prose keeps the caller's style alignment. */
  textAlign?: "left" | "center" | "right" | undefined;
}) {
  const { i18n } = useTranslation();
  const typography = useTypography();
  // Booklet emphasis first (**bold**, *italic*, <u>...), math inside
  // each run: a bold stem with a fraction keeps both, faithfully.
  const runs = useMemo(() => parseInlineFormatting(value), [value]);
  const runNodes = useMemo(() => runs.map((run) => parseMathText(run.text)), [runs]);
  const hasMath = runNodes.some((nodes) => nodesHaveMath(nodes));
  if (!hasMath) {
    return (
      <Text
        style={textAlign ? [style, { textAlign }] : style}
        accessibilityRole={accessibilityRole}
        numberOfLines={numberOfLines}
        ellipsizeMode={numberOfLines ? "tail" : undefined}
      >
        {runs.map((run, index) =>
          run.bold || run.italic || run.underline || run.strike || run.code ? (
            <Text key={index} style={inlineRunStyle(run)}>
              {run.text}
            </Text>
          ) : (
            run.text
          ),
        )}
      </Text>
    );
  }
  const flat = StyleSheet.flatten(style) ?? {};
  const base: MathStyle = {
    fontSize: typeof flat.fontSize === "number" ? flat.fontSize : typography.questionStem,
    color: flat.color,
    fontWeight: flat.fontWeight,
  };
  const spoken = runNodes
    .map((nodes) => spokenMathNodes(nodes, i18n.language))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return (
    <View
      accessible
      accessibilityRole={accessibilityRole === "header" ? "header" : "text"}
      accessibilityLabel={spoken}
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        rowGap: 2,
        ...(textAlign === "center"
          ? { justifyContent: "center" as const }
          : textAlign === "right"
            ? { justifyContent: "flex-end" as const }
            : null),
        ...(numberOfLines
          ? {
              maxHeight:
                numberOfLines *
                (typeof flat.lineHeight === "number" ? flat.lineHeight : base.fontSize * 1.45),
              overflow: "hidden" as const,
            }
          : null),
      }}
    >
      {runs.flatMap((run, runIndex) => {
        const runBase: MathStyle = {
          ...base,
          ...(run.bold ? { fontWeight: "700" as const } : null),
          italic: run.italic,
          underline: run.underline,
          strike: run.strike,
          code: run.code,
        };
        return wrapUnits(runNodes[runIndex] ?? []).map((unit, unitIndex) => (
          <View
            key={[runIndex, unitIndex].join("-")}
            style={{ flexDirection: "row", alignItems: "center", flexShrink: 1, minWidth: 0 }}
          >
            <MathNodes nodes={unit} base={runBase} />
          </View>
        ));
      })}
    </View>
  );
}

const RICH_TABLE_SCROLL_TEST_ID = "rich-table-scroll";

/**
 * School-style table: bold header on a tonal surface, hairline
 * borders on every cell, zebra body rows, columns sharing the
 * width equally but never below their content minimum — a wide
 * table (8 columns in the bank) scrolls horizontally instead of
 * crushing cells or overflowing the question card. Cells go
 * through MathText, so booklet bold/italic and school math inside
 * a cell render exactly as in the stem. TalkBack reads one label
 * per row ("Linha 2: Planetas: Mercúrio; Distância…: 0,39"), the
 * header row first with the table summary; the visual cells are
 * hidden from the a11y tree so nothing is read twice or as pipes.
 */
function RichTableView({
  table,
  style,
  preview,
}: {
  table: RichTable;
  style?: StyleProp<TextStyle> | undefined;
  preview: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const minWidths = useMemo(() => richTableColumnMinWidths(table), [table]);
  const { rows, hiddenRows } = richTablePreview(table, preview);
  const flat = StyleSheet.flatten(style) ?? {};
  // Cells sit one step below the stem size (school tables are
  // denser than prose), clamped so alternatives/previews stay
  // legible and a display style never blows the table up.
  const cellFontSize = Math.min(
    16,
    Math.max(13, (typeof flat.fontSize === "number" ? flat.fontSize : typography.body) - 1),
  );
  const cellStyle: TextStyle = {
    color: flat.color ?? theme.colors.onSurface,
    fontSize: cellFontSize,
    lineHeight: cellFontSize * 1.35,
    ...(flat.fontFamily ? { fontFamily: flat.fontFamily } : null),
  };
  const headerName = (column: number) =>
    stripInlineFormatting(table.header[column] ?? "").trim() ||
    t("common.tableColumn", { number: column + 1 });
  const summary = t("common.tableSummary", {
    columns: table.header.length,
    rows: table.rows.length,
  });
  const headerLabel = [
    summary,
    table.header.map((_, column) => headerName(column)).join(", "),
  ].join(". ");
  const rowLabel = (row: string[], rowIndex: number) =>
    [
      t("common.tableRow", { number: rowIndex + 1 }),
      row
        .map((cell, column) => {
          const value = stripInlineFormatting(cell).trim();
          return value ? `${headerName(column)}: ${value}` : null;
        })
        .filter(Boolean)
        .join("; "),
    ]
      .filter(Boolean)
      .join(": ");

  const renderRow = (cells: string[], rowIndex: number, header: boolean) => (
    <View
      key={header ? "header" : rowIndex}
      accessible
      accessibilityRole={header ? "header" : "text"}
      accessibilityLabel={header ? headerLabel : rowLabel(cells, rowIndex)}
      style={{
        flexDirection: "row",
        alignItems: "stretch",
        backgroundColor: header
          ? theme.colors.surfaceVariant
          : rowIndex % 2 === 1
            ? theme.colors.surfaceContainerLow
            : "transparent",
        borderBottomWidth: header || rowIndex < rows.length - 1 || hiddenRows > 0 ? 1 : 0,
        borderBottomColor: header ? theme.colors.outline : theme.colors.outlineVariant,
      }}
    >
      {cells.map((cell, column) => {
        const alignment = richTableCellAlignment(table, column, cell, header);
        return (
          <View
            key={column}
            // The row label above is the spoken form; visual cells
            // (incl. math subtrees) stay out of the a11y tree.
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{
              flex: 1,
              minWidth: minWidths[column] ?? 64,
              justifyContent: "center",
              paddingHorizontal: theme.spacing.sm,
              paddingVertical: theme.spacing.sm - 2,
              borderRightWidth: column < cells.length - 1 ? 1 : 0,
              borderRightColor: theme.colors.outlineVariant,
            }}
          >
            <MathText
              text={cell}
              textAlign={alignment}
              style={header ? [cellStyle, { fontWeight: "700" as const }] : cellStyle}
            />
          </View>
        );
      })}
    </View>
  );

  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: theme.colors.outline,
        borderRadius: theme.shape.medium,
        overflow: "hidden",
        backgroundColor: theme.colors.surface,
      }}
    >
      <ScrollView
        horizontal
        nestedScrollEnabled
        // Preview cards (carousel/folded text) must not trap the
        // parent swipe; the opened question scrolls the table.
        scrollEnabled={!preview}
        testID={RICH_TABLE_SCROLL_TEST_ID}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <View style={{ flex: 1 }}>
          {renderRow(table.header, -1, true)}
          {rows.map((row, rowIndex) => renderRow(row, rowIndex, false))}
          {hiddenRows > 0 ? (
            <Text
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.caption,
                lineHeight: typography.caption * typography.lineHeightMultiplier,
                textAlign: "center",
                paddingVertical: theme.spacing.sm - 2,
              }}
            >
              {t("common.tableMoreRows", { count: hiddenRows })}
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

/**
 * Memoized: flashcard rows/carousel cards re-render for unrelated
 * state (typing, busy, grading) and RichText re-parsed rich/math
 * text for every visible card each time. Callers pass stable style
 * objects (memoized StyleSheets), so identical text skips render.
 */
export const RichText = memo(function RichText({
  text,
  style,
  accessibilityRole,
  numberOfLines,
  maxImageHeight,
  imageTapToExpand = false,
}: RichTextProps) {
  const theme = useTheme();
  const preview = numberOfLines !== undefined;
  const imageMaxHeight = richTextImageMaxHeight(numberOfLines, maxImageHeight);
  const segments = useMemo(() => limitPreviewImages(parseRichText(text), preview), [text, preview]);
  const imageCount = segments.filter((segment) => segment.kind === "image").length;
  const hasBlocks = segments.some((segment) => segment.kind !== "text");
  // Height budget per text, not per image (COTUCA audit 2026-12-26):
  // one alternative can stack 4 figure crops; capping each at the
  // full maxHeight made 600dp+ alternatives and giant layers.
  const perImageMaxHeight =
    imageCount <= 1
      ? imageMaxHeight
      : Math.max(80, Math.floor((imageMaxHeight * 1.5) / imageCount));

  if (!hasBlocks) {
    return (
      <MathText
        text={text}
        style={style}
        accessibilityRole={accessibilityRole}
        numberOfLines={numberOfLines}
      />
    );
  }

  return (
    <View style={{ gap: theme.spacing.sm }}>
      {segments.map((segment, index) =>
        segment.kind === "image" ? (
          <RichImage
            key={[index, segment.url].join(":")}
            url={segment.url}
            alt={segment.alt}
            maxHeight={perImageMaxHeight}
            declaredWidth={segment.width}
            declaredHeight={segment.height}
            tapToExpand={imageTapToExpand && !preview}
          />
        ) : segment.kind === "table" ? (
          <RichTableView key={index} table={segment} style={style} preview={preview} />
        ) : segment.text.trim().length > 0 ? (
          <MathText
            key={index}
            text={segment.text.trim()}
            style={style}
            accessibilityRole={accessibilityRole}
            numberOfLines={numberOfLines}
          />
        ) : null,
      )}
    </View>
  );
});
