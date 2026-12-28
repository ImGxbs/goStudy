/**
 * Online discovery sections (pre-Stage 8 step): "Descobrir aulas"
 * (keyless YouTube search, official BYOK optional → preview/edit/select → save as Lessons) and
 * "Buscar questões" (expanded official bank/ENEM/OpenTDB →
 * preview/edit/select → save into
 * the question bank with attribution/license). Card-hub pattern,
 * area colors, i18n, accessibility; duplicates start deselected
 * with a warning. Answer keys are NEVER shown in previews: options
 * render plain, and the gabarito/explanation sit behind an explicit
 * spoiler toggle (default off) — the user meets the answer only
 * after answering in Practice. The catalog path skips previews
 * entirely (ready-made modules); this manual flow is the advanced
 * option.
 */
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Image, Linking, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  normalizeSearchText,
  type Lesson,
  type Playlist,
  type Question,
  type Subject,
  type Topic,
} from "@study-platform/core";
import {
  ALL_PRACTICE_BANCAS,
  ENEM_YEARS,
  EXPANDED_BANCAS,
  isDiscoveryError,
  OPENTDB_CATEGORIES,
  type EnemDiscipline,
  type LessonCandidate,
  type QuestionCandidate,
} from "@study-platform/discovery";
import { formatDate } from "@study-platform/i18n";

