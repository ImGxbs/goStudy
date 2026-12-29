/**
 * ENEM/SISU A "Nota e próximo passo" (Gabriel chose sketch A,
 * 2026-12-29 — "de longe o melhor de todos eles" — with the
 * recommendation grafted in: contextual hero from B when a mock
 * is open, SISU form only in the GlassSheet "Ajustar", gap always
 * visible without retyping). Replaces the stacked scroll
 * (duplicated title, Completo/Rápido/Histórico cards and the
 * always-open 13-field SISU form, no hero, no fixed bar, no next
 * step) with: one vivid hero (estimate + range + leverage area,
 * or continue/day 2, or first-time invitation), tappable areas,
 * grade Rápido/Completo/Redação/SISU and the fixed bar above the
 * island (focus-owned, pathname /practice) carrying the SISU gap
 * or the relevant state. Session/result views are untouched:
 * official 180 format, real timing, answers only at the end,
 * estimate always an honest range, cutoff always "informado por
 * você", gap without guilt. Glass only on the floating layer
 * (fixed bar chrome + sheets); content tonal/opaque, island
 * exactly as it is.
 */
import { useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { AreaTokens } from "@study-platform/theme";

import { usePressMotion } from "../../motion";
import {
  enemActivePart,
  enemAreaRows,
  enemCoverageSummary,
  enemLeverageArea,
  enemSisuBarKind,
  enemSisuHeroKind,
  type EnemAreaRow,
} from "../../refinement/enem-sisu-a-logic";
import {
  ENEM_AREA_LABEL_KEYS,
  type EnemArea,
  type EnemMockRecord,
  type EnemMockStructure,
} from "../../refinement/refinement2b-logic";
import type { QuestionChrome } from "../../store/ui-store";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { ChipRow, Notice, useLearningStyles } from "../learning/shared";
import { GlassSheet } from "../glass-sheet";
import { GlassSurface } from "../glass-surface";
import { HeroCard } from "../hero-card";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { ListRow } from "../list-row";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { SisuAdjustSheet, formatSisuNumber, useSisuDraft } from "./sisu-simulator";

export interface EnemSisuHomeProps {
  active: EnemMockRecord | null;
  latest: EnemMockRecord | null;
  history: EnemMockRecord[];
  /** Essay score linked to the active/latest mock, when any. */
  linkedEssayScore: number | null;
  structure: EnemMockStructure;
  onStructureChange: (structure: EnemMockStructure) => void;
  busy: boolean;
  expiredNotice: boolean;
  onStartQuick: () => void;
  onStartFull: () => void;
  /** Continue the open mock, or start day 2 when it is waiting. */
  onContinueActive: () => void;
  onAbandonActive: () => void;
  onOpenEssay: () => void;
  onOpenResult: (record: EnemMockRecord) => void;
  /** Area tap = training destination (Fixação of its subject). */
  onTrainArea: (area: EnemArea) => void;
  /** Subject an area tap trains, for the spoken destination. */
  trainingSubjectName: (area: EnemArea) => string | null;
}

const HERO_TEST_ID = "enem-sisu-hero";
const QUICK_ICON = "lightning-bolt" as const;
const DAY1_ICON = "numeric-1-circle-outline" as const;
const DAY2_ICON = "numeric-2-circle-outline" as const;
const TILE_ESSAY = "essay";
const TILE_SISU = "sisu";
const TILE_QUICK = "quick";
const TILE_FULL = "full";
const SHEET_SISU = "sisu";
const SHEET_FULL = "full";
const tileTestId = (id: string) => `enem-sisu-tile-${id}`;
const areaTestId = (area: EnemArea) => `enem-sisu-area-${area}`;

const AREA_SHORT_KEYS: Record<EnemArea, string> = {
  linguagens: "enemSisuUi.areaShortLinguagens",
  "ciencias-humanas": "enemSisuUi.areaShortHumanas",
  "ciencias-natureza": "enemSisuUi.areaShortNatureza",
  matematica: "enemSisuUi.areaShortMatematica",
};

function GradeTile({
  id,
  area,
  icon,
  title,
  meta,
  disabled,
  accessibilityLabel,
  onPress,
}: {
  id: string;
  area: AreaTokens;
  icon: IconName;
  title: string;
  meta: string;
  disabled?: boolean | undefined;
  accessibilityLabel?: string | undefined;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Pressable
      {...press.handlers}
      testID={tileTestId(id)}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true }}
      accessibilityLabel={accessibilityLabel ?? `${title}. ${meta}`}
      style={{ flex: 1, minWidth: 0, opacity: disabled ? 0.55 : 1 }}
    >
      <Animated.View style={[{ flex: 1, minHeight: 112 }, press.style]}>
        <GlassSurface
          style={{
            flex: 1,
            minHeight: 112,
            padding: 16,
            justifyContent: "space-between",
            gap: theme.spacing.sm,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.effects.translucent
              ? theme.colors.glassBorder
              : theme.colors.outlineVariant,
            backgroundColor: theme.colors.surfaceContainerLow,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              justifyContent: "space-between",
            }}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: theme.shape.tile,
                borderCurve: theme.effects.cornerCurve,
                backgroundColor: area.container,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name={icon} size={20} color={area.onContainer} />
            </View>
            <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
          </View>
          <View style={{ gap: 2, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label + 3,
                fontWeight: "800",
              }}
            >
              {title}
            </Text>
            <Text
              numberOfLines={2}
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.caption + 1,
                lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                fontWeight: "500",
              }}
            >
              {meta}
            </Text>
          </View>
        </GlassSurface>
      </Animated.View>
    </Pressable>
  );
}

