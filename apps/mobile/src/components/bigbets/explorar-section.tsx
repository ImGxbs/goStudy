/**
 * Explorar A+B+C (Gabriel, 2026-12-28) — replaces the 0.1
 * ManipulativesSection form (giant chips, steppers, dotted graph
 * below the fold) with one flow in three beats:
 *  1. Escolha (B): experiment grid, last used preselected,
 *     summary bar pinned above the island with Abrir armed.
 *  2. Mexa (A): lab with hero graph (continuous curve, equation
 *     on it, roots/vertex marked), "O que mudou?" in words and
 *     a/b/c sliders instead of steppers. Fractions same mould.
 *  3. Foco (C): the same lab expanded in a GlassSheet covering
 *     the island, readings as chips over the graph, controls
 *     inside, Recomeçar + Praticar 5 (normal fixation flow).
 * Same math as before (slice9-logic). Glass only on the sheet
 * and the pinned bar; graph/cards neutral. Island untouched
 * outside focus.
 */
import { useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PanResponder, Pressable, StyleSheet, View } from "react-native";

import {
  compareFractions,
  describeFunction,
  fractionModel,
  sampleFunction,
  type FunctionKind,
  type FunctionParams,
} from "../../bigbets/slice9-logic";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AccordionChevron, AccordionReveal } from "../accordion";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { GlassSheet } from "../glass-sheet";
import { Icon } from "../icon";
import { Notice } from "../learning/shared";
import { SafeLinearGradient as LinearGradient } from "../safe-linear-gradient";
import { Segmented } from "../segmented";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  CHALLENGES,
  EXPERIMENTS,
  formatEquation,
  formatReading,
  graphReadings,
  recalledExperiment,
  rememberExperiment,
  sliderRatio,
  sliderValueFromX,
  type ExperimentId,
} from "./explorar-logic";

const MINUS = "−";
const COLON = ": ";
const tableRowLabel = (x: number, y: number) => "x = " + x + " → y = " + y;
const PLUS = "+";
const EXPERIMENT_TEST_ID: Record<ExperimentId, string> = {
  quadratic: "explorar-experiment-quadratic",
  linear: "explorar-experiment-linear",
  sine: "explorar-experiment-sine",
  fractions: "explorar-experiment-fractions",
};
const FOCUS_ICON = "fullscreen" as const;
const ADJUSTABLE = "adjustable" as const;

const DEFAULT_PARAMS: Record<FunctionKind, FunctionParams> = {
  quadratic: { a: 1, b: 0, c: -4 },
  linear: { a: 1, b: -1, c: 0 },
  sine: { a: 2, b: 1, c: 0 },
};

function kindOf(experiment: ExperimentId): FunctionKind {
  return experiment === "fractions" ? "quadratic" : experiment;
}

