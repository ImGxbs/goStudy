/**
 * Lei seca B+ "Letra da lei, sem spoiler" (Gabriel chose B+,
 * 2026-12-29), replacing the 0.1 exercise-first surface:
 *
 * 1. Hero = article of the day in reading typography (excerpt
 *    teaser), anti-spoiler chip, "Ler artigo" + "Treinar outros".
 *    The hero article never falls in today's training — seeing the
 *    letter is seeing the answer. First use starts at CF art. 5º
 *    with "Como funciona" in 3 lines, no zero wall.
 * 2. Reading sheet: official excerpt, gloss "Em uma frase", full
 *    text at Planalto, seal "Lido — fora do treino de hoje".
 *    Opening it marks the article read (persisted device-local
 *    per profile); it returns to training another day.
 * 3. Grade by law (Constituição/Penal/Civil/Leis 9.784 e 8.429)
 *    with real "N lidos" + bar; tapping lists that law's articles
 *    to read and offers training the law (honest count, today's
 *    reads excluded). "Próximo não lido" is picked by the app.
 * 4. Two paths, no guilt: read (hero) or train direct (fixed bar
 *    "Treinar 10" above the island, focus-owned, never leaks).
 *    The bar names the exclusion ("10 artigos · sem o art. 37").
 * 5. Session keeps the motor's 3 deterministic kinds; answer,
 *    gloss and full text only after the attempt; no area chips
 *    inside the session, so progress is never silently discarded;
 *    the end offers the next step (read next / train again / back).
 *
 * Honest coverage on screen: 16 official articles, starter pack,
 * not the full codes, Planalto source, offline. Glass only on the
 * floating layer (bar + GlassSheet); content is tonal/opaque theme
 * material. Island untouched; the Screen shell title is the only
 * "Lei seca" heading.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { localDateKey } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import {
  LEI_SECA_ARTICLES,
  type LeiSecaArticle,
  type LeiSecaExercise,
} from "../../content/slice6-logic";
import { deviceTimeZone } from "../../services/planning-logic";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { gradeRows } from "../catalog/catalog-home-logic";
import { GlassSheet } from "../glass-sheet";
import { GradientSurface } from "../gradient-surface";
import { Icon, type IconName } from "../icon";
import { Notice } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { HubSkeleton } from "../skeleton";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  EMPTY_LEI_SECA_READING,
  leiSecaArticleShort,
  leiSecaExcludedTodayIds,
  leiSecaExcerptTeaser,
  leiSecaIsFirstUse,
  leiSecaLawOf,
  leiSecaNextUnread,
  leiSecaProgressByLaw,
  leiSecaReadCount,
  leiSecaSessionSize,
  leiSecaTrainingSession,
  markLeiSecaRead,
  resolveLeiSecaArticleOfDay,
  type LeiSecaLawId,
  type LeiSecaReadingState,
} from "./lei-seca-logic";
import {
  loadLeiSecaReading,
  peekLeiSecaReading,
  saveLeiSecaReading,
} from "./lei-seca-reading-service";

interface LeiSecaSessionState {
  exercises: LeiSecaExercise[];
  index: number;
  chosen: number | null;
  score: number;
}

export interface LeiSecaSectionProps {
  /** Injected in tests; undefined loads the persisted record. */
  initialReading?: LeiSecaReadingState;
  /** Injected in tests; undefined is the device-local today. */
  todayKey?: string;
}

const DOT_SEPARATOR = " · ";
const CHEVRON = "›";
const EXTERNAL_ARROW = "↗";
const CHECK = "✓";
const quote = (text: string) => `“${text}”`;
const HERO_TEST_ID = "lei-seca-hero";
const READ_HERO_TEST_ID = "lei-seca-read-hero";
const TRAIN_OTHERS_TEST_ID = "lei-seca-train-others";
const NEXT_UNREAD_TEST_ID = "lei-seca-next-unread";
const EXIT_TEST_ID = "lei-seca-exit";
const DONE_READ_NEXT_TEST_ID = "lei-seca-done-read-next";
const DONE_AGAIN_TEST_ID = "lei-seca-done-again";
const DONE_BACK_TEST_ID = "lei-seca-done-back";
const OPEN_SOURCE_TEST_ID = "lei-seca-open-source";
const SHEET_TRAIN_TEST_ID = "lei-seca-sheet-train-others";
const TRAIN_LAW_TEST_ID = "lei-seca-train-law";
const BAR_TEST_ID = "lei-seca-bar";
const lawTestId = (id: LeiSecaLawId) => `lei-seca-law-${id}`;
const articleTestId = (id: string) => `lei-seca-article-${id}`;
const optionTestId = (index: number) => `lei-seca-option-${index}`;
const optionKey = (exerciseId: string, index: number) => `${exerciseId}-${index}`;

