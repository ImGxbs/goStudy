/**
 * Tarefas/Agenda C+ · Linha do tempo (Gabriel chose C,
 * approved C+, 2026-12-29), replacing the duplicated title,
 * giant 7-chip/3-button task cards, ungrouped list and the
 * always-open ~12-field form. Tarefas and Agenda are the same
 * data, so both entries open this one day surface:
 *  1. Week strip with real load dots (today in gradient + ring,
 *     red dot when something is overdue); tapping a day swaps
 *     the day below.
 *  2. Hero "Comece por" — the most urgent task (overdue, then
 *     next timed, then queue head) with Começar at 1 tap; with
 *     no timed tasks the hero is "Seu dia, sem grade".
 *  3. Timed day: "Quando der hoje" block + timeline by time
 *     with the now marker and collapsed free gaps. No timed
 *     tasks: numbered suggested queue instead of an empty
 *     timeline — time stays truly optional.
 *  4. Compact rows (check, subject color bar, title + one meta
 *     line, "!" only high/overdue); tapping opens the detail
 *     drawer (edit occurrence × series, delete, complete).
 *     Creating lives in the quick drawer behind the pinned
 *     "+ Nova" bar above the island (setup B pattern,
 *     focus-owned, pathname /progress — never leaks).
 *  5. Tomorrow peek, done collapsed, no-date and after-week
 *     quiet expandables, if–then plan as a quiet line.
 * Island/Responder untouched; glass only on bar/drawers.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import {
  addDaysToDateKey,
  localDateKey,
  type Subject,
  type Task,
  type Topic,
} from "@study-platform/core";

import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { isoToLocalInputs } from "../../services/planning-logic";
import type { TaskOccurrence } from "../../refinement/refinement2d-logic";
import { profileSubjectCatalogId } from "../../knowledge-web/knowledge-icons";
import { subjectColor } from "../../knowledge-web/knowledge-logic";
import { useTheme, useTypography } from "../../theme-context";
import { AccordionChevron, AccordionReveal } from "../accordion";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { Icon } from "../icon";
import { useLearningStyles } from "../learning/shared";
import { SpringCheck } from "../quick-motion";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { buildTasksDayPlan, dayTaskItemForTask, type DayTaskItem } from "./tasks-day-logic";

const HERO_TEST_ID = "tasks-hero";
const BANG = "!";
const rowTestId = (displayId: string) => "tasks-row-" + displayId;
const dayTestId = (key: string) => "tasks-day-" + key;
const nowKey = (index: number) => "now-" + index;
const EMPTY_DAY_ICON = "calendar-blank-outline" as const;

export interface TasksDayProps {
  tasks: Task[];
  subjects: Subject[];
  topics: Topic[];
  timeZone: string;
  nowMs: number;
  /** If–then plan + rest line (quiet, inside the day). */
  planLine?: ReactNode;
  onToggle: (task: Task, occurrence?: TaskOccurrence) => void;
  onEdit: (task: Task, occurrence?: TaskOccurrence) => void;
  onDelete: (task: Task, occurrence?: TaskOccurrence) => void;
  onNew: () => void;
  /** Hero Começar: start focusing on this task (timer). */
  onStart: (task: Task) => void;
  /** Buscar C+ deep link: open this task's detail directly. */
  initialTaskId?: string | null;
}