export function EnemSisuHome(props: EnemSisuHomeProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [sheet, setSheet] = useState<"sisu" | "full" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const fullScrollOffsetRef = useRef(0);

  const { active, latest } = props;
  const sisu = useSisuDraft(latest);
  const heroKind = enemSisuHeroKind(active, latest);
  const barKind = enemSisuBarKind(heroKind, sisu.display);
  const leverage = enemLeverageArea(latest?.result ?? null, sisu.weightsInForce);
  const areaRows = enemAreaRows(latest?.result ?? null);
  const activePart = active ? enemActivePart(active) : null;
  const coverage = active ? enemCoverageSummary(active) : null;

  const areaToken = (area: EnemArea): AreaTokens =>
    area === "linguagens"
      ? theme.areas.home
      : area === "ciencias-humanas"
        ? theme.areas.study
        : area === "ciencias-natureza"
          ? theme.areas.planning
          : theme.areas.practice;

  const shortArea = (area: EnemArea) => t(AREA_SHORT_KEYS[area]);
  const fullArea = (area: EnemArea) => t(ENEM_AREA_LABEL_KEYS[area]);
  const trainLabel = (area: EnemArea) => {
    const subject = props.trainingSubjectName(area);
    return subject
      ? t("enemSisuUi.trainAreaLabel", { area: fullArea(area), subject, count: 5 })
      : t("enemSisuUi.trainAreaNoSubject", { area: fullArea(area) });
  };

  /* Fixed bar above the island (focus-owned, pathname /practice):
   * gap summary + Ver SISU, or continue/day 2 with the gap as
   * summary, or the honest inform/first-start doors. Callbacks
   * ride refs so the chrome identity only changes with its text. */
  const propsRef = useRef(props);
  propsRef.current = props;
  const display = sisu.display;
  const chrome = useMemo<QuestionChrome>(() => {
    const gapSummary =
      display.kind === "ready"
        ? {
            summaryTitle: display.simulation.institutionName
              ? `${display.simulation.courseName} · ${display.simulation.institutionName}`
              : display.simulation.courseName,
            summarySubtitle: t(
              display.result.gap >= 0 ? "enemSisuUi.barGapAbove" : "enemSisuUi.barGapBelow",
              {
                average: formatSisuNumber(display.result.weightedAverage, locale),
                cutoff: formatSisuNumber(display.simulation.cutoffScore, locale),
                gap: formatSisuNumber(Math.abs(display.result.gap), locale),
              },
            ),
          }
        : null;
    const activeAction = {
      label:
        activePart === "awaiting-day2"
          ? t("refinement2b.enemStartDay2")
          : t("refinement2b.enemContinue"),
      actionLabel:
        activePart === "awaiting-day2"
          ? t("refinement2b.enemStartDay2")
          : t("refinement2b.enemContinue"),
      actionIcon: "play",
      busy: propsRef.current.busy,
      disabled: false,
      testID: "enem-sisu-bar-action",
      onPress: () => propsRef.current.onContinueActive(),
    };
    const footer =
      barKind === "active-gap" && gapSummary
        ? { ...activeAction, ...gapSummary }
        : barKind === "active"
          ? {
              ...activeAction,
              summaryTitle:
                activePart === "awaiting-day2"
                  ? t("enemSisuUi.day1DoneTitle")
                  : t("enemSisuUi.continueTitle"),
              summarySubtitle: t(
                coverage?.partial ? "enemSisuUi.coveragePartialLine" : "enemSisuUi.coverageLine",
                { have: coverage?.have ?? 0, target: coverage?.target ?? 0 },
              ),
            }
          : barKind === "gap" && gapSummary
            ? {
                label: t("enemSisuUi.barViewSisu"),
                actionLabel: t("enemSisuUi.barViewSisu"),
                actionIcon: "target",
                busy: false,
                disabled: false,
                testID: "enem-sisu-bar-action",
                onPress: () => setSheet("sisu"),
                ...gapSummary,
              }
            : barKind === "first-start"
              ? {
                  label: t("enemSisuUi.barStart"),
                  actionLabel: t("enemSisuUi.barStart"),
                  actionIcon: "play",
                  busy: false,
                  disabled: false,
                  testID: "enem-sisu-bar-action",
                  onPress: () => propsRef.current.onStartQuick(),
                  summaryTitle: t("enemSisuUi.barFirstTitle"),
                  summarySubtitle: t("enemSisuUi.barFirstSubtitle"),
                }
              : {
                  label:
                    display.kind === "incomplete"
                      ? t("enemSisuUi.barAdjust")
                      : t("enemSisuUi.barInform"),
                  actionLabel:
                    display.kind === "incomplete"
                      ? t("enemSisuUi.barAdjust")
                      : t("enemSisuUi.barInform"),
                  actionIcon: "target",
                  busy: false,
                  disabled: false,
                  testID: "enem-sisu-bar-action",
                  onPress: () => setSheet("sisu"),
                  summaryTitle:
                    display.kind === "incomplete"
                      ? display.courseName
                      : t("enemSisuUi.barInformTitle"),
                  summarySubtitle:
                    display.kind === "incomplete"
                      ? t("enemSisuUi.barIncompleteSubtitle")
                      : t("enemSisuUi.barInformSubtitle"),
                };
    return { pathname: "/practice", hideHeader: false, footer };
    // busy rides propsRef; the bar rebuilds when its text changes.
  }, [barKind, display, activePart, coverage, locale, t]);
  useOwnedQuestionChrome(chrome);

  /* Hero ---------------------------------------------------------------- */

  const subtitle =
    heroKind === "active"
      ? t("enemSisuUi.subtitleActive")
      : heroKind === "estimate"
        ? t("enemSisuUi.subtitleEstimate")
        : t("enemSisuUi.subtitleFirst");

  let hero: React.ReactNode;
  if (heroKind === "active" && active && activePart) {
    const awaiting = activePart === "awaiting-day2";
    const partLabel =
      activePart === "day1"
        ? t("refinement2b.enemDay1Short")
        : activePart === "day2"
          ? t("refinement2b.enemDay2Short")
          : activePart === "quick"
            ? t("refinement2b.enemQuickTitle")
            : t("enemSisuUi.singleRowTitle");
    const title = awaiting ? t("enemSisuUi.day1DoneTitle") : t("enemSisuUi.continueTitle");
    const body = awaiting
      ? props.linkedEssayScore !== null
        ? t("enemSisuUi.heroActiveDay2Essay", { score: props.linkedEssayScore })
        : t("enemSisuUi.heroActiveDay2")
      : t("enemSisuUi.heroActivePart", { part: partLabel });
    hero = (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.practice}
        icon="school-outline"
        badgeRow
        badgeLabel={t(
          active.kind === "quick"
            ? "enemSisuUi.heroActiveEyebrowQuick"
            : "enemSisuUi.heroActiveEyebrowFull",
        )}
        title={title}
        subtitle={body}
        ctaLabel={awaiting ? t("refinement2b.enemStartDay2") : t("refinement2b.enemContinue")}
        secondaryCtaLabel={t("refinement2b.enemAbandon")}
        onSecondaryPress={props.onAbandonActive}
        onPress={props.onContinueActive}
        accessibilityLabel={t("enemSisuUi.heroActiveLabel", { title, body })}
      />
    );
  } else if (heroKind === "estimate" && latest?.result?.overall != null) {
    const result = latest.result;
    const title =
      result.overallLow !== null && result.overallHigh !== null
        ? t("enemSisuUi.heroEstimateTitle", {
            estimate: result.overall,
            low: result.overallLow,
            high: result.overallHigh,
          })
        : t("enemSisuUi.heroEstimateTitleNoRange", { estimate: result.overall });
    const body = leverage
      ? t(leverage.weighted ? "enemSisuUi.heroLeverageWeighted" : "enemSisuUi.heroLeverage", {
          area: shortArea(leverage.area),
          estimate: leverage.estimate,
          weight: formatSisuNumber(leverage.weight, locale),
        })
      : t("enemSisuUi.estimateCaption");
    hero = (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.practice}
        icon="medal-outline"
        badgeRow
        badgeLabel={t("enemSisuUi.heroEstimateEyebrow")}
        title={title}
        subtitle={body}
        ctaLabel={
          leverage
            ? t("enemSisuUi.trainArea", { area: shortArea(leverage.area) })
            : t("enemSisuUi.tileQuick")
        }
        secondaryCtaLabel={t("enemSisuUi.viewReview")}
        onSecondaryPress={() => props.onOpenResult(latest)}
        onPress={() => (leverage ? props.onTrainArea(leverage.area) : props.onStartQuick())}
        accessibilityLabel={
          leverage ? `${title}. ${body}. ${trainLabel(leverage.area)}` : `${title}. ${body}`
        }
        tabularNumbers
      />
    );
  } else {
    hero = (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.practice}
        icon="school-outline"
        badgeRow
        badgeLabel={t("enemSisuUi.heroFirstEyebrow")}
        title={t("enemSisuUi.heroFirstTitle")}
        subtitle={t("enemSisuUi.heroFirstBody")}
        ctaLabel={t("enemSisuUi.heroFirstCta")}
        secondaryCtaLabel={t("enemSisuUi.tileFull")}
        onSecondaryPress={() => setSheet("full")}
        onPress={props.onStartQuick}
        accessibilityLabel={t("enemSisuUi.heroActiveLabel", {
          title: t("enemSisuUi.heroFirstTitle"),
          body: t("enemSisuUi.heroFirstBody"),
        })}
      />
    );
  }

  /* Areas / prova / first-time rows ------------------------------------- */

  const areaRow = (row: EnemAreaRow) => {
    const subject = props.trainingSubjectName(row.area) ?? fullArea(row.area);
    return (
      <Pressable
        key={row.area}
        testID={areaTestId(row.area)}
        onPress={() => props.onTrainArea(row.area)}
        accessibilityRole="button"
        accessibilityLabel={
          row.estimate !== null
            ? t("enemSisuUi.areaRowLabel", {
                area: fullArea(row.area),
                estimate: row.estimate,
                low: row.low ?? row.estimate,
                high: row.high ?? row.estimate,
                subject,
              })
            : t("enemSisuUi.areaRowNoEstimate", { area: fullArea(row.area), subject })
        }
        style={{ minHeight: 48, justifyContent: "center", gap: 4, paddingVertical: 4 }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: theme.spacing.sm,
          }}
        >
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.label + 1,
              fontWeight: "700",
            }}
          >
            {shortArea(row.area)}
          </Text>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.label + 1,
              fontWeight: "800",
            }}
          >
            {row.estimate !== null ? String(row.estimate) : t("enemSisuUi.areaNoEstimate")}
          </Text>
        </View>
        <ProgressBar
          value={row.fraction}
          accessibilityLabel={
            row.estimate !== null
              ? t("enemSisuUi.areaRowLabel", {
                  area: fullArea(row.area),
                  estimate: row.estimate,
                  low: row.low ?? row.estimate,
                  high: row.high ?? row.estimate,
                  subject,
                })
              : t("enemSisuUi.areaRowNoEstimate", { area: fullArea(row.area), subject })
          }
          color={areaToken(row.area).accent}
        />
      </Pressable>
    );
  };

  const middle =
    heroKind === "estimate" ? (
      <View style={{ gap: theme.spacing.sm }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            justifyContent: "space-between",
          }}
        >
          <Text
            accessibilityRole="header"
            style={{
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.caption,
              fontWeight: "800",
              letterSpacing: 1,
              textTransform: "uppercase",
            }}
          >
            {t("enemSisuUi.areasTitle")}
          </Text>
          <Text style={styles.caption}>{t("enemSisuUi.areasHint")}</Text>
        </View>
        <View>{areaRows.map(areaRow)}</View>
        <Text style={styles.caption}>{t("enemSisuUi.estimateCaption")}</Text>
        {latest?.partial ? (
          <Notice
            origin="static"
            tone="warning"
            icon="information-outline"
            text={t("refinement2b.enemPartialNote")}
          />
        ) : null}
      </View>
    ) : heroKind === "active" && active && activePart ? (
      <View style={{ gap: theme.spacing.sm }}>
        <SectionHeader title={t("enemSisuUi.provaTitle")} icon="school-outline" />
        {active.kind === "quick" ? (
          <ListRow
            icon={QUICK_ICON}
            label={t("refinement2b.enemQuickTitle")}
            subtitle={t("enemSisuUi.tileQuickMeta")}
            value={t("enemSisuUi.dayStateCurrent")}
          />
        ) : active.structure === "single" ? (
          <ListRow
            icon="school-outline"
            label={t("enemSisuUi.singleRowTitle")}
            subtitle={t("enemSisuUi.singleRowMeta")}
            value={t("enemSisuUi.dayStateCurrent")}
          />
        ) : (
          <>
            <ListRow
              icon={DAY1_ICON}
              label={t("refinement2b.enemDay1")}
              subtitle={t("enemSisuUi.day1RowMeta")}
              value={t(
                activePart === "day1" ? "enemSisuUi.dayStateCurrent" : "enemSisuUi.dayStateDone",
              )}
            />
            <ListRow
              icon={DAY2_ICON}
              label={t("refinement2b.enemDay2")}
              subtitle={t("enemSisuUi.day2RowMeta")}
              value={t(
                activePart === "day2" ? "enemSisuUi.dayStateCurrent" : "enemSisuUi.dayStateWaiting",
              )}
            />
          </>
        )}
        {coverage ? (
          <Text style={styles.caption}>
            {t(coverage.partial ? "enemSisuUi.coveragePartialLine" : "enemSisuUi.coverageLine", {
              have: coverage.have,
              target: coverage.target,
            })}
          </Text>
        ) : null}
      </View>
    ) : (
      <View style={{ gap: theme.spacing.sm }}>
        <SectionHeader title={t("enemSisuUi.firstWhatTitle")} icon="information-outline" />
        <Card>
          <ListRow
            icon="pencil-outline"
            label={t("enemSisuUi.firstRow1Title")}
            subtitle={t("enemSisuUi.firstRow1Body")}
          />
          <ListRow
            icon="medal-outline"
            label={t("enemSisuUi.firstRow2Title")}
            subtitle={t("enemSisuUi.firstRow2Body")}
          />
          <ListRow
            icon="target"
            label={t("enemSisuUi.firstRow3Title")}
            subtitle={t("enemSisuUi.firstRow3Body")}
          />
        </Card>
      </View>
    );

  /* Grade ----------------------------------------------------------------- */

  const sisuMeta =
    display.kind === "ready"
      ? t(display.result.gap >= 0 ? "enemSisuUi.tileSisuAbove" : "enemSisuUi.tileSisuBelow", {
          gap: formatSisuNumber(Math.abs(display.result.gap), locale),
        })
      : display.kind === "incomplete"
        ? t("enemSisuUi.tileSisuIncomplete")
        : t("enemSisuUi.tileSisuNone");
  const essayMeta =
    props.linkedEssayScore !== null
      ? t("enemSisuUi.tileEssayLinked", { score: props.linkedEssayScore })
      : heroKind === "first"
        ? t("enemSisuUi.tileEssayDay1")
        : t("enemSisuUi.tileEssayMeta");
  const locked = heroKind === "active";

  const essayTile = (
    <GradeTile
      id={TILE_ESSAY}
      area={theme.areas.planning}
      icon="pencil-outline"
      title={t("enemSisuUi.tileEssay")}
      meta={essayMeta}
      onPress={props.onOpenEssay}
    />
  );
  const sisuTile = (
    <GradeTile
      id={TILE_SISU}
      area={theme.areas.study}
      icon="target"
      title={t("enemSisuUi.tileSisu")}
      meta={sisuMeta}
      onPress={() => setSheet("sisu")}
    />
  );

  const grade =
    heroKind === "first" ? (
      // Sketch A first time: hero carries Rápido/Completo, the
      // grade below is Redação + SISU (no duplicated doors).
      <CardRow>
        {essayTile}
        {sisuTile}
      </CardRow>
    ) : (
      <View style={{ gap: 13 }}>
        <CardRow>
          <GradeTile
            id={TILE_QUICK}
            area={theme.areas.ai}
            icon={QUICK_ICON}
            title={t("enemSisuUi.tileQuick")}
            meta={locked ? t("enemSisuUi.tileLockedMeta") : t("enemSisuUi.tileQuickMeta")}
            disabled={locked}
            accessibilityLabel={
              locked
                ? t("enemSisuUi.tileLockedLabel", { title: t("enemSisuUi.tileQuick") })
                : undefined
            }
            onPress={props.onStartQuick}
          />
          <GradeTile
            id={TILE_FULL}
            area={theme.areas.practice}
            icon="clipboard-text-outline"
            title={t("enemSisuUi.tileFull")}
            meta={locked ? t("enemSisuUi.tileLockedMeta") : t("enemSisuUi.tileFullMeta")}
            disabled={locked}
            accessibilityLabel={
              locked
                ? t("enemSisuUi.tileLockedLabel", { title: t("enemSisuUi.tileFull") })
                : undefined
            }
            onPress={() => setSheet("full")}
          />
        </CardRow>
        <CardRow>
          {essayTile}
          {sisuTile}
        </CardRow>
      </View>
    );

  return (
    <View style={styles.sections}>
      <Text style={styles.caption}>{subtitle}</Text>
      {props.expiredNotice ? (
        <Notice tone="warning" icon="timer-outline" text={t("refinement2b.enemTimeExpired")} />
      ) : null}
      {hero}
      {middle}
      <View style={{ gap: theme.spacing.sm }}>
        <SectionHeader title={t("enemSisuUi.gradeTitle")} icon="play-circle-outline" />
        {grade}
      </View>

      {props.history.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <AppButton
            label={t("enemSisuUi.historyToggle", { count: props.history.length })}
            icon="history"
            variant="tonal"
            expanded={historyOpen}
            onPress={() => setHistoryOpen(!historyOpen)}
          />
          {historyOpen ? (
            <Card>
              {props.history.map((record) => (
                <ListRow
                  key={record.id}
                  icon="school-outline"
                  label={
                    record.kind === "quick"
                      ? t("refinement2b.enemQuickTitle")
                      : t("refinement2b.enemFullTitle")
                  }
                  subtitle={
                    record.result?.overall != null &&
                    record.result.overallLow !== null &&
                    record.result.overallHigh !== null
                      ? t("enemSisuUi.historyRowMeta", {
                          estimate: record.result.overall,
                          low: record.result.overallLow,
                          high: record.result.overallHigh,
                        })
                      : undefined
                  }
                  onPress={() => props.onOpenResult(record)}
                />
              ))}
            </Card>
          ) : null}
        </View>
      ) : null}

      {/* Completo: structure choice in a sheet, never a form as
          the door; starting stays one named tap away. */}
      <GlassSheet
        visible={sheet === SHEET_FULL}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
        scrollOffsetRef={fullScrollOffsetRef}
      >
        <ScrollView
          onScroll={(event) => {
            fullScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
          contentContainerStyle={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}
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
              {t("enemSisuUi.fullSheetTitle")}
            </Text>
            <Text style={styles.caption}>{t("enemSisuUi.fullSheetBody")}</Text>
          </View>
          <Text style={styles.body}>{t("refinement2b.enemDay1")}</Text>
          <Text style={styles.body}>{t("refinement2b.enemDay2")}</Text>
          <ChipRow
            label={t("refinement2b.enemStructureTitle")}
            options={[
              { value: "two-day", label: t("refinement2b.enemStructureTwoDay") },
              { value: "single", label: t("refinement2b.enemStructureSingle") },
            ]}
            selected={props.structure}
            onSelect={(value) => props.onStructureChange(value as EnemMockStructure)}
          />
          <AppButton
            label={t("refinement2b.enemStartFull")}
            icon="play"
            variant="primary"
            busy={props.busy}
            onPress={() => {
              setSheet(null);
              props.onStartFull();
            }}
          />
        </ScrollView>
      </GlassSheet>

      <SisuAdjustSheet
        visible={sheet === SHEET_SISU}
        onClose={() => setSheet(null)}
        state={sisu}
        latestMock={latest}
      />
    </View>
  );
}
