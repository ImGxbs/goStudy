/**
 * Metas A+ (Gabriel chose A improved, 2026-12-29), replacing the
 * 0.1 inline section in planning-screen (always-open form with
 * typed numbers + wall of subject chips, title said twice,
 * "Ainda não atingida" chip, no %/remaining/deadline, dead end
 * with no action, exam goal disconnected, dead empty state).
 *
 *  1. Hero is an action and never repeats in the grade: the goal
 *     closest to closing (highest % today, else week, else
 *     month; met/ended never hero) with "Faltam X" and a CTA
 *     that already carries what is left — "Estudar 12 min"
 *     opens Focus with that duration, "Praticar 6 questões"
 *     opens Fixação filtered by subject. Origin of the number
 *     is said ("conta das suas sessões").
 *  2. Grade 2xN tonal (Gerenciar/Etiquetas language): period ·
 *     target, value/target, remaining + deadline, bar; met
 *     goals turn green with ✓ instead of a warning chip. Tap
 *     acts; ⋯ edits/deletes. Last tile is a ready-made goal
 *     that complements (never duplicates period+target).
 *  3. Exam strip (honest estimate × cutoff, opens the existing
 *     "Meta e nota de corte" — screens not merged); without an
 *     exam it is a quiet optional line.
 *  4. Create/edit in a GlassSheet drawer: ready-made first with
 *     "você já tem ✓" on owned ones, "montar a minha" with
 *     segmented period/target + stepper (no typed numbers, no
 *     subject wall — subject is an optional row).
 *  5. Empty: hero is the recommended ready goal with direct
 *     Accept; the other ready goals accept from their tiles.
 *
 * Island/Responder untouched; glass only on bar/drawer; fixed
 * bar above the island, focus-owned, pathname /progress.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Goal, GoalKind, GoalProgress, Subject } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { usePressMotion } from "../../motion";
import { loadExamGoalSummary, type ExamGoalSummary } from "../../refinement/refinement-service";
import type { QuestionChrome } from "../../store/ui-store";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { gradeRows } from "../catalog/catalog-home-logic";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";
import { ProgressBar } from "../progress-bar";
import { Segmented } from "../segmented";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  buildGoalEntries,
  clampStepperValue,
  goalStepper,
  heroGoalEntry,
  readyGoalOwned,
  READY_GOALS,
  suggestedReadyGoal,
  type GoalEntry,
  type GoalInputLike,
  type GoalTargetKind,
  type ReadyGoal,
} from "./goals-logic";

export interface GoalsSectionProps {
  goals: Goal[];
  goalProgress: Record<string, GoalProgress>;
  subjects: Subject[];
  busy: boolean;
  onSave: (input: GoalInputLike, existingId?: string) => Promise<void>;
  onDelete: (goal: Goal) => Promise<void>;
  /** Open Focus; minutes = what is left (null = default length). */
  onStudy: (goal: Goal, minutes: number | null) => void;
  /** Open Fixação with the remaining count, subject filtered. */
  onPractice: (goal: Goal, count: number) => void;
  onOpenExamGoal: () => void;
  /** Injected in tests; undefined loads the light summary. */
  examSummary?: ExamGoalSummary | null;
}

type SheetState =
  { kind: "create" } | { kind: "edit"; goalId: string } | { kind: "menu"; goalId: string } | null;

const HERO_TEST_ID = "goals-hero";
const NEW_BAR_TEST_ID = "goals-new-bar";
const CREATE_SUBMIT_TEST_ID = "goals-create-submit";
const EXAM_STRIP_TEST_ID = "goals-exam-strip";
const STEPPER_MINUS_TEST_ID = "goals-stepper-minus";
const STEPPER_PLUS_TEST_ID = "goals-stepper-plus";
const SUBJECT_ROW_TEST_ID = "goals-subject-row";
const tileTestId = (id: string) => `goals-tile-${id}`;
const menuTestId = (id: string) => `goals-menu-${id}`;
const readyTestId = (id: ReadyGoal["id"]) => `goals-ready-${id}`;
const acceptTestId = (id: ReadyGoal["id"]) => `goals-accept-${id}`;

const TARGET_ICON: Record<GoalTargetKind, IconName> = {
  minutes: "timer-outline",
  questions: "help-circle-outline",
  sessions: "repeat",
};

