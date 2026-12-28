/**
 * Support diagram (Piloto A): original goStudy artwork shown ONLY
 * post-attempt (inside AnswerKeyView), clearly labeled as a
 * simplified support diagram — never an official exam figure.
 * Tap opens a fullscreen viewer (the rich-text figure viewer only
 * handles remote URIs, so this is a small local-asset equivalent:
 * pinch zoom on iOS, full-width contain on Android).
 */
import { memo, useState } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { supportDiagramById, type SupportDiagramId } from "../../assets/diagrams";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { Icon } from "../icon";

export const SupportDiagramView = memo(function SupportDiagramView({
  diagramId,
}: {
  diagramId: SupportDiagramId;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [fullscreen, setFullscreen] = useState(false);
  const diagram = supportDiagramById(diagramId);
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
    fullscreenRoot: { flex: 1, backgroundColor: "#0B0B1A" },
    fullscreenScroll: { flex: 1 },
    fullscreenContent: { flexGrow: 1, justifyContent: "center" },
    fullscreenImage: { width: "100%", aspectRatio: diagram.width / diagram.height },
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
        onPress={() => setFullscreen(true)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t("practice.supportDiagramOpenHint")}
      >
        <Image
          source={diagram.image}
          style={styles.image}
          resizeMode="contain"
          accessibilityLabel={label}
        />
      </Pressable>
      {fullscreen ? (
        <Modal
          visible={fullscreen}
          animationType="none"
          onRequestClose={() => setFullscreen(false)}
          accessibilityViewIsModal
        >
          <View style={styles.fullscreenRoot}>
            <ScrollView
              style={styles.fullscreenScroll}
              contentContainerStyle={styles.fullscreenContent}
              maximumZoomScale={3}
              minimumZoomScale={1}
              centerContent
              bouncesZoom
            >
              <Image
                source={diagram.image}
                style={styles.fullscreenImage}
                resizeMode="contain"
                accessibilityLabel={label}
              />
            </ScrollView>
            <Pressable
              onPress={() => setFullscreen(false)}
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
