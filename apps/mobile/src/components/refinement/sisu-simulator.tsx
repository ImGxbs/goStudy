/**
 * SISU simulator (ENEM/SISU A): the student enters the course,
 * the cutoff score and the component weights (approved Q6 —
 * user-entered only, no scraping, no embedded dated table). The
 * form no longer sits open on the home scroll: it lives in the
 * GlassSheet "Ajustar", while the gap stays visible on the tile
 * and the fixed bar without retyping (draft preserved in the
 * session, latest saved simulation seeding a fresh draft).
 * Scores prefill from the latest ENEM mock estimate when one
 * exists, stay editable, and the sheet says so.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  deleteSisuSimulation,
  loadSisuSimulations,
  saveSisuSimulation,
} from "../../refinement/refinement2b-service";
import {
  ENEM_AREA_LABEL_KEYS,
  SISU_COMPONENTS,
  sisuResult,
  type EnemMockRecord,
  type SisuComponent,
  type SisuSimulation,
} from "../../refinement/refinement2b-logic";
import {
  DEFAULT_SISU_WEIGHTS,
  EMPTY_SISU_SCORES,
  prefillSisuScores,
  seedSisuDraft,
  sisuDisplay,
  type SisuDisplay,
  type SisuDraftSimulation,
  type SisuScoreFields,
} from "../../refinement/enem-sisu-a-logic";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { GlassSheet } from "../glass-sheet";
import { ListRow } from "../list-row";
import { Notice, useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { TextField } from "../text-field";

const CALC_ICON = "calculator-variant-outline" as const;
const BANK_ICON = "bank-outline" as const;
const DECIMAL_PAD = "decimal-pad" as const;
const COURSE_FIELD_TEST_ID = "sisu-course-field";
const CUTOFF_FIELD_TEST_ID = "sisu-cutoff-field";

function parseNumber(raw: string): number | null {
  const value = Number(raw.replace(",", "."));
  return raw.trim() && Number.isFinite(value) ? value : null;
}

/** Score/gap formatting: 651, 17, 651,5 — never 651.0. */
export function formatSisuNumber(value: number, locale: string): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 1 });
}

export interface SisuDraftState {
  course: string;
  setCourse: (value: string) => void;
  institution: string;
  setInstitution: (value: string) => void;
  cutoff: string;
  setCutoff: (value: string) => void;
  scores: SisuScoreFields;
  setScore: (component: SisuComponent, value: string) => void;
  weights: SisuScoreFields;
  setWeight: (component: SisuComponent, value: string) => void;
  saved: SisuSimulation[];
  /** Gap state for tile/bar: draft > saved > incomplete > none. */
  display: SisuDisplay;
  /** Weights in force (entered/saved), for the leverage area. */
  weightsInForce: Partial<Record<SisuComponent, number>> | null;
  prefilled: boolean;
  busy: boolean;
  invalid: boolean;
  save: () => Promise<boolean>;
  remove: (id: string) => Promise<void>;
}