export function GoalsSection(props: GoalsSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [loadedExam, setLoadedExam] = useState<ExamGoalSummary | null>(null);
  const [examLoaded, setExamLoaded] = useState(props.examSummary !== undefined);

  useEffect(() => {
    if (props.examSummary !== undefined) return;
    let alive = true;
    void loadExamGoalSummary()
      .then((summary) => {
        if (!alive) return;
        setLoadedExam(summary);
        setExamLoaded(true);
      })
      .catch(() => {
        if (alive) setExamLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [props.examSummary]);
  const exam = props.examSummary !== undefined ? props.examSummary : loadedExam;

  const entries = useMemo(
    () => buildGoalEntries(props.goals, props.goalProgress),
    [props.goals, props.goalProgress],
  );
  const hero = heroGoalEntry(entries);
  const gradeEntries = entries.filter((entry) => entry.goal.id !== hero?.goal.id);
  const suggested = props.goals.length > 0 ? suggestedReadyGoal(props.goals) : null;
  const closedCount = entries.filter((entry) => entry.met && !entry.ended).length;

  const subjectName = (id: string | null) =>
    props.subjects.find((subject) => subject.id === id)?.name ?? null;

  const periodWord = (kind: GoalKind) =>
    kind === "daily"
      ? t("goalsUi.periodToday")
      : kind === "weekly"
        ? t("goalsUi.periodWeek")
        : t("goalsUi.periodMonth");
  const tilePeriod = (kind: GoalKind) =>
    kind === "daily"
      ? t("goalsUi.tileToday")
      : kind === "weekly"
        ? t("goalsUi.tileWeek")
        : t("goalsUi.tileMonth");

  const targetLabel = (kind: GoalTargetKind, value: number) => {
    if (kind === "minutes") {
      return value >= 60 && value % 60 === 0
        ? t("goalsUi.tileHours", { count: value / 60 })
        : t("goalsUi.tileMinutes", { count: value });
    }
    return kind === "questions"
      ? t("goalsUi.tileQuestions", { count: value })
      : t("goalsUi.tileSessions", { count: value });
  };
  const remainingLabel = (kind: GoalTargetKind, remaining: number) =>
    kind === "minutes"
      ? t("goalsUi.tileMinutes", { count: remaining })
      : kind === "questions"
        ? t("goalsUi.tileQuestions", { count: remaining })
        : t("goalsUi.tileSessions", { count: remaining });

  const goalName = (entry: GoalEntry) => {
    const subject = subjectName(entry.goal.subjectId);
    return subject
      ? t("goalsUi.goalNameSubject", { period: tilePeriod(entry.goal.kind), subject })
      : t("goalsUi.goalName", {
          period: tilePeriod(entry.goal.kind),
          target: targetLabel(entry.primary.kind, entry.primary.target),
        });
  };

  const deadlineLabel = (entry: GoalEntry) => {
    if (entry.goal.kind === "daily") return t("goalsUi.deadlineToday");
    if (entry.goal.kind === "monthly") {
      return t("goalsUi.deadlineDay", { day: Number(entry.deadlineKey.slice(8, 10)) });
    }
    const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
      new Date(`${entry.deadlineKey}T12:00:00`),
    );
    return t("goalsUi.deadlineWeekday", { weekday });
  };

  const actOnGoal = (entry: GoalEntry) => {
    if (entry.met || entry.ended || entry.notStarted) {
      setSheet({ kind: "menu", goalId: entry.goal.id });
      return;
    }
    if (entry.primary.kind === "questions") {
      props.onPractice(entry.goal, entry.primary.remaining);
    } else if (entry.primary.kind === "minutes") {
      props.onStudy(entry.goal, entry.primary.remaining);
    } else {
      props.onStudy(entry.goal, null);
    }
  };

  const acceptReady = (ready: ReadyGoal) => {
    void props.onSave(ready.input).then(() => setSheet(null));
  };

  /* Fixed bar above the island ------------------------------------- */

  const openCreateRef = useRef(() => setSheet({ kind: "create" }));
  openCreateRef.current = () => setSheet({ kind: "create" });
  const chrome = useMemo<QuestionChrome>(() => {
    const summary =
      props.goals.length === 0
        ? {
            summaryTitle: t("goalsUi.barEmptyTitle"),
            summarySubtitle: t("goalsUi.barEmptyBody"),
          }
        : hero
          ? {
              summaryTitle: t("goalsUi.barAlmost", {
                period: tilePeriod(hero.goal.kind),
              }),
              summarySubtitle:
                closedCount > 0
                  ? t("goalsUi.barClosedCount", {
                      count: closedCount,
                      remaining: remainingLabel(hero.primary.kind, hero.primary.remaining),
                    })
                  : t("goalsUi.barRemaining", {
                      remaining: remainingLabel(hero.primary.kind, hero.primary.remaining),
                      period: periodWord(hero.goal.kind),
                    }),
            }
          : {
              summaryTitle: t("goalsUi.barAllClosed"),
              summarySubtitle: t("goalsUi.barAllClosedBody"),
            };
    return {
      pathname: "/progress",
      hideHeader: false,
      footer: {
        label: t("goalsUi.newGoal"),
        actionLabel: t("goalsUi.newGoal"),
        actionIcon: "plus",
        ...summary,
        busy: props.busy,
        disabled: props.busy,
        testID: NEW_BAR_TEST_ID,
        onPress: () => openCreateRef.current(),
      },
    };
    // tilePeriod/periodWord/remainingLabel read t only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.goals.length, props.busy, hero, closedCount, t]);
  useOwnedQuestionChrome(chrome);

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

  const subtitle =
    props.goals.length === 0
      ? t("goalsUi.subtitleEmpty")
      : hero
        ? t("goalsUi.subtitleRemaining", {
            remaining: remainingLabel(hero.primary.kind, hero.primary.remaining),
            period: periodWord(hero.goal.kind),
          })
        : t("goalsUi.subtitleClosed");

  /* Hero ------------------------------------------------------------ */

  const readyTitle = (ready: ReadyGoal) =>
    t(`goalsUi.ready${ready.id[0]?.toUpperCase()}${ready.id.slice(1)}`);
  const readyBody = (ready: ReadyGoal) =>
    t(`goalsUi.ready${ready.id[0]?.toUpperCase()}${ready.id.slice(1)}Body`);

  const heroCard = (() => {
    if (props.goals.length === 0) {
      const recommended = READY_GOALS[0] as ReadyGoal;
      return (
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.planning}
          icon="timer-outline"
          eyebrow={t("goalsUi.emptyEyebrow")}
          title={readyTitle(recommended)}
          subtitle={t("goalsUi.emptyHeroBody")}
          ctaLabel={t("goalsUi.acceptArrow")}
          onPress={() => acceptReady(recommended)}
        />
      );
    }
    if (!hero) {
      return (
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.planning}
          icon="check-circle-outline"
          title={t("goalsUi.allClosedTitle")}
          subtitle={t("goalsUi.allClosedBody")}
          ctaLabel={t("goalsUi.newGoal")}
          onPress={() => setSheet({ kind: "create" })}
        />
      );
    }
    const { primary } = hero;
    const title =
      primary.kind === "minutes"
        ? t("goalsUi.heroRemainingMinutes", { count: primary.remaining })
        : primary.kind === "questions"
          ? t("goalsUi.heroRemainingQuestions", { count: primary.remaining })
          : t("goalsUi.heroRemainingSessions", { count: primary.remaining });
    const cta =
      primary.kind === "minutes"
        ? t("goalsUi.studyMinutes", { count: primary.remaining })
        : primary.kind === "questions"
          ? t("goalsUi.practiceQuestions", { count: primary.remaining })
          : t("goalsUi.studyNow");
    return (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.planning}
        icon={TARGET_ICON[primary.kind]}
        eyebrow={
          hero.goal.kind === "daily" ? t("goalsUi.heroEyebrowToday") : t("goalsUi.heroEyebrow")
        }
        badgeLabel={t("goalsUi.percentOf", {
          percent: Math.round(hero.ratio * 100),
          period: periodWord(hero.goal.kind),
        })}
        title={title}
        subtitle={t(
          primary.kind === "questions" ? "goalsUi.heroMetaQuestions" : "goalsUi.heroMeta",
          { value: primary.value, target: targetLabel(primary.kind, primary.target) },
        )}
        progress={{
          value: hero.ratio,
          label: `${goalName(hero)}: ${Math.round(hero.ratio * 100)}%`,
        }}
        ctaLabel={cta}
        onPress={() => actOnGoal(hero)}
      />
    );
  })();

  /* Grade ------------------------------------------------------------ */

  const tileArea = (index: number): AreaTokens =>
    [theme.areas.planning, theme.areas.practice, theme.areas.study, theme.areas.ai][
      index % 4
    ] as AreaTokens;

  const renderGoalTile = (entry: GoalEntry, index: number) => (
    <GoalTile
      key={entry.goal.id}
      entry={entry}
      area={tileArea(index)}
      name={goalName(entry)}
      meta={
        entry.ended
          ? t("goalsUi.ended")
          : entry.notStarted
            ? t("goalsUi.notStarted", { date: entry.goal.startsOn })
            : entry.met
              ? t("goalsUi.tileMetaClosed", {
                  value: entry.primary.value,
                  target: targetLabel(entry.primary.kind, entry.primary.target),
                  period: periodWord(entry.goal.kind),
                })
              : t("goalsUi.tileMeta", {
                  value: entry.primary.value,
                  target: targetLabel(entry.primary.kind, entry.primary.target),
                  remaining: remainingLabel(entry.primary.kind, entry.primary.remaining),
                  deadline: deadlineLabel(entry),
                })
      }
      closedLabel={
        entry.met && !entry.ended
          ? entry.goal.kind === "daily"
            ? t("goalsUi.closedToday")
            : entry.goal.kind === "weekly"
              ? t("goalsUi.closedWeek")
              : t("goalsUi.closedMonth")
          : null
      }
      onOpen={() => actOnGoal(entry)}
      onMenu={() => setSheet({ kind: "menu", goalId: entry.goal.id })}
    />
  );

  const renderReadyTile = (ready: ReadyGoal, index: number, suggestedTile: boolean) => (
    <ReadyTile
      key={ready.id}
      ready={ready}
      area={tileArea(index)}
      eyebrow={suggestedTile ? t("goalsUi.readyForYou") : null}
      title={readyTitle(ready)}
      body={readyBody(ready)}
      acceptLabel={t("goalsUi.acceptArrow")}
      busy={props.busy}
      onAccept={() => acceptReady(ready)}
    />
  );

  const gradeTiles =
    props.goals.length === 0
      ? READY_GOALS.slice(1).map((ready, index) => renderReadyTile(ready, index, false))
      : [
          ...gradeEntries.map((entry, index) => renderGoalTile(entry, index)),
          ...(suggested ? [renderReadyTile(suggested, gradeEntries.length, true)] : []),
        ];

  /* Exam strip -------------------------------------------------------- */

  const examStrip = !examLoaded ? null : exam ? (
    <Pressable
      testID={EXAM_STRIP_TEST_ID}
      accessibilityRole="button"
      accessibilityLabel={[
        t("goalsUi.examStrip", { exam: exam.examName, days: Math.max(0, exam.daysRemaining) }),
        exam.estimate === null
          ? t("goalsUi.examStripMetaNoEstimate", { cutoff: exam.cutoffScore })
          : exam.gap !== null && exam.gap > 0
            ? t("goalsUi.examStripMeta", {
                estimate: exam.estimate,
                cutoff: exam.cutoffScore,
                gap: exam.gap,
              })
            : t("goalsUi.examStripAbove", { estimate: exam.estimate, cutoff: exam.cutoffScore }),
      ].join(". ")}
      onPress={props.onOpenExamGoal}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
    >
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
          <GlassIconTile area={theme.areas.ai} icon="target" />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.onSurface,
                fontWeight: "800",
                fontSize: typography.label + 2,
              }}
            >
              {t("goalsUi.examStrip", {
                exam: exam.examName,
                days: Math.max(0, exam.daysRemaining),
              })}
            </Text>
            <Text numberOfLines={1} style={sectionHint}>
              {exam.estimate === null
                ? t("goalsUi.examStripMetaNoEstimate", { cutoff: exam.cutoffScore })
                : exam.gap !== null && exam.gap > 0
                  ? t("goalsUi.examStripMeta", {
                      estimate: exam.estimate,
                      cutoff: exam.cutoffScore,
                      gap: exam.gap,
                    })
                  : t("goalsUi.examStripAbove", {
                      estimate: exam.estimate,
                      cutoff: exam.cutoffScore,
                    })}
            </Text>
          </View>
          <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
        </View>
      </Card>
    </Pressable>
  ) : (
    <Pressable
      testID={EXAM_STRIP_TEST_ID}
      accessibilityRole="button"
      accessibilityLabel={[t("goalsUi.examQuiet"), t("goalsUi.examQuietBody")].join(". ")}
      onPress={props.onOpenExamGoal}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
    >
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
          <GlassIconTile area={theme.areas.ai} icon="target" />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.onSurface,
                fontWeight: "800",
                fontSize: typography.label + 2,
              }}
            >
              {t("goalsUi.examQuiet")}
            </Text>
            <Text numberOfLines={1} style={sectionHint}>
              {t("goalsUi.examQuietBody")}
            </Text>
          </View>
          <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
        </View>
      </Card>
    </Pressable>
  );

  /* Drawer ------------------------------------------------------------ */

  const sheetEntry =
    sheet && sheet.kind !== "create"
      ? (entries.find((entry) => entry.goal.id === sheet.goalId) ?? null)
      : null;

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Text style={sectionHint}>{subtitle}</Text>
      {heroCard}
      {gradeTiles.length > 0 ? (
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
              {props.goals.length === 0
                ? t("goalsUi.otherReady")
                : t("goalsUi.otherGoals", { count: gradeEntries.length })}
            </Text>
            <Text style={sectionHint}>
              {props.goals.length === 0 ? t("goalsUi.readyHint") : t("goalsUi.tapActsHint")}
            </Text>
          </View>
          {gradeRows(gradeTiles).map((row, rowIndex) => (
            <View key={rowIndex} style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              {row}
              {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
            </View>
          ))}
        </View>
      ) : null}
      {examStrip}
      <GlassSheet
        visible={sheet !== null}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        {sheet?.kind === "menu" && sheetEntry ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Text
              accessibilityRole="header"
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {goalName(sheetEntry)}
            </Text>
            <AppButton
              label={t("goalsUi.menuEdit")}
              icon="pencil-outline"
              variant="tonal"
              onPress={() => setSheet({ kind: "edit", goalId: sheetEntry.goal.id })}
            />
            <AppButton
              label={t("goalsUi.menuDelete")}
              icon="trash-can-outline"
              variant="danger"
              onPress={() =>
                Alert.alert(t("goalsUi.deleteTitle"), t("goalsUi.deleteBody"), [
                  { text: t("ui.cancel"), style: "cancel" },
                  {
                    text: t("goalsUi.menuDelete"),
                    style: "destructive",
                    onPress: () => {
                      void props.onDelete(sheetEntry.goal).then(() => setSheet(null));
                    },
                  },
                ])
              }
            />
          </View>
        ) : sheet ? (
          <GoalFormSheet
            key={sheet.kind === "edit" ? sheet.goalId : "create"}
            editing={sheet.kind === "edit" ? (sheetEntry?.goal ?? null) : null}
            goals={props.goals}
            subjects={props.subjects}
            busy={props.busy}
            readyTitle={readyTitle}
            readyBody={readyBody}
            onAcceptReady={acceptReady}
            onSave={(input, existingId) =>
              void props.onSave(input, existingId).then(() => setSheet(null))
            }
          />
        ) : null}
      </GlassSheet>
    </View>
  );
}

