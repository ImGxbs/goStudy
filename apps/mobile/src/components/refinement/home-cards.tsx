/**
 * Home hero-zone surfaces (UX refinement): the exact-resume hero and
 * the single secondary row (Estudar agora or continue-lesson). The
 * old three competing primaries (hero + Estudar agora card + Meta
 * card + Continuar row) collapsed into one hero + one row; Meta-exam
 * lives in Progresso › Mais. Navigation is the caller's job; hero
 * selection is pure logic in src/ux/ux-logic.ts.
 */
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { guidedEstimatedMinutes, type ResumeState } from "../../refinement/refinement-logic";
import type { RefinementData } from "../../refinement/refinement-service";
import { usePressMotion } from "../../motion";
import { useTheme, useTypography } from "../../theme-context";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";

/** Subtitle describing exactly where the student left off. */
export function useResumeSubtitle(resume: ResumeState | null): string | null {
  const { t } = useTranslation();
  if (!resume) return null;
  switch (resume.kind) {
    case "lesson":
      return t("refinement.continueLesson", { title: resume.title });
    case "practice":
      return t("refinement.continuePractice", {
        current: resume.index + 1,
        total: resume.questionIds.length,
      });
    case "flashcards":
      return t("refinement.continueFlashcards", {
        current: resume.index + 1,
        total: resume.queueIds.length,
      });
    case "guided":
      return t("refinement.continueGuided");
    case "question":
      return t("refinement.continueQuestion");
  }
}

const RESUME_ICONS: Record<ResumeState["kind"], IconName> = {
  lesson: "play",
  practice: "target",
  flashcards: "cards-outline",
  guided: "play",
  question: "help-circle-outline",
};

/** Exact-resume hero: gradient = do this now, 1 tap back in. */
export function ResumeHero({ resume, onPress }: { resume: ResumeState; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const subtitle = useResumeSubtitle(resume);
  return (
    <HeroCard
      area={theme.areas.ai}
      icon={RESUME_ICONS[resume.kind]}
      eyebrow={t("refinement.continueTitle")}
      title={subtitle ?? t("refinement.continueTitle")}
      ctaLabel={t("refinement.continueCta")}
      onPress={onPress}
      accessibilityLabel={[t("refinement.continueTitle"), subtitle].filter(Boolean).join(". ")}
    />
  );
}

/**
 * The one secondary row under the hero: neutral, ~64dp, icon +
 * title + subtitle + chevron. Never a second vivid card.
 */
export function HeroSecondaryRow({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: IconName;
  title: string;
  subtitle?: string | undefined;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const styles = StyleSheet.create({
    surface: {
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.extraLarge,
      borderWidth: 1,
      borderColor: theme.colors.divider,
      backgroundColor: theme.colors.surface,
    },
    badge: {
      width: 44,
      height: 44,
      borderRadius: theme.shape.large,
      backgroundColor: theme.colors.surfaceVariant,
      alignItems: "center",
      justifyContent: "center",
    },
    texts: { flex: 1, gap: 2 },
    title: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    subtitle: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
    },
  });
  return (
    <Pressable
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
    >
      <Animated.View style={[styles.surface, press.style]}>
        <View style={styles.badge}>
          <Icon name={icon} size={24} color={theme.colors.onSurfaceVariant} />
        </View>
        <View style={styles.texts}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        <Icon name="chevron-right" size={24} color={theme.colors.onSurfaceMuted} />
      </Animated.View>
    </Pressable>
  );
}

/** Estudar agora secondary row with guided-session state. */
export function StudyNowRow({
  data,
  onPress,
}: {
  data: RefinementData | null;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const guided = data?.guided ?? null;
  const subtitle = guided?.completedAt
    ? t("refinement.nowDone")
    : guided
      ? t("refinement.nowContinue", {
          current: Math.min(guided.currentBlock + 1, guided.blocks.length),
          total: guided.blocks.length,
        })
      : t("ux.studyNowRowSubtitle", {
          minutes: guided ? guidedEstimatedMinutes(guided) : 35,
        });
  return (
    <HeroSecondaryRow
      icon="play"
      title={t("refinement.nowTitle")}
      subtitle={subtitle}
      onPress={onPress}
    />
  );
}