import {
  appendedSelection,
  initialSelection,
  selectedItems,
  toggleSelected,
} from "../../services/ai-logic";
import {
  candidateProvenance,
  discoveryErrorMessageKey,
  duplicateLessonIndexes,
  duplicateQuestionIndexes,
  enemDisciplineForSubject,
  formatDuration,
} from "../../services/discovery-logic";
import {
  getLessonSearchSource,
  getYouTubeKeyStatus,
  setLessonSearchSource,
  type LessonSearchSource,
  saveLessonCandidates,
  saveQuestionCandidates,
  searchLessonsOnline,
  searchQuestionsOnline,
} from "../../services/discovery-service";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore } from "../../store/ui-store";
import { GlassIconTile } from "../gradient-surface";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { ChipRow, Notice, NoticeSlot, useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { Segmented } from "../segmented";
import { TextField } from "../text-field";
import { hasRichImages } from "../../services/rich-text-logic";
import { RichText } from "../rich-text";
import {
  enemAreaIcon,
  profileModuleIcon,
  profileSubjectIcon,
  subjectIcon,
} from "../../knowledge-web/knowledge-icons";

const NONE = "none";
const COUNTS = ["5", "10", "20"] as const;

function useDiscoveryStyles() {
  const theme = useTheme();
  const typography = useTypography();
  return StyleSheet.create({
    thumbnail: {
      width: "100%",
      aspectRatio: 16 / 9,
      resizeMode: "cover",
      borderRadius: theme.shape.medium,
      backgroundColor: theme.colors.surfaceVariant,
    },
    title: {
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    caption: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      lineHeight: typography.caption * typography.lineHeightMultiplier,
    },
    option: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    correct: {
      color: theme.colors.success,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
  });
}

function SelectToggle({ selected, onToggle }: { selected: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <Chip
      icon={selected ? "check" : "plus"}
      label={selected ? t("discovery.selectedBadge") : t("discovery.notSelectedBadge")}
      selected={selected}
      onPress={onToggle}
    />
  );
}

/* Lessons ------------------------------------------------------------ */

export interface LessonDiscoveryProps {
  subjects: Subject[];
  topics: Topic[];
  playlists: Playlist[];
  lessons: Lesson[];
  onSaved: () => void;
}

export function LessonDiscoverySection({
  subjects,
  topics,
  playlists,
  lessons,
  onSaved,
}: LessonDiscoveryProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const styles = useLearningStyles();
  const ui = useDiscoveryStyles();
  const locale = useUiStore((state) => state.locale);
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [source, setSource] = usePreservedState<LessonSearchSource>(
    "discoverLessons:source",
    "keyless",
  );
  const [query, setQuery] = usePreservedState("discoverLessons:query", "");
  const [subjectId, setSubjectId] = usePreservedState<string>("discoverLessons:subjectId", NONE);
  const [topicId, setTopicId] = usePreservedState<string>("discoverLessons:topicId", NONE);
  const [playlistId, setPlaylistId] = usePreservedState<string>("discoverLessons:playlistId", NONE);
  const [candidates, setCandidates] = usePreservedState<LessonCandidate[] | null>(
    "discoverLessons:candidates",
    null,
  );
  const [selected, setSelected] = usePreservedState<ReadonlySet<number>>(
    "discoverLessons:selected",
    () => new Set(),
  );
  const [nextPageToken, setNextPageToken] = usePreservedState<string | null>(
    "discoverLessons:nextPageToken",
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // M4: leaving the section cancels the in-flight search.
  useEffect(() => () => abortRef.current?.abort(), []);
  const catalogParams = useLocalSearchParams<{
    catalogQuery?: string;
    catalogSubject?: string;
    catalogTopic?: string;
  }>();
  const catalogPrefillKey = `${catalogParams.catalogQuery ?? ""}|${catalogParams.catalogSubject ?? ""}|${catalogParams.catalogTopic ?? ""}`;
  useEffect(() => {
    if (!catalogParams.catalogQuery && !catalogParams.catalogSubject) return;
    if (catalogParams.catalogQuery) setQuery(catalogParams.catalogQuery);
    const matchedSubject = catalogParams.catalogSubject
      ? subjects.find(
          (entry) =>
            normalizeSearchText(entry.name) ===
            normalizeSearchText(catalogParams.catalogSubject ?? ""),
        )
      : undefined;
    if (matchedSubject) {
      setSubjectId(matchedSubject.id);
      const matchedTopic = catalogParams.catalogTopic
        ? topics.find(
            (entry) =>
              entry.subjectId === matchedSubject.id &&
              normalizeSearchText(entry.name) ===
                normalizeSearchText(catalogParams.catalogTopic ?? ""),
          )
        : undefined;
      setTopicId(matchedTopic?.id ?? NONE);
    }
    // Prefill once per distinct catalog deep-link.
  }, [catalogPrefillKey]);

  useEffect(() => {
    getYouTubeKeyStatus()
      .then((status) => setKeyConfigured(status.configured))
      .catch(() => setKeyConfigured(false));
    getLessonSearchSource()
      .then(setSource)
      .catch(() => setSource("keyless"));
  }, []);

  const subject = subjects.find((entry) => entry.id === subjectId) ?? null;
  const subjectTopics = topics.filter((topic) => topic.subjectId === subjectId);
  const duplicates = candidates ? duplicateLessonIndexes(candidates, lessons) : new Set<number>();

  const runSearch = async (pageToken: string | null) => {
    if (busy) return;
    const effectiveQuery = query.trim() || subject?.name || "";
    if (!effectiveQuery) {
      setError(t("discovery.needQuery"));
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await searchLessonsOnline(
        effectiveQuery,
        locale,
        10,
        pageToken,
        controller.signal,
        source,
      );
      const merged =
        pageToken && candidates ? [...candidates, ...result.candidates] : result.candidates;
      const deduped = merged.filter(
        (candidate, index) =>
          merged.findIndex((entry) => entry.externalId === candidate.externalId) === index,
      );
      setCandidates(deduped);
      // "Load more" keeps the user's page-1 choices; only new items
      // get the initial selection.
      setSelected(
        pageToken && candidates
          ? appendedSelection(
              selected,
              Math.min(candidates.length, deduped.length),
              deduped.length,
              duplicateLessonIndexes(deduped, lessons),
            )
          : initialSelection(deduped.length, duplicateLessonIndexes(deduped, lessons)),
      );
      setNextPageToken(result.nextPageToken);
    } catch (caught) {
      // Deliberate cancel (exit/unmount) is not an error state.
      if (!(isDiscoveryError(caught) && caught.code === "cancelled")) {
        setError(
          t(
            isDiscoveryError(caught)
              ? discoveryErrorMessageKey(caught.code)
              : "discovery.errorUnavailable",
          ),
        );
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const onSave = async () => {
    if (!candidates || busy) return;
    setBusy(true);
    setError(null);
    try {
      const count = await saveLessonCandidates(selectedItems(candidates, selected), {
        subjectId: subjectId === NONE ? null : subjectId,
        topicId: topicId === NONE ? null : topicId,
        playlistId: playlistId === NONE ? null : playlistId,
      });
      setMessage(t("discovery.savedLessons", { count }));
      setCandidates(null);
      setSelected(new Set());
      setNextPageToken(null);
      onSaved();
    } catch {
      setError(t("study.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sections}>
      <Card backgroundColor={theme.areas.study.container}>
        <GlassIconTile area={theme.areas.study} icon="youtube" />
        <SectionHeader
          icon="compass-outline"
          title={t("discovery.lessonsTitle")}
          subtitle={t("discovery.lessonsBody")}
        />
        <ChipRow
          label={t("discovery.lessonSourceLabel")}
          options={[
            { value: "keyless", label: t("discovery.providerYoutubeKeyless"), icon: "youtube" },
            { value: "official", label: t("discovery.officialSource"), icon: "key-outline" },
          ]}
          selected={source}
          onSelect={(value) => {
            const next = value as LessonSearchSource;
            setSource(next);
            setCandidates(null);
            setNextPageToken(null);
            void setLessonSearchSource(next).catch(() => undefined);
          }}
        />
        <Text style={ui.caption}>{t("discovery.keylessNote")}</Text>
        {source === "official" && keyConfigured === false ? (
          <EmptyState
            icon="key-outline"
            title={t("discovery.noKeyTitle")}
            body={t("discovery.noKeyBody")}
            actionLabel={t("discovery.openSettings")}
            onAction={() =>
              router.push({ pathname: "/settings", params: { section: "discovery" } })
            }
          />
        ) : null}
        <TextField
          label={t("discovery.queryLabel")}
          helper={t("discovery.queryHint")}
          icon="magnify"
          value={query}
          onChangeText={setQuery}
          placeholder={subject?.name ?? t("discovery.queryPlaceholder")}
          returnKeyType="search"
          onSubmitEditing={() => void runSearch(null)}
        />
        <ChipRow
          label={t("discovery.subjectLabel")}
          options={[
            { value: NONE, label: t("discovery.noSubject"), icon: "bookshelf" },
            ...subjects.map((entry) => ({
              value: entry.id,
              label: entry.name,
              icon: profileSubjectIcon(entry),
            })),
          ]}
          selected={subjectId}
          onSelect={(value) => {
            setSubjectId(value);
            setTopicId(NONE);
          }}
        />
        {subjectTopics.length > 0 ? (
          <ChipRow
            label={t("discovery.topicLabel")}
            options={[
              { value: NONE, label: t("discovery.noTopic"), icon: "file-tree" },
              ...subjectTopics.map((topic) => ({
                value: topic.id,
                label: topic.name,
                icon: profileModuleIcon(subject?.name ?? "", topic.name),
              })),
            ]}
            selected={topicId}
            onSelect={setTopicId}
          />
        ) : null}
        {playlists.length > 0 ? (
          <ChipRow
            label={t("discovery.playlistLabel")}
            options={[
              { value: NONE, label: t("discovery.noPlaylist"), icon: "playlist-play" },
              ...playlists.map((playlist) => ({
                value: playlist.id,
                label: playlist.name,
                icon: "playlist-play" as const,
              })),
            ]}
            selected={playlistId}
            onSelect={setPlaylistId}
          />
        ) : null}
        <View style={styles.actions}>
          <AppButton
            label={busy ? t("discovery.searching") : t("discovery.searchLessons")}
            icon="magnify"
            variant="primary"
            busy={busy}
            onPress={() => void runSearch(null)}
          />
          {busy ? (
            <AppButton
              label={t("discovery.cancelSearch")}
              icon="close"
              variant="ghost"
              onPress={() => abortRef.current?.abort()}
            />
          ) : null}
        </View>
        <Text style={ui.caption}>
          {t("discovery.attributionLabel", { attribution: "YouTube" })}
        </Text>
      </Card>

      <NoticeSlot reserved={false}>
        {message ? <Notice tone="success" icon="check-circle-outline" text={message} /> : null}
        {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
      </NoticeSlot>

      {candidates !== null && candidates.length === 0 ? (
        <EmptyState
          icon="magnify"
          title={t("discovery.noResultsTitle")}
          body={t("discovery.noResultsBody")}
        />
      ) : null}

      {candidates && candidates.length > 0 ? (
        <>
          <SectionHeader
            title={t("discovery.resultsTitle")}
            icon="youtube"
            subtitle={t("discovery.previewBody")}
          />
          {[...new Map(candidates.map((entry) => [entry.externalId, entry])).values()].map(
            (candidate, index) => {
              const duration = formatDuration(candidate.durationSeconds);
              const published = candidate.publishedAt
                ? formatDate(new Date(candidate.publishedAt), locale)
                : null;
              return (
                <Card key={candidate.externalId}>
                  {candidate.thumbnailUrl ? (
                    <Image
                      source={{ uri: candidate.thumbnailUrl }}
                      style={ui.thumbnail}
                      accessibilityLabel={candidate.title}
                    />
                  ) : null}
                  <Text style={ui.title}>{candidate.title}</Text>
                  <View style={styles.rowActions}>
                    {candidate.channelTitle ? (
                      <Chip
                        icon="account-outline"
                        label={t("discovery.channelLabel", { channel: candidate.channelTitle })}
                      />
                    ) : null}
                    {duration ? (
                      <Chip
                        icon="clock-outline"
                        label={t("discovery.durationLabel", { duration })}
                      />
                    ) : null}
                    {published ? (
                      <Chip
                        icon="calendar-outline"
                        label={t("discovery.publishedLabel", { date: published })}
                      />
                    ) : null}
                    <Chip
                      icon="youtube"
                      label={t("discovery.attributionLabel", {
                        attribution: candidate.attribution,
                      })}
                    />
                  </View>
                  {duplicates.has(index) ? (
                    <Notice
                      origin="static"
                      tone="warning"
                      icon="alert-outline"
                      text={t("discovery.duplicateLesson")}
                    />
                  ) : null}
                  <TextField
                    label={t("discovery.editTitle")}
                    icon="pencil-outline"
                    value={candidate.title}
                    onChangeText={(title) =>
                      setCandidates((current) =>
                        (current ?? []).map((entry, entryIndex) =>
                          entryIndex === index ? { ...entry, title } : entry,
                        ),
                      )
                    }
                    placeholder={t("discovery.editTitle")}
                  />
                  <View style={styles.rowActions}>
                    <SelectToggle
                      selected={selected.has(index)}
                      onToggle={() => setSelected((current) => toggleSelected(current, index))}
                    />
                    <Chip
                      icon="open-in-new"
                      label={t("discovery.openOnYoutube")}
                      onPress={() => void Linking.openURL(candidate.url)}
                    />
                  </View>
                </Card>
              );
            },
          )}
          <View style={styles.actions}>
            <AppButton
              label={t("discovery.saveSelected", { count: selected.size })}
              icon="download-outline"
              variant="primary"
              busy={busy}
              disabled={selected.size === 0}
              onPress={() => void onSave()}
            />
            {nextPageToken ? (
              <AppButton
                label={t("discovery.loadMore")}
                icon="refresh"
                variant="tonal"
                busy={busy}
                onPress={() => void runSearch(nextPageToken)}
              />
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

/* Questions ---------------------------------------------------------- */

export interface QuestionDiscoveryProps {
  subjects: Subject[];
  topics: Topic[];
  questions: Question[];
  onSaved: () => void;
}

const DISCIPLINES: { value: EnemDiscipline; labelKey: string }[] = [
  { value: "linguagens", labelKey: "discovery.disciplineLinguagens" },
  { value: "ciencias-humanas", labelKey: "discovery.disciplineHumanas" },
  { value: "ciencias-natureza", labelKey: "discovery.disciplineNatureza" },
  { value: "matematica", labelKey: "discovery.disciplineMatematica" },
];

const MATERIAS: { value: string; labelKey: string }[] = [
  "matematica",
  "fisica",
  "quimica",
  "biologia",
  "portugues",
  "literatura",
  "historia",
  "geografia",
  "filosofia",
  "sociologia",
  "ingles",
  "espanhol",
  "artes",
].map((value) => ({
  value,
  labelKey: `discovery.materia${value.charAt(0).toUpperCase()}${value.slice(1)}`,
}));

const EXPANDED_YEARS = [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016];

/** Unofficial banks (labeled "banco não oficial") and the catalog
 * subjects each one honestly covers in manual search. */
type QuestionSource =
  "expanded-bank" | "enem" | "mmmlu" | "oab" | "poscomp" | "trivia-api" | "opentdb";

const UNOFFICIAL_SUBJECTS: Partial<Record<QuestionSource, { value: string; labelKey: string }[]>> =
  {
    mmmlu: [
      { value: "matematica", labelKey: "discovery.materiaMatematica" },
      { value: "fisica", labelKey: "discovery.materiaFisica" },
      { value: "quimica", labelKey: "discovery.materiaQuimica" },
      { value: "biologia", labelKey: "discovery.materiaBiologia" },
      { value: "historia", labelKey: "discovery.materiaHistoria" },
      { value: "geografia", labelKey: "discovery.materiaGeografia" },
      { value: "filosofia", labelKey: "discovery.materiaFilosofia" },
      { value: "sociologia", labelKey: "discovery.materiaSociologia" },
      { value: "informatica", labelKey: "discovery.materiaInformatica" },
      { value: "administracao", labelKey: "discovery.materiaAdministracao" },
      { value: "contabilidade", labelKey: "discovery.materiaContabilidade" },
      { value: "raciocinio-logico", labelKey: "discovery.materiaRaciocinioLogico" },
    ],
    oab: [
      { value: "direito-constitucional", labelKey: "discovery.materiaDireitoConstitucional" },
      { value: "direito-administrativo", labelKey: "discovery.materiaDireitoAdministrativo" },
      { value: "direito-penal", labelKey: "discovery.materiaDireitoPenal" },
      { value: "direito-civil", labelKey: "discovery.materiaDireitoCivil" },
    ],
    poscomp: [{ value: "informatica", labelKey: "discovery.materiaInformatica" }],
    "trivia-api": [
      { value: "ingles", labelKey: "discovery.materiaIngles" },
      { value: "atualidades", labelKey: "discovery.materiaAtualidades" },
    ],
  };

export function QuestionDiscoverySection({ subjects, questions, onSaved }: QuestionDiscoveryProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = useLearningStyles();
  const ui = useDiscoveryStyles();
  const [source, setSource] = usePreservedState<QuestionSource>(
    "discoverQuestions:source",
    "expanded-bank",
  );
  const [banca, setBanca] = usePreservedState<string>("discoverQuestions:banca", "any");
  const [materia, setMateria] = usePreservedState<string>("discoverQuestions:materia", "any");
  const [unofficialSubject, setUnofficialSubject] = usePreservedState<string>(
    "discoverQuestions:unofficialSubject",
    "informatica",
  );
  const [expandedYear, setExpandedYear] = usePreservedState<string>(
    "discoverQuestions:expandedYear",
    "any",
  );
  const [year, setYear] = usePreservedState<string>(
    "discoverQuestions:year",
    String(ENEM_YEARS[0] ?? 2023),
  );
  const [discipline, setDiscipline] = usePreservedState<EnemDiscipline>(
    "discoverQuestions:discipline",
    "matematica",
  );
  const [keyword, setKeyword] = usePreservedState("discoverQuestions:keyword", "");
  const [categoryId, setCategoryId] = usePreservedState<string>(
    "discoverQuestions:categoryId",
    "9",
  );
  const [difficulty, setDifficulty] = usePreservedState<string>(
    "discoverQuestions:difficulty",
    "any",
  );
  const [questionType, setQuestionType] = usePreservedState<string>(
    "discoverQuestions:questionType",
    "any",
  );
  const [count, setCount] = usePreservedState<string>("discoverQuestions:count", "10");
  const [subjectId, setSubjectId] = usePreservedState<string>("discoverQuestions:subjectId", NONE);
  const [subjectName, setSubjectName] = usePreservedState("discoverQuestions:subjectName", "");
  const [candidates, setCandidates] = usePreservedState<QuestionCandidate[] | null>(
    "discoverQuestions:candidates",
    null,
  );
  const [selected, setSelected] = usePreservedState<ReadonlySet<number>>(
    "discoverQuestions:selected",
    () => new Set(),
  );
  // Spoiler gate: indexes whose gabarito the user explicitly revealed.
  const [revealed, setRevealed] = usePreservedState<ReadonlySet<number>>(
    "discoverQuestions:revealed",
    () => new Set(),
  );
  const [offset, setOffset] = usePreservedState("discoverQuestions:offset", 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // M4: leaving the section cancels the in-flight search.
  useEffect(() => () => abortRef.current?.abort(), []);
  const catalogParams = useLocalSearchParams<{
    catalogSubject?: string;
    catalogKeyword?: string;
  }>();
  const catalogPrefillKey = `${catalogParams.catalogSubject ?? ""}|${catalogParams.catalogKeyword ?? ""}`;
  useEffect(() => {
    if (!catalogParams.catalogSubject && !catalogParams.catalogKeyword) return;
    setSource("enem");
    if (catalogParams.catalogKeyword) setKeyword(catalogParams.catalogKeyword);
    if (catalogParams.catalogSubject) {
      setSubjectName(catalogParams.catalogSubject);
      const mapped = enemDisciplineForSubject(catalogParams.catalogSubject);
      if (mapped) setDiscipline(mapped);
      const matched = subjects.find(
        (entry) =>
          normalizeSearchText(entry.name) ===
          normalizeSearchText(catalogParams.catalogSubject ?? ""),
      );
      if (matched) setSubjectId(matched.id);
    }
    // Prefill once per distinct catalog deep-link.
  }, [catalogPrefillKey]);

  const subject = subjects.find((entry) => entry.id === subjectId) ?? null;
  const duplicates = candidates
    ? duplicateQuestionIndexes(candidates, questions)
    : new Set<number>();
  const disciplineLabel =
    DISCIPLINES.find((entry) => entry.value === discipline)?.labelKey ?? DISCIPLINES[0]!.labelKey;
  const categoryLabel =
    OPENTDB_CATEGORIES.find((entry) => String(entry.id) === categoryId)?.nameKey ??
    OPENTDB_CATEGORIES[0]!.nameKey;
  const unofficialSubjects = UNOFFICIAL_SUBJECTS[source] ?? [];
  const effectiveUnofficialSubject =
    unofficialSubjects.find((entry) => entry.value === unofficialSubject)?.value ??
    unofficialSubjects[0]?.value ??
    null;

  const runSearch = async (nextOffset: number, append: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await searchQuestionsOnline(
        source,
        {
          count: Number(count),
          year:
            source === "expanded-bank"
              ? expandedYear === "any"
                ? null
                : Number(expandedYear)
              : Number(year),
          discipline,
          keyword: keyword.trim() || null,
          keywordStrict: source === "expanded-bank" && keyword.trim().length > 0,
          categoryId: Number(categoryId),
          difficulty:
            difficulty === "easy" || difficulty === "medium" || difficulty === "hard"
              ? difficulty
              : null,
          questionType:
            questionType === "multiple_choice" || questionType === "true_false"
              ? questionType
              : null,
          offset: nextOffset,
          bancas:
            source === "expanded-bank" ? (banca === "any" ? ALL_PRACTICE_BANCAS : [banca]) : null,
          materia: source === "expanded-bank" && materia !== "any" ? materia : null,
          catalogSubjectId: effectiveUnofficialSubject,
          seed:
            source === "expanded-bank" || effectiveUnofficialSubject
              ? `search:${nextOffset}:${Date.now()}`
              : null,
        },
        controller.signal,
      );
      const merged =
        append && candidates ? [...candidates, ...result.candidates] : result.candidates;
      const deduped = merged.filter(
        (candidate, index) =>
          merged.findIndex((entry) => entry.externalId === candidate.externalId) === index,
      );
      setCandidates(deduped);
      if (append && candidates) {
        setSelected(
          appendedSelection(
            selected,
            Math.min(candidates.length, deduped.length),
            deduped.length,
            duplicateQuestionIndexes(deduped, questions),
          ),
        );
      } else {
        setSelected(initialSelection(deduped.length, duplicateQuestionIndexes(deduped, questions)));
        // Spoiler opt-in is per search: revealed indexes from the
        // previous result set must never expose new answers.
        setRevealed(new Set());
      }
      setOffset(nextOffset);
    } catch (caught) {
      // Deliberate cancel (exit/unmount) is not an error state.
      if (!(isDiscoveryError(caught) && caught.code === "cancelled")) {
        setError(
          t(
            isDiscoveryError(caught)
              ? discoveryErrorMessageKey(caught.code)
              : "discovery.errorUnavailable",
          ),
        );
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const onSave = async () => {
    if (!candidates || busy) return;
    const fallbackName =
      source === "expanded-bank"
        ? materia !== "any"
          ? t(MATERIAS.find((entry) => entry.value === materia)?.labelKey ?? "discovery.materiaAny")
          : t("discovery.providerExpanded")
        : effectiveUnofficialSubject
          ? t(
              unofficialSubjects.find((entry) => entry.value === effectiveUnofficialSubject)
                ?.labelKey ?? "discovery.materiaAny",
            )
          : t(source === "enem" ? disciplineLabel : categoryLabel);
    const targetName = subjectName.trim() || subject?.name || fallbackName;
    if (!targetName) {
      setError(t("discovery.needSubject"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await saveQuestionCandidates(selectedItems(candidates, selected), {
        subjectId: subjectId === NONE ? null : subjectId,
        subjectName: targetName,
        topicId: null,
        topicName: null,
      });
      setMessage(t("discovery.savedQuestions", { count: saved }));
      setCandidates(null);
      setSelected(new Set());
      setRevealed(new Set());
      onSaved();
    } catch {
      setError(t("practice.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sections}>
      <Card backgroundColor={theme.areas.practice.container}>
        <GlassIconTile area={theme.areas.practice} icon="cloud-search-outline" />
        <SectionHeader
          icon="help-circle-outline"
          title={t("discovery.questionsTitle")}
          subtitle={t("discovery.questionsBody")}
        />
        <Text style={styles.label}>{t("discovery.sourceLabel")}</Text>
        <Segmented
          accessibilityLabel={t("discovery.sourceLabel")}
          options={[
            {
              value: "expanded-bank",
              label: t("discovery.providerExpanded"),
              icon: "bank-outline",
            },
            { value: "enem", label: t("discovery.providerEnem"), icon: "school-outline" },
            { value: "mmmlu", label: t("discovery.providerMmmlu"), icon: "translate" },
            { value: "oab", label: t("discovery.providerOab"), icon: "scale-balance" },
            { value: "poscomp", label: t("discovery.providerPoscomp"), icon: "laptop" },
            {
              value: "trivia-api",
              label: t("discovery.providerTriviaApi"),
              icon: "help-circle-outline",
            },
            {
              value: "opentdb",
              label: t("discovery.providerOpenTdb"),
              icon: "help-circle-outline",
            },
          ]}
          value={source}
          onChange={(value) => {
            setSource(value);
            setCandidates(null);
            setOffset(0);
          }}
        />
        <Text style={ui.body}>
          {t(
            source === "expanded-bank"
              ? "discovery.expandedNote"
              : source === "enem"
                ? "discovery.enemNote"
                : source === "mmmlu"
                  ? "discovery.mmmluNote"
                  : source === "oab"
                    ? "discovery.oabNote"
                    : source === "poscomp"
                      ? "discovery.poscompNote"
                      : source === "trivia-api"
                        ? "discovery.triviaNote"
                        : "discovery.englishNote",
          )}
        </Text>

        {source === "expanded-bank" ? (
          <>
            <ChipRow
              label={t("discovery.bancaLabel")}
              options={[
                { value: "any", label: t("discovery.bancaAny"), icon: "bank-outline" as const },
                ...EXPANDED_BANCAS.map((entry) => ({
                  value: entry.code,
                  label: entry.nome,
                  icon: "school-outline" as const,
                })),
              ]}
              selected={banca}
              onSelect={setBanca}
            />
            <ChipRow
              label={t("discovery.materiaLabel")}
              options={[
                { value: "any", label: t("discovery.materiaAny"), icon: "tag-outline" as const },
                ...MATERIAS.map((entry) => ({
                  value: entry.value,
                  label: t(entry.labelKey),
                  icon: subjectIcon(entry.value),
                })),
              ]}
              selected={materia}
              onSelect={setMateria}
            />
            <Text style={styles.label}>{t("discovery.yearLabel")}</Text>
            <Segmented
              accessibilityLabel={t("discovery.yearLabel")}
              options={[
                { value: "any", label: t("discovery.yearAny") },
                ...EXPANDED_YEARS.map((entry) => ({ value: String(entry), label: String(entry) })),
              ]}
              value={expandedYear}
              onChange={setExpandedYear}
            />
            <Text style={styles.label}>{t("discovery.difficultyLabel")}</Text>
            <Segmented
              accessibilityLabel={t("discovery.difficultyLabel")}
              options={[
                { value: "any", label: t("discovery.difficultyAny") },
                { value: "easy", label: t("practice.difficultyEasy") },
                { value: "medium", label: t("practice.difficultyMedium") },
                { value: "hard", label: t("practice.difficultyHard") },
              ]}
              value={difficulty}
              onChange={setDifficulty}
            />
            <TextField
              label={t("discovery.keywordLabel")}
              icon="magnify"
              value={keyword}
              onChangeText={setKeyword}
              placeholder={t("discovery.keywordPlaceholder")}
            />
          </>
        ) : source === "enem" ? (
          <>
            <Text style={styles.label}>{t("discovery.yearLabel")}</Text>
            <Segmented
              accessibilityLabel={t("discovery.yearLabel")}
              options={ENEM_YEARS.map((entry) => ({ value: String(entry), label: String(entry) }))}
              value={year}
              onChange={setYear}
            />
            <ChipRow
              label={t("discovery.disciplineLabel")}
              options={DISCIPLINES.map((entry) => ({
                value: entry.value,
                label: t(entry.labelKey),
                icon: enemAreaIcon(entry.value),
              }))}
              selected={discipline}
              onSelect={(value) => setDiscipline(value as EnemDiscipline)}
            />
            <TextField
              label={t("discovery.keywordLabel")}
              icon="magnify"
              value={keyword}
              onChangeText={setKeyword}
              placeholder={t("discovery.keywordPlaceholder")}
            />
          </>
        ) : unofficialSubjects.length > 0 ? (
          <>
            <ChipRow
              label={t("discovery.materiaLabel")}
              options={unofficialSubjects.map((entry) => ({
                value: entry.value,
                label: t(entry.labelKey),
                icon: subjectIcon(entry.value),
              }))}
              selected={effectiveUnofficialSubject ?? ""}
              onSelect={setUnofficialSubject}
            />
            <Text style={styles.label}>{t("discovery.difficultyLabel")}</Text>
            <Segmented
              accessibilityLabel={t("discovery.difficultyLabel")}
              options={[
                { value: "any", label: t("discovery.difficultyAny") },
                { value: "easy", label: t("practice.difficultyEasy") },
                { value: "medium", label: t("practice.difficultyMedium") },
                { value: "hard", label: t("practice.difficultyHard") },
              ]}
              value={difficulty}
              onChange={setDifficulty}
            />
            <TextField
              label={t("discovery.keywordLabel")}
              icon="magnify"
              value={keyword}
              onChangeText={setKeyword}
              placeholder={t("discovery.keywordPlaceholder")}
            />
          </>
        ) : (
          <>
            <ChipRow
              label={t("discovery.categoryLabel")}
              options={OPENTDB_CATEGORIES.map((entry) => ({
                value: String(entry.id),
                label: t(entry.nameKey),
                icon: "tag-outline" as const,
              }))}
              selected={categoryId}
              onSelect={setCategoryId}
            />
            <Text style={styles.label}>{t("discovery.difficultyLabel")}</Text>
            <Segmented
              accessibilityLabel={t("discovery.difficultyLabel")}
              options={[
                { value: "any", label: t("discovery.difficultyAny") },
                { value: "easy", label: t("practice.difficultyEasy") },
                { value: "medium", label: t("practice.difficultyMedium") },
                { value: "hard", label: t("practice.difficultyHard") },
              ]}
              value={difficulty}
              onChange={setDifficulty}
            />
            <Text style={styles.label}>{t("discovery.typeLabel")}</Text>
            <Segmented
              accessibilityLabel={t("discovery.typeLabel")}
              options={[
                { value: "any", label: t("discovery.typeAny") },
                { value: "multiple_choice", label: t("discovery.typeMultiple") },
                { value: "true_false", label: t("discovery.typeBoolean") },
              ]}
              value={questionType}
              onChange={setQuestionType}
            />
          </>
        )}

        <Text style={styles.label}>{t("discovery.countLabel")}</Text>
        <Segmented
          accessibilityLabel={t("discovery.countLabel")}
          options={COUNTS.map((entry) => ({ value: entry, label: entry }))}
          value={count}
          onChange={setCount}
        />
        <ChipRow
          label={t("discovery.subjectLabel")}
          options={[
            { value: NONE, label: t("discovery.subjectFreeText"), icon: "pencil-outline" },
            ...subjects.map((entry) => ({
              value: entry.id,
              label: entry.name,
              icon: profileSubjectIcon(entry),
            })),
          ]}
          selected={subjectId}
          onSelect={(value) => {
            setSubjectId(value);
            const picked = subjects.find((entry) => entry.id === value);
            const mapped = picked ? enemDisciplineForSubject(picked.name) : null;
            if (mapped) setDiscipline(mapped);
          }}
        />
        {subjectId === NONE ? (
          <TextField
            label={t("discovery.subjectFreeText")}
            helper={t("discovery.needSubject")}
            icon="bookshelf"
            value={subjectName}
            onChangeText={setSubjectName}
            placeholder={t(source === "enem" ? disciplineLabel : categoryLabel)}
          />
        ) : null}
        <View style={styles.actions}>
          <AppButton
            label={busy ? t("discovery.searching") : t("discovery.searchQuestions")}
            icon="magnify"
            variant="primary"
            busy={busy}
            onPress={() => void runSearch(0, false)}
          />
          {busy ? (
            <AppButton
              label={t("discovery.cancelSearch")}
              icon="close"
              variant="ghost"
              onPress={() => abortRef.current?.abort()}
            />
          ) : null}
        </View>
      </Card>

      <NoticeSlot reserved={false}>
        {message ? <Notice tone="success" icon="check-circle-outline" text={message} /> : null}
        {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
      </NoticeSlot>
      {candidates !== null && candidates.length === 0 ? (
        <EmptyState
          icon="magnify"
          title={t("discovery.noResultsTitle")}
          body={t("discovery.noResultsBody")}
        />
      ) : null}

      {candidates && candidates.length > 0 ? (
        <>
          <SectionHeader
            title={t("discovery.resultsTitle")}
            icon="help-circle-outline"
            subtitle={t("discovery.previewBody")}
          />
          {[...new Map(candidates.map((entry) => [entry.externalId, entry])).values()].map(
            (candidate, index) => {
              const mcPayload =
                candidate.type === "multiple_choice" && "options" in candidate.payload
                  ? candidate.payload
                  : null;
              const tfCorrect =
                candidate.type === "true_false" && "correct" in candidate.payload
                  ? candidate.payload.correct
                  : null;
              const tfLabel =
                tfCorrect === null
                  ? null
                  : `${t("discovery.correctOption")}: ${t(
                      tfCorrect ? "practice.trueLabel" : "practice.falseLabel",
                    )}`;
              return (
                <Card key={candidate.externalId}>
                  <View style={styles.rowActions}>
                    {candidateProvenance(candidate).provenanceTier === "unofficial" ? (
                      <Chip
                        icon="alert-outline"
                        tone="warning"
                        label={t("provenance.unofficialSource", {
                          source:
                            candidateProvenance(candidate).sourceName ?? candidate.attribution,
                        })}
                      />
                    ) : null}
                    <Chip icon="school-outline" label={candidate.attribution} />
                    <Chip
                      icon="information-outline"
                      label={t("discovery.licenseLabel", { license: candidate.license })}
                    />
                    {candidate.category ? (
                      <Chip icon="tag-outline" label={candidate.category} />
                    ) : null}
                  </View>
                  {candidate.hasImages ? (
                    <Notice
                      tone="warning"
                      icon="alert-outline"
                      text={t("discovery.hasImages")}
                      origin="static"
                    />
                  ) : null}
                  {duplicates.has(index) ? (
                    <Notice
                      origin="static"
                      tone="warning"
                      icon="alert-outline"
                      text={t("discovery.duplicateQuestion")}
                    />
                  ) : null}
                  {hasRichImages(candidate.prompt) ? (
                    <RichText text={candidate.prompt} style={ui.body} />
                  ) : null}
                  <TextField
                    label={t("discovery.editPrompt")}
                    icon="pencil-outline"
                    value={candidate.prompt}
                    multiline
                    onChangeText={(prompt) =>
                      setCandidates((current) =>
                        (current ?? []).map((entry, entryIndex) =>
                          entryIndex === index ? { ...entry, prompt } : entry,
                        ),
                      )
                    }
                    placeholder={t("discovery.editPrompt")}
                  />
                  {mcPayload ? (
                    <View style={styles.actions}>
                      {mcPayload.options.map((option, optionIndex) => (
                        <RichText key={optionIndex} text={option} style={ui.option} />
                      ))}
                    </View>
                  ) : null}
                  <Text style={ui.caption}>{t("discovery.answerHidden")}</Text>
                  <View style={styles.rowActions}>
                    <Chip
                      icon={revealed.has(index) ? "eye-off-outline" : "eye-outline"}
                      label={
                        revealed.has(index)
                          ? t("discovery.hideAnswerSpoiler")
                          : t("discovery.showAnswerSpoiler")
                      }
                      selected={revealed.has(index)}
                      onPress={() =>
                        setRevealed((current) => {
                          const next = new Set(current);
                          if (next.has(index)) next.delete(index);
                          else next.add(index);
                          return next;
                        })
                      }
                    />
                  </View>
                  {revealed.has(index) ? (
                    <>
                      {mcPayload ? (
                        <Text style={ui.correct}>
                          {mcPayload.correctIndex === null
                            ? t("practice.pastExams.annulledAnswerKey")
                            : t("discovery.correctOptionLabel", {
                                option: mcPayload.options[mcPayload.correctIndex] ?? "",
                              })}
                        </Text>
                      ) : null}
                      {tfLabel ? <Text style={ui.correct}>{tfLabel}</Text> : null}
                      <TextField
                        label={t("discovery.editExplanation")}
                        icon="lightbulb-outline"
                        value={candidate.explanation ?? ""}
                        multiline
                        onChangeText={(explanation) =>
                          setCandidates((current) =>
                            (current ?? []).map((entry, entryIndex) =>
                              entryIndex === index
                                ? { ...entry, explanation: explanation.trim() ? explanation : null }
                                : entry,
                            ),
                          )
                        }
                        placeholder={t("practice.explanationPlaceholder")}
                      />
                    </>
                  ) : null}
                  <SelectToggle
                    selected={selected.has(index)}
                    onToggle={() => setSelected((current) => toggleSelected(current, index))}
                  />
                </Card>
              );
            },
          )}
          <View style={styles.actions}>
            <AppButton
              label={t("discovery.saveSelected", { count: selected.size })}
              icon="download-outline"
              variant="primary"
              busy={busy}
              disabled={selected.size === 0}
              onPress={() => void onSave()}
            />
            <AppButton
              label={t("discovery.loadMore")}
              icon="refresh"
              variant="tonal"
              busy={busy}
              onPress={() => void runSearch(offset + Number(count), true)}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}
