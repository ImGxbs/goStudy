import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";
import type { AreaTokens } from "@study-platform/theme";

import { studyTimeParts, weekDotState, type HomeSubjectRow } from "../home/home-layout-logic";
import { Entrance, usePressMotion } from "../motion";
import type { WeeklyConsistency } from "../retention/slice5-logic";
import { useUiStore } from "../store/ui-store";
import { useTheme, useTypography } from "../theme-context";
import { Card } from "./card";
import { Icon, type IconName } from "./icon";
import { ProgressBar } from "./progress-bar";
import { SectionHeader } from "./section-header";
import { accentBadge, typeRoles } from "./ui-rhythm";

/**
 * Home sections from Gabriel's approved reference layout
 * (2026-12-23): two stat cards (consistency + study time),
 * "Continue aprendendo" rows with progress rings, and
 * "Disciplinas" tinted tiles. Neutral surfaces + area tint only —
 * the single gradient hero above owns the emphasis budget.
 */

function subjectAreas(theme: ReturnType<typeof useTheme>): AreaTokens[] {
  return [
    theme.areas.practice,
    theme.areas.study,
    theme.areas.settings,
    theme.areas.planning,
    theme.areas.ai,
    theme.areas.home,
  ];
}

function subjectIcon(row: HomeSubjectRow): IconName {
  return (row.subject.icon as IconName | null) ?? "book-open";
}

/* ------------------------------------------------------------------ */
/* Stat cards                                                          */
/* ------------------------------------------------------------------ */

