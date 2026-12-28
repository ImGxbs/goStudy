/**
 * R1.6 Goal + cutoff score and R1.7 reverse schedule, in Progresso:
 * the user sets target/cutoff/exam date (the only manual inputs),
 * the app estimates the current level as a range with confidence,
 * shows gap + countdown, and generates/replans the backwards plan
 * as editable agenda tasks + a weekly goal. Behind-plan copy is a
 * suggestion, never guilt.
 */
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { goalPresetForTrack, institutionForTrack } from "../../catalog/vestibulinho-logic";
import { isValidDateKey } from "../../services/planning-logic";
import type { StudyGoal } from "../../refinement/refinement-logic";
import {
  generateReverseSchedule,
  loadRefinementData,
  saveStudyGoal,
  type RefinementData,
} from "../../refinement/refinement-service";
import { CapacityPlanCard } from "../product/slice7-cards";
import { useTheme } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { HeroCard } from "../hero-card";
import { Notice, useLearningStyles } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { InlineLoading } from "../skeleton";
import { TextField } from "../text-field";

export function ExamGoalSection() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const [data, setData] = useState<RefinementData | null>(null);
  const [editing, setEditing] = useState(false);
  const [targetName, setTargetName] = useState("");
  const [examName, setExamName] = useState("");
  const [cutoff, setCutoff] = useState("");
  const [maxScore, setMaxScore] = useState("1000");
  const [examDate, setExamDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const reload = useCallback(async () => {
    const loaded = await loadRefinementData();
    setData(loaded);
    setLoadFailed(loaded === null);
    if (loaded?.goal) {
      setTargetName(loaded.goal.targetName);
      setExamName(loaded.goal.examName);
      setCutoff(String(loaded.goal.cutoffScore));
      setMaxScore(String(loaded.goal.maxScore));
      setExamDate(loaded.goal.examDateKey);
    }
    return loaded;
  }, []);
  useEffect(() => {
    reload().catch(() => setLoadFailed(true));
  }, [reload]);

  if (!data) {
    // No profile / load error must not spin forever.
    return loadFailed ? (
      <EmptyState
        icon="alert-circle-outline"
        title={t("refinement.errorGeneric")}
        body={t("practice.noProfileBody")}
        actionLabel={t("practice.modes.retry")}
        onAction={() => void reload().catch(() => setLoadFailed(true))}
      />
    ) : (
      <Card>
        <InlineLoading label={t("ui.loading")} />
      </Card>
    );
  }

  const { goal, estimate, reversePlan, reverseMeta, reverseBehind, latestEnemMock } = data;
  // Slice 8: vestibulinho goal preset (format max score; cutoff
  // and date stay the student's — they vary by course/unit/year).
  const vestibulinhoPreset = goalPresetForTrack(data.goalTrackId);
  const vestibulinhoInstitution = institutionForTrack(data.goalTrackId);
  const parseNumber = (raw: string) => {
    const value = Number(raw.replace(",", "."));
    return Number.isFinite(value) && value > 0 ? value : null;
  };

  const save = async () => {
    const cutoffValue = parseNumber(cutoff);
    const maxValue = parseNumber(maxScore);
    if (
      !targetName.trim() ||
      cutoffValue === null ||
      maxValue === null ||
      cutoffValue > maxValue ||
      !isValidDateKey(examDate.trim())
    ) {
      Alert.alert(t("refinement.goalInvalid"));
      return;
    }
    setBusy(true);
    try {
      const next: StudyGoal = {
        targetName: targetName.trim(),
        examName: examName.trim(),
        cutoffScore: cutoffValue,
        maxScore: maxValue,
        examDateKey: examDate.trim(),
        updatedAt: new Date().toISOString(),
      };
      await saveStudyGoal(next);
      setEditing(false);
      await reload();
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await generateReverseSchedule({
        titleFor: (subject, module) => t("refinement.reverseTaskTitle", { subject, module }),
        description: t("refinement.reverseTaskDescription"),
        weeklyReviewTitle: t("refinement2d.reverseWeeklyReview"),
      });
      if (result) {
        setMessage(t("refinement.reverseGenerated", { count: result.tasksCreated }));
      }
      await reload();
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const daysLabel = estimate
    ? estimate.daysRemaining > 0
      ? t("refinement.goalDays", { count: estimate.daysRemaining })
      : estimate.daysRemaining === 0
        ? t("refinement.goalToday")
        : t("refinement.goalPast")
    : null;
  const confidenceLabel = estimate
    ? estimate.confidence === "high"
      ? t("refinement.goalConfidenceHigh")
      : estimate.confidence === "medium"
        ? t("refinement.goalConfidenceMedium")
        : estimate.confidence === "low"
          ? t("refinement.goalConfidenceLow")
          : null
    : null;

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("refinement.goalTitle")}
        icon="target"
        subtitle={t("refinement.goalSubtitle")}
      />

      {goal && estimate ? (
        <>
          <HeroCard
            area={theme.areas.ai}
            icon="target"
            eyebrow={goal.examName || t("refinement.goalTitle")}
            title={t("refinement.goalCardTitle", {
              target: goal.targetName,
              cutoff: goal.cutoffScore,
            })}
            subtitle={
              estimate.estimate !== null
                ? t("refinement.goalCardSubtitle", {
                    days: Math.max(0, estimate.daysRemaining),
                    estimate: estimate.estimate,
                  })
                : t("refinement.goalNoEstimate")
            }
            badgeLabel={daysLabel ?? undefined}
            badgeIcon="calendar"
          />
          <Card>
            {estimate.estimate !== null ? (
              <>
                <Text style={styles.heading}>
                  {t("refinement.goalEstimateValue", {
                    label: t("refinement.goalEstimate"),
                    value: estimate.estimate,
                  })}
                </Text>
                <ProgressBar
                  value={estimate.estimate / goal.maxScore}
                  accessibilityLabel={t("refinement.goalEstimateValue", {
                    label: t("refinement.goalEstimate"),
                    value: estimate.estimate,
                  })}
                  color={theme.colors.success}
                />
                <View style={styles.rowActions}>
                  <Chip
                    label={t("refinement.goalEstimateRange", {
                      low: estimate.low ?? estimate.estimate,
                      high: estimate.high ?? estimate.estimate,
                    })}
                    icon="chart-line"
                    tone="primary"
                  />
                  {confidenceLabel ? (
                    <Chip label={confidenceLabel} icon="information-outline" />
                  ) : null}
                  {estimate.gap !== null && estimate.gap > 0 ? (
                    <Chip
                      label={t("refinement.goalGap", { gap: estimate.gap })}
                      icon="trending-up"
                      tone="warning"
                    />
                  ) : estimate.gap !== null ? (
                    <Chip
                      label={t("refinement.goalAbove", { gap: Math.abs(estimate.gap) })}
                      icon="check-circle"
                      tone="success"
                    />
                  ) : null}
                  {daysLabel ? <Chip label={daysLabel} icon="calendar" /> : null}
                </View>
              </>
            ) : (
              <Notice
                tone="primary"
                icon="information-outline"
                text={t("refinement.goalNoEstimate")}
              />
            )}
            <Text style={styles.caption}>{t("refinement.goalEstimateNote")}</Text>
            {estimate.difficultyAdjusted ? (
              <Text style={styles.caption}>{t("learningScience.estimateAdjusted")}</Text>
            ) : null}
            {reversePlan ? (
              <Text style={styles.caption}>{t("learningScience.incidenceNote")}</Text>
            ) : null}
            {/* R2.1: ENEM mock TRI estimate as a goal input. */}
            {latestEnemMock?.result?.overall != null ? (
              <Notice
                origin="static"
                tone="success"
                icon="school-outline"
                text={t("refinement2b.enemGoalMock", {
                  estimate: latestEnemMock.result.overallWithEssay ?? latestEnemMock.result.overall,
                  low: latestEnemMock.result.overallLow ?? latestEnemMock.result.overall,
                  high: latestEnemMock.result.overallHigh ?? latestEnemMock.result.overall,
                })}
              />
            ) : null}
            <AppButton
              label={t("refinement2b.enemTitle")}
              icon="school-outline"
              variant="tonal"
              onPress={() =>
                router.navigate({ pathname: "/practice", params: { section: "enem" } })
              }
            />
          </Card>
        </>
      ) : (
        <Notice tone="primary" icon="target" text={t("refinement.goalEmpty")} />
      )}

      {editing || !goal ? (
        <Card>
          <View style={styles.actions}>
            {vestibulinhoPreset && vestibulinhoInstitution ? (
              <>
                <SectionHeader
                  title={t("vestibulinho.goalPresetTitle")}
                  icon="school-outline"
                  subtitle={t("vestibulinho.goalPresetBody", {
                    maxScore: vestibulinhoPreset.maxScore,
                  })}
                />
                <AppButton
                  label={t("vestibulinho.goalPresetApply", {
                    institution: vestibulinhoInstitution.shortName,
                  })}
                  icon="target"
                  variant="tonal"
                  onPress={() => {
                    setTargetName(vestibulinhoPreset.targetName);
                    setExamName(vestibulinhoPreset.examName);
                    setMaxScore(String(vestibulinhoPreset.maxScore));
                  }}
                />
              </>
            ) : null}
            <TextField
              label={t("refinement.goalTarget")}
              value={targetName}
              onChangeText={setTargetName}
              placeholder={t("refinement.goalTargetPlaceholder")}
              icon="target"
            />
            <TextField
              label={t("refinement.goalExam")}
              value={examName}
              onChangeText={setExamName}
              placeholder={t("refinement.goalExamPlaceholder")}
              icon="clipboard-text-outline"
            />
            {/* flex-end: at font scale 1.3 one label wraps to two
                lines; inputs must still align. */}
            <View style={[styles.gridRow, { alignItems: "flex-end" }]}>
              <View style={styles.gridItem}>
                <TextField
                  label={t("refinement.goalCutoff")}
                  value={cutoff}
                  onChangeText={setCutoff}
                  keyboardType="numeric"
                  icon="trending-up"
                />
              </View>
              <View style={styles.gridItem}>
                <TextField
                  label={t("refinement.goalMax")}
                  value={maxScore}
                  onChangeText={setMaxScore}
                  keyboardType="numeric"
                  icon="chart-line"
                />
              </View>
            </View>
            <TextField
              label={t("refinement.goalDate")}
              value={examDate}
              onChangeText={setExamDate}
              placeholder={data.todayKey}
              icon="calendar"
              autoCapitalize="none"
            />
            <AppButton
              label={t("refinement.goalSave")}
              icon="check"
              variant="primary"
              busy={busy}
              onPress={() => void save()}
            />
            {goal ? (
              <AppButton
                label={t("refinement.goalRemove")}
                icon="trash-can-outline"
                variant="danger"
                busy={busy}
                onPress={() => {
                  setBusy(true);
                  void saveStudyGoal(null)
                    .then(async () => {
                      setEditing(false);
                      await reload();
                    })
                    .catch(() => Alert.alert(t("refinement.errorGeneric")))
                    .finally(() => setBusy(false));
                }}
              />
            ) : null}
          </View>
        </Card>
      ) : (
        <AppButton
          label={t("refinement.goalEdit")}
          icon="pencil"
          variant="tonal"
          onPress={() => setEditing(true)}
        />
      )}

      {goal && reversePlan && reversePlan.modulesTotal > 0 ? (
        <CapacityPlanCard
          modulesTotal={reversePlan.modulesTotal}
          studyDays={reversePlan.studyDays}
        />
      ) : null}

      {goal && reversePlan ? (
        <Card>
          <SectionHeader
            title={t("refinement.reverseTitle")}
            icon="calendar-month-outline"
            subtitle={t("refinement.reverseSubtitle")}
          />
          {reversePlan.modulesTotal === 0 ? (
            <Notice
              tone="success"
              icon="check-circle"
              text={t("refinement.reverseNoModules")}
              origin="static"
            />
          ) : (
            <>
              <Text style={styles.body}>
                {t("refinement.reverseSummary", {
                  modules: reversePlan.modulesTotal,
                  weeks: reversePlan.weeks,
                  minutes: reversePlan.minutesPerDay,
                })}
              </Text>
              {reversePlan.reserveDays > 0 ? (
                <Text style={styles.caption}>
                  {t("refinement.reverseReserve", { count: reversePlan.reserveDays })}
                </Text>
              ) : null}
              {reversePlan.warning === "tight" ? (
                <Notice
                  origin="static"
                  tone="warning"
                  icon="alert-circle-outline"
                  text={t("refinement.reverseTight")}
                />
              ) : null}
              {reversePlan.warning === "unrealistic" ? (
                <Notice
                  origin="static"
                  tone="error"
                  icon="alert-circle"
                  text={t("refinement.reverseUnrealistic")}
                />
              ) : null}
              {reversePlan.warning === "past" ? (
                <Notice
                  origin="static"
                  tone="warning"
                  icon="calendar-alert-outline"
                  text={t("refinement.reversePast")}
                />
              ) : null}
              {reverseMeta && reverseMeta.examDateKey !== goal.examDateKey ? (
                <Notice
                  origin="static"
                  tone="warning"
                  icon="calendar-alert-outline"
                  text={t("refinement.reverseStale")}
                />
              ) : null}
              {reverseBehind > 0 ? (
                <Notice
                  tone="primary"
                  icon="refresh"
                  text={t("refinement.reverseBehind", { count: reverseBehind })}
                />
              ) : null}
              {message ? <Notice tone="success" icon="check-circle" text={message} /> : null}
              <AppButton
                label={
                  reverseMeta ? t("refinement.reverseRegenerate") : t("refinement.reverseGenerate")
                }
                icon="calendar-check"
                variant="primary"
                busy={busy}
                disabled={reversePlan.warning !== "none" && reversePlan.assignments.length === 0}
                onPress={() => void generate()}
              />
            </>
          )}
        </Card>
      ) : null}
    </View>
  );
}
