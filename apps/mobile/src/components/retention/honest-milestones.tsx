/**
 * Theory slices 4 + 8 surfaces (see honest-milestones-logic):
 * the honest near-milestone line for Home/module/Praticar hero
 * areas, and the peak-end closing card for session results.
 * Neutral theme surfaces (gradient stays "do now" on the hero/CTA),
 * icon + text (never color alone), no extra animation — these
 * repeat daily, so motion stays subtle by frequency rule.
 */
import {
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import type { NearMilestone, PeakEndClosing } from "../../retention/honest-milestones-logic";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import type { IconName } from "../icon";
import { Notice } from "../learning/shared";
import { SectionHeader } from "../section-header";

const BANNER_EMPHASIS = "banner" as const;

/* Slice 4: near-milestone line ------------------------------------------ */

/** Headline shared by the line and the Home hero subtitle. */
export function nearMilestoneHeadline(milestone: NearMilestone, t: TFunction): string {
  const lessonsPart =
    milestone.lessonsNeeded === 1
      ? t("honestMilestones.lessonsPartOne")
      : t("honestMilestones.lessonsPartMany", { count: milestone.lessonsNeeded });
  const correctPart =
    milestone.correctNeeded === 1
      ? t("honestMilestones.correctPartOne")
      : t("honestMilestones.correctPartMany", { count: milestone.correctNeeded });
  return milestone.lessonsNeeded > 0 && milestone.correctNeeded > 0
    ? t("honestMilestones.nearBoth", {
        module: milestone.moduleName,
        parts: [lessonsPart, correctPart].join(" + "),
      })
    : milestone.correctNeeded > 0
      ? t(
          milestone.correctNeeded === 1
            ? "honestMilestones.nearCorrectOne"
            : "honestMilestones.nearCorrectMany",
          { count: milestone.correctNeeded, module: milestone.moduleName },
        )
      : t(
          milestone.lessonsNeeded === 1
            ? "honestMilestones.nearLessonsOne"
            : "honestMilestones.nearLessonsMany",
          { count: milestone.lessonsNeeded, module: milestone.moduleName },
        );
}

export function NearMilestoneLine({ milestone }: { milestone: NearMilestone }) {
  const { t } = useTranslation();
  const headline = nearMilestoneHeadline(milestone, t);
  const credit =
    milestone.lessonsTotal > 0
      ? t("honestMilestones.nearCredit", {
          lessonsCompleted: milestone.lessonsCompleted,
          lessonsTotal: milestone.lessonsTotal,
          correct: milestone.correctAttempts,
          graded: milestone.gradedAttempts,
        })
      : t("honestMilestones.nearCreditNoLessons", {
          correct: milestone.correctAttempts,
          graded: milestone.gradedAttempts,
        });
  return (
    <Notice
      tone="primary"
      emphasis={BANNER_EMPHASIS}
      icon="target"
      text={[headline, credit].join(". ")}
    />
  );
}

/* Slice 8: peak-end closing card ----------------------------------------- */

export interface PeakEndClosingCardProps {
  closing: PeakEndClosing;
  /** One-line summary override (flashcards/guided/match units). */
  summaryText?: string | undefined;
  /** Headline override for sessions with their own real win. */
  headlineText?: string | undefined;
  /** Already-decided next step line override. */
  nextText?: string | undefined;
  nextLabel?: string | undefined;
  onNext?: (() => void) | undefined;
}

const TONE_ICONS: Record<PeakEndClosing["tone"], IconName> = {
  celebration: "medal-outline",
  win: "check-circle-outline",
  honest: "compass-outline",
  diagnostic: "compass-outline",
  empty: "information-outline",
};

export function PeakEndClosingCard({
  closing,
  summaryText,
  headlineText,
  nextText,
  nextLabel,
  onNext,
}: PeakEndClosingCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const styles = StyleSheet.create({
    headline: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    stack: { gap: theme.spacing.sm },
  });

  const headline =
    headlineText ??
    (closing.tone === "empty"
      ? t("honestMilestones.empty")
      : closing.tone === "diagnostic"
        ? t("honestMilestones.diagnostic", {
            correct: closing.correct,
            total: closing.total,
          })
        : closing.winKind === "milestone"
          ? t("honestMilestones.winMilestone", {
              correct: closing.correct,
              total: closing.total,
            })
          : closing.winKind === "trap" && closing.correctedTrap
            ? t("honestMilestones.winTrap", {
                trap: t(`honestMilestones.trap.${closing.correctedTrap}`),
              })
            : closing.winKind === "levelUp" && closing.leveledUpLabel
              ? t("honestMilestones.winLevelUp", { label: closing.leveledUpLabel })
              : closing.winKind === "corrected"
                ? t(
                    closing.correctedCount === 1
                      ? "honestMilestones.winCorrectedOne"
                      : "honestMilestones.winCorrectedMany",
                    { count: closing.correctedCount },
                  )
                : closing.winKind === "strongest" && closing.strongest
                  ? t("honestMilestones.winStrongest", {
                      label: closing.strongest.label,
                      correct: closing.strongest.correct,
                      total: closing.strongest.total,
                    })
                  : closing.winKind === "score"
                    ? t("honestMilestones.winScore", {
                        correct: closing.correct,
                        total: closing.total,
                      })
                    : closing.accuracy < 0.5
                      ? t("honestMilestones.honestPoor", {
                          correct: closing.correct,
                          total: closing.total,
                        })
                      : t("honestMilestones.honestMid", {
                          correct: closing.correct,
                          total: closing.total,
                        }));

  const repairedPart =
    closing.repairedCount > 0
      ? t(
          closing.repairedCount === 1
            ? "honestMilestones.summaryRepairedOne"
            : "honestMilestones.summaryRepairedMany",
          { count: closing.repairedCount },
        )
      : null;
  // When the headline already carries the score, the summary only
  // adds what is new (repaired count) instead of repeating numbers.
  const headlineHasScore =
    closing.winKind === "milestone" ||
    closing.winKind === "score" ||
    closing.winKind === "none" ||
    closing.tone === "diagnostic";
  const summary =
    summaryText ??
    (closing.total === 0
      ? null
      : headlineHasScore
        ? repairedPart
        : [
            t("honestMilestones.summary", {
              correct: closing.correct,
              total: closing.total,
            }),
            repairedPart,
          ]
            .filter(Boolean)
            .join(" · "));

  const next =
    nextText ??
    (closing.nextKind === "reviewWrong"
      ? t("honestMilestones.nextReviewWrong", { count: closing.wrong })
      : closing.nextKind === "weakestArea" && closing.weakest
        ? t("honestMilestones.nextWeakest", { label: closing.weakest.label })
        : closing.nextKind === "tomorrow"
          ? t("honestMilestones.nextTomorrow")
          : t("honestMilestones.nextContinue"));
  const ctaLabel =
    nextLabel ??
    (closing.nextKind === "reviewWrong"
      ? t("honestMilestones.ctaReviewWrong")
      : closing.nextKind === "weakestArea" && closing.weakest
        ? t("honestMilestones.ctaWeakest", { label: closing.weakest.label })
        : undefined);

  return (
    <Card accessibilityLabel={[headline, summary, next].filter(Boolean).join(". ")}>
      <View style={styles.stack}>
        <SectionHeader title={t("honestMilestones.peakEyebrow")} icon={TONE_ICONS[closing.tone]} />
        <Text style={styles.headline} accessibilityRole="header">
          {headline}
        </Text>
        {summary ? <Text style={styles.body}>{summary}</Text> : null}
        <Text style={styles.body}>{next}</Text>
        {onNext && ctaLabel ? (
          <AppButton
            label={ctaLabel}
            icon={closing.nextKind === "tomorrow" ? "calendar-check" : "book-refresh-outline"}
            variant="primary"
            onPress={onNext}
          />
        ) : null}
      </View>
    </Card>
  );
}
