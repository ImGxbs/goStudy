import { Component, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-text";
import { AppBrandIcon } from "./app-brand-icon";
import { useTranslation } from "react-i18next";

import { getTheme } from "@study-platform/theme";

import { logDiagnostic } from "../services/diagnostics-service";
import { useUiStore } from "../store/ui-store";
import { SAFE_FALLBACK_THEME_ID, shouldOfferSafeTheme } from "./glass-logic";

/**
 * Stage 9 crash safety: a render error must never leave a white (or
 * black) dead screen. The fallback paints the app background, explains
 * in the user's language that local data is safe, and offers a retry
 * that remounts the tree. It deliberately depends only on static theme
 * tokens + i18n (no store/DB), so it works even if those are what broke.
 */
const theme = getTheme("initial-dark");

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  const themeId = useUiStore((state) => state.themeId);
  const setThemeId = useUiStore((state) => state.setThemeId);
  // Crash-loop escape: if a theme (e.g. Liquid Glass) is what keeps
  // breaking rendering, one tap returns to the goStudy theme and
  // persists it, so the next launch is safe too. Persistence is a
  // dynamic import so this fallback never depends on the DB layer.
  const useSafeTheme = () => {
    setThemeId(SAFE_FALLBACK_THEME_ID);
    void import("../services/settings-service")
      .then((service) => service.saveSettings({ themeId: SAFE_FALLBACK_THEME_ID }))
      .catch(() => undefined)
      .finally(onRetry);
  };
  return (
    <View style={styles.root}>
      <AppBrandIcon size={72} />
      <Text style={styles.title} accessibilityRole="header">
        {t("errorBoundary.title")}
      </Text>
      <Text style={styles.body}>{t("errorBoundary.body")}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("errorBoundary.retry")}
        onPress={onRetry}
        style={styles.button}
      >
        <Text style={styles.buttonText}>{t("errorBoundary.retry")}</Text>
      </Pressable>
      {shouldOfferSafeTheme(themeId) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("errorBoundary.safeTheme")}
          onPress={useSafeTheme}
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryButtonText}>{t("errorBoundary.safeTheme")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    // Local-only app: no crash reporting service (offline-first, no
    // account). M10: sanitized entry in the on-device diagnostics
    // log, exportable only on explicit user tap in Settings.
    console.error("[goStudy] render error", error);
    logDiagnostic("error", "render_error", error);
  }

  render() {
    if (this.state.failed) {
      return <ErrorFallback onRetry={() => this.setState({ failed: false })} />;
    }
    return this.props.children;
  }
}

// Static-theme tokens (no hooks: the fallback must render even if
// the theme/store layer is what broke), so type sizes still follow
// the theme scale instead of raw 24/16 literals.
const typography = theme.typography;
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
  },
  title: {
    color: theme.colors.onSurface,
    fontSize: typography.title,
    lineHeight: typography.title * 1.15,
    fontWeight: "700",
    textAlign: "center",
  },
  body: {
    color: theme.colors.onSurfaceVariant ?? theme.colors.onSurface,
    fontSize: typography.body,
    lineHeight: typography.body * typography.lineHeightMultiplier,
    textAlign: "center",
  },
  button: {
    minHeight: 56,
    minWidth: 200,
    maxWidth: "100%",
    borderRadius: theme.shape.button,
    backgroundColor: theme.colors.ctaSurface,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing.xl,
  },
  buttonText: {
    color: theme.colors.onCtaSurface,
    fontSize: typography.body,
    lineHeight: typography.body * typography.lineHeightMultiplier,
    fontWeight: "700",
    textAlign: "center",
  },
  secondaryButton: {
    minHeight: 56,
    minWidth: 200,
    maxWidth: "100%",
    borderRadius: theme.shape.button,
    borderWidth: 1,
    borderColor: theme.colors.outline,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing.xl,
  },
  secondaryButtonText: {
    color: theme.colors.onSurface,
    fontSize: typography.body,
    lineHeight: typography.body * typography.lineHeightMultiplier,
    fontWeight: "700",
    textAlign: "center",
  },
});
