/**
 * Sessões C · Calendário de constância (Gabriel chose C,
 * 2026-12-29), replacing the 0.1 inline section in
 * planning-screen (duplicated title, history buried behind
 * Planejado × estudado, always-open manual form with typed
 * date/time, giant cards with full-width Excluir, flat list
 * silently cut at 20, raw "192 min" totals, topic/notes
 * invisible, half-dead empty state).
 *
 *  1. Hero is the day map: last 5 weeks (Mon–Sun rows) as an
 *     intensity grid from real studied minutes, today outlined,
 *     future days of this week honest and dimmed. Every cell is
 *     announced in text ("sexta-feira, 29 de dezembro: 47 min,
 *     2 sessões") — intensity is never color-only. Static views,
 *     no continuous animation (weak devices, reduced motion).
 *  2. Below, the selected day (starts today): readable total
 *     ("1h05", never raw minutes), its sessions with subject ·
 *     topic, time, kind and notes visible. Tapping a session
 *     opens the detail drawer: Estudar de novo (Timer prepared
 *     with subject/topic/duration), corrigir, excluir with
 *     confirmation — no destructive button loose in the list.
 *  3. Two tonal tiles: Semana (drawer with Mon–Sun totals, tap
 *     selects the day) and Por matéria (planned × studied
 *     drawer). Sessions older than the grid stay reachable
 *     behind "Anteriores", paged explicitly — never a silent cut.
 *  4. Manual entry is a GlassSheet drawer, today/now pre-filled
 *     (start = now − duration until touched), duration presets
 *     + stepper, date/time steppers — nothing typed raw except
 *     notes. Topic is selectable (manual sessions used to lose it).
 *  5. First time: honest empty grid with today outlined ("um
 *     foco já pinta o dia"), presets 15/25/50/Livre, the track
 *     subject ready, manual as the quiet secondary path. No
 *     streak, no guilt language anywhere.
 *
 * Past/constancy only — this never duplicates the Agenda
 * (future/tasks). Island/Responder untouched, no floating
 * gear; glass only on bar/drawers; fixed bar focus-owned,
 * pathname /progress. Recording semantics unchanged.
 */
import { useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import {
  addDaysToDateKey,
  localDateKey,
  timerElapsedMs,
  timerRemainingMs,
  type StudySession,
  type Subject,
  type SubjectPlanRow,
  type TimerState,
  type Topic,
} from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { profileSubjectCatalogId, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
import { subjectColor } from "../../knowledge-web/knowledge-logic";
import { formatClock, isoToLocalInputs, localInputToIso } from "../../services/planning-logic";
import type { QuestionChrome } from "../../store/ui-store";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AccordionChevron, AccordionReveal } from "../accordion";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Chip } from "../chip";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { Icon, type IconName } from "../icon";
import { ProgressBar } from "../progress-bar";
import { TextField } from "../text-field";
import { TABULAR_NUMBERS } from "../ui-rhythm";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  buildHeatmap,
  bySubjectWeek,
  clampManualMinutes,
  groupByDayDesc,
  MANUAL_DURATION_PRESETS,
  mondayOfWeek,
  olderSessions,
  readableDuration,
  sessionsInRange,
  sessionsOfDay,
  shiftTime,
  summarize,
  weekDays,
  type HeatmapDay,
} from "./sessions-logic";

export interface SessionInputLike {
  subjectId: string | null;
  topicId: string | null;
  startedAt: string;
  durationMinutes: number;
  notes: string | null;
}

export interface SessionsSectionProps {
  sessions: StudySession[];
  subjects: Subject[];
  topics: Topic[];
  weekPlan: SubjectPlanRow[];
  timer: TimerState;
  timeZone: string;
  nowMs: number;
  busy: boolean;
  feedback: { message: string | null; error: string | null };
  /** Resolves true when saved (drawer closes), false to stay. */
  onSaveManual: (input: SessionInputLike) => Promise<boolean>;
  onCorrect: (sessionId: string, input: SessionInputLike) => Promise<boolean>;
  onDelete: (session: StudySession) => Promise<void>;
  /** Prepare the Timer with this session and open it. */
  onStudyAgain: (session: StudySession) => void;
  /** Open the Timer section (new session / back to running focus). */
  onOpenTimer: () => void;
  /** First focus: configure + start in one tap (empty state). */
  onStartFirstFocus: (subjectId: string | null, minutes: number | null) => void;
}

type SheetState =
  | { kind: "manual" }
  | { kind: "detail"; sessionId: string; fromOlder?: boolean }
  | { kind: "edit"; sessionId: string }
  | { kind: "week" }
  | { kind: "bySubject" }
  | { kind: "older" }
  | null;

const NEW_BAR_TEST_ID = "sessions-new-bar";
const MANUAL_BAR_TEST_ID = "sessions-manual-bar";
const OLDER_PAGE = 20;
const dayTestId = (dateKey: string) => `sessions-day-${dateKey}`;
const rowTestId = (id: string) => `sessions-row-${id}`;
const presetTestId = (value: number | "free") => `sessions-preset-${value}`;
const DETAIL_AGAIN_TEST_ID = "sessions-detail-again";
const DETAIL_EDIT_TEST_ID = "sessions-detail-edit";
const DETAIL_DELETE_TEST_ID = "sessions-detail-delete";
const OLDER_MORE_TEST_ID = "sessions-older-more";
const EMPTY_START_TEST_ID = "sessions-empty-start";
const EMPTY_MANUAL_TEST_ID = "sessions-empty-manual";
const OLDER_TEST_ID = "sessions-older";
const FORM_SAVE_TEST_ID = "sessions-form-save";
const MANUAL_SHEET_KEY = "manual";
const ON_TILE_ICON = "#FFFFFF";
const EMPTY_DAY_ICON: IconName = "calendar-blank-outline";
const weekDayTestId = (dateKey: string) => `sessions-week-day-${dateKey}`;

