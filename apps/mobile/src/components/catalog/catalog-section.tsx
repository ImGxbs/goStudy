/**
 * Catálogo A "Pronto p/ seu objetivo" (Gabriel chose A, 2026-12-29,
 * not a mixture): the goal is pre-selected in a gradient hero with
 * a discreet Trocar inside it, compact search right below, the
 * goal's subjects as a colorful 2xN grade ("Suas matérias · toque
 * e assista" — tap opens the lessons directly via the study
 * handoff, materializing when missing), a quiet "Explorar outras
 * trilhas" section, and the fixed summary bar above the island.
 * Tapping a track NEVER changes the goal: exploring opens the
 * track detail, switching is Trocar (explicit choice list) or the
 * "Usar como meu objetivo" button inside the track.
 * "Completar minha trilha" only on the track that already is the
 * goal. No goal: the hero becomes the question and the grade
 * becomes the tracks — never empty. Zero marking, assembly honest
 * (AssemblyStatus inside the hero while preparing), search,
 * vestibulinhos grouped, VestibulinhoCard, back unwinds one level,
 * assembly resumes on open. Island/Responder untouched; glass
 * only on the floating bar (chrome footer).
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Subject, Topic } from "@study-platform/core";

import {
  chooseGoal,
  isAssembling,
  loadAutoTrackStatus,
  resumeAutoTrackAssembly,
  type AutoTrackStatus,
} from "../../catalog/auto-track-service";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { usePreservedState } from "../../store/use-preserved-state";
import { CATALOG_TRACKS, type CatalogSubject, type CatalogTrack } from "../../catalog/catalog-data";
import {
  catalogName,
  moduleCount,
  searchCatalog,
  subjectAddedState,
  trackById,
  trackSubjects,
} from "../../catalog/catalog-logic";
import { loadModulePrepStatuses, type ModulePrepRecord } from "../../catalog/module-prep-service";
import { usePressMotion } from "../../motion";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Notice, NoticeSlot } from "../learning/shared";
import { EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { GradientSurface } from "../gradient-surface";
import { CardRow, SectionBack } from "../hub";
import { Icon } from "../icon";
import { ListRow } from "../list-row";
import { SectionHeader } from "../section-header";
import { TextField } from "../text-field";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { institutionForTrack } from "../../catalog/vestibulinho-logic";
import { AssemblyStatus } from "./auto-track";
import {
  catalogBackView,
  catalogBarKind,
  exploreTracks,
  gradeRows,
  searchTracks,
  subjectReadiness,
  trackCtaKind,
  type CatalogTrackReturn,
  type CatalogView,
} from "./catalog-home-logic";
import { VestibulinhoCard } from "./vestibulinho-card";
import { moduleIcon } from "../../knowledge-web/knowledge-icons";

const CHANGE_GOAL_TEST_ID = "catalog-change-goal";
const EXPLORE_TEST_ID = "catalog-explore-others";
const HERO_VARIANT = "hero" as const;
const subjectTestId = (id: string) => `catalog-subject-${id}`;
const trackTestId = (mode: string, id: string) => `catalog-track-${mode}-${id}`;
const trackHitKey = (id: string) => `track-${id}`;

export interface CatalogSectionProps {
  subjects: Subject[];
  topics: Topic[];
  onChanged: () => void;
  /** Subject tap = lessons directly (study handoff materializes). */
  onOpenSubjectLessons: (catalogSubjectId: string, catalogModuleId: string | null) => void;
  /** Fixed-bar "Ver matérias" lands on Estudar › Matérias. */
  onViewSubjects: () => void;
}

