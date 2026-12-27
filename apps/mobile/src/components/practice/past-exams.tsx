/**
 * Past exams catalog (0.3.1): real previous booklets reconstructed
 * from official provenance, original order, honest coverage.
 * Complete only when a known format proves every slot; partial
 * reconstructions say exactly how many questions are in the app
 * and which original numbers are missing. Starting one hands the
 * ordered questions to the simulado session machinery (timer,
 * question map, answer key only at the end).
 */
import { useEffect, useMemo, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { normalizeSearchText } from "@study-platform/core";
import { formatPercent } from "@study-platform/i18n";

import { formatPastExamDuration, pastExamTimeLimitSeconds } from "../../practice/past-exams-logic";
import {
  loadPastExamCatalog,
  preparePastExam,
  type PastExamCatalogEntry,
  type PreparedPastExam,
} from "../../practice/past-exams-service";
import { logDiagnostic } from "../../services/diagnostics-service";
import type { PracticeData } from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { useTheme } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { SectionBack } from "../hub";
import { MetaLine } from "../meta-line";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { DelayedSkeleton } from "../../session/session-viva";
import { ChipRow, Notice, TextField, useLearningStyles } from "../learning/shared";

const PAGE_SIZE = 20;

export function PastExamsSection({
  data,
  onBack,
  onStart,
}: {
  data: PracticeData;
  onBack: () => void;
  onStart: (prepared: PreparedPastExam) => Promise<void>;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [catalog, setCatalog] = useState<PastExamCatalogEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [search, setSearch] = useState("");
  const [banca, setBanca] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startFailed, setStartFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    // A failed load must never latch: retrying (or fresh data)
    // clears the error and shows the loading state again.
    setFailed(false);
    loadPastExamCatalog(data)
      .then((loaded) => {
        if (alive) {
          setCatalog(loaded);
          setFailed(false);
        }
      })
      .catch((error) => {
        // Never silent again (2026-12-27): the catalog error
        // screen carried no trace of why it failed locally.
        logDiagnostic("error", "past_exam_catalog_load_failed", error);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [data, reloadNonce]);

  const bancas = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of catalog ?? []) {
      counts.set(entry.bancaNome, (counts.get(entry.bancaNome) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  }, [catalog]);

  const filtered = useMemo(() => {
    const query = normalizeSearchText(search.trim());
    return (catalog ?? []).filter((entry) => {
      if (banca && entry.bancaNome !== banca) return false;
      if (!query) return true;
      return normalizeSearchText(`${entry.title} ${entry.bancaNome}`).includes(query);
    });
  }, [banca, catalog, search]);

  const start = async (entry: PastExamCatalogEntry) => {
    setStartingId(entry.id);
    setStartFailed(false);
    try {
      const prepared = await preparePastExam(entry);
      if (prepared.questions.length < 5) throw new Error("too-few-materialized");
      if (prepared.droppedNumbers.length > 0) {
        // Local diagnostics only, no content: a booklet that
        // opens short must name the dropped slots, not vanish.
        logDiagnostic(
          "warn",
          "past_exam_slots_dropped",
          undefined,
          `${entry.id} dropped=${prepared.droppedNumbers.join(",")}`,
        );
      }
      await onStart(prepared);
    } catch (error) {
      // Never a silent generic failure again (2026-12-26: some
      // booklets simply did not open): name the booklet locally.
      logDiagnostic(
        "error",
        "past_exam_start_failed",
        error,
        `${entry.id} available=${entry.available}`,
      );
      setStartFailed(true);
    } finally {
      setStartingId(null);
    }
  };

  const completeCount = (catalog ?? []).filter((entry) => entry.complete).length;

  return (
    <View style={styles.sections}>
      <SectionBack onBack={onBack} label={t("practice.modes.backToModes")} />
      <SectionHeader title={t("practice.pastExams.title")} icon="clipboard-text-outline" />
      <Notice
        tone="primary"
        icon="information-outline"
        text={t("practice.pastExams.intro", {
          total: catalog?.length ?? 0,
          complete: completeCount,
        })}
      />
      {startFailed ? (
        <Notice tone="error" icon="alert-circle" text={t("practice.errorGeneric")} />
      ) : null}
      <TextField
        value={search}
        onChangeText={(value) => {
          setSearch(value);
          setVisible(PAGE_SIZE);
        }}
        placeholder={t("practice.pastExams.searchPlaceholder")}
        icon="magnify"
      />
      {bancas.length > 1 ? (
        <ChipRow
          label={t("practice.pastExams.filterBoard")}
          options={[
            { value: "", label: t("practice.filterAll") },
            ...bancas.map(([name, count]) => ({ value: name, label: `${name} (${count})` })),
          ]}
          selected={banca}
          onSelect={(value) => {
            setBanca(value);
            setVisible(PAGE_SIZE);
          }}
        />
      ) : null}

      {failed ? (
        <EmptyState
          icon="alert-circle-outline"
          title={t("practice.errorGeneric")}
          body={t("practice.pastExams.loadFailedBody")}
          actionLabel={t("practice.modes.retry")}
          onAction={() => setReloadNonce((nonce) => nonce + 1)}
        />
      ) : catalog === null ? (
        <Card>
          <DelayedSkeleton rows={4} />
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {t("practice.pastExams.loading")}
          </Text>
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="clipboard-text-outline"
          title={t("practice.pastExams.emptyTitle")}
          body={t("practice.pastExams.emptyBody")}
        />
      ) : (
        <>
          {filtered.slice(0, visible).map((entry) => {
            const time = pastExamTimeLimitSeconds(entry);
            const missingPreview = entry.missingNumbers.slice(0, 8).join(", ");
            return (
              <Card key={entry.id} accessibilityLabel={entry.title}>
                <Text style={styles.heading} accessibilityRole="header">
                  {entry.title}
                </Text>
                <View style={localStyles.chips}>
                  <Chip
                    label={
                      entry.complete
                        ? t("practice.pastExams.completeBadge")
                        : t("practice.pastExams.partialBadge")
                    }
                    icon={entry.complete ? "check-circle" : "alert-circle-outline"}
                    tone={entry.complete ? "success" : "warning"}
                    size="small"
                  />
                  <Chip
                    label={t("practice.pastExams.coverage", {
                      available: entry.available,
                      expected: entry.expected ?? entry.available + entry.missingNumbers.length,
                      percent: formatPercent(entry.coverage, locale),
                    })}
                    icon="format-list-numbered"
                    size="small"
                  />
                  {entry.annulledNumbers.length > 0 ? (
                    <Chip
                      label={t("practice.pastExams.annulledBadge", {
                        count: entry.annulledNumbers.length,
                      })}
                      icon="alert-circle-outline"
                      tone="warning"
                      size="small"
                    />
                  ) : null}
                  <Chip
                    label={t(
                      time.kind === "official"
                        ? "practice.pastExams.timeOfficial"
                        : time.kind === "proportional"
                          ? "practice.pastExams.timeProportional"
                          : "practice.pastExams.timeTraining",
                      { duration: formatPastExamDuration(Math.round(time.seconds / 60)) },
                    )}
                    icon="timer-outline"
                    size="small"
                  />
                </View>
                <ProgressBar
                  value={entry.coverage}
                  accessibilityLabel={t("practice.pastExams.coverage", {
                    available: entry.available,
                    expected: entry.expected ?? entry.available + entry.missingNumbers.length,
                    percent: formatPercent(entry.coverage, locale),
                  })}
                  color={entry.complete ? theme.colors.success : theme.colors.warning}
                />
                {entry.annulledNumbers.length > 0 ? (
                  <MetaLine
                    parts={[
                      t("practice.pastExams.annulledBody", {
                        numbers: entry.annulledNumbers.join(", "),
                      }),
                    ]}
                  />
                ) : null}
                <MetaLine
                  parts={[
                    entry.complete
                      ? t("practice.pastExams.completeBody")
                      : t("practice.pastExams.partialBody", {
                          missing: entry.missingNumbers.length,
                          numbers: missingPreview,
                          more:
                            entry.missingNumbers.length > 8
                              ? t("practice.pastExams.missingMore", {
                                  count: entry.missingNumbers.length - 8,
                                })
                              : "",
                        }),
                  ]}
                />
                <View style={styles.actions}>
                  <AppButton
                    label={
                      startingId === entry.id
                        ? t("practice.pastExams.preparing")
                        : t("practice.pastExams.start")
                    }
                    icon="play"
                    variant="primary"
                    busy={startingId === entry.id}
                    disabled={startingId !== null}
                    onPress={() => void start(entry)}
                  />
                  {entry.sourceUrl ? (
                    <AppButton
                      label={t("practice.pastExams.officialSource")}
                      icon="open-in-new"
                      variant="ghost"
                      compact
                      onPress={() => void Linking.openURL(entry.sourceUrl!).catch(() => undefined)}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })}
          {filtered.length > visible ? (
            <AppButton
              label={t("ui.showMore")}
              icon="chevron-down"
              variant="tonal"
              onPress={() => setVisible((count) => count + PAGE_SIZE)}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

const localStyles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