export function HomeStatCards({
  weekly,
  weekMinutes,
  weekGoalMinutes,
  onOpenProgress,
}: {
  weekly: WeeklyConsistency;
  weekMinutes: number;
  /** Real derived goal: daily-goal minutes × planned days. */
  weekGoalMinutes: number;
  onOpenProgress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const roles = typeRoles(typography);
  const time = studyTimeParts(weekMinutes);
  const goal = studyTimeParts(weekGoalMinutes);
  const timeLabel =
    time.hours > 0
      ? t("homeLayout.studyTimeHours", { ...time })
      : t("homeLayout.studyTimeMinutes", { minutes: time.minutes });
  const goalLabel =
    goal.hours > 0
      ? t("homeLayout.studyGoalHours", { ...goal })
      : t("homeLayout.studyGoalMinutes", { minutes: goal.minutes });
  const consistencyLabel = t("retention.flexibleHeadline", {
    kept: weekly.last7PlanKeptDays,
  });
  const styles = StyleSheet.create({
    row: { flexDirection: "row", gap: theme.spacing.md, alignItems: "stretch" },
    card: { flex: 1, minWidth: 0 },
    content: { gap: theme.spacing.sm },
    topRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    badge: {
      width: 36,
      height: 36,
      borderRadius: theme.shape.tile,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    value: {
      flex: 1,
      minWidth: 0,
      color: theme.colors.onSurface,
      ...roles.statValue,
      textAlign: "right",
    },
    dots: { flexDirection: "row", justifyContent: "space-between" },
    dotWrap: { alignItems: "center", gap: 3, minWidth: 24 },
    dot: {
      width: 24,
      height: 24,
      borderRadius: theme.shape.full,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
    },
    dotLetter: { fontSize: 10, fontWeight: "800" },
    metaRow: { flexDirection: "row", justifyContent: "space-between", gap: theme.spacing.sm },
    meta: { color: theme.colors.onSurfaceMuted, ...roles.meta, fontWeight: "500" },
    metaStrong: { color: theme.colors.onSurfaceMuted, ...roles.meta },
  });

  const dotColors = (state: ReturnType<typeof weekDotState>) => {
    switch (state) {
      case "done":
        return {
          backgroundColor: theme.colors.success,
          borderColor: theme.colors.success,
          color: "#FFFFFF",
        };
      case "rest":
        return {
          backgroundColor: accentBadge(theme, theme.areas.planning.accent).backgroundColor,
          borderColor: accentBadge(theme, theme.areas.planning.accent).borderColor,
          color: theme.areas.planning.accent,
        };
      case "today":
        return {
          backgroundColor: "transparent",
          borderColor: theme.colors.primary,
          color: theme.colors.primary,
        };
      default:
        return {
          backgroundColor: "transparent",
          borderColor: theme.colors.divider,
          color: theme.colors.onSurfaceMuted,
        };
    }
  };

  return (
    <View style={styles.row}>
      <Entrance style={styles.card}>
        <Card
          onPress={onOpenProgress}
          accessibilityLabel={[
            consistencyLabel,
            t("homeLayout.weeklyGoal", { percent: formatPercent(weekly.fraction, locale) }),
          ].join(". ")}
        >
          <View style={styles.content}>
            <View style={styles.topRow}>
              <View style={[styles.badge, accentBadge(theme, theme.areas.planning.accent)]}>
                <Icon name="calendar-check" size={20} color={theme.areas.planning.accent} />
              </View>
              <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
                {consistencyLabel}
              </Text>
            </View>
            <View
              style={styles.dots}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {weekly.days.map((day) => {
                const state = weekDotState(day);
                const colors = dotColors(state);
                const letter = new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(
                  new Date(`${day.dateKey}T12:00:00`),
                );
                return (
                  <View key={day.dateKey} style={styles.dotWrap}>
                    <View
                      style={[
                        styles.dot,
                        {
                          backgroundColor: colors.backgroundColor,
                          borderColor: colors.borderColor,
                        },
                      ]}
                    >
                      {state === "done" ? (
                        <Icon name="check" size={14} color={colors.color} />
                      ) : (
                        <Text style={[styles.dotLetter, { color: colors.color }]}>{letter}</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.meta}>{t("homeLayout.weeklyGoalLabel")}</Text>
              <Text style={styles.metaStrong}>{formatPercent(weekly.fraction, locale)}</Text>
            </View>
          </View>
        </Card>
      </Entrance>
      <Entrance style={styles.card}>
        <Card
          onPress={onOpenProgress}
          accessibilityLabel={[timeLabel, t("homeLayout.studyTimeLabel"), goalLabel].join(". ")}
        >
          <View style={styles.content}>
            <View style={styles.topRow}>
              <View style={[styles.badge, accentBadge(theme, theme.areas.home.accent)]}>
                <Icon name="clock-outline" size={20} color={theme.areas.home.accent} />
              </View>
              <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
                {timeLabel}
              </Text>
            </View>
            <Text style={styles.meta}>{t("homeLayout.studyTimeLabel")}</Text>
            <ProgressBar
              value={weekGoalMinutes > 0 ? weekMinutes / weekGoalMinutes : 0}
              accessibilityLabel={goalLabel}
              color={theme.areas.home.accent}
            />
            <Text style={styles.meta}>{goalLabel}</Text>
          </View>
        </Card>
      </Entrance>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Continue aprendendo                                                 */
/* ------------------------------------------------------------------ */

/** Dotted progress ring; percent text carries the meaning. */
function ProgressRing({
  fraction,
  color,
  label,
}: {
  fraction: number;
  color: string;
  label: string;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const size = 52;
  const radius = size / 2 - 5;
  const dots = 16;
  const filled = Math.round(Math.min(1, Math.max(0, fraction)) * dots);
  return (
    <View
      style={{ width: size, height: size, flexShrink: 0 }}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
    >
      {Array.from({ length: dots }, (_, index) => {
        const angle = (index / dots) * Math.PI * 2 - Math.PI / 2;
        return (
          <View
            key={index}
            style={{
              position: "absolute",
              width: 5,
              height: 5,
              borderRadius: 3,
              left: size / 2 + Math.cos(angle) * radius - 2.5,
              top: size / 2 + Math.sin(angle) * radius - 2.5,
              backgroundColor: index < filled ? color : theme.colors.surfaceVariant,
            }}
          />
        );
      })}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.label,
            fontWeight: "800",
            fontVariant: ["tabular-nums"],
          }}
        >
          {formatPercent(fraction, locale)}
        </Text>
      </View>
    </View>
  );
}

function ContinueRow({
  row,
  area,
  onPress,
}: {
  row: HomeSubjectRow;
  area: AreaTokens;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const roles = typeRoles(typography);
  const press = usePressMotion({ haptic: "light" });
  const title = row.moduleName ?? row.subject.name;
  const meta = t("homeLayout.lessonsOf", {
    subject: row.subject.name,
    watched: row.lessonsWatched,
    total: row.lessonsTotal,
  });
  return (
    <Pressable
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, meta].join(". ")}
      accessibilityHint={t("homeLayout.openSubjectHint")}
    >
      <Animated.View
        style={[
          press.style,
          {
            minHeight: 72,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.md,
            padding: theme.spacing.md,
            borderRadius: theme.shape.card,
            borderWidth: 1,
            borderColor: theme.colors.divider,
            backgroundColor: theme.colors.surface,
          },
        ]}
      >
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: theme.shape.tile,
            borderWidth: 1,
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            ...accentBadge(theme, area.accent),
          }}
        >
          <Icon name={subjectIcon(row)} size={24} color={area.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={2} style={{ color: theme.colors.onSurface, ...roles.cardTitle }}>
            {title}
          </Text>
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.onSurfaceMuted, ...roles.meta, fontWeight: "500" }}
          >
            {meta}
          </Text>
        </View>
        <ProgressRing fraction={row.fraction} color={area.accent} label={meta} />
        <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
      </Animated.View>
    </Pressable>
  );
}

export function ContinueLearningSection({
  rows,
  onOpenSubject,
  onSeeAll,
}: {
  rows: HomeSubjectRow[];
  onOpenSubject: (subjectId: string) => void;
  onSeeAll: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  if (rows.length === 0) return null;
  const areas = subjectAreas(theme);
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <SectionHeader
        title={t("homeLayout.continueLearning")}
        actionLabel={t("homeLayout.seeAll")}
        onAction={onSeeAll}
      />
      <View style={{ gap: theme.spacing.sm }}>
        {rows.map((row, index) => (
          <Entrance key={row.subject.id}>
            <ContinueRow
              row={row}
              area={areas[index % areas.length] ?? theme.areas.study}
              onPress={() => onOpenSubject(row.subject.id)}
            />
          </Entrance>
        ))}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Disciplinas                                                         */
/* ------------------------------------------------------------------ */

function SubjectTile({
  row,
  area,
  onPress,
}: {
  row: HomeSubjectRow;
  area: AreaTokens;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const roles = typeRoles(typography);
  const press = usePressMotion({ haptic: "light" });
  const meta =
    row.lessonsTotal > 0
      ? `${row.lessonsTotal} ${t("homeLayout.lessonsWord")} · ${formatPercent(row.fraction, locale)}`
      : t("homeLayout.newSubject");
  return (
    <Pressable
      {...press.handlers}
      style={{ flex: 1, minWidth: 0 }}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[row.subject.name, meta].join(". ")}
      accessibilityHint={t("homeLayout.openSubjectHint")}
    >
      <Animated.View style={press.style}>
        <LinearGradient
          colors={[area.gradient[0], area.gradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            minHeight: 148,
            justifyContent: "space-between",
            gap: theme.spacing.md,
            padding: 16,
            borderRadius: 28,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              backgroundColor: "rgba(255,255,255,0.22)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "800" }}>
              {row.subject.name.trim().charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ gap: 4 }}>
            <Text
              numberOfLines={2}
              style={{ color: area.onContainer, ...roles.cardTitle, fontWeight: "800" }}
            >
              {row.subject.name}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: area.onContainerMuted, ...roles.meta, fontWeight: "500" }}
            >
              {meta}
            </Text>
            <ProgressBar value={row.fraction} accessibilityLabel={meta} color={theme.colors.ctaSurface} />
          </View>
        </LinearGradient>
      </Animated.View>
    </Pressable>
  );
}

export function SubjectTilesSection({
  rows,
  onOpenSubject,
  onSeeAll,
}: {
  rows: HomeSubjectRow[];
  onOpenSubject: (subjectId: string) => void;
  onSeeAll: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  if (rows.length === 0) return null;
  const areas = subjectAreas(theme);
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <SectionHeader
        title={t("homeLayout.subjects")}
        actionLabel={t("homeLayout.seeAllSubjects")}
        onAction={onSeeAll}
      />
      <View style={{ gap: 12 }}>
        {Array.from({ length: Math.ceil(rows.length / 2) }, (_, rowIndex) => (
          <View key={rowIndex} style={{ flexDirection: "row", gap: 12 }}>
            {rows.slice(rowIndex * 2, rowIndex * 2 + 2).map((row, index) => (
              <SubjectTile
                key={row.subject.id}
                row={row}
                area={areas[(rowIndex * 2 + index) % areas.length] ?? theme.areas.study}
                onPress={() => onOpenSubject(row.subject.id)}
              />
            ))}
            {rows.slice(rowIndex * 2, rowIndex * 2 + 2).length === 1 ? (
              <View style={{ flex: 1 }} />
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}
