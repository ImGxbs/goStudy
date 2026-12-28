import { memo } from "react";
import { Animated, Pressable, StyleSheet, View, type ColorValue } from "react-native";
import { Text } from "./app-text";
import { SafeLinearGradient as LinearGradient } from "./safe-linear-gradient";
import { useTranslation } from "react-i18next";

import { formatPercent } from "@study-platform/i18n";
import { goStudyBrand, type AreaTokens } from "@study-platform/theme";

import { studyTimeParts, weekDotState, type HomeSubjectRow } from "../home/home-layout-logic";
import { usePressMotion } from "../motion";
import { LightUpOnce, useSeenBarValue } from "../motion-seen";
import type { WeeklyConsistency } from "../retention/slice5-logic";
import { useUiStore } from "../store/ui-store";
import { useTheme, useTypography } from "../theme-context";
import { Card } from "./card";
import { Icon } from "./icon";
import { ProgressBar } from "./progress-bar";
import { profileSubjectIcon } from "../knowledge-web/knowledge-icons";
import { SectionHeader } from "./section-header";
import { SubjectBadge } from "./subject-badge";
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
      <View style={styles.card}>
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
                    <LightUpOnce dateKey={day.dateKey} active={day.isToday && state === "done"}>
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
                    </LightUpOnce>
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
      </View>
      <View style={styles.card}>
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
      </View>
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
  color: ColorValue;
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

const ContinueRow = memo(function ContinueRow({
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
        <SubjectBadge
          subjectName={row.subject.name}
          storedIcon={row.subject.icon}
          moduleName={row.moduleName}
          size={48}
        />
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
});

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
  const areas = subjectAreas(theme);
  return rows.length === 0 ? null : (
    <View style={{ gap: 13 }}>
      <SectionHeader
        title={t("homeLayout.continueLearning")}
        actionLabel={t("homeLayout.seeAll")}
        onAction={onSeeAll}
      />
      <View style={{ gap: 13 }}>
        {rows.slice(0, 3).map((row, index) => (
          <ContinueRow
            key={row.subject.id}
            row={row}
            area={areas[index % areas.length] ?? theme.areas.study}
            onPress={() => onOpenSubject(row.subject.id)}
          />
        ))}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Disciplinas                                                         */
/* ------------------------------------------------------------------ */

const SubjectTile = memo(function SubjectTile({
  row,
  area,
  onPress,
  detailed = false,
}: {
  row: HomeSubjectRow;
  area: AreaTokens;
  onPress: () => void;
  /** Estudar A+: current module + watched/total (or not started). */
  detailed?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const press = usePressMotion({ haptic: "light" });
  // Print tile (Estudar): "9 aulas · 62%" / "6 aulas · novo" — the
  // percent only once something was watched, never a fake 0%.
  const meta = detailed
    ? [
        row.moduleName,
        row.lessonsWatched > 0
          ? `${row.lessonsWatched}/${row.lessonsTotal}`
          : t("declutter.subjectNotStarted"),
      ]
        .filter(Boolean)
        .join(" · ")
    : row.lessonsTotal > 0
      ? row.fraction > 0
        ? `${row.lessonsTotal} ${t("homeLayout.lessonsWord")} · ${formatPercent(row.fraction, locale)}`
        : `${row.lessonsTotal} ${t("homeLayout.lessonsWord")} · ${t("homeLayout.newSubject")}`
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
            // Print geometry (288px tall / 44px radius / 32px pad
            // at 920px wide, ~2.23x to a 412dp phone).
            minHeight: detailed ? 112 : 129,
            justifyContent: "space-between",
            gap: 13,
            padding: 14,
            borderRadius: theme.shape.card,
            overflow: "hidden",
          }}
        >
          {/* Decorative translucent circles bleeding off the
              lower-right corner, exactly as the print generator
              draws them (white 10% + 8%). */}
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              width: 117,
              height: 117,
              borderRadius: 59,
              right: -31,
              bottom: -31,
              backgroundColor: area.decorative,
              opacity: 0.1,
            }}
          />
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              width: 67,
              height: 67,
              borderRadius: 34,
              right: -18,
              bottom: -18,
              backgroundColor: area.decorative,
              opacity: 0.08,
            }}
          />
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: theme.shape.tile,
              backgroundColor: area.glassSurface,
              borderWidth: theme.effects.glassBorderWidth,
              borderColor: area.glassBorder,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={profileSubjectIcon(row.subject)} size={20} color={area.onContainer} />
          </View>
          <View style={{ gap: 4 }}>
            <Text
              numberOfLines={2}
              style={{
                color: area.onContainer,
                fontSize: typography.label + 2,
                lineHeight: (typography.label + 2) * 1.2,
                fontWeight: "800",
              }}
            >
              {row.subject.name}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: area.accent, fontSize: typography.caption, fontWeight: "500" }}
            >
              {meta}
            </Text>
            {row.fraction > 0 || detailed ? (
              <View
                accessibilityRole="progressbar"
                accessibilityLabel={meta}
                accessibilityValue={{ min: 0, max: 100, now: Math.round(row.fraction * 100) }}
                style={{
                  height: 8,
                  borderRadius: theme.shape.full,
                  backgroundColor: theme.colors.surfaceElevated,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    height: "100%",
                    width: `${Math.min(100, Math.max(0, row.fraction * 100))}%`,
                    minWidth: row.fraction > 0 ? 8 : 0,
                    borderRadius: theme.shape.full,
                    backgroundColor: theme.colors.ctaSurface,
                  }}
                />
              </View>
            ) : null}
          </View>
        </LinearGradient>
      </Animated.View>
    </Pressable>
  );
});

