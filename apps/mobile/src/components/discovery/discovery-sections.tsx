/**
 * Online discovery sections: "Descobrir aulas" (A+B+C mix approved
 * by Gabriel 2026-12-28 — context entry opens a ready GlassSheet
 * drawer with a recommended lesson to watch/add in one tap, "ver
 * mais" expands to the B grade with the best non-duplicates
 * pre-selected and a fixed summary bar above the island, generic
 * entry opens straight in the grade; keyless YouTube search is the
 * invisible default, official BYOK lives only inside "ajustar")
 * "Buscar questões" lives in question-discovery-section.tsx
 * (A · Pronto p/ você, 2026-12-29). Duplicates are marked
 * "já tem" and never pre-selected; watching never obliges
 * saving. The catalog path skips previews entirely
 * (ready-made modules); this manual flow is the advanced option.
 */
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Image, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  normalizeSearchText,
  type Lesson,
  type Playlist,
  type Subject,
  type Topic,
} from "@study-platform/core";
import { isDiscoveryError, type LessonCandidate } from "@study-platform/discovery";

import { selectedItems, toggleSelected } from "../../services/ai-logic";
import {
  discoveryErrorMessageKey,
  duplicateLessonIndexes,
  formatDuration,
} from "../../services/discovery-logic";
import {
  getLessonSearchSource,
  getYouTubeKeyStatus,
  setLessonSearchSource,
  type LessonSearchSource,
  saveLessonCandidates,
  searchLessonsOnline,
} from "../../services/discovery-service";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { GlassSheet } from "../glass-sheet";
import { Icon } from "../icon";
import { IconButton } from "../icon-button";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { ChipRow, Notice, useLearningStyles } from "../learning/shared";
import { TextField } from "../text-field";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
import {
  destinationLabel,
  findSavedLesson,
  initialLessonDiscoveryMode,
  intentQuery,
  loadMoreSelection,
  preselectedLessonIndexes,
  recommendedLessonIndex,
  sheetOtherIndexes,
  type LessonDiscoveryMode,
} from "./lesson-discovery-logic";

const NONE = "none";
// RNTL selector identifiers (not UI text; module-level so the
// jsx-no-literals rule stays about visible strings).
const DISCOVER_WATCH_NOW_ID = "discover-watch-now";
const DISCOVER_ADD_RECOMMENDED_ID = "discover-add-recommended";
const DISCOVER_SEE_MORE_ID = "discover-see-more";
const DISCOVER_WATCH_FIRST_ID = "discover-watch-first";
const discoverSheetToggleId = (index: number) => `discover-sheet-toggle-${index}`;
const discoverCardId = (index: number) => `discover-card-${index}`;
const discoverRenameId = (index: number) => `discover-rename-${index}`;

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

/**
 * Focus-owned pinned summary bar, same pattern as practice-modes'
 * useOwnedQuestionChrome: tabs stay mounted under freezeOnBlur, so
 * the bar applies only while this surface is focused and clears on
 * blur/unmount (only if the store still holds this owner's chrome),
 * never leaking onto other tabs. Pathname "/study" is the second
 * guard in the Screen shell.
 */
function useOwnedDiscoveryChrome(chrome: QuestionChrome) {
  const setQuestionChrome = useUiStore((state) => state.setQuestionChrome);
  const [focused, setFocused] = useState(false);
  const chromeRef = useRef(chrome);
  chromeRef.current = chrome;
  const ownedRef = useRef<QuestionChrome | null>(null);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      ownedRef.current = chromeRef.current;
      setQuestionChrome(chromeRef.current);
      return () => setFocused(false);
    }, [setQuestionChrome]),
  );
  useEffect(() => {
    if (!focused) return;
    ownedRef.current = chrome;
    setQuestionChrome(chrome);
  }, [chrome, focused, setQuestionChrome]);
  useLayoutEffect(() => {
    if (!focused) return;
    return () => {
      if (ownedRef.current && useUiStore.getState().questionChrome === ownedRef.current) {
        setQuestionChrome(null);
      }
      ownedRef.current = null;
    };
  }, [focused, setQuestionChrome]);
}

/* Lessons ------------------------------------------------------------ */

export interface LessonDiscoveryProps {
  subjects: Subject[];
  topics: Topic[];
  playlists: Playlist[];
  lessons: Lesson[];
  onSaved: () => void;
  /** Opens a saved lesson in the in-app player (study handleOpenLesson). */
  onOpenLesson?: ((lesson: Lesson) => void) | undefined;
}