function GoalTile({
  entry,
  area,
  name,
  meta,
  closedLabel,
  onOpen,
  onMenu,
}: {
  entry: GoalEntry;
  area: AreaTokens;
  name: string;
  meta: string;
  closedLabel: string | null;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const closed = closedLabel !== null;
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0, minHeight: 148 }, press.style]}>
      <GradientSurface
        area={area}
        decorativeIcon={TARGET_ICON[entry.primary.kind]}
        emphasis="supporting"
        style={
          closed ? { flex: 1, borderWidth: 1.5, borderColor: theme.colors.success } : { flex: 1 }
        }
      >
        <View style={{ flex: 1, flexDirection: "row" }}>
          <Pressable
            {...press.handlers}
            testID={tileTestId(entry.goal.id)}
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={[t("goalsUi.openGoal", { name }), meta, closedLabel]
              .filter(Boolean)
              .join(". ")}
            style={{ flex: 1, minWidth: 0, padding: 16, justifyContent: "space-between", gap: 10 }}
          >
            <GlassIconTile area={area} icon={closed ? "check" : TARGET_ICON[entry.primary.kind]} />
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={2}
                style={{
                  color: area.onContainer,
                  fontSize: typography.label + 3,
                  lineHeight: (typography.label + 3) * 1.2,
                  fontWeight: "800",
                }}
              >
                {name}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  color: closed ? theme.colors.success : area.onContainerMuted,
                  fontSize: typography.caption + 1,
                  lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                  fontWeight: "600",
                }}
              >
                {closedLabel ? `${meta}` : meta}
              </Text>
              <ProgressBar
                value={entry.ratio}
                accessibilityLabel={[name, `${Math.round(entry.ratio * 100)}%`].join(": ")}
                color={closed ? theme.colors.success : area.accent}
              />
            </View>
          </Pressable>
          <View style={{ paddingTop: 4, paddingRight: 4 }}>
            <Pressable
              testID={menuTestId(entry.goal.id)}
              onPress={onMenu}
              accessibilityRole="button"
              accessibilityLabel={t("goalsUi.menuFor", { name })}
              style={{
                width: 48,
                height: 48,
                borderRadius: theme.shape.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: area.glassSurface,
              }}
            >
              <Icon name="dots-horizontal" size={24} color={area.onContainer} />
            </Pressable>
          </View>
        </View>
      </GradientSurface>
    </Animated.View>
  );
}

