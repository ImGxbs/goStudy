/**
 * Support diagram (Piloto A): original goStudy artwork shown ONLY
 * post-attempt (inside AnswerKeyView), clearly labeled as a
 * simplified support diagram — never an official exam figure.
 * Tap opens the shared fullscreen figure viewer (Pilot A3
 * shared-element flight + double-tap zoom, same motion language
 * as rich-text figures; local asset instead of a remote URI).
 * Only the viewer animation changed — when the diagram appears
 * (post-attempt only) is untouched.
 */
import { memo } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { supportDiagramById, type SupportDiagramId } from "../../assets/diagrams";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { FigureFullscreenViewer, useFigureViewer } from "../figure-viewer";
import { Icon } from "../icon";

const DIAGRAM_BACKDROP_COLOR = "#0B0B1A";

export const SupportDiagramView = memo(function SupportDiagramView({
  diagramId,
}: {
  diagramId: SupportDiagramId;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const diagram = supportDiagramById(diagramId);
  const viewer = useFigureViewer({ aspectRatio: diagram.width / diagram.height });
  const title = diagram.title[locale] ?? diagram.title["pt-BR"];
  const altText = diagram.altText[locale] ?? diagram.altText["pt-BR"];
  const heading = `${t("practice.supportDiagramLabel")}: ${title}`;
  const label = `${heading}. ${altText}`;
  const testID = `support-diagram-${diagram.id}`;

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
    image: {
      width: "100%",
      aspectRatio: diagram.width / diagram.height,
      borderRadius: theme.shape.medium,
    },
    closeButton: {
      minWidth: 48,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: theme.shape.large,
      backgroundColor: theme.colors.surfaceVariant,
    },
  });

  return (
    <View style={styles.container} testID={testID}>
      <View style={styles.header}>
        <Icon name="image-outline" size={22} color={theme.colors.onSurface} />
        <Text style={styles.title} accessibilityRole="header">
          {heading}
        </Text>
      </View>
      <Text style={styles.note}>{t("practice.supportDiagramNote")}</Text>
      <Pressable
        ref={viewer.originRef}
        onPress={viewer.open}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t("practice.supportDiagramOpenHint")}
        // Hidden (not unmounted) while the flight copy owns the
        // diagram, so two copies are never visible at once.
        style={viewer.inlineHidden ? { opacity: 0 } : null}
      >
        <Image
          source={diagram.image}
          style={styles.image}
          resizeMode="contain"
          accessibilityLabel={label}
        />
      </Pressable>
      <FigureFullscreenViewer
        controller={viewer}
        source={diagram.image}
        label={label}
        closeLabel={t("common.imageCloseFullscreen")}
        zoomHint={t("common.imageZoomHint")}
        backdropColor={DIAGRAM_BACKDROP_COLOR}
        cornerRadius={Math.min(theme.shape.medium, 16)}
        closeButtonStyle={styles.closeButton}
        closeIconColor={theme.colors.onSurface}
      />
    </View>
  );
});