export function useSisuDraft(latestMock: EnemMockRecord | null): SisuDraftState {
  const [saved, setSaved] = useState<SisuSimulation[]>([]);
  const [course, setCourse] = usePreservedState("sisu:course", "");
  const [institution, setInstitution] = usePreservedState("sisu:institution", "");
  const [cutoff, setCutoff] = usePreservedState("sisu:cutoff", "");
  const [scores, setScores] = usePreservedState<SisuScoreFields>("sisu:scores", {
    ...EMPTY_SISU_SCORES,
  });
  const [weights, setWeights] = usePreservedState<SisuScoreFields>("sisu:weights", {
    ...DEFAULT_SISU_WEIGHTS,
  });
  const [prefilled, setPrefilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const seededRef = useRef(false);

  const reload = useCallback(async () => {
    setSaved(await loadSisuSimulations().catch(() => []));
  }, []);
  useEffect(() => {
    reload().catch(() => undefined);
  }, [reload]);

  // Prefill scores from the latest mock estimate (editable, and
  // only into an empty set — typed values are never overwritten).
  useEffect(() => {
    if (prefilled || !latestMock?.result) return;
    const next = prefillSisuScores(scores, latestMock);
    if (next.prefilled) {
      setScores(next.scores);
      setPrefilled(true);
    }
  }, [latestMock, prefilled, scores, setScores]);

  // Seed an untouched draft from the latest saved simulation so
  // the gap (and Ajustar) survive an app restart without
  // retyping. Runs once, after saved simulations land.
  useEffect(() => {
    if (seededRef.current || saved.length === 0) return;
    seededRef.current = true;
    const seeded = seedSisuDraft(
      { course, institution, cutoff, scores, weights },
      saved,
      prefilled,
    );
    if (!seeded) return;
    setCourse(seeded.course);
    setInstitution(seeded.institution);
    setCutoff(seeded.cutoff);
    setScores(seeded.scores);
    setWeights(seeded.weights);
    // Seeded values are the saved simulation, not the mock
    // prefill — the sheet must not claim otherwise.
    setPrefilled(false);
  }, [
    saved,
    course,
    institution,
    cutoff,
    scores,
    weights,
    prefilled,
    setCourse,
    setInstitution,
    setCutoff,
    setScores,
    setWeights,
  ]);

  const draftSimulation = useMemo<SisuDraftSimulation | null>(() => {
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
  }, [course, institution, cutoff, scores, weights]);

  const display = useMemo(
    () => sisuDisplay(draftSimulation, course, saved),
    [draftSimulation, course, saved],
  );

  const save = useCallback(async (): Promise<boolean> => {
    if (!draftSimulation || display.kind !== "ready" || display.source !== "draft") {
      // Inline Notice in the sheet, never a generic Alert.
      setInvalid(true);
      return false;
    }
    setBusy(true);
    try {
      setSaved(await saveSisuSimulation(draftSimulation));
      setInvalid(false);
      return true;
    } catch {
      setInvalid(true);
      return false;
    } finally {
      setBusy(false);
    }
  }, [draftSimulation, display]);

  const remove = useCallback(
    async (id: string) => {
      setSaved(await deleteSisuSimulation(id).catch(() => saved));
    },
    [saved],
  );

  return {
    course,
    setCourse,
    institution,
    setInstitution,
    cutoff,
    setCutoff,
    scores,
    setScore: (component, value) => setScores({ ...scores, [component]: value }),
    weights,
    setWeight: (component, value) => setWeights({ ...weights, [component]: value }),
    saved,
    display,
    weightsInForce: display.kind === "ready" ? display.simulation.weights : null,
    prefilled,
    busy,
    invalid,
    save,
    remove,
  };
}

/**
 * GlassSheet "Ajustar": the whole SISU form (course, institution,
 * cutoff, 5 scores × 5 weights), the live gap with contributions
 * and the saved simulations — off the home scroll, one tap from
 * the SISU tile or the fixed bar.
 */
export function SisuAdjustSheet({
  visible,
  onClose,
  state,
  latestMock,
}: {
  visible: boolean;
  onClose: () => void;
  state: SisuDraftState;
  latestMock: EnemMockRecord | null;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((entry) => entry.locale);
  const scrollOffsetRef = useRef(0);
  const { display } = state;

  const componentLabel = (component: SisuComponent) =>
    component === "essay" ? t("refinement2b.sisuEssay") : t(ENEM_AREA_LABEL_KEYS[component]);

  const gapTitle =
    display.kind === "ready"
      ? display.result.gap >= 0
        ? t("enemSisuUi.gapAboveTitle", {
            gap: formatSisuNumber(Math.abs(display.result.gap), locale),
          })
        : t("enemSisuUi.gapBelowTitle", {
            gap: formatSisuNumber(Math.abs(display.result.gap), locale),
          })
      : null;

  return (
    <GlassSheet
      visible={visible}
      onClose={onClose}
      closeLabel={t("ui.close")}
      scrollOffsetRef={scrollOffsetRef}
    >
      <ScrollView
        onScroll={(event) => {
          scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        contentContainerStyle={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 2 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.heading,
              fontWeight: "800",
            }}
          >
            {t("enemSisuUi.adjustTitle")}
          </Text>
          <Text style={styles.caption}>{t("enemSisuUi.adjustBody")}</Text>
        </View>

        {display.kind === "ready" && gapTitle ? (
          <View style={{ gap: 2 }} accessibilityLiveRegion="polite">
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {gapTitle}
            </Text>
            <Text style={styles.caption}>
              {t("enemSisuUi.averageCutoffLine", {
                average: formatSisuNumber(display.result.weightedAverage, locale),
                cutoff: formatSisuNumber(display.simulation.cutoffScore, locale),
              })}
            </Text>
          </View>
        ) : null}

        {state.prefilled && latestMock?.result ? (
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
          value={state.course}
          onChangeText={state.setCourse}
          icon="school-outline"
          testID={COURSE_FIELD_TEST_ID}
        />
        <TextField
          label={t("refinement2b.sisuInstitution")}
          value={state.institution}
          onChangeText={state.setInstitution}
          icon={BANK_ICON}
        />
        <TextField
          label={t("refinement2b.sisuCutoff")}
          helper={t("refinement2b.sisuCutoffHint")}
          value={state.cutoff}
          onChangeText={state.setCutoff}
          keyboardType={DECIMAL_PAD}
          icon="target"
          testID={CUTOFF_FIELD_TEST_ID}
        />
        {SISU_COMPONENTS.map((component) => (
          <View key={component} style={styles.gridRow}>
            <View style={styles.gridItem}>
              <TextField
                label={t("refinement2b.sisuScore", { component: componentLabel(component) })}
                value={state.scores[component]}
                onChangeText={(value) => state.setScore(component, value)}
                keyboardType={DECIMAL_PAD}
              />
            </View>
            <View style={styles.gridItem}>
              <TextField
                label={t("refinement2b.sisuWeight", { component: componentLabel(component) })}
                value={state.weights[component]}
                onChangeText={(value) => state.setWeight(component, value)}
                keyboardType={DECIMAL_PAD}
              />
            </View>
          </View>
        ))}

        {display.kind === "ready" ? (
          <View style={styles.actions}>
            {display.result.contributions.map((contribution) => (
              <Text key={contribution.component} style={styles.caption}>
                {t("refinement2b.sisuContribution", {
                  component: componentLabel(contribution.component),
                  score: formatSisuNumber(contribution.score, locale),
                  weight: formatSisuNumber(contribution.weight, locale),
                  points: formatSisuNumber(contribution.points, locale),
                })}
              </Text>
            ))}
            <Notice
              tone="primary"
              icon="information-outline"
              text={t("refinement2b.sisuExplain")}
            />
          </View>
        ) : null}

        {state.invalid ? (
          <Notice tone="error" icon="alert-circle" text={t("refinement2b.sisuInvalid")} />
        ) : null}

        <AppButton
          label={t("refinement2b.sisuSimulate")}
          icon={CALC_ICON}
          variant="primary"
          busy={state.busy}
          onPress={() => void state.save()}
        />

        {state.saved.length > 0 ? (
          <View style={{ gap: theme.spacing.sm }}>
            <SectionHeader title={t("refinement2b.sisuSavedTitle")} icon="history" />
            {state.saved.map((simulation) => (
              <View key={simulation.id} style={styles.subCard}>
                <ListRow
                  icon="school-outline"
                  label={
                    simulation.institutionName
                      ? `${simulation.courseName} · ${simulation.institutionName}`
                      : simulation.courseName
                  }
                  subtitle={
                    sisuResult(simulation)
                      ? t("enemSisuUi.averageCutoffLine", {
                          average: formatSisuNumber(
                            sisuResult(simulation)!.weightedAverage,
                            locale,
                          ),
                          cutoff: formatSisuNumber(simulation.cutoffScore, locale),
                        })
                      : undefined
                  }
                />
                <AppButton
                  label={t("refinement2b.sisuDelete")}
                  icon="trash-can-outline"
                  variant="ghost"
                  onPress={() => void state.remove(simulation.id)}
                />
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </GlassSheet>
  );
}