function ReadyTile({
  ready,
  area,
  eyebrow,
  title,
  body,
  acceptLabel,
  busy,
  onAccept,
}: {
  ready: ReadyGoal;
  area: AreaTokens;
  eyebrow: string | null;
  title: string;
  body: string;
  acceptLabel: string;
  busy: boolean;
  onAccept: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const targetKind: GoalTargetKind =
    ready.input.targetMinutes !== null
      ? "minutes"
      : ready.input.targetQuestions !== null
        ? "questions"
        : "sessions";
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0, minHeight: 148 }, press.style]}>
      <GradientSurface
        area={area}
        decorativeIcon={TARGET_ICON[targetKind]}
        emphasis="supporting"
        style={{ flex: 1 }}
      >
        <Pressable
          {...press.handlers}
          testID={acceptTestId(ready.id)}
          onPress={onAccept}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={[acceptLabel, title, body].join(". ")}
          style={{ flex: 1, minWidth: 0, padding: 16, justifyContent: "space-between", gap: 10 }}
        >
          <GlassIconTile area={area} icon={TARGET_ICON[targetKind]} />
          <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
            {eyebrow ? (
              <Text
                style={{
                  color: area.onContainerMuted,
                  fontSize: typography.caption,
                  fontWeight: "800",
                  letterSpacing: 0.8,
                }}
              >
                {eyebrow}
              </Text>
            ) : null}
            <Text
              numberOfLines={2}
              style={{
                color: area.onContainer,
                fontSize: typography.label + 3,
                lineHeight: (typography.label + 3) * 1.2,
                fontWeight: "800",
              }}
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
              {body}
            </Text>
            <Text style={{ color: area.accent, fontWeight: "800", fontSize: typography.label }}>
              {acceptLabel}
            </Text>
          </View>
        </Pressable>
      </GradientSurface>
    </Animated.View>
  );
}

