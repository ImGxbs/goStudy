/**
 * Modo escola A · Pacote pronto (Gabriel chose A pure,
 * 2026-12-29), replacing the three stacked cards + WidgetCard
 * (the widget already lives in Configurações, where it belongs):
 *  1. Single title (the Screen shell already says "Modo
 *     escola"); the pack is composed on open — no "Preparar"
 *     button, no false empty while cards/errors wait.
 *  2. Vivid hero = the day pack with real composition counts,
 *     "sem respostas à vista", Revisar + Folha in the hero.
 *     There is no mixed cards+errors+lessons session in the
 *     app, so the CTA names and opens the first real flow
 *     (due flashcards, then the error notebook, then the next
 *     lesson); each grade tile opens its own flow. The hero
 *     never promises a mixed session it cannot deliver.
 *  3. Silence as one tonal line: toggle + the real window and
 *     real configured days (never the old fixed "seg a sex")
 *     + how many of today's agenda reminders do not ring.
 *     Editar opens the GlassSheet (shifts Manhã/Tarde/Integral,
 *     weekdays, custom start/end steppers — the days line of
 *     the proposal lives inside this drawer); Ver em Lembretes
 *     is the same single config, never set up twice.
 *  4. Grade 2×2 (folha, cartões vencidos, erros, próxima
 *     aula), first-time/empty useful (Praticar 5 + 1-tap window
 *     chips), skeleton loading, fixed bar above the island
 *     (focus-owned, pathname /practice) with the clock state.
 *  5. Folha: preview + choose up to 3 summaries in the drawer
 *     before sharing the 1-page .html; pack and sheet carry no
 *     answers, errors are retry-only.
 * Silence semantics unchanged: discarded, no catch-up, Timer
 * exempt, one config shared with Lembretes; toggling here
 * resyncs the agenda reminders immediately, like Lembretes.
 */
import { File, Paths } from "expo-file-system";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import { localDateKey, nowIso } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import {
  composeDayPack,
  printableOnePageHtml,
  SCHOOL_WINDOWS,
  schoolWindowKey,
  type SchoolHours,
} from "../../product/slice7-logic";
import {
  loadSchoolAgendaReminderTimes,
  loadSlice7Data,
  saveSlice7Settings,
  type Slice7Data,
} from "../../product/slice7-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { deviceTimeZone } from "../../services/planning-logic";
import { syncAllReminders } from "../../services/planning-service";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";
import { Notice, useLearningStyles } from "../learning/shared";
import { ListRow } from "../list-row";
import { InlineLoading } from "../skeleton";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  applySchoolWindow,
  daysPhrase,
  defaultSheetSummaryIds,
  minutesLabel,
  packCounts,
  packPrimaryAction,
  SCHOOL_SHIFT_NAMES,
  schoolClockState,
  silencedAgendaTodayCount,
  stepSchoolWindow,
  toggleSchoolWeekday,
  toggleSheetSummary,
  windowLabel,
  type PackPrimaryAction,
} from "./school-logic";

const HERO_TEST_ID = "school-hero";
const LOADING_TEST_ID = "school-loading";
const TOGGLE_TEST_ID = "school-toggle";
const DRAWER_TOGGLE_TEST_ID = "school-toggle-drawer";
const EDIT_TEST_ID = "school-edit";
const REMINDERS_TEST_ID = "school-reminders";
const BAR_TEST_ID = "school-bar";
const tileTestId = (id: string) => `school-tile-${id}`;
const stepperTestId = (field: "start" | "end", direction: "minus" | "plus") =>
  `school-stepper-${field}-${direction}`;
const summaryTestId = (id: string) => `school-summary-${id}`;

type SheetKind = "edit" | "sheet" | null;

