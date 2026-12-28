/**
 * Pre-APK Slice 5 surfaces — retention / motivation / micro-sessions.
 *
 * Home gets ONE compact card (weekly consistency headline, presence,
 * "Tenho 5/10 minutos", one-tap intention, timed offers when they
 * apply, return-after-absence when relevant). Progresso gets the
 * full section (load budget, weekly closing + replan). The session
 * runner reuses the guided flashcard/question runners, so answers
 * stay hidden pre-attempt and exact resume (index, drafts, attempts,
 * revealed card) is persisted on every step. Primary actions are
 * full-width at the bottom of each card — one-hand friendly.
 * Copy is invitation-only: no guilt, no loss threats, rest planned.
 */
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { localDateKey, type Attempt } from "@study-platform/core";

import {
  dismissIfThenOffer,
  IF_THEN_PLANS,
  INTENTION_PRESETS,
  shouldOfferIfThenPlan,
  weeklyConsistency,
  withIfThenPlan,
  withoutRestDate,
  withRestDate,
  type IfThenPlanId,
  type IntentionId,
  type RetentionSession,
  type RetentionSessionKind,
  type RetentionSettings,
} from "../../retention/slice5-logic";
import { refreshWidgetSnapshot } from "../../product/slice7-service";
import {
  acknowledgeReturn,
  completeRetentionSession,
  loadRetentionOverview,
  loadRetentionSettings,
  recalculateReturnPlan,
  replanWeek,
  saveRetentionSession,
  saveRetentionSessionSoon,
  saveRetentionSettings,
  startRetentionSession,
  syncRetentionNotification,
  type RetentionOverview,
} from "../../retention/slice5-service";
import { loadAttemptsByIds, type RefinementData } from "../../refinement/refinement-service";
import type { AnswerDraft } from "../../services/learning-logic";
import type { PerformanceData } from "../../services/performance-service";
import { deviceTimeZone } from "../../services/planning-logic";
import {
  reminderPermission,
  requestReminderPermission,
} from "../../services/notifications-service";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { HeroCard } from "../hero-card";
import { Notice, useLearningStyles } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { FlashcardRunner, QuestionRunner } from "../refinement/runners";
import { SectionHeader } from "../section-header";
import { CELEBRATION_SCALE, claimCelebrationOnce } from "../../celebration-logic";
import { Entrance, FeedbackPulse } from "../../motion";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "./honest-milestones";

const INTENTION_KEYS: Record<IntentionId, string> = {
  wake: "retention.intentionWake",
  commute: "retention.intentionCommute",
  "after-lunch": "retention.intentionAfterLunch",
  "after-school-work": "retention.intentionAfterSchoolWork",
  "after-dinner": "retention.intentionAfterDinner",
  "before-bed": "retention.intentionBeforeBed",
};

/** Full if–then plan labels ("Depois do almoço → 5 questões"). */
export const PLAN_KEYS: Record<IfThenPlanId, string> = {
  "after-lunch": "retention.plan-after-lunch",
  "after-school-work": "retention.plan-after-school-work",
  "after-dinner": "retention.plan-after-dinner",
};

const KIND_KEYS: Record<RetentionSessionKind, string> = {
  micro5: "retention.kindMicro5",
  micro10: "retention.kindMicro10",
  "return-light": "retention.kindReturnLight",
  night: "retention.kindNight",
  morning: "retention.kindMorning",
  "exam-eve": "retention.kindExamEve",
  sunday: "retention.kindSunday",
};

function useOverview(performance: PerformanceData) {
  const [overview, setOverview] = useState<RetentionOverview | null>(null);
  const reload = useCallback(async () => {
    const loaded = await loadRetentionOverview(performance).catch(() => null);
    setOverview(loaded);
    return loaded;
  }, [performance]);
  useEffect(() => {
    void reload();
    // Notification budget: reconcile the single local nudge with
    // today's reality (studied/rest/decay/anchor) on every focus.
    void syncRetentionNotification(performance);
    // Slice 7 widget preparation: keep the standalone widget data
    // snapshot fresh on focus (no widget exists in Expo Go).
    void refreshWidgetSnapshot(performance.dailyDoneToday);
  }, [reload, performance]);
  return { overview, reload };
}