export function SessionsSection(props: SessionsSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [olderVisible, setOlderVisible] = useState(OLDER_PAGE);
  const [emptyPreset, setEmptyPreset] = useState<number | "free">(25);

  const todayKey = localDateKey(new Date(props.nowMs), props.timeZone);
  const [selectedKey, setSelectedKey] = useState(todayKey);
  // A day rollover while mounted never leaves a future selected.
  const selected = selectedKey > todayKey ? todayKey : selectedKey;

  const dayKeyOf = useMemo(
    () => (session: StudySession) => localDateKey(new Date(session.startedAt), props.timeZone),
    [props.timeZone],
  );
  const live = useMemo(
    () => props.sessions.filter((session) => !session.deletedAt),
    [props.sessions],
  );
  const empty = live.length === 0;
  const heatmap = useMemo(() => buildHeatmap(live, todayKey, dayKeyOf), [live, todayKey, dayKeyOf]);
  const period = useMemo(() => {
    const first = heatmap[0]?.dateKey ?? todayKey;
    return summarize(sessionsInRange(live, first, todayKey, dayKeyOf), dayKeyOf);
  }, [live, heatmap, todayKey, dayKeyOf]);
  const selectedSessions = useMemo(
    () => sessionsOfDay(live, selected, dayKeyOf),
    [live, selected, dayKeyOf],
  );
  const selectedSeconds = selectedSessions.reduce(
    (sum, session) => sum + session.durationSeconds,
    0,
  );
  const todaySessions = useMemo(
    () => sessionsOfDay(live, todayKey, dayKeyOf),
    [live, todayKey, dayKeyOf],
  );
  const todaySeconds = todaySessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  const week = useMemo(() => weekDays(live, todayKey, dayKeyOf), [live, todayKey, dayKeyOf]);
  const weekSummary = useMemo(() => {
    const monday = mondayOfWeek(todayKey);
    return summarize(
      sessionsInRange(live, monday, addDaysToDateKey(monday, 6), dayKeyOf),
      dayKeyOf,
    );
  }, [live, todayKey, dayKeyOf]);
  const subjectRows = useMemo(
    () => bySubjectWeek(live, props.weekPlan, todayKey, dayKeyOf),
    [live, props.weekPlan, todayKey, dayKeyOf],
  );
  const older = useMemo(() => olderSessions(live, todayKey, dayKeyOf), [live, todayKey, dayKeyOf]);

  const subjectName = (id: string | null) =>
    props.subjects.find((subject) => subject.id === id)?.name ?? null;
  const topicName = (id: string | null) =>
    props.topics.find((topic) => topic.id === id)?.name ?? null;
  const displaySubject = (id: string | null) => subjectName(id) ?? t("sessionsUi.noSubject");
  const kindLabel = (session: StudySession) =>
    session.kind === "manual"
      ? t("planning.kindManual")
      : session.kind === "free"
        ? t("planning.kindFree")
        : t("planning.kindPomodoro");
  const duration = (seconds: number) => readableDuration(seconds, t("planning.minutesUnit"));
  const sessionsWord = (count: number) => t("sessionsUi.sessionsCount", { count });
  const daysWord = (count: number) => t("sessionsUi.daysCount", { count });

  const formatDateLong = (dateKey: string) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(new Date(`${dateKey}T12:00:00`));
  const formatDateShort = (dateKey: string) =>
    new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" }).format(
      new Date(`${dateKey}T12:00:00`),
    );
  const dayTitle = (dateKey: string) =>
    dateKey === todayKey
      ? t("planning.today")
      : dateKey === addDaysToDateKey(todayKey, -1)
        ? t("sessionsUi.yesterday")
        : formatDateLong(dateKey);

  const firstSubjectId = props.timer.subjectId ?? props.subjects[0]?.id ?? null;
  const timerBusy = props.timer.status !== "idle";

  /* Fixed bar above the island ------------------------------------- */

  const actionsRef = useRef({
    openTimer: props.onOpenTimer,
    openManual: () => setSheet({ kind: "manual" }),
    startFirst: () =>
      props.onStartFirstFocus(firstSubjectId, emptyPreset === "free" ? null : emptyPreset),
  });
  actionsRef.current = {
    openTimer: props.onOpenTimer,
    openManual: () => setSheet({ kind: "manual" }),
    startFirst: () =>
      props.onStartFirstFocus(firstSubjectId, emptyPreset === "free" ? null : emptyPreset),
  };

  const timerClock = formatClock(
    props.timer.mode === "pomodoro"
      ? (timerRemainingMs(props.timer, props.nowMs) ?? 0)
      : timerElapsedMs(props.timer, props.nowMs),
  );
  const chrome = useMemo<QuestionChrome>(() => {
    if (timerBusy) {
      const title =
        props.timer.status === "paused"
          ? t("sessionsUi.barPaused", { clock: timerClock })
          : props.timer.phase !== "focus" && props.timer.mode === "pomodoro"
            ? t("sessionsUi.barBreak", { clock: timerClock })
            : t("sessionsUi.barRunning", { clock: timerClock });
      return {
        pathname: "/progress",
        hideHeader: false,
        footer: {
          label: t("sessionsUi.barBackToTimer"),
          actionLabel: t("sessionsUi.barBackToTimer"),
          actionIcon: "timer-outline",
          summaryTitle: title,
          summarySubtitle: t("sessionsUi.barRunningBody", {
            subject: displaySubject(props.timer.subjectId),
          }),
          busy: props.busy,
          disabled: props.busy,
          testID: NEW_BAR_TEST_ID,
          onPress: () => actionsRef.current.openTimer(),
          secondary: {
            label: t("sessionsUi.barManual"),
            actionLabel: t("sessionsUi.barManual"),
            actionIcon: "plus",
            testID: MANUAL_BAR_TEST_ID,
            disabled: props.busy,
            onPress: () => actionsRef.current.openManual(),
          },
        },
      };
    }
    if (empty) {
      return {
        pathname: "/progress",
        hideHeader: false,
        footer: {
          label: t("sessionsUi.barStartFocus"),
          actionLabel: t("sessionsUi.barStartFocus"),
          actionIcon: "play",
          summaryTitle: t("sessionsUi.barEmptyTitle"),
          summarySubtitle: t("sessionsUi.barEmptyBody"),
          busy: props.busy,
          disabled: props.busy,
          testID: NEW_BAR_TEST_ID,
          onPress: () => actionsRef.current.startFirst(),
        },
      };
    }
    return {
      pathname: "/progress",
      hideHeader: false,
      footer: {
        label: t("sessionsUi.barNew"),
        actionLabel: t("sessionsUi.barNew"),
        actionIcon: "play",
        summaryTitle:
          todaySeconds > 0
            ? t("sessionsUi.barToday", { duration: duration(todaySeconds) })
            : t("sessionsUi.barTodayEmptyTitle"),
        summarySubtitle: t("sessionsUi.barSubtitle"),
        busy: props.busy,
        disabled: props.busy,
        testID: NEW_BAR_TEST_ID,
        onPress: () => actionsRef.current.openTimer(),
        secondary: {
          label: t("sessionsUi.barManual"),
          actionLabel: t("sessionsUi.barManual"),
          actionIcon: "plus",
          testID: MANUAL_BAR_TEST_ID,
          disabled: props.busy,
          onPress: () => actionsRef.current.openManual(),
        },
      },
    };
    // displaySubject/duration read t + subjects only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    timerBusy,
    empty,
    props.busy,
    props.timer.status,
    props.timer.phase,
    props.timer.mode,
    props.timer.subjectId,
    timerClock,
    todaySeconds,
    t,
  ]);
  useOwnedQuestionChrome(chrome);

  /* Shared styles ---------------------------------------------------- */

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };
  const sectionHint = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "600" as const,
  };
  const rowSurface = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: theme.spacing.sm,
    minHeight: 64,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.shape.card,
    borderCurve: theme.effects.cornerCurve,
    backgroundColor: theme.colors.surfaceContainerLow,
    borderWidth: theme.effects.cardBorderWidth,
    borderColor: theme.effects.translucent ? theme.colors.glassBorder : theme.colors.outlineVariant,
  };

  /* Hero heatmap ------------------------------------------------------ */

  const heroArea = theme.areas.planning;
  const weekdayLetters = week.map((day) =>
    new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(
      new Date(`${day.dateKey}T12:00:00`),
    ),
  );
  const cellLabel = (cell: HeatmapDay) => {
    const date = cell.isToday
      ? `${formatDateLong(cell.dateKey)}, ${t("sessionsUi.todayWord")}`
      : formatDateLong(cell.dateKey);
    if (cell.isFuture) return t("sessionsUi.dayA11yFuture", { date });
    if (cell.sessions === 0) return t("sessionsUi.dayA11yEmpty", { date });
    return t("sessionsUi.dayA11y", {
      date,
      duration: duration(cell.seconds),
      sessions: sessionsWord(cell.sessions),
    });
  };
  const levelOpacity = [0, 0.28, 0.5, 0.74, 1] as const;

  const hero = (
    <GradientSurface
      area={heroArea}
      decorativeIcon="calendar-month-outline"
      radius={theme.shape.hero}
    >
      <View style={{ padding: 20, gap: theme.spacing.md }}>
        <Text
          style={{
            color: heroArea.onContainerMuted,
            fontSize: typography.caption,
            fontWeight: "800",
            letterSpacing: 0.8,
          }}
        >
          {period.sessions === 0
            ? t("sessionsUi.heroEyebrowEmpty")
            : t("sessionsUi.heroEyebrow", {
                count: period.days,
                duration: duration(period.seconds),
              })}
        </Text>
        <View style={{ gap: 6 }}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ flexDirection: "row", gap: 6 }}
          >
            {weekdayLetters.map((letter, index) => (
              <Text
                key={index}
                style={{
                  flex: 1,
                  textAlign: "center",
                  color: heroArea.onContainerMuted,
                  fontSize: typography.caption,
                  fontWeight: "800",
                }}
              >
                {letter}
              </Text>
            ))}
          </View>
          {[0, 1, 2, 3, 4].map((row) => (
            <View key={row} style={{ flexDirection: "row", gap: 6 }}>
              {heatmap.slice(row * 7, row * 7 + 7).map((cell) => {
                const isSelected = cell.dateKey === selected && !empty;
                return (
                  <Pressable
                    key={cell.dateKey}
                    testID={dayTestId(cell.dateKey)}
                    disabled={cell.isFuture || empty}
                    onPress={() => setSelectedKey(cell.dateKey)}
                    accessibilityRole="button"
                    accessibilityLabel={cellLabel(cell)}
                    accessibilityState={{ selected: isSelected, disabled: cell.isFuture }}
                    style={({ pressed }) => ({
                      flex: 1,
                      minHeight: 48,
                      borderRadius: 12,
                      borderCurve: theme.effects.cornerCurve,
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                      backgroundColor: heroArea.glassSurface,
                      borderWidth: isSelected ? 2.5 : cell.isToday ? 2 : 1,
                      borderColor:
                        isSelected || cell.isToday ? heroArea.onContainer : heroArea.glassBorder,
                      opacity: cell.isFuture ? 0.35 : pressed ? 0.8 : 1,
                    })}
                  >
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        backgroundColor: heroArea.accent,
                        opacity: levelOpacity[cell.level],
                      }}
                    />
                    <Text
                      style={{
                        color: heroArea.onContainer,
                        fontSize: typography.caption + 1,
                        fontWeight: cell.isToday || isSelected ? "800" : "600",
                        ...TABULAR_NUMBERS,
                      }}
                    >
                      {Number(cell.dateKey.slice(8, 10))}
                    </Text>
                    {cell.isToday ? (
                      <View
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: 3,
                          marginTop: 2,
                          backgroundColor: heroArea.onContainer,
                        }}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
        <Text
          style={{
            color: heroArea.onContainerMuted,
            fontSize: typography.caption,
            fontWeight: "600",
          }}
        >
          {empty ? t("sessionsUi.heroHintEmpty") : t("sessionsUi.heroHint")}
        </Text>
      </View>
    </GradientSurface>
  );

  /* Session rows ------------------------------------------------------- */

  const renderSessionRow = (session: StudySession, fromOlder = false) => {
    const subject = subjectName(session.subjectId);
    const topic = topicName(session.topicId);
    const title = topic
      ? `${displaySubject(session.subjectId)} · ${topic}`
      : displaySubject(session.subjectId);
    const time = isoToLocalInputs(session.startedAt, props.timeZone).time;
    const metaLine = `${time} · ${kindLabel(session)}`;
    return (
      <Pressable
        key={session.id}
        testID={rowTestId(session.id)}
        onPress={() => setSheet({ kind: "detail", sessionId: session.id, fromOlder })}
        accessibilityRole="button"
        accessibilityLabel={[
          t("sessionsUi.sessionA11y", {
            subject: title,
            time,
            kind: kindLabel(session),
            duration: duration(session.durationSeconds),
          }),
          session.notes,
        ]
          .filter(Boolean)
          .join(". ")}
        style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: subject
              ? subjectColor(profileSubjectCatalogId({ name: subject }))
              : theme.colors.outline,
          }}
        >
          <Icon
            name={profileSubjectIcon({ name: displaySubject(session.subjectId) })}
            size={20}
            color={ON_TILE_ICON}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" }}
          >
            {title}
          </Text>
          <Text numberOfLines={1} style={sectionHint}>
            {metaLine}
          </Text>
          {session.notes ? (
            <Text
              numberOfLines={2}
              style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}
            >
              {session.notes}
            </Text>
          ) : null}
        </View>
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.body,
            fontWeight: "800",
            ...TABULAR_NUMBERS,
          }}
        >
          {duration(session.durationSeconds)}
        </Text>
      </Pressable>
    );
  };

  /* Tiles ---------------------------------------------------------------- */

  const renderTile = ({
    testID,
    area,
    icon,
    title,
    meta,
    onPress,
  }: {
    testID: string;
    area: AreaTokens;
    icon: IconName;
    title: string;
    meta: string;
    onPress: () => void;
  }) => (
    <View style={{ flex: 1, minWidth: 0, minHeight: 118 }}>
      <GradientSurface area={area} decorativeIcon={icon} emphasis="supporting" style={{ flex: 1 }}>
        <Pressable
          testID={testID}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={[title, meta].join(". ")}
          style={({ pressed }) => ({
            flex: 1,
            padding: 16,
            justifyContent: "space-between",
            gap: 10,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <View
            style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
          >
            <GlassIconTile area={area} icon={icon} />
            <Icon name="chevron-right" size={22} color={area.onContainerMuted} />
          </View>
          <View style={{ gap: 2, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={{ color: area.onContainer, fontSize: typography.label + 3, fontWeight: "800" }}
            >
              {title}
            </Text>
            <Text
              numberOfLines={2}
              style={{
                color: area.onContainerMuted,
                fontSize: typography.caption + 1,
                fontWeight: "600",
              }}
            >
              {meta}
            </Text>
          </View>
        </Pressable>
      </GradientSurface>
    </View>
  );

  /* Drawers -------------------------------------------------------------- */

  const detailSession =
    sheet?.kind === "detail" || sheet?.kind === "edit"
      ? (live.find((session) => session.id === sheet.sessionId) ?? null)
      : null;

  const confirmDelete = (session: StudySession) => {
    Alert.alert(t("sessionsUi.deleteTitle"), t("sessionsUi.deleteBody"), [
      { text: t("ui.cancel"), style: "cancel" },
      {
        text: t("planning.delete"),
        style: "destructive",
        onPress: () => {
          setSheet(null);
          void props.onDelete(session);
        },
      },
    ]);
  };

  const drawerTitle = (title: string) => (
    <Text
      accessibilityRole="header"
      style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
    >
      {title}
    </Text>
  );

  const detailKindSuffix = detailSession ? ` · ${kindLabel(detailSession)}` : "";
  const detailSheet = detailSession ? (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 2 }}>
        {drawerTitle(
          topicName(detailSession.topicId)
            ? `${displaySubject(detailSession.subjectId)} · ${topicName(detailSession.topicId)}`
            : displaySubject(detailSession.subjectId),
        )}
        <Text style={sectionHint}>
          {t("sessionsUi.detailWhen", {
            date: formatDateLong(dayKeyOf(detailSession)),
            start: isoToLocalInputs(detailSession.startedAt, props.timeZone).time,
            end: isoToLocalInputs(detailSession.endedAt, props.timeZone).time,
          })}
          {detailKindSuffix}
        </Text>
      </View>
      <Text
        style={{
          color: theme.colors.onSurface,
          fontSize: typography.heading + 8,
          fontWeight: "800",
          ...TABULAR_NUMBERS,
        }}
      >
        {duration(detailSession.durationSeconds)}
      </Text>
      {detailSession.notes ? (
        <Text style={{ color: theme.colors.onSurface, fontSize: typography.body }}>
          {detailSession.notes}
        </Text>
      ) : null}
      {timerBusy ? (
        <AppButton
          testID={DETAIL_AGAIN_TEST_ID}
          label={t("sessionsUi.barBackToTimer")}
          icon="timer-outline"
          variant="primary"
          glass="prominent"
          onPress={() => {
            setSheet(null);
            props.onOpenTimer();
          }}
        />
      ) : (
        <View style={{ gap: theme.spacing.xs }}>
          <AppButton
            testID={DETAIL_AGAIN_TEST_ID}
            label={t("sessionsUi.studyAgain")}
            icon="play"
            variant="primary"
            glass="prominent"
            onPress={() => {
              setSheet(null);
              props.onStudyAgain(detailSession);
            }}
          />
          <Text style={[sectionHint, { textAlign: "center" }]}>
            {detailSession.kind === "free"
              ? t("sessionsUi.studyAgainFreeBody")
              : t("sessionsUi.studyAgainBody", {
                  duration: duration(detailSession.durationSeconds),
                })}
          </Text>
        </View>
      )}
      <AppButton
        testID={DETAIL_EDIT_TEST_ID}
        label={t("sessionsUi.correct")}
        icon="pencil-outline"
        variant="tonal"
        onPress={() => setSheet({ kind: "edit", sessionId: detailSession.id })}
      />
      <AppButton
        testID={DETAIL_DELETE_TEST_ID}
        label={t("planning.delete")}
        icon="trash-can-outline"
        variant="danger"
        onPress={() => confirmDelete(detailSession)}
      />
    </View>
  ) : null;

  const weekSheet = (
    <ScrollView contentContainerStyle={{ gap: theme.spacing.sm, paddingBottom: theme.spacing.sm }}>
      {drawerTitle(t("sessionsUi.weekDrawerTitle"))}
      <Text style={sectionHint}>{t("sessionsUi.weekDrawerBody")}</Text>
      {week.map((day) => (
        <Pressable
          key={day.dateKey}
          testID={weekDayTestId(day.dateKey)}
          disabled={day.isFuture}
          onPress={() => {
            setSelectedKey(day.dateKey);
            setSheet(null);
          }}
          accessibilityRole="button"
          accessibilityState={{ selected: day.dateKey === selected, disabled: day.isFuture }}
          accessibilityLabel={cellLabel({
            dateKey: day.dateKey,
            seconds: day.seconds,
            sessions: day.sessions,
            level: 0,
            isToday: day.isToday,
            isFuture: day.isFuture,
          })}
          style={({ pressed }) => [
            rowSurface,
            day.isFuture ? { opacity: 0.45 } : null,
            pressed ? { opacity: 0.8 } : null,
          ]}
        >
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.body,
                fontWeight: "700",
              }}
            >
              {dayTitle(day.dateKey)}
            </Text>
            <Text style={sectionHint}>{formatDateShort(day.dateKey)}</Text>
          </View>
          <Text style={{ color: theme.colors.onSurface, fontWeight: "800", ...TABULAR_NUMBERS }}>
            {day.sessions === 0 ? "—" : `${duration(day.seconds)} · ${sessionsWord(day.sessions)}`}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );

  const bySubjectSheet = (
    <ScrollView contentContainerStyle={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}>
      <View style={{ gap: 2 }}>
        {drawerTitle(t("sessionsUi.bySubjectTitle"))}
        <Text style={sectionHint}>{t("sessionsUi.bySubjectBody")}</Text>
      </View>
      {subjectRows.length === 0 ? (
        <Text style={{ color: theme.colors.onSurface, fontSize: typography.body }}>
          {t("sessionsUi.bySubjectEmpty")}
        </Text>
      ) : (
        subjectRows.map((row) => {
          const name = displaySubject(row.subjectId);
          const studied = t("sessionsUi.studiedLabel", {
            duration: duration(row.studiedSeconds),
          });
          const planned =
            row.plannedMinutes > 0
              ? t("sessionsUi.plannedLabel", { duration: duration(row.plannedMinutes * 60) })
              : t("sessionsUi.noPlan");
          const metaLine = `${studied} · ${sessionsWord(row.sessions)} · ${planned}`;
          return (
            <View key={row.subjectId ?? "__none__"} style={{ gap: theme.spacing.xs }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
                <Icon
                  name={profileSubjectIcon({ name })}
                  size={22}
                  color={theme.colors.onSurfaceMuted}
                />
                <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.onSurface,
                      fontSize: typography.body,
                      fontWeight: "700",
                    }}
                  >
                    {name}
                  </Text>
                  <Text style={sectionHint}>{metaLine}</Text>
                </View>
              </View>
              <ProgressBar
                value={
                  row.plannedMinutes > 0
                    ? Math.min(1, row.studiedSeconds / (row.plannedMinutes * 60))
                    : 0
                }
                accessibilityLabel={[name, studied, planned].join(": ")}
                color={theme.areas.planning.accent}
              />
            </View>
          );
        })
      )}
    </ScrollView>
  );

  const olderGroups = groupByDayDesc(older, dayKeyOf);
  let olderShown = 0;
  const olderSheet = (
    <ScrollView contentContainerStyle={{ gap: theme.spacing.sm, paddingBottom: theme.spacing.sm }}>
      {drawerTitle(t("sessionsUi.olderDrawerTitle"))}
      {olderGroups.map((group) => {
        if (olderShown >= olderVisible) return null;
        const slice = group.sessions.slice(0, olderVisible - olderShown);
        olderShown += slice.length;
        return (
          <View key={group.dateKey} style={{ gap: theme.spacing.sm }}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: theme.spacing.sm,
              }}
            >
              <Text style={sectionLabel}>{formatDateLong(group.dateKey)}</Text>
              <Text style={sectionHint}>{duration(group.seconds)}</Text>
            </View>
            {slice.map((session) => renderSessionRow(session, true))}
          </View>
        );
      })}
      {older.length > olderVisible ? (
        <AppButton
          testID={OLDER_MORE_TEST_ID}
          label={t("sessionsUi.seeMore")}
          icon="chevron-down"
          variant="tonal"
          onPress={() => setOlderVisible((count) => count + OLDER_PAGE)}
        />
      ) : null}
    </ScrollView>
  );

  /* Empty (first time) --------------------------------------------------- */

  const emptyContent = (
    <View style={{ gap: theme.spacing.md }}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("sessionsUi.emptyPresetGroup")}
        style={{ flexDirection: "row", gap: theme.spacing.sm }}
      >
        {([15, 25, 50, "free"] as const).map((value) => {
          const label =
            value === "free"
              ? t("timerUi.presetFree")
              : t("timerUi.presetMinutes", { minutes: value });
          const isSelected = emptyPreset === value;
          return (
            <Pressable
              key={String(value)}
              testID={presetTestId(value)}
              onPress={() => setEmptyPreset(value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected }}
              accessibilityLabel={label}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 52,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 8,
                borderRadius: theme.shape.full,
                backgroundColor: isSelected
                  ? theme.colors.surfaceContainerHighest
                  : theme.colors.surfaceContainerLow,
                borderWidth: isSelected ? 2 : 1,
                borderColor: isSelected ? theme.colors.onSurface : theme.colors.outlineVariant,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.onSurface,
                  fontWeight: "800",
                  fontSize: typography.label,
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        testID={EMPTY_START_TEST_ID}
        disabled={timerBusy || props.busy}
        onPress={() =>
          props.onStartFirstFocus(firstSubjectId, emptyPreset === "free" ? null : emptyPreset)
        }
        accessibilityRole="button"
        accessibilityLabel={[
          firstSubjectId
            ? t("sessionsUi.emptyStartSubject", { subject: displaySubject(firstSubjectId) })
            : t("sessionsUi.emptyStartNoSubject"),
          firstSubjectId
            ? t("sessionsUi.emptyStartSubjectBody")
            : t("sessionsUi.emptyStartNoSubjectBody"),
        ].join(". ")}
        style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: firstSubjectId
              ? subjectColor(profileSubjectCatalogId({ name: displaySubject(firstSubjectId) }))
              : theme.colors.outline,
          }}
        >
          <Icon
            name={profileSubjectIcon({ name: displaySubject(firstSubjectId) })}
            size={20}
            color={ON_TILE_ICON}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text
            style={{ color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" }}
          >
            {firstSubjectId
              ? t("sessionsUi.emptyStartSubject", { subject: displaySubject(firstSubjectId) })
              : t("sessionsUi.emptyStartNoSubject")}
          </Text>
          <Text style={sectionHint}>
            {firstSubjectId
              ? t("sessionsUi.emptyStartSubjectBody")
              : t("sessionsUi.emptyStartNoSubjectBody")}
          </Text>
        </View>
        <Icon name="play" size={22} color={theme.colors.onSurfaceMuted} />
      </Pressable>
      <Pressable
        testID={EMPTY_MANUAL_TEST_ID}
        onPress={() => setSheet({ kind: "manual" })}
        accessibilityRole="button"
        accessibilityLabel={[t("sessionsUi.emptyManual"), t("sessionsUi.emptyManualBody")].join(
          ". ",
        )}
        style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.areas.settings.accent,
          }}
        >
          <Icon name="pencil-outline" size={20} color={ON_TILE_ICON} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text
            style={{ color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" }}
          >
            {t("sessionsUi.emptyManual")}
          </Text>
          <Text style={sectionHint}>{t("sessionsUi.emptyManualBody")}</Text>
        </View>
        <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
      </Pressable>
      <Text style={sectionHint}>{t("sessionsUi.emptyNote")}</Text>
    </View>
  );

  /* Main ----------------------------------------------------------------- */

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Text style={sectionHint}>
        {empty ? t("sessionsUi.subtitleEmpty") : t("sessionsUi.subtitle")}
      </Text>
      {hero}
      {empty ? (
        emptyContent
      ) : (
        <>
          <View style={{ gap: theme.spacing.sm }}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: theme.spacing.sm,
              }}
            >
              <Text style={sectionLabel}>
                {selectedSessions.length === 0
                  ? dayTitle(selected)
                  : `${dayTitle(selected)} · ${duration(selectedSeconds)} · ${sessionsWord(selectedSessions.length)}`}
              </Text>
              <Text style={sectionHint}>{t("sessionsUi.selectedHint")}</Text>
            </View>
            {selectedSessions.length === 0 ? (
              <View style={[rowSurface, { minHeight: 56 }]}>
                <Icon name={EMPTY_DAY_ICON} size={22} color={theme.colors.onSurfaceMuted} />
                <Text
                  style={{
                    flex: 1,
                    color: theme.colors.onSurface,
                    fontSize: typography.body,
                    fontWeight: "600",
                  }}
                >
                  {selected === todayKey
                    ? t("sessionsUi.dayEmptyToday")
                    : t("sessionsUi.dayEmptyPast")}
                </Text>
              </View>
            ) : (
              selectedSessions.map((session) => renderSessionRow(session))
            )}
          </View>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            {renderTile({
              testID: "sessions-week-tile",
              area: theme.areas.settings,
              icon: "calendar-week-outline",
              title: t("sessionsUi.weekTileTitle", { duration: duration(weekSummary.seconds) }),
              meta:
                weekSummary.sessions === 0
                  ? t("sessionsUi.weekTileEmptyMeta")
                  : t("sessionsUi.weekTileMeta", {
                      sessions: sessionsWord(weekSummary.sessions),
                      days: daysWord(weekSummary.days),
                    }),
              onPress: () => setSheet({ kind: "week" }),
            })}
            {renderTile({
              testID: "sessions-by-subject-tile",
              area: theme.areas.ai,
              icon: "chart-bar",
              title: t("sessionsUi.bySubjectTile"),
              meta: t("sessionsUi.bySubjectTileMeta"),
              onPress: () => setSheet({ kind: "bySubject" }),
            })}
          </View>
          {older.length > 0 ? (
            <Pressable
              testID={OLDER_TEST_ID}
              onPress={() => {
                setOlderVisible(OLDER_PAGE);
                setSheet({ kind: "older" });
              }}
              accessibilityRole="button"
              accessibilityLabel={[
                t("sessionsUi.olderTitle"),
                t("sessionsUi.olderMeta", { count: older.length }),
              ].join(". ")}
              style={({ pressed }) => [rowSurface, pressed ? { opacity: 0.8 } : null]}
            >
              <Icon name="history" size={22} color={theme.colors.onSurfaceMuted} />
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.body,
                    fontWeight: "700",
                  }}
                >
                  {t("sessionsUi.olderTitle")}
                </Text>
                <Text style={sectionHint}>
                  {t("sessionsUi.olderMeta", { count: older.length })}
                </Text>
              </View>
              <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
            </Pressable>
          ) : null}
        </>
      )}

      {/* Feedback near the action, not at the top of the screen. */}
      {props.feedback.message ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <Icon name="check-circle-outline" size={22} color={theme.colors.success} />
          <Text
            accessibilityLiveRegion="polite"
            style={{
              flex: 1,
              color: theme.colors.success,
              fontWeight: "700",
              fontSize: typography.label + 1,
            }}
          >
            {props.feedback.message}
          </Text>
        </View>
      ) : null}
      {props.feedback.error ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <Icon name="alert-circle-outline" size={22} color={theme.colors.error} />
          <Text
            accessibilityLiveRegion="polite"
            style={{
              flex: 1,
              color: theme.colors.error,
              fontWeight: "700",
              fontSize: typography.label + 1,
            }}
          >
            {props.feedback.error}
          </Text>
        </View>
      ) : null}

      <GlassSheet
        visible={sheet !== null}
        onClose={() =>
          setSheet((current) =>
            current?.kind === "detail" && current.fromOlder ? { kind: "older" } : null,
          )
        }
        closeLabel={t("ui.close")}
      >
        {sheet?.kind === "manual" ? (
          <SessionFormSheet
            key={MANUAL_SHEET_KEY}
            title={t("planning.manualTitle")}
            body={t("sessionsUi.manualBody")}
            saveLabel={t("planning.saveSession")}
            editing={null}
            subjects={props.subjects}
            topics={props.topics}
            timeZone={props.timeZone}
            nowMs={props.nowMs}
            todayKey={todayKey}
            busy={props.busy}
            onSave={async (input) => {
              const ok = await props.onSaveManual(input);
              if (ok) {
                setSelectedKey(localDateKey(new Date(input.startedAt), props.timeZone));
                setSheet(null);
              }
              return ok;
            }}
          />
        ) : sheet?.kind === "edit" && detailSession ? (
          <SessionFormSheet
            key={detailSession.id}
            title={t("sessionsUi.editTitle")}
            body={null}
            saveLabel={t("sessionsUi.saveEdit")}
            editing={detailSession}
            subjects={props.subjects}
            topics={props.topics}
            timeZone={props.timeZone}
            nowMs={props.nowMs}
            todayKey={todayKey}
            busy={props.busy}
            onSave={async (input) => {
              const ok = await props.onCorrect(detailSession.id, input);
              if (ok) {
                setSelectedKey(localDateKey(new Date(input.startedAt), props.timeZone));
                setSheet(null);
              }
              return ok;
            }}
          />
        ) : sheet?.kind === "detail" ? (
          detailSheet
        ) : sheet?.kind === "week" ? (
          weekSheet
        ) : sheet?.kind === "bySubject" ? (
          bySubjectSheet
        ) : sheet?.kind === "older" ? (
          olderSheet
        ) : null}
      </GlassSheet>
    </View>
  );
}

