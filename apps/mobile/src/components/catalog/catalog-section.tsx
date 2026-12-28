/**
 * Catalog section (Estudar): exploration + the one goal question.
 * Zero-marking (Gabriel, 2026-12-22): nobody marks which subjects
 * to add — choosing a goal ("O que você quer conquistar?") or
 * "Completar minha trilha" auto-adds ALL subjects/modules of the
 * track and assembly proceeds progressively in the background.
 * Browsing tracks/subjects/modules here is read-only exploration
 * (declutter, 2026-12-22): no manual subject add in the catalog —
 * that lives only in Estudar's advanced manage section. There is
 * no module selection UI.
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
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
import { CATALOG_TRACKS, type CatalogSubject } from "../../catalog/catalog-data";
import {
  catalogName,
  moduleCount,
  searchCatalog,
  subjectAddedState,
  subjectById,
  trackById,
  trackSubjects,
} from "../../catalog/catalog-logic";
import { loadModulePrepStatuses, type ModulePrepRecord } from "../../catalog/module-prep-service";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Notice, NoticeSlot } from "../learning/shared";
import { MetaLine } from "../meta-line";
import { EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { CardRow, SectionBack } from "../hub";
import { ListRow } from "../list-row";
import { SectionHeader } from "../section-header";
import { TextField } from "../text-field";
import { institutionForTrack } from "../../catalog/vestibulinho-logic";
import { AssemblyStatus, GoalPicker } from "./auto-track";
import { VestibulinhoCard } from "./vestibulinho-card";
import { moduleIcon } from "../../knowledge-web/knowledge-icons";

export interface CatalogSectionProps {
  subjects: Subject[];
  topics: Topic[];
  onChanged: () => void;
}

export function CatalogSection({ subjects, topics, onChanged }: CatalogSectionProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [trackId, setTrackId] = usePreservedState<string | null>("catalog:trackId", null);
  const [subjectId, setSubjectId] = usePreservedState<string | null>("catalog:subjectId", null);
  const [query, setQuery] = usePreservedState("catalog:query", "");
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<AutoTrackStatus | null>(null);
  const [statuses, setStatuses] = useState<Record<string, ModulePrepRecord>>({});
  const [assembling, setAssembling] = useState(isAssembling());

  // Android back unwinds catalog exploration one level: subject
  // -> its track (or track list), track -> track list, before the
  // section itself pops. Same targets as the SectionBack bars.
  useBackHandler(
    BACK_PRIORITY.catalog,
    () => {
      if (subjectId !== null) setSubjectId(null);
      else if (trackId !== null) setTrackId(null);
      else return false;
      return true;
    },
    { enabled: subjectId !== null || trackId !== null },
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

  const styles = StyleSheet.create({
    sections: { gap: theme.spacing.xl },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    moduleRow: { gap: theme.spacing.sm },
    subtopics: { marginLeft: theme.spacing.lg, gap: 2 },
  });

  const track = trackId ? trackById(trackId) : null;
  const subject = subjectId ? subjectById(subjectId) : null;
  const hits = useMemo(() => searchCatalog(query), [query]);
  const subjectAreas = [
    theme.areas.study,
    theme.areas.home,
    theme.areas.ai,
    theme.areas.planning,
    theme.areas.practice,
    theme.areas.settings,
  ];
  const chosenTrack = status ? trackById(status.state.trackId) : null;

  /** One tap on a goal: everything is added and prepared for you. */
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
      await refreshStatus();
      onChanged();
    } catch {
      setError(t("autoTrack.goalError"));
    } finally {
      setBusyTrackId(null);
      setAssembling(isAssembling());
    }
  };

  const feedback = (
    <>
      {status ? <AssemblyStatus progress={status.progress} assembling={assembling} /> : null}
      <NoticeSlot reserved={false}>
        {message ? <Notice tone="success" icon="check-circle-outline" text={message} /> : null}
        {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
      </NoticeSlot>
    </>
  );

  const subjectCard = (entry: CatalogSubject, index: number) => {
    const state = subjectAddedState(entry, subjects, topics);
    const complete = state.presentModuleIds.size === state.totalModules && state.existingSubjectId;
    const meta = complete
      ? t("catalog.added")
      : state.existingSubjectId
        ? t("catalog.partiallyAdded", {
            present: state.presentModuleIds.size,
            total: state.totalModules,
          })
        : t("catalog.modulesCount", { count: entry.modules.length });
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
        onPress={() => setSubjectId(entry.id)}
      />
    );
  };

  /* Subject exploration: modules inside, read-only ------------------- */
  if (subject) {
    const state = subjectAddedState(subject, subjects, topics);
    const subjectName = catalogName(subject.name, locale);
    return (
      <View style={styles.sections}>
        <SectionBack label={t("catalog.backToSubjects")} onBack={() => setSubjectId(null)} />
        {feedback}
        <SectionHeader title={subjectName} icon={subject.icon} area={theme.areas.study} />
        <MetaLine
          parts={[
            state.existingSubjectId
              ? t("catalog.partiallyAdded", {
                  present: state.presentModuleIds.size,
                  total: state.totalModules,
                })
              : t("catalog.notAdded"),
          ]}
        />
        <Text style={styles.body}>{t("autoTrack.exploreBody")}</Text>
        {track ? (
          <AppButton
            label={t(
              chosenTrack?.id === track.id ? "autoTrack.completeMyTrack" : "autoTrack.useAsGoal",
            )}
            variant="cta"
            icon="compass-outline"
            busy={busyTrackId === track.id}
            onPress={() => void doChooseGoal(track.id)}
          />
        ) : null}
        <SectionHeader
          title={t("catalog.learningPath")}
          icon="file-tree"
          area={theme.areas.study}
        />
        {subject.modules.map((catalogModule, index) => {
          const moduleName = catalogName(catalogModule.name, locale);
          const present = state.presentModuleIds.has(catalogModule.id);
          const topic = present
            ? topics.find(
                (entry) =>
                  entry.subjectId === state.existingSubjectId &&
                  entry.parentTopicId === null &&
                  (entry.name === catalogModule.name["pt-BR"] ||
                    entry.name === catalogModule.name["en-US"]),
              )
            : undefined;
          const record = topic ? statuses[topic.id] : undefined;
          return (
            <Card key={catalogModule.id}>
              <View style={styles.moduleRow}>
                <ListRow
                  label={t("catalog.moduleOrder", { order: index + 1, name: moduleName })}
                  icon={moduleIcon(catalogModule.id, subject.id)}
                  value={present ? t("catalog.modulePresent") : undefined}
                />
                <View style={styles.subtopics}>
                  {catalogModule.subtopics.map((sub) => (
                    <Text key={sub.id} style={styles.body}>
                      {catalogName(sub.name, locale)}
                    </Text>
                  ))}
                </View>
                {record ? (
                  <MetaLine
                    parts={[
                      t(
                        record.status === "ready"
                          ? "catalog.statusReady"
                          : record.status === "preparing"
                            ? "catalog.statusPreparing"
                            : "catalog.statusPartial",
                      ),
                      t("catalog.moduleCounts", {
                        lessons: record.lessons,
                        questions: record.questions,
                        flashcards: record.flashcards,
                      }),
                    ]}
                  />
                ) : null}
              </View>
            </Card>
          );
        })}
      </View>
    );
  }

  /* Track exploration: subjects inside ------------------------------- */
  if (track) {
    const entries = trackSubjects(track);
    const rows: CatalogSubject[][] = [];
    for (let index = 0; index < entries.length; index += 2) {
      rows.push(entries.slice(index, index + 2));
    }
    return (
      <View style={styles.sections}>
        <SectionBack label={t("catalog.backToTracks")} onBack={() => setTrackId(null)} />
        {feedback}
        <SectionHeader
          title={catalogName(track.name, locale)}
          icon={track.icon}
          subtitle={catalogName(track.description, locale)}
        />
        <MetaLine
          parts={[
            t("catalog.subjectsCount", { count: entries.length }),
            t("catalog.modulesCount", { count: moduleCount(entries) }),
            chosenTrack?.id === track.id
              ? t("autoTrack.currentGoal", { track: catalogName(track.name, locale) })
              : null,
          ]}
        />
        <Text style={styles.body}>{t("autoTrack.goalSubtitle")}</Text>
        <AppButton
          label={t(
            chosenTrack?.id === track.id || subjects.length > 0
              ? "autoTrack.completeMyTrack"
              : "autoTrack.useAsGoal",
          )}
          variant="cta"
          icon="compass-outline"
          busy={busyTrackId === track.id}
          onPress={() => void doChooseGoal(track.id)}
        />
        {institutionForTrack(track.id) ? (
          <VestibulinhoCard institution={institutionForTrack(track.id)!} />
        ) : null}
        {rows.map((row, rowIndex) => (
          <CardRow key={row.map((entry) => entry.id).join("-")}>
            {row.map((entry, index) => subjectCard(entry, rowIndex * 2 + index))}
          </CardRow>
        ))}
      </View>
    );
  }

  /* Catalog home: goal question first, exploration below ------------- */
  const rowsOfTracks = (tracks: typeof CATALOG_TRACKS) => {
    const rows = [];
    for (let index = 0; index < tracks.length; index += 2) {
      rows.push(tracks.slice(index, index + 2));
    }
    return rows;
  };
  const trackRows = rowsOfTracks(CATALOG_TRACKS.filter((entry) => entry.group !== "vestibulinhos"));
  const vestibulinhoRows = rowsOfTracks(
    CATALOG_TRACKS.filter((entry) => entry.group === "vestibulinhos"),
  );
  const renderTrackRows = (rows: ReturnType<typeof rowsOfTracks>) =>
    rows.map((row) => (
      <CardRow key={row.map((entry) => entry.id).join("-")}>
        {row.map((entry) => {
          const entries = trackSubjects(entry);
          return (
            <FeatureCard
              key={entry.id}
              variant="compact"
              area={theme.areas[entry.area]}
              icon={entry.icon}
              title={catalogName(entry.name, locale)}
              subtitle={catalogName(entry.description, locale)}
              meta={t("catalog.trackMeta", {
                subjects: t("catalog.subjectsCount", { count: entries.length }),
                modules: t("catalog.modulesCount", { count: moduleCount(entries) }),
              })}
              onPress={() => setTrackId(entry.id)}
            />
          );
        })}
      </CardRow>
    ));
  return (
    <View style={styles.sections}>
      {feedback}
      <GoalPicker
        completing={!chosenTrack && subjects.length > 0}
        busyTrackId={busyTrackId}
        currentTrackId={chosenTrack?.id ?? null}
        onChooseGoal={(goalTrackId) => void doChooseGoal(goalTrackId)}
      />
      <SectionHeader
        title={t("autoTrack.exploreTitle")}
        icon="bookshelf"
        subtitle={t("autoTrack.exploreBody")}
      />
      <TextField
        label={t("catalog.searchPlaceholder")}
        icon="magnify"
        value={query}
        onChangeText={setQuery}
        placeholder={t("catalog.searchPlaceholder")}
        returnKeyType="search"
        autoCorrect={false}
      />
      {query.trim() ? (
        hits.length === 0 ? (
          <EmptyState
            icon="magnify"
            title={t("catalog.searchResults")}
            body={t("catalog.noResults")}
          />
        ) : (
          <>
            <SectionHeader title={t("catalog.searchResults")} icon="magnify" />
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
                    setTrackId(hit.track.id);
                    setSubjectId(hit.subject.id);
                    setQuery("");
                  }}
                />
              </Card>
            ))}
          </>
        )
      ) : (
        <>
          {renderTrackRows(trackRows)}
          <SectionHeader
            title={t("vestibulinho.sectionTitle")}
            icon="school-outline"
            subtitle={t("vestibulinho.sectionSubtitle")}
          />
          {renderTrackRows(vestibulinhoRows)}
        </>
      )}
    </View>
  );
}