export function SchoolSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const router = useRouter();
  const locale = useUiStore((state) => state.locale);
  const [data, setData] = useState<Slice7Data | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [agendaTimes, setAgendaTimes] = useState<number[]>([]);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedSummaries, setSelectedSummaries] = useState<string[] | null>(null);
  const [now, setNow] = useState(() => new Date());
  const timeZone = deviceTimeZone();

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [nextData, times] = await Promise.all([
        loadSlice7Data().catch((error) => {
          logBestEffortFailure("school_data_load_failed", error);
          return null;
        }),
        loadSchoolAgendaReminderTimes().catch(() => [] as number[]),
      ]);
      if (!alive) return;
      setData(nextData);
      setAgendaTimes(times);
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // The clock sentence stays true while the screen is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const settings = data?.settings ?? null;
  const school = settings?.schoolHours ?? null;

  const todayKey = localDateKey(now, timeZone);
  const pack = useMemo(
    () =>
      data
        ? composeDayPack({
            dateKey: todayKey,
            flashcards: data.flashcards,
            questions: data.questions,
            attempts: data.attempts,
            lessons: data.lessons,
            subjects: data.subjects,
            nowIso: nowIso(),
            labels: {
              dueCards: (count) => t("slice7.dayPackDueCards", { count }),
              errors: (count) => t("slice7.dayPackErrors", { count }),
              lesson: (title, subject) => t("slice7.dayPackLesson", { title, subject }),
              empty: t("slice7.dayPackEmpty"),
            },
          })
        : null,
    // Keyed on the day, not the 30s clock tick: the pack is the
    // day's pack, composed once on open (and at midnight).
    [data, t, todayKey],
  );
  const counts = pack ? packCounts(pack) : { cards: 0, errors: 0, lessons: 0, total: 0 };
  const primaryAction = packPrimaryAction(counts);
  const clock = school ? schoolClockState(school, now, timeZone) : null;
  const silencedToday = school ? silencedAgendaTodayCount(agendaTimes, school, now, timeZone) : 0;

  const notes = useMemo(
    () =>
      (data?.notes ?? [])
        .filter((note) => !note.deletedAt && note.body.trim())
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [data],
  );
  const sheetSelection = selectedSummaries ?? defaultSheetSummaryIds(notes);

  const updateSchool = useCallback(
    async (next: SchoolHours) => {
      if (!settings) return;
      const nextSettings = { ...settings, schoolHours: next };
      setData((current) => (current ? { ...current, settings: nextSettings } : current));
      await saveSlice7Settings(nextSettings).catch((error) =>
        logBestEffortFailure("school_settings_save_failed", error),
      );
      // Agenda reminders silence/return immediately, as in
      // Lembretes; the convite/calendar sources resync there.
      await syncAllReminders().catch(() => undefined);
    },
    [settings],
  );
  const updateSchoolRef = useRef(updateSchool);
  updateSchoolRef.current = updateSchool;

  const openPrimary = useCallback(
    (action: PackPrimaryAction) => {
      if (action === "cards") {
        router.navigate({
          pathname: "/practice",
          params: { section: "flashcards", start: "1", nonce: String(Date.now()) },
        });
      } else if (action === "errors") {
        router.navigate({ pathname: "/practice", params: { section: "errors" } });
      } else if (action === "lesson") {
        const lessonId = pack?.nextLessonIds[0];
        const lesson = data?.lessons.find((entry) => entry.id === lessonId);
        if (lesson?.subjectId) {
          router.navigate({
            pathname: "/study",
            params: { subjectId: lesson.subjectId, lessonId: lesson.id },
          });
        } else {
          router.navigate({ pathname: "/study", params: { section: "catalog" } });
        }
      } else {
        router.navigate({
          pathname: "/practice",
          params: { section: "daily", nonce: String(Date.now()) },
        });
      }
    },
    [data, pack, router],
  );
  const openPrimaryRef = useRef(openPrimary);
  openPrimaryRef.current = openPrimary;

  const shareSheet = useCallback(async () => {
    if (!data || !pack) return;
    const chosen = sheetSelection
      .map((id) => notes.find((note) => note.id === id))
      .filter((note): note is NonNullable<typeof note> => Boolean(note));
    const html = printableOnePageHtml({
      title: t("slice7.printableTitle"),
      dateLabel: pack.dateKey,
      packLines: pack.lines,
      summaries: chosen.map((note) => ({ title: note.title, body: note.body })),
      footer: t("slice7.printableFooter"),
    });
    try {
      const file = new File(Paths.cache, "gostudy-folha-do-dia.html");
      if (file.exists) file.delete();
      file.create();
      await file.write(html);
      if (!(await Sharing.isAvailableAsync())) throw new Error("sharing unavailable");
      await Sharing.shareAsync(file.uri, { mimeType: "text/html" });
      setMessage(null);
    } catch {
      setMessage(t("profiles.errorGeneric"));
    }
  }, [data, notes, pack, sheetSelection, t]);

  /* Shared copy helpers ------------------------------------------- */

  const shortWeekday = useCallback(
    (day: number) =>
      new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" })
        .format(new Date(Date.UTC(2026, 11, 20 + day)))
        .replace(/\.$/, "")
        .toLowerCase(),
    [locale],
  );
  const daysLabel = useCallback(
    (weekdays: readonly number[]) =>
      daysPhrase(weekdays, {
        weekdays: t("schoolUi.daysWeekdays"),
        everyDay: t("schoolUi.daysEveryDay"),
        none: t("schoolUi.daysNone"),
        shortName: shortWeekday,
      }),
    [shortWeekday, t],
  );
  const durationLabel = useCallback(
    (minutes: number) => {
      if (minutes < 60) return t("schoolUi.durationMinutes", { count: minutes });
      if (minutes < 1440) {
        return t("schoolUi.durationHours", {
          hours: Math.floor(minutes / 60),
          minutes: String(minutes % 60).padStart(2, "0"),
        });
      }
      const days = Math.floor(minutes / 1440);
      const rest = minutes % 1440;
      const restLabel =
        rest === 0
          ? null
          : rest < 60
            ? t("schoolUi.durationMinutes", { count: rest })
            : t("schoolUi.durationHours", {
                hours: Math.floor(rest / 60),
                minutes: String(rest % 60).padStart(2, "0"),
              });
      return [t("schoolUi.durationDays", { count: days }), restLabel].filter(Boolean).join(" ");
    },
    [t],
  );

  const clockTitle =
    !school || !clock
      ? ""
      : clock.kind === "off"
        ? t("schoolUi.barOff")
        : clock.kind === "noDays"
          ? t("schoolUi.barNoDays")
          : clock.kind === "active"
            ? t("schoolUi.barActive", { time: minutesLabel(school.endMinutes) })
            : clock.kind === "startsToday"
              ? t("schoolUi.barStarts", { time: minutesLabel(school.startMinutes) })
              : t("schoolUi.barStartsLater", {
                  weekday: shortWeekday(clock.weekday),
                  time: minutesLabel(school.startMinutes),
                });
  const clockSubtitle = (() => {
    if (!clock) return "";
    const packReady = counts.total > 0 ? t("schoolUi.barPackReady") : null;
    if (clock.kind === "off") {
      return [t("schoolUi.barOffSub"), packReady].filter(Boolean).join(" · ");
    }
    if (clock.kind === "noDays") return packReady ?? daysLabel(school?.weekdays ?? []);
    const when =
      clock.kind === "active"
        ? t("schoolUi.barEndsIn", { duration: durationLabel(clock.endsInMinutes) })
        : t("schoolUi.barIn", { duration: durationLabel(clock.startsInMinutes) });
    return [when, packReady].filter(Boolean).join(" · ");
  })();

  /* Fixed bar above the island ------------------------------------ */

  const barAction =
    counts.total > 0
      ? {
          label: t("schoolUi.barReview"),
          icon: "play" as IconName,
          run: () => openPrimaryRef.current(primaryAction),
        }
      : school && !school.enabled
        ? {
            label: t("schoolUi.barEnable", { time: minutesLabel(school.startMinutes) }),
            icon: "bell-off-outline" as IconName,
            run: () => void updateSchoolRef.current({ ...school, enabled: true }),
          }
        : {
            label: t("schoolUi.barPractice"),
            icon: "play" as IconName,
            run: () => openPrimaryRef.current("practice"),
          };
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/practice",
      hideHeader: false,
      footer:
        loaded && school
          ? {
              label: barAction.label,
              actionLabel: barAction.label,
              actionIcon: barAction.icon,
              summaryTitle: clockTitle,
              summarySubtitle: clockSubtitle,
              busy: false,
              disabled: false,
              testID: BAR_TEST_ID,
              onPress: barAction.run,
            }
          : null,
    }),
    // barAction.run reads refs; label/icon/clock carry the state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, school, barAction.label, barAction.icon, clockTitle, clockSubtitle],
  );
  useOwnedQuestionChrome(chrome);

  if (!loaded) {
    return (
      <View style={styles.sections}>
        <Card>
          <InlineLoading label={t("ui.loading")} testID={LOADING_TEST_ID} />
        </Card>
      </View>
    );
  }

  if (!data || !school || !pack) {
    return (
      <View style={styles.sections}>
        <Notice tone="error" icon="alert-circle-outline" text={t("profiles.errorGeneric")} />
      </View>
    );
  }

  const firstTime = !school.enabled && counts.total === 0;
  const composition = [
    counts.cards > 0 ? t("schoolUi.compositionCards", { count: counts.cards }) : null,
    counts.errors > 0 ? t("schoolUi.compositionErrors", { count: counts.errors }) : null,
    counts.lessons > 0 ? t("schoolUi.compositionLessons", { count: counts.lessons }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const ctaLabel =
    primaryAction === "cards"
      ? t("schoolUi.ctaCards")
      : primaryAction === "errors"
        ? t("schoolUi.ctaErrors")
        : primaryAction === "lesson"
          ? t("schoolUi.ctaLesson")
          : t("schoolUi.ctaPractice");
  const nextLesson = data.lessons.find((lesson) => lesson.id === pack.nextLessonIds[0]) ?? null;
  const nextLessonSubject = nextLesson?.subjectId
    ? (data.subjects.find((subject) => subject.id === nextLesson.subjectId)?.name ?? null)
    : null;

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

  const renderTile = (input: {
    id: string;
    area: AreaTokens;
    icon: IconName;
    title: string;
    subtitle: string;
    onPress: () => void;
  }) => (
    <GradientSurface
      key={input.id}
      area={input.area}
      decorativeIcon={input.icon}
      emphasis="supporting"
      style={{ flex: 1, minWidth: 0 }}
    >
      <Pressable
        testID={tileTestId(input.id)}
        onPress={input.onPress}
        accessibilityRole="button"
        accessibilityLabel={[input.title, input.subtitle].join(". ")}
        style={{ flex: 1, minHeight: 116, padding: 16, justifyContent: "space-between", gap: 10 }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: theme.spacing.sm,
          }}
        >
          <GlassIconTile area={input.area} icon={input.icon} />
          <Icon name="chevron-right" size={20} color={input.area.onContainerMuted} />
        </View>
        <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
          <Text
            numberOfLines={2}
            style={{
              color: input.area.onContainer,
              fontSize: typography.label + 3,
              lineHeight: (typography.label + 3) * 1.2,
              fontWeight: "800",
            }}
          >
            {input.title}
          </Text>
          <Text
            numberOfLines={2}
            style={{
              color: input.area.onContainerMuted,
              fontSize: typography.caption + 1,
              fontWeight: "600",
            }}
          >
            {input.subtitle}
          </Text>
        </View>
      </Pressable>
    </GradientSurface>
  );

  const tiles = [
    renderTile({
      id: "sheet",
      area: theme.areas.study,
      icon: "printer-outline",
      title: t("schoolUi.tileSheet"),
      subtitle:
        sheetSelection.length > 0
          ? t("schoolUi.tileSheetSub", { count: sheetSelection.length })
          : t("schoolUi.tileSheetSubNone"),
      onPress: () => setSheet("sheet"),
    }),
    counts.cards > 0
      ? renderTile({
          id: "cards",
          area: theme.areas.practice,
          icon: "cards-outline",
          title: t("schoolUi.tileCards"),
          subtitle: t("schoolUi.tileCardsSub", { count: counts.cards }),
          onPress: () => openPrimary("cards"),
        })
      : renderTile({
          id: "cards",
          area: theme.areas.practice,
          icon: "cards-outline",
          title: firstTime ? t("schoolUi.tileCreateCard") : t("schoolUi.tileCards"),
          subtitle: firstTime ? t("schoolUi.tileCreateCardSub") : t("schoolUi.tileCardsNone"),
          onPress: () =>
            router.navigate({ pathname: "/practice", params: { section: "flashcards" } }),
        }),
    renderTile({
      id: "errors",
      area: theme.areas.planning,
      icon: "alert-circle-outline",
      title: t("schoolUi.tileErrors"),
      subtitle:
        counts.errors > 0
          ? t("schoolUi.tileErrorsSub", { count: counts.errors })
          : t("schoolUi.tileErrorsNone"),
      onPress: () => openPrimary("errors"),
    }),
    renderTile({
      id: "lesson",
      area: theme.areas.home,
      icon: "play-circle-outline",
      title: t("schoolUi.tileLesson"),
      subtitle: nextLesson
        ? [nextLessonSubject, nextLesson.title].filter(Boolean).join(": ")
        : t("schoolUi.tileLessonNone"),
      onPress: () => openPrimary("lesson"),
    }),
  ];

  /* Drawers -------------------------------------------------------- */

  const drawerTitle = (title: string) => (
    <Text
      accessibilityRole="header"
      style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
    >
      {title}
    </Text>
  );
  const drawerBody = (body: string) => (
    <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.body }}>{body}</Text>
  );

  const shiftLabel = (index: number) =>
    t(
      SCHOOL_SHIFT_NAMES[index] === "morning"
        ? "schoolUi.shiftMorning"
        : SCHOOL_SHIFT_NAMES[index] === "afternoon"
          ? "schoolUi.shiftAfternoon"
          : "schoolUi.shiftFull",
    );

  const shiftWindowLabel = (index: number, window: { start: number; end: number }) =>
    [shiftLabel(index), [minutesLabel(window.start), minutesLabel(window.end)].join("–")].join(
      " · ",
    );
  const windowRangeLabel = (window: { start: number; end: number }) =>
    [minutesLabel(window.start), minutesLabel(window.end)].join("–");

  const stepperRow = (field: "start" | "end", label: string, minutes: number) => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: theme.spacing.md,
        minHeight: 56,
      }}
    >
      <Text
        style={{
          flex: 1,
          color: theme.colors.onSurface,
          fontWeight: "800",
          fontSize: typography.label + 2,
        }}
      >
        {label}
      </Text>
      <Pressable
        testID={stepperTestId(field, "minus")}
        onPress={() => void updateSchool(stepSchoolWindow(school, field, -1))}
        accessibilityRole="button"
        accessibilityLabel={t("schoolUi.decreaseTime", { field: label })}
        style={{
          width: 52,
          height: 52,
          borderRadius: theme.shape.full,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.surfaceContainerHigh,
        }}
      >
        <Icon name={"minus" as IconName} size={24} color={theme.colors.onSurface} />
      </Pressable>
      <Text
        style={{
          minWidth: 64,
          textAlign: "center",
          color: theme.colors.onSurface,
          fontWeight: "800",
          fontSize: typography.label + 3,
        }}
      >
        {minutesLabel(minutes)}
      </Text>
      <Pressable
        testID={stepperTestId(field, "plus")}
        onPress={() => void updateSchool(stepSchoolWindow(school, field, 1))}
        accessibilityRole="button"
        accessibilityLabel={t("schoolUi.increaseTime", { field: label })}
        style={{
          width: 52,
          height: 52,
          borderRadius: theme.shape.full,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.surfaceContainerHigh,
        }}
      >
        <Icon name="plus" size={24} color={theme.colors.onSurface} />
      </Pressable>
    </View>
  );

  const editSheet = (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 4 }}>
        {drawerTitle(t("schoolUi.silenceLabel"))}
        {drawerBody(t("schoolUi.drawerBody"))}
      </View>
      <ListRow
        testID={DRAWER_TOGGLE_TEST_ID}
        icon="bell-off-outline"
        label={t("schoolUi.toggleLabel")}
        subtitle={[windowLabel(school), daysLabel(school.weekdays)].join(" · ")}
        value={t(school.enabled ? "slice7.on" : "slice7.off")}
        toggle
        selected={school.enabled}
        onPress={() => void updateSchool({ ...school, enabled: !school.enabled })}
      />
      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>{t("schoolUi.windowGroupLabel")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
          {SCHOOL_WINDOWS.map((window, index) => (
            <Chip
              key={schoolWindowKey(window)}
              label={shiftWindowLabel(index, window)}
              selected={school.startMinutes === window.start && school.endMinutes === window.end}
              accessibilityRole="radio"
              position={{ index: index + 1, total: SCHOOL_WINDOWS.length }}
              onPress={() => void updateSchool(applySchoolWindow(school, window))}
            />
          ))}
        </View>
      </View>
      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>{t("schoolUi.daysGroupLabel")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
          {[0, 1, 2, 3, 4, 5, 6].map((day) => (
            <Chip
              key={day}
              label={shortWeekday(day)}
              selected={school.weekdays.includes(day)}
              accessibilityRole="switch"
              onPress={() => void updateSchool(toggleSchoolWeekday(school, day))}
            />
          ))}
        </View>
      </View>
      <View style={{ gap: theme.spacing.xs }}>
        <Text style={sectionLabel}>{t("schoolUi.customLabel")}</Text>
        {stepperRow("start", t("slice7.schoolStart"), school.startMinutes)}
        {stepperRow("end", t("slice7.schoolEnd"), school.endMinutes)}
      </View>
      <Text style={sectionHint}>{t("schoolUi.ruleLine")}</Text>
      <AppButton
        label={t("schoolUi.viewReminders")}
        icon="bell-outline"
        variant="ghost"
        onPress={() => {
          setSheet(null);
          router.navigate({ pathname: "/progress", params: { section: "reminders" } });
        }}
      />
    </View>
  );

  const sheetSheet = (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 4 }}>
        {drawerTitle(t("schoolUi.sheetDrawerTitle"))}
        {drawerBody(t("schoolUi.sheetDrawerBody"))}
      </View>
      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>{t("schoolUi.sheetPackLabel")}</Text>
        {pack.lines.map((line, lineIndex) => (
          <Text key={[lineIndex, line].join(":")} style={styles.body}>
            {["•", line].join(" ")}
          </Text>
        ))}
      </View>
      <View style={{ gap: theme.spacing.sm }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: theme.spacing.sm,
          }}
        >
          <Text style={sectionLabel}>{t("schoolUi.sheetSummariesLabel")}</Text>
          <Text style={sectionHint}>
            {t("schoolUi.sheetSelectedCount", { count: sheetSelection.length })}
          </Text>
        </View>
        {notes.length === 0 ? (
          <Text style={styles.body}>{t("schoolUi.sheetNoSummaries")}</Text>
        ) : (
          notes.slice(0, 12).map((note) => {
            const selected = sheetSelection.includes(note.id);
            return (
              <Pressable
                key={note.id}
                testID={summaryTestId(note.id)}
                onPress={() => setSelectedSummaries(toggleSheetSummary(sheetSelection, note.id))}
                accessibilityRole={"checkbox" as const}
                accessibilityState={{ checked: selected }}
                accessibilityLabel={note.title}
                style={rowSurface}
              >
                <Icon
                  name={selected ? "checkbox-marked-circle" : "checkbox-blank-circle-outline"}
                  size={24}
                  color={selected ? theme.colors.primary : theme.colors.onSurfaceMuted}
                />
                <Text style={[styles.body, { flex: 1 }]} numberOfLines={2}>
                  {note.title}
                </Text>
              </Pressable>
            );
          })
        )}
      </View>
      <AppButton
        label={t("schoolUi.sheetShare")}
        icon="printer-outline"
        variant="primary"
        onPress={() => void shareSheet()}
      />
      {message ? (
        <Text style={styles.caption} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
    </View>
  );

  /* Screen --------------------------------------------------------- */

  return (
    <View style={styles.sections}>
      <Text style={sectionHint}>
        {firstTime ? t("schoolUi.subtitleFirst") : t("schoolUi.subtitle")}
      </Text>

      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.planning}
        icon="bag-personal-outline"
        eyebrow={counts.total > 0 ? t("schoolUi.heroEyebrow") : t("schoolUi.heroEyebrowEmpty")}
        title={
          counts.total > 0
            ? t("schoolUi.heroTitle", { count: counts.total })
            : t("schoolUi.heroEmptyTitle")
        }
        subtitle={
          counts.total > 0
            ? [composition, t("schoolUi.compositionNoAnswers")].filter(Boolean).join(" · ")
            : t("schoolUi.heroEmptyBody")
        }
        ctaLabel={ctaLabel}
        secondaryCtaLabel={counts.total > 0 ? t("schoolUi.ctaSheet") : undefined}
        onSecondaryPress={counts.total > 0 ? () => setSheet("sheet") : undefined}
        onPress={() => openPrimary(primaryAction)}
        accessibilityLabel={[
          counts.total > 0
            ? t("schoolUi.heroTitle", { count: counts.total })
            : t("schoolUi.heroEmptyTitle"),
          composition,
          ctaLabel,
        ]
          .filter(Boolean)
          .join(". ")}
      />

      <View style={{ gap: theme.spacing.sm }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: theme.spacing.sm,
          }}
        >
          <Text style={sectionLabel} accessibilityRole="header">
            {t("schoolUi.silenceLabel")}
          </Text>
          {school.enabled ? (
            <Pressable
              testID={EDIT_TEST_ID}
              onPress={() => setSheet("edit")}
              accessibilityRole="button"
              accessibilityLabel={[t("schoolUi.edit"), t("schoolUi.silenceLabel")].join(" · ")}
              style={{
                minHeight: 48,
                justifyContent: "center",
                paddingHorizontal: theme.spacing.sm,
              }}
            >
              <Text style={sectionHint}>{[t("schoolUi.edit"), "›"].join(" ")}</Text>
            </Pressable>
          ) : (
            <Text style={sectionHint}>{t("schoolUi.oneTapEnable")}</Text>
          )}
        </View>

        {school.enabled ? (
          <>
            <ListRow
              testID={TOGGLE_TEST_ID}
              icon="bell-off-outline"
              label={t("schoolUi.quietTitle", { window: windowLabel(school) })}
              subtitle={[
                daysLabel(school.weekdays),
                silencedToday > 0 ? t("schoolUi.silencedAgenda", { count: silencedToday }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              value={t("slice7.on")}
              toggle
              selected
              onPress={() => void updateSchool({ ...school, enabled: false })}
            />
            <Pressable
              testID={REMINDERS_TEST_ID}
              onPress={() =>
                router.navigate({ pathname: "/progress", params: { section: "reminders" } })
              }
              accessibilityRole="button"
              accessibilityLabel={[
                t("schoolUi.viewReminders"),
                t("schoolUi.viewRemindersSub"),
              ].join(". ")}
              style={rowSurface}
            >
              <Icon name="bell-outline" size={24} color={theme.colors.primary} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontWeight: "700",
                    fontSize: typography.body,
                  }}
                >
                  {t("schoolUi.viewReminders")}
                </Text>
                <Text style={styles.caption}>{t("schoolUi.viewRemindersSub")}</Text>
              </View>
              <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
            </Pressable>
          </>
        ) : (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
              {SCHOOL_WINDOWS.map((window, index) => (
                <Chip
                  key={schoolWindowKey(window)}
                  label={windowRangeLabel(window)}
                  icon="clock-outline"
                  selected={
                    school.startMinutes === window.start && school.endMinutes === window.end
                  }
                  accessibilityRole="radio"
                  accessibilityLabel={[
                    shiftWindowLabel(index, window),
                    daysLabel(school.weekdays),
                  ].join(" · ")}
                  position={{ index: index + 1, total: SCHOOL_WINDOWS.length }}
                  onPress={() => void updateSchool(applySchoolWindow(school, window))}
                />
              ))}
            </View>
            <Text style={styles.body}>
              {t("schoolUi.windowChipNote", { days: daysLabel(school.weekdays) })}
            </Text>
          </>
        )}
        <Text style={sectionHint}>{t("schoolUi.ruleLine")}</Text>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel} accessibilityRole="header">
          {t("schoolUi.packLabel")}
        </Text>
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          {tiles[0]}
          {tiles[1]}
        </View>
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          {tiles[2]}
          {tiles[3]}
        </View>
      </View>

      {message && sheet === null ? (
        <Text style={styles.caption} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}

      <GlassSheet
        visible={sheet !== null}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        <ScrollView
          contentContainerStyle={{ gap: theme.spacing.md, padding: theme.spacing.lg }}
          showsVerticalScrollIndicator={false}
        >
          {sheet === "edit" ? editSheet : sheet === "sheet" ? sheetSheet : null}
        </ScrollView>
      </GlassSheet>
    </View>
  );
}