interface SavedLessonsInfo {
  count: number;
  firstExternalId: string;
  firstUrl: string;
  titles: { externalId: string; title: string }[];
  destination: string | null;
}

export function LessonDiscoverySection({
  subjects,
  topics,
  playlists,
  lessons,
  onSaved,
  onOpenLesson,
}: LessonDiscoveryProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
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
  const [savedInfo, setSavedInfo] = useState<SavedLessonsInfo | null>(null);
  const [newlyAdded, setNewlyAdded] = useState<ReadonlySet<string>>(() => new Set());
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [activeIntent, setActiveIntent] = useState<string | null>(null);
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sheetScrollOffsetRef = useRef(0);
  const lastSearchRef = useRef<{ query: string; source: LessonSearchSource } | null>(null);
  // Leaving the section cancels the in-flight search.
  useEffect(() => () => abortRef.current?.abort(), []);

  const catalogParams = useLocalSearchParams<{
    catalogQuery?: string;
    catalogSubject?: string;
    catalogTopic?: string;
  }>();
  const catalogPrefillKey = `${catalogParams.catalogQuery ?? ""}|${catalogParams.catalogSubject ?? ""}|${catalogParams.catalogTopic ?? ""}`;
  const matchedSubject = catalogParams.catalogSubject
    ? subjects.find(
        (entry) =>
          normalizeSearchText(entry.name) ===
          normalizeSearchText(catalogParams.catalogSubject ?? ""),
      )
    : undefined;
  const matchedTopic =
    matchedSubject && catalogParams.catalogTopic
      ? topics.find(
          (entry) =>
            entry.subjectId === matchedSubject.id &&
            normalizeSearchText(entry.name) ===
              normalizeSearchText(catalogParams.catalogTopic ?? ""),
        )
      : undefined;
  const [mode, setMode] = useState<LessonDiscoveryMode>(() =>
    initialLessonDiscoveryMode({
      matchedSubject: Boolean(matchedSubject),
      matchedTopic: Boolean(matchedTopic),
    }),
  );

  useEffect(() => {
    getYouTubeKeyStatus()
      .then((status) => setKeyConfigured(status.configured))
      .catch(() => setKeyConfigured(false));
    getLessonSearchSource()
      .then(setSource)
      .catch(() => setSource("keyless"));
    // Mount-only: source/key status restore.
  }, [setSource]);

  const subject = subjects.find((entry) => entry.id === subjectId) ?? null;
  const topic = topics.find((entry) => entry.id === topicId) ?? null;
  const playlist = playlists.find((entry) => entry.id === playlistId) ?? null;
  const subjectTopics = topics.filter((entry) => entry.subjectId === subjectId);
  const destination = destinationLabel({
    subjectName: subject?.name,
    topicName: topic?.name,
    playlistName: playlist?.name,
  });
  const duplicates = candidates ? duplicateLessonIndexes(candidates, lessons) : new Set<number>();
  const recommendedIndex = candidates ? recommendedLessonIndex(candidates, duplicates) : -1;
  // Selected destination first (ajustar may change it); the matched
  // catalog context covers the frame before the prefill effect runs.
  const contextName = topic?.name ?? subject?.name ?? matchedTopic?.name ?? matchedSubject?.name;

  const runSearch = async (options?: {
    pageToken?: string | null | undefined;
    queryOverride?: string | undefined;
    sourceOverride?: LessonSearchSource | undefined;
  }) => {
    if (busy) return;
    const pageToken = options?.pageToken ?? null;
    const effectiveSource = options?.sourceOverride ?? source;
    const effectiveQuery = (options?.queryOverride ?? query).trim() || subject?.name || "";
    if (!effectiveQuery) {
      setError(t("discovery.needQuery"));
      return;
    }
    setBusy(true);
    setError(null);
    setSavedInfo(null);
    lastSearchRef.current = { query: effectiveQuery, source: effectiveSource };
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await searchLessonsOnline(
        effectiveQuery,
        locale,
        10,
        pageToken,
        controller.signal,
        effectiveSource,
      );
      const merged =
        pageToken && candidates ? [...candidates, ...result.candidates] : result.candidates;
      const deduped = merged.filter(
        (candidate, index) =>
          merged.findIndex((entry) => entry.externalId === candidate.externalId) === index,
      );
      const dedupedDuplicates = duplicateLessonIndexes(deduped, lessons);
      setCandidates(deduped);
      // Load more preserves the user's choices (top-up only); a
      // fresh search pre-selects just the best non-duplicates.
      setSelected(
        pageToken && candidates
          ? loadMoreSelection(
              selected,
              Math.min(candidates.length, deduped.length),
              deduped.length,
              dedupedDuplicates,
            )
          : preselectedLessonIndexes(deduped.length, dedupedDuplicates),
      );
      setRenamingIndex(null);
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
  const runSearchRef = useRef(runSearch);
  runSearchRef.current = runSearch;

  // Context entry (module topic deep-link): prefill, open the drawer
  // over the page and auto-run the keyless search once per context.
  // Unmatched params fall back to the grade with the query prefilled.
  const handledContextRef = useRef<string | null>(null);
  const matchedSubjectId = matchedSubject?.id ?? null;
  const matchedTopicId = matchedTopic?.id ?? null;
  const matchedSubjectName = matchedSubject?.name ?? null;
  const matchedTopicName = matchedTopic?.name ?? null;
  useEffect(() => {
    if (!catalogParams.catalogQuery && !catalogParams.catalogSubject) return;
    if (handledContextRef.current === catalogPrefillKey) return;
    // Subjects may still be loading; wait for the match instead of
    // downgrading a real context entry to the generic grade.
    if (catalogParams.catalogSubject && !matchedSubjectId && subjects.length === 0) return;
    handledContextRef.current = catalogPrefillKey;
    const contextQuery =
      catalogParams.catalogQuery ??
      [matchedSubjectName, matchedTopicName].filter(Boolean).join(" ");
    if (contextQuery) setQuery(contextQuery);
    if (matchedSubjectId) {
      setSubjectId(matchedSubjectId);
      setTopicId(matchedTopicId ?? NONE);
    }
    setMode(
      initialLessonDiscoveryMode({
        matchedSubject: Boolean(matchedSubjectId),
        matchedTopic: Boolean(matchedTopicId),
      }),
    );
    setAdjustOpen(false);
    setActiveIntent(null);
    if (matchedSubjectId && contextQuery) {
      // Keyless by default and invisible: the auto-search never
      // depends on (or asks for) the optional official key.
      void runSearchRef.current({ queryOverride: contextQuery, sourceOverride: "keyless" });
    }
  }, [
    catalogPrefillKey,
    catalogParams.catalogQuery,
    catalogParams.catalogSubject,
    matchedSubjectId,
    matchedTopicId,
    matchedSubjectName,
    matchedTopicName,
    subjects.length,
    setQuery,
    setSubjectId,
    setTopicId,
  ]);

  const saveCandidates = async (list: LessonCandidate[]) => {
    if (list.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const count = await saveLessonCandidates(list, {
        subjectId: subjectId === NONE ? null : subjectId,
        topicId: topicId === NONE ? null : topicId,
        playlistId: playlistId === NONE ? null : playlistId,
      });
      setNewlyAdded(new Set(list.map((candidate) => candidate.externalId)));
      setSavedInfo({
        count,
        firstExternalId: list[0]!.externalId,
        firstUrl: list[0]!.url,
        titles: list.map((candidate) => ({
          externalId: candidate.externalId,
          title: candidate.title,
        })),
        destination,
      });
      setCandidates(null);
      setSelected(new Set());
      setNextPageToken(null);
      setRenamingIndex(null);
      setAdjustOpen(false);
      // Adding closes the drawer; the grade page shows the success
      // state with "Assistir a primeira" once refresh lands.
      setMode("grade");
      onSaved();
    } catch {
      setError(t("study.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };
  const saveSelectedRef = useRef<() => void>(() => undefined);
  saveSelectedRef.current = () => {
    if (candidates) void saveCandidates(selectedItems(candidates, selected));
  };

  // Fixed summary bar above the island (Screen shell footer slot,
  // same pin as setup B / the session Responder; island untouched).
  // Only in the grade, only with candidates, only while focused.
  const summaryChrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/study",
      hideHeader: false,
      footer:
        mode === "grade" && candidates && candidates.length > 0
          ? {
              label: t("discovery.saveSelected", { count: selected.size }),
              actionLabel: t("discovery.addLesson"),
              actionIcon: "plus",
              summaryTitle: t("discovery.selectedCount", { count: selected.size }),
              summarySubtitle: destination
                ? t("discovery.summaryDestination", { destination })
                : t("discovery.summaryDestinationFallback"),
              busy,
              disabled: selected.size === 0,
              testID: "discover-add-selected",
              onPress: () => saveSelectedRef.current(),
            }
          : null,
    }),
    [mode, candidates, selected.size, destination, busy, t],
  );
  useOwnedDiscoveryChrome(summaryChrome);

  /**
   * Watch without obliging save: a saved/duplicate lesson opens in
   * the in-app player; an unsaved candidate opens on YouTube
   * externally — never as a transient Lesson, because the player
   * upserts to the DB and would silently save it.
   */
  const watchCandidate = (candidate: LessonCandidate) => {
    const saved = findSavedLesson(candidate, lessons);
    if (saved && onOpenLesson) {
      setMode("grade");
      onOpenLesson(saved);
      return;
    }
    void Linking.openURL(candidate.url).catch(() => undefined);
  };

  const knownIntents = [
    ...(contextName ? [contextName] : []),
    t("discovery.intentReview"),
    t("discovery.intentExercises"),
  ];
  const applyIntent = (intent: string) => {
    if (busy) return;
    const next = intentQuery(query.trim() || subject?.name || "", intent, knownIntents);
    setQuery(next);
    setActiveIntent(intent);
    void runSearch({ queryOverride: next });
  };

  const onQueryChange = (value: string) => {
    setQuery(value);
    setActiveIntent(null);
  };

  const local = StyleSheet.create({
    heading: {
      color: theme.colors.onSurface,
      fontSize: typography.title,
      lineHeight: typography.title * typography.lineHeightMultiplier,
      fontWeight: "800",
    },
    sheetHeader: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing.sm },
    sheetHeaderTexts: { flex: 1, minWidth: 0, gap: 2 },
    sheetScroll: { flexGrow: 0, flexShrink: 1 },
    sheetContent: { gap: theme.spacing.md, paddingBottom: theme.spacing.sm },
    heroThumbWrap: { borderRadius: theme.shape.large, overflow: "hidden" },
    heroThumb: {
      width: "100%",
      aspectRatio: 16 / 9,
      resizeMode: "cover",
      backgroundColor: theme.colors.surfaceVariant,
    },
    thumbPlaceholder: {
      width: "100%",
      aspectRatio: 16 / 9,
      backgroundColor: theme.colors.surfaceVariant,
      alignItems: "center",
      justifyContent: "center",
    },
    durationBadge: {
      position: "absolute",
      right: 8,
      bottom: 8,
      backgroundColor: "rgba(0,0,0,0.72)",
      borderRadius: theme.shape.small,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    durationBadgeText: {
      color: "#FFFFFF",
      fontSize: typography.caption,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },
    seal: {
      position: "absolute",
      left: 8,
      top: 8,
      backgroundColor: theme.colors.warning,
      borderRadius: theme.shape.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    sealNew: { backgroundColor: theme.colors.success },
    sealText: { color: "#FFFFFF", fontSize: typography.caption, fontWeight: "800" },
    checkBadge: {
      position: "absolute",
      right: 8,
      top: 8,
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: theme.areas.study.onContainer,
      alignItems: "center",
      justifyContent: "center",
    },
    compactRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      minHeight: 64,
    },
    compactThumbWrap: { width: 96, borderRadius: theme.shape.medium, overflow: "hidden" },
    compactThumb: {
      width: 96,
      aspectRatio: 16 / 9,
      resizeMode: "cover",
      backgroundColor: theme.colors.surfaceVariant,
    },
    compactTexts: { flex: 1, minWidth: 0, gap: 2 },
    compactTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    grid: { gap: theme.spacing.sm },
    gridRow: { flexDirection: "row", gap: theme.spacing.sm, minWidth: 0 },
    gridCard: {
      flex: 1,
      flexShrink: 1,
      minWidth: 0,
      borderRadius: theme.shape.card,
      borderWidth: 1,
      borderColor: theme.effects.translucent
        ? theme.colors.glassBorder
        : theme.colors.outlineVariant,
      backgroundColor: theme.colors.surfaceContainerLow,
      overflow: "hidden",
    },
    gridCardSelected: { borderColor: theme.areas.study.accent, borderWidth: 2 },
    gridCardSpacer: { flex: 1, minWidth: 0 },
    gridTexts: { padding: theme.spacing.sm, gap: 2 },
    gridTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.label + 2,
      lineHeight: (typography.label + 2) * 1.2,
      fontWeight: "700",
    },
    gridActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      paddingHorizontal: theme.spacing.xs,
      paddingBottom: theme.spacing.xs,
    },
    renameWrap: { paddingHorizontal: theme.spacing.sm, paddingBottom: theme.spacing.sm },
    skeletonCard: {
      borderRadius: theme.shape.card,
      backgroundColor: theme.colors.surfaceVariant,
      opacity: 0.55,
    },
    savedTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      minHeight: 32,
    },
  });

  const durationBadge = (candidate: LessonCandidate) => {
    const duration = formatDuration(candidate.durationSeconds);
    if (!duration) return null;
    return (
      <View style={local.durationBadge} pointerEvents="none">
        <Text style={local.durationBadgeText}>{duration}</Text>
      </View>
    );
  };

  const candidateSeal = (candidate: LessonCandidate, index: number) => {
    if (newlyAdded.has(candidate.externalId)) {
      return (
        <View style={[local.seal, local.sealNew]} pointerEvents="none">
          <Text style={local.sealText}>{t("discovery.addedNewBadge")}</Text>
        </View>
      );
    }
    if (duplicates.has(index)) {
      return (
        <View style={local.seal} pointerEvents="none">
          <Text style={local.sealText}>{t("discovery.alreadyHaveBadge")}</Text>
        </View>
      );
    }
    return null;
  };

  const candidateA11yLabel = (candidate: LessonCandidate, index: number) =>
    [
      candidate.title,
      candidate.channelTitle
        ? t("discovery.channelLabel", { channel: candidate.channelTitle })
        : null,
      formatDuration(candidate.durationSeconds)
        ? t("discovery.durationLabel", {
            duration: formatDuration(candidate.durationSeconds) ?? "",
          })
        : null,
      duplicates.has(index) ? t("discovery.duplicateLesson") : null,
      selected.has(index) ? t("discovery.selectedBadge") : t("discovery.notSelectedBadge"),
    ]
      .filter(Boolean)
      .join(". ");

  const adjustPanel = (
    <View style={styles.actions}>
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
            ...subjectTopics.map((entry) => ({
              value: entry.id,
              label: entry.name,
              icon: profileModuleIcon(subject?.name ?? "", entry.name),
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
            ...playlists.map((entry) => ({
              value: entry.id,
              label: entry.name,
              icon: "playlist-play" as const,
            })),
          ]}
          selected={playlistId}
          onSelect={setPlaylistId}
        />
      ) : null}
      {/* Official BYOK source lives only here, never in the main flow. */}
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
          void setLessonSearchSource(next).catch(() => undefined);
          if (next === "official" && keyConfigured === false) return;
          if (query.trim() || subject?.name) {
            void runSearch({ sourceOverride: next });
          }
        }}
      />
      {source === "official" && keyConfigured === false ? (
        <EmptyState
          icon="key-outline"
          title={t("discovery.noKeyTitle")}
          body={t("discovery.noKeyBody")}
          actionLabel={t("discovery.openSettings")}
          onAction={() => router.push({ pathname: "/settings", params: { section: "discovery" } })}
        />
      ) : null}
    </View>
  );

  const searchField = (testID: string) => (
    <TextField
      testID={testID}
      label={t("discovery.queryLabel")}
      icon="magnify"
      value={query}
      onChangeText={onQueryChange}
      placeholder={subject?.name ?? t("discovery.queryPlaceholder")}
      returnKeyType="search"
      onSubmitEditing={() => void runSearch()}
    />
  );

  const searchActions = (
    <View style={styles.actions}>
      <AppButton
        label={busy ? t("discovery.searching") : t("discovery.searchLessons")}
        icon="magnify"
        variant="primary"
        busy={busy}
        onPress={() => void runSearch()}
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
  );

  const errorBlock = error ? (
    <View style={styles.actions}>
      <Notice tone="error" icon="alert-circle-outline" text={error} />
      {lastSearchRef.current ? (
        <AppButton
          label={t("discovery.retrySearch")}
          icon="refresh"
          variant="tonal"
          busy={busy}
          onPress={() =>
            void runSearch({
              queryOverride: lastSearchRef.current?.query,
              sourceOverride: lastSearchRef.current?.source,
            })
          }
        />
      ) : null}
    </View>
  ) : null;

  const skeleton = (
    <View
      style={styles.actions}
      accessible
      accessibilityLabel={t("discovery.searching")}
      accessibilityLiveRegion="polite"
    >
      <View style={[local.skeletonCard, { height: 180 }]} />
      <View style={[local.skeletonCard, { height: 64 }]} />
      <View style={[local.skeletonCard, { height: 64 }]} />
      <AppButton
        label={t("discovery.cancelSearch")}
        icon="close"
        variant="ghost"
        onPress={() => abortRef.current?.abort()}
      />
    </View>
  );

  const recommended = candidates && recommendedIndex >= 0 ? candidates[recommendedIndex]! : null;
  const sheetOthers = candidates ? sheetOtherIndexes(candidates.length, recommendedIndex) : [];

  const isSheet = mode === "sheet";
  const sheetContent = (
    <View style={local.sheetContent}>
      <View style={local.sheetHeader}>
        <View style={local.sheetHeaderTexts}>
          <Text style={local.heading} accessibilityRole="header">
            {contextName
              ? t("discovery.heroFor", { name: contextName })
              : t("discovery.lessonsTitle")}
          </Text>
          {destination ? (
            <Text style={ui.caption}>{t("discovery.heroReason", { destination })}</Text>
          ) : null}
        </View>
        <IconButton
          icon="close"
          label={t("practice.close")}
          glass
          onPress={() => setMode("grade")}
        />
      </View>
      {searchField("discover-sheet-search")}
      {errorBlock}
      {busy && (!candidates || candidates.length === 0) ? skeleton : null}
      {!busy && candidates !== null && candidates.length === 0 ? (
        <EmptyState
          icon="magnify"
          title={t("discovery.noResultsTitle")}
          body={t("discovery.noResultsBody")}
        />
      ) : null}
      {recommended ? (
        <View style={styles.actions}>
          <View style={local.heroThumbWrap}>
            {recommended.thumbnailUrl ? (
              <Image
                source={{ uri: recommended.thumbnailUrl }}
                style={local.heroThumb}
                accessibilityLabel={recommended.title}
              />
            ) : (
              <View style={local.thumbPlaceholder}>
                <Icon name="youtube" size={40} color={theme.colors.onSurfaceMuted} />
              </View>
            )}
            {durationBadge(recommended)}
          </View>
          <View style={styles.rowActions}>
            <Chip icon="star-outline" label={t("discovery.recommendedBadge")} tone="primary" />
          </View>
          <Text style={ui.title}>{recommended.title}</Text>
          <Text style={ui.caption}>
            {[
              recommended.channelTitle,
              formatDuration(recommended.durationSeconds)
                ? t("discovery.durationLabel", {
                    duration: formatDuration(recommended.durationSeconds) ?? "",
                  })
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <View style={styles.gridRow}>
            <View style={styles.gridItem}>
              <AppButton
                label={t("discovery.watchNow")}
                accessibilityLabel={t("discovery.watchNamed", { title: recommended.title })}
                icon="play"
                variant="primary"
                glass="prominent"
                testID={DISCOVER_WATCH_NOW_ID}
                onPress={() => watchCandidate(recommended)}
              />
            </View>
            <View style={styles.gridItem}>
              <AppButton
                label={t("discovery.addLesson")}
                accessibilityLabel={t("discovery.addLessonNamed", { title: recommended.title })}
                icon="plus"
                variant="tonal"
                busy={busy}
                testID={DISCOVER_ADD_RECOMMENDED_ID}
                onPress={() => void saveCandidates([recommended])}
              />
            </View>
          </View>
        </View>
      ) : candidates && candidates.length > 0 && !busy ? (
        <Notice tone="warning" icon="alert-outline" text={t("discovery.duplicateLesson")} />
      ) : null}
      {sheetOthers.length > 0 ? (
        <View style={styles.actions}>
          <Text style={styles.label}>{t("discovery.otherOptionsTitle")}</Text>
          {sheetOthers.map((index) => {
            const candidate = candidates![index]!;
            const isDuplicate = duplicates.has(index);
            return (
              <View key={candidate.externalId} style={local.compactRow}>
                <Pressable
                  style={{ flex: 1, minWidth: 0 }}
                  accessibilityRole="button"
                  accessibilityLabel={t("discovery.watchNamed", { title: candidate.title })}
                  onPress={() => watchCandidate(candidate)}
                >
                  <View style={[local.compactRow, { minHeight: 0 }]}>
                    <View style={local.compactThumbWrap}>
                      {candidate.thumbnailUrl ? (
                        <Image
                          source={{ uri: candidate.thumbnailUrl }}
                          style={local.compactThumb}
                          accessibilityLabel={candidate.title}
                        />
                      ) : (
                        <View style={[local.thumbPlaceholder, { width: 96 }]}>
                          <Icon name="youtube" size={24} color={theme.colors.onSurfaceMuted} />
                        </View>
                      )}
                      {durationBadge(candidate)}
                      {candidateSeal(candidate, index)}
                    </View>
                    <View style={local.compactTexts}>
                      <Text style={local.compactTitle} numberOfLines={2}>
                        {candidate.title}
                      </Text>
                      {candidate.channelTitle ? (
                        <Text style={ui.caption} numberOfLines={1}>
                          {candidate.channelTitle}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </Pressable>
                {isDuplicate ? (
                  <IconButton
                    icon="play"
                    label={t("discovery.watchNamed", { title: candidate.title })}
                    onPress={() => watchCandidate(candidate)}
                  />
                ) : (
                  <IconButton
                    icon={selected.has(index) ? "check" : "plus"}
                    label={candidateA11yLabel(candidate, index)}
                    selected={selected.has(index)}
                    testID={discoverSheetToggleId(index)}
                    onPress={() => setSelected((current) => toggleSelected(current, index))}
                  />
                )}
              </View>
            );
          })}
        </View>
      ) : null}
      {candidates && candidates.length > 0 ? (
        <AppButton
          label={t("discovery.seeMoreOptions")}
          icon="chevron-down"
          variant="tonal"
          testID={DISCOVER_SEE_MORE_ID}
          onPress={() => setMode("grade")}
        />
      ) : null}
      <AppButton
        label={t("discovery.adjustDestination")}
        icon="tune"
        variant="ghost"
        expanded={adjustOpen}
        onPress={() => setAdjustOpen((open) => !open)}
      />
      {isSheet && adjustOpen ? adjustPanel : null}
      <Text style={ui.caption}>{t("discovery.attributionLabel", { attribution: "YouTube" })}</Text>
    </View>
  );

  const savedFirst = savedInfo
    ? findSavedLesson({ externalId: savedInfo.firstExternalId, url: savedInfo.firstUrl }, lessons)
    : null;

  const gridRows: number[][] = [];
  if (candidates) {
    for (let index = 0; index < candidates.length; index += 2) {
      gridRows.push([index, index + 1].filter((entry) => entry < candidates.length));
    }
  }

  return (
    <View style={styles.sections}>
      <View style={styles.actions}>
        <Text style={local.heading} accessibilityRole="header">
          {contextName
            ? t("discovery.heroFor", { name: contextName })
            : t("discovery.lessonsTitle")}
        </Text>
        <Text style={ui.body}>
          {destination
            ? t("discovery.gradeContext", { destination })
            : t("discovery.gradeContextFallback")}
        </Text>
      </View>
      {searchField("discover-search")}
      {searchActions}
      {candidates !== null ? (
        <View style={styles.rowActions}>
          {contextName ? (
            <Chip
              label={contextName}
              icon="file-tree"
              selected={activeIntent === contextName}
              onPress={() => applyIntent(contextName)}
            />
          ) : null}
          <Chip
            label={t("discovery.intentReview")}
            icon="refresh"
            selected={activeIntent === t("discovery.intentReview")}
            onPress={() => applyIntent(t("discovery.intentReview"))}
          />
          <Chip
            label={t("discovery.intentExercises")}
            icon="pencil-outline"
            selected={activeIntent === t("discovery.intentExercises")}
            onPress={() => applyIntent(t("discovery.intentExercises"))}
          />
          <Chip
            label={t("discovery.adjustLabel")}
            icon="tune"
            selected={adjustOpen}
            expanded={adjustOpen}
            onPress={() => setAdjustOpen((open) => !open)}
          />
        </View>
      ) : null}
      {mode === "grade" && adjustOpen ? adjustPanel : null}
      {mode === "grade" ? errorBlock : null}
      {savedInfo ? (
        <Card>
          <Notice
            tone="success"
            icon="check-circle-outline"
            text={t("discovery.savedLessons", { count: savedInfo.count })}
          />
          {savedInfo.destination ? (
            <Text style={ui.caption}>
              {t("discovery.gradeContext", { destination: savedInfo.destination })}
            </Text>
          ) : null}
          {savedInfo.titles.map(({ externalId, title }) => (
            <View key={externalId} style={local.savedTitleRow}>
              <Chip icon="check" label={t("discovery.addedNewBadge")} tone="success" size="small" />
              <Text style={[local.compactTitle, { flex: 1, minWidth: 0 }]} numberOfLines={2}>
                {title}
              </Text>
            </View>
          ))}
          <View style={styles.actions}>
            {savedFirst && onOpenLesson ? (
              <AppButton
                label={t("discovery.watchFirst")}
                icon="play"
                variant="primary"
                testID={DISCOVER_WATCH_FIRST_ID}
                onPress={() => onOpenLesson(savedFirst)}
              />
            ) : null}
            <AppButton
              label={t("discovery.discoverMore")}
              icon="magnify"
              variant="ghost"
              onPress={() => setSavedInfo(null)}
            />
          </View>
        </Card>
      ) : null}
      {busy && (!candidates || candidates.length === 0) && mode === "grade" ? skeleton : null}
      {!busy && candidates !== null && candidates.length === 0 ? (
        <EmptyState
          icon="magnify"
          title={t("discovery.noResultsTitle")}
          body={t("discovery.noResultsBody")}
        />
      ) : null}
      {candidates && candidates.length > 0 ? (
        <View style={local.grid}>
          {gridRows.map((row) => (
            <View key={row.join("-")} style={local.gridRow}>
              {row.map((index) => {
                const candidate = candidates[index]!;
                const isDuplicate = duplicates.has(index);
                const isSelected = selected.has(index);
                return (
                  <View
                    key={candidate.externalId}
                    style={[local.gridCard, isSelected ? local.gridCardSelected : null]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={candidateA11yLabel(candidate, index)}
                      accessibilityState={{ selected: isSelected }}
                      testID={discoverCardId(index)}
                      onPress={() => {
                        if (isDuplicate) watchCandidate(candidate);
                        else setSelected((current) => toggleSelected(current, index));
                      }}
                    >
                      <View>
                        {candidate.thumbnailUrl ? (
                          <Image
                            source={{ uri: candidate.thumbnailUrl }}
                            style={local.heroThumb}
                            accessibilityLabel={candidate.title}
                          />
                        ) : (
                          <View style={local.thumbPlaceholder}>
                            <Icon name="youtube" size={32} color={theme.colors.onSurfaceMuted} />
                          </View>
                        )}
                        {durationBadge(candidate)}
                        {candidateSeal(candidate, index)}
                        {isSelected ? (
                          <View style={local.checkBadge} pointerEvents="none">
                            <Icon name="check" size={16} color={theme.areas.study.container} />
                          </View>
                        ) : null}
                      </View>
                      <View style={local.gridTexts}>
                        <Text style={local.gridTitle} numberOfLines={2}>
                          {candidate.title}
                        </Text>
                        {candidate.channelTitle ? (
                          <Text style={ui.caption} numberOfLines={1}>
                            {candidate.channelTitle}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                    {renamingIndex === index ? (
                      <View style={local.renameWrap}>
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
                      </View>
                    ) : null}
                    <View style={local.gridActions}>
                      <IconButton
                        icon="play"
                        label={t("discovery.watchNamed", { title: candidate.title })}
                        onPress={() => watchCandidate(candidate)}
                      />
                      {!isDuplicate ? (
                        <IconButton
                          icon="pencil-outline"
                          label={t("discovery.renameLesson")}
                          selected={renamingIndex === index}
                          testID={discoverRenameId(index)}
                          onPress={() =>
                            setRenamingIndex((current) => (current === index ? null : index))
                          }
                        />
                      ) : null}
                    </View>
                  </View>
                );
              })}
              {row.length === 1 ? <View style={local.gridCardSpacer} /> : null}
            </View>
          ))}
          {nextPageToken ? (
            <AppButton
              label={t("discovery.loadMore")}
              icon="refresh"
              variant="tonal"
              busy={busy}
              onPress={() => void runSearch({ pageToken: nextPageToken })}
            />
          ) : null}
          <Text style={ui.caption}>
            {t("discovery.attributionLabel", { attribution: "YouTube" })}
          </Text>
        </View>
      ) : null}
      <GlassSheet
        visible={isSheet}
        onClose={() => setMode("grade")}
        closeLabel={t("practice.close")}
        scrollOffsetRef={sheetScrollOffsetRef}
      >
        <ScrollView
          style={local.sheetScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          onScroll={(event) => {
            sheetScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
          }}
        >
          {sheetContent}
        </ScrollView>
      </GlassSheet>
    </View>
  );
}
