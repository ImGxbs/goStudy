/**
 * Online discovery sections: "Descobrir aulas" (A+B+C mix approved
 * by Gabriel 2026-12-28 — context entry opens a ready GlassSheet
 * drawer with a recommended lesson to watch/add in one tap, "ver
 * mais" expands to the B grade with the best non-duplicates
 * pre-selected and a fixed summary bar above the island, generic
 * entry opens straight in the grade; keyless YouTube search is the
 * invisible default, official BYOK lives only inside "ajustar")
 * and "Buscar questões" (expanded official bank/ENEM/OpenTDB →
 * preview/edit/select → save into the question bank with
 * attribution/license). Duplicates are marked "já tem" and never
 * pre-selected; watching never obliges saving. Answer keys are
 * NEVER shown in question previews: options render plain, and the
 * gabarito/explanation sit behind an explicit spoiler toggle
 * (default off) — the user meets the answer only after answering
 * in Practice. The catalog path skips previews entirely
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
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { GlassIconTile } from "../gradient-surface";
import { GlassSheet } from "../glass-sheet";
import { Icon } from "../icon";
import { IconButton } from "../icon-button";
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
const COUNTS = ["5", "10", "20"] as const;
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
