/**
 * First-week arc card (Primeira vitória, 2026-12-23): a pure
 * reading of chosenAt + starter progress — D1 flashcard review,
 * D3 milestone, D7 recap. It creates no tasks and duplicates
 * nothing; tapping routes to the existing surface for today
 * (flashcard review, Praticar, or the continue lesson on Home).
 * Renders only for an armed/won first win inside its first week,
 * so existing profiles never see it.
 */
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  firstWeekArc,
  firstWinHomeMode,
  type FirstWeekMilestoneId,
  type FirstWinState,
} from "../../first-win/first-win-logic";
import {
  loadFirstWinState,
  starterFlashcardsReviewed,
  todayKey,
} from "../../first-win/first-win-service";
import { useTheme, useTypography } from "../../theme-context";
import { Card } from "../card";
import { Chip } from "../chip";
import { SectionHeader } from "../section-header";

const MILESTONE_KEYS: Record<FirstWeekMilestoneId, string> = {
  win: "firstWin.milestoneWin",
  flashcards: "firstWin.milestoneFlashcards",
  milestone: "firstWin.milestoneDay3",
  recap: "firstWin.milestoneRecap",
};

export function FirstWinWeekCard({ variant }: { variant: "home" | "progress" }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const [fw, setFw] = useState<FirstWinState | null>(null);
  const [reviewed, setReviewed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void (async () => {
        const state = await loadFirstWinState().catch(() => null);
        if (cancelled || !state) return;
        setFw(state);
        if (state.flashcardIds.length > 0) {
          const done = await starterFlashcardsReviewed(state).catch(() => false);
          if (!cancelled) setReviewed(done);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const styles = StyleSheet.create({
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    dots: { flexDirection: "row", gap: theme.spacing.xs, alignItems: "center" },
    dot: {
      width: 12,
      height: 12,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.surfaceVariant,
    },
    dotDone: { backgroundColor: theme.colors.success },
    milestones: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  });

  if (!fw) return null;
  const mode = firstWinHomeMode(fw, todayKey());
  // Home shows the arc after the win; Progresso also shows today's
  // plan while armed, so a brand-new profile reads a plan, not 0%.
  if (mode === "none") return null;
  if (variant === "home" && mode !== "week") return null;

  const arc = firstWeekArc({
    chosenDateKey: fw.chosenDateKey,
    todayKey: todayKey(),
    won: fw.status === "won",
    flashcardsReviewed: reviewed,
  });
  const correct = fw.answered.filter(Boolean).length;
  const todayText =
    arc.todayKind === "win"
      ? t("firstWin.todayWin")
      : arc.todayKind === "flashcards"
        ? t("firstWin.todayFlashcards")
        : arc.todayKind === "milestone"
          ? t("firstWin.todayMilestone")
          : arc.todayKind === "recap"
            ? t("firstWin.todayRecap", { correct, total: Math.max(fw.answered.length, 3) })
            : fw.tomorrowLesson
              ? t("firstWin.todayLesson", {
                  subject: fw.tomorrowLesson.subjectName,
                  title: fw.tomorrowLesson.title,
                })
              : t("firstWin.todayWin");

  const openToday = () => {
    if (arc.todayKind === "win") {
      router.push("/first-win" as never);
    } else if (arc.todayKind === "flashcards") {
      router.navigate({ pathname: "/practice", params: { section: "flashcards", start: "1" } });
    } else if (arc.todayKind === "milestone" || arc.todayKind === "recap") {
      router.navigate({ pathname: "/practice", params: { section: undefined } });
    } else {
      router.navigate({ pathname: "/study", params: { section: "now" } });
    }
  };

  const cardLabel = [t("firstWin.weekTitle"), todayText].join(". ");
  return (
    <Card onPress={openToday} accessibilityLabel={cardLabel}>
      <SectionHeader
        icon="sprout-outline"
        title={variant === "progress" ? t("firstWin.todayPlanTitle") : t("firstWin.weekTitle")}
        subtitle={t("firstWin.dayOfSeven", { day: arc.dayOfSeven })}
      />
      <View
        style={styles.dots}
        accessibilityLabel={t("firstWin.dayOfSeven", { day: arc.dayOfSeven })}
      >
        {[1, 2, 3, 4, 5, 6, 7].map((day) => (
          <View key={day} style={[styles.dot, day <= arc.dayOfSeven ? styles.dotDone : null]} />
        ))}
      </View>
      <Text style={styles.body}>{todayText}</Text>
      <View style={styles.milestones}>
        {arc.milestones.map((milestone) => (
          <Chip
            key={milestone.id}
            size="small"
            icon={milestone.state === "done" ? "check-circle" : "calendar-outline"}
            tone={
              milestone.state === "done"
                ? "success"
                : milestone.state === "today"
                  ? "primary"
                  : "neutral"
            }
            label={t(MILESTONE_KEYS[milestone.id])}
          />
        ))}
      </View>
    </Card>
  );
}
