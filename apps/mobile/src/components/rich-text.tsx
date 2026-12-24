/**
 * Rich text renderer for question/flashcard content: plain text with
 * inline images (markdown image syntax or bare image URLs, including
 * legacy ENEM imports that stored bare links in the prompt).
 *
 * Images are remote: loading shows a placeholder, failure/offline
 * shows a tappable fallback that opens the link — layout never
 * breaks and the raw URL is never dumped into the reading flow.
 * Aspect ratio is measured from the loaded image (sensible default
 * before that), width follows the container, height is capped.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { Text } from "./app-text";
import { useTranslation } from "react-i18next";

import {
  nodesHaveMath,
  parseMathText,
  RADICAL_SIGN,
  spokenMathNodes,
  type MathNode,
} from "../services/math-logic";
import {
  limitPreviewImages,
  parseRichText,
  richTextImageMaxHeight,
} from "../services/rich-text-logic";
import { cachedImageUri, ensureImageCached } from "../services/image-cache-service";
import { Entrance, usePressMotion } from "../motion";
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
}

function RichImage({
  url,
  alt,
  maxHeight,
}: {
  url: string;
  alt: string | null;
  maxHeight: number;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const [aspectRatio, setAspectRatio] = useState(4 / 3);
  const [width, setWidth] = useState(0);
  const press = usePressMotion({ haptic: "selection" });
  // Light bank, images on demand: cached figure (full, else pack
  // thumbnail) renders offline; a remote figure downloads once into
  // the permanent cache in the background for every future view.
  const [localUri, setLocalUri] = useState<string | null>(
    () => cachedImageUri(url, "full") ?? cachedImageUri(url, "thumb"),
  );
  useEffect(() => {
    let cancelled = false;
    if (!cachedImageUri(url, "full")) {
      void ensureImageCached(url, "full").then((uri) => {
        if (!cancelled && uri) setLocalUri(uri);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [url]);

  const height = width > 0 ? Math.min(width / aspectRatio, maxHeight) : Math.min(180, maxHeight);
  const label = alt ?? t("common.imageAlt");

  const styles = StyleSheet.create({
    frame: {
      borderRadius: theme.shape.large,
      backgroundColor: theme.colors.surfaceVariant,
      overflow: "hidden",
      minHeight: 48,
    },
    image: { width: "100%", height },
    placeholder: {
      height,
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
      minHeight: 64,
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
  });

  if (status === "failed") {
    return (
      <Pressable
        {...press.handlers}
        onPress={() => void Linking.openURL(url).catch(() => undefined)}
        accessibilityRole="link"
        accessibilityLabel={t("common.imageLoadFailed")}
      >
        <Animated.View style={[styles.frame, styles.fallback, press.style]}>
          <Icon name="image-off-outline" size={26} color={theme.colors.onSurfaceMuted} />
          <Text style={styles.fallbackText}>{t("common.imageLoadFailed")}</Text>
          <Icon name="open-in-new" size={22} color={theme.colors.onSurfaceMuted} />
        </Animated.View>
      </Pressable>
    );
  }

  return (
    <Entrance>
      <View
        style={styles.frame}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessibilityRole="image"
        accessibilityLabel={label}
      >
        {status === "loading" ? (
          <View style={[styles.placeholder, StyleSheet.absoluteFill]}>
            <ActivityIndicator color={theme.colors.primary} />
            <Text style={styles.placeholderText}>{t("common.imageLoading")}</Text>
          </View>
        ) : null}
        <Image
          source={{ uri: localUri ?? url }}
          style={styles.image}
          resizeMode="contain"
          accessibilityLabel={label}
          onLoad={(event) => {
            const { width: w, height: h } = event.nativeEvent.source;
            if (w > 0 && h > 0) {
              setAspectRatio(Math.min(2.5, Math.max(0.4, w / h)));
            }
            setStatus("loaded");
          }}
          onError={() => setStatus("failed")}
        />
      </View>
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
  color?: string | undefined;
  fontWeight?: TextStyle["fontWeight"] | undefined;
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
            ...(node.math
              ? { fontFamily: MATH_FONT, fontStyle: isVariable ? "italic" : "normal" }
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

/** Split top-level nodes into wrap units (words stay whole). */
function wrapUnits(nodes: MathNode[]): MathNode[][] {
  const units: MathNode[][] = [];
  for (const node of nodes) {
    if (node.kind === "text" && !node.math) {
      for (const part of node.text.split(/(\s+)/)) {
        if (part) units.push([{ kind: "text", text: part }]);
      }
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
}: {
  text: string;
  style?: StyleProp<TextStyle> | undefined;
  accessibilityRole?: "header" | "text" | undefined;
  numberOfLines?: number | undefined;
}) {
  const { i18n } = useTranslation();
  const typography = useTypography();
  const nodes = useMemo(() => parseMathText(value), [value]);
  if (!nodesHaveMath(nodes)) {
    return (
      <Text
        style={style}
        accessibilityRole={accessibilityRole}
        numberOfLines={numberOfLines}
        ellipsizeMode={numberOfLines ? "tail" : undefined}
      >
        {value}
      </Text>
    );
  }
  const flat = StyleSheet.flatten(style) ?? {};
  const base: MathStyle = {
    fontSize: typeof flat.fontSize === "number" ? flat.fontSize : typography.questionStem,
    color: typeof flat.color === "string" ? flat.color : undefined,
    fontWeight: flat.fontWeight,
  };
  return (
    <View
      accessible
      accessibilityRole={accessibilityRole === "header" ? "header" : "text"}
      accessibilityLabel={spokenMathNodes(nodes, i18n.language)}
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        rowGap: 2,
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
      {wrapUnits(nodes).map((unit, index) => (
        <View key={index} style={{ flexDirection: "row", alignItems: "center" }}>
          <MathNodes nodes={unit} base={base} />
        </View>
      ))}
    </View>
  );
}

export function RichText({
  text,
  style,
  accessibilityRole,
  numberOfLines,
  maxImageHeight,
}: RichTextProps) {
  const theme = useTheme();
  const preview = numberOfLines !== undefined;
  const imageMaxHeight = richTextImageMaxHeight(numberOfLines, maxImageHeight);
  const segments = useMemo(() => limitPreviewImages(parseRichText(text), preview), [text, preview]);
  const hasImages = segments.some((segment) => segment.kind === "image");

  if (!hasImages) {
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
            maxHeight={imageMaxHeight}
          />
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
}
