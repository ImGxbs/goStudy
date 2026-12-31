/**
 * "Limpar banco local" (Gabriel, 2026-12-31) — risk-zone
 * section of Meus dados A+B, its only address. Real counts/
 * sizes before, confirm sheet naming deleted vs kept with
 * Cancel first and the destructive action separated, factory
 * state disabled. Logic lives in clear-local-bank-service;
 * this component only renders and confirms.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  clearLocalBank,
  loadLocalBankClearSummary,
  type ClearLocalBankResult,
  type FetchedBankCounts,
} from "../../practice/clear-local-bank-service";
import { clearResultBytesFreed } from "../../practice/clear-local-bank-logic";
import { formatCacheSize } from "../../services/device-profile-logic";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { GlassSheet } from "../glass-sheet";
import { SectionHeader } from "../section-header";

const CLEAR_ICON = "delete-outline" as const;
const CLEAR_TEST_ID = "clear-local-bank";
const CLEAR_CANCEL_TEST_ID = "clear-local-bank-cancel";
const CLEAR_CONFIRM_TEST_ID = "clear-local-bank-confirm";

export function ClearLocalBankSection({
  fetchedCounts,
  refreshKey = 0,
  onCleared,
}: {
  fetchedCounts: FetchedBankCounts;
  /** Bump to re-read disk counts (pack check, cache clear…). */
  refreshKey?: number;
  onCleared?: (() => void) | undefined;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearResult, setClearResult] = useState<ClearLocalBankResult | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Real downloaded footprint (packs + figures read from disk,
  // fetched counts from the offline pack snapshot).
  const clearSummary = useMemo(
    () => loadLocalBankClearSummary(fetchedCounts),
    // refreshKey/clearResult force a fresh disk read after
    // checks and right after clearing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fetchedCounts, refreshKey, clearResult],
  );

  const runClear = () => {
    if (clearing) return;
    setClearing(true);
    void clearLocalBank(fetchedCounts)
      .then((result) => {
        if (mounted.current) {
          setClearResult(result);
          setClearOpen(false);
        }
        onCleared?.();
      })
      .catch((error) => logBestEffortFailure("clear_local_bank_failed", error))
      .finally(() => {
        if (mounted.current) setClearing(false);
      });
  };

  const styles = StyleSheet.create({
    group: { gap: theme.spacing.sm },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    strong: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    bullet: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      paddingLeft: theme.spacing.sm,
    },
    sheetTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    sheetScroll: { maxHeight: 520 },
    sheetBody: { gap: theme.spacing.sm, paddingBottom: theme.spacing.xs },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.colors.divider,
      marginVertical: theme.spacing.xs,
    },
  });

  const formatCount = (value: number) => new Intl.NumberFormat(i18n.language).format(value);
  const sizeLabel = (bytes: number): string => {
    const { value, unit } = formatCacheSize(bytes);
    const formatted = new Intl.NumberFormat(i18n.language, {
      maximumFractionDigits: 1,
    }).format(value);
    return `${formatted} ${unit}`;
  };

  const clearLines = [
    ...(clearSummary.lines.packs
      ? [
          clearSummary.packQuestionCount > 0
            ? t("contentPack.clearPackLine", {
                version: clearSummary.packVersion,
                count: formatCount(clearSummary.packQuestionCount),
                size: sizeLabel(clearSummary.packBytes),
              })
            : t("contentPack.clearPackLinePlain", {
                version: clearSummary.packVersion,
                size: sizeLabel(clearSummary.packBytes),
              }),
        ]
      : []),
    ...(clearSummary.lines.stalePackFiles
      ? [t("contentPack.clearStaleLine", { size: sizeLabel(clearSummary.packBytes) })]
      : []),
    ...(clearSummary.lines.figures
      ? [
          t("contentPack.clearFiguresLine", {
            count: formatCount(clearSummary.figureCount),
            size: sizeLabel(clearSummary.figureBytes),
          }),
        ]
      : []),
    ...(clearSummary.lines.fetched
      ? [
          t("contentPack.clearFetchedLine", {
            count: formatCount(clearSummary.fetchedClearable),
            size: sizeLabel(clearSummary.fetchedClearableBytes),
          }),
        ]
      : []),
  ];

  return (
    <View style={styles.group}>
      <SectionHeader icon={CLEAR_ICON} title={t("contentPack.clearTitle")} />
      {clearResult && clearResult.failures.length === 0 ? (
        <>
          <Text style={styles.strong} accessibilityLiveRegion="polite">
            {t("contentPack.clearDone", { seed: formatCount(clearResult.seedCount) })}
          </Text>
          <Text style={styles.body}>
            {t("contentPack.clearDoneDetail", {
              packs: formatCount(clearResult.packQuestionsRemoved),
              figures: formatCount(clearResult.figuresRemoved),
              fetched: formatCount(clearResult.fetchedRemoved),
              size: sizeLabel(clearResultBytesFreed(clearResult)),
            })}
          </Text>
          <Text style={styles.body}>{t("contentPack.clearDoneNext")}</Text>
        </>
      ) : null}
      {clearResult && clearResult.failures.length > 0 ? (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t("contentPack.clearPartial")}
        </Text>
      ) : null}
      {clearSummary.isFactory ? (
        <>
          <Text style={styles.body}>
            {t("contentPack.clearFactory", { count: formatCount(clearSummary.seedCount) })}
          </Text>
          <AppButton
            label={t("contentPack.clearAction")}
            icon={CLEAR_ICON}
            variant="danger"
            disabled
            testID={CLEAR_TEST_ID}
            onPress={() => undefined}
          />
        </>
      ) : (
        <>
          <Text style={styles.body}>{t("contentPack.clearBody")}</Text>
          {clearLines.map((line) => (
            <Text key={line} style={styles.bullet}>
              {["•", line].join(" ")}
            </Text>
          ))}
          {clearSummary.lines.preserved ? (
            <Text style={styles.bullet}>
              {[
                "•",
                t("contentPack.clearPreservedLine", {
                  count: formatCount(clearSummary.fetchedPreserved),
                }),
              ].join(" ")}
            </Text>
          ) : null}
          <Text style={styles.strong}>
            {t("contentPack.clearTotalLine", {
              size: sizeLabel(clearSummary.removableBytes),
            })}
          </Text>
          <AppButton
            label={t("contentPack.clearAction")}
            icon={CLEAR_ICON}
            variant="danger"
            testID={CLEAR_TEST_ID}
            onPress={() => setClearOpen(true)}
          />
        </>
      )}
      <GlassSheet
        visible={clearOpen}
        onClose={() => {
          if (!clearing) setClearOpen(false);
        }}
        closeLabel={t("ui.close")}
      >
        <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
          <View style={styles.sheetBody}>
            <Text style={styles.sheetTitle} accessibilityRole="header">
              {t("contentPack.clearConfirmTitle")}
            </Text>
            <Text style={styles.strong}>{t("contentPack.clearConfirmDeleted")}</Text>
            {clearLines.map((line) => (
              <Text key={line} style={styles.bullet}>
                {["•", line].join(" ")}
              </Text>
            ))}
            <Text style={styles.strong}>{t("contentPack.clearConfirmKept")}</Text>
            {[
              t("contentPack.clearKeptProgress"),
              t("contentPack.clearKeptFavorites"),
              t("contentPack.clearKeptFlashcards"),
              t("contentPack.clearKeptOwn"),
              t("contentPack.clearKeptSeed", { count: formatCount(clearSummary.seedCount) }),
            ].map((line) => (
              <Text key={line} style={styles.bullet}>
                {["•", line].join(" ")}
              </Text>
            ))}
            <Text style={styles.body}>{t("contentPack.clearPausedNote")}</Text>
            <AppButton
              label={t("contentPack.clearCancel")}
              variant="tonal"
              disabled={clearing}
              testID={CLEAR_CANCEL_TEST_ID}
              onPress={() => setClearOpen(false)}
            />
            <View style={styles.divider} />
            <AppButton
              label={t("contentPack.clearConfirmAction")}
              icon={CLEAR_ICON}
              variant="danger"
              busy={clearing}
              testID={CLEAR_CONFIRM_TEST_ID}
              onPress={runClear}
            />
          </View>
        </ScrollView>
      </GlassSheet>
    </View>
  );
}