/* Manual / correction drawer ------------------------------------------ */

function SessionFormSheet({
  title,
  body,
  saveLabel,
  editing,
  subjects,
  topics,
  timeZone,
  nowMs,
  todayKey,
  busy,
  onSave,
}: {
  title: string;
  body: string | null;
  saveLabel: string;
  editing: StudySession | null;
  subjects: Subject[];
  topics: Topic[];
  timeZone: string;
  nowMs: number;
  todayKey: string;
  busy: boolean;
  onSave: (input: SessionInputLike) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);

  // Manual defaults: today/now pre-filled — the session just
  // ended, so start = now − duration until the user touches
  // day/time. Editing starts from the session itself.
  const initialStart = editing
    ? isoToLocalInputs(editing.startedAt, timeZone)
    : isoToLocalInputs(new Date(nowMs - 25 * 60_000).toISOString(), timeZone);
  const [subjectId, setSubjectId] = useState<string | null>(editing?.subjectId ?? null);
  const [topicId, setTopicId] = useState<string | null>(editing?.topicId ?? null);
  const [minutes, setMinutes] = useState(
    editing ? clampManualMinutes(Math.round(editing.durationSeconds / 60)) : 25,
  );
  const [dateKey, setDateKey] = useState(initialStart.dateKey);
  const [time, setTime] = useState(initialStart.time);
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [moreOpen, setMoreOpen] = useState(editing !== null);
  const [picker, setPicker] = useState<"subject" | "topic" | null>(null);
  const [timeTouched, setTimeTouched] = useState(editing !== null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const subjectName =
    subjects.find((subject) => subject.id === subjectId)?.name ?? t("sessionsUi.noSubject");
  const topicName = topics.find((topic) => topic.id === topicId)?.name ?? t("planning.noTopic");
  const subjectTopics = topics.filter((topic) => topic.subjectId === subjectId);
  const subjectPickerOpen = picker === "subject";
  const topicPickerOpen = picker === "topic";
  const toggleSubjectPicker = () =>
    setPicker((current) => (current === "subject" ? null : "subject"));
  const toggleTopicPicker = () => setPicker((current) => (current === "topic" ? null : "topic"));

  const applyMinutes = (value: number) => {
    const next = clampManualMinutes(value);
    setMinutes(next);
    if (!timeTouched) {
      const start = isoToLocalInputs(new Date(nowMs - next * 60_000).toISOString(), timeZone);
      setDateKey(start.dateKey);
      setTime(start.time);
    }
  };
  const applyDate = (next: string) => {
    if (next > todayKey) return;
    setTimeTouched(true);
    setDateKey(next);
  };
  const applyTime = (next: string) => {
    setTimeTouched(true);
    setTime(next);
  };

  const submit = async () => {
    const startedAt = localInputToIso(dateKey, time, timeZone);
    if (!startedAt || Date.parse(startedAt) > nowMs + 60_000) {
      setError(t("sessionsUi.invalidFuture"));
      return;
    }
    setError(null);
    setSaving(true);
    const ok = await onSave({
      subjectId,
      topicId: subjectId ? topicId : null,
      startedAt,
      durationMinutes: minutes,
      notes: notes.trim() === "" ? null : notes.trim(),
    });
    setSaving(false);
    if (!ok) setError(t("planning.error"));
  };

  const label = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };
  const hint = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "600" as const,
  };
  const pickerRow = (
    testID: string,
    rowLabel: string,
    selected: boolean,
    onPress: () => void,
    icon?: IconName,
  ) => (
    <Pressable
      key={testID}
      testID={testID}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={rowLabel}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.sm,
        minHeight: 52,
        paddingHorizontal: theme.spacing.md,
        borderRadius: theme.shape.card,
        backgroundColor: selected
          ? theme.colors.surfaceContainerHighest
          : theme.colors.surfaceContainerLow,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? theme.colors.onSurface : theme.colors.outlineVariant,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={20} color={theme.colors.onSurfaceMuted} /> : null}
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          color: theme.colors.onSurface,
          fontSize: typography.body,
          fontWeight: "700",
        }}
      >
        {rowLabel}
      </Text>
      {selected ? <Icon name="check" size={20} color={theme.colors.onSurface} /> : null}
    </Pressable>
  );
  const stepperButton = (
    testID: string,
    icon: IconName,
    accessibilityLabel: string,
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => ({
        width: 52,
        height: 52,
        borderRadius: theme.shape.full,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: theme.colors.surfaceContainerLow,
        borderWidth: 1,
        borderColor: theme.colors.outlineVariant,
        opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
      })}
    >
      <Icon name={icon} size={22} color={theme.colors.onSurface} />
    </Pressable>
  );
  const dateLabel =
    dateKey === todayKey
      ? `${t("planning.today")} · ${new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" }).format(new Date(`${dateKey}T12:00:00`))}`
      : dateKey === addDaysToDateKey(todayKey, -1)
        ? `${t("sessionsUi.yesterday")} · ${new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" }).format(new Date(`${dateKey}T12:00:00`))}`
        : new Intl.DateTimeFormat(locale, {
            weekday: "short",
            day: "2-digit",
            month: "2-digit",
          }).format(new Date(`${dateKey}T12:00:00`));

  return (
    <ScrollView contentContainerStyle={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}>
      <View style={{ gap: 2 }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {title}
        </Text>
        {body ? <Text style={hint}>{body}</Text> : null}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={label}>{t("sessionsUi.durationLabel")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
          {MANUAL_DURATION_PRESETS.map((preset) => (
            <Chip
              key={preset}
              label={readableDuration(preset * 60, t("planning.minutesUnit"))}
              selected={minutes === preset}
              onPress={() => applyMinutes(preset)}
            />
          ))}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
          {stepperButton(
            "sessions-form-duration-minus",
            "minus",
            t("sessionsUi.decreaseDuration"),
            () => applyMinutes(minutes - 5),
          )}
          <Text
            accessibilityLiveRegion="polite"
            style={{
              flex: 1,
              textAlign: "center",
              color: theme.colors.onSurface,
              fontSize: typography.heading,
              fontWeight: "800",
              ...TABULAR_NUMBERS,
            }}
          >
            {readableDuration(minutes * 60, t("planning.minutesUnit"))}
          </Text>
          {stepperButton(
            "sessions-form-duration-plus",
            "plus",
            t("sessionsUi.increaseDuration"),
            () => applyMinutes(minutes + 5),
          )}
        </View>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={label}>{t("sessionsUi.subjectLabel")}</Text>
        {pickerRow(
          "sessions-form-subject",
          subjectName,
          subjectPickerOpen,
          toggleSubjectPicker,
          profileSubjectIcon({ name: subjectName }),
        )}
        <AccordionReveal
          expanded={subjectPickerOpen}
          spacing={theme.spacing.sm}
          contentStyle={{ gap: theme.spacing.sm }}
        >
          <>
            {pickerRow(
              "sessions-form-subject-none",
              t("sessionsUi.noSubject"),
              subjectId === null,
              () => {
                setSubjectId(null);
                setTopicId(null);
                setPicker(null);
              },
            )}
            {subjects.map((subject) =>
              pickerRow(
                `sessions-form-subject-${subject.id}`,
                subject.name,
                subjectId === subject.id,
                () => {
                  setSubjectId(subject.id);
                  setTopicId(null);
                  setPicker(null);
                },
                profileSubjectIcon(subject),
              ),
            )}
          </>
        </AccordionReveal>
      </View>

      <Pressable
        onPress={() => setMoreOpen((open) => !open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: moreOpen }}
        style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.xs, minHeight: 48 }}
      >
        <Text style={label}>{t("declutter.tasksMoreOptions")}</Text>
        <AccordionChevron expanded={moreOpen} />
      </Pressable>
      <AccordionReveal
        expanded={moreOpen}
        keepMounted
        spacing={theme.spacing.md}
        contentStyle={{ gap: theme.spacing.md }}
      >
        <>
          {subjectId ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Text style={label}>{t("planning.topic")}</Text>
              {pickerRow("sessions-form-topic", topicName, topicPickerOpen, toggleTopicPicker)}
              <AccordionReveal
                expanded={topicPickerOpen}
                spacing={theme.spacing.sm}
                contentStyle={{ gap: theme.spacing.sm }}
              >
                <>
                  {pickerRow(
                    "sessions-form-topic-none",
                    t("planning.noTopic"),
                    topicId === null,
                    () => {
                      setTopicId(null);
                      setPicker(null);
                    },
                  )}
                  {subjectTopics.map((topic) =>
                    pickerRow(
                      `sessions-form-topic-${topic.id}`,
                      topic.name,
                      topicId === topic.id,
                      () => {
                        setTopicId(topic.id);
                        setPicker(null);
                      },
                    ),
                  )}
                </>
              </AccordionReveal>
            </View>
          ) : null}

          <View style={{ gap: theme.spacing.sm }}>
            <Text style={label}>{t("sessionsUi.dateLabel")}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
              <Chip
                label={t("planning.today")}
                selected={dateKey === todayKey}
                onPress={() => applyDate(todayKey)}
              />
              <Chip
                label={t("sessionsUi.yesterday")}
                selected={dateKey === addDaysToDateKey(todayKey, -1)}
                onPress={() => applyDate(addDaysToDateKey(todayKey, -1))}
              />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
              {stepperButton(
                "sessions-form-date-prev",
                "chevron-left",
                t("sessionsUi.prevDay"),
                () => applyDate(addDaysToDateKey(dateKey, -1)),
              )}
              <Text
                accessibilityLiveRegion="polite"
                style={{
                  flex: 1,
                  textAlign: "center",
                  color: theme.colors.onSurface,
                  fontSize: typography.body,
                  fontWeight: "800",
                }}
              >
                {dateLabel}
              </Text>
              {stepperButton(
                "sessions-form-date-next",
                "chevron-right",
                t("sessionsUi.nextDay"),
                () => applyDate(addDaysToDateKey(dateKey, 1)),
                dateKey >= todayKey,
              )}
            </View>
          </View>

          <View style={{ gap: theme.spacing.sm }}>
            <Text style={label}>{t("sessionsUi.startLabel")}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
              {stepperButton("sessions-form-time-minus", "minus", t("sessionsUi.stepBack15"), () =>
                applyTime(shiftTime(time, -15)),
              )}
              <Text
                accessibilityLiveRegion="polite"
                style={{
                  flex: 1,
                  textAlign: "center",
                  color: theme.colors.onSurface,
                  fontSize: typography.heading,
                  fontWeight: "800",
                  ...TABULAR_NUMBERS,
                }}
              >
                {time}
              </Text>
              {stepperButton("sessions-form-time-plus", "plus", t("sessionsUi.stepForward15"), () =>
                applyTime(shiftTime(time, 15)),
              )}
            </View>
            <View style={{ flexDirection: "row" }}>
              <Chip
                label={t("sessionsUi.nowChip")}
                onPress={() => {
                  const now = isoToLocalInputs(new Date(nowMs).toISOString(), timeZone);
                  setTimeTouched(true);
                  setDateKey(now.dateKey);
                  setTime(now.time);
                }}
              />
            </View>
          </View>

          <TextField
            label={t("planning.manualNotes")}
            icon="note-text-outline"
            value={notes}
            onChangeText={setNotes}
            placeholder={t("planning.manualNotes")}
            multiline
          />
        </>
      </AccordionReveal>

      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: theme.colors.error, fontWeight: "700", fontSize: typography.label + 1 }}
        >
          {error}
        </Text>
      ) : null}
      <AppButton
        testID={FORM_SAVE_TEST_ID}
        label={saveLabel}
        icon="content-save-outline"
        variant="primary"
        glass="prominent"
        busy={saving || busy}
        disabled={saving || busy}
        onPress={() => void submit()}
      />
    </ScrollView>
  );
}
