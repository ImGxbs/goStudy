/**
 * R1.9 ENEM essay correction: write/paste, one-tap AI correction
 * per competency (C1-C5, 0-200, INEP levels), strengths, fixes,
 * weakest-paragraph rewrite, and a persistent history that exports
 * in .studyprofile. Always labeled a formative AI estimate, never
 * an official INEP grade; the text stays local except the request.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { EssaySubmission } from "@study-platform/core";

import { essayReadyToCorrect, essayStats } from "../../refinement/ai-tools-logic";
import {
  C5_CHECKLIST,
  ESSAY_THEMES,
  REPERTORIO_CARDS,
  essayPrechecks,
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
import { useUiStore } from "../../store/ui-store";
import { usePreservedState } from "../../store/use-preserved-state";
import { useTheme } from "../../theme-context";
import { AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { EmptyState } from "../empty-state";
import { Notice, NoticeSlot, TextField, useLearningStyles } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { aiErrorText } from "./ai-tools";

const COMPETENCY_KEYS: Record<string, string> = {
  C1: "aiTools.essayCompetencyC1",
  C2: "aiTools.essayCompetencyC2",
  C3: "aiTools.essayCompetencyC3",
  C4: "aiTools.essayCompetencyC4",
  C5: "aiTools.essayCompetencyC5",
};

function CorrectionView({ essay }: { essay: EssaySubmission }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const correction = essay.correction;
  if (!correction) return null;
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
      {correction.competencies.map((competency) => (
        <View key={competency.id} style={styles.subCard}>
          <View style={[styles.rowActions, { flexWrap: "nowrap", alignItems: "center" }]}>
            <Text style={[styles.label, { flex: 1, minWidth: 0 }]}>
              {t(COMPETENCY_KEYS[competency.id] ?? competency.id)}
            </Text>
            <Chip
              label={t("aiTools.essayCompetencyScore", { score: competency.score })}
              icon="chart-bar"
              tone={
                competency.score >= 160 ? "success" : competency.score >= 80 ? "warning" : "error"
              }
            />
          </View>
          <ProgressBar
            value={competency.score / 200}
            accessibilityLabel={t("aiTools.essayCompetencyScore", { score: competency.score })}
            color={theme.colors.success}
          />
          <RichText text={competency.comment} style={styles.body} />
        </View>
      ))}
      <SectionHeader title={t("aiTools.essayStrengths")} icon="check-circle-outline" />
      {correction.strengths.map((item, index) => (
        <RichText key={index} text={["•", item].join(" ")} style={styles.body} />
      ))}
      <SectionHeader title={t("aiTools.essayFixes")} icon="pencil-outline" />
      {correction.fixes.map((item, index) => (
        <RichText key={index} text={["•", item].join(" ")} style={styles.body} />
      ))}
      <SectionHeader
        title={t("aiTools.essayWeakestTitle", { index: correction.weakestParagraph.index })}
        icon="refresh"
      />
      <View style={styles.subCard}>
        <RichText text={correction.weakestParagraph.rewrite} style={styles.body} />
      </View>
      <RichText
        text={[t("aiTools.essayRewriteWhy"), correction.weakestParagraph.why].join(" ")}
        style={styles.body}
      />
      <SectionHeader title={t("aiTools.essayOverall")} icon="message-text-outline" />
      <RichText text={correction.overallComment} style={styles.body} />
    </View>
  );
}

export function EssaySection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [themeText, setThemeText] = usePreservedState("essay:theme", "");
  const [text, setText] = usePreservedState("essay:text", "");
  const [busy, setBusy] = useState(false);
  const abort = useAbortOnUnmount();
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<EssaySubmission | null>(null);
  const [history, setHistory] = useState<EssaySubmission[]>([]);
  const [expandedId, setExpandedId] = usePreservedState<string | null>("essay:expandedId", null);
  // Pilot D1: only the touched essay animates; the previously
  // open one (and a restored expansion) settles instantly.
  const [animatedEssayId, setAnimatedEssayId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setHistory(await listEssays());
    } catch {
      setHistory([]);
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
  }, []);
  useEffect(() => {
    if (!draftLoaded.current) return;
    const timer = setTimeout(() => {
      void saveEssayDraft({ theme: themeText, text }).catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [themeText, text]);

  const stats = essayStats(text);
  const ready = essayReadyToCorrect(text);

  const correct = async (existing?: EssaySubmission) => {
    if (busy) return;
    const essayText = existing ? existing.text : text;
    if (!essayReadyToCorrect(essayText)) {
      setError(t("aiTools.essayTooShort"));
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
      setCurrent(corrected);
      await refresh();
    } catch (caught) {
      if (!isCancellation(caught)) {
        setError(`${t("aiTools.essaySavedDraft")} ${aiErrorText(caught, t)}`);
      }
      await refresh();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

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

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("aiTools.essayTitle")}
        icon="file-document-edit-outline"
        subtitle={t("aiTools.essaySubtitle")}
      />
      <Card>
        <View style={styles.actions}>
          <SectionHeader title={t("content.essayThemesTitle")} icon="format-list-bulleted" />
          <Text style={styles.caption}>{t("content.essayThemesBody")}</Text>
          <View style={styles.rowActions}>
            {ESSAY_THEMES.map((theme) => (
              <Chip
                key={theme.id}
                label={
                  theme.origin === "enem"
                    ? t("content.essayThemeEnem", { year: theme.year })
                    : t("content.essayThemeTraining")
                }
                selected={themeText === theme.title}
                onPress={() => setThemeText(theme.title)}
              />
            ))}
          </View>
          {ESSAY_THEMES.filter((theme) => theme.title === themeText).map((theme) => (
            <Text key={theme.id} style={styles.body}>
              {theme.title}
              {theme.origin === "training" ? ` (${t("content.essayThemeTrainingNote")})` : ""}
            </Text>
          ))}
        </View>
      </Card>
      <Card>
        <View style={styles.actions}>
          <TextField
            label={t("aiTools.essayTheme")}
            value={themeText}
            onChangeText={setThemeText}
            placeholder={t("aiTools.essayThemePlaceholder")}
          />
          <TextField
            label={t("aiTools.essayText")}
            value={text}
            onChangeText={setText}
            placeholder={t("aiTools.essayTextPlaceholder")}
            multiline
          />
          <Text style={styles.caption}>
            {t("aiTools.essayStats", { words: stats.words, paragraphs: stats.paragraphs })}
          </Text>
          <NoticeSlot reserved={false}>
            {!ready && text.trim() ? (
              <Notice tone="warning" icon="information-outline" text={t("aiTools.essayTooShort")} />
            ) : null}
          </NoticeSlot>
          {text.trim() ? (
            <View style={styles.actions}>
              <SectionHeader
                title={t("content.essayPrecheckTitle")}
                icon="clipboard-check-outline"
              />
              {essayPrechecks(text, themeText || null).map((check) => (
                <Text key={check.id} style={styles.caption}>
                  {check.ok ? "✓" : "•"} {check.message}
                </Text>
              ))}
            </View>
          ) : null}
          <AppButton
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
            {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
          </NoticeSlot>
          <Text style={styles.caption}>{t("aiTools.essayLongNote")}</Text>
        </View>
      </Card>

      <Card>
        <View style={styles.actions}>
          <SectionHeader title={t("content.repertorioTitle")} icon="bookshelf" />
          {REPERTORIO_CARDS.map((card) => (
            <View key={card.id} style={styles.subCard}>
              <Text style={styles.label}>{card.title}</Text>
              <Text style={styles.body}>{card.summary}</Text>
              <Text style={styles.caption}>{card.useHint}</Text>
            </View>
          ))}
          <SectionHeader title={t("content.c5Title")} icon="check-circle-outline" />
          {C5_CHECKLIST.map((item) => (
            <Text key={item.id} style={styles.body}>
              {item.label}
            </Text>
          ))}
        </View>
      </Card>

      {current?.correction ? (
        <Card>
          <CorrectionView essay={current} />
        </Card>
      ) : null}

      <SectionHeader title={t("aiTools.essayHistory")} icon="history" />
      {history.length === 0 ? (
        <EmptyState
          icon="file-document-edit-outline"
          title={t("aiTools.essayHistory")}
          body={t("aiTools.essayHistoryEmpty")}
        />
      ) : (
        history.map((essay) => {
          const expanded = expandedId === essay.id;
          return (
            <Card key={essay.id}>
              <View style={styles.actions}>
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
                      label={t("aiTools.essayUncorrected")}
                      icon="clock-alert-outline"
                      tone="warning"
                    />
                  )}
                </View>
                <View style={styles.rowActions}>
                  <AppButton
                    label={t(expanded ? "ui.showLess" : "ui.showMore")}
                    icon="chevron-down"
                    expanded={expanded}
                    animateExpanded={animatedEssayId === essay.id}
                    variant="tonal"
                    onPress={() => {
                      setAnimatedEssayId(essay.id);
                      setExpandedId(expanded ? null : essay.id);
                    }}
                  />
                  <AppButton
                    label={t("aiTools.essayRecorrect")}
                    icon="refresh"
                    variant="secondary"
                    busy={busy}
                    onPress={() => void correct(essay)}
                  />
                  <AppButton
                    label={t("aiTools.essayDelete")}
                    icon="trash-can-outline"
                    variant="danger"
                    onPress={() => remove(essay)}
                  />
                </View>
                <AccordionReveal
                  expanded={expanded}
                  animate={animatedEssayId === essay.id}
                  spacing={theme.spacing.sm}
                  contentStyle={{ gap: theme.spacing.sm }}
                >
                  <View style={styles.subCard}>
                    <Text style={styles.body}>{essay.text}</Text>
                  </View>
                  <CorrectionView essay={essay} />
                </AccordionReveal>
              </View>
            </Card>
          );
        })
      )}
    </View>
  );
}
