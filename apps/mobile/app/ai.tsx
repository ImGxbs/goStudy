/**
 * Reforço automático A · Um toque (o app escolhe) — Gabriel
 * chose A, 2026-12-29, with the C composition as internal rule.
 * One vivid hero with THE reinforcement of the moment and why,
 * in real data (errors > weak point > current module > first
 * subject); grade "Por que este"; the other paths as compact
 * lines; fixed bar above the island in every state; Ajustar and
 * privacy details in GlassSheets.
 *
 * Officials first, honestly: question paths open a Fixação
 * session, whose preparation already draws official-first,
 * unseen-first, with capped AI as last resort (marked) — this
 * screen never generates questions up front. Only flashcards
 * from errors are generated here (keyless, AI-marked, gabarito
 * only in the review session after attempting). No prompt, no
 * form, no preview/review/confirm, no key in the study path.
 */
import { useFocusEffect, useRouter } from "expo-router";
import * as Network from "expo-network";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import { isAIError } from "@study-platform/ai";
import type { AreaTokens } from "@study-platform/theme";

import { Text } from "../src/components/app-text";
import { AppButton } from "../src/components/app-button";
import {
  adjustReforcoHero,
  reforcoPlan,
  type ReforcoPath,
} from "../src/components/ai/reforco-logic";
import { Card } from "../src/components/card";
import { Chip } from "../src/components/chip";
import { EmptyState } from "../src/components/empty-state";
import { GlassSheet } from "../src/components/glass-sheet";
import { GlassIconTile, GradientSurface } from "../src/components/gradient-surface";
import { HeroCard } from "../src/components/hero-card";
import { Icon, type IconName } from "../src/components/icon";
import { Notice, NoticeSlot, useLearningStyles } from "../src/components/learning/shared";
import { ListRow } from "../src/components/list-row";
import { Screen } from "../src/components/screen";
import { InlineLoading, SectionSkeleton } from "../src/components/skeleton";
import { ContentArrival, useContentArrivalSignal } from "../src/components/content-arrival";
import { useOwnedQuestionChrome } from "../src/components/use-owned-question-chrome";
import { aiErrorMessageKey } from "../src/services/ai-logic";
import { runAutomaticAiAction } from "../src/services/automatic-ai-service";
import { loadPracticeData, type PracticeData } from "../src/services/learning-service";
import { useUiStore, type QuestionChrome } from "../src/store/ui-store";
import { useTheme, useTypography } from "../src/theme-context";

const HERO_TEST_ID = "reforco-hero";
const BAR_TEST_ID = "reforco-bar";
const PRIVACY_TEST_ID = "reforco-privacy-line";
const tileTestId = (id: string) => `reforco-tile-${id}`;
const pathTestId = (id: string) => `reforco-path-${id}`;

type SheetKind = "adjust" | "privacy" | null;

