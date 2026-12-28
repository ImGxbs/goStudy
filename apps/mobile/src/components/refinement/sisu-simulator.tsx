/**
 * R2.1 SISU simulator: the student enters the course, the cutoff
 * score and the component weights (approved Q6 — user-entered
 * only, no scraping, no embedded dated table). Scores prefill from
 * the latest ENEM mock TRI estimate when one exists and stay
 * editable. The result explains every input it used.
 */
import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  deleteSisuSimulation,
  loadSisuSimulations,
  saveSisuSimulation,
} from "../../refinement/refinement2b-service";
import {
  sisuResult,
  ENEM_AREA_LABEL_KEYS,
  SISU_COMPONENTS,
  type EnemMockRecord,
  type SisuComponent,
  type SisuSimulation,
} from "../../refinement/refinement2b-logic";
import { usePreservedState } from "../../store/use-preserved-state";
import { useTheme } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { ListRow } from "../list-row";
import { Notice, useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { TextField } from "../text-field";

const CALC_ICON = "calculator-variant-outline" as const;
const BANK_ICON = "bank-outline" as const;
const DECIMAL_PAD = "decimal-pad" as const;

function parseNumber(raw: string): number | null {
  const value = Number(raw.replace(",", "."));
  return raw.trim() && Number.isFinite(value) ? value : null;
}

export function SisuSimulator({ latestMock }: { latestMock: EnemMockRecord | null }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const [saved, setSaved] = useState<SisuSimulation[]>([]);
  const [course, setCourse] = usePreservedState("sisu:course", "");
  const [institution, setInstitution] = usePreservedState("sisu:institution", "");
  const [cutoff, setCutoff] = usePreservedState("sisu:cutoff", "");
  const [scores, setScores] = usePreservedState<Record<SisuComponent, string>>("sisu:scores", {
    linguagens: "",
    "ciencias-humanas": "",
    "ciencias-natureza": "",
    matematica: "",
    essay: "",
  });
  const [weights, setWeights] = usePreservedState<Record<SisuComponent, string>>("sisu:weights", {
    linguagens: "1",
    "ciencias-humanas": "1",
    "ciencias-natureza": "1",
    matematica: "1",
    essay: "1",
  });
  const [prefilled, setPrefilled] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setSaved(await loadSisuSimulations().catch(() => []));
  }, []);
  useEffect(() => {
    reload().catch(() => undefined);
  }, [reload]);

  // Prefill scores from the latest mock estimate (editable inputs).
  useEffect(() => {
    if (prefilled || !latestMock?.result) return;
    const result = latestMock.result;
    setScores((current) => {
      if (Object.values(current).some((value) => value.trim())) return current;
      const next = { ...current };
      for (const area of result.areas) {
        if (area.estimate !== null) next[area.area] = String(area.estimate);
      }
      if (result.essayScore !== null) next.essay = String(result.essayScore);
      return next;
    });
    setPrefilled(true);
  }, [latestMock, prefilled, setScores]);

  const componentLabel = (component: SisuComponent) =>
    component === "essay" ? t("refinement2b.sisuEssay") : t(ENEM_AREA_LABEL_KEYS[component]);

  const draft = () => {
    const cutoffValue = parseNumber(cutoff);
    const parsedScores = {} as Record<SisuComponent, number>;
    const parsedWeights = {} as Record<SisuComponent, number>;
    for (const component of SISU_COMPONENTS) {
      const score = parseNumber(scores[component]);
      const weight = parseNumber(weights[component]);
      if (score === null || weight === null) return null;
      parsedScores[component] = score;
      parsedWeights[component] = weight;
    }
    if (cutoffValue === null || !course.trim()) return null;
    return {
      courseName: course.trim(),
      institutionName: institution.trim(),
      cutoffScore: cutoffValue,
      weights: parsedWeights,
      scores: parsedScores,
    };
  };

  const currentDraft = draft();
  const currentResult = currentDraft ? sisuResult(currentDraft) : null;

  const simulate = async () => {
    if (!currentDraft || !currentResult) {
      Alert.alert(t("refinement2b.sisuInvalid"));
      return;
    }
    setBusy(true);
    try {
      setSaved(await saveSisuSimulation(currentDraft));
    } catch {
      Alert.alert(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const resultView = (simulation: Omit<SisuSimulation, "id" | "createdAt">) => {
    const result = sisuResult(simulation);
    if (!result) return null;
    const gapAbs = Math.abs(result.gap);
    return (
      <View style={styles.actions}>
        <View style={styles.rowActions}>
          <Chip
            label={t("refinement2b.sisuAverage", { average: result.weightedAverage })}
            icon={CALC_ICON}
            tone="primary"
          />
          <Chip
            label={
              result.status === "above"
                ? t("refinement2b.sisuAbove", { gap: gapAbs })
                : result.status === "close"
                  ? t("refinement2b.sisuClose", { gap: gapAbs })
                  : t("refinement2b.sisuBelow", { gap: gapAbs })
            }
            icon={result.status === "above" ? "check-circle" : "alert-circle-outline"}
            tone={
              result.status === "above"
                ? "success"
                : result.status === "close"
                  ? "warning"
                  : "error"
            }
          />
        </View>
        {result.contributions.map((contribution) => (
          <Text key={contribution.component} style={styles.caption}>
            {t("refinement2b.sisuContribution", {
              component: componentLabel(contribution.component),
              score: contribution.score,
              weight: contribution.weight,
              points: contribution.points,
            })}
          </Text>
        ))}
        <Notice tone="primary" icon="information-outline" text={t("refinement2b.sisuExplain")} />
      </View>
    );
  };

  return (
    <View style={styles.sections}>
      <Card area={theme.areas.planning}>
        <SectionHeader
          title={t("refinement2b.sisuTitle")}
          icon="school-outline"
          subtitle={t("refinement2b.sisuSubtitle")}
        />
        {prefilled && latestMock?.result ? (
          <Notice
            tone="success"
            icon="check-circle"
            text={t("refinement2b.sisuPrefill")}
            origin="static"
          />
        ) : null}
        <TextField
          label={t("refinement2b.sisuCourse")}
          placeholder={t("refinement2b.sisuCoursePlaceholder")}
          value={course}
          onChangeText={setCourse}
          icon="school-outline"
        />
        <TextField
          label={t("refinement2b.sisuInstitution")}
          value={institution}
          onChangeText={setInstitution}
          icon={BANK_ICON}
        />
        <TextField
          label={t("refinement2b.sisuCutoff")}
          helper={t("refinement2b.sisuCutoffHint")}
          value={cutoff}
          onChangeText={setCutoff}
          keyboardType={DECIMAL_PAD}
          icon="target"
        />
        {SISU_COMPONENTS.map((component) => (
          <View key={component} style={styles.gridRow}>
            <View style={styles.gridItem}>
              <TextField
                label={t("refinement2b.sisuScore", { component: componentLabel(component) })}
                value={scores[component]}
                onChangeText={(value) => setScores({ ...scores, [component]: value })}
                keyboardType={DECIMAL_PAD}
              />
            </View>
            <View style={styles.gridItem}>
              <TextField
                label={t("refinement2b.sisuWeight", { component: componentLabel(component) })}
                value={weights[component]}
                onChangeText={(value) => setWeights({ ...weights, [component]: value })}
                keyboardType={DECIMAL_PAD}
              />
            </View>
          </View>
        ))}
        {currentDraft && currentResult ? resultView(currentDraft) : null}
        <AppButton
          label={t("refinement2b.sisuSimulate")}
          icon={CALC_ICON}
          variant="primary"
          busy={busy}
          disabled={!currentDraft || !currentResult}
          onPress={() => void simulate()}
        />
      </Card>

      {saved.length > 0 ? (
        <Card>
          <SectionHeader title={t("refinement2b.sisuSavedTitle")} icon="history" />
          {saved.map((simulation) => {
            const result = sisuResult(simulation);
            return (
              <View key={simulation.id} style={styles.subCard}>
                <ListRow
                  icon="school-outline"
                  label={
                    simulation.institutionName
                      ? `${simulation.courseName} · ${simulation.institutionName}`
                      : simulation.courseName
                  }
                  subtitle={
                    result
                      ? t("refinement2b.sisuAverage", { average: result.weightedAverage })
                      : undefined
                  }
                />
                {resultView(simulation)}
                <AppButton
                  label={t("refinement2b.sisuDelete")}
                  icon="trash-can-outline"
                  variant="ghost"
                  onPress={() =>
                    void deleteSisuSimulation(simulation.id)
                      .then(setSaved)
                      .catch(() => undefined)
                  }
                />
              </View>
            );
          })}
        </Card>
      ) : null}
    </View>
  );
}
