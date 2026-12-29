/**
 * Redação A+B (Gabriel, 2026-12-29), replacing the stacked
 * everything-scroll (duplicated title, 16 theme chips always
 * open, Corrigir mid-scroll, repertório/checklist expanded
 * before the correction, result buried after the repertório):
 *  A · Escrever agora — hero is the saved draft (Continuar in
 *      1 tap) or a drawn theme, C1–C5 strip of the last
 *      correction, Novo tema/Temas ENEM/Repertório/Histórico
 *      grid, pinned bar ready to correct keyless.
 *  B · Corrigir e melhorar — without an open draft the hero is
 *      the last correction: total, the weakest competency as
 *      the lever, Reescrever parágrafo (attempt first, model
 *      only after), tappable C1–C5 bars, enxuta Novo tema ·
 *      Repertório grid (strengths/fixes live in the detail).
 *  Mix = A with B's contextual hero (draft > last correction >
 *  first-time). Editor/themes/repertório/history/detail/rewrite
 *  live in GlassSheets; correction opens at the top when it
 *  lands (fresh-result bar + hero). Single title (the Screen
 *  shell already says it), theme always drawn by the app,
 *  pinned bar above the island (focus-owned, pathname-scoped,
 *  never leaks), island untouched, glass only on the floating
 *  layer, content tonal/opaque from theme tokens, one vivid
 *  hero, feedback/model only after the attempt, keyless
 *  correction, no guilt, no dead ends.
 * Engine preserved: durable draft autosave, 300-char minimum,
 * local pre-checks, free keyless correction with progress,
 * formative estimate label, persistent history (.studyprofile),
 * recorrigir/excluir, official vs training themes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { EssayCompetencyId, EssaySubmission } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { essayReadyToCorrect, essayStats } from "../../refinement/ai-tools-logic";
import {
  C5_CHECKLIST,
  ESSAY_THEMES,
  REPERTORIO_CARDS,
  essayPrechecks,
  type EssayTheme,
} from "../../content/slice6-logic";
import { Chip } from "../chip";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import {
  correctEssayWithAi,
  deleteEssay,
  listEssays,
  loadEssayDraft,
  saveEssayDraft,
} from "../../refinement/ai-tools-service";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { usePreservedState } from "../../store/use-preserved-state";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { GlassSheet } from "../glass-sheet";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";
import { Notice, NoticeSlot, TextField, useLearningStyles } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { aiErrorText } from "./ai-tools";
import {
  ESSAY_REWRITE_MIN_CHARS,
  drawEssayTheme,
  essayBarKind,
  essayEvolution,
  essayHeroKind,
  essayLeverage,
  essayParagraphAt,
  essayRewriteAttemptReady,
  essayRewriteModelVisible,
  essayThemeByTitle,
  latestCorrectedEssay,
  suggestedRepertorio,
} from "./essay-logic";

const COMPETENCY_KEYS: Record<EssayCompetencyId, string> = {
  C1: "aiTools.essayCompetencyC1",
  C2: "aiTools.essayCompetencyC2",
  C3: "aiTools.essayCompetencyC3",
  C4: "aiTools.essayCompetencyC4",
  C5: "aiTools.essayCompetencyC5",
};
const COMPETENCY_SHORT_KEYS: Record<EssayCompetencyId, string> = {
  C1: "essayUi.competencyShortC1",
  C2: "essayUi.competencyShortC2",
  C3: "essayUi.competencyShortC3",
  C4: "essayUi.competencyShortC4",
  C5: "essayUi.competencyShortC5",
};

const SHEET = {
  editor: "editor",
  themes: "themes",
  repertorio: "repertorio",
  history: "history",
  detail: "detail",
  rewrite: "rewrite",
  info: "info",
} as const;

type EssaySheet =
  "editor" | "themes" | "repertorio" | "history" | "detail" | "rewrite" | "info" | null;

const HERO_TEST_ID = "essay-hero";
const INFO_TEST_ID = "essay-info";
const DETAIL_REWRITE_TEST_ID = "essay-detail-rewrite";
const EDITOR_DRAW_TEST_ID = "essay-editor-draw";
const EDITOR_TEXT_TEST_ID = "essay-editor-text";
const EDITOR_CORRECT_TEST_ID = "essay-editor-correct";
const THEMES_DRAW_TEST_ID = "essay-themes-draw";
const REPERTORIO_ALL_TEST_ID = "essay-repertorio-all";
const REWRITE_ATTEMPT_TEST_ID = "essay-rewrite-attempt";
const REWRITE_REVEAL_TEST_ID = "essay-rewrite-reveal";
const themeTestId = (id: string) => `essay-theme-${id}`;
const historyToggleTestId = (id: string) => `essay-history-toggle-${id}`;
const BAR_TEST_ID = "essay-bar";
const tileTestId = (id: string) => `essay-tile-${id}`;
const competencyTestId = (id: string) => `essay-competency-${id}`;

export function EssaySection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [themeText, setThemeText] = usePreservedState("essay:theme", "");
  const [text, setText] = usePreservedState("essay:text", "");
  const [busy, setBusy] = useState(false);
  const abort = useAbortOnUnmount();
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<EssaySubmission[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sheet, setSheet] = useState<EssaySheet>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailFocus, setDetailFocus] = useState<EssayCompetencyId | null>(null);
  const [freshResult, setFreshResult] = useState(false);
  const [showAllRepertorio, setShowAllRepertorio] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  // Attempt-first rewrite: the student's own version per essay,
  // preserved across section switches; the model unlocks only
  // after a real attempt + explicit reveal tap.
  const [rewriteAttempts, setRewriteAttempts] = usePreservedState<Record<string, string>>(
    "essay:rewriteAttempts",
    {},
  );
  const [rewriteRevealed, setRewriteRevealed] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    try {
      setHistory(await listEssays());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Durable draft: restore after app kill; debounce-save while
  // typing so a long essay is never only in session memory.
  const draftLoaded = useRef(false);
  useEffect(() => {
    let cancelled = false;
    loadEssayDraft()
      .then((draft) => {
        if (cancelled) return;
        draftLoaded.current = true;
        if (draft && !text && !themeText) {
          setText(draft.text);
          setThemeText(draft.theme);
        }
      })
      .catch(() => {
        draftLoaded.current = true;
      });
    return () => {
      cancelled = true;
    };
    // Mount only; preserved state wins when present.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftLoaded.current) return;
    const timer = setTimeout(() => {
      void saveEssayDraft({ theme: themeText, text }).catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [themeText, text]);

  // The app draws the theme: first visit (or after a correction
  // consumed the draft) never opens on an empty theme field.
  useEffect(() => {
    if (!loaded || themeText.trim() || text.trim()) return;
    const drawn = drawEssayTheme(ESSAY_THEMES, null, Math.random());
    if (drawn) setThemeText(drawn.title);
  }, [loaded, themeText, text, setThemeText]);

  const stats = essayStats(text);
  const ready = essayReadyToCorrect(text);
  const latest = useMemo(() => latestCorrectedEssay(history), [history]);
  const heroKind = essayHeroKind({ draftText: text, latestCorrected: latest });
  const leverage = essayLeverage(latest);
  const evolution = essayEvolution(history);
  const currentTheme = essayThemeByTitle(ESSAY_THEMES, themeText);
  const suggested = suggestedRepertorio(REPERTORIO_CARDS, currentTheme);
  const prechecks = useMemo(
    () => (text.trim() ? essayPrechecks(text, themeText || null) : []),
    [text, themeText],
  );
  const precheckOk = prechecks.filter((check) => check.ok).length;
  const detailEssay = history.find((essay) => essay.id === detailId) ?? latest;

  const openDetail = useCallback((essay: EssaySubmission, focus?: EssayCompetencyId) => {
    setDetailId(essay.id);
    setDetailFocus(focus ?? null);
    setFreshResult(false);
    setSheet("detail");
  }, []);

  const correct = useCallback(
    async (existing?: EssaySubmission) => {
      if (busy) return;
      const essayText = existing ? existing.text : text;
      if (!essayReadyToCorrect(essayText)) {
        setError(t("aiTools.essayTooShort"));
        setSheet("editor");
        return;
      }
      setBusy(true);
      setError(null);
      setProgress(null);
      try {
        const corrected = await correctEssayWithAi({
          signal: abort.start(),
          theme: existing ? existing.theme : themeText.trim() || null,
          text: essayText,
          locale,
          existing: existing ?? null,
          onProgress: (currentCall, total) =>
            setProgress(total > 1 ? { current: currentCall, total } : null),
        });
        await refresh();
        if (!existing) {
          // The draft was consumed into history; clearing it lets
          // the correction become the hero (B) instead of the
          // draft winning forever. The text lives in Histórico.
          setText("");
          setThemeText("");
        }
        setDetailId(corrected.id);
        setFreshResult(true);
        setSheet(null);
      } catch (caught) {
        if (!isCancellation(caught)) {
          setError(`${t("aiTools.essaySavedDraft")} ${aiErrorText(caught, t)}`);
        }
        await refresh();
      } finally {
        setBusy(false);
        setProgress(null);
      }
    },
    [abort, busy, locale, refresh, setText, setThemeText, t, text, themeText],
  );

  const applyTheme = useCallback(
    (next: EssayTheme, startOver: boolean) => {
      setThemeText(next.title);
      if (startOver) setText("");
      setError(null);
      setFreshResult(false);
    },
    [setText, setThemeText],
  );

  /** Swapping theme with an open draft asks once — never silently
   * orphaning the text, never blocking the swap. */
  const chooseTheme = useCallback(
    (next: EssayTheme, after?: () => void) => {
      if (!text.trim() || next.title === themeText) {
        applyTheme(next, false);
        after?.();
        return;
      }
      Alert.alert(t("essayUi.swapConfirmTitle"), t("essayUi.swapConfirmBody"), [
        { text: t("ui.cancel"), style: "cancel" },
        {
          text: t("essayUi.swapKeepText"),
          onPress: () => {
            applyTheme(next, false);
            after?.();
          },
        },
        {
          text: t("essayUi.swapStartOver"),
          style: "destructive",
          onPress: () => {
            applyTheme(next, true);
            after?.();
          },
        },
      ]);
    },
    [applyTheme, t, text, themeText],
  );

  const drawNewTheme = useCallback(
    (after?: () => void) => {
      const drawn = drawEssayTheme(ESSAY_THEMES, themeText || null, Math.random());
      if (drawn) chooseTheme(drawn, after);
    },
    [chooseTheme, themeText],
  );

  const startWriting = useCallback(() => {
    if (!themeText.trim()) {
      const drawn = drawEssayTheme(ESSAY_THEMES, null, Math.random());
      if (drawn) setThemeText(drawn.title);
    }
    setFreshResult(false);
    setSheet("editor");
  }, [setThemeText, themeText]);

  const remove = (essay: EssaySubmission) => {
    Alert.alert(t("aiTools.essayDelete"), essay.theme ?? t("aiTools.essayTitle"), [
      { text: t("ui.cancel"), style: "cancel" },
      {
        text: t("ui.delete"),
        style: "destructive",
        onPress: () =>
          void deleteEssay(essay.id)
            .then(refresh)
            .catch(() => setError(t("practice.errorGeneric"))),
      },
    ]);
  };

  /* Pinned bar above the island (A+B): always the next step,
   * focus-owned + pathname-scoped so it never leaks to other
   * tabs; the island itself is untouched. */
  const barKind = essayBarKind({
    busy,
    hasError: error !== null,
    freshResult,
    draftText: text,
    hero: heroKind,
  });
  const actionsRef = useRef({ correct, startWriting, openDetail, latest });
  actionsRef.current = { correct, startWriting, openDetail, latest };
  const chrome = useMemo<QuestionChrome>(() => {
    const footer = (() => {
      switch (barKind) {
        case "busy":
          return {
            label: t("essayUi.barBusyTitle"),
            actionLabel: t("essayUi.barCorrect"),
            actionIcon: "robot-outline",
            summaryTitle: t("essayUi.barBusyTitle"),
            summarySubtitle: progress
              ? t("essayUi.barBusyProgress", progress)
              : t("essayUi.barBusySub"),
            busy: true,
            disabled: true,
            onPress: () => undefined,
          };
        case "error":
          return {
            label: t("essayUi.barRetry"),
            actionLabel: t("essayUi.barRetry"),
            actionIcon: "refresh",
            summaryTitle: t("essayUi.barErrorTitle"),
            summarySubtitle: t("essayUi.barErrorSub"),
            busy: false,
            disabled: false,
            onPress: () => void actionsRef.current.correct(),
          };
        case "result":
          return {
            label: t("essayUi.barResultAction"),
            actionLabel: t("essayUi.barResultAction"),
            actionIcon: "target",
            summaryTitle: t("essayUi.barResultTitle", {
              total: latest?.correction?.total ?? 0,
            }),
            summarySubtitle: t("essayUi.barResultSub"),
            busy: false,
            disabled: false,
            onPress: () => {
              const target = actionsRef.current.latest;
              if (target) actionsRef.current.openDetail(target);
            },
          };
        case "ready":
          return {
            label: t("essayUi.barCorrect"),
            actionLabel: t("essayUi.barCorrect"),
            actionIcon: "robot-outline",
            summaryTitle: t("essayUi.barReadyTitle"),
            summarySubtitle: t("essayUi.barReadySub", {
              ok: precheckOk,
              total: prechecks.length,
            }),
            busy: false,
            disabled: false,
            onPress: () => void actionsRef.current.correct(),
          };
        case "short":
          return {
            label: t("essayUi.barContinue"),
            actionLabel: t("essayUi.barContinue"),
            actionIcon: "pencil-outline",
            summaryTitle: t("essayUi.barShortTitle"),
            summarySubtitle: t("essayUi.barShortSub", { words: stats.words }),
            busy: false,
            disabled: false,
            onPress: () => actionsRef.current.startWriting(),
          };
        case "new":
          return {
            label: t("essayUi.barWrite"),
            actionLabel: t("essayUi.barWrite"),
            actionIcon: "pencil-outline",
            summaryTitle: t("essayUi.barNewTitle"),
            summarySubtitle: t("essayUi.barNewSub"),
            busy: false,
            disabled: false,
            onPress: () => actionsRef.current.startWriting(),
          };
        case "first":
          return {
            label: t("essayUi.barWrite"),
            actionLabel: t("essayUi.barWrite"),
            actionIcon: "pencil-outline",
            summaryTitle: t("essayUi.barFirstTitle"),
            summarySubtitle: t("essayUi.barFirstSub"),
            busy: false,
            disabled: false,
            onPress: () => actionsRef.current.startWriting(),
          };
      }
    })();
    return {
      pathname: "/practice",
      hideHeader: false,
      footer: { ...footer, testID: BAR_TEST_ID },
    };
  }, [barKind, latest, precheckOk, prechecks.length, progress, stats.words, t]);
  useOwnedQuestionChrome(chrome);

  /* Shared pieces ---------------------------------------------------- */

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };
  const sectionHint = { color: theme.colors.onSurfaceMuted, fontSize: typography.caption };
  const competencyAreas: AreaTokens[] = [
    theme.areas.home,
    theme.areas.study,
    theme.areas.planning,
    theme.areas.practice,
    theme.areas.ai,
  ];
  const themeOriginLabel = (entry: EssayTheme) =>
    entry.origin === "enem"
      ? t("content.essayThemeEnem", { year: entry.year })
      : t("content.essayThemeTraining");
  const historySubtitle =
    evolution && evolution.count > 1
      ? t("essayUi.historyEvolution", {
          count: evolution.count,
          first: evolution.firstTotal,
          latest: evolution.latestTotal,
        })
      : evolution
        ? t("essayUi.historyOne", { total: evolution.latestTotal })
        : t("essayUi.historyCount", { count: history.length });

  const leverageLine =
    leverage && latest?.correction
      ? leverage.maxed
        ? t("essayUi.heroLeverageMaxed")
        : t("essayUi.heroLeverage", {
            competency: `${leverage.id} ${t(COMPETENCY_SHORT_KEYS[leverage.id])}`,
            score: leverage.score,
            target: leverage.target,
          })
      : "";

  const hero =
    heroKind === "draft" ? (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.ai}
        icon="file-document-edit-outline"
        eyebrow={t("essayUi.heroDraftEyebrow")}
        title={t("essayUi.heroDraftTitle")}
        subtitle={[
          t("essayUi.heroDraftMeta", { words: stats.words, paragraphs: stats.paragraphs }),
          themeText.trim()
            ? currentTheme
              ? themeOriginLabel(currentTheme)
              : t("essayUi.heroDraftTheme", { theme: themeText.trim() })
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        ctaLabel={t("essayUi.heroContinue")}
        secondaryCtaLabel={t("essayUi.heroSwapTheme")}
        onSecondaryPress={() => drawNewTheme()}
        accessibilityLabel={t("essayUi.heroA11yDraft", {
          meta: t("essayUi.heroDraftMeta", {
            words: stats.words,
            paragraphs: stats.paragraphs,
          }),
        })}
        onPress={startWriting}
      />
    ) : heroKind === "correction" && latest?.correction ? (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.ai}
        icon="target"
        eyebrow={t("essayUi.heroCorrectionEyebrow")}
        title={t("essayUi.heroCorrectionTitle", { total: latest.correction.total })}
        subtitle={leverageLine}
        ctaLabel={t("essayUi.heroRewrite")}
        secondaryCtaLabel={t("essayUi.heroDetails")}
        onSecondaryPress={() => openDetail(latest)}
        accessibilityLabel={t("essayUi.heroA11yCorrection", {
          total: latest.correction.total,
          leverage: leverageLine,
        })}
        onPress={() => {
          setDetailId(latest.id);
          setSheet("rewrite");
        }}
      />
    ) : (
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.ai}
        icon="file-document-edit-outline"
        eyebrow={t("essayUi.heroFirstEyebrow")}
        title={t("essayUi.heroFirstTitle")}
        subtitle={
          themeText.trim()
            ? `${themeText.trim()}${currentTheme ? ` · ${themeOriginLabel(currentTheme)}` : ""}`
            : undefined
        }
        ctaLabel={t("essayUi.heroStart")}
        secondaryCtaLabel={t("essayUi.heroPaste")}
        onSecondaryPress={startWriting}
        accessibilityLabel={t("essayUi.heroA11yFirst", { theme: themeText.trim() })}
        onPress={startWriting}
      />
    );

  /** A faixa C1–C5 (draft hero + last correction): five tappable
   * cells, each opening the correction at that competency. */
  const competencyStrip = latest?.correction ? (
    <View style={{ gap: theme.spacing.sm }}>
      <View style={local.labelRow}>
        <Text style={sectionLabel} accessibilityRole="header">
          {t("essayUi.lastCorrectionLabel")}
        </Text>
        <Text style={sectionHint}>
          {t("essayUi.lastCorrectionHint", { total: latest.correction.total })}
        </Text>
      </View>
      <View
        style={[
          local.strip,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.colors.outlineVariant,
          },
        ]}
      >
        {latest.correction.competencies.map((competency, index) => (
          <Pressable
            key={competency.id}
            testID={competencyTestId(competency.id)}
            accessibilityRole="button"
            accessibilityLabel={t("essayUi.competencyA11y", {
              name: t(COMPETENCY_KEYS[competency.id]),
              score: competency.score,
            })}
            onPress={() => openDetail(latest, competency.id)}
            android_ripple={
              theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
            }
            style={local.stripCell}
          >
            <Text style={[sectionHint, local.stripId]}>{competency.id}</Text>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {competency.score}
            </Text>
            <ProgressBar
              value={competency.score / 200}
              accessibilityLabel={t("aiTools.essayCompetencyScore", {
                score: competency.score,
              })}
              color={(competencyAreas[index] ?? theme.areas.ai).accent}
            />
          </Pressable>
        ))}
      </View>
    </View>
  ) : null;

  /** B barras C1–C5 tocáveis (correction hero). */
  const competencyBars = latest?.correction ? (
    <View style={{ gap: theme.spacing.sm }}>
      <View style={local.labelRow}>
        <Text style={sectionLabel} accessibilityRole="header">
          {t("essayUi.competenciesLabel")}
        </Text>
        <Text style={sectionHint}>{t("essayUi.competenciesHint")}</Text>
      </View>
      {latest.correction.competencies.map((competency, index) => (
        <Pressable
          key={competency.id}
          testID={competencyTestId(competency.id)}
          accessibilityRole="button"
          accessibilityLabel={t("essayUi.competencyA11y", {
            name: t(COMPETENCY_KEYS[competency.id]),
            score: competency.score,
          })}
          onPress={() => openDetail(latest, competency.id)}
          android_ripple={
            theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
          }
          style={local.barRow}
        >
          <View style={local.labelRow}>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label,
                fontWeight: "700",
                flexShrink: 1,
              }}
            >
              {[competency.id, t(COMPETENCY_SHORT_KEYS[competency.id])].join(" · ")}
            </Text>
            <Text style={sectionHint}>
              {t("aiTools.essayCompetencyScore", { score: competency.score })}
            </Text>
          </View>
          <ProgressBar
            value={competency.score / 200}
            accessibilityLabel={t("aiTools.essayCompetencyScore", {
              score: competency.score,
            })}
            color={(competencyAreas[index] ?? theme.areas.ai).accent}
          />
        </Pressable>
      ))}
    </View>
  ) : null;

  const gridRow = (cards: React.ReactNode[]) => (
    <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>{cards}</View>
  );

  const doNowGrid = (
    <View style={{ gap: theme.spacing.sm }}>
      <Text style={sectionLabel} accessibilityRole="header">
        {t("essayUi.doNowLabel")}
      </Text>
      {gridRow([
        <FeatureCard
          key={tileTestId("new-theme")}
          testID={tileTestId("new-theme")}
          area={theme.areas.planning}
          icon="shuffle-variant"
          title={t("essayUi.newTheme")}
          subtitle={t("essayUi.newThemeSub")}
          onPress={() => drawNewTheme()}
        />,
        <FeatureCard
          key={tileTestId("themes")}
          testID={tileTestId("themes")}
          area={theme.areas.ai}
          icon="format-list-bulleted"
          title={t("essayUi.themes")}
          subtitle={t("essayUi.themesSub")}
          onPress={() => setSheet("themes")}
        />,
      ])}
      {gridRow([
        <FeatureCard
          key={tileTestId("repertorio")}
          testID={tileTestId("repertorio")}
          area={theme.areas.study}
          icon="bookshelf"
          title={t("essayUi.repertorio")}
          subtitle={t("essayUi.repertorioSub", { count: suggested.length })}
          onPress={() => setSheet("repertorio")}
        />,
        <FeatureCard
          key={tileTestId("history")}
          testID={tileTestId("history")}
          area={theme.areas.practice}
          icon="history"
          title={t("essayUi.history")}
          subtitle={historySubtitle}
          onPress={() => setSheet("history")}
        />,
      ])}
    </View>
  );

  /** B grade enxuta (esboço A+B): sem rascunho, só Novo tema ·
   * Repertório — pontos fortes/correções vivem no detalhe e o
   * histórico volta com o rascunho; nada empilha sob as barras. */
  const correctionGrid = (
    <View style={{ gap: theme.spacing.sm }}>
      <Text style={sectionLabel} accessibilityRole="header">
        {t("essayUi.doNowLabel")}
      </Text>
      {gridRow([
        <FeatureCard
          key={tileTestId("new-theme")}
          testID={tileTestId("new-theme")}
          area={theme.areas.planning}
          icon="shuffle-variant"
          title={t("essayUi.newTheme")}
          subtitle={t("essayUi.newThemeSub")}
          onPress={() => drawNewTheme()}
        />,
        <FeatureCard
          key={tileTestId("repertorio")}
          testID={tileTestId("repertorio")}
          area={theme.areas.study}
          icon="bookshelf"
          title={t("essayUi.repertorio")}
          subtitle={t("essayUi.repertorioSub", { count: suggested.length })}
          onPress={() => setSheet("repertorio")}
        />,
      ])}
    </View>
  );

  const howRow = (icon: IconName, title: string, subtitle: string) => (
    <View
      key={title}
      style={[
        local.howRow,
        {
          backgroundColor: theme.colors.surfaceContainerLow,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          borderWidth: theme.effects.cardBorderWidth,
          borderColor: theme.colors.outlineVariant,
        },
      ]}
    >
      <View
        style={[
          local.howTile,
          { backgroundColor: theme.areas.ai.container, borderRadius: theme.shape.tile },
        ]}
      >
        <Icon name={icon} size={20} color={theme.areas.ai.onContainer} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.label + 1,
            fontWeight: "700",
          }}
        >
          {title}
        </Text>
        <Text style={styles.caption}>{subtitle}</Text>
      </View>
    </View>
  );

  const firstTime = (
    <View style={{ gap: theme.spacing.sm }}>
      <Text style={sectionLabel} accessibilityRole="header">
        {t("essayUi.howLabel")}
      </Text>
      {howRow("target", t("essayUi.howWrite"), t("essayUi.howWriteSub"))}
      {howRow("check-circle-outline", t("essayUi.howCheck"), t("essayUi.howCheckSub"))}
      {howRow("refresh", t("essayUi.howCorrect"), t("essayUi.howCorrectSub"))}
      {gridRow([
        <FeatureCard
          key={tileTestId("themes")}
          testID={tileTestId("themes")}
          area={theme.areas.ai}
          icon="format-list-bulleted"
          title={t("essayUi.themes")}
          subtitle={t("essayUi.themesSub")}
          onPress={() => setSheet("themes")}
        />,
        <FeatureCard
          key={tileTestId("repertorio")}
          testID={tileTestId("repertorio")}
          area={theme.areas.study}
          icon="bookshelf"
          title={t("essayUi.repertorio")}
          subtitle={t("essayUi.repertorioSubFirst")}
          onPress={() => setSheet("repertorio")}
        />,
      ])}
    </View>
  );

  /* Correction detail (sheet) ---------------------------------------- */

  const correctionDetail = (essay: EssaySubmission) => {
    const correction = essay.correction;
    if (!correction) return null;
    const ordered = detailFocus
      ? [
          ...correction.competencies.filter((c) => c.id === detailFocus),
          ...correction.competencies.filter((c) => c.id !== detailFocus),
        ]
      : correction.competencies;
    return (
      <View style={styles.actions}>
        <View style={styles.rowActions}>
          <Chip label={t("aiTools.aiLabel")} icon="robot-outline" tone="primary" />
          <Chip
            label={t("aiTools.essayTotal", { total: correction.total })}
            icon="target"
            tone="success"
          />
        </View>
        <Notice
          tone="warning"
          icon="information-outline"
          text={t("aiTools.essayEstimateLabel")}
          origin="static"
        />
        {ordered.map((competency) => {
          const index = correction.competencies.findIndex((c) => c.id === competency.id);
          return (
            <View key={competency.id} style={styles.subCard}>
              <View style={[styles.rowActions, { flexWrap: "nowrap", alignItems: "center" }]}>
                <Text style={[styles.label, { flex: 1, minWidth: 0 }]}>
                  {t(COMPETENCY_KEYS[competency.id])}
                </Text>
                <Chip
                  label={t("aiTools.essayCompetencyScore", { score: competency.score })}
                  icon="chart-bar"
                  tone={
                    competency.score >= 160
                      ? "success"
                      : competency.score >= 80
                        ? "warning"
                        : "error"
                  }
                />
              </View>
              <ProgressBar
                value={competency.score / 200}
                accessibilityLabel={t("aiTools.essayCompetencyScore", {
                  score: competency.score,
                })}
                color={(competencyAreas[index] ?? theme.areas.ai).accent}
              />
              <RichText text={competency.comment} style={styles.body} />
            </View>
          );
        })}
        <SectionHeader title={t("aiTools.essayStrengths")} icon="check-circle-outline" />
        {correction.strengths.map((item, index) => (
          <RichText key={index} text={["•", item].join(" ")} style={styles.body} />
        ))}
        <SectionHeader title={t("aiTools.essayFixes")} icon="pencil-outline" />
        {correction.fixes.map((item, index) => (
          <RichText key={index} text={["•", item].join(" ")} style={styles.body} />
        ))}
        {/* Attempt first: the model rewrite never renders here. */}
        <AppButton
          testID={DETAIL_REWRITE_TEST_ID}
          label={t("essayUi.detailRewriteCta", { index: correction.weakestParagraph.index })}
          icon="refresh"
          variant="primary"
          accessibilityHint={t("essayUi.detailRewriteSub")}
          onPress={() => {
            setDetailId(essay.id);
            setSheet("rewrite");
          }}
        />
        <Text style={styles.caption}>{t("essayUi.detailRewriteSub")}</Text>
        <SectionHeader title={t("aiTools.essayOverall")} icon="message-text-outline" />
        <RichText text={correction.overallComment} style={styles.body} />
      </View>
    );
  };

  /* Sheets ------------------------------------------------------------- */

  const sheetTitle = (title: string) => (
    <Text
      accessibilityRole="header"
      style={{
        color: theme.colors.onSurface,
        fontSize: typography.heading,
        fontWeight: "800",
      }}
    >
      {title}
    </Text>
  );

  const editorSheet = (
    <GlassSheet
      visible={sheet === SHEET.editor}
      onClose={() => setSheet(null)}
      closeLabel={t("essayUi.editorTitle")}
    >
      <ScrollView style={local.sheetScroll} nestedScrollEnabled>
        <View style={local.sheetStack}>
          {sheetTitle(t("essayUi.editorTitle"))}
          <Text style={styles.caption}>{t("essayUi.editorThemeDrawn")}</Text>
          <TextField
            label={t("aiTools.essayTheme")}
            value={themeText}
            onChangeText={setThemeText}
            placeholder={t("aiTools.essayThemePlaceholder")}
          />
          <View style={styles.rowActions}>
            <AppButton
              testID={EDITOR_DRAW_TEST_ID}
              label={t("essayUi.newTheme")}
              icon="shuffle-variant"
              variant="tonal"
              compact
              onPress={() => drawNewTheme()}
            />
            <AppButton
              label={t("essayUi.themes")}
              icon="format-list-bulleted"
              variant="tonal"
              compact
              onPress={() => setSheet("themes")}
            />
            <AppButton
              label={t("essayUi.repertorio")}
              icon="bookshelf"
              variant="tonal"
              compact
              onPress={() => setSheet("repertorio")}
            />
          </View>
          <TextField
            testID={EDITOR_TEXT_TEST_ID}
            label={t("aiTools.essayText")}
            value={text}
            onChangeText={(next) => {
              setText(next);
              setFreshResult(false);
            }}
            placeholder={t("aiTools.essayTextPlaceholder")}
            multiline
          />
          <Text style={styles.caption}>
            {t("aiTools.essayStats", { words: stats.words, paragraphs: stats.paragraphs })}
          </Text>
          {text.trim() ? (
            <View style={styles.actions}>
              <Text style={styles.label}>
                {t("essayUi.editorPrecheckSummary", {
                  ok: precheckOk,
                  total: prechecks.length,
                })}
                {[" · ", t("essayUi.editorPrecheckHint")].join("")}
              </Text>
              {prechecks.map((check) => (
                <Text key={check.id} style={styles.caption}>
                  {check.ok ? "✓" : "•"} {check.message}
                </Text>
              ))}
            </View>
          ) : null}
          <AppButton
            testID={EDITOR_CORRECT_TEST_ID}
            label={t("aiTools.essayCorrect")}
            icon="robot-outline"
            variant="primary"
            busy={busy}
            disabled={!ready}
            onPress={() => void correct()}
          />
          <NoticeSlot
            loading={busy}
            loadingLabel={
              progress ? t("aiTools.essayProgress", progress) : t("aiTools.essayCorrecting")
            }
            idle={<Text style={styles.caption}>{t("aiTools.essayPrivacy")}</Text>}
          >
            {error ? (
              <Notice
                tone="error"
                icon="alert-circle-outline"
                text={error}
                actionLabel={ready ? t("essayUi.barRetry") : undefined}
                onAction={ready ? () => void correct() : undefined}
              />
            ) : !ready && text.trim() ? (
              <Notice tone="warning" icon="information-outline" text={t("aiTools.essayTooShort")} />
            ) : null}
          </NoticeSlot>
          <Text style={styles.caption}>{t("aiTools.essayLongNote")}</Text>
        </View>
      </ScrollView>
    </GlassSheet>
  );

  const themesSheet = (
    <GlassSheet
      visible={sheet === SHEET.themes}
      onClose={() => setSheet(null)}
      closeLabel={t("essayUi.themesTitle")}
    >
      <ScrollView style={local.sheetScroll} nestedScrollEnabled>
        <View style={local.sheetStack}>
          {sheetTitle(t("essayUi.themesTitle"))}
          <Text style={styles.body}>{t("essayUi.themesBody")}</Text>
          <AppButton
            testID={THEMES_DRAW_TEST_ID}
            label={t("essayUi.themesDraw")}
            icon="shuffle-variant"
            variant="primary"
            onPress={() => drawNewTheme(() => setSheet("editor"))}
          />
          {ESSAY_THEMES.map((entry) => {
            const selected = entry.title === themeText;
            return (
              <Pressable
                key={entry.id}
                testID={themeTestId(entry.id)}
                accessibilityRole="button"
                accessibilityLabel={t("essayUi.themeUseA11y", { theme: entry.title })}
                accessibilityState={{ selected }}
                onPress={() => chooseTheme(entry, () => setSheet("editor"))}
                android_ripple={
                  theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
                }
                style={[
                  local.themeRow,
                  {
                    backgroundColor: theme.colors.surfaceContainerLow,
                    borderRadius: theme.shape.card,
                    borderCurve: theme.effects.cornerCurve,
                    borderWidth: theme.effects.cardBorderWidth,
                    borderColor: selected ? theme.areas.ai.accent : theme.colors.outlineVariant,
                  },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text
                    style={{
                      color: theme.colors.onSurface,
                      fontSize: typography.label + 1,
                      fontWeight: "700",
                    }}
                  >
                    {entry.title}
                  </Text>
                  <Text style={styles.caption}>
                    {themeOriginLabel(entry)}
                    {entry.origin === "training" ? ` · ${t("content.essayThemeTrainingNote")}` : ""}
                    {selected ? ` · ${t("essayUi.themeSelected")}` : ""}
                  </Text>
                </View>
                {selected ? (
                  <Icon name="check-circle" size={22} color={theme.areas.ai.accent} />
                ) : (
                  <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
                )}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </GlassSheet>
  );

  const repertorioCards = showAllRepertorio ? REPERTORIO_CARDS : suggested;
  const repertorioSheet = (
    <GlassSheet
      visible={sheet === SHEET.repertorio}
      onClose={() => setSheet(null)}
      closeLabel={t("essayUi.repertorioTitle")}
    >
      <ScrollView style={local.sheetScroll} nestedScrollEnabled>
        <View style={local.sheetStack}>
          {sheetTitle(t("essayUi.repertorioTitle"))}
          <Text style={styles.body}>{t("essayUi.repertorioBody")}</Text>
          {repertorioCards.map((card) => (
            <View key={card.id} style={styles.subCard}>
              <Text style={styles.label}>{card.title}</Text>
              <Text style={styles.body}>{card.summary}</Text>
              <Text style={styles.caption}>{card.useHint}</Text>
            </View>
          ))}
          <AppButton
            testID={REPERTORIO_ALL_TEST_ID}
            label={t(showAllRepertorio ? "essayUi.repertorioLess" : "essayUi.repertorioAll")}
            icon="bookshelf"
            variant="tonal"
            onPress={() => setShowAllRepertorio((value) => !value)}
          />
          <SectionHeader title={t("essayUi.c5ChecklistLabel")} icon="check-circle-outline" />
          {C5_CHECKLIST.map((item) => (
            <Text key={item.id} style={styles.body}>
              {["•", item.label].join(" ")}
            </Text>
          ))}
        </View>
      </ScrollView>
    </GlassSheet>
  );

  const historySheet = (
    <GlassSheet
      visible={sheet === SHEET.history}
      onClose={() => setSheet(null)}
      closeLabel={t("essayUi.historyTitle")}
    >
      <ScrollView style={local.sheetScroll} nestedScrollEnabled>
        <View style={local.sheetStack}>
          {sheetTitle(t("essayUi.historyTitle"))}
          {evolution && evolution.count > 1 ? (
            <Text style={styles.caption}>
              {t("essayUi.historyEvolutionLine", {
                first: evolution.firstTotal,
                latest: evolution.latestTotal,
                count: evolution.count,
              })}
            </Text>
          ) : null}
          {history.length === 0 ? (
            <EmptyState
              icon="file-document-edit-outline"
              title={t("essayUi.historyEmptyTitle")}
              body={t("essayUi.historyEmptyBody")}
              actionLabel={t("essayUi.historyEmptyAction")}
              actionIcon="pencil-outline"
              onAction={startWriting}
            />
          ) : (
            history.map((essay) => {
              const expanded = expandedHistoryId === essay.id;
              return (
                <View key={essay.id} style={styles.subCard}>
                  <Text style={styles.label}>{essay.theme ?? t("aiTools.essayTitle")}</Text>
                  <View style={styles.rowActions}>
                    <Chip
                      label={new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(
                        new Date(essay.createdAt),
                      )}
                      icon="calendar"
                    />
                    {essay.correction ? (
                      <Chip
                        label={t("aiTools.essayTotal", { total: essay.correction.total })}
                        icon="target"
                        tone="success"
                      />
                    ) : (
                      <Chip
                        label={t("essayUi.historyUncorrected")}
                        icon="clock-alert-outline"
                        tone="warning"
                      />
                    )}
                  </View>
                  <View style={styles.rowActions}>
                    <AppButton
                      testID={historyToggleTestId(essay.id)}
                      label={t(expanded ? "essayUi.historyHideText" : "essayUi.historyViewText")}
                      icon="chevron-down"
                      expanded={expanded}
                      variant="tonal"
                      compact
                      onPress={() => setExpandedHistoryId(expanded ? null : essay.id)}
                    />
                    {essay.correction ? (
                      <AppButton
                        label={t("essayUi.heroDetails")}
                        icon="target"
                        variant="secondary"
                        compact
                        onPress={() => openDetail(essay)}
                      />
                    ) : null}
                    <AppButton
                      label={t("aiTools.essayRecorrect")}
                      icon="refresh"
                      variant="secondary"
                      compact
                      busy={busy}
                      onPress={() => void correct(essay)}
                    />
                    <AppButton
                      label={t("aiTools.essayDelete")}
                      icon="trash-can-outline"
                      variant="danger"
                      compact
                      onPress={() => remove(essay)}
                    />
                  </View>
                  {expanded ? (
                    <View style={styles.actions}>
                      <Text style={styles.body}>{essay.text}</Text>
                      {essay.correction ? correctionDetail(essay) : null}
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </GlassSheet>
  );

  const detailSheet = (
    <GlassSheet
      visible={sheet === SHEET.detail}
      onClose={() => setSheet(null)}
      closeLabel={t("essayUi.detailTitle")}
    >
      <ScrollView style={local.sheetScroll} nestedScrollEnabled>
        <View style={local.sheetStack}>
          {sheetTitle(t("essayUi.detailTitle"))}
          {detailEssay ? (
            <>
              <Text style={styles.caption}>
                {detailEssay.theme
                  ? t("essayUi.detailTheme", { theme: detailEssay.theme })
                  : t("essayUi.detailNoTheme")}
              </Text>
              {detailEssay.correction ? (
                correctionDetail(detailEssay)
              ) : (
                <EmptyState
                  icon="clock-alert-outline"
                  title={t("essayUi.historyUncorrected")}
                  body={t("essayUi.historyEmptyBody")}
                  actionLabel={t("aiTools.essayRecorrect")}
                  actionIcon="refresh"
                  onAction={() => void correct(detailEssay)}
                />
              )}
            </>
          ) : null}
        </View>
      </ScrollView>
    </GlassSheet>
  );

  const rewriteEssay = detailEssay?.correction ? detailEssay : latest;
  const rewriteAttempt = rewriteEssay ? (rewriteAttempts[rewriteEssay.id] ?? "") : "";
  const rewriteRevealedNow = rewriteEssay ? rewriteRevealed[rewriteEssay.id] === true : false;
  const modelVisible = essayRewriteModelVisible({
    attempt: rewriteAttempt,
    revealed: rewriteRevealedNow,
  });
  const rewriteSheet = (
    <GlassSheet
      visible={sheet === SHEET.rewrite}
      onClose={() => setSheet(null)}
      closeLabel={
        rewriteEssay?.correction
          ? t("essayUi.rewriteTitle", {
              index: rewriteEssay.correction.weakestParagraph.index,
            })
          : t("essayUi.heroRewrite")
      }
    >
      <ScrollView style={local.sheetScroll} nestedScrollEnabled>
        <View style={local.sheetStack}>
          {rewriteEssay?.correction ? (
            <>
              {sheetTitle(
                t("essayUi.rewriteTitle", {
                  index: rewriteEssay.correction.weakestParagraph.index,
                }),
              )}
              <Text style={styles.label}>{t("essayUi.rewriteOriginalLabel")}</Text>
              <View style={styles.subCard}>
                <Text style={styles.body}>
                  {essayParagraphAt(
                    rewriteEssay.text,
                    rewriteEssay.correction.weakestParagraph.index,
                  )}
                </Text>
              </View>
              <TextField
                testID={REWRITE_ATTEMPT_TEST_ID}
                label={t("essayUi.rewriteAttemptLabel")}
                value={rewriteAttempt}
                onChangeText={(next) =>
                  setRewriteAttempts((current) => ({ ...current, [rewriteEssay.id]: next }))
                }
                placeholder={t("essayUi.rewriteAttemptPlaceholder")}
                {...(essayRewriteAttemptReady(rewriteAttempt)
                  ? {}
                  : {
                      helper: t("essayUi.rewriteAttemptHint", {
                        min: ESSAY_REWRITE_MIN_CHARS,
                      }),
                    })}
                multiline
              />
              {!modelVisible ? (
                <AppButton
                  testID={REWRITE_REVEAL_TEST_ID}
                  label={t("essayUi.rewriteReveal")}
                  icon="eye-outline"
                  variant="primary"
                  disabled={!essayRewriteAttemptReady(rewriteAttempt)}
                  onPress={() =>
                    setRewriteRevealed((current) => ({ ...current, [rewriteEssay.id]: true }))
                  }
                />
              ) : (
                <View style={styles.actions}>
                  <Text style={styles.label}>{t("essayUi.rewriteModelLabel")}</Text>
                  <View style={styles.subCard}>
                    <RichText
                      text={rewriteEssay.correction.weakestParagraph.rewrite}
                      style={styles.body}
                    />
                  </View>
                  <RichText
                    text={[
                      t("aiTools.essayRewriteWhy"),
                      rewriteEssay.correction.weakestParagraph.why,
                    ].join(" ")}
                    style={styles.body}
                  />
                  <AppButton
                    label={t("essayUi.rewriteDone")}
                    icon="target"
                    variant="tonal"
                    onPress={() => openDetail(rewriteEssay)}
                  />
                </View>
              )}
            </>
          ) : (
            <EmptyState
              icon="file-document-edit-outline"
              title={t("essayUi.historyEmptyTitle")}
              body={t("essayUi.historyEmptyBody")}
              actionLabel={t("essayUi.historyEmptyAction")}
              actionIcon="pencil-outline"
              onAction={startWriting}
            />
          )}
        </View>
      </ScrollView>
    </GlassSheet>
  );

  const infoSheet = (
    <GlassSheet
      visible={sheet === SHEET.info}
      onClose={() => setSheet(null)}
      closeLabel={t("essayUi.infoTitle")}
      bodyDraggable
    >
      <View style={local.sheetStack}>
        {sheetTitle(t("essayUi.infoTitle"))}
        <Text style={styles.body}>{t("essayUi.infoBody1")}</Text>
        <Text style={styles.body}>{t("essayUi.infoBody2")}</Text>
        <Text style={styles.body}>{t("essayUi.infoBody3")}</Text>
      </View>
    </GlassSheet>
  );

  /* Surface -------------------------------------------------------------- */

  if (loaded && loadFailed && history.length === 0 && heroKind === "first") {
    return (
      <View style={styles.sections}>
        <EmptyState
          icon="alert-circle-outline"
          title={t("essayUi.loadFailedTitle")}
          body={t("essayUi.loadFailedBody")}
          actionLabel={t("essayUi.loadRetry")}
          actionIcon="refresh"
          onAction={() => void refresh()}
        />
        {hero}
        {firstTime}
        {editorSheet}
        {themesSheet}
        {repertorioSheet}
        {historySheet}
        {detailSheet}
        {rewriteSheet}
        {infoSheet}
      </View>
    );
  }

  return (
    <View style={styles.sections}>
      {/* Meta + rule ⓘ: the Screen title already names the screen. */}
      <View style={local.topRow}>
        <Text style={[styles.caption, { flexShrink: 1 }]}>
          {heroKind === "first"
            ? t("essayUi.metaFirst")
            : heroKind === "correction"
              ? t("essayUi.metaCorrection")
              : t("essayUi.metaEstimate")}
        </Text>
        <Pressable
          testID={INFO_TEST_ID}
          accessibilityRole="button"
          accessibilityLabel={t("essayUi.infoLabel")}
          onPress={() => setSheet("info")}
          android_ripple={
            theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
          }
          style={[local.infoButton, { backgroundColor: theme.colors.surfaceContainerHighest }]}
        >
          <Icon name="information-outline" size={22} color={theme.colors.onSurface} />
        </Pressable>
      </View>

      {error && sheet === null ? (
        <Notice
          tone="error"
          icon="alert-circle-outline"
          text={error}
          actionLabel={ready ? t("essayUi.barRetry") : t("essayUi.barContinue")}
          onAction={ready ? () => void correct() : startWriting}
        />
      ) : null}

      {hero}

      {heroKind === "draft" ? competencyStrip : null}
      {heroKind === "correction" ? competencyBars : null}
      {heroKind === "first" ? firstTime : heroKind === "correction" ? correctionGrid : doNowGrid}

      {editorSheet}
      {themesSheet}
      {repertorioSheet}
      {historySheet}
      {detailSheet}
      {rewriteSheet}
      {infoSheet}
    </View>
  );
}

const local = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 48,
  },
  infoButton: {
    width: 48,
    height: 48,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
  },
  strip: { flexDirection: "row", paddingHorizontal: 6, paddingVertical: 10 },
  stripCell: {
    flex: 1,
    minWidth: 0,
    minHeight: 64,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
  },
  stripId: { fontWeight: "700" },
  barRow: { minHeight: 48, justifyContent: "center", gap: 6, paddingVertical: 4 },
  howRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  howTile: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  themeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  sheetStack: { gap: 12, paddingBottom: 8 },
  sheetScroll: { maxHeight: 640 },
});