export default function AiScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [data, setData] = useState<PracticeData | null>(null);
  const [loaded, setLoaded] = useState(false);
  const arrival = useContentArrivalSignal(!loaded);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [adjustSubjectId, setAdjustSubjectId] = useState<string | null>(null);
  const [adjustCount, setAdjustCount] = useState(5);
  const [offline, setOffline] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  // Leaving the screen cancels the in-flight generation.
  useEffect(() => () => abortRef.current?.abort(), []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      loadPracticeData()
        .then((practice) => {
          if (cancelled) return;
          setData(practice);
          setLoaded(true);
        })
        .catch(() => {
          if (!cancelled) setLoaded(true);
        });
      Network.getNetworkStateAsync()
        .then((state) => {
          if (!cancelled) {
            setOffline(state.isConnected === false || state.isInternetReachable === false);
          }
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const plan = useMemo(() => (data ? reforcoPlan(data) : null), [data]);
  const hero = useMemo(
    () =>
      plan && data
        ? adjustReforcoHero(plan.hero, data.subjects, adjustSubjectId, adjustCount)
        : null,
    [plan, data, adjustSubjectId, adjustCount],
  );

  const startQuestions = useCallback(
    (path: ReforcoPath) => {
      router.replace({
        pathname: "/practice",
        params: {
          section: "fixation",
          count: String(path.count),
          moduleSubjectId: path.subjectId,
          ...(path.topicId ? { moduleTopicId: path.topicId } : {}),
          nonce: String(Date.now()),
        },
      });
    },
    [router],
  );

  const runFlashcards = useCallback(
    async (path: ReforcoPath) => {
      if (busy) return;
      if (offline) {
        setMessage(null);
        setError(t("reforcoUi.offlineError"));
        return;
      }
      setError(null);
      setMessage(null);
      setBusy(true);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const outcome = await runAutomaticAiAction(path.action, locale, controller.signal);
        if (outcome.savedCount === 0) {
          setMessage(t("ai.autoNoneNew"));
          return;
        }
        router.replace({
          pathname: "/practice",
          params: { section: "flashcards", start: "1", moduleSubjectId: outcome.subjectId },
        });
      } catch (caught) {
        if (!(isAIError(caught) && caught.code === "cancelled")) {
          setError(t(isAIError(caught) ? aiErrorMessageKey(caught.code) : "ai.errorUnavailable"));
        }
      } finally {
        setBusy(false);
        abortRef.current = null;
      }
    },
    [busy, offline, locale, router, t],
  );

  const runPath = useCallback(
    (path: ReforcoPath) => {
      if (busy) return;
      if (path.kind === "questions") startQuestions(path);
      else void runFlashcards(path);
    },
    [busy, runFlashcards, startQuestions],
  );
  const runHeroRef = useRef(() => undefined as void);
  runHeroRef.current = () => {
    if (hero) runPath(hero);
  };
  const flashcardsPath = plan?.others.find((path) => path.kind === "flashcards") ?? null;
  const retryRef = useRef(() => undefined as void);
  retryRef.current = () => {
    if (flashcardsPath) void runFlashcards(flashcardsPath);
  };

  const backAction = {
    label: t("ai.backToPractice"),
    onPress: () => (router.canGoBack() ? router.back() : router.replace("/practice")),
  };
  const goStudy = useCallback(() => {
    router.navigate({ pathname: "/study", params: { section: "catalog" } });
  }, [router]);

  /* Fixed bar above the island, every state ---------------------- */

  const chrome = useMemo<QuestionChrome>(() => {
    const base = { pathname: "/ai", hideHeader: false };
    if (!loaded) {
      return {
        ...base,
        footer: {
          label: t("reforcoUi.barStart"),
          actionLabel: t("reforcoUi.barStart"),
          actionIcon: "play",
          summaryTitle: t("ai.autoPreparing"),
          busy: true,
          disabled: true,
          testID: BAR_TEST_ID,
          onPress: () => undefined,
        },
      };
    }
    if (!data) {
      return {
        ...base,
        footer: {
          label: t("reforcoUi.barCreateProfile"),
          actionLabel: t("reforcoUi.barCreateProfile"),
          actionIcon: "account-plus",
          summaryTitle: t("reforcoUi.barNoProfile"),
          busy: false,
          disabled: false,
          testID: BAR_TEST_ID,
          onPress: () => router.push("/profiles"),
        },
      };
    }
    if (!plan || !hero) {
      return {
        ...base,
        footer: {
          label: t("reforcoUi.barGoStudy"),
          actionLabel: t("reforcoUi.barGoStudy"),
          actionIcon: "book-open-outline",
          summaryTitle: t("reforcoUi.barNoSubject"),
          busy: false,
          disabled: false,
          testID: BAR_TEST_ID,
          onPress: goStudy,
        },
      };
    }
    if (busy) {
      return {
        ...base,
        footer: {
          label: t("reforcoUi.barCancel"),
          actionLabel: t("reforcoUi.barCancel"),
          actionIcon: "close",
          summaryTitle: t("reforcoUi.barBusy"),
          summarySubtitle: t("reforcoUi.barBusySub"),
          busy: false,
          disabled: false,
          testID: BAR_TEST_ID,
          onPress: () => abortRef.current?.abort(),
        },
      };
    }
    if (error) {
      return {
        ...base,
        footer: {
          label: t("reforcoUi.barPracticeQuestions"),
          actionLabel: t("reforcoUi.barPracticeQuestions"),
          actionIcon: "play",
          summaryTitle: t("reforcoUi.barError"),
          summarySubtitle: t("reforcoUi.barReadySub"),
          secondary: {
            label: t("reforcoUi.barRetry"),
            actionLabel: t("reforcoUi.barRetry"),
            actionIcon: "refresh",
            testID: "reforco-bar-retry",
            onPress: () => retryRef.current(),
          },
          busy: false,
          disabled: false,
          testID: BAR_TEST_ID,
          onPress: () => runHeroRef.current(),
        },
      };
    }
    if (message) {
      return {
        ...base,
        footer: {
          label: t("reforcoUi.barPracticeQuestions"),
          actionLabel: t("reforcoUi.barPracticeQuestions"),
          actionIcon: "play",
          summaryTitle: t("reforcoUi.barNoneNew"),
          summarySubtitle: t("reforcoUi.barNoneNewSub"),
          secondary: {
            label: t("reforcoUi.barReviewCards"),
            actionLabel: t("reforcoUi.barReviewCards"),
            actionIcon: "cards-outline",
            testID: "reforco-bar-review",
            onPress: () =>
              router.replace({
                pathname: "/practice",
                params: { section: "flashcards", start: "1" },
              }),
          },
          busy: false,
          disabled: false,
          testID: BAR_TEST_ID,
          onPress: () => runHeroRef.current(),
        },
      };
    }
    return {
      ...base,
      footer: {
        label: t("reforcoUi.barStart"),
        actionLabel: t("reforcoUi.barStart"),
        actionIcon: "play",
        summaryTitle: plan.firstTime
          ? t("reforcoUi.barFirst")
          : t("reforcoUi.barReady", { count: hero.count }),
        summarySubtitle: plan.firstTime ? t("reforcoUi.barFirstSub") : t("reforcoUi.barReadySub"),
        secondary: {
          label: t("reforcoUi.adjust"),
          actionLabel: t("reforcoUi.adjust"),
          actionIcon: "tune-variant",
          testID: "reforco-bar-adjust",
          onPress: () => setSheet("adjust"),
        },
        busy: false,
        disabled: false,
        testID: BAR_TEST_ID,
        onPress: () => runHeroRef.current(),
      },
    };
  }, [loaded, data, plan, hero, busy, error, message, goStudy, router, t]);
  useOwnedQuestionChrome(chrome);

  /* Surface ------------------------------------------------------- */

  if (loaded && !data) {
    return (
      <Screen title={t("ai.autoTitle")} subtitle={t("reforcoUi.subtitle")} backAction={backAction}>
        <ContentArrival signal={arrival}>
          <EmptyState
            icon="account-plus"
            title={t("practice.noProfileTitle")}
            body={t("practice.noProfileBody")}
            actionLabel={t("practice.createProfile")}
            onAction={() => router.push("/profiles")}
          />
        </ContentArrival>
      </Screen>
    );
  }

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

  const renderTile = (input: {
    id: string;
    area: AreaTokens;
    icon: IconName;
    title: string;
    subtitle: string;
    onPress: () => void;
  }) => (
    <GradientSurface
      key={input.id}
      area={input.area}
      decorativeIcon={input.icon}
      emphasis="supporting"
      style={{ flex: 1, minWidth: 0 }}
    >
      <Pressable
        testID={tileTestId(input.id)}
        onPress={input.onPress}
        accessibilityRole="button"
        accessibilityLabel={[input.title, input.subtitle].join(". ")}
        style={{ flex: 1, minHeight: 116, padding: 16, justifyContent: "space-between", gap: 10 }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: theme.spacing.sm,
          }}
        >
          <GlassIconTile area={input.area} icon={input.icon} />
          <Icon name="chevron-right" size={20} color={input.area.onContainerMuted} />
        </View>
        <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
          <Text
            numberOfLines={2}
            style={{
              color: input.area.onContainer,
              fontSize: typography.label + 3,
              lineHeight: (typography.label + 3) * 1.2,
              fontWeight: "800",
            }}
          >
            {input.title}
          </Text>
          <Text
            numberOfLines={2}
            style={{
              color: input.area.onContainerMuted,
              fontSize: typography.caption + 1,
              fontWeight: "600",
            }}
          >
            {input.subtitle}
          </Text>
        </View>
      </Pressable>
    </GradientSurface>
  );

  const topicSuffix = (topicName: string | null) => (topicName ? ` · ${topicName}` : "");

  const heroEyebrow = !plan
    ? ""
    : plan.hero.reason === "errors"
      ? t("reforcoUi.heroEyebrowErrors")
      : plan.hero.reason === "weak"
        ? t("reforcoUi.heroEyebrowWeak")
        : plan.hero.reason === "first"
          ? t("reforcoUi.heroEyebrowFirst")
          : t("reforcoUi.heroEyebrowCurrent");
  const heroTitle = !hero
    ? ""
    : plan?.firstTime && !adjustSubjectId
      ? t("reforcoUi.heroTitleFirst", { subject: hero.subjectName })
      : hero.topicName
        ? t("reforcoUi.heroTitleTopic", { topic: hero.topicName })
        : t("reforcoUi.heroTitleSubject", { subject: hero.subjectName });
  const heroBody =
    !plan || !hero
      ? ""
      : plan.hero.reason === "errors" && !adjustSubjectId
        ? t("reforcoUi.heroBodyErrors", {
            count: plan.errorCount,
            subject: hero.subjectName,
            questions: hero.count,
          })
        : plan.hero.reason === "weak" && plan.weak && !adjustSubjectId
          ? t("reforcoUi.heroBodyWeak", {
              subject: hero.subjectName,
              percent: plan.weak.accuracyPercent,
              answered: plan.weak.answered,
              questions: hero.count,
            })
          : plan.firstTime
            ? t("reforcoUi.heroBodyFirst", { questions: hero.count })
            : t("reforcoUi.heroBodyCurrent", {
                subject: hero.subjectName,
                topic: topicSuffix(hero.topicName),
                questions: hero.count,
              });

  const pathCopy = (path: ReforcoPath): { title: string; subtitle: string; icon: IconName } =>
    path.kind === "flashcards"
      ? {
          title: t("reforcoUi.pathFlashcards"),
          subtitle: t("reforcoUi.pathFlashcardsSub", { count: path.count }),
          icon: "cards-outline",
        }
      : path.id === "questions-weak" && plan?.weak
        ? {
            title: t("reforcoUi.pathWeak", { subject: path.subjectName }),
            subtitle: t("reforcoUi.pathWeakSub", {
              count: path.count,
              percent: plan.weak.accuracyPercent,
            }),
            icon: "target",
          }
        : {
            title: t("reforcoUi.pathCurrent"),
            subtitle: t("reforcoUi.pathCurrentSub", {
              count: path.count,
              subject: path.subjectName,
              topic: topicSuffix(path.topicName),
            }),
            icon: "help-circle-outline",
          };

  const drawerTitle = (title: string) => (
    <Text
      accessibilityRole="header"
      style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
    >
      {title}
    </Text>
  );
  const drawerBody = (body: string) => (
    <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.body }}>{body}</Text>
  );

  return (
    <Screen title={t("ai.autoTitle")} subtitle={t("reforcoUi.subtitle")} backAction={backAction}>
      <View style={styles.sectionStack}>
        {!loaded ? (
          <SectionSkeleton />
        ) : !plan || !hero || !data ? (
          <ContentArrival signal={arrival}>
            <EmptyState
              icon="book-open-outline"
              title={t("ai.autoNoSubjectTitle")}
              body={t("ai.autoNoSubjectBody")}
              actionLabel={t("ai.autoGoStudy")}
              onAction={goStudy}
            />
          </ContentArrival>
        ) : (
          <>
            <ContentArrival signal={arrival} step={0}>
              <HeroCard
                testID={HERO_TEST_ID}
                area={theme.areas.ai}
                icon="creation"
                eyebrow={heroEyebrow}
                title={heroTitle}
                subtitle={heroBody}
                ctaLabel={t("reforcoUi.ctaStart")}
                secondaryCtaLabel={t("reforcoUi.adjust")}
                onSecondaryPress={() => setSheet("adjust")}
                onPress={() => runPath(hero)}
                accessibilityLabel={[
                  heroEyebrow,
                  heroTitle,
                  heroBody,
                  t("reforcoUi.ctaStart"),
                ].join(". ")}
              />
            </ContentArrival>

            {busy ? (
              <Card>
                <InlineLoading label={t("reforcoUi.generating")} />
                <AppButton
                  label={t("ai.cancel")}
                  icon="close"
                  variant="ghost"
                  onPress={() => abortRef.current?.abort()}
                />
              </Card>
            ) : null}
            <NoticeSlot reserved={false}>
              {error ? (
                <Notice
                  tone="error"
                  icon="alert-circle-outline"
                  text={error}
                  actionLabel={flashcardsPath ? t("reforcoUi.barRetry") : undefined}
                  onAction={flashcardsPath ? () => void runFlashcards(flashcardsPath) : undefined}
                />
              ) : null}
              {message ? <Notice tone="success" icon="check" text={message} /> : null}
            </NoticeSlot>

            {plan.firstTime ? (
              <ContentArrival signal={arrival} step={1}>
                <View style={{ gap: theme.spacing.sm }}>
                  <Text style={sectionLabel}>{t("reforcoUi.howTitle")}</Text>
                  <Card>
                    <ListRow
                      icon="creation"
                      label={t("reforcoUi.howChoose")}
                      subtitle={t("reforcoUi.howChooseSub")}
                      onPress={() => setSheet("adjust")}
                    />
                    <ListRow
                      icon="check-circle-outline"
                      label={t("reforcoUi.howOfficial")}
                      subtitle={t("reforcoUi.howOfficialSub")}
                      onPress={() => setSheet("privacy")}
                    />
                    <ListRow
                      icon="target"
                      label={t("reforcoUi.howAnswer")}
                      subtitle={t("reforcoUi.howAnswerSub")}
                      onPress={() => runPath(hero)}
                    />
                  </Card>
                  <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                    {renderTile({
                      id: "nokey",
                      area: theme.areas.planning,
                      icon: "lock-outline",
                      title: t("reforcoUi.tileNoKey"),
                      subtitle: t("reforcoUi.tileNoKeySub"),
                      onPress: () => setSheet("privacy"),
                    })}
                    {renderTile({
                      id: "cards-later",
                      area: theme.areas.practice,
                      icon: "cards-outline",
                      title: t("reforcoUi.tileCardsLater"),
                      subtitle: t("reforcoUi.tileCardsLaterSub"),
                      onPress: () => runPath(hero),
                    })}
                  </View>
                </View>
              </ContentArrival>
            ) : (
              <ContentArrival signal={arrival} step={1}>
                <View style={{ gap: theme.spacing.sm }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      gap: theme.spacing.sm,
                    }}
                  >
                    <Text style={sectionLabel}>{t("reforcoUi.whyTitle")}</Text>
                    <Text style={sectionHint}>{t("reforcoUi.whyHint")}</Text>
                  </View>
                  <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                    {renderTile({
                      id: "module",
                      area: theme.areas.study,
                      icon: "book-open-outline",
                      title: t("reforcoUi.tileModule"),
                      subtitle: plan.current
                        ? t("reforcoUi.tileModuleSub", {
                            subject: plan.current.subjectName,
                            topic: topicSuffix(plan.current.topicName),
                          })
                        : t("reforcoUi.tileModuleNone"),
                      onPress: () => runPath(hero),
                    })}
                    {renderTile({
                      id: "errors",
                      area: theme.areas.planning,
                      icon: "alert-circle-outline",
                      title: t("reforcoUi.tileErrors"),
                      subtitle:
                        plan.errorCount > 0
                          ? t("reforcoUi.tileErrorsSub", { count: plan.errorCount })
                          : t("reforcoUi.tileErrorsNone"),
                      onPress: () => (flashcardsPath ? runPath(flashcardsPath) : runPath(hero)),
                    })}
                  </View>
                  <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                    {renderTile({
                      id: "weak",
                      area: theme.areas.home,
                      icon: "target",
                      title: t("reforcoUi.tileWeak"),
                      subtitle: plan.weak
                        ? t("reforcoUi.tileWeakSub", {
                            subject: plan.weak.subjectName,
                            percent: plan.weak.accuracyPercent,
                          })
                        : t("reforcoUi.tileWeakNone"),
                      onPress: () => {
                        const weakPath = plan.others.find((path) => path.id === "questions-weak");
                        runPath(weakPath ?? hero);
                      },
                    })}
                    {renderTile({
                      id: "official",
                      area: theme.areas.ai,
                      icon: "check-circle-outline",
                      title: t("reforcoUi.tileOfficial"),
                      subtitle: t("reforcoUi.tileOfficialSub"),
                      onPress: () => setSheet("privacy"),
                    })}
                  </View>
                </View>
              </ContentArrival>
            )}

            {plan.others.length > 0 ? (
              <ContentArrival signal={arrival} step={1}>
                <View style={{ gap: theme.spacing.sm }}>
                  <Text style={sectionLabel}>{t("reforcoUi.othersTitle")}</Text>
                  <Card>
                    {plan.others.map((path) => {
                      const copy = pathCopy(path);
                      return (
                        <ListRow
                          key={path.id}
                          testID={pathTestId(path.id)}
                          icon={copy.icon}
                          label={copy.title}
                          subtitle={copy.subtitle}
                          onPress={() => runPath(path)}
                        />
                      );
                    })}
                  </Card>
                </View>
              </ContentArrival>
            ) : null}

            <Pressable
              testID={PRIVACY_TEST_ID}
              onPress={() => setSheet("privacy")}
              accessibilityRole="button"
              accessibilityLabel={[t("reforcoUi.privacyLine"), t("reforcoUi.privacyDetails")].join(
                ". ",
              )}
              style={{
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                gap: theme.spacing.sm,
              }}
            >
              <Icon name="lock-outline" size={18} color={theme.colors.onSurfaceMuted} />
              <Text style={[styles.caption, { flex: 1 }]}>{t("reforcoUi.privacyLine")}</Text>
              <Text style={[styles.caption, { fontWeight: "800", color: theme.colors.primary }]}>
                {t("reforcoUi.privacyDetails")}
              </Text>
            </Pressable>
          </>
        )}
      </View>

      <GlassSheet
        visible={sheet !== null}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        <ScrollView
          contentContainerStyle={{ gap: theme.spacing.md, padding: theme.spacing.lg }}
          showsVerticalScrollIndicator={false}
        >
          {sheet === "adjust" && data && hero ? (
            <>
              {drawerTitle(t("reforcoUi.adjustTitle"))}
              <Text style={sectionLabel}>{t("reforcoUi.adjustSubject")}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {data.subjects.map((subject, index) => (
                  <Chip
                    key={subject.id}
                    label={subject.name}
                    selected={hero.subjectId === subject.id}
                    accessibilityRole="radio"
                    position={{ index: index + 1, total: data.subjects.length }}
                    onPress={() => setAdjustSubjectId(subject.id)}
                  />
                ))}
              </View>
              <Text style={sectionLabel}>{t("reforcoUi.adjustCount")}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {[5, 10].map((count, index) => (
                  <Chip
                    key={count}
                    label={t("reforcoUi.adjustCountOption", { count })}
                    selected={adjustCount === count}
                    accessibilityRole="radio"
                    position={{ index: index + 1, total: 2 }}
                    onPress={() => setAdjustCount(count)}
                  />
                ))}
              </View>
              {drawerBody(t("reforcoUi.adjustLevel"))}
              {drawerBody(t("reforcoUi.adjustOfficial"))}
              <AppButton
                label={t("reforcoUi.adjustDone")}
                icon="check"
                onPress={() => setSheet(null)}
              />
            </>
          ) : sheet === "privacy" ? (
            <>
              {drawerTitle(t("reforcoUi.privacyTitle"))}
              {drawerBody(t("reforcoUi.adjustOfficial"))}
              {drawerBody(t("ai.privacyBody"))}
              <AppButton
                label={t("reforcoUi.adjustDone")}
                icon="check"
                onPress={() => setSheet(null)}
              />
            </>
          ) : null}
        </ScrollView>
      </GlassSheet>
    </Screen>
  );
}
