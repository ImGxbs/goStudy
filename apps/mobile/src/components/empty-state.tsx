import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "./app-text";

import { emptyStateArtImage, type EmptyStateArtId } from "../assets/empty-states";
import { Float } from "../motion";
import { useTheme, useTypography } from "../theme-context";
import { AppButton } from "./app-button";
import { Card } from "./card";
import { Icon, type IconName } from "./icon";

export { EMPTY_STATE_ART, type EmptyStateArtId } from "../assets/empty-states";

/**
 * Decorative empty-state illustration (Piloto C B, frente 2).
 * The art is content on the neutral card — no glass, no theme
 * recolor — and static, so reduced motion needs no variant.
 * Screen readers skip it: title/body/CTA beside it already say
 * everything (full alt text lives in the asset registry).
 */
export function EmptyStateIllustration({
  id,
  height = 156,
  style,
}: {
  id: EmptyStateArtId;
  /** Rendered height in dp; width follows the art's 4:3 aspect. */
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const testID = ["empty-state-art", id].join("-");
  return (
    <View
      style={[{ alignSelf: "center" }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        testID={testID}
        source={emptyStateArtImage(id)}
        accessible={false}
        resizeMode="contain"
        style={{
          width: Math.round((height * 4) / 3),
          height,
          borderRadius: theme.shape.large,
        }}
      />
    </View>
  );
}

interface EmptyStateProps {
  title: string;
  body: string;
  icon?: IconName | undefined;
  /**
   * Optional bundled illustration for the honest empty states
   * (Piloto C B). Wins over `icon`; decorative for screen
   * readers because title/body/CTA carry the meaning.
   */
  illustration?: EmptyStateArtId | undefined;
  /** Illustration height in dp (default 156; compact embeds pass less). */
  illustrationHeight?: number | undefined;
  actionLabel?: string | undefined;
  actionIcon?: IconName | undefined;
  onAction?: (() => void | Promise<void>) | undefined;
  /** Embed inside an existing card instead of rendering its own. */
  bare?: boolean | undefined;
}

/** Empty state that teaches the next step with one direct CTA. */
export function EmptyState({
  title,
  body,
  icon,
  illustration,
  illustrationHeight,
  actionLabel,
  actionIcon = "plus",
  onAction,
  bare = false,
}: EmptyStateProps) {
  const theme = useTheme();
  const typography = useTypography();
  const styles = StyleSheet.create({
    container: { gap: theme.spacing.sm, alignItems: "flex-start" },
    iconBadge: {
      width: 52,
      height: 52,
      borderRadius: theme.shape.large,
      backgroundColor: theme.colors.islandSelected,
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * 1.2,
      fontWeight: "800",
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    action: { marginTop: theme.spacing.sm, alignSelf: "stretch" },
  });
  const content = (
    <View style={styles.container}>
      {illustration ? (
        <EmptyStateIllustration
          id={illustration}
          {...(illustrationHeight !== undefined ? { height: illustrationHeight } : {})}
          style={{ alignSelf: "center" }}
        />
      ) : icon ? (
        <Float>
          <View style={styles.iconBadge}>
            <Icon name={icon} size={26} color={theme.colors.onIslandSelected} />
          </View>
        </Float>
      ) : null}
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
      {actionLabel && onAction ? (
        <View style={styles.action}>
          <AppButton label={actionLabel} onPress={onAction} variant="cta" icon={actionIcon} />
        </View>
      ) : null}
    </View>
  );
  return bare ? content : <Card>{content}</Card>;
}