export function CatalogSection({
  subjects,
  topics,
  onChanged,
  onOpenSubjectLessons,
  onViewSubjects,
}: CatalogSectionProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const changePress = usePressMotion({ haptic: "light" });
  const explorePress = usePressMotion({ haptic: "light" });
  const [view, setView] = usePreservedState<CatalogView>("catalog:view", "home");
  const [trackId, setTrackId] = usePreservedState<string | null>("catalog:trackId", null);
  const [trackReturn, setTrackReturn] = usePreservedState<CatalogTrackReturn>(
    "catalog:trackReturn",
    "home",
  );
  const [query, setQuery] = usePreservedState("catalog:query", "");
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<AutoTrackStatus | null>(null);
  const [statuses, setStatuses] = useState<Record<string, ModulePrepRecord>>({});
  const [assembling, setAssembling] = useState(isAssembling());
  const locale = useUiStore((state) => state.locale);

  // Android back unwinds one catalog level at a time before the
  // section itself pops. Same targets as the SectionBack bars.
  useBackHandler(
    BACK_PRIORITY.catalog,
    () => {
      const back = catalogBackView(view, trackReturn);
      if (!back) return false;
      setView(back);
      if (back !== "track") setTrackId(null);
      return true;
    },
    { enabled: view !== "home" },
  );

  const refreshStatus = async () => {
    const [loaded, records] = await Promise.all([
      loadAutoTrackStatus(locale).catch(() => null),
      loadModulePrepStatuses().catch(() => ({})),
    ]);
    setStatus(loaded);
    setStatuses(records);
    setAssembling(isAssembling());
  };

  const lastProgressRefresh = useRef(0);
  const onAssemblyProgress = () => {
    const now = Date.now();
    if (now - lastProgressRefresh.current < 2000) return;
    lastProgressRefresh.current = now;
    void refreshStatus();
    onChanged();
  };

  useEffect(() => {
    let cancelled = false;
    // Opening the catalog also resumes progressive assembly.
    resumeAutoTrackAssembly(locale, { onProgress: onAssemblyProgress })
      .then(() => {
        if (!cancelled) {
          void refreshStatus();
          onChanged();
        }
      })
      .catch(() => undefined);
    void refreshStatus();
    return () => {
      cancelled = true;
    };
    // Mount-only resume; refreshStatus/onChanged are stable enough
    // for this fire-and-refresh pattern.
  }, [locale]);

  const chosenTrack = status ? trackById(status.state.trackId) : null;
  const track = view === "track" && trackId ? trackById(trackId) : null;
  // Stale preserved state (track gone) renders home, bar included.
  const effectiveView: CatalogView = view === "track" && !track ? "home" : view;
  const hits = useMemo(() => searchCatalog(query), [query]);
  const trackHits = useMemo(() => searchTracks(CATALOG_TRACKS, query, locale), [query, locale]);
  const subjectAreas = [
    theme.areas.study,
    theme.areas.home,
    theme.areas.ai,
    theme.areas.planning,
    theme.areas.practice,
    theme.areas.settings,
  ];

  // Fixed summary bar above the island (setup B / Mais B pattern),
  // home only: focus-owned + pathname-scoped, null elsewhere so it
  // never leaks onto sub-views or other tabs.
  const viewSubjectsRef = useRef(onViewSubjects);
  viewSubjectsRef.current = onViewSubjects;
  const barKind = catalogBarKind(chosenTrack !== null);
  const watchable = status?.progress.watchableModules ?? 0;
  const chrome = useMemo<QuestionChrome | null>(() => {
    if (effectiveView !== "home") return null;
    return {
      pathname: "/study",
      hideHeader: false,
      footer: {
        label:
          barKind === "modulesReady" ? t("declutter.moreViewSubjects") : t("catalog.viewTracks"),
        actionLabel:
          barKind === "modulesReady" ? t("declutter.moreViewSubjects") : t("catalog.viewTracks"),
        actionIcon: "book-open",
        summaryTitle:
          barKind === "modulesReady"
            ? t("catalog.modulesReadyBar", { count: watchable })
            : t("catalog.noGoalBarTitle", { count: CATALOG_TRACKS.length }),
        summarySubtitle: t("catalog.barSubtitle"),
        busy: false,
        disabled: false,
        testID: "catalog-bar-action",
        onPress: () => {
          if (barKind === "modulesReady") viewSubjectsRef.current();
          else setView("explore");
        },
      },
    };
  }, [effectiveView, barKind, watchable, t, setView]);
  useOwnedQuestionChrome(chrome);

  const styles = StyleSheet.create({
    sections: { gap: theme.spacing.xl },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
  });

  /** Explicit goal choice (Trocar list / button inside a track). */
  const doChooseGoal = async (goalTrackId: string) => {
    setBusyTrackId(goalTrackId);
    setError(null);
    setMessage(null);
    setAssembling(true);
    try {
      const goalTrack = trackById(goalTrackId);
      const result = await chooseGoal(
        goalTrackId,
        locale,
        (subjectName, moduleName) =>
          t("catalog.taskTitle", { subject: subjectName, module: moduleName }),
        onAssemblyProgress,
      );
      // Primeira vitória: fresh choice lands in the first session.
      if (result.firstWinArmed) {
        router.push("/first-win" as never);
        return;
      }
      setMessage(
        t("autoTrack.goalChosen", {
          track: goalTrack ? catalogName(goalTrack.name, locale) : goalTrackId,
        }),
      );
      setView("home");
      setTrackId(null);
      await refreshStatus();
      onChanged();
    } catch {
      setError(t("autoTrack.goalError"));
    } finally {
      setBusyTrackId(null);
      setAssembling(isAssembling());
    }
  };

  const openTrack = (entry: CatalogTrack, from: CatalogTrackReturn) => {
    setTrackId(entry.id);
    setTrackReturn(from);
    setView("track");
  };

  const feedback = (
    <NoticeSlot reserved={false}>
      {message ? <Notice tone="success" icon="check-circle-outline" text={message} /> : null}
      {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
    </NoticeSlot>
  );

  /** Subject card: tap opens lessons; meta is the real state. */
  const subjectCard = (entry: CatalogSubject, index: number) => {
    const state = subjectAddedState(entry, subjects, topics);
    let readyModules = 0;
    let preparingModules = 0;
    if (state.existingSubjectId) {
      for (const catalogModule of entry.modules) {
        if (!state.presentModuleIds.has(catalogModule.id)) continue;
        const topic = topics.find(
          (candidate) =>
            candidate.subjectId === state.existingSubjectId &&
            candidate.parentTopicId === null &&
            (candidate.name === catalogModule.name["pt-BR"] ||
              candidate.name === catalogModule.name["en-US"]),
        );
        const record = topic ? statuses[topic.id] : undefined;
        if (record?.status === "ready") readyModules += 1;
        else if (record) preparingModules += 1;
      }
    }
    const readiness = subjectReadiness({
      existing: state.existingSubjectId !== null,
      presentModules: state.presentModuleIds.size,
      totalModules: state.totalModules,
      readyModules,
      preparingModules,
    });
    const meta = t(
      readiness === "ready"
        ? "catalog.subjectMetaReady"
        : readiness === "preparing"
          ? "catalog.subjectMetaPreparing"
          : readiness === "inProfile"
            ? "catalog.subjectMetaInProfile"
            : "catalog.subjectMetaNotAdded",
      { count: entry.modules.length },
    );
    return (
      <FeatureCard
        key={entry.id}
        variant="compact"
        area={subjectAreas[index % subjectAreas.length] ?? theme.areas.study}
        icon={entry.icon}
        title={catalogName(entry.name, locale)}
        subtitle={entry.modules
          .slice(0, 2)
          .map((catalogModule) => catalogName(catalogModule.name, locale))
          .join(" · ")}
        meta={meta}
        testID={subjectTestId(entry.id)}
        onPress={() => onOpenSubjectLessons(entry.id, null)}
      />
    );
  };

  const subjectGrade = (entries: CatalogSubject[]) =>
    gradeRows(entries).map((row, rowIndex) => (
      <CardRow key={row.map((entry) => entry.id).join("-")}>
        {row.map((entry, index) => subjectCard(entry, rowIndex * 2 + index))}
      </CardRow>
    ));

  /** Track card: explore mode opens detail; choose mode switches. */
  const trackCard = (entry: CatalogTrack, mode: "explore" | "choose") => {
    const entries = trackSubjects(entry);
    const isCurrent = chosenTrack?.id === entry.id;
    const isBusy = busyTrackId === entry.id;
    return (
      <FeatureCard
        key={entry.id}
        variant={isCurrent || isBusy ? "vivid" : "compact"}
        area={theme.areas[entry.area]}
        icon={entry.icon}
        title={catalogName(entry.name, locale)}
        subtitle={catalogName(entry.description, locale)}
        meta={
          isBusy
            ? t("catalog.statusPreparing")
            : isCurrent
              ? t("autoTrack.currentGoal", { track: catalogName(entry.name, locale) })
              : t("catalog.trackMeta", {
                  subjects: t("catalog.subjectsCount", { count: entries.length }),
                  modules: t("catalog.modulesCount", { count: moduleCount(entries) }),
                })
        }
        testID={trackTestId(mode, entry.id)}
        onPress={
          busyTrackId
            ? undefined
            : mode === "choose"
              ? () => void doChooseGoal(entry.id)
              : () => openTrack(entry, effectiveView === "home" ? "home" : "explore")
        }
      />
    );
  };

  const trackGrade = (tracks: CatalogTrack[], mode: "explore" | "choose") => (
    <>
      {gradeRows(tracks.filter((entry) => entry.group !== "vestibulinhos")).map((row) => (
        <CardRow key={row.map((entry) => entry.id).join("-")}>
          {row.map((entry) => trackCard(entry, mode))}
        </CardRow>
      ))}
      {tracks.some((entry) => entry.group === "vestibulinhos") ? (
        <>
          <SectionHeader
            title={t("vestibulinho.sectionTitle")}
            icon="school-outline"
            subtitle={t("vestibulinho.sectionSubtitle")}
          />
          {gradeRows(tracks.filter((entry) => entry.group === "vestibulinhos")).map((row) => (
            <CardRow key={row.map((entry) => entry.id).join("-")}>
              {row.map((entry) => trackCard(entry, mode))}
            </CardRow>
          ))}
        </>
      ) : null}
    </>
  );

  /* Track detail: subjects open lessons, switching is explicit ---- */
  if (effectiveView === "track" && track) {
    const entries = trackSubjects(track);
    const institution = institutionForTrack(track.id);
    const ctaKind = trackCtaKind(chosenTrack?.id ?? null, track.id);
    const trackMeta = [
      t("catalog.subjectsCount", { count: entries.length }),
      t("catalog.modulesCount", { count: moduleCount(entries) }),
      ctaKind === "complete"
        ? t("autoTrack.currentGoal", { track: catalogName(track.name, locale) })
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <View style={styles.sections}>
        <SectionBack
          label={t("catalog.backToTracks")}
          onBack={() => {
            setView(trackReturn);
            setTrackId(null);
          }}
        />
        {feedback}
        <SectionHeader
          title={catalogName(track.name, locale)}
          icon={track.icon}
          subtitle={trackMeta}
        />
        <AppButton
          label={t(ctaKind === "complete" ? "autoTrack.completeMyTrack" : "autoTrack.useAsGoal")}
          variant="cta"
          icon="compass-outline"
          busy={busyTrackId === track.id}
          onPress={() => void doChooseGoal(track.id)}
        />
        {institution ? <VestibulinhoCard institution={institution} /> : null}
        <SectionHeader title={t("catalog.trackSubjectsTitle")} icon="book-open" />
        {subjectGrade(entries)}
      </View>
    );
  }

  /* Trocar: explicit choice list, no explore copy below ----------- */
  if (effectiveView === "choose") {
    return (
      <View style={styles.sections}>
        <SectionBack label={t("catalog.backToCatalog")} onBack={() => setView("home")} />
        {feedback}
        <SectionHeader
          title={t("autoTrack.goalQuestion")}
          icon="compass-outline"
          subtitle={t("catalog.chooseSubtitle")}
        />
        {trackGrade([...CATALOG_TRACKS], "choose")}
        <Text style={styles.body}>{t("catalog.privacyNote")}</Text>
      </View>
    );
  }

  /* Explorar outras trilhas: tapping never changes the goal ------- */
  if (effectiveView === "explore") {
    return (
      <View style={styles.sections}>
        <SectionBack label={t("catalog.backToCatalog")} onBack={() => setView("home")} />
        {feedback}
        <SectionHeader
          title={t("catalog.exploreOtherTracks")}
          icon="bookshelf"
          subtitle={t("catalog.exploreOtherSubtitle")}
        />
        {trackGrade(exploreTracks(CATALOG_TRACKS, chosenTrack?.id ?? null), "explore")}
      </View>
    );
  }

  /* Home A: goal hero + search + subject grade + quiet explore ---- */
  const goalEntries = chosenTrack ? trackSubjects(chosenTrack) : [];
  const goalArea = chosenTrack ? theme.areas[chosenTrack.area] : theme.areas.study;
  const preparing = status !== null && !status.progress.complete;
  const searching = query.trim().length > 0;
  const exploreLabel = [t("catalog.exploreOtherTracks"), t("catalog.exploreOtherSubtitle")].join(
    ". ",
  );
  return (
    <View style={styles.sections}>
      {feedback}
      <GradientSurface
        area={goalArea}
        decorativeIcon={chosenTrack?.icon ?? "compass-outline"}
        radius={theme.shape.hero}
      >
        <View style={{ padding: 20, gap: theme.spacing.md }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: theme.spacing.md,
            }}
          >
            <View style={{ flex: 1, minWidth: 0, gap: theme.spacing.xs }}>
              <Text
                style={{
                  color: goalArea.onContainerMuted,
                  fontSize: typography.caption,
                  fontWeight: "800",
                  letterSpacing: 0.8,
                }}
              >
                {chosenTrack
                  ? t(preparing ? "catalog.heroEyebrowPreparing" : "catalog.heroEyebrowReady")
                  : t("catalog.noGoalEyebrow")}
              </Text>
              <Text
                style={{
                  color: goalArea.onContainer,
                  fontSize: typography.title,
                  lineHeight: typography.title * 1.15,
                  fontWeight: "800",
                }}
              >
                {chosenTrack ? catalogName(chosenTrack.name, locale) : t("autoTrack.goalQuestion")}
              </Text>
              <Text
                style={{
                  color: goalArea.onContainerMuted,
                  fontSize: typography.body,
                  lineHeight: typography.body * typography.lineHeightMultiplier,
                  fontWeight: "500",
                }}
              >
                {chosenTrack
                  ? t(preparing ? "catalog.heroMetaPreparing" : "catalog.heroMeta", {
                      subjects: goalEntries.length,
                      modules: moduleCount(goalEntries),
                    })
                  : t("autoTrack.goalSubtitle")}
              </Text>
            </View>
            {chosenTrack ? (
              <Pressable
                {...changePress.handlers}
                testID={CHANGE_GOAL_TEST_ID}
                onPress={() => setView("choose")}
                accessibilityRole="button"
                accessibilityLabel={t("autoTrack.changeGoal")}
                style={{ minHeight: 48, justifyContent: "center" }}
              >
                <Animated.View
                  style={[
                    changePress.style,
                    {
                      minHeight: 48,
                      borderRadius: theme.shape.full,
                      borderCurve: theme.effects.cornerCurve,
                      borderWidth: theme.effects.glassBorderWidth,
                      borderColor: goalArea.glassBorder,
                      backgroundColor: goalArea.glassSurface,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 18,
                      paddingVertical: 10,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: goalArea.onContainer,
                      fontSize: typography.label,
                      fontWeight: "800",
                    }}
                  >
                    {t("declutter.moreChangeGoal")}
                  </Text>
                </Animated.View>
              </Pressable>
            ) : null}
          </View>
          {chosenTrack && preparing && status ? (
            <AssemblyStatus
              progress={status.progress}
              assembling={assembling}
              variant={HERO_VARIANT}
            />
          ) : null}
        </View>
      </GradientSurface>

      <TextField
        label={t("catalog.searchPlaceholder")}
        icon="magnify"
        value={query}
        onChangeText={setQuery}
        placeholder={t("catalog.searchPlaceholder")}
        returnKeyType="search"
        autoCorrect={false}
      />

      {searching ? (
        trackHits.length === 0 && hits.length === 0 ? (
          <EmptyState
            icon="magnify"
            title={t("catalog.searchResults")}
            body={t("catalog.noResults")}
          />
        ) : (
          <>
            <SectionHeader title={t("catalog.searchResults")} icon="magnify" />
            {trackHits.map((entry) => (
              <Card key={trackHitKey(entry.id)}>
                <ListRow
                  label={catalogName(entry.name, locale)}
                  subtitle={t("catalog.exploreOtherTracks")}
                  icon={entry.icon}
                  onPress={() => {
                    setQuery("");
                    openTrack(entry, "home");
                  }}
                />
              </Card>
            ))}
            {hits.map((hit) => (
              <Card key={[hit.track.id, hit.subject.id, hit.module?.id ?? "subject"].join("-")}>
                <ListRow
                  label={
                    hit.module
                      ? `${catalogName(hit.subject.name, locale)} — ${catalogName(hit.module.name, locale)}`
                      : catalogName(hit.subject.name, locale)
                  }
                  subtitle={catalogName(hit.track.name, locale)}
                  icon={hit.module ? moduleIcon(hit.module.id, hit.subject.id) : hit.subject.icon}
                  onPress={() => {
                    setQuery("");
                    onOpenSubjectLessons(hit.subject.id, hit.module?.id ?? null);
                  }}
                />
              </Card>
            ))}
          </>
        )
      ) : chosenTrack ? (
        <>
          <SectionHeader title={t("catalog.yourSubjectsTitle")} icon="book-open" />
          {subjectGrade(goalEntries)}
          <Pressable
            {...explorePress.handlers}
            testID={EXPLORE_TEST_ID}
            onPress={() => setView("explore")}
            accessibilityRole="button"
            accessibilityLabel={exploreLabel}
            style={{ minHeight: 56 }}
          >
            <Animated.View
              style={[
                explorePress.style,
                {
                  minHeight: 56,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: theme.spacing.md,
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  borderRadius: theme.shape.card,
                  borderCurve: theme.effects.cornerCurve,
                  borderWidth: theme.effects.cardBorderWidth,
                  borderColor: theme.effects.translucent
                    ? theme.colors.glassBorder
                    : theme.colors.outlineVariant,
                  backgroundColor: theme.colors.surfaceContainerLow,
                },
              ]}
            >
              <Icon name="bookshelf" size={24} color={theme.colors.onSurfaceMuted} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.label + 2,
                    fontWeight: "800",
                  }}
                >
                  {t("catalog.exploreOtherTracks")}
                </Text>
                <Text
                  style={{
                    color: theme.colors.onSurfaceMuted,
                    fontSize: typography.caption + 1,
                    fontWeight: "500",
                  }}
                >
                  {t("catalog.exploreOtherSubtitle")}
                </Text>
              </View>
              <Icon name="chevron-right" size={24} color={theme.colors.onSurfaceMuted} />
            </Animated.View>
          </Pressable>
        </>
      ) : (
        <>
          <SectionHeader title={t("catalog.tracksTitle")} icon="compass-outline" />
          {trackGrade([...CATALOG_TRACKS], "explore")}
          <Text style={styles.body}>{t("catalog.privacyNote")}</Text>
        </>
      )}
    </View>
  );
}
