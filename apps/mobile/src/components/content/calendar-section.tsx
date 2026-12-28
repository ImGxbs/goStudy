/**
 * Calendar sketch A "Próximo prazo" (Gabriel chose A, 2026-12-28),
 * with the detail drawer from sketch C.
 *
 * The screen answers one question in one second: "qual é o próximo
 * prazo que importa pra mim, e em quantos dias?" The goal comes
 * ready from the app track (pill, changing optional, never
 * required); the hero is its next confirmed deadline with a real
 * countdown, or — with no future confirmed date — its next
 * recurring window shown AS a window. "Depois disso" keeps every
 * other confirmed deadline as compact rows; windows follow with an
 * amber border and the "confirme no edital" said once in the
 * section header. Source/edition/checked date/alerts live only in
 * the GlassSheet detail. The alert state is the fixed summary bar
 * above the island (setup B pattern, focus-owned chrome so it
 * never leaks to other tabs); the giant warning card is gone.
 * Glass only on the floating layer (bar + sheets); content cards
 * stay neutral/area material per theme. Island untouched; the
 * Screen shell reserves scroll room for bar + island.
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { localDateKey } from "@study-platform/core";

import { loadAutoTrackState } from "../../catalog/auto-track-service";
import { institutionForTrack } from "../../catalog/vestibulinho-logic";
import {
  CALENDAR_GOAL_GERAL,
  CALENDAR_GOAL_OPTIONS,
  calendarAView,
  calendarEntryAlertOn,
  calendarGoalForTrack,
  dateBlockLabel,
  humanDateLabel,
  humanShortDateLabel,
  toggleCalendarEntryAlert,
  windowMonthLabel,
  DEFAULT_CALENDAR_ALERT_PREFS,
  type CalendarAlertPrefs,
  type CalendarGoal,
} from "../../content/calendar-a-logic";
import {
  loadCalendarAlertPrefs,
  saveCalendarAlertPrefs,
} from "../../content/calendar-alert-prefs-service";
import { CALENDAR_VERIFIED_AT, type CalendarEntry } from "../../content/slice6-logic";
import { deviceTimeZone } from "../../services/planning-logic";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { GlassSheet } from "../glass-sheet";
import { Icon } from "../icon";
import { ListRow } from "../list-row";
import { SectionHeader } from "../section-header";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";

const CHEVRON = "›";
const DOT_SEPARATOR = " · ";
const GOAL_PILL_TEST_ID = "calendar-goal-pill";
const DETAIL_ALERT_TEST_ID = "calendar-detail-alert-toggle";
const ALERTS_MASTER_TEST_ID = "calendar-alerts-master-toggle";
const rowTestId = (id: string) => "calendar-row-" + id;
const goalTestId = (id: string) => "calendar-goal-" + id;

const GOAL_LABELS: Record<string, string> = {
  enem: "ENEM",
  fuvest: "Fuvest (USP)",
  unicamp: "Unicamp",
  unesp: "Unesp",
  uerj: "UERJ",
  upe: "UPE SSA",
  etec: "ETEC",
  cotuca: "COTUCA",
  cotil: "COTIL",
  ifsp: "IFSP",
  "pedro-ii": "Colégio Pedro II",
  "colegio-militar": "Colégio Militar",
  faetec: "FAETEC",
  epcar: "EPCAR",
};

export function CalendarSection() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const todayKey = localDateKey(new Date(), deviceTimeZone());

  // Goal prefilled from the app track; null until loaded / no goal.
  const [appGoal, setAppGoal] = useState<CalendarGoal | null>(null);
  const [goalLoaded, setGoalLoaded] = useState(false);
  // Optional local override from the pill sheet (view only);
  // undefined = follow the app goal.
  const [goalOverride, setGoalOverride] = useState<CalendarGoal | undefined>(undefined);
  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [alertsSheetOpen, setAlertsSheetOpen] = useState(false);
  const [detail, setDetail] = useState<CalendarEntry | null>(null);
  const [prefs, setPrefs] = useState<CalendarAlertPrefs>(DEFAULT_CALENDAR_ALERT_PREFS);

  useEffect(() => {
    let alive = true;
    loadAutoTrackState()
      .then((state) => {
        if (!alive) return;
        const institution = institutionForTrack(state?.trackId);
        setAppGoal(calendarGoalForTrack(state?.trackId, institution?.calendarExam));
        setGoalLoaded(true);
      })
      .catch(() => {
        if (alive) setGoalLoaded(true);
      });
    loadCalendarAlertPrefs()
      .then((loaded) => {
        if (alive) setPrefs(loaded);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const goal = goalOverride !== undefined ? goalOverride : appGoal;
  const view = useMemo(() => calendarAView(todayKey, goal), [todayKey, goal]);
  const hero = view.hero;

  const goalLabel = (candidate: CalendarGoal): string =>
    candidate.id === "geral"
      ? t("content.calendarGoalGeneral")
      : candidate.id === "vestibulares"
        ? t("content.calendarGoalVestibulares")
        : (GOAL_LABELS[candidate.id] ?? candidate.id);

  const countdownLabel = (days: number) => t("content.calendarInDays", { count: days });

  const updatePrefs = (next: CalendarAlertPrefs) => {
    setPrefs(saveCalendarAlertPrefs(next));
  };

  // Fixed summary bar above the island (setup B pattern). Focus-
  // owned + pathname-scoped: it can never leak to another tab.
  const chrome = useMemo(
    () => ({
      pathname: "/practice",
      hideHeader: false,
      footer: {
        label: t("content.calendarAdjust"),
        actionLabel: t("content.calendarAdjust"),
        actionIcon: "bell-outline",
        summaryTitle: prefs.enabled
          ? t("content.calendarAlertsOnTitle")
          : t("content.calendarAlertsOffTitle"),
        summarySubtitle: t("content.calendarAlertsBarSubtitle"),
        busy: false,
        disabled: false,
        onPress: () => setAlertsSheetOpen(true),
        testID: "calendar-alerts-adjust",
      },
    }),
    [prefs.enabled, t],
  );
  useOwnedQuestionChrome(chrome);

  const seal = (confirmed: boolean) => (
    <View
      style={[
        styles.seal,
        {
          backgroundColor: confirmed
            ? theme.colors.successContainer
            : theme.colors.warningContainer,
        },
      ]}
    >
      <Text
        style={[
          styles.sealText,
          { color: confirmed ? theme.colors.success : theme.colors.warning },
        ]}
      >
        {confirmed ? `✓ ${t("content.calendarConfirmedSeal")}` : t("content.calendarWindowSeal")}
      </Text>
    </View>
  );

  const deadlineRow = (entry: CalendarEntry, daysUntil: number | null, window: boolean) => {
    const block = window
      ? { day: "~", month: windowMonthLabel(entry.windowStart, locale) }
      : dateBlockLabel(entry.startKey ?? todayKey, locale);
    const meta = window ? (entry.windowLabel ?? "") : countdownLabel(daysUntil ?? 0);
    const a11y = window
      ? `${entry.title}. ${entry.windowLabel ?? ""}. ${t("content.calendarWindowSeal")}`
      : `${entry.title}. ${countdownLabel(daysUntil ?? 0)}. ${t("content.calendarConfirmed")}`;
    return (
      <Pressable
        key={entry.id}
        testID={rowTestId(entry.id)}
        onPress={() => setDetail(entry)}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        android_ripple={
          theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
        }
        style={[
          styles.row,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: window ? 1.5 : theme.effects.cardBorderWidth,
            borderColor: window ? theme.colors.warning : theme.colors.outlineVariant,
          },
        ]}
      >
        <View
          style={[
            styles.dateBlock,
            {
              backgroundColor: theme.colors.surfaceContainerHighest,
              borderRadius: theme.shape.tile,
            },
          ]}
        >
          <Text style={[styles.dateDay, { color: theme.colors.onSurface }]}>{block.day}</Text>
          <Text style={[styles.dateMonth, { color: theme.colors.onSurfaceVariant }]}>
            {block.month}
          </Text>
        </View>
        <View style={styles.rowTexts}>
          <View style={styles.rowTitleLine}>
            <Text
              style={[
                styles.rowTitle,
                { color: theme.colors.onSurface, fontSize: typography.body },
              ]}
              numberOfLines={2}
            >
              {entry.title}
            </Text>
            {seal(!window)}
          </View>
          <Text
            style={[styles.rowMeta, { color: theme.colors.onSurfaceVariant }]}
            numberOfLines={2}
          >
            {meta}
          </Text>
        </View>
        <Icon name="chevron-right" size={21} color={theme.colors.onSurfaceVariant} />
      </Pressable>
    );
  };

  const heroIsWindow = hero?.entry.status === "window";
  const heroEyebrow = heroIsWindow
    ? hero?.fromGoal
      ? t("content.calendarHeroWindowEyebrowGoal")
      : t("content.calendarHeroWindowEyebrowGeneral")
    : hero?.fromGoal
      ? t("content.calendarHeroEyebrowGoal")
      : t("content.calendarHeroEyebrowGeneral");
  const heroA11y = hero
    ? heroIsWindow
      ? `${hero.entry.title}. ${hero.entry.windowLabel ?? ""}. ${t("content.calendarWindowSeal")}`
      : `${hero.entry.title}. ${countdownLabel(hero.daysUntil ?? 0)}. ${t("content.calendarConfirmed")}`
    : "";

  return (
    <View style={styles.sections}>
      <View style={styles.headerRow}>
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: theme.colors.onSurface, fontSize: typography.heading }]}
        >
          {t("content.calendarWhatsNext")}
        </Text>
        <Pressable
          testID={GOAL_PILL_TEST_ID}
          onPress={() => setGoalSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={
            goal
              ? t("content.calendarGoalPill", { goal: goalLabel(goal) })
              : t("content.calendarChooseGoal")
          }
          android_ripple={
            theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
          }
          style={[
            styles.goalPill,
            {
              backgroundColor: theme.colors.surfaceContainerHighest,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.shape.full,
            },
          ]}
        >
          <Text style={[styles.goalPillText, { color: theme.colors.onSurface }]} numberOfLines={1}>
            {goal && goal.id !== CALENDAR_GOAL_GERAL.id
              ? t("content.calendarGoalPill", { goal: goalLabel(goal) })
              : goal
                ? goalLabel(goal)
                : t("content.calendarChooseGoal")}
          </Text>
          <Icon name="chevron-down" size={18} color={theme.colors.onSurfaceVariant} />
        </Pressable>
      </View>
      {goalLoaded && !goal ? (
        <Text style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>
          {t("content.calendarChooseGoalHint")}
        </Text>
      ) : null}

      {hero ? (
        <Card
          area={theme.areas.practice}
          onPress={() => setDetail(hero.entry)}
          accessibilityLabel={heroA11y}
        >
          <View style={styles.heroTexts}>
            <View style={styles.heroTopLine}>
              <Text style={[styles.heroEyebrow, { color: theme.areas.practice.onContainerMuted }]}>
                {heroEyebrow.toUpperCase()}
              </Text>
              {heroIsWindow ? (
                seal(false)
              ) : (
                <Icon name="check" size={22} color={theme.areas.practice.onContainer} />
              )}
            </View>
            <Text
              style={[
                styles.heroCountdown,
                {
                  color: theme.areas.practice.onContainer,
                  fontSize: heroIsWindow ? typography.heading : typography.display,
                },
              ]}
            >
              {heroIsWindow ? (hero.entry.windowLabel ?? "") : countdownLabel(hero.daysUntil ?? 0)}
            </Text>
            <Text
              style={[
                styles.heroTitle,
                { color: theme.areas.practice.onContainer, fontSize: typography.heading },
              ]}
            >
              {hero.entry.title}
            </Text>
            {!heroIsWindow && hero.entry.startKey ? (
              <Text style={[styles.heroDate, { color: theme.areas.practice.onContainerMuted }]}>
                {humanDateLabel(hero.entry.startKey, locale)}
                {hero.entry.endKey && hero.entry.endKey !== hero.entry.startKey
                  ? ` – ${humanDateLabel(hero.entry.endKey, locale)}`
                  : ""}
              </Text>
            ) : null}
            <Text
              style={[styles.heroAction, { color: theme.areas.practice.onContainerMuted }]}
              numberOfLines={2}
            >
              {hero.entry.action}
            </Text>
            <Text style={[styles.heroDetails, { color: theme.areas.practice.onContainer }]}>
              {t("content.calendarDetails") + " " + CHEVRON}
            </Text>
          </View>
        </Card>
      ) : null}

      {view.afterConfirmed.length > 0 ? (
        <>
          <SectionHeader title={t("content.calendarAfterTitle")} icon="calendar-check" />
          <View style={styles.rows}>
            {view.afterConfirmed.map(({ entry, daysUntil }) =>
              deadlineRow(entry, daysUntil, false),
            )}
          </View>
        </>
      ) : null}

      {view.windows.length > 0 ? (
        <>
          <SectionHeader
            title={t("content.calendarWindowsTitle")}
            icon="calendar-clock"
            subtitle={t("content.calendarWindowsSubtitle")}
          />
          <View style={styles.rows}>
            {view.windows.map(({ entry }) => deadlineRow(entry, null, true))}
          </View>
        </>
      ) : null}

      {/* Detail drawer (sketch C): source/edition/checked/alerts
          live here and only here. */}
      <GlassSheet
        visible={detail !== null}
        onClose={() => setDetail(null)}
        closeLabel={t("content.calendarDetails")}
        bodyDraggable
      >
        {detail ? (
          <View style={styles.sheetStack}>
            <Text
              accessibilityRole="header"
              style={[
                styles.sheetTitle,
                { color: theme.colors.onSurface, fontSize: typography.heading },
              ]}
            >
              {detail.title}
            </Text>
            <Text style={[styles.sheetMeta, { color: theme.colors.onSurfaceVariant }]}>
              {detail.status === "confirmed" && detail.startKey
                ? `${humanDateLabel(detail.startKey, locale)}${detail.endKey && detail.endKey !== detail.startKey ? ` – ${humanDateLabel(detail.endKey, locale)}` : ""}`
                : (detail.windowLabel ?? "")}
            </Text>
            <Text style={[styles.sheetBody, { color: theme.colors.onSurface }]}>
              {detail.action}
            </Text>
            <Text style={[styles.sheetMeta, { color: theme.colors.onSurfaceVariant }]}>
              {t("content.calendarSourceDetail", {
                source: detail.sourceName,
                edition: detail.evidenceEdition,
              })}
              {DOT_SEPARATOR}
              {t("content.calendarCheckedOn", {
                date: humanShortDateLabel(CALENDAR_VERIFIED_AT, locale),
              })}
            </Text>
            <ListRow
              label={
                detail.status === "confirmed"
                  ? t("content.calendarEntryAlert")
                  : t("content.calendarEntryAlertWindow")
              }
              subtitle={t("content.calendarEntryAlertBudget")}
              value={calendarEntryAlertOn(prefs, detail.id) ? t("slice7.on") : t("slice7.off")}
              toggle
              selected={calendarEntryAlertOn(prefs, detail.id)}
              testID={DETAIL_ALERT_TEST_ID}
              onPress={() => {
                const turningOn = !calendarEntryAlertOn(prefs, detail.id);
                updatePrefs({
                  ...toggleCalendarEntryAlert(prefs, detail.id, turningOn),
                  enabled: turningOn ? true : prefs.enabled,
                });
              }}
            />
            <AppButton
              label={t("content.calendarOpenSource")}
              icon="open-in-new"
              variant="primary"
              onPress={() => void Linking.openURL(detail.sourceUrl)}
            />
            <Text style={[styles.sheetWarning, { color: theme.colors.warning }]}>
              {t("content.calendarCheckEditalShort")}
            </Text>
          </View>
        ) : null}
      </GlassSheet>

      {/* Goal sheet: changing the highlighted goal is optional. */}
      <GlassSheet
        visible={goalSheetOpen}
        onClose={() => setGoalSheetOpen(false)}
        closeLabel={t("content.calendarGoalSheetTitle")}
      >
        <View style={styles.sheetStack}>
          <Text
            accessibilityRole="header"
            style={[
              styles.sheetTitle,
              { color: theme.colors.onSurface, fontSize: typography.heading },
            ]}
          >
            {t("content.calendarGoalSheetTitle")}
          </Text>
          <Text style={[styles.sheetMeta, { color: theme.colors.onSurfaceVariant }]}>
            {t("content.calendarGoalSheetBody")}
          </Text>
          <ScrollView style={styles.goalList} nestedScrollEnabled>
            {CALENDAR_GOAL_OPTIONS.map((option) => (
              <ListRow
                key={option.id}
                label={goalLabel(option)}
                icon="target"
                selected={goal?.id === option.id}
                testID={goalTestId(option.id)}
                onPress={() => {
                  setGoalOverride(option);
                  setGoalSheetOpen(false);
                }}
              />
            ))}
          </ScrollView>
          <AppButton
            label={t("content.calendarSetGoalInApp")}
            icon="school-outline"
            variant="tonal"
            onPress={() => {
              setGoalSheetOpen(false);
              router.navigate({ pathname: "/study", params: { section: "catalog" } });
            }}
          />
        </View>
      </GlassSheet>

      {/* Alerts sheet behind the summary bar's Ajustar. */}
      <GlassSheet
        visible={alertsSheetOpen}
        onClose={() => setAlertsSheetOpen(false)}
        closeLabel={t("content.calendarAlertsSheetTitle")}
        bodyDraggable
      >
        <View style={styles.sheetStack}>
          <Text
            accessibilityRole="header"
            style={[
              styles.sheetTitle,
              { color: theme.colors.onSurface, fontSize: typography.heading },
            ]}
          >
            {t("content.calendarAlertsSheetTitle")}
          </Text>
          <Text style={[styles.sheetMeta, { color: theme.colors.onSurfaceVariant }]}>
            {t("content.calendarAlertsSheetBody")}
          </Text>
          <ListRow
            label={t("content.calendarAlertsMaster")}
            subtitle={t("content.calendarAlertsBarSubtitle")}
            value={prefs.enabled ? t("slice7.on") : t("slice7.off")}
            toggle
            selected={prefs.enabled}
            testID={ALERTS_MASTER_TEST_ID}
            onPress={() => updatePrefs({ ...prefs, enabled: !prefs.enabled })}
          />
        </View>
      </GlassSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  sections: { gap: 16 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  heading: { fontWeight: "800", flexShrink: 1 },
  goalPill: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 16,
    borderWidth: 1,
    flexShrink: 0,
  },
  goalPillText: { fontWeight: "700" },
  hint: { fontSize: 14, lineHeight: 20 },
  heroTexts: { gap: 6 },
  heroTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  heroEyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  heroCountdown: { fontWeight: "800" },
  heroTitle: { fontWeight: "800" },
  heroDate: { fontSize: 15 },
  heroAction: { fontSize: 14, lineHeight: 20 },
  heroDetails: { fontSize: 14, fontWeight: "700", alignSelf: "flex-end" },
  rows: { gap: 10 },
  row: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
  },
  dateBlock: {
    width: 56,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    flexShrink: 0,
  },
  dateDay: { fontSize: 20, fontWeight: "800", fontVariant: ["tabular-nums"] },
  dateMonth: { fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  rowTexts: { flex: 1, minWidth: 0, gap: 2 },
  rowTitleLine: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  rowTitle: { fontWeight: "700", flex: 1, minWidth: 0 },
  rowMeta: { fontSize: 13, lineHeight: 18 },
  seal: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexShrink: 0,
  },
  sealText: { fontSize: 11, fontWeight: "800" },
  sheetStack: { gap: 12 },
  sheetTitle: { fontWeight: "800" },
  sheetMeta: { fontSize: 14, lineHeight: 20 },
  sheetBody: { fontSize: 15, lineHeight: 22 },
  sheetWarning: { fontSize: 14, fontWeight: "700" },
  goalList: { maxHeight: 420 },
});