export function TasksDay({
  tasks,
  subjects,
  topics,
  timeZone: tz,
  nowMs,
  planLine,
  onToggle,
  onEdit,
  onDelete,
  onNew,
  onStart,
  initialTaskId = null,
}: TasksDayProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<DayTaskItem | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const [noDateOpen, setNoDateOpen] = useState(false);
  const [afterWeekOpen, setAfterWeekOpen] = useState(false);

  // Buscar C+: a search result lands on the task detail drawer,
  // not the day list. Consumed once per id.
  const openedInitialRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTaskId || openedInitialRef.current === initialTaskId) return;
    const item = dayTaskItemForTask({ tasks, taskId: initialTaskId, timeZone: tz, nowMs });
    if (!item) return;
    openedInitialRef.current = initialTaskId;
    const instant = item.occurrence.task.startsAt ?? item.occurrence.task.dueAt;
    if (instant) setSelectedKey(localDateKey(new Date(instant), tz));
    setDetail(item);
  }, [initialTaskId, tasks, tz, nowMs]);

  const plan = useMemo(
    () =>
      buildTasksDayPlan({
        tasks,
        selectedKey: selectedKey ?? localDateKey(new Date(nowMs), tz),
        nowMs,
        timeZone: tz,
      }),
    [tasks, selectedKey, nowMs, tz],
  );

  const subjectName = (id: string | null) =>
    id ? (subjects.find((s) => s.id === id)?.name ?? null) : null;
  const topicName = (id: string | null) =>
    id ? (topics.find((topic) => topic.id === id)?.name ?? null) : null;
  const timeOf = (iso: string) => isoToLocalInputs(iso, tz).time;
  const formatDayShort = (key: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(
      new Date(`${key}T12:00:00`),
    );
  const durationLabel = (task: Task): string | null => {
    if (!task.startsAt || !task.endsAt) return null;
    const minutes = Math.round((Date.parse(task.endsAt) - Date.parse(task.startsAt)) / 60000);
    if (minutes <= 0) return null;
    if (minutes < 60) return t("declutter.tasksDurationMinutes", { count: minutes });
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0
      ? t("declutter.tasksDurationHours", { count: hours })
      : t("declutter.tasksDurationHoursMinutes", { hours, minutes: rest });
  };
  const recurrenceLabel = (task: Task): string | null => {
    const master = task.recurrence ? task : tasks.find((entry) => entry.id === task.seriesId);
    if (!master?.recurrence) return null;
    const rule = master.recurrence;
    if (rule.freq === "daily") {
      return rule.interval === 1
        ? t("refinement2d.recurrenceEveryDay")
        : t("refinement2d.recurrenceEveryDays", { count: rule.interval });
    }
    const names = rule.weekdays.map((day) =>
      new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
        new Date(Date.UTC(2026, 11, 20 + day)),
      ),
    );
    return t(
      rule.freq === "weekly"
        ? "refinement2d.recurrenceWeeklyOn"
        : "refinement2d.recurrenceCustomOn",
      { days: names.join(", ") },
    );
  };
  const metaOf = (item: DayTaskItem): string => {
    const task = item.occurrence.task;
    const parts: string[] = [];
    const subject = subjectName(task.subjectId);
    if (subject) parts.push(subject);
    if (item.overdue && task.startsAt && plan.isToday) {
      const lateMinutes = Math.max(1, Math.round((nowMs - Date.parse(task.startsAt)) / 60000));
      parts.push(
        t("declutter.tasksOverdueBy", {
          duration:
            lateMinutes < 60
              ? t("declutter.tasksDurationMinutes", { count: lateMinutes })
              : t("declutter.tasksDurationHours", { count: Math.round(lateMinutes / 60) }),
        }),
      );
    } else if (item.overdue) {
      const instant = task.startsAt ?? task.dueAt;
      if (instant) {
        parts.push(
          t("declutter.tasksOverdueSince", {
            date: formatDayShort(isoToLocalInputs(instant, tz).dateKey),
          }),
        );
      }
    }
    const duration = durationLabel(task);
    if (duration && !item.overdue) parts.push(duration);
    const recurrence = recurrenceLabel(task);
    if (recurrence) parts.push(recurrence);
    if (task.priority === "high") parts.push(t("declutter.tasksPriorityHighShort"));
    return parts.join(" · ");
  };

  // Pinned "+ Nova" bar above the island (setup B pattern).
  const remainingToday = plan.pendingToday;
  const barTitle =
    plan.overdueCount > 0
      ? t("declutter.tasksBarOverdue", {
          overdue: t("declutter.tasksOverdueCount", { count: plan.overdueCount }),
          remaining: t("declutter.tasksBarRemaining", { count: remainingToday }),
        })
      : t("declutter.tasksBarNew");
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/progress",
      hideHeader: false,
      footer: {
        label: barTitle,
        actionLabel: t("declutter.tasksNewAction"),
        actionIcon: "plus",
        summaryTitle: barTitle,
        summarySubtitle:
          plan.overdueCount > 0
            ? t("declutter.tasksBarSubtitle")
            : t("declutter.tasksBarNewSubtitle"),
        busy: false,
        disabled: false,
        onPress: onNew,
        testID: "tasks-new-bar",
      },
    }),
    [barTitle, plan.overdueCount, onNew, t],
  );
  useOwnedQuestionChrome(chrome);

  const ui = StyleSheet.create({
    subtitle: { color: theme.colors.onSurfaceMuted, fontSize: typography.label, fontWeight: "600" },
    weekRow: { flexDirection: "row", gap: theme.spacing.xs },
    dayCell: {
      flex: 1,
      minHeight: 64,
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.card,
      borderCurve: theme.effects.cornerCurve,
      backgroundColor: theme.colors.surfaceContainerLow,
      borderWidth: theme.effects.cardBorderWidth,
      borderColor: theme.effects.translucent
        ? theme.colors.glassBorder
        : theme.colors.outlineVariant,
    },
    dayCellToday: { borderWidth: 2, borderColor: theme.colors.onSurface },
    dayLetter: { fontSize: typography.caption, fontWeight: "800", textTransform: "uppercase" },
    dayNumber: { fontSize: typography.body, fontWeight: "800" },
    dots: { flexDirection: "row", gap: 3, minHeight: 6, alignItems: "center" },
    dot: { width: 6, height: 6, borderRadius: 3 },
    sectionLabel: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },
    sectionRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      minHeight: 56,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.card,
      borderCurve: theme.effects.cornerCurve,
      backgroundColor: theme.colors.surfaceContainerLow,
      borderWidth: theme.effects.cardBorderWidth,
      borderColor: theme.effects.translucent
        ? theme.colors.glassBorder
        : theme.colors.outlineVariant,
    },
    rowOverdue: { borderColor: theme.colors.error },
    colorBar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
    rowTexts: { flex: 1, minWidth: 0, gap: 1 },
    rowTitle: { color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" },
    rowTitleDone: { color: theme.colors.onSurfaceMuted, textDecorationLine: "line-through" },
    rowMeta: { color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 },
    rowMetaOverdue: { color: theme.colors.error },
    queueNumber: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
    },
    queueNumberText: { color: "#FFFFFF", fontSize: typography.caption + 1, fontWeight: "800" },
    bang: { color: theme.colors.error, fontSize: typography.body, fontWeight: "800" },
    timelineRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    timeLabel: {
      width: 44,
      textAlign: "right",
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      fontWeight: "700",
    },
    timeLabelOverdue: { color: theme.colors.error },
    railDot: { width: 10, height: 10, borderRadius: 5 },
    nowLine: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, minHeight: 32 },
    nowRule: { flex: 1, height: 2, borderRadius: 1, backgroundColor: theme.colors.primary },
    quietLine: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.xs,
      minHeight: 48,
    },
    quietText: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      fontWeight: "600",
    },
    detailTitle: { color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" },
  });

  const renderRow = (item: DayTaskItem, queueIndex?: number) => {
    const task = item.occurrence.task;
    const done = task.status === "done";
    const subject = subjectName(task.subjectId);
    const barColor = subject
      ? subjectColor(profileSubjectCatalogId({ name: subject }))
      : theme.colors.outline;
    const meta = metaOf(item);
    return (
      <View
        key={item.occurrence.displayId}
        style={[ui.row, item.overdue && !done ? ui.rowOverdue : null]}
      >
        <SpringCheck
          checked={done}
          label={task.title}
          onPress={() => onToggle(task, item.occurrence)}
        />
        {queueIndex !== undefined ? (
          <View style={[ui.queueNumber, { backgroundColor: barColor }]}>
            <Text style={ui.queueNumberText}>{queueIndex + 1}</Text>
          </View>
        ) : (
          <View style={[ui.colorBar, { backgroundColor: barColor }]} />
        )}
        <Pressable
          style={ui.rowTexts}
          onPress={() => setDetail(item)}
          accessibilityRole="button"
          accessibilityLabel={t("declutter.tasksRowA11y", { title: task.title, meta })}
          testID={rowTestId(item.occurrence.displayId)}
        >
          <Text style={[ui.rowTitle, done ? ui.rowTitleDone : null]} numberOfLines={2}>
            {task.title}
          </Text>
          {meta ? (
            <Text
              style={[ui.rowMeta, item.overdue && !done ? ui.rowMetaOverdue : null]}
              numberOfLines={1}
            >
              {meta}
            </Text>
          ) : null}
        </Pressable>
        {!done && (task.priority === "high" || item.overdue) ? (
          <Text style={ui.bang} accessibilityElementsHidden>
            {BANG}
          </Text>
        ) : null}
      </View>
    );
  };

  const hero = plan.hero;
  const heroEyebrow = hero
    ? hero.overdue && hero.occurrence.task.startsAt
      ? t("declutter.tasksStartByOverdue", { time: timeOf(hero.occurrence.task.startsAt) })
      : hero.overdue
        ? t("declutter.tasksStartByOverdueDay", {
            date: formatDayShort(
              isoToLocalInputs(
                (hero.occurrence.task.startsAt ?? hero.occurrence.task.dueAt) as string,
                tz,
              ).dateKey,
            ),
          })
        : t("declutter.tasksStartBy")
    : null;
  const dayPending = plan.timedPending + plan.anytime.length;
  const subtitle = plan.isToday
    ? t("declutter.tasksDaySubtitle", {
        date: formatDayShort(plan.selectedKey),
        today: t("declutter.tasksTodayCount", { count: plan.pendingToday }),
        overdue: t("declutter.tasksOverdueCount", { count: plan.overdueCount }),
      })
    : `${formatDayShort(plan.selectedKey)} · ${t("declutter.tasksForDayCount", { count: dayPending })}`;

  const detailTask = detail?.occurrence.task ?? null;
  const queueHeroA11y = hero
    ? t("declutter.tasksQueueHeroTitle", { count: plan.queue.length }) +
      ". " +
      hero.occurrence.task.title
    : undefined;
  const detailTimeLabel =
    detailTask?.startsAt && detailTask.endsAt
      ? formatDayShort(isoToLocalInputs(detailTask.startsAt, tz).dateKey) +
        " · " +
        timeOf(detailTask.startsAt) +
        "–" +
        timeOf(detailTask.endsAt)
      : "";

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Text style={ui.subtitle}>{subtitle}</Text>

      {/* Week strip with real load. */}
      <View style={ui.weekRow}>
        {plan.week.map((day) => {
          const selected = day.key === plan.selectedKey;
          const isTodayCell = day.key === plan.todayKey;
          const letter = new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(
            new Date(`${day.key}T12:00:00`),
          );
          const number = Number(day.key.slice(8, 10));
          const cell = (
            <>
              <Text
                style={[
                  ui.dayLetter,
                  {
                    color: selected
                      ? theme.areas.planning.onContainer
                      : theme.colors.onSurfaceMuted,
                  },
                ]}
              >
                {letter}
              </Text>
              <Text
                style={[
                  ui.dayNumber,
                  { color: selected ? theme.areas.planning.onContainer : theme.colors.onSurface },
                ]}
              >
                {number}
              </Text>
              <View style={ui.dots}>
                {Array.from({ length: Math.min(3, day.pending) }, (_, index) => (
                  <View
                    key={index}
                    style={[
                      ui.dot,
                      {
                        backgroundColor: selected
                          ? theme.areas.planning.onContainer
                          : theme.colors.primary,
                      },
                    ]}
                  />
                ))}
                {day.hasOverdue ? (
                  <View style={[ui.dot, { backgroundColor: theme.colors.error }]} />
                ) : null}
              </View>
            </>
          );
          return (
            <Pressable
              key={day.key}
              onPress={() => setSelectedKey(day.key)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={t("declutter.tasksWeekDayA11y", {
                date: formatDayShort(day.key),
                count: day.pending,
              })}
              testID={dayTestId(day.key)}
              style={{ flex: 1 }}
            >
              {selected ? (
                <GradientSurface
                  area={theme.areas.planning}
                  decorativeSize={0}
                  radius={theme.shape.card}
                  emphasis="supporting"
                  style={{ ...ui.dayCell, ...(isTodayCell ? ui.dayCellToday : null) }}
                >
                  {cell}
                </GradientSurface>
              ) : (
                <View style={[ui.dayCell, isTodayCell ? ui.dayCellToday : null]}>{cell}</View>
              )}
            </Pressable>
          );
        })}
      </View>

      {planLine}

      {/* Hero: Comece por / Seu dia, sem grade / honest states. */}
      {plan.isToday && hero && plan.queueMode ? (
        <HeroCard
          area={theme.areas.planning}
          icon="format-list-checks"
          eyebrow={t("declutter.tasksQueueHeroEyebrow")}
          title={t("declutter.tasksQueueHeroTitle", { count: plan.queue.length })}
          subtitle={t("declutter.tasksQueueHeroSubtitle")}
          ctaLabel={t("declutter.tasksStart")}
          onPress={() => onStart(hero.occurrence.task)}
          accessibilityLabel={queueHeroA11y}
          testID={HERO_TEST_ID}
        />
      ) : plan.isToday && hero ? (
        <HeroCard
          area={theme.areas.planning}
          icon="play-circle-outline"
          eyebrow={heroEyebrow ?? undefined}
          title={hero.occurrence.task.title}
          subtitle={metaOf(hero) || undefined}
          ctaLabel={t("declutter.tasksStart")}
          onPress={() => onStart(hero.occurrence.task)}
          testID={HERO_TEST_ID}
        />
      ) : plan.isToday && plan.done.length > 0 && dayPending === 0 ? (
        <Card>
          <EmptyState
            icon="check-circle-outline"
            title={t("declutter.tasksAllDone")}
            body={t("declutter.tasksAllDoneBody")}
          />
        </Card>
      ) : dayPending === 0 && plan.overdueBefore.length === 0 ? (
        <Card>
          <EmptyState
            icon={EMPTY_DAY_ICON}
            title={t("declutter.tasksEmptyDay")}
            body={t("declutter.tasksEmptyDayBody")}
            actionLabel={t("planning.newTask")}
            onAction={onNew}
          />
        </Card>
      ) : null}

      {/* Queue mode: numbered suggested order. */}
      {plan.queueMode && plan.queue.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={ui.sectionLabel}>
            {plan.isToday ? t("declutter.tasksQueueSection") : t("declutter.tasksQueueSectionDay")}
          </Text>
          {plan.queue.map((item, index) => renderRow(item, index))}
        </View>
      ) : null}

      {/* Timed day: quando der + timeline. */}
      {!plan.queueMode && plan.anytime.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <View style={ui.sectionRow}>
            <Text style={ui.sectionLabel}>
              {plan.isToday
                ? t("declutter.tasksAnytimeSection")
                : t("declutter.tasksAnytimeSectionDay")}
            </Text>
            <Text style={ui.quietText}>{plan.anytime.length}</Text>
          </View>
          {plan.anytime.map((item) => renderRow(item))}
          <Text style={ui.quietText}>{t("declutter.tasksAnytimeHint")}</Text>
        </View>
      ) : null}
      {!plan.queueMode ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={ui.sectionLabel}>{t("declutter.tasksTimelineSection")}</Text>
          {plan.timeline.map((entry, index) =>
            entry.kind === "now" ? (
              <View key={nowKey(index)} style={ui.nowLine}>
                <Text style={[ui.timeLabel, { color: theme.colors.primary }]}>
                  {timeOf(new Date(nowMs).toISOString())}
                </Text>
                <View style={[ui.railDot, { backgroundColor: theme.colors.primary }]} />
                <View style={ui.nowRule} />
                <Text style={ui.quietText}>
                  {entry.freeUntilIso
                    ? t("declutter.tasksNowFreeUntil", { time: timeOf(entry.freeUntilIso) })
                    : t("declutter.tasksNow")}
                </Text>
              </View>
            ) : (
              <View key={entry.item.occurrence.displayId} style={ui.timelineRow}>
                <Text style={[ui.timeLabel, entry.item.overdue ? ui.timeLabelOverdue : null]}>
                  {entry.item.occurrence.task.startsAt
                    ? timeOf(entry.item.occurrence.task.startsAt)
                    : ""}
                </Text>
                <View
                  style={[
                    ui.railDot,
                    {
                      backgroundColor: entry.item.overdue
                        ? theme.colors.error
                        : subjectName(entry.item.occurrence.task.subjectId)
                          ? subjectColor(
                              profileSubjectCatalogId({
                                name: subjectName(entry.item.occurrence.task.subjectId) as string,
                              }),
                            )
                          : theme.colors.primary,
                    },
                  ]}
                />
                <View style={{ flex: 1, minWidth: 0 }}>{renderRow(entry.item)}</View>
              </View>
            ),
          )}
        </View>
      ) : null}

      {/* Tomorrow peek + quiet expandables. */}
      {plan.tomorrowPeek ? (
        <Pressable
          style={ui.quietLine}
          onPress={() => setSelectedKey(addDaysToDateKey(plan.todayKey, 1))}
          accessibilityRole="button"
          accessibilityLabel={t("declutter.tasksTomorrowPeek", {
            title: plan.tomorrowPeek.occurrence.task.title,
          })}
        >
          <Text style={ui.quietText} numberOfLines={1}>
            {t("declutter.tasksTomorrowPeek", {
              title: plan.tomorrowPeek.occurrence.task.title,
            })}
            {plan.tomorrowPeek.occurrence.task.startsAt
              ? ` · ${timeOf(plan.tomorrowPeek.occurrence.task.startsAt)}`
              : ""}
            {plan.tomorrowPending > 1
              ? ` · ${t("declutter.tasksTomorrowMore", { count: plan.tomorrowPending - 1 })}`
              : ""}
          </Text>
          <Icon name="chevron-right" size={18} color={theme.colors.onSurfaceMuted} />
        </Pressable>
      ) : null}

      {plan.done.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Pressable
            style={ui.quietLine}
            onPress={() => setDoneOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: doneOpen }}
          >
            <Text style={ui.quietText}>
              {plan.isToday
                ? t("declutter.tasksDoneToday", { count: plan.done.length })
                : t("declutter.tasksDoneDay", { count: plan.done.length })}
            </Text>
            <AccordionChevron expanded={doneOpen} />
          </Pressable>
          <AccordionReveal expanded={doneOpen} spacing={theme.spacing.sm}>
            <View style={{ gap: theme.spacing.sm }}>
              {plan.done.map((item) => renderRow(item))}
            </View>
          </AccordionReveal>
        </View>
      ) : null}

      {plan.noDate.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Pressable
            style={ui.quietLine}
            onPress={() => setNoDateOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: noDateOpen }}
          >
            <Text style={ui.quietText}>
              {t("declutter.tasksNoDate", { count: plan.noDate.length })}
            </Text>
            <AccordionChevron expanded={noDateOpen} />
          </Pressable>
          <AccordionReveal expanded={noDateOpen} spacing={theme.spacing.sm}>
            <View style={{ gap: theme.spacing.sm }}>
              {plan.noDate.map((item) => renderRow(item))}
            </View>
          </AccordionReveal>
        </View>
      ) : null}

      {plan.afterWeek.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Pressable
            style={ui.quietLine}
            onPress={() => setAfterWeekOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: afterWeekOpen }}
          >
            <Text style={ui.quietText}>
              {t("declutter.tasksAfterWeek", { count: plan.afterWeek.length })}
            </Text>
            <AccordionChevron expanded={afterWeekOpen} />
          </Pressable>
          <AccordionReveal expanded={afterWeekOpen} spacing={theme.spacing.sm}>
            <View style={{ gap: theme.spacing.sm }}>
              {plan.afterWeek.map((item) => renderRow(item))}
            </View>
          </AccordionReveal>
        </View>
      ) : null}

      <Text style={ui.quietText}>{t("declutter.tasksTimeHint")}</Text>

      {/* Detail drawer: meta, notes, complete/edit/delete. */}
      <GlassSheet
        visible={detail !== null}
        onClose={() => setDetail(null)}
        closeLabel={t("ui.close")}
      >
        {detail && detailTask ? (
          <ScrollView contentContainerStyle={{ gap: theme.spacing.md, padding: theme.spacing.lg }}>
            <Text style={ui.detailTitle}>{detailTask.title}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
              {subjectName(detailTask.subjectId) ? (
                <Chip label={subjectName(detailTask.subjectId) as string} />
              ) : null}
              {topicName(detailTask.topicId) ? (
                <Chip label={topicName(detailTask.topicId) as string} />
              ) : null}
              {detailTask.startsAt && detailTask.endsAt ? (
                <Chip icon="clock-outline" label={detailTimeLabel} />
              ) : null}
              {detailTask.dueAt ? (
                <Chip
                  icon="calendar-alert-outline"
                  label={formatDayShort(isoToLocalInputs(detailTask.dueAt, tz).dateKey)}
                />
              ) : null}
              <Chip
                icon="flag-outline"
                tone={detailTask.priority === "high" ? "warning" : "neutral"}
                label={t(
                  detailTask.priority === "high"
                    ? "planning.priorityHigh"
                    : detailTask.priority === "low"
                      ? "planning.priorityLow"
                      : "planning.priorityNormal",
                )}
              />
              {recurrenceLabel(detailTask) ? (
                <Chip icon="calendar-sync-outline" label={recurrenceLabel(detailTask) as string} />
              ) : null}
              {detailTask.reminderAt ? (
                <Chip icon="bell-outline" label={timeOf(detailTask.reminderAt)} />
              ) : null}
            </View>
            {detailTask.description ? (
              <Text style={styles.body}>{detailTask.description}</Text>
            ) : null}
            <AppButton
              label={detailTask.status === "done" ? t("planning.reopen") : t("planning.complete")}
              icon={detailTask.status === "done" ? "undo-variant" : "check"}
              variant="primary"
              onPress={() => {
                onToggle(detailTask, detail.occurrence);
                setDetail(null);
              }}
            />
            <AppButton
              label={t("planning.edit")}
              icon="pencil-outline"
              variant="tonal"
              onPress={() => {
                const item = detail;
                setDetail(null);
                onEdit(item.occurrence.task, item.occurrence);
              }}
            />
            <AppButton
              label={t("planning.delete")}
              icon="trash-can-outline"
              variant="danger"
              onPress={() => {
                const item = detail;
                setDetail(null);
                onDelete(item.occurrence.task, item.occurrence);
              }}
            />
          </ScrollView>
        ) : null}
      </GlassSheet>
    </View>
  );
}