const LAW_ICON: Record<LeiSecaLawId, IconName> = {
  constituicao: "scale-balance",
  penal: "gavel",
  civil: "handshake-outline",
  leis: "bank-outline",
};

export function LeiSecaSection(props: LeiSecaSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const todayKey = props.todayKey ?? localDateKey(new Date(), deviceTimeZone());

  const [reading, setReading] = useState<LeiSecaReadingState>(
    () => props.initialReading ?? peekLeiSecaReading() ?? EMPTY_LEI_SECA_READING,
  );
  const [loaded, setLoaded] = useState(
    () => props.initialReading !== undefined || peekLeiSecaReading() !== null,
  );
  const [session, setSession] = useState<LeiSecaSessionState | null>(null);
  const [readingArticle, setReadingArticle] = useState<LeiSecaArticle | null>(null);
  const [returnLaw, setReturnLaw] = useState<LeiSecaLawId | null>(null);
  const [lawSheet, setLawSheet] = useState<LeiSecaLawId | null>(null);
  const [lastReadId, setLastReadId] = useState<string | null>(null);

  useEffect(() => {
    if (props.initialReading !== undefined) return;
    let alive = true;
    loadLeiSecaReading()
      .then((state) => {
        if (!alive) return;
        setReading(state);
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
    // Load once on mount; the record is section-owned afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hero = useMemo(
    () => resolveLeiSecaArticleOfDay(reading, todayKey).article,
    [reading, todayKey],
  );
  const firstUse = leiSecaIsFirstUse(reading);
  const readCount = leiSecaReadCount(reading);
  const total = LEI_SECA_ARTICLES.length;
  const excludedIds = leiSecaExcludedTodayIds(reading, todayKey, hero.id);
  const sessionSize = leiSecaSessionSize(reading, todayKey, hero.id);
  const nextUnread = leiSecaNextUnread(reading, hero.id);
  const progressByLaw = leiSecaProgressByLaw(reading);

  const lawName = (id: LeiSecaLawId): string =>
    t(
      id === "constituicao"
        ? "leiSecaUi.lawConstituicao"
        : id === "penal"
          ? "leiSecaUi.lawPenal"
          : id === "civil"
            ? "leiSecaUi.lawCivil"
            : "leiSecaUi.lawLeis",
    );
  const lawArea = (id: LeiSecaLawId): AreaTokens =>
    id === "constituicao"
      ? theme.areas.home
      : id === "penal"
        ? theme.areas.practice
        : id === "civil"
          ? theme.areas.planning
          : theme.areas.settings;
  const areaName = (article: LeiSecaArticle): string =>
    t(
      article.area === "constitucional"
        ? "leiSecaUi.areaConstitucional"
        : article.area === "administrativo"
          ? "leiSecaUi.areaAdministrativo"
          : article.area === "penal"
            ? "leiSecaUi.areaPenal"
            : "leiSecaUi.areaCivil",
    );

  /** Persist a record change, pinning today's hero with it so
   * reading the hero never swaps it mid-day. */
  const applyReading = (next: LeiSecaReadingState) => {
    const pinned =
      next.hero?.dateKey === todayKey
        ? next
        : { ...next, hero: { dateKey: todayKey, articleId: hero.id } };
    setReading(saveLeiSecaReading(pinned));
  };

  const openReading = (article: LeiSecaArticle, fromLaw: LeiSecaLawId | null = null) => {
    // The excerpt is on screen: that is reading, and the
    // anti-spoiler exclusion starts now.
    applyReading(markLeiSecaRead(reading, article.id, todayKey));
    setLastReadId(article.id);
    setReturnLaw(fromLaw);
    setLawSheet(null);
    setReadingArticle(article);
  };

  const closeReading = () => {
    setReadingArticle(null);
    if (returnLaw) setLawSheet(returnLaw);
    setReturnLaw(null);
  };

  const startTraining = (lawId?: LeiSecaLawId) => {
    const exercises = leiSecaTrainingSession({
      seed: `leiseca:${todayKey}:${Date.now()}`,
      state: reading,
      dateKey: todayKey,
      heroArticleId: hero.id,
      lawId,
    });
    if (exercises.length === 0) return;
    setReadingArticle(null);
    setReturnLaw(null);
    setLawSheet(null);
    setLastReadId(null);
    setSession({ exercises, index: 0, chosen: null, score: 0 });
  };

  const exercise = session?.exercises[session.index] ?? null;
  const finished = session !== null && session.index >= session.exercises.length;

  const advanceSession = () => {
    if (!session || session.chosen === null) return;
    setSession({ ...session, index: session.index + 1, chosen: null });
  };

  /* Fixed bar above the island (focus-owned, pathname-scoped). */
  const barActionRef = useRef<() => void>(() => undefined);
  const excludedLabel =
    excludedIds.length === 1
      ? t("leiSecaUi.barSubtitleExcluded", {
          count: sessionSize,
          article: leiSecaArticleShort(hero).toLowerCase(),
        })
      : t("leiSecaUi.barSubtitleExcludedMany", {
          count: sessionSize,
          excluded: excludedIds.length,
        });
  const bar = !loaded
    ? null
    : session && !finished && exercise
      ? {
          title: t("leiSecaUi.progress", {
            current: session.index + 1,
            total: session.exercises.length,
          }),
          subtitle:
            session.chosen === null
              ? t("answerSessionUi.incompleteChoose")
              : t("leiSecaUi.barSubtitleReview"),
          action:
            session.index + 1 >= session.exercises.length
              ? t("leiSecaUi.seeResult")
              : t("leiSecaUi.next"),
          disabled: session.chosen === null,
          onPress: advanceSession,
        }
      : session && finished
        ? {
            title: t("leiSecaUi.doneTitle"),
            subtitle: t("leiSecaUi.doneScore", {
              score: session.score,
              total: session.exercises.length,
            }),
            action: nextUnread ? t("leiSecaUi.readNext") : t("leiSecaUi.trainAgain"),
            disabled: false,
            onPress: () => {
              if (nextUnread) {
                setSession(null);
                openReading(nextUnread);
              } else {
                startTraining();
              }
            },
          }
        : sessionSize === 0
          ? {
              title: t("leiSecaUi.barTitleAllReadToday"),
              subtitle: t("leiSecaUi.barSubtitleAllReadToday"),
              action: t("leiSecaUi.barActionTomorrow"),
              disabled: true,
              onPress: () => undefined,
            }
          : {
              title: firstUse
                ? t("leiSecaUi.barTitleFirst")
                : lastReadId
                  ? t("leiSecaUi.barTitleNeighbors")
                  : t("leiSecaUi.barTitleReady"),
              subtitle: excludedLabel,
              action: t("leiSecaUi.trainCount", { count: sessionSize }),
              disabled: false,
              onPress: () => startTraining(),
            };
  barActionRef.current = bar?.onPress ?? (() => undefined);
  const chrome = useMemo<QuestionChrome | null>(
    () =>
      bar
        ? {
            pathname: "/practice",
            hideHeader: false,
            footer: {
              label: bar.action,
              actionLabel: bar.action,
              actionIcon: "play",
              summaryTitle: bar.title,
              summarySubtitle: bar.subtitle,
              busy: false,
              disabled: bar.disabled,
              testID: BAR_TEST_ID,
              onPress: () => barActionRef.current(),
            },
          }
        : null,
    // bar is rebuilt every render; its display fields are the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bar?.title, bar?.subtitle, bar?.action, bar?.disabled],
  );
  useOwnedQuestionChrome(chrome);

  if (!loaded) return <HubSkeleton />;

  const heroArea = theme.areas.home;
  const lawSheetProgress = lawSheet
    ? (progressByLaw.find((law) => law.id === lawSheet) ?? null)
    : null;
  const lawTrainSize = lawSheet ? leiSecaSessionSize(reading, todayKey, hero.id, lawSheet) : 0;

  const heroButton = (testID: string, label: string, primary: boolean, onPress: () => void) => (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      style={[
        styles.heroButton,
        primary
          ? { backgroundColor: heroArea.onContainer }
          : {
              backgroundColor: heroArea.glassSurface,
              borderWidth: 1,
              borderColor: heroArea.glassBorder,
            },
      ]}
    >
      <Text
        style={[
          styles.heroButtonText,
          { color: primary ? heroArea.container : heroArea.onContainer },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );

  const hub = (
    <View style={styles.sections}>
      {/* Hero: article of the day, reading typography, anti-spoiler. */}
      <Card area={heroArea} decorativeIcon="scale-balance">
        <View style={styles.heroTexts} testID={HERO_TEST_ID}>
          <Text style={[styles.heroEyebrow, { color: heroArea.onContainerMuted }]}>
            {(firstUse
              ? t("leiSecaUi.heroFirstEyebrow")
              : t("leiSecaUi.heroEyebrow", {
                  law: lawName(leiSecaLawOf(hero)),
                  article: leiSecaArticleShort(hero),
                })
            ).toUpperCase()}
          </Text>
          {firstUse ? (
            <Text
              accessibilityRole="header"
              style={[
                styles.heroTitle,
                { color: heroArea.onContainer, fontSize: typography.title },
              ]}
            >
              {t("leiSecaUi.heroFirstTitle", {
                law: lawName(leiSecaLawOf(hero)),
                article: leiSecaArticleShort(hero),
              })}
            </Text>
          ) : null}
          <Text
            style={[
              styles.heroQuote,
              {
                color: heroArea.onContainer,
                fontSize: typography.questionStem + 2,
                lineHeight: (typography.questionStem + 2) * 1.35,
              },
            ]}
          >
            {quote(leiSecaExcerptTeaser(hero))}
          </Text>
          <View
            style={[styles.chip, { backgroundColor: theme.colors.warningContainer }]}
            accessibilityLabel={firstUse ? t("leiSecaUi.chipFirst") : t("leiSecaUi.chipNoSpoiler")}
          >
            <Icon name="eye-off-outline" size={15} color={theme.colors.warning} />
            <Text style={[styles.chipText, { color: theme.colors.warning }]}>
              {firstUse ? t("leiSecaUi.chipFirst") : t("leiSecaUi.chipNoSpoiler")}
            </Text>
          </View>
          <View style={styles.heroButtons}>
            {heroButton(
              READ_HERO_TEST_ID,
              firstUse ? t("leiSecaUi.readFirst") : t("leiSecaUi.readArticle"),
              true,
              () => openReading(hero),
            )}
            {!firstUse
              ? heroButton(TRAIN_OTHERS_TEST_ID, t("leiSecaUi.trainOthers"), false, () =>
                  startTraining(),
                )
              : null}
          </View>
        </View>
      </Card>

      {firstUse ? (
        <View style={styles.howBlock}>
          <Text style={[styles.sectionLabel, { color: theme.colors.onSurfaceMuted }]}>
            {t("leiSecaUi.howTitle").toUpperCase()}
          </Text>
          {[t("leiSecaUi.how1"), t("leiSecaUi.how2"), t("leiSecaUi.how3")].map((line, index) => (
            <View
              key={line}
              style={[
                styles.howRow,
                {
                  backgroundColor: theme.colors.surfaceContainerLow,
                  borderRadius: theme.shape.card,
                  borderCurve: theme.effects.cornerCurve,
                  borderWidth: theme.effects.cardBorderWidth,
                  borderColor: theme.colors.outlineVariant,
                },
              ]}
            >
              <Text style={[styles.howNumber, { color: theme.areas.settings.accent }]}>
                {index + 1}
              </Text>
              <Text style={[styles.howText, { color: theme.colors.onSurface }]}>{line}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Grade by law: real reading progress, tap lists articles.
          First use teaches instead (sketch state 3) — no zero wall. */}
      {!firstUse ? (
        <View style={styles.gradeBlock}>
          <View style={styles.gradeHeader}>
            <Text style={[styles.sectionLabel, { color: theme.colors.onSurfaceMuted }]}>
              {t("leiSecaUi.gradeTitle").toUpperCase()}
            </Text>
            <Text style={[styles.gradeCount, { color: theme.colors.onSurfaceMuted }]}>
              {t("leiSecaUi.gradeCount", { count: readCount, read: readCount, total })}
            </Text>
          </View>
          {gradeRows(progressByLaw).map((row, rowIndex) => (
            <View key={rowIndex} style={styles.gradeRow}>
              {row.map((law) => {
                const area = lawArea(law.id);
                return (
                  <View key={law.id} style={styles.gradeCell}>
                    <GradientSurface
                      area={area}
                      decorativeIcon={LAW_ICON[law.id]}
                      emphasis="supporting"
                      style={styles.gradeSurface}
                    >
                      <Pressable
                        testID={lawTestId(law.id)}
                        onPress={() => setLawSheet(law.id)}
                        accessibilityRole="button"
                        accessibilityLabel={t("leiSecaUi.lawCardA11y", {
                          law: lawName(law.id),
                          total: law.total,
                          read: law.read,
                        })}
                        android_ripple={
                          theme.components.stateLayer
                            ? { color: theme.colors.statePressed }
                            : undefined
                        }
                        style={styles.gradeTile}
                      >
                        <Icon name={LAW_ICON[law.id]} size={22} color={area.accent} />
                        <View style={styles.gradeTexts}>
                          <Text
                            style={[styles.gradeName, { color: area.onContainer }]}
                            numberOfLines={2}
                          >
                            {lawName(law.id)}
                          </Text>
                          <Text
                            style={[styles.gradeMeta, { color: area.onContainerMuted }]}
                            numberOfLines={1}
                          >
                            {t("leiSecaUi.lawMeta", { total: law.total })}
                            {DOT_SEPARATOR}
                            {t("leiSecaUi.lawRead", { count: law.read })}
                          </Text>
                        </View>
                        <ProgressBar
                          value={law.total === 0 ? 0 : law.read / law.total}
                          color={area.accent}
                          accessibilityLabel={t("leiSecaUi.lawCardA11y", {
                            law: lawName(law.id),
                            total: law.total,
                            read: law.read,
                          })}
                        />
                      </Pressable>
                    </GradientSurface>
                  </View>
                );
              })}
              {row.length === 1 ? <View style={styles.gradeCell} /> : null}
            </View>
          ))}
          {nextUnread ? (
            <Pressable
              testID={NEXT_UNREAD_TEST_ID}
              onPress={() => openReading(nextUnread)}
              accessibilityRole="button"
              accessibilityLabel={t("leiSecaUi.nextUnread", {
                law: lawName(leiSecaLawOf(nextUnread)),
                article: leiSecaArticleShort(nextUnread),
              })}
              android_ripple={
                theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
              }
              style={styles.nextUnreadRow}
            >
              <Text style={[styles.nextUnreadText, { color: theme.colors.primary }]}>
                {t("leiSecaUi.nextUnread", {
                  law: lawName(leiSecaLawOf(nextUnread)),
                  article: leiSecaArticleShort(nextUnread),
                })}{" "}
                {CHEVRON}
              </Text>
            </Pressable>
          ) : (
            <Text style={[styles.honestLine, { color: theme.colors.onSurfaceMuted }]}>
              {t("leiSecaUi.allReadNote", { total })}
            </Text>
          )}
        </View>
      ) : null}

      <Text style={[styles.honestLine, { color: theme.colors.onSurfaceMuted }]}>
        {t("leiSecaUi.coverage", { count: total })}
        {DOT_SEPARATOR}
        {t("leiSecaUi.packNote")}
      </Text>
    </View>
  );

  const reviewText =
    session && exercise && session.chosen !== null
      ? `${session.chosen === exercise.correctIndex ? t("leiSecaUi.correct") : t("leiSecaUi.wrong")}. ${exercise.explanation}`
      : "";

  const sessionView =
    session && !finished && exercise ? (
      <View style={styles.sections}>
        <View style={styles.sessionHeader}>
          <Text style={[styles.sessionProgress, { color: theme.colors.onSurfaceMuted }]}>
            {t("leiSecaUi.progress", {
              current: session.index + 1,
              total: session.exercises.length,
            })}
            {DOT_SEPARATOR}
            {exercise.kind === "cloze"
              ? t("leiSecaUi.kindCloze")
              : exercise.kind === "true_false"
                ? t("leiSecaUi.kindTrueFalse")
                : t("leiSecaUi.kindMatching")}
          </Text>
          <Pressable
            testID={EXIT_TEST_ID}
            onPress={() => setSession(null)}
            accessibilityRole="button"
            accessibilityLabel={t("leiSecaUi.exitSession")}
            android_ripple={
              theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
            }
            style={styles.exitButton}
          >
            <Text style={[styles.exitText, { color: theme.colors.primary }]}>
              {t("leiSecaUi.exitSession")}
            </Text>
          </Pressable>
        </View>
        <Card>
          <View style={styles.exerciseStack}>
            <Text
              style={[
                styles.prompt,
                {
                  color: theme.colors.onSurface,
                  fontSize: typography.questionStem,
                  lineHeight: typography.questionStem * 1.45,
                },
              ]}
            >
              {exercise.prompt}
            </Text>
            {exercise.options.map((option, optionIndex) => (
              <AppButton
                key={optionKey(exercise.id, optionIndex)}
                testID={optionTestId(optionIndex)}
                label={option}
                variant={
                  session.chosen === null
                    ? "tonal"
                    : optionIndex === exercise.correctIndex
                      ? "primary"
                      : optionIndex === session.chosen
                        ? "danger"
                        : "tonal"
                }
                disabled={session.chosen !== null}
                onPress={() =>
                  setSession({
                    ...session,
                    chosen: optionIndex,
                    score: session.score + (optionIndex === exercise.correctIndex ? 1 : 0),
                  })
                }
              />
            ))}
            {session.chosen !== null ? (
              <>
                <Notice
                  tone={session.chosen === exercise.correctIndex ? "success" : "warning"}
                  icon={
                    session.chosen === exercise.correctIndex
                      ? "check-circle-outline"
                      : "information-outline"
                  }
                  text={reviewText}
                />
                <Text style={[styles.attribution, { color: theme.colors.onSurfaceMuted }]}>
                  {exercise.attribution}
                </Text>
                <AppButton
                  label={t("leiSecaUi.openSource")}
                  icon="open-in-new"
                  variant="tonal"
                  onPress={() => void Linking.openURL(exercise.sourceUrl)}
                />
              </>
            ) : null}
          </View>
        </Card>
      </View>
    ) : null;

  const doneView =
    session && finished ? (
      <View style={styles.sections}>
        <Card area={theme.areas.practice} decorativeIcon="scale-balance">
          <View style={styles.heroTexts}>
            <Text style={[styles.heroEyebrow, { color: theme.areas.practice.onContainerMuted }]}>
              {t("leiSecaUi.doneTitle").toUpperCase()}
            </Text>
            <Text
              accessibilityRole="header"
              style={[
                styles.heroTitle,
                { color: theme.areas.practice.onContainer, fontSize: typography.title },
              ]}
            >
              {t("leiSecaUi.doneScore", {
                score: session.score,
                total: session.exercises.length,
              })}
            </Text>
            <Text style={[styles.doneNote, { color: theme.areas.practice.onContainerMuted }]}>
              {t("leiSecaUi.doneNote")}
            </Text>
          </View>
        </Card>
        <View style={styles.doneActions}>
          {nextUnread ? (
            <AppButton
              testID={DONE_READ_NEXT_TEST_ID}
              label={t("leiSecaUi.readNext")}
              icon="book-open-outline"
              variant="primary"
              onPress={() => {
                setSession(null);
                openReading(nextUnread);
              }}
            />
          ) : null}
          <AppButton
            testID={DONE_AGAIN_TEST_ID}
            label={t("leiSecaUi.trainAgain")}
            icon="refresh"
            variant="tonal"
            onPress={() => startTraining()}
          />
          <AppButton
            testID={DONE_BACK_TEST_ID}
            label={t("leiSecaUi.backHub")}
            variant="ghost"
            onPress={() => setSession(null)}
          />
        </View>
      </View>
    ) : null;

  return (
    <>
      {session ? (finished ? doneView : sessionView) : hub}

      {/* Reading sheet: excerpt + gloss + Planalto + anti-spoiler seal. */}
      <GlassSheet
        visible={readingArticle !== null}
        onClose={closeReading}
        closeLabel={t("leiSecaUi.readSheetTitle")}
        bodyDraggable
      >
        {readingArticle ? (
          <View style={styles.sheetStack}>
            <Text style={[styles.sheetEyebrow, { color: theme.areas.settings.accent }]}>
              {`${lawName(leiSecaLawOf(readingArticle))} · ${areaName(readingArticle)}`.toUpperCase()}
            </Text>
            <Text
              accessibilityRole="header"
              style={[
                styles.sheetTitle,
                { color: theme.colors.onSurface, fontSize: typography.heading },
              ]}
            >
              {readingArticle.article}
            </Text>
            <Text
              style={[
                styles.sheetExcerpt,
                {
                  color: theme.colors.onSurface,
                  fontSize: typography.questionStem,
                  lineHeight: typography.questionStem * 1.55,
                },
              ]}
            >
              {quote(readingArticle.excerpt)}
            </Text>
            <View
              style={[
                styles.glossBox,
                {
                  backgroundColor: theme.colors.successContainer,
                  borderRadius: theme.shape.card,
                  borderCurve: theme.effects.cornerCurve,
                },
              ]}
            >
              <Text style={[styles.glossTitle, { color: theme.colors.success }]}>
                {t("leiSecaUi.glossTitle")}
              </Text>
              <Text style={[styles.glossText, { color: theme.colors.onSurface }]}>
                {readingArticle.gloss}
              </Text>
            </View>
            <Pressable
              testID={OPEN_SOURCE_TEST_ID}
              onPress={() => void Linking.openURL(readingArticle.sourceUrl)}
              accessibilityRole="link"
              accessibilityLabel={t("leiSecaUi.openSource")}
              android_ripple={
                theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
              }
              style={styles.sourceRow}
            >
              <Text style={[styles.sourceText, { color: theme.colors.primary }]}>
                {t("leiSecaUi.openSource")} {EXTERNAL_ARROW}
              </Text>
            </Pressable>
            <View
              style={[
                styles.seal,
                {
                  backgroundColor: theme.colors.successContainer,
                  borderColor: theme.colors.success,
                },
              ]}
              accessibilityLabel={t("leiSecaUi.readSeal")}
            >
              <Text style={[styles.sealText, { color: theme.colors.success }]}>
                {CHECK} {t("leiSecaUi.readSeal")}
              </Text>
            </View>
            <Text style={[styles.sheetNote, { color: theme.colors.onSurfaceMuted }]}>
              {t("leiSecaUi.readSealNote")}
            </Text>
            {sessionSize > 0 ? (
              <AppButton
                testID={SHEET_TRAIN_TEST_ID}
                label={t("leiSecaUi.trainOthers")}
                icon="play"
                variant="primary"
                glass="prominent"
                onPress={() => startTraining()}
              />
            ) : null}
          </View>
        ) : null}
      </GlassSheet>

      {/* Law sheet: articles to read + train this law, honest count. */}
      <GlassSheet
        visible={lawSheetProgress !== null}
        onClose={() => setLawSheet(null)}
        closeLabel={lawSheet ? lawName(lawSheet) : t("leiSecaUi.gradeTitle")}
      >
        {lawSheetProgress ? (
          <View style={styles.sheetStack}>
            <Text
              accessibilityRole="header"
              style={[
                styles.sheetTitle,
                { color: theme.colors.onSurface, fontSize: typography.heading },
              ]}
            >
              {lawName(lawSheetProgress.id)}
            </Text>
            <Text style={[styles.sheetNote, { color: theme.colors.onSurfaceMuted }]}>
              {t("leiSecaUi.lawMeta", { total: lawSheetProgress.total })}
              {DOT_SEPARATOR}
              {t("leiSecaUi.lawRead", { count: lawSheetProgress.read })}
            </Text>
            <ScrollView style={styles.articleList} nestedScrollEnabled>
              <View style={styles.articleRows}>
                {lawSheetProgress.articles.map((article) => {
                  const isRead = Boolean(reading.read[article.id]);
                  const status = isRead ? t("leiSecaUi.articleRead") : t("leiSecaUi.articleUnread");
                  return (
                    <Pressable
                      key={article.id}
                      testID={articleTestId(article.id)}
                      onPress={() => openReading(article, lawSheetProgress.id)}
                      accessibilityRole="button"
                      accessibilityLabel={t("leiSecaUi.articleRowA11y", {
                        law: lawName(lawSheetProgress.id),
                        article: article.article,
                        status,
                      })}
                      android_ripple={
                        theme.components.stateLayer
                          ? { color: theme.colors.statePressed }
                          : undefined
                      }
                      style={[
                        styles.articleRow,
                        {
                          backgroundColor: theme.colors.surfaceContainerLow,
                          borderRadius: theme.shape.card,
                          borderCurve: theme.effects.cornerCurve,
                          borderWidth: theme.effects.cardBorderWidth,
                          borderColor: theme.colors.outlineVariant,
                        },
                      ]}
                    >
                      <View style={styles.articleTexts}>
                        <Text style={[styles.articleName, { color: theme.colors.onSurface }]}>
                          {article.article}
                        </Text>
                        <Text
                          style={[styles.articleStatus, { color: theme.colors.onSurfaceMuted }]}
                        >
                          {status}
                        </Text>
                      </View>
                      <Icon
                        name={isRead ? "check-circle-outline" : "book-open-outline"}
                        size={21}
                        color={isRead ? theme.colors.success : theme.colors.onSurfaceMuted}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
            {lawTrainSize > 0 ? (
              <>
                <AppButton
                  testID={TRAIN_LAW_TEST_ID}
                  label={t("leiSecaUi.trainLaw", { count: lawTrainSize })}
                  icon="play"
                  variant="primary"
                  glass="prominent"
                  onPress={() => startTraining(lawSheetProgress.id)}
                />
                <Text style={[styles.sheetNote, { color: theme.colors.onSurfaceMuted }]}>
                  {t("leiSecaUi.trainLawNote")}
                </Text>
              </>
            ) : (
              <Text style={[styles.sheetNote, { color: theme.colors.onSurfaceMuted }]}>
                {t("leiSecaUi.trainLawNone")}
              </Text>
            )}
          </View>
        ) : null}
      </GlassSheet>
    </>
  );
}

const styles = StyleSheet.create({
  sections: { gap: 16 },
  heroTexts: { gap: 10 },
  heroEyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  heroTitle: { fontWeight: "800" },
  heroQuote: { fontWeight: "600" },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 12,
    minHeight: 32,
    paddingVertical: 6,
  },
  chipText: { fontSize: 13, fontWeight: "800" },
  heroButtons: { flexDirection: "row", gap: 10 },
  heroButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  heroButtonText: { fontSize: 15, fontWeight: "800" },
  howBlock: { gap: 8 },
  sectionLabel: { fontSize: 12, fontWeight: "800", letterSpacing: 0.8 },
  howRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  howNumber: { fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  howText: { fontSize: 15, fontWeight: "600", flex: 1, minWidth: 0 },
  gradeBlock: { gap: 10 },
  gradeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  gradeCount: { fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
  gradeRow: { flexDirection: "row", gap: 10 },
  gradeCell: { flex: 1, minWidth: 0 },
  gradeSurface: { flex: 1 },
  gradeTile: { flex: 1, minHeight: 124, padding: 14, gap: 8, justifyContent: "space-between" },
  gradeTexts: { gap: 2 },
  gradeName: { fontSize: 16, fontWeight: "800" },
  gradeMeta: { fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
  nextUnreadRow: { minHeight: 48, justifyContent: "center", paddingHorizontal: 4 },
  nextUnreadText: { fontSize: 15, fontWeight: "700" },
  honestLine: { fontSize: 13, lineHeight: 18 },
  sessionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  sessionProgress: { fontSize: 14, fontWeight: "700", flex: 1, minWidth: 0 },
  exitButton: { minHeight: 48, justifyContent: "center", paddingHorizontal: 8 },
  exitText: { fontSize: 14, fontWeight: "700" },
  exerciseStack: { gap: 12 },
  prompt: { fontWeight: "600" },
  attribution: { fontSize: 13, lineHeight: 18 },
  doneNote: { fontSize: 15, lineHeight: 21 },
  doneActions: { gap: 10 },
  sheetStack: { gap: 12 },
  sheetEyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  sheetTitle: { fontWeight: "800" },
  sheetExcerpt: { fontWeight: "500" },
  glossBox: { padding: 14, gap: 4 },
  glossTitle: { fontSize: 13, fontWeight: "800" },
  glossText: { fontSize: 15, lineHeight: 21 },
  sourceRow: { minHeight: 48, justifyContent: "center" },
  sourceText: { fontSize: 15, fontWeight: "700" },
  seal: {
    alignSelf: "flex-start",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    minHeight: 36,
    justifyContent: "center",
    paddingVertical: 6,
  },
  sealText: { fontSize: 13, fontWeight: "800" },
  sheetNote: { fontSize: 14, lineHeight: 20 },
  articleList: { maxHeight: 380 },
  articleRows: { gap: 8 },
  articleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  articleTexts: { flex: 1, minWidth: 0, gap: 2 },
  articleName: { fontSize: 15, fontWeight: "700" },
  articleStatus: { fontSize: 13, fontWeight: "600" },
});