/** Continuous curve: rotated segment views between sampled points. */
function Curve({
  kind,
  params,
  height,
  color,
  axisColor,
  markers,
}: {
  kind: FunctionKind;
  params: FunctionParams;
  height: number;
  color: string;
  axisColor: string;
  markers?: { px: number; py: number; label: string }[] | undefined;
}) {
  const [width, setWidth] = useState(0);
  const sampled = useMemo(
    () => sampleFunction(kind, params, { min: -5, max: 5 }, 41),
    [kind, params],
  );
  const yZero = 1 - (0 - sampled.yMin) / (sampled.yMax - sampled.yMin);
  return (
    <View
      style={{ height, overflow: "hidden" }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <View
        style={{
          position: "absolute",
          left: "50%",
          top: 0,
          bottom: 0,
          width: 1,
          backgroundColor: axisColor,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: `${yZero * 100}%`,
          height: 1,
          backgroundColor: axisColor,
        }}
      />
      {width > 0
        ? sampled.points.slice(0, -1).map((point, i) => {
            const next = sampled.points[i + 1]!;
            const x1 = point.px * width;
            const y1 = point.py * height;
            const x2 = next.px * width;
            const y2 = next.py * height;
            const length = Math.hypot(x2 - x1, y2 - y1);
            const angle = Math.atan2(y2 - y1, x2 - x1);
            return (
              <View
                key={i}
                style={{
                  position: "absolute",
                  left: x1,
                  top: y1 - 1.5,
                  width: length,
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: color,
                  transform: [{ rotate: `${angle}rad` }],
                  transformOrigin: "0% 50%",
                }}
              />
            );
          })
        : null}
      {width > 0 && markers
        ? markers.map((marker) => (
            <View
              key={marker.label}
              accessible
              accessibilityLabel={marker.label}
              style={{
                position: "absolute",
                left: marker.px * width - 6,
                top: marker.py * height - 6,
                width: 12,
                height: 12,
                borderRadius: 6,
                borderWidth: 2.5,
                borderColor: color,
                backgroundColor: axisColor,
              }}
            />
          ))
        : null}
    </View>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const widthRef = useRef(0);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) =>
        changeRef.current(
          sliderValueFromX(event.nativeEvent.locationX, widthRef.current, min, max, step),
        ),
      onPanResponderMove: (event) =>
        changeRef.current(
          sliderValueFromX(event.nativeEvent.locationX, widthRef.current, min, max, step),
        ),
    }),
  ).current;
  const ratio = sliderRatio(value, min, max);
  const nudge = (delta: number) =>
    onChange(Math.min(max, Math.max(min, Math.round((value + delta) * 10) / 10)));
  return (
    <View style={styles.sliderRow}>
      <Text style={{ color: theme.colors.onSurface, fontSize: typography.label, width: 86 }}>
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + COLON + MINUS}
        onPress={() => nudge(-step)}
        style={[styles.nudge, { borderColor: theme.colors.outlineVariant }]}
      >
        <Text style={{ color: theme.colors.onSurface, fontSize: 18 }}>{MINUS}</Text>
      </Pressable>
      <View
        {...responder.panHandlers}
        accessible
        accessibilityRole={ADJUSTABLE}
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value, text: format(value) }}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "increment") nudge(step);
          if (event.nativeEvent.actionName === "decrement") nudge(-step);
        }}
        onLayout={(event) => {
          widthRef.current = event.nativeEvent.layout.width;
        }}
        style={styles.sliderTrackWrap}
      >
        <View
          style={[
            styles.sliderTrack,
            {
              backgroundColor: theme.colors.surfaceVariant,
              // One UI 9.0 thick track (token); legacy 6 elsewhere.
              height: theme.components.sliderTrackHeight || 6,
              borderRadius: (theme.components.sliderTrackHeight || 6) / 2,
            },
          ]}
        >
          <View
            style={[
              styles.sliderFill,
              { width: `${ratio * 100}%`, backgroundColor: theme.colors.primary },
            ]}
          />
        </View>
        <View
          style={[
            styles.sliderThumb,
            {
              left: `${ratio * 100}%`,
              // One UI 9.0 circular white thumb; legacy primary.
              backgroundColor:
                theme.components.sliderTrackHeight > 0 ? "#FFFFFF" : theme.colors.primary,
              borderColor:
                theme.components.sliderTrackHeight > 0
                  ? theme.colors.outlineVariant
                  : theme.colors.onPrimary,
              width: theme.components.sliderThumbSize || 26,
              height: theme.components.sliderThumbSize || 26,
              marginLeft: -(theme.components.sliderThumbSize || 26) / 2,
              borderRadius: (theme.components.sliderThumbSize || 26) / 2,
            },
          ]}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + COLON + PLUS}
        onPress={() => nudge(step)}
        style={[styles.nudge, { borderColor: theme.colors.outlineVariant }]}
      >
        <Text style={{ color: theme.colors.onSurface, fontSize: 18 }}>{PLUS}</Text>
      </Pressable>
      <View style={[styles.valuePill, { backgroundColor: theme.colors.primaryContainer }]}>
        <Text
          style={{
            color: theme.colors.onPrimaryContainer,
            fontSize: typography.label,
            fontWeight: "700",
          }}
        >
          {format(value)}
        </Text>
      </View>
    </View>
  );
}

