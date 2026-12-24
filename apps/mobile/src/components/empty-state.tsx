import {
  StyleSheet,
  View,
} from "react-native";
import { Text } from "./app-text";

import { Float } from "../motion";
import { useTheme, useTypography } from "../theme-context";
import { AppButton } from "./app-button";
import { Card } from "./card";
import { Icon, type IconName } from "./icon";

interface EmptyStateProps {
  title: string;
  body: string;
  icon?: IconName | undefined;
  actionLabel?: string | undefined;
  onAction?: (() => void | Promise<void>) | undefined;
}

/** Empty state that teaches the next step with one direct CTA. */
export function EmptyState({ title, body, icon, actionLabel, onAction }: EmptyStateProps) {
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
  return (
    <Card>
      <View style={styles.container}>
        {icon ? (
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
            <AppButton label={actionLabel} onPress={onAction} variant="cta" icon="plus" />
          </View>
        ) : null}
      </View>
    </Card>
  );
}
