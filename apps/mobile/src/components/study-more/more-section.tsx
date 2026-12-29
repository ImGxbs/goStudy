/**
 * Estudar › Mais — sketch B "Grade de destinos" (Gabriel chose B,
 * 2026-12-29): goal pre-selected in a gradient pill with Trocar
 * beside it (expands the existing GoalPicker below), a 2x2 grade
 * of vivid destination tiles in the tabs/setup-B language (empty
 * Playlists/Etiquetas keep the "0" seal and an honest invite),
 * Gerenciar matérias as a wide neutral row, and the fixed summary
 * bar above the island ("Objetivo … ativo" + Ver matérias).
 * Destinations open the existing sections unchanged — they are
 * still obsolete inside and enter the queue one at a time.
 * Island/Responder untouched; glass only on the floating bar.
 */
import { useMemo, useRef, type ReactNode } from "react";
import { Animated, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { AreaTokens } from "@study-platform/theme";

import { usePressMotion } from "../../motion";
import type { QuestionChrome } from "../../store/ui-store";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { FeatureCard } from "../feature-card";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { SafeLinearGradient as LinearGradient } from "../safe-linear-gradient";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { moreTiles, type MoreCounts, type MoreDestinationId } from "./more-logic";

export type MoreSectionId = MoreDestinationId | "subjects" | "manage";

const CHANGE_GOAL_TEST_ID = "more-change-goal";
const MANAGE_TEST_ID = "more-tile-manage";
const tileTestId = (id: MoreDestinationId) => `more-tile-${id}`;

interface MoreSectionProps {
  /** Chosen goal display name; null = no goal yet (picker direct). */
  goalName: string | null;
  counts: MoreCounts;
  /** Existing GoalPicker, rendered direct (no goal) or expanded. */
  goalPicker: ReactNode;
  /** Controlled so choosing a goal closes the picker (study state). */
  goalPickerOpen: boolean;
  onToggleGoalPicker: () => void;
  onOpen: (section: MoreSectionId) => void;
}

function DestinationTile({
  area,
  icon,
  title,
  subtitle,
  seal,
  testID,
  onPress,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  subtitle: string;
  seal: number | null;
  testID: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Pressable
      {...press.handlers}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        seal === null ? `${title}. ${subtitle}` : `${title}. ${seal}. ${subtitle}`
      }
      style={{ flex: 1, minWidth: 0, minHeight: 148 }}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        <GradientSurface area={area} decorativeIcon={icon} vivid style={{ flex: 1 }}>
          <View
            style={{
              flex: 1,
              paddingHorizontal: 16,
              paddingVertical: 16,
              justifyContent: "space-between",
              gap: theme.spacing.md,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <GlassIconTile area={area} icon={icon} />
              {seal !== null ? (
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{
                    minWidth: 44,
                    minHeight: 28,
                    paddingHorizontal: 12,
                    borderRadius: theme.shape.full,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: area.glassSurface,
                    borderWidth: theme.effects.glassBorderWidth,
                    borderColor: area.glassBorder,
                  }}
                >
                  <Text
                    style={{
                      color: area.onContainer,
                      fontSize: typography.label,
                      fontWeight: "800",
                    }}
                  >
                    {seal}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={2}
                style={{
                  color: area.onContainer,
                  fontSize: typography.label + 4,
                  lineHeight: (typography.label + 4) * 1.2,
                  fontWeight: "800",
                }}
              >
                {title}
              </Text>
              <Text
                numberOfLines={3}
                style={{
                  color: area.onContainerMuted,
                  fontSize: typography.caption + 1,
                  lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                  fontWeight: "500",
                }}
              >
                {subtitle}
              </Text>
            </View>
          </View>
        </GradientSurface>
      </Animated.View>
    </Pressable>
  );
}

export function MoreSection({
  goalName,
  counts,
  goalPicker,
  goalPickerOpen,
  onToggleGoalPicker,
  onOpen,
}: MoreSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const lowEnd = useLowEndMode();
  const changePress = usePressMotion({ haptic: "light" });
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  // Fixed summary bar above the island (setup B pattern). Focus-
  // owned + pathname-scoped: never leaks to another tab; unmounts
  // with the section, so other Estudar sections never see it.
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: t("declutter.moreViewSubjects"),
        actionLabel: t("declutter.moreViewSubjects"),
        actionIcon: "book-open",
        summaryTitle: goalName
          ? t("declutter.moreGoalActive", { track: goalName })
          : t("declutter.moreNoGoalTitle"),
        summarySubtitle: goalName
          ? t("declutter.moreGoalActiveSubtitle")
          : t("declutter.moreNoGoalSubtitle"),
        busy: false,
        disabled: false,
        testID: "more-view-subjects",
        onPress: () => openRef.current("subjects"),
      },
    }),
    [goalName, t],
  );
  useOwnedQuestionChrome(chrome);

  const tiles = moreTiles(counts);
  const tileCopy: Record<
    MoreDestinationId,
    { area: AreaTokens; icon: IconName; title: string; subtitle: string }
  > = {
    catalog: {
      area: theme.areas.ai,
      icon: "bookshelf",
      title: t("declutter.moreCatalog"),
      subtitle: t("catalog.subtitle"),
    },
    search: {
      area: theme.areas.home,
      icon: "magnify",
      title: t("study.search"),
      subtitle: t("declutter.moreSearchCounts", {
        lessons: counts.lessons,
        subjects: counts.subjects,
      }),
    },
    playlists: {
      area: theme.areas.planning,
      icon: "playlist-play",
      title: t("study.playlists"),
      subtitle: counts.playlists === 0 ? t("declutter.morePlaylistsEmpty") : t("study.addPlaylist"),
    },
    tags: {
      area: theme.areas.practice,
      icon: "tag-multiple-outline",
      title: t("study.tags"),
      subtitle:
        counts.tags === 0
          ? t("declutter.moreTagsEmpty")
          : t("tagsUi.subtitle", { count: counts.tags }),
    },
  };
  const goalArea = theme.areas.study;

  return (
    <View style={{ gap: 22 }}>
      {goalName ? (
        <View style={{ gap: 10 }}>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.label + 2,
              fontWeight: "800",
            }}
          >
            {t("declutter.moreGoalLabel")}
          </Text>
          <View style={{ flexDirection: "row", gap: 10, alignItems: "stretch" }}>
            <LinearGradient
              colors={
                theme.effects.gradientEnabled && !lowEnd
                  ? [goalArea.gradient[0], goalArea.gradient[1]]
                  : [goalArea.container, goalArea.container]
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: 52,
                borderRadius: theme.shape.full,
                borderCurve: theme.effects.cornerCurve,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 18,
                paddingVertical: 10,
              }}
            >
              <Icon name="check" size={18} color={goalArea.onContainer} />
              <Text
                numberOfLines={2}
                style={{
                  flex: 1,
                  minWidth: 0,
                  color: goalArea.onContainer,
                  fontSize: typography.label,
                  fontWeight: "800",
                }}
              >
                {goalName}
              </Text>
            </LinearGradient>
            <Pressable
              {...changePress.handlers}
              testID={CHANGE_GOAL_TEST_ID}
              onPress={onToggleGoalPicker}
              accessibilityRole="button"
              accessibilityLabel={t("autoTrack.changeGoal")}
              accessibilityState={{ expanded: goalPickerOpen }}
              style={{ minHeight: 52 }}
            >
              <Animated.View
                style={[
                  changePress.style,
                  {
                    flex: 1,
                    minHeight: 52,
                    borderRadius: theme.shape.full,
                    borderCurve: theme.effects.cornerCurve,
                    borderWidth: theme.effects.cardBorderWidth,
                    borderColor: theme.effects.translucent
                      ? theme.colors.glassBorder
                      : theme.colors.outlineVariant,
                    backgroundColor: theme.colors.surfaceContainerLow,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 22,
                    paddingVertical: 10,
                  },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.label,
                    fontWeight: "800",
                  }}
                >
                  {t("declutter.moreChangeGoal")}
                </Text>
              </Animated.View>
            </Pressable>
          </View>
          {goalPickerOpen ? goalPicker : null}
        </View>
      ) : (
        goalPicker
      )}

      {[tiles.slice(0, 2), tiles.slice(2, 4)].map((row) => (
        <CardRow key={row.map((tile) => tile.id).join("-")}>
          {row.map((tile) => (
            <DestinationTile
              key={tile.id}
              {...tileCopy[tile.id]}
              seal={tile.seal}
              testID={tileTestId(tile.id)}
              onPress={() => onOpen(tile.id)}
            />
          ))}
        </CardRow>
      ))}

      <FeatureCard
        variant="row"
        area={theme.areas.settings}
        icon="tune"
        title={t("declutter.manageSubjects")}
        subtitle={t("declutter.moreManageSubtitle", { count: counts.subjects })}
        testID={MANAGE_TEST_ID}
        onPress={() => onOpen("manage")}
      />
    </View>
  );
}