export function ExplorarSection() {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const lowEnd = useLowEndMode();
  const router = useRouter();
  const [stage, setStage] = useState<"choose" | "lab">("choose");
  const [experiment, setExperiment] = useState<ExperimentId>(() => recalledExperiment());
  const [kind, setKind] = useState<FunctionKind>(() => kindOf(recalledExperiment()));
  const [params, setParams] = useState<FunctionParams>(DEFAULT_PARAMS.quadratic);
  const [fractionA, setFractionA] = useState({ numerator: 3, denominator: 4 });
  const [fractionB, setFractionB] = useState({ numerator: 2, denominator: 3 });
  const [tableOpen, setTableOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);

  const isFractions = experiment === "fractions";
  const experimentName = (id: ExperimentId) =>
    t(
      id === "quadratic"
        ? "explorar.expQuadratic"
        : id === "linear"
          ? "explorar.expLinear"
          : id === "sine"
            ? "explorar.expSine"
            : "explorar.expFractions",
    );

  const openLab = (id: ExperimentId, preset?: FunctionParams) => {
    setExperiment(id);
    rememberExperiment(id);
    if (id !== "fractions") {
      setKind(id);
      setParams(preset ?? DEFAULT_PARAMS[id]);
    }
    setStage("lab");
  };

  // Pinned summary bar only while choosing (setup B pattern,
  // focus-owned so it never leaks to other tabs).
  const chooseChrome = useMemo(
    () => ({
      pathname: "/practice",
      hideHeader: false,
      footer:
        stage === "choose"
          ? {
              label: t("explorar.openNamed", { name: experimentName(experiment) }),
              actionLabel: t("explorar.open"),
              actionIcon: "play",
              summaryTitle: experimentName(experiment),
              summarySubtitle: t("explorar.selectedSummary", { name: experimentName(experiment) }),
              busy: false,
              disabled: false,
              onPress: () => openLab(experiment),
              testID: "explorar-open",
            }
          : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stage, experiment, t],
  );
  useOwnedQuestionChrome(chooseChrome);

  const sampled = useMemo(() => sampleFunction(kind, params), [kind, params]);
  const readings = graphReadings(kind, params);
  const description = describeFunction(kind, params);
  const markers = [
    ...readings.roots
      .filter((root) => root >= -5 && root <= 5)
      .map((root) => ({
        px: (root + 5) / 10,
        py: 1 - (0 - sampled.yMin) / (sampled.yMax - sampled.yMin),
        label: `x = ${formatReading(root)}`,
      })),
    ...(readings.vertex && Math.abs(readings.vertex.x) <= 5
      ? [
          {
            px: (readings.vertex.x + 5) / 10,
            py: 1 - (readings.vertex.y - sampled.yMin) / (sampled.yMax - sampled.yMin),
            label: t("explorar.vertex", {
              x: formatReading(readings.vertex.x),
              y: formatReading(readings.vertex.y),
            }),
          },
        ]
      : []),
  ];
  const readingChips = isFractions
    ? []
    : [
        readings.opening
          ? t(readings.opening === "up" ? "explorar.openingUp" : "explorar.openingDown")
          : null,
        kind !== "sine"
          ? readings.roots.length
            ? t("explorar.roots", { values: readings.roots.map(formatReading).join(" e ") })
            : t("explorar.noRoots")
          : null,
        readings.vertex
          ? t("explorar.vertex", {
              x: formatReading(readings.vertex.x),
              y: formatReading(readings.vertex.y),
            })
          : null,
      ].filter((chip): chip is string => chip !== null);

  const modelA = fractionModel(fractionA.numerator, fractionA.denominator);
  const modelB = fractionModel(fractionB.numerator, fractionB.denominator);
  const comparison = compareFractions(fractionA, fractionB);

  const fractionBar = (model: typeof modelA, label: string) => (
    <View accessible accessibilityLabel={label} style={styles.fractionBar}>
      {Array.from({ length: model.segments.total }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            borderRadius: 6,
            backgroundColor:
              i < model.segments.filled ? theme.colors.primary : theme.colors.surfaceVariant,
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
          }}
        />
      ))}
    </View>
  );

  const fractionALabel =
    t("slice9.manipFractionA") + ": " + modelA.numerator + "/" + modelA.denominator;
  const fractionBLabel =
    t("slice9.manipFractionB") + ": " + modelB.numerator + "/" + modelB.denominator;
  const fractionHeroLabel =
    modelA.numerator +
    "/" +
    modelA.denominator +
    " · " +
    modelB.numerator +
    "/" +
    modelB.denominator;
  const fractionCompareText =
    modelA.numerator +
    "/" +
    modelA.denominator +
    " " +
    (comparison < 0 ? "<" : comparison > 0 ? ">" : "=") +
    " " +
    modelB.numerator +
    "/" +
    modelB.denominator;
  const graphHeroLabel = formatEquation(kind, params) + ". " + description;

  const sliders = isFractions ? (
    <>
      <Text
        style={[styles.labLabel, { color: theme.colors.onSurface, fontSize: typography.label }]}
      >
        {fractionALabel}
      </Text>
      {fractionBar(modelA, t("slice9.manipFractionA"))}
      <Slider
        label={t("slice9.manipNumerator")}
        value={fractionA.numerator}
        min={0}
        max={24}
        step={1}
        format={String}
        onChange={(numerator) => setFractionA((prev) => ({ ...prev, numerator }))}
      />
      <Slider
        label={t("slice9.manipDenominator")}
        value={fractionA.denominator}
        min={1}
        max={24}
        step={1}
        format={String}
        onChange={(denominator) => setFractionA((prev) => ({ ...prev, denominator }))}
      />
      <Text
        style={[styles.labLabel, { color: theme.colors.onSurface, fontSize: typography.label }]}
      >
        {fractionBLabel}
      </Text>
      {fractionBar(modelB, t("slice9.manipFractionB"))}
      <Slider
        label={t("slice9.manipNumerator")}
        value={fractionB.numerator}
        min={0}
        max={24}
        step={1}
        format={String}
        onChange={(numerator) => setFractionB((prev) => ({ ...prev, numerator }))}
      />
      <Slider
        label={t("slice9.manipDenominator")}
        value={fractionB.denominator}
        min={1}
        max={24}
        step={1}
        format={String}
        onChange={(denominator) => setFractionB((prev) => ({ ...prev, denominator }))}
      />
    </>
  ) : (
    (["a", "b", "c"] as const).map((name) => (
      <Slider
        key={name}
        label={t("explorar.sliderLabel", { name })}
        value={params[name]}
        min={-5}
        max={5}
        step={0.5}
        format={formatReading}
        onChange={(value) => setParams((prev) => ({ ...prev, [name]: value }))}
      />
    ))
  );

  const hero = (height: number) =>
    isFractions ? (
      <View
        accessible
        accessibilityLabel={fractionHeroLabel}
        style={[
          styles.hero,
          { backgroundColor: theme.colors.surfaceVariant, borderRadius: theme.shape.large },
        ]}
      >
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.title,
            fontWeight: "800",
            textAlign: "center",
          }}
        >
          {fractionCompareText}
        </Text>
        {fractionBar(modelA, t("slice9.manipFractionA"))}
        {fractionBar(modelB, t("slice9.manipFractionB"))}
      </View>
    ) : (
      <View
        accessible
        accessibilityLabel={graphHeroLabel}
        style={[
          styles.hero,
          { backgroundColor: theme.colors.surfaceVariant, borderRadius: theme.shape.large },
        ]}
      >
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.title,
            fontWeight: "800",
            textAlign: "center",
          }}
        >
          {formatEquation(kind, params)}
        </Text>
        <Curve
          kind={kind}
          params={params}
          height={height}
          color={theme.colors.primary}
          axisColor={theme.colors.outline}
          markers={markers}
        />
        {readingChips.length ? (
          <View style={styles.chipWrap}>
            {readingChips.map((chip) => (
              <Chip key={chip} label={chip} tone="neutral" />
            ))}
          </View>
        ) : null}
      </View>
    );

  const whatChanged = isFractions ? (
    <>
      <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: typography.body }}>
        {t("slice9.manipEquivalent", {
          simplified: `${modelA.simplified.numerator}/${modelA.simplified.denominator}`,
          decimal: modelA.decimal,
          percent: modelA.percent,
        })}
      </Text>
      <Notice
        tone="primary"
        icon="scale-balance"
        text={t(
          comparison < 0
            ? "slice9.manipCompareLess"
            : comparison > 0
              ? "slice9.manipCompareGreater"
              : "slice9.manipCompareEqual",
        )}
      />
    </>
  ) : (
    <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: typography.body }}>
      {description}
    </Text>
  );

  if (stage === "choose") {
    return (
      <View style={styles.stack}>
        <View>
          <Text
            style={{ color: theme.colors.onSurface, fontSize: typography.title, fontWeight: "800" }}
          >
            {t("explorar.chooseTitle")}
          </Text>
          <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: typography.body }}>
            {t("explorar.chooseSub")}
          </Text>
        </View>
        <View style={styles.grid}>
          {EXPERIMENTS.map((id) => {
            const selected = experiment === id;
            const tile = (
              <>
                <View style={styles.tileTop}>
                  {id === "fractions" ? (
                    <View style={{ flex: 1, gap: 4 }}>
                      {fractionBar(fractionModel(3, 4), t("explorar.expFractions"))}
                      {fractionBar(fractionModel(2, 3), t("explorar.expFractions"))}
                    </View>
                  ) : (
                    <View style={{ flex: 1 }}>
                      <Curve
                        kind={id}
                        params={DEFAULT_PARAMS[id]}
                        height={64}
                        color={selected ? theme.colors.onPrimary : theme.colors.primary}
                        axisColor={theme.colors.outlineVariant}
                      />
                    </View>
                  )}
                  {selected ? (
                    <View
                      style={[styles.tileCheck, { backgroundColor: theme.colors.onPrimary }]}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      <Icon name="check" size={16} color={theme.colors.primary} />
                    </View>
                  ) : null}
                </View>
                <Text
                  style={{
                    color: selected ? theme.colors.onPrimary : theme.colors.onSurface,
                    fontSize: typography.label + 2,
                    fontWeight: "800",
                  }}
                >
                  {experimentName(id)}
                </Text>
                <Text
                  style={{
                    color: selected ? theme.colors.onPrimary : theme.colors.onSurfaceVariant,
                    fontSize: typography.caption,
                  }}
                >
                  {t(
                    id === "quadratic"
                      ? "explorar.expQuadraticSub"
                      : id === "linear"
                        ? "explorar.expLinearSub"
                        : id === "sine"
                          ? "explorar.expSineSub"
                          : "explorar.expFractionsSub",
                  )}
                </Text>
              </>
            );
            return (
              <Pressable
                key={id}
                testID={EXPERIMENT_TEST_ID[id]}
                accessibilityRole="radio"
                accessibilityState={{ selected, checked: selected }}
                accessibilityLabel={experimentName(id)}
                onPress={() => {
                  setExperiment(id);
                  rememberExperiment(id);
                }}
                onLongPress={() => openLab(id)}
                style={styles.tilePressable}
              >
                {selected ? (
                  <LinearGradient
                    colors={
                      theme.effects.gradientEnabled && !lowEnd
                        ? ["#FF2D96", "#913CFF"]
                        : [theme.colors.primary, theme.colors.primary]
                    }
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.tile, { borderRadius: theme.shape.card }]}
                  >
                    {tile}
                  </LinearGradient>
                ) : (
                  <View
                    style={[
                      styles.tile,
                      {
                        borderRadius: theme.shape.card,
                        backgroundColor: theme.colors.surfaceVariant,
                        borderWidth: 1,
                        borderColor: theme.colors.outlineVariant,
                      },
                    ]}
                  >
                    {tile}
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
        <Text
          style={{ color: theme.colors.onSurface, fontSize: typography.label, fontWeight: "700" }}
        >
          {t("explorar.challenges")}
        </Text>
        <View style={styles.chipWrap}>
          {CHALLENGES.map((challenge) => (
            <Chip
              key={challenge.id}
              label={t(
                challenge.id === "openDown"
                  ? "explorar.challengeOpenDown"
                  : challenge.id === "noRoots"
                    ? "explorar.challengeNoRoots"
                    : challenge.id === "steepLine"
                      ? "explorar.challengeSteepLine"
                      : "explorar.challengeTallWave",
              )}
              onPress={() => openLab(challenge.experiment, challenge.params)}
            />
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      <View style={styles.labHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("explorar.backToExperiments")}
          onPress={() => setStage("choose")}
          style={[styles.backButton, { borderColor: theme.colors.outlineVariant }]}
        >
          <Icon name="arrow-left" size={20} color={theme.colors.onSurface} />
        </Pressable>
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.title,
            fontWeight: "800",
            flex: 1,
          }}
        >
          {t("explorar.labTitle")}
        </Text>
        <AppButton
          label={t("explorar.focus")}
          icon={FOCUS_ICON}
          variant="tonal"
          onPress={() => setFocusOpen(true)}
        />
      </View>
      <Segmented
        accessibilityLabel={t("slice9.manipTitle")}
        options={[
          { value: "graph", label: t("slice9.manipGraph") },
          { value: "fractions", label: t("slice9.manipFractions") },
        ]}
        value={isFractions ? "fractions" : "graph"}
        onChange={(value) => {
          if (value === "fractions") {
            setExperiment("fractions");
            rememberExperiment("fractions");
          } else {
            setExperiment(kind);
            rememberExperiment(kind);
          }
        }}
      />
      {!isFractions ? (
        <Segmented
          accessibilityLabel={t("slice9.manipGraph")}
          options={[
            { value: "linear", label: t("slice9.manipKindLinear") },
            { value: "quadratic", label: t("slice9.manipKindQuadratic") },
            { value: "sine", label: t("slice9.manipKindSine") },
          ]}
          value={kind}
          onChange={(value) => {
            setKind(value);
            setExperiment(value);
            rememberExperiment(value);
            setParams(DEFAULT_PARAMS[value]);
          }}
        />
      ) : null}
      {hero(240)}
      <Card>
        <View style={styles.stackSmall}>
          <Text
            style={{ color: theme.colors.onSurface, fontSize: typography.label, fontWeight: "800" }}
          >
            {t("explorar.whatChanged")}
          </Text>
          {whatChanged}
        </View>
      </Card>
      <Card>
        <View style={styles.stackSmall}>{sliders}</View>
      </Card>
      {!isFractions ? (
        <Card>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: tableOpen }}
            accessibilityLabel={t("explorar.table")}
            onPress={() => setTableOpen((open) => !open)}
            style={styles.tableHeader}
          >
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label,
                fontWeight: "700",
                flex: 1,
              }}
            >
              {t("explorar.table")}
            </Text>
            <AccordionChevron expanded={tableOpen} />
          </Pressable>
          <AccordionReveal expanded={tableOpen}>
            <View style={styles.stackSmall}>
              {sampled.table.map((row) => (
                <Text
                  key={row.x}
                  style={{ color: theme.colors.onSurfaceVariant, fontSize: typography.body }}
                >
                  {tableRowLabel(row.x, row.y)}
                </Text>
              ))}
            </View>
          </AccordionReveal>
        </Card>
      ) : null}

      <GlassSheet
        visible={focusOpen}
        onClose={() => setFocusOpen(false)}
        closeLabel={t("explorar.exitFocus")}
      >
        <View style={styles.stack}>
          {hero(300)}
          <Card>
            <View style={styles.stackSmall}>
              <Text
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.label,
                  fontWeight: "800",
                }}
              >
                {t("explorar.whatChanged")}
              </Text>
              {whatChanged}
            </View>
          </Card>
          <View style={styles.stackSmall}>{sliders}</View>
          <View style={styles.focusActions}>
            <AppButton
              label={t("explorar.restart")}
              icon="restart"
              variant="tonal"
              onPress={() => {
                if (isFractions) {
                  setFractionA({ numerator: 3, denominator: 4 });
                  setFractionB({ numerator: 2, denominator: 3 });
                } else {
                  setParams(DEFAULT_PARAMS[kind]);
                }
              }}
            />
            <AppButton
              label={t("explorar.practice5")}
              icon="play"
              variant="primary"
              onPress={() => {
                setFocusOpen(false);
                router.navigate({
                  pathname: "/practice",
                  params: { section: "fixation", count: "5", nonce: String(Date.now()) },
                });
              }}
            />
          </View>
        </View>
      </GlassSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  stackSmall: { gap: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tilePressable: { width: "48%", flexGrow: 1 },
  tile: { padding: 14, gap: 6, minHeight: 148 },
  tileTop: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  tileCheck: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  labHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  backButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  hero: { padding: 16, gap: 12 },
  labLabel: { fontWeight: "700" },
  fractionBar: { flexDirection: "row", gap: 2, minHeight: 28 },
  sliderRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 },
  nudge: {
    width: 40,
    height: 48,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  sliderTrackWrap: { flex: 1, height: 48, justifyContent: "center" },
  sliderTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  sliderFill: { height: "100%", borderRadius: 3 },
  sliderThumb: {
    position: "absolute",
    width: 26,
    height: 26,
    marginLeft: -13,
    borderRadius: 13,
    borderWidth: 2,
  },
  valuePill: {
    minWidth: 52,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    alignItems: "center",
  },
  tableHeader: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  focusActions: { flexDirection: "row", gap: 12, flexWrap: "wrap" },
});