export function SubjectTilesSection({
  rows,
  onOpenSubject,
  onSeeAll,
  showSeeAll = true,
  title,
  detailed = false,
}: {
  rows: HomeSubjectRow[];
  onOpenSubject: (subjectId: string) => void;
  onSeeAll: () => void;
  showSeeAll?: boolean;
  /** Estudar A+ renames the grid to "Outras matérias". */
  title?: string;
  detailed?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  if (rows.length === 0) return null;
  const areas = subjectAreas(theme);
  // Print fold: exactly four tiles (2x2); the rest of the track
  // stays one tap away in Matérias below the fold. Capping also
  // bounds gradient surfaces mounted on the hub (lag).
  const visible = rows.slice(0, 4);
  return (
    <View style={{ gap: 13 }}>
      <SectionHeader
        title={title ?? t("homeLayout.subjects")}
        actionLabel={showSeeAll ? t("homeLayout.seeAllSubjects") : undefined}
        onAction={showSeeAll ? onSeeAll : undefined}
      />
      <View style={{ gap: 13 }}>
        {Array.from({ length: Math.ceil(visible.length / 2) }, (_, rowIndex) => (
          <View key={rowIndex} style={{ flexDirection: "row", gap: 13 }}>
            {visible.slice(rowIndex * 2, rowIndex * 2 + 2).map((row, index) => (
              <SubjectTile
                key={row.subject.id}
                row={row}
                area={areas[(rowIndex * 2 + index) % areas.length] ?? theme.areas.study}
                detailed={detailed}
                onPress={() => onOpenSubject(row.subject.id)}
              />
            ))}
            {visible.slice(rowIndex * 2, rowIndex * 2 + 2).length === 1 ? (
              <View style={{ flex: 1 }} />
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Print progress + Sequência card (Início)                            */
/* ------------------------------------------------------------------ */

/**
 * Gradient progress bar from the prints (g gradient on Início,
 * S gradient on Progresso's próximo marco): no glow head, no
 * layout state — one gradient fill, cheap to scroll. Pilot B:
 * scaleX on the native driver (was static width %); with a
 * seenKey an increase since the last visit animates from the
 * last-seen value once, same rule as ProgressBar.
 */
export function GradientProgressBar({
  value,
  colors,
  height = 12,
  accessibilityLabel,
  seenKey,
}: {
  value: number;
  colors: readonly [string, string];
  height?: number;
  accessibilityLabel: string;
  seenKey?: string | undefined;
}) {
  const theme = useTheme();
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  const animated = useSeenBarValue(seenKey, value);
  const fillColors: [string, string] = theme.effects.brandGradientEnabled
    ? [colors[0], colors[1]]
    : [theme.colors.primary, theme.colors.primary];
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={{
        height,
        borderRadius: theme.shape.full,
        backgroundColor: theme.colors.surfaceElevated,
        overflow: "hidden",
      }}
    >
      {clamped > 0 ? (
        <>
          <Animated.View
            style={{
              height: "100%",
              width: "100%",
              borderRadius: theme.shape.full,
              overflow: "hidden",
              transformOrigin: "0% 50%",
              transform: [{ scaleX: animated }],
            }}
          >
            <LinearGradient
              // Brand stops are print-theme only; authentic themes
              // fill with their own primary (slice 4, no print leak).
              colors={fillColors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{ height: "100%", width: "100%" }}
            />
          </Animated.View>
          {/* Minimum cap: a tiny fraction still reads as started
              (the old width% fill had minWidth = height). */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: height,
              height,
              borderRadius: theme.shape.full,
              backgroundColor: fillColors[0],
            }}
          />
        </>
      ) : null}
    </View>
  );
}

/**
 * Início print card: "Sequência: 6 dias" + white spark, g-gradient
 * week progress, "Meta da semana: 62%". Real streak + real weekly
 * fraction; the card opens Progresso.
 */
export function StreakWeekCard({
  streakDays,
  weekFraction,
  onPress,
}: {
  streakDays: number;
  weekFraction: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const press = usePressMotion({ haptic: "light" });
  const title = t("declutter.streakCard", { count: streakDays });
  const goal = t("declutter.weekGoal", { percent: formatPercent(weekFraction, locale) });
  return (
    <Pressable
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, goal].join(". ")}
    >
      <Animated.View
        style={[
          press.style,
          {
            minHeight: 90,
            gap: 10,
            padding: 18,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            backgroundColor: theme.colors.surface,
            justifyContent: "center",
          },
        ]}
      >
        <View
          style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
        >
          <Text
            style={{
              flex: 1,
              minWidth: 0,
              color: theme.colors.onSurface,
              fontSize: typography.label + 2,
              fontWeight: "800",
            }}
          >
            {title}
          </Text>
          <Icon name="creation" size={24} color={theme.colors.onSurface} />
        </View>
        <GradientProgressBar
          value={weekFraction}
          colors={goStudyBrand.gGradient}
          accessibilityLabel={goal}
        />
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            fontWeight: "500",
          }}
        >
          {goal}
        </Text>
      </Animated.View>
    </Pressable>
  );
}