/**
 * Theory item 3 hero: "5 de 7 dias" (plan-kept days of the last
 * 7 — study AND planned rest) + total study days lead on Home
 * and Progresso. Target/completed-weeks/streak/freeze are
 * secondary captions. Marking today as rest is one tap, counts
 * as plan kept, and silences today's nudge — no guilt copy.
 */
function WeeklyHeadline({
  performance,
  overview,
  onChanged,
}: {
  performance: PerformanceData;
  overview?: RetentionOverview | null;
  onChanged?: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [busy, setBusy] = useState(false);
  const { presence } = performance.retentionSummary;
  const settings = overview?.settings ?? performance.retentionSummary.settings;
  // Recompute rest-sensitive fields from the freshest settings
  // (marking rest must reflect immediately, before the parent
  // reloads performance); totals/completed weeks keep the full
  // history only performance-service has.
  const recomputed = weeklyConsistency(
    new Set(performance.retentionSummary.recentActiveKeys),
    performance.todayKey,
    {
      targetDays: settings.weeklyTargetDays,
      restWeekdays: settings.restWeekdays,
      restDateKeys: settings.restDateKeys,
    },
  );
  const weekly = {
    ...performance.retentionSummary.weekly,
    last7PlanKeptDays: recomputed.last7PlanKeptDays,
    last7RestDays: recomputed.last7RestDays,
    planKeptDaysThisWeek: recomputed.planKeptDaysThisWeek,
    todayIsRest: recomputed.todayIsRest,
    todayIsMarkedRest: recomputed.todayIsMarkedRest,
    todayPlanKept: recomputed.todayPlanKept || presence.kept,
    days: recomputed.days,
  };
  const headline = t("retention.flexibleHeadline", { kept: weekly.last7PlanKeptDays });
  const total = t("retention.totalStudyDays", { count: weekly.totalActiveDays });
  const toggleRest = async (mark: boolean) => {
    setBusy(true);
    try {
      const next = mark
        ? withRestDate(settings, performance.todayKey)
        : withoutRestDate(settings, performance.todayKey);
      const saved = await saveRetentionSettings(next);
      // Rest today silences today's nudge in the same budget.
      await syncRetentionNotification({
        ...performance,
        retentionSummary: { ...performance.retentionSummary, settings: saved },
      }).catch(() => undefined);
      onChanged?.();
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.actions}>
      <SectionHeader title={t("retention.weeklyTitle")} icon="calendar-check" />
      <Text style={styles.heading} accessibilityRole="header">
        {[headline, total].join(" · ")}
      </Text>
      <ProgressBar
        value={weekly.last7PlanKeptDays / 7}
        accessibilityLabel={[headline, total].join(". ")}
      />
      <Text style={styles.caption}>{t("retention.flexibleBody")}</Text>
      <View style={styles.rowActions}>
        <Chip
          icon={presence.kept || weekly.todayIsRest ? "check-circle" : "sprout-outline"}
          tone={presence.kept || weekly.todayIsRest ? "success" : "neutral"}
          label={
            presence.kept
              ? t("retention.presenceKept")
              : weekly.todayIsRest
                ? t("retention.restTodayKept")
                : t("retention.presencePending")
          }
        />
        {weekly.completedWeeksMet > 0 ? (
          <Chip
            icon="medal-outline"
            tone="primary"
            label={t("retention.weeklyWeeksMet", { count: weekly.completedWeeksMet })}
          />
        ) : null}
      </View>
      {overview && !presence.kept && !weekly.todayIsRest ? (
        <AppButton
          label={t("retention.restTodayCta")}
          icon="weather-night"
          variant="tonal"
          busy={busy}
          onPress={() => void toggleRest(true)}
        />
      ) : null}
      {overview && weekly.todayIsMarkedRest ? (
        <AppButton
          label={t("retention.restTodayUndo")}
          icon="undo"
          variant="ghost"
          busy={busy}
          onPress={() => void toggleRest(false)}
        />
      ) : null}
      <Text style={styles.caption}>
        {[
          weekly.targetMet
            ? t("retention.weeklyMet")
            : t("retention.weeklyHeadline", {
                active: weekly.activeDays,
                target: weekly.targetDays,
              }),
          t("retention.weeklyBody", {
            rest: settings.restWeekdays.length,
            count: settings.restWeekdays.length,
          }),
        ].join(" · ")}
      </Text>
    </View>
  );
}

/**
 * Theory item 2 surface: the 3 ready if–then plans, one tap to
 * choose/change, contingency always visible. Variants: "offer"
 * (existing profiles, once, dismissible — Home), "chosen"
 * (compact Home line; editing lives in Settings), "edit"
 * (Progresso/Settings, incl. clearing the plan). Picking a plan
 * anchors the existing single budgeted nudge to its cue; no new
 * permission ask happens here (first-win primer / intention
 * presets own that), and the contingency never gets a nudge.
 */
export function IfThenPlanSection({
  settings,
  performance,
  variant,
  onChanged,
}: {
  settings: RetentionSettings;
  performance?: PerformanceData;
  variant: "offer" | "chosen" | "edit";
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [busy, setBusy] = useState<string | null>(null);
  const chosen = settings.ifThenPlanId;
  const save = async (next: RetentionSettings, busyKey: string) => {
    setBusy(busyKey);
    try {
      const saved = await saveRetentionSettings(next);
      if (performance) {
        await syncRetentionNotification({
          ...performance,
          retentionSummary: { ...performance.retentionSummary, settings: saved },
        }).catch(() => undefined);
      }
      onChanged();
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(null);
    }
  };
  if (variant === "chosen") {
    if (!chosen) return null;
    return (
      <View style={styles.actions}>
        <Text style={styles.body}>{t("retention.planChosen", { plan: t(PLAN_KEYS[chosen]) })}</Text>
        <Text style={styles.caption}>{t("retention.planContingency")}</Text>
      </View>
    );
  }
  return (
    <View style={styles.actions}>
      <SectionHeader
        title={t(variant === "offer" ? "retention.planOfferTitle" : "retention.planTitle")}
        icon="clock-outline"
      />
      <Text style={styles.caption}>{t("retention.planOfferBody")}</Text>
      <View style={styles.actions} accessibilityRole="radiogroup">
        {IF_THEN_PLANS.map((plan) => (
          <Chip
            key={plan.id}
            label={t(PLAN_KEYS[plan.id])}
            icon="check-circle-outline"
            selected={chosen === plan.id}
            accessibilityRole="radio"
            onPress={busy ? undefined : () => void save(withIfThenPlan(settings, plan.id), plan.id)}
          />
        ))}
        {variant === "edit" ? (
          <Chip
            label={t("retention.planClear")}
            icon="close-circle-outline"
            selected={chosen === null}
            accessibilityRole="radio"
            onPress={busy ? undefined : () => void save(withIfThenPlan(settings, null), "clear")}
          />
        ) : null}
      </View>
      <Text style={styles.caption}>{t("retention.planContingency")}</Text>
      {variant === "offer" ? (
        <AppButton
          label={t("retention.planDismiss")}
          icon="close"
          variant="ghost"
          busy={busy === "dismiss"}
          onPress={() => void save(dismissIfThenOffer(settings), "dismiss")}
        />
      ) : null}
    </View>
  );
}

/**
 * Agenda line (Progresso › Agenda): the chosen plan + contingency
 * and today's planned rest, read-only. No plan = no nag here;
 * the one-time offer lives on Home, editing in Settings.
 */
export function AgendaPlanLine() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [settings, setSettings] = useState<RetentionSettings | null>(null);
  useEffect(() => {
    let alive = true;
    loadRetentionSettings()
      .then((loaded) => {
        if (alive) setSettings(loaded);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const todayKey = localDateKey(new Date(), deviceTimeZone());
  const restToday =
    settings !== null &&
    (settings.restDateKeys.includes(todayKey) ||
      settings.restWeekdays.includes(new Date().getDay()));
  if (!settings || (!settings.ifThenPlanId && !restToday)) return null;
  return (
    <View style={styles.actions}>
      {settings.ifThenPlanId ? (
        <>
          <Text style={styles.body}>
            {t("retention.planChosen", { plan: t(PLAN_KEYS[settings.ifThenPlanId]) })}
          </Text>
          <Text style={styles.caption}>{t("retention.planContingency")}</Text>
        </>
      ) : null}
      {restToday ? <Text style={styles.caption}>{t("retention.restTodayKept")}</Text> : null}
    </View>
  );
}

/**
 * Settings › Plano se–então: edit the plan in one tap and mark
 * or unmark today's rest. Self-loading; persistence is the
 * portable retentionSettings preference (per profile).
 */
export function IfThenPlanSettingsCard() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [settings, setSettings] = useState<RetentionSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    const loaded = await loadRetentionSettings().catch(() => null);
    setSettings(loaded);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  const todayKey = localDateKey(new Date(), deviceTimeZone());
  const markedRest = settings?.restDateKeys.includes(todayKey) ?? false;
  const toggleRest = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const saved = await saveRetentionSettings(
        markedRest ? withoutRestDate(settings, todayKey) : withRestDate(settings, todayKey),
      );
      setSettings(saved);
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      {settings ? (
        <View style={styles.actions}>
          <IfThenPlanSection settings={settings} variant="edit" onChanged={() => void reload()} />
          <AppButton
            label={t(markedRest ? "retention.restTodayUndo" : "retention.restTodayCta")}
            icon="weather-night"
            variant="tonal"
            busy={busy}
            onPress={() => void toggleRest()}
          />
          {markedRest ? <Text style={styles.caption}>{t("retention.restTodayKept")}</Text> : null}
        </View>
      ) : (
        <Text style={styles.body}>{t("ui.loading")}</Text>
      )}
    </Card>
  );
}

function IntentionPresets({
  performance,
  overview,
  onChanged,
}: {
  performance: PerformanceData;
  overview: RetentionOverview;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [busy, setBusy] = useState<IntentionId | null>(null);
  const chosen = overview.settings.intentionId;
  const pick = async (id: IntentionId) => {
    setBusy(id);
    try {
      const settings = await saveRetentionSettings({ ...overview.settings, intentionId: id });
      // One-tap intention is the opt-in moment for the local nudge.
      const permission = await reminderPermission(t("planning.remindersTitle")).catch(
        () => "unavailable" as const,
      );
      if (permission === "undetermined") {
        await requestReminderPermission(t("planning.remindersTitle")).catch(() => undefined);
      }
      await syncRetentionNotification({
        ...performance,
        retentionSummary: { ...performance.retentionSummary, settings },
      });
      onChanged();
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={styles.actions}>
      <Text style={styles.body}>
        {chosen
          ? t("retention.intentionChosen", { label: t(INTENTION_KEYS[chosen]) })
          : t("retention.intentionTitle")}
      </Text>
      {!chosen ? <Text style={styles.caption}>{t("retention.intentionBody")}</Text> : null}
      <View style={styles.rowActions}>
        {INTENTION_PRESETS.map((preset) => (
          <Chip
            key={preset.id}
            label={t(INTENTION_KEYS[preset.id])}
            icon="bell-outline"
            selected={chosen === preset.id}
            onPress={busy ? undefined : () => void pick(preset.id)}
          />
        ))}
      </View>
    </View>
  );
}

function TimedOffers({
  overview,
  onOpenSession,
}: {
  overview: RetentionOverview;
  onOpenSession: (kind: RetentionSessionKind) => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { offers } = overview;
  if (!offers.examEve && !offers.nightReview && !offers.morningRetest && !offers.sundayReview) {
    return null;
  }
  return (
    <View style={styles.actions}>
      {offers.examEve ? (
        <>
          <Text style={styles.body}>{t("retention.examEveBody")}</Text>
          <Text style={styles.caption}>{t("retention.examEveChecklist")}</Text>
          <AppButton
            label={t("retention.examEveCta")}
            icon="school-outline"
            variant="primary"
            onPress={() => onOpenSession("exam-eve")}
          />
        </>
      ) : null}
      {offers.nightReview ? (
        <>
          <Text style={styles.body}>{t("retention.nightBody")}</Text>
          <AppButton
            label={t("retention.nightCta")}
            icon="moon-waning-crescent"
            variant="tonal"
            onPress={() => onOpenSession("night")}
          />
        </>
      ) : null}
      {offers.morningRetest ? (
        <>
          <Text style={styles.body}>{t("retention.morningBody")}</Text>
          <AppButton
            label={t("retention.morningCta")}
            icon="weather-sunny"
            variant="tonal"
            onPress={() => onOpenSession("morning")}
          />
        </>
      ) : null}
      {offers.sundayReview && !offers.examEve ? (
        <>
          <Text style={styles.body}>{t("retention.sundayBody")}</Text>
          <AppButton
            label={t("retention.sundayCta")}
            icon="book-refresh-outline"
            variant="tonal"
            onPress={() => onOpenSession("sunday")}
          />
        </>
      ) : null}
    </View>
  );
}

function MicroEntry({
  overview,
  onOpenSession,
}: {
  overview: RetentionOverview | null;
  onOpenSession: (kind: RetentionSessionKind) => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const session = overview?.session ?? null;
  return (
    <View style={styles.actions}>
      <SectionHeader title={t("retention.microTitle")} icon="timer-outline" />
      <Text style={styles.caption}>{t("retention.microBody")}</Text>
      {session ? (
        <>
          <Text style={styles.caption}>{t("retention.microResumeMeta")}</Text>
          <AppButton
            label={t("retention.microContinue", { minutes: session.estimatedMinutes })}
            icon="play"
            variant="primary"
            onPress={() => onOpenSession(session.kind)}
          />
        </>
      ) : (
        <View style={styles.gridRow}>
          <View style={styles.gridItem}>
            <AppButton
              label={t("retention.micro5")}
              icon="timer-outline"
              variant="primary"
              onPress={() => onOpenSession("micro5")}
            />
          </View>
          <View style={styles.gridItem}>
            <AppButton
              label={t("retention.micro10")}
              icon="timer-outline"
              variant="tonal"
              onPress={() => onOpenSession("micro10")}
            />
          </View>
        </View>
      )}
    </View>
  );
}

const returnWelcomeClaims = new Set<string>();

function ReturnCard({
  performance,
  overview,
  onOpenSession,
  onChanged,
}: {
  performance: PerformanceData;
  overview: RetentionOverview;
  onOpenSession: (kind: RetentionSessionKind) => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const summary = performance.retentionSummary;
  const mode = summary.returnMode;
  // One welcome gesture per return across surfaces (Home +
  // Progresso both mount this card; tabs stay alive). The other
  // surface renders the same card static. Ack persistence below
  // remains the cross-session 1x/return rule.
  const welcomeKey = mode.active && mode.lastActiveKey ? `return:${mode.lastActiveKey}` : null;
  const [welcomeClaim, setWelcomeClaim] = useState<{ key: string; celebrate: boolean } | null>(
    null,
  );
  if (welcomeKey && welcomeClaim?.key !== welcomeKey) {
    setWelcomeClaim({
      key: welcomeKey,
      celebrate: claimCelebrationOnce(returnWelcomeClaims, welcomeKey),
    });
  }
  const welcomeCelebrates = welcomeClaim?.celebrate ?? false;
  if (!mode.active || !mode.lastActiveKey) return null;
  if (overview.deviceState.returnAckKey === mode.lastActiveKey) return null;
  return (
    // Pilot C B welcome: entrance 240ms + sprout seal selection
    // 180ms, once per return (existing ack below), copy unchanged —
    // no guilt, no day count, never modal. Below day-close on
    // purpose: being welcomed back is not an achievement. Reduced
    // motion: fade + static sprout seal/text; low-end shortens the
    // entrance (essential) instead of erasing it.
    <Entrance essential animate={welcomeCelebrates} index={0}>
      <Card area={theme.areas.ai} decorativeIcon="sprout-outline">
        <FeedbackPulse
          signal={welcomeCelebrates ? "pop" : null}
          signalKey={mode.lastActiveKey}
          haptic={false}
          delayMs={CELEBRATION_SCALE.welcome.sealDelayMs}
        >
          <SectionHeader title={t("retention.returnTitle")} icon="sprout-outline" />
        </FeedbackPulse>
        <Text style={styles.body}>
          {t("retention.returnBody", {
            lessons: summary.lessonsCompletedTotal,
            questions: summary.questionsAnsweredTotal,
          })}
        </Text>
        {overview.plan ? (
          <Text style={styles.body}>
            {t("retention.returnPlan", {
              modules: overview.plan.modulesTotal,
              weeks: overview.plan.weeks,
              minutes: overview.plan.minutesPerDay,
            })}
          </Text>
        ) : null}
        {overview.budget.dueCards > 0 || overview.budget.dueWrong > 0 ? (
          <Text style={styles.body}>
            {t("retention.returnRedistributed", {
              cardsText: t("retention.returnCards", {
                count: overview.redistribution.todayCards,
              }),
              wrongText: t("retention.returnWrong", {
                count: overview.redistribution.todayWrong,
              }),
              daysText: t("retention.returnDays", {
                count: Math.max(1, overview.redistribution.daysToClear),
              }),
            })}
          </Text>
        ) : null}
        <AppButton
          label={t("retention.returnLightCta")}
          icon="play"
          variant="primary"
          onPress={() => onOpenSession("return-light")}
        />
        <AppButton
          label={t("retention.returnDismiss")}
          icon="check"
          variant="ghost"
          onPress={() =>
            void acknowledgeReturn(mode.lastActiveKey as string)
              .then(onChanged)
              .catch(() => undefined)
          }
        />
      </Card>
    </Entrance>
  );
}

/** Home: one compact retention card + return card when relevant. */
export function HomeRetentionCard({
  performance,
  onOpenSession,
}: {
  performance: PerformanceData;
  onOpenSession: (kind: RetentionSessionKind) => void;
}) {
  const { t } = useTranslation();
  const { overview, reload } = useOverview(performance);
  const styles = useLearningStyles();
  const returnModeState = performance.retentionSummary.returnMode;
  useEffect(() => {
    if (!returnModeState.active || !returnModeState.lastActiveKey || !overview?.examDateKey) {
      return;
    }
    void recalculateReturnPlan({
      lastActiveKey: returnModeState.lastActiveKey,
      titleFor: (subject, module) => t("refinement.reverseTaskTitle", { subject, module }),
      description: t("refinement.reverseTaskDescription"),
      weeklyReviewTitle: t("refinement2d.reverseWeeklyReview"),
    }).catch(() => undefined);
  }, [overview?.examDateKey, returnModeState.active, returnModeState.lastActiveKey, t]);
  return (
    <View style={styles.sections}>
      {overview ? (
        <ReturnCard
          performance={performance}
          overview={overview}
          onOpenSession={onOpenSession}
          onChanged={() => void reload()}
        />
      ) : null}
      <Card>
        <WeeklyHeadline
          performance={performance}
          overview={overview}
          onChanged={() => void reload()}
        />
        {overview && shouldOfferIfThenPlan(overview.settings) ? (
          <IfThenPlanSection
            settings={overview.settings}
            performance={performance}
            variant="offer"
            onChanged={() => void reload()}
          />
        ) : overview?.settings.ifThenPlanId ? (
          <IfThenPlanSection
            settings={overview.settings}
            performance={performance}
            variant="chosen"
            onChanged={() => void reload()}
          />
        ) : null}
        <MicroEntry overview={overview} onOpenSession={onOpenSession} />
        {overview ? <TimedOffers overview={overview} onOpenSession={onOpenSession} /> : null}
        {overview?.closing.isClosingMoment ? (
          <Text style={styles.caption}>
            {[
              t("retention.closingTitle"),
              t("retention.closingBody", {
                active: overview.closing.activeDays,
                target: overview.closing.targetDays,
              }),
            ].join(": ")}
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

/** Progresso: full retention section (load, closing, intention). */
export function RetentionProgressSection({
  performance,
  onOpenSession,
}: {
  performance: PerformanceData;
  onOpenSession: (kind: RetentionSessionKind) => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { overview, reload } = useOverview(performance);
  const [replanned, setReplanned] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!overview) return null;
  const { budget, closing } = overview;
  const loadKey =
    budget.level === 2
      ? "retention.loadBacklog"
      : budget.level === 1
        ? "retention.loadBusy"
        : "retention.loadCalm";
  const closingAcked = overview.deviceState.closingAckWeekKey === closing.weekStartKey;
  return (
    <View style={styles.sections}>
      <ReturnCard
        performance={performance}
        overview={overview}
        onOpenSession={onOpenSession}
        onChanged={() => void reload()}
      />
      <Card>
        <WeeklyHeadline
          performance={performance}
          overview={overview}
          onChanged={() => void reload()}
        />
        <IfThenPlanSection
          settings={overview.settings}
          performance={performance}
          variant="edit"
          onChanged={() => void reload()}
        />
        <Text style={styles.caption}>{t("retention.presenceSeparate")}</Text>
        <MicroEntry overview={overview} onOpenSession={onOpenSession} />
        <TimedOffers overview={overview} onOpenSession={onOpenSession} />
      </Card>
      <Card>
        <SectionHeader title={t("retention.loadTitle")} icon="layers-outline" />
        <Text style={styles.body}>
          {t(loadKey, { cards: budget.reviewCardCap, wrong: budget.reviewWrongCap })}
        </Text>
        <SectionHeader title={t("retention.closingTitle")} icon="calendar-check" />
        <Text style={styles.body}>
          {t("retention.closingBody", { active: closing.activeDays, target: closing.targetDays })}
        </Text>
        <Text style={styles.caption}>
          {t("retention.closingRest", {
            days: closing.suggestedRestWeekdays
              .map((day) => t(`retention.weekday${day}`))
              .join(", "),
          })}
        </Text>
        {replanned || closingAcked ? (
          <Notice tone="success" icon="check-circle" text={t("retention.closingDone")} />
        ) : (
          <AppButton
            label={t("retention.closingReplan")}
            icon="refresh"
            variant="primary"
            busy={busy}
            onPress={() => {
              setBusy(true);
              void replanWeek({
                suggestedRestWeekdays: closing.suggestedRestWeekdays,
                suggestedTargetDays: closing.suggestedTargetDays,
                titleFor: (subject, module) =>
                  t("refinement.reverseTaskTitle", { subject, module }),
                description: t("refinement.reverseTaskDescription"),
                weeklyReviewTitle: t("refinement2d.reverseWeeklyReview"),
              })
                .then(() => {
                  setReplanned(true);
                  return reload();
                })
                .catch(() => Alert.alert(t("refinement.errorGeneric")))
                .finally(() => setBusy(false));
            }}
          />
        )}
        <IntentionPresets
          performance={performance}
          overview={overview}
          onChanged={() => void reload()}
        />
      </Card>
    </View>
  );
}

/* Session runner ---------------------------------------------------------- */

export function RetentionSessionSection({
  kind,
  onQuit,
  onGoCatalog,
}: {
  kind: RetentionSessionKind;
  onQuit: () => void;
  onGoCatalog: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const [data, setData] = useState<RefinementData | null>(null);
  const [session, setSession] = useState<RetentionSession | null>(null);
  const [empty, setEmpty] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempts, setAttempts] = useState<Record<string, Attempt>>({});
  const [repaired, setRepaired] = useState<{
    count: number;
    trap: string | null;
  }>({ count: 0, trap: null });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const started = await startRetentionSession(kind);
      if (!alive) return;
      if (!started) {
        setEmpty(true);
        return;
      }
      setData(started.data);
      setSession(started.session);
      const ids = Object.values(started.session.attemptIds);
      if (ids.length > 0) {
        const loaded = await loadAttemptsByIds(ids).catch(() => ({}));
        if (alive) setAttempts(loaded);
      }
    })().catch(() => {
      if (alive) setLoadFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [kind, nonce]);

  const persist = useCallback((next: RetentionSession) => {
    setSession(next);
    saveRetentionSessionSoon(next);
  }, []);

  const finish = useCallback(async (current: RetentionSession) => {
    const completed: RetentionSession = {
      ...current,
      phase: "done",
      completedAt: current.completedAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setSession(completed);
    await saveRetentionSession(completed).catch(() => undefined);
    const recorded = await completeRetentionSession(completed).catch(() => completed);
    setSession(recorded);
  }, []);

  if (loadFailed) {
    return (
      <EmptyState
        icon="alert-circle-outline"
        title={t("refinement.errorGeneric")}
        body={t("practice.noProfileBody")}
        actionLabel={t("practice.modes.retry")}
        onAction={() => {
          setLoadFailed(false);
          setNonce((value) => value + 1);
        }}
      />
    );
  }
  if (empty) {
    return (
      <EmptyState
        icon="timer-outline"
        title={t("retention.sessionEmptyTitle")}
        body={t("retention.sessionEmptyBody")}
        actionLabel={t("refinement.nowEmptyCta")}
        onAction={onGoCatalog}
      />
    );
  }
  if (!data || !session) {
    return (
      <Card>
        <ActivityIndicator color={theme.colors.primary} size="small" />
        <Text style={[styles.body, { fontSize: typography.body }]}>{t("ui.loading")}</Text>
      </Card>
    );
  }

  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string | null) =>
    id ? (data.topics.find((topic) => topic.id === id)?.name ?? null) : null;

  if (session.phase === "done" || session.completedAt) {
    // Theory slice 8: peak-end closing on the real result.
    const questionTotal = session.questionIds.length;
    const questionCorrect = session.questionIds.filter(
      (id) => attempts[id]?.isCorrect === true,
    ).length;
    const cardTotal = session.cardQueueIds.length;
    return (
      <View style={styles.sections}>
        <HeroCard
          area={theme.areas.ai}
          icon="medal-outline"
          eyebrow={t(KIND_KEYS[session.kind])}
          title={t("retention.sessionDoneTitle")}
          subtitle={t("retention.sessionDoneBody")}
          ctaLabel={t("retention.sessionAgain")}
          onPress={() => {
            void saveRetentionSession(null)
              .catch(() => undefined)
              .finally(() => {
                setSession(null);
                setData(null);
                setAttempts({});
                setNonce((value) => value + 1);
              });
          }}
        />
        <PeakEndClosingCard
          closing={peakEndClosing({
            correct: questionTotal > 0 ? questionCorrect : cardTotal,
            total: questionTotal > 0 ? questionTotal : cardTotal,
            repairedCount: repaired.count,
            correctedTrap: repaired.trap,
          })}
          summaryText={
            questionTotal > 0
              ? t("honestMilestones.retentionSummary", {
                  cards: cardTotal,
                  correct: questionCorrect,
                  total: questionTotal,
                })
              : t("honestMilestones.retentionCardsOnly", { cards: cardTotal })
          }
          nextText={t("honestMilestones.nextTomorrow")}
          nextLabel={t("retention.sessionAgain")}
          onNext={() => {
            void saveRetentionSession(null)
              .catch(() => undefined)
              .finally(() => {
                setSession(null);
                setData(null);
                setAttempts({});
                setRepaired({ count: 0, trap: null });
                setNonce((value) => value + 1);
              });
          }}
        />
        <AppButton
          label={t("refinement.backHome")}
          icon="home-outline"
          variant="secondary"
          onPress={onQuit}
        />
      </View>
    );
  }

  const cards = session.cardQueueIds
    .map((id) => data.flashcards.find((card) => card.id === id))
    .filter((card): card is NonNullable<typeof card> => Boolean(card));
  const questions = session.questionIds
    .map((id) => data.questions.find((question) => question.id === id))
    .filter((question): question is NonNullable<typeof question> => Boolean(question));

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t(KIND_KEYS[session.kind])}
        icon="timer-outline"
        subtitle={
          session.moduleName
            ? t("retention.microModule", { module: session.moduleName })
            : undefined
        }
      />
      {session.kind === "exam-eve" ? (
        <Notice tone="primary" icon="information-outline" text={t("retention.examEveChecklist")} />
      ) : null}
      {session.phase === "cards" && cards.length > 0 ? (
        <FlashcardRunner
          key={session.id + session.cardQueueIds.join(",")}
          cards={cards}
          subjectName={subjectName}
          initialIndex={session.cardIndex}
          initialRevealed={session.cardRevealed}
          onProgress={(index, revealed, queueIds) =>
            persist({
              ...session,
              cardIndex: index,
              cardRevealed: revealed,
              cardQueueIds: queueIds,
              updatedAt: new Date().toISOString(),
            })
          }
          onFinish={() => {
            if (questions.length > 0) {
              persist({
                ...session,
                phase: "questions",
                updatedAt: new Date().toISOString(),
              });
            } else {
              void finish(session);
            }
          }}
          onQuit={onQuit}
        />
      ) : null}
      {session.phase === "questions" && questions.length > 0 ? (
        <QuestionRunner
          key={session.id + session.questionIds.join(",")}
          questions={questions}
          subjectName={subjectName}
          topicName={topicName}
          feedback="immediate"
          initial={{
            index: session.questionIndex,
            drafts: session.drafts as Record<string, AnswerDraft>,
            attempts,
          }}
          onProgress={(progress) => {
            setAttempts(progress.attempts);
            persist({
              ...session,
              questionIndex: progress.index,
              drafts: progress.drafts as Record<string, unknown>,
              attemptIds: progress.attemptIds,
              updatedAt: new Date().toISOString(),
            });
          }}
          onFinish={(finalAttempts, meta) => {
            setAttempts(finalAttempts);
            setRepaired({
              count: meta.repairedIds.length,
              trap: Object.values(meta.repairedTraps)[0] ?? null,
            });
            void finish(session);
          }}
          onQuit={onQuit}
        />
      ) : null}
      <AppButton
        label={t("retention.sessionPause")}
        icon="pause"
        variant="ghost"
        onPress={onQuit}
      />
    </View>
  );
}