function GoalFormSheet({
  editing,
  goals,
  subjects,
  busy,
  readyTitle,
  readyBody,
  onAcceptReady,
  onSave,
}: {
  editing: Goal | null;
  goals: Goal[];
  subjects: Subject[];
  busy: boolean;
  readyTitle: (ready: ReadyGoal) => string;
  readyBody: (ready: ReadyGoal) => string;
  onAcceptReady: (ready: ReadyGoal) => void;
  onSave: (input: GoalInputLike, existingId?: string) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [kind, setKind] = useState<GoalKind>(editing?.kind ?? "weekly");
  const [targetKind, setTargetKind] = useState<GoalTargetKind>(
    editing
      ? editing.targetMinutes !== null
        ? "minutes"
        : editing.targetQuestions !== null
          ? "questions"
          : "sessions"
      : "minutes",
  );
  const [values, setValues] = useState<Record<GoalTargetKind, number | null>>({
    minutes: editing?.targetMinutes ?? null,
    sessions: editing?.targetSessions ?? null,
    questions: editing?.targetQuestions ?? null,
  });
  const [subjectId, setSubjectId] = useState<string | null>(editing?.subjectId ?? null);
  const [subjectOpen, setSubjectOpen] = useState(false);

  const value = values[targetKind] ?? goalStepper(kind, targetKind).defaultValue;
  const setValue = (next: number) =>
    setValues((current) => ({
      ...current,
      [targetKind]: clampStepperValue(kind, targetKind, next),
    }));
  const { step } = goalStepper(kind, targetKind);

  const valueLabel =
    targetKind === "minutes"
      ? t("goalsUi.stepperMinutes", { count: value })
      : targetKind === "questions"
        ? t("goalsUi.stepperQuestions", { count: value })
        : t("goalsUi.stepperSessions", { count: value });

  const submit = () => {
    // Editing preserves targets not being edited (multi-target
    // goals keep every target); creating sets only the chosen one.
    const input: GoalInputLike = editing
      ? {
          kind,
          targetMinutes: values.minutes,
          targetSessions: values.sessions,
          targetQuestions: values.questions,
          subjectId,
        }
      : {
          kind,
          targetMinutes: targetKind === "minutes" ? value : null,
          targetSessions: targetKind === "sessions" ? value : null,
          targetQuestions: targetKind === "questions" ? value : null,
          subjectId,
        };
    if (editing && values[targetKind] === null) {
      if (targetKind === "minutes") input.targetMinutes = value;
      if (targetKind === "sessions") input.targetSessions = value;
      if (targetKind === "questions") input.targetQuestions = value;
    }
    onSave(input, editing?.id);
  };

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };

  return (
    <ScrollView contentContainerStyle={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}>
      <View style={{ gap: 2 }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {editing ? t("goalsUi.sheetEditTitle") : t("goalsUi.sheetTitle")}
        </Text>
        {!editing ? (
          <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}>
            {t("goalsUi.sheetBody")}
          </Text>
        ) : null}
      </View>

      {!editing ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={sectionLabel}>{t("goalsUi.readySection")}</Text>
          {READY_GOALS.map((ready) => {
            const owned = readyGoalOwned(ready, goals);
            const target: GoalTargetKind =
              ready.input.targetMinutes !== null
                ? "minutes"
                : ready.input.targetQuestions !== null
                  ? "questions"
                  : "sessions";
            return (
              <View
                key={ready.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: theme.spacing.md,
                  minHeight: 56,
                }}
              >
                <GlassIconTile area={theme.areas.planning} icon={TARGET_ICON[target]} />
                <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.onSurface,
                      fontWeight: "800",
                      fontSize: typography.label + 2,
                    }}
                  >
                    {readyTitle(ready)}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}
                  >
                    {readyBody(ready)}
                  </Text>
                </View>
                {owned ? (
                  <Text
                    testID={readyTestId(ready.id)}
                    style={{
                      color: theme.colors.success,
                      fontWeight: "800",
                      fontSize: typography.label,
                    }}
                  >
                    {t("goalsUi.youHaveIt")}
                  </Text>
                ) : (
                  <Pressable
                    testID={readyTestId(ready.id)}
                    onPress={() => onAcceptReady(ready)}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={[t("goalsUi.accept"), readyTitle(ready)].join(": ")}
                    style={{
                      minHeight: 48,
                      justifyContent: "center",
                      paddingHorizontal: theme.spacing.sm,
                    }}
                  >
                    <Text
                      style={{
                        color: theme.areas.planning.accent,
                        fontWeight: "800",
                        fontSize: typography.label + 1,
                      }}
                    >
                      {t("goalsUi.accept")}
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={sectionLabel}>{t("goalsUi.buildMine")}</Text>
        <Segmented
          accessibilityLabel={t("planning.goalKind")}
          options={[
            { value: "daily", label: t("goalsUi.kindToday") },
            { value: "weekly", label: t("goalsUi.kindWeek") },
            { value: "monthly", label: t("goalsUi.kindMonth") },
          ]}
          value={kind}
          onChange={(next) => {
            setKind(next);
            if (!editing) {
              setValues({ minutes: null, sessions: null, questions: null });
            }
          }}
        />
        <Segmented
          accessibilityLabel={t("goalsUi.buildMine")}
          options={[
            { value: "minutes", label: t("goalsUi.targetMinutes") },
            { value: "questions", label: t("goalsUi.targetQuestions") },
            { value: "sessions", label: t("goalsUi.targetSessions") },
          ]}
          value={targetKind}
          onChange={setTargetKind}
        />
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: theme.spacing.md,
          }}
        >
          <Pressable
            testID={STEPPER_MINUS_TEST_ID}
            onPress={() => setValue(value - step)}
            accessibilityRole="button"
            accessibilityLabel={t("goalsUi.decrease")}
            style={{
              width: 56,
              height: 56,
              borderRadius: theme.shape.full,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.colors.surfaceContainerHigh ?? theme.colors.surface,
            }}
          >
            <Icon name={"minus" as IconName} size={26} color={theme.colors.onSurface} />
          </Pressable>
          <View style={{ alignItems: "center", gap: 1 }}>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading + 8,
                fontWeight: "800",
              }}
            >
              {valueLabel}
            </Text>
            <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}>
              {kind === "daily"
                ? t("goalsUi.stepperMetaDaily")
                : kind === "weekly"
                  ? t("goalsUi.stepperMetaWeekly")
                  : t("goalsUi.stepperMetaMonthly")}
            </Text>
          </View>
          <Pressable
            testID={STEPPER_PLUS_TEST_ID}
            onPress={() => setValue(value + step)}
            accessibilityRole="button"
            accessibilityLabel={t("goalsUi.increase")}
            style={{
              width: 56,
              height: 56,
              borderRadius: theme.shape.full,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.colors.surfaceContainerHigh ?? theme.colors.surface,
            }}
          >
            <Icon name="plus" size={26} color={theme.colors.onSurface} />
          </Pressable>
        </View>
        <Pressable
          testID={SUBJECT_ROW_TEST_ID}
          onPress={() => setSubjectOpen((open) => !open)}
          accessibilityRole="button"
          accessibilityLabel={[
            t("goalsUi.subjectOptional"),
            subjectId
              ? (subjects.find((subject) => subject.id === subjectId)?.name ?? "")
              : t("goalsUi.subjectAll"),
          ].join(": ")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.md,
            minHeight: 56,
          }}
        >
          <GlassIconTile area={theme.areas.study} icon="book-open-variant" />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontWeight: "800",
                fontSize: typography.label + 2,
              }}
            >
              {t("goalsUi.subjectOptional")}
            </Text>
            <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}>
              {subjectId ? t("goalsUi.subjectChosenBody") : t("goalsUi.subjectAllBody")}
            </Text>
          </View>
          <Text style={{ color: theme.colors.onSurfaceMuted, fontWeight: "700" }}>
            {subjectId
              ? (subjects.find((subject) => subject.id === subjectId)?.name ?? "")
              : t("goalsUi.subjectAll")}
          </Text>
        </Pressable>
        {subjectOpen ? (
          <View style={{ gap: theme.spacing.xs }}>
            {[{ id: null as string | null, name: t("planning.noSubject") }, ...subjects].map(
              (subject) => (
                <Pressable
                  key={subject.id ?? "__all__"}
                  onPress={() => {
                    setSubjectId(subject.id);
                    setSubjectOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: subjectId === subject.id }}
                  accessibilityLabel={subject.name}
                  style={{
                    minHeight: 48,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: theme.spacing.sm,
                  }}
                >
                  <Text style={{ color: theme.colors.onSurface, fontWeight: "600" }}>
                    {subject.name}
                  </Text>
                  {subjectId === subject.id ? (
                    <Icon name="check" size={22} color={theme.colors.success} />
                  ) : null}
                </Pressable>
              ),
            )}
          </View>
        ) : null}
      </View>

      <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}>
        {t("goalsUi.sheetFooter")}
      </Text>
      <AppButton
        testID={CREATE_SUBMIT_TEST_ID}
        label={editing ? t("goalsUi.saveGoal") : t("goalsUi.createGoal")}
        icon="check"
        variant="primary"
        disabled={busy}
        onPress={submit}
      />
    </ScrollView>
  );
}
