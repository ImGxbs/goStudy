import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../../src/components/app-text";
import { useTranslation } from "react-i18next";

import type { Lesson, LessonKind, Subject, Topic } from "@study-platform/core";

import { AppButton } from "../../src/components/app-button";
import { Card } from "../../src/components/card";
import { Chip } from "../../src/components/chip";
import { EmptyState } from "../../src/components/empty-state";
import { FeatureCard } from "../../src/components/feature-card";
import { HeroCard } from "../../src/components/hero-card";
import { SubjectTilesSection } from "../../src/components/home-layout-sections";
import { CardRow, useSectionParam } from "../../src/components/hub";
import { HubSkeleton } from "../../src/components/skeleton";
import {
  ContentArrival,
  ContentArrivalStack,
  useContentArrivalSignal,
} from "../../src/components/content-arrival";
import { Icon, type IconName } from "../../src/components/icon";
import { Notice } from "../../src/components/learning/shared";
import { ListRow, NavGroup } from "../../src/components/list-row";
import { ProgressBar } from "../../src/components/progress-bar";
import { Screen } from "../../src/components/screen";
import { SectionHeader } from "../../src/components/section-header";
import { Segmented } from "../../src/components/segmented";
import { TextField } from "../../src/components/text-field";
import {
  durationParts,
  orderedTrackSubjects,
  subjectProgress,
} from "../../src/catalog/auto-track-logic";
import {
  selectOtherSubjects,
  selectReviewTarget,
  selectStudyHero,
  shouldShowContextualReview,
} from "../../src/catalog/study-hub-logic";
import {
  chooseGoal,
  isAssembling,
  loadAutoTrackStatus,
  loadContinueWatching,
  prioritizeSubjectAssembly,
  resumeAutoTrackAssembly,
  type AutoTrackStatus,
  type ContinueWatching,
} from "../../src/catalog/auto-track-service";
import { trackById } from "../../src/catalog/catalog-logic";
import { addCatalogSelection } from "../../src/catalog/catalog-service";
import { CATALOG_SUBJECTS } from "../../src/catalog/catalog-data";
import { stripPathMeta } from "../../src/catalog/lesson-path-logic";
import {
  loadModulePrepStatuses,
  type ModulePrepRecord,
} from "../../src/catalog/module-prep-service";
import { AssemblyStatus, GoalPicker } from "../../src/components/catalog/auto-track";
import { CatalogSection } from "../../src/components/catalog/catalog-section";
import { KnowledgeWebSection } from "../../src/components/knowledge-web/knowledge-web-section";
import {
  SubjectLessons,
  type SubjectAnchorInfo,
} from "../../src/components/catalog/subject-lessons";
import {
  nextLessonAfter,
  sortSubjectsForStudy,
  subjectBucket,
  type SubjectBucket,
} from "../../src/ux/ux-logic";
import { BACK_PRIORITY } from "../../src/navigation/back-registry";
import { useBackHandler } from "../../src/navigation/use-back-handler";
import {
  createLoaderGate,
  getLoaderSnapshot,
  setLoaderSnapshot,
} from "../../src/store/loader-gate";
import { useUiStore } from "../../src/store/ui-store";
import { ModuleHome } from "../../src/components/catalog/module-home";
import { LessonDiscoverySection } from "../../src/components/discovery/discovery-sections";
import {
  addLessonToPlaylist,
  archiveSubject,
  createCategory,
  createLesson,
  createNote,
  createPlaylist,
  createSubject,
  createTag,
  createTopic,
  deleteCategory,
  deleteLesson,
  deleteNote,
  deletePlaylist,
  deleteSubject,
  deleteTag,
  deleteTopic,
  loadStudyData,
  openLesson,
  removePlaylistItem,
  renameSubject,
  tagLesson,
  toggleLessonCompleted,
  toggleLessonFavorite,
  toggleNoteFavorite,
  toggleSubjectFavorite,
  type StudyData,
} from "../../src/services/content-service";
import { SummaryPanel } from "../../src/components/refinement/ai-tools";
import { LessonPlayer } from "../../src/components/refinement/lesson-player";
import { ReadAloudButton } from "../../src/components/refinement/read-aloud";
import { youtubeVideoId } from "../../src/refinement/refinement2c-logic";
import { GuidedSessionSection } from "../../src/components/refinement/guided-session";
import { GlobalSearchSection } from "../../src/components/refinement/slice-d-cards";
import { usePressMotion } from "../../src/motion";
import { useTheme, useTypography } from "../../src/theme-context";
import { profileModuleIcon, profileSubjectIcon } from "../../src/knowledge-web/knowledge-icons";
import { SubjectBadge } from "../../src/components/subject-badge";

const KINDS: LessonKind[] = ["video", "article", "document", "link", "other"];
const KIND_KEYS: Record<LessonKind, string> = {
  video: "study.kindVideo",
  article: "study.kindArticle",
  document: "study.kindDocument",
  link: "study.kindLink",
  other: "study.kindOther",
};
/** Brand name, not translatable UI copy. */
const YOUTUBE_LABEL = "YouTube";

const KIND_ICONS: Record<LessonKind, IconName> = {
  video: "video-outline",
  article: "newspaper-variant-outline",
  document: "file-document-outline",
  link: "link-variant",
  other: "dots-horizontal-circle-outline",
};

/** Flatten a topic tree depth-first with indentation levels. */
function flattenTopics(topics: Topic[], subjectId: string): { topic: Topic; depth: number }[] {
  const children = new Map<string | null, Topic[]>();
  for (const topic of topics.filter((t) => t.subjectId === subjectId)) {
    const key = topic.parentTopicId;
    children.set(key, [...(children.get(key) ?? []), topic]);
  }
  const out: { topic: Topic; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const topic of children.get(parentId) ?? []) {
      out.push({ topic, depth });
      if (depth < 4) walk(topic.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/**
 * Study tab (Stage 4): content organization scoped to the active
 * profile — subjects/topics, lessons/materials (manual video links
 * opened in the original platform), playlists, notes, tags,
 * categories, favorites, and diacritics-insensitive global search.
 * Fully offline; data persists in SQLite.
 *
 * Presentation (Estudar A+ main screen only, Gabriel 2026-12-27):
 * complete continue hero (badge, real lesson, module position,
 * duration, progress, Assistir agora + Ver módulo), Outras matérias
 * 2x2 without repeating the hero subject, contextual review only
 * with a real flashcard count, and large Anotações / Descobrir /
 * Teia / Mais shortcuts. "Ver todas" still opens the existing
 * subjects section unchanged.
 * Sections render via the `section` route param (deep-linkable);
 * Matérias is the hero subject-card list (tap = lessons instantly),
 * while categories/subject CRUD/topics/lessons forms live unchanged
 * in the advanced manage section. The favorites filter is shared
 * state shown in manage and notes.
 * Cross-section selections (selected subject/playlist/lesson)
 * persist in state, so e.g. selecting a playlist then adding a
 * lesson from subjects still works. Logic/handlers unchanged.
 */
/** Deep-section header titles (Direction A): title = section. */
const STUDY_SECTION_TITLES = {
  now: "refinement.nowTitle",
  subjects: "declutter.subjectsButton",
  review: "declutter.quickReview",
  notes: "declutter.notesButton",
  discover: "declutter.discoverButton",
  catalog: "catalog.title",
  knowledge: "knowledgeWeb.title",
  search: "study.search",
  playlists: "study.playlists",
  tags: "study.tags",
  more: "declutter.more",
  manage: "declutter.manageSubjects",
} as const;

/** Estudar A+ shortcut: one large icon+label target, no thin pill. */
function StudyShortcut({
  label,
  icon,
  testID,
  onPress,
}: {
  label: string;
  icon: IconName;
  testID?: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Pressable
      {...press.handlers}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ flex: 1, minWidth: 0 }}
    >
      <Animated.View
        style={[
          press.style,
          {
            minHeight: 72,
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            paddingHorizontal: 6,
            paddingVertical: 10,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            backgroundColor: theme.colors.surface,
          },
        ]}
      >
        <Icon name={icon} size={24} color={theme.colors.onSurface} />
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.caption,
            fontWeight: "700",
            textAlign: "center",
          }}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

export default function StudyScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const reviewPress = usePressMotion({ haptic: "light" });
  const { section, open, close } = useSectionParam([
    "now",
    "subjects",
    "review",
    "notes",
    "discover",
    "catalog",
    "knowledge",
    "search",
    "playlists",
    "tags",
    "more",
    "manage",
  ] as const);
  // M8-lite: cached snapshot first (per profile).
  const [data, setData] = useState<StudyData | null>(() =>
    getLoaderSnapshot<StudyData>("study-data"),
  );
  const [loaded, setLoaded] = useState(false);
  // Pilot C4: fade only if the HubSkeleton was visible (a warm
  // loader snapshot paints content directly, no fade).
  const arrival = useContentArrivalSignal(!data && !loaded);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [subjectName, setSubjectName] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [topicName, setTopicName] = useState("");
  const [parentTopicId, setParentTopicId] = useState<string | null>(null);
  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonUrl, setLessonUrl] = useState("");
  const [lessonDescription, setLessonDescription] = useState("");
  const [lessonKind, setLessonKind] = useState<LessonKind>("video");
  const [playlistName, setPlaylistName] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [tagName, setTagName] = useState("");
  // Presentation-only state: async busy indicator, collapsible
  // new-subject form (FAB target), expanded secondary-action groups.
  const [busy, setBusy] = useState(false);
  const [showSubjectForm, setShowSubjectForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Zero-marking auto-track + subject-tap hero flow state.
  const locale = useUiStore((state) => state.locale);
  const deepLink = useLocalSearchParams<{ subjectId?: string; lessonId?: string }>();
  const [autoStatus, setAutoStatus] = useState<AutoTrackStatus | null>(null);
  const [prepStatuses, setPrepStatuses] = useState<Record<string, ModulePrepRecord>>({});
  const [assembling, setAssembling] = useState(isAssembling());
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [goalMessage, setGoalMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [showGoalPicker, setShowGoalPicker] = useState(false);
  const [continueEntry, setContinueEntry] = useState<ContinueWatching | null>(null);
  const [heroSubjectId, setHeroSubjectId] = useState<string | null>(null);
  const [highlightLessonId, setHighlightLessonId] = useState<string | null>(null);
  // R2.2: YouTube lessons play in-app (official embed); others and
  // owner-disabled embeds fall back to external open.
  const [playerLesson, setPlayerLesson] = useState<Lesson | null>(null);
  const [subjectAnchor, setSubjectAnchor] = useState<SubjectAnchorInfo | null>(null);

  // Home continue-watching deep link: exact subject + next lesson.
  useEffect(() => {
    if (typeof deepLink.subjectId === "string" && deepLink.subjectId) {
      setHeroSubjectId(deepLink.subjectId);
      setHighlightLessonId(
        typeof deepLink.lessonId === "string" && deepLink.lessonId ? deepLink.lessonId : null,
      );
    }
  }, [deepLink.subjectId, deepLink.lessonId]);

  const loaderGate = useRef(createLoaderGate()).current;
  const refresh = useCallback(async () => {
    // M8-lite: only the latest load for the current profile lands.
    const token = loaderGate.begin();
    const [studyData, status, records, nextLesson] = await Promise.all([
      loadStudyData(),
      loadAutoTrackStatus(locale).catch(() => null),
      loadModulePrepStatuses().catch(() => ({})),
      loadContinueWatching().catch(() => null),
    ]);
    if (!loaderGate.isCurrent(token)) return;
    if (studyData) setLoaderSnapshot("study-data", studyData);
    setData(studyData);
    setAutoStatus(status);
    setContinueEntry(nextLesson);
    setPrepStatuses(records);
    setAssembling(isAssembling());
    setLoaded(true);
  }, [locale, loaderGate]);

  /* Background fill reports progress per module; refresh the UI at
     most every 2s so seeded lessons/questions appear as they land
     without re-rendering on every module. */
  const lastProgressRefresh = useRef(0);
  const onAssemblyProgress = useCallback(() => {
    const now = Date.now();
    if (now - lastProgressRefresh.current < 2000) return;
    lastProgressRefresh.current = now;
    void refresh().catch(() => undefined);
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      refresh().catch(() => {
        if (!cancelled) setInlineError(t("study.errorGeneric"));
      });
      // Progressive assembly resumes automatically in the
      // background on every Estudar mount — never blocking, ready
      // lessons stay watchable while the rest prepares.
      resumeAutoTrackAssembly(locale, { onProgress: onAssemblyProgress })
        .then((result) => {
          if (!cancelled && result.assembledModules > 0) return refresh();
          return undefined;
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, [refresh, t, locale, onAssemblyProgress]),
  );

  /** One goal tap: all subjects/modules auto-added, plan created. */
  const doChooseGoal = async (trackId: string) => {
    setBusyTrackId(trackId);
    setGoalMessage(null);
    setAssembling(true);
    try {
      const result = await chooseGoal(
        trackId,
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
      const track = trackById(trackId);
      setGoalMessage(t("autoTrack.goalChosen", { track: track ? track.name[locale] : trackId }));
      setShowGoalPicker(false);
      await refresh();
    } catch {
      setInlineError(t("autoTrack.goalError"));
    } finally {
      setBusyTrackId(null);
      setAssembling(isAssembling());
    }
  };

  /** Subject tap: lessons immediately, assembly prioritized. The
      hero passes its lesson so it is highlighted on arrival. */
  const openSubjectLessons = (subjectId: string, lessonId: string | null = null) => {
    setHeroSubjectId(subjectId);
    setHighlightLessonId(lessonId);
    setAssembling(true);
    prioritizeSubjectAssembly(subjectId, locale, onAssemblyProgress)
      .then((result) => {
        if (result.assembledModules > 0) return refresh();
        setAssembling(isAssembling());
        return undefined;
      })
      .catch(() => setAssembling(isAssembling()));
  };

  const [focusModuleName, setFocusModuleName] = useState<string | null>(null);
  /** Teia handoff: catalog subject/module -> materialize into the
   * profile when outside the chosen track (the old path silently
   * did nothing), refresh, then open that subject's lessons with
   * the exact module expanded. */
  const openCatalogSubjectLessons = async (
    catalogSubjectId: string,
    catalogModuleId: string | null,
  ) => {
    try {
      const outcome = await addCatalogSelection(
        new Map([[catalogSubjectId, catalogModuleId ? new Set([catalogModuleId]) : "all"]]),
        locale,
      );
      const profileSubjectId = outcome.subjectIds.get(catalogSubjectId);
      if (!profileSubjectId) throw new Error("subject unresolved");
      const catalogModule = CATALOG_SUBJECTS.find(
        (entry) => entry.id === catalogSubjectId,
      )?.modules.find((entry) => entry.id === catalogModuleId);
      setFocusModuleName(catalogModule ? catalogModule.name[locale] : null);
      await refresh();
      openSubjectLessons(profileSubjectId);
    } catch {
      setInlineError(t("practice.errorGeneric"));
    }
  };

  const closeSubjectLessons = () => {
    setHeroSubjectId(null);
    setFocusModuleName(null);
    setHighlightLessonId(null);
    setSubjectAnchor(null);
    router.setParams({ subjectId: undefined, lessonId: undefined });
  };

  // Android back hierarchy in Estudar: lesson player (overlay) >
  // subject-lessons hero (catalog tier) > manage/playlists/tags
  // deselection + goal picker (view tier) > section pop (hub
  // handler) > tab history. Each consumes exactly one level.
  useBackHandler(
    BACK_PRIORITY.overlay,
    () => {
      setPlayerLesson(null);
      void refresh().catch(() => undefined);
      return true;
    },
    { enabled: playerLesson !== null },
  );
  useBackHandler(
    BACK_PRIORITY.catalog,
    () => {
      closeSubjectLessons();
      return true;
    },
    {
      enabled:
        heroSubjectId !== null &&
        (data?.subjects.some((subject) => subject.id === heroSubjectId) ?? false),
    },
  );
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      if (showGoalPicker) setShowGoalPicker(false);
      else if (section === "manage" && selectedSubjectId !== null) setSelectedSubjectId(null);
      else if (section === "manage" && showSubjectForm) setShowSubjectForm(false);
      else if (section === "manage" && expandedId !== null) setExpandedId(null);
      else if (section === "playlists" && selectedPlaylistId !== null) setSelectedPlaylistId(null);
      else if (section === "tags" && selectedLessonId !== null) setSelectedLessonId(null);
      else return false;
      return true;
    },
    {
      enabled:
        heroSubjectId === null &&
        (showGoalPicker ||
          (section === "manage" &&
            (selectedSubjectId !== null || showSubjectForm || expandedId !== null)) ||
          (section === "playlists" && selectedPlaylistId !== null) ||
          (section === "tags" && selectedLessonId !== null)),
    },
  );

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await refresh();
    } catch (error) {
      Alert.alert(
        error instanceof Error && error.message === "Invalid lesson URL"
          ? t("study.errorInvalidUrl")
          : t("study.errorGeneric"),
      );
    } finally {
      setBusy(false);
    }
  };

  /** Tap lesson -> watch in-app when embeddable, else external. */
  const handleOpenLesson = (lesson: Lesson) => {
    if (youtubeVideoId(lesson)) {
      setPlayerLesson(lesson);
      return;
    }
    void run(() => openLesson(lesson));
  };

  /** Confirmation gate for destructive actions (delete/archive). */
  const confirm = (
    title: string,
    message: string,
    actionLabel: string,
    work: () => Promise<void>,
    destructive = true,
  ) => {
    Alert.alert(title, message, [
      { text: t("ui.cancel"), style: "cancel" },
      {
        text: actionLabel,
        style: destructive ? "destructive" : "default",
        onPress: () => void run(work),
      },
    ]);
  };

  const area = theme.areas.study;
  // Home Up palette rotation for subject cards (icon + text carry the
  // meaning; color is never the only signal).
  const subjectAreas = [
    theme.areas.study,
    theme.areas.home,
    theme.areas.ai,
    theme.areas.planning,
    theme.areas.practice,
    theme.areas.settings,
  ];

  const styles = StyleSheet.create({
    sections: { gap: 22 },
    printRows: { gap: 13 },
    heroTitle: {
      color: area.onContainer,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    heroSubtitle: {
      color: area.onContainerMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    label: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    form: { gap: theme.spacing.md },
    rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    headerRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
    headerTexts: { flex: 1, minWidth: 0, gap: 2 },
    badge: {
      width: 48,
      height: 48,
      borderRadius: theme.shape.medium,
      backgroundColor: theme.colors.primaryContainer,
      alignItems: "center",
      justifyContent: "center",
    },
    secondaryGroup: {
      gap: theme.spacing.sm,
      borderTopWidth: 1,
      borderTopColor: theme.colors.divider,
      paddingTop: theme.spacing.md,
    },
    loadingRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
  });

  const selectedSubject = data?.subjects.find((s) => s.id === selectedSubjectId) ?? null;
  const visibleLessons = useMemo(() => {
    if (!data) return [];
    return data.lessons.filter(
      (lesson) =>
        (!selectedSubjectId || lesson.subjectId === selectedSubjectId) &&
        (!favoritesOnly || lesson.isFavorite),
    );
  }, [data, selectedSubjectId, favoritesOnly]);
  const recentLessons = useMemo(
    () =>
      (data?.lessons ?? [])
        .filter((l) => l.lastOpenedAt)
        .sort((a, b) => (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? ""))
        .slice(0, 5),
    [data],
  );

  // Hooks before the loading/no-profile early returns below:
  // rules-of-hooks (eslint-plugin-react-hooks) — these memos used
  // to sit after `if (!data) return`, so the first loaded render
  // called more hooks than the loading render. Null data yields
  // empty lists; the early returns render skeleton/empty state.
  // Subject-tap hero: track subjects auto-populated as large cards.
  const chosenTrack = autoStatus ? trackById(autoStatus.state.trackId) : null;
  const heroSubjects = useMemo(
    () => (data ? orderedTrackSubjects(chosenTrack, data.subjects) : []),
    [chosenTrack, data],
  );
  // Matérias (UX refinement): in-progress first (recent first),
  // not-started next, completed demoted to neutral compact cards.
  const subjectEntries = useMemo(() => {
    const topics = data?.topics ?? [];
    const lessons = data?.lessons ?? [];
    return heroSubjects.map((subject, order) => {
      const progress = subjectProgress(subject, topics, lessons, chosenTrack);
      const lastOpenedAt =
        lessons
          .filter((lesson) => lesson.subjectId === subject.id && lesson.lastOpenedAt)
          .map((lesson) => lesson.lastOpenedAt as string)
          .sort()
          .at(-1) ?? null;
      return {
        subject,
        progress,
        id: subject.id,
        lessonsWatched: progress.lessonsWatched,
        lessonsTotal: progress.lessonsTotal,
        lastOpenedAt,
        order,
      };
    });
  }, [heroSubjects, data, chosenTrack]);
  const sortedSubjectEntries = useMemo(
    () => sortSubjectsForStudy(subjectEntries),
    [subjectEntries],
  );
  const subjectGroups: { bucket: SubjectBucket; entries: typeof subjectEntries }[] = useMemo(
    () =>
      (["inProgress", "notStarted", "completed"] as SubjectBucket[])
        .map((bucket) => ({
          bucket,
          entries: sortedSubjectEntries.filter((entry) => subjectBucket(entry) === bucket),
        }))
        .filter((group) => group.entries.length > 0),
    [sortedSubjectEntries],
  );

  if (loaded && !data) {
    return (
      <Screen
        transitionKey={section ?? "hub"}
        title={t("study.title")}
        subtitle={t("declutter.studySubtitle")}
      >
        <ContentArrival signal={arrival}>
          <EmptyState
            icon="account-plus"
            title={t("study.noProfileTitle")}
            body={t("study.noProfileBody")}
            actionLabel={t("study.createProfile")}
            onAction={() => router.push("/profiles")}
          />
        </ContentArrival>
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen
        transitionKey={section ?? "hub"}
        title={section ? t(STUDY_SECTION_TITLES[section]) : t("study.title")}
        subtitle={section ? undefined : t("declutter.studySubtitle")}
        backAction={section ? { label: t("hub.backToHub"), onPress: close } : undefined}
      >
        <HubSkeleton />
      </Screen>
    );
  }

  const tagNamesFor = (entityType: string, entityId: string): string[] => [
    // Chips key by tag name: duplicate assignments/names collided.
    ...new Set(
      data.tagAssignments
        .filter((a) => a.entityType === entityType && a.entityId === entityId)
        .map((a) => data.tags.find((tag) => tag.id === a.tagId)?.name)
        .filter((name): name is string => Boolean(name)),
    ),
  ];

  const visibleSubjects = data.subjects.filter((s) => !favoritesOnly || s.isFavorite);
  const visibleNotes = data.notes.filter((n) => !favoritesOnly || n.isFavorite);
  const completedVisible = visibleLessons.filter((l) => l.completedAt).length;
  const completedLabel = `${completedVisible}/${visibleLessons.length} ${t("study.completed")}`;
  const selectedCategory = data.categories.find((c) => c.id === selectedCategoryId) ?? null;
  const parentTopic = data.topics.find((topic) => topic.id === parentTopicId) ?? null;
  const selectedLesson = data.lessons.find((l) => l.id === selectedLessonId) ?? null;

  const lessonRow = (lesson: Lesson) => {
    const expanded = expandedId === `lesson:${lesson.id}`;
    return (
      <Card key={lesson.id}>
        <View style={styles.headerRow}>
          <View style={styles.badge}>
            <Icon
              name={KIND_ICONS[lesson.kind]}
              size={24}
              color={theme.colors.onPrimaryContainer}
            />
          </View>
          <View style={styles.headerTexts}>
            <Text style={styles.label}>{lesson.title}</Text>
            <Text style={styles.body}>{t(KIND_KEYS[lesson.kind])}</Text>
          </View>
          {lesson.isFavorite ? <Icon name="star" size={22} color={theme.colors.warning} /> : null}
        </View>
        <View style={styles.rowActions}>
          {lesson.provider === "youtube" ? <Chip label={YOUTUBE_LABEL} icon="youtube" /> : null}
          {lesson.completedAt ? (
            <Chip label={t("study.completed")} icon="check-circle-outline" tone="success" />
          ) : null}
          {lesson.isFavorite ? <Chip label={t("ui.favorite")} icon="star" tone="warning" /> : null}
          {tagNamesFor("lesson", lesson.id).map((name) => (
            <Chip key={name} label={name} icon="tag-outline" />
          ))}
        </View>
        {stripPathMeta(lesson.description) ? (
          <Text style={styles.body}>{stripPathMeta(lesson.description)}</Text>
        ) : null}
        <View style={styles.rowActions}>
          {lesson.url ? (
            <AppButton
              label={t(youtubeVideoId(lesson) ? "declutter.watch" : "study.open")}
              variant="primary"
              icon={youtubeVideoId(lesson) ? "play" : "open-in-new"}
              busy={busy}
              onPress={() => handleOpenLesson(lesson)}
            />
          ) : null}
          <AppButton
            label={t(lesson.isFavorite ? "study.unfavorite" : "study.favorite")}
            variant="tonal"
            icon={lesson.isFavorite ? "star" : "star-outline"}
            selected={lesson.isFavorite}
            busy={busy}
            onPress={() => run(() => toggleLessonFavorite(lesson))}
          />
          <AppButton
            label={t("study.complete")}
            variant="tonal"
            icon="check-circle-outline"
            selected={Boolean(lesson.completedAt)}
            busy={busy}
            onPress={() => run(() => toggleLessonCompleted(lesson))}
          />
          <AppButton
            label={t(expanded ? "ui.showLess" : "ui.showMore")}
            variant="ghost"
            icon="dots-horizontal"
            onPress={() => setExpandedId(expanded ? null : `lesson:${lesson.id}`)}
          />
        </View>
        {expanded ? (
          <View style={styles.secondaryGroup}>
            <View style={styles.rowActions}>
              <AppButton
                label={t("study.selectSubject")}
                variant="secondary"
                icon="tag-plus-outline"
                selected={selectedLessonId === lesson.id}
                onPress={() => setSelectedLessonId(lesson.id)}
              />
              {selectedPlaylistId ? (
                <AppButton
                  label={t("study.addToPlaylist")}
                  variant="secondary"
                  icon="playlist-plus"
                  busy={busy}
                  onPress={() =>
                    run(() =>
                      addLessonToPlaylist(
                        selectedPlaylistId,
                        lesson.id,
                        data.playlistItems.filter((i) => i.playlistId === selectedPlaylistId)
                          .length,
                      ),
                    )
                  }
                />
              ) : null}
              <AppButton
                label={t("study.delete")}
                variant="danger"
                icon="trash-can-outline"
                busy={busy}
                onPress={() =>
                  confirm(t("ui.delete"), lesson.title, t("ui.delete"), () =>
                    deleteLesson(lesson.id),
                  )
                }
              />
            </View>
            <SummaryPanel
              scope="lesson"
              id={lesson.id}
              subjectId={lesson.subjectId}
              subjectName={
                data.subjects.find((subject) => subject.id === lesson.subjectId)?.name ??
                lesson.title
              }
              topicId={lesson.topicId}
              topicName={data.topics.find((topic) => topic.id === lesson.topicId)?.name ?? null}
              title={lesson.title}
              description={lesson.description}
              onSaved={() => void refresh()}
            />
          </View>
        ) : null}
      </Card>
    );
  };

  const subjectRow = (subject: Subject, index: number) => {
    const cardArea = subjectAreas[index % subjectAreas.length] ?? area;
    const expanded = expandedId === `subject:${subject.id}`;
    const topicCount = data.topics.filter((topic) => topic.subjectId === subject.id).length;
    const lessonCount = data.lessons.filter((l) => l.subjectId === subject.id).length;
    const topicCountLabel = `${topicCount} ${t("study.topics")}`;
    const lessonCountLabel = `${lessonCount} ${t("study.lessons")}`;
    return (
      <Card key={subject.id} backgroundColor={cardArea.container}>
        <View style={styles.headerRow}>
          <SubjectBadge
            subjectName={subject.name}
            storedIcon={subject.icon}
            track={chosenTrack}
            size={44}
          />
          <View style={styles.headerTexts}>
            <Text style={[styles.heroTitle, { color: cardArea.onContainer }]}>{subject.name}</Text>
            <Text style={[styles.heroSubtitle, { color: cardArea.onContainerMuted }]}>
              {data.categories.find((c) => c.id === subject.categoryId)?.name ??
                t("study.noCategory")}
            </Text>
          </View>
          {subject.isFavorite ? <Icon name="star" size={22} color={cardArea.accent} /> : null}
        </View>
        <View style={styles.rowActions}>
          <Chip label={topicCountLabel} icon="file-tree" />
          <Chip label={lessonCountLabel} icon="play-box-multiple" />
          {selectedSubjectId === subject.id ? (
            <Chip label={t("study.selectedSubject")} icon="check" tone="primary" selected />
          ) : null}
          {subject.isFavorite ? <Chip label={t("ui.favorite")} icon="star" tone="warning" /> : null}
        </View>
        <View style={styles.rowActions}>
          <AppButton
            label={t("study.selectSubject")}
            variant="tonal"
            icon="check"
            selected={selectedSubjectId === subject.id}
            onPress={() => setSelectedSubjectId(subject.id)}
          />
          <AppButton
            label={t(subject.isFavorite ? "study.unfavorite" : "study.favorite")}
            variant="secondary"
            icon={subject.isFavorite ? "star" : "star-outline"}
            selected={subject.isFavorite}
            busy={busy}
            onPress={() => run(() => toggleSubjectFavorite(subject))}
          />
          <AppButton
            label={t(expanded ? "ui.showLess" : "ui.showMore")}
            variant="ghost"
            icon="dots-horizontal"
            onPress={() => setExpandedId(expanded ? null : `subject:${subject.id}`)}
          />
        </View>
        {expanded ? (
          <View style={styles.secondaryGroup}>
            <View style={styles.rowActions}>
              <AppButton
                label={t("study.rename")}
                variant="secondary"
                icon="pencil"
                busy={busy}
                onPress={() => {
                  if (subjectName.trim()) {
                    void run(async () => {
                      await renameSubject(subject, subjectName);
                      setSubjectName("");
                    });
                  } else {
                    // Rename reuses the subject-name field: reveal it.
                    setShowSubjectForm(true);
                  }
                }}
              />
              <AppButton
                label={t("study.archive")}
                variant="secondary"
                icon="archive-outline"
                busy={busy}
                onPress={() =>
                  confirm(
                    t("study.archive"),
                    subject.name,
                    t("study.archive"),
                    () => archiveSubject(subject),
                    false,
                  )
                }
              />
              <AppButton
                label={t("study.delete")}
                variant="danger"
                icon="trash-can-outline"
                busy={busy}
                onPress={() =>
                  confirm(t("ui.delete"), subject.name, t("ui.delete"), () =>
                    deleteSubject(subject.id),
                  )
                }
              />
            </View>
          </View>
        ) : null}
      </Card>
    );
  };

  const subjectsMeta = `${data.counts.subjects} ${t("study.subjects")}`;
  const playlistsMeta = `${data.counts.playlists} ${t("study.playlists")}`;
  const tagsMeta = `${data.tags.length} ${t("study.tags")}`;

  // Shared favorites filter (subjects/lessons/notes); shown in the
  // manage and notes sections, same state as before.
  const favoritesFilter = (
    <Segmented
      accessibilityLabel={t("study.favoritesOnly")}
      value={favoritesOnly ? "favorites" : "all"}
      onChange={(value) => setFavoritesOnly(value === "favorites")}
      options={[
        { value: "all", label: t("study.all"), icon: "format-list-bulleted" },
        { value: "favorites", label: t("study.favoritesOnly"), icon: "star" },
      ]}
    />
  );

  const heroSubject = heroSubjects.find((entry) => entry.id === heroSubjectId) ?? null;
  // Gradient budget: only the first not-completed subject (the
  // "do now" one, in-progress first) is vivid; the rest are compact
  // neutral cards, or Matérias is a wall of ~10 gradients/176dp.
  const vividSubjectId =
    sortedSubjectEntries.find((entry) => subjectBucket(entry) !== "completed")?.id ?? null;
  const heroSubjectCard = (entry: (typeof subjectEntries)[number]) => {
    const { subject, progress } = entry;
    const subtitle = progress.nextLesson
      ? [
          progress.currentModule
            ? t("autoTrack.currentModule", { module: progress.currentModule.name })
            : null,
          t("autoTrack.nextLesson", { title: progress.nextLesson.title }),
        ]
          .filter(Boolean)
          .join(" · ")
      : progress.allWatched
        ? t("autoTrack.allWatched")
        : t("autoTrack.noLessonsYet");
    return (
      <FeatureCard
        key={subject.id}
        variant={entry.id === vividSubjectId ? "vivid" : "compact"}
        area={subjectAreas[entry.order % subjectAreas.length] ?? area}
        icon={
          progress.currentModule
            ? profileModuleIcon(subject.name, progress.currentModule.name, chosenTrack)
            : profileSubjectIcon(subject, chosenTrack)
        }
        title={subject.name}
        subtitle={subtitle}
        meta={t("ux.lessonsProgress", {
          watched: progress.lessonsWatched,
          total: progress.lessonsTotal,
        })}
        progress={{
          value: progress.fraction,
          label: t("ux.lessonsProgress", {
            watched: progress.lessonsWatched,
            total: progress.lessonsTotal,
          }),
        }}
        onPress={() => openSubjectLessons(subject.id)}
      />
    );
  };

  // Declutter hub: featured hero state (pure selection, tested in
  // study-hub-logic) + goal picker/change affordances shared by the
  // hub, Matérias and Mais (only one branch renders at a time).
  const heroSubjectIds = new Set(heroSubjects.map((entry) => entry.id));
  const hero = selectStudyHero({
    hasGoal: chosenTrack !== null,
    hasSubjects: heroSubjects.length > 0,
    hasLessons: data.lessons.some(
      (lesson) => lesson.subjectId !== null && heroSubjectIds.has(lesson.subjectId),
    ),
    hasActivity: data.lessons.some((lesson) => lesson.completedAt || lesson.lastOpenedAt),
    assembling: assembling || (autoStatus !== null && !autoStatus.progress.complete),
    entry: continueEntry,
  });
  const reviewTarget = selectReviewTarget(continueEntry, heroSubjects, data.topics, chosenTrack);
  const otherSubjectRows = selectOtherSubjects(
    sortedSubjectEntries,
    hero.kind === "first" || hero.kind === "continue" ? hero.entry.subject.id : null,
  ).map((entry) => ({
    subject: entry.subject,
    moduleName: entry.progress.currentModule?.name ?? null,
    lessonsWatched: entry.progress.lessonsWatched,
    lessonsTotal: entry.progress.lessonsTotal,
    fraction: entry.progress.fraction,
    inProgress: entry.progress.lessonsWatched > 0 && !entry.progress.allWatched,
    allWatched: entry.progress.allWatched,
    lastOpenedAt: entry.lastOpenedAt,
  }));
  const reviewFlashcardCount = reviewTarget?.topic
    ? prepStatuses[reviewTarget.topic.id]?.flashcards
    : undefined;
  const showContextualReview =
    reviewTarget?.topic != null &&
    shouldShowContextualReview({
      hasContinueEntry: continueEntry !== null,
      flashcardCount: reviewFlashcardCount,
    });
  const goalPicker = (
    <GoalPicker
      completing={!chosenTrack && data.subjects.length > 0}
      busyTrackId={busyTrackId}
      currentTrackId={chosenTrack?.id ?? null}
      onChooseGoal={(trackId) => void doChooseGoal(trackId)}
    />
  );
  // Discreet goal change (Matérias / Mais), never on the hub itself.
  const goalChangeBlock = chosenTrack ? (
    <>
      <View style={styles.rowActions}>
        <Chip
          label={t("autoTrack.currentGoal", { track: chosenTrack.name[locale] })}
          icon="compass-outline"
          tone="primary"
          selected
        />
        <Chip
          label={t("autoTrack.changeGoal")}
          icon="refresh"
          onPress={() => setShowGoalPicker(!showGoalPicker)}
        />
      </View>
      {showGoalPicker ? goalPicker : null}
    </>
  ) : null;
  const heroDuration = (lesson: Lesson): string | null => {
    const parts = durationParts(lesson.durationSeconds);
    if (!parts) return null;
    return parts.hours > 0
      ? t("autoTrack.durationHours", { hours: parts.hours, minutes: parts.minutes })
      : t("autoTrack.durationMinutes", { minutes: parts.minutes });
  };
  const heroModuleLessons =
    hero.kind === "first" || hero.kind === "continue"
      ? data.lessons
          .filter((lesson) => lesson.topicId !== null && lesson.topicId === hero.entry.topic?.id)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
      : [];
  const heroLessonIndex =
    hero.kind === "first" || hero.kind === "continue"
      ? heroModuleLessons.findIndex((lesson) => lesson.id === hero.entry.lesson.id)
      : -1;
  const heroModuleWatched = heroModuleLessons.filter((lesson) => lesson.completedAt).length;
  const heroCard =
    hero.kind === "first" || hero.kind === "continue" ? (
      <HeroCard
        area={theme.areas.study}
        icon={
          hero.entry.topic
            ? profileModuleIcon(hero.entry.subject.name, hero.entry.topic.name, chosenTrack)
            : profileSubjectIcon(hero.entry.subject, chosenTrack)
        }
        badgeRow
        badgeLabel={
          hero.kind === "first"
            ? t("declutter.firstLessonBadgeUpper")
            : t("declutter.continueSubjectBadge", { subject: hero.entry.subject.name })
        }
        title={hero.entry.lesson.title}
        subtitle={[
          hero.entry.topic && heroLessonIndex >= 0
            ? t("declutter.moduleLessonOf", {
                module: hero.entry.topic.name,
                current: heroLessonIndex + 1,
                total: heroModuleLessons.length,
              })
            : hero.entry.topic?.name,
          heroDuration(hero.entry.lesson),
        ]
          .filter(Boolean)
          .join(" · ")}
        progress={
          heroModuleLessons.length > 0
            ? {
                value: heroModuleWatched / heroModuleLessons.length,
                label: t("declutter.moduleProgressLabel", {
                  watched: heroModuleWatched,
                  total: heroModuleLessons.length,
                }),
              }
            : undefined
        }
        ctaLabel={t(hero.kind === "first" ? "declutter.startNow" : "declutter.watchNow")}
        secondaryCtaLabel={t("declutter.viewModule")}
        onSecondaryPress={() => openSubjectLessons(hero.entry.subject.id, hero.entry.lesson.id)}
        onPress={() => handleOpenLesson(hero.entry.lesson)}
        accessibilityLabel={[
          t("declutter.continueWatching"),
          hero.entry.subject.name,
          hero.entry.lesson.title,
        ].join(". ")}
      />
    ) : hero.kind === "preparing" ? (
      <HeroCard
        area={theme.areas.study}
        icon="progress-clock"
        badgeRow
        badgeLabel={t("declutter.preparingBadge")}
        title={
          autoStatus && autoStatus.progress.totalModules > 0
            ? t("autoTrack.preparingModules", {
                done: autoStatus.progress.watchableModules,
                total: autoStatus.progress.totalModules,
              })
            : t("autoTrack.noLessonsYet")
        }
        subtitle={t(
          autoStatus && autoStatus.progress.watchableModules > 0
            ? "declutter.preparingReadyBody"
            : "autoTrack.preparingBody",
        )}
        ctaLabel={t("declutter.readySubjectsCta")}
        onPress={() => open("subjects")}
      />
    ) : hero.kind === "allDone" ? (
      <HeroCard
        area={theme.areas.study}
        icon="check-circle-outline"
        badgeRow
        badgeLabel={t("declutter.allDoneBadge")}
        title={t("declutter.allDoneHeroTitle")}
        subtitle={t("declutter.allDoneHeroSubtitle")}
        ctaLabel={t("declutter.goPracticeCta")}
        onPress={() => router.navigate("/practice")}
      />
    ) : null;
  // Honest prep status while a watchable hero is featured; the
  // preparing hero already carries the same counts.
  const assemblyStatus =
    autoStatus && !autoStatus.progress.complete && hero.kind !== "preparing" ? (
      <AssemblyStatus progress={autoStatus.progress} assembling={assembling} />
    ) : null;

  return (
    <Screen
      transitionKey={heroSubject ? `subject-lessons:${heroSubject.id}` : (section ?? "hub")}
      anchored={heroSubject !== null}
      anchor={heroSubject ? (subjectAnchor?.anchor ?? null) : null}
      returnPill={
        heroSubject ? { label: t("ux.backToCurrentLesson"), icon: "play" as const } : null
      }
      stickyHeader={
        heroSubject && subjectAnchor?.stickyLabel
          ? {
              showAfterY: subjectAnchor.stickyAfterY,
              content: (
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.body,
                    fontWeight: "800",
                  }}
                >
                  {t("autoTrack.currentModule", { module: subjectAnchor.stickyLabel })}
                </Text>
              ),
            }
          : null
      }
      title={
        heroSubject
          ? heroSubject.name
          : section
            ? t(STUDY_SECTION_TITLES[section])
            : t("study.title")
      }
      subtitle={section === null && !heroSubject ? t("declutter.studySubtitle") : undefined}
      backAction={
        heroSubject
          ? { label: t("catalog.backToSubjects"), onPress: closeSubjectLessons }
          : section
            ? { label: t("hub.backToHub"), onPress: close }
            : undefined
      }
      {...(section === "manage" && !heroSubject
        ? {
            fab: {
              label: t("study.addSubject"),
              icon: "plus" as const,
              onPress: () => setShowSubjectForm(true),
            },
          }
        : {})}
    >
      <View style={[styles.sections, section === null && !heroSubject ? { gap: 13 } : null]}>
        {inlineError ? (
          <Notice
            tone="error"
            icon="alert-circle-outline"
            text={inlineError}
            actionLabel={t("practice.modes.retry")}
            onAction={() =>
              refresh()
                .then(() => setInlineError(null))
                .catch(() => undefined)
            }
          />
        ) : null}
        {heroSubject ? (
          <ContentArrival signal={arrival} step={0}>
            <SubjectLessons
              key={heroSubject.id + (focusModuleName ?? "")}
              focusModuleName={focusModuleName}
              subject={heroSubject}
              topics={data.topics}
              lessons={data.lessons}
              trackId={autoStatus?.state.trackId ?? null}
              statuses={prepStatuses}
              assembling={assembling}
              highlightLessonId={highlightLessonId}
              onAnchorChange={setSubjectAnchor}
              onOpenLesson={handleOpenLesson}
              onToggleLesson={(lesson) => void run(() => toggleLessonCompleted(lesson))}
            />
          </ContentArrival>
        ) : section === null ? (
          <ContentArrivalStack signal={arrival} gap={13}>
            {hero.kind === "goal" ? goalPicker : null}
            {heroCard}
            {chosenTrack && otherSubjectRows.length > 0 ? (
              <SubjectTilesSection
                rows={otherSubjectRows}
                title={t("declutter.otherSubjects")}
                detailed
                showSeeAll
                onOpenSubject={(subjectId) => openSubjectLessons(subjectId)}
                onSeeAll={() => open("subjects")}
              />
            ) : null}
            {chosenTrack ? (
              <>
                {showContextualReview && reviewTarget?.topic ? (
                  <Pressable
                    {...reviewPress.handlers}
                    onPress={() => open("review")}
                    accessibilityRole="button"
                    accessibilityLabel={[
                      t("declutter.reviewModule", { module: reviewTarget.topic.name }),
                      t("declutter.reviewFlashcardsCount", {
                        count: reviewFlashcardCount ?? 0,
                      }),
                    ].join(". ")}
                  >
                    <Animated.View
                      style={[
                        reviewPress.style,
                        {
                          minHeight: 72,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 14,
                          paddingHorizontal: 16,
                          paddingVertical: 12,
                          borderRadius: theme.shape.card,
                          borderCurve: theme.effects.cornerCurve,
                          backgroundColor: theme.colors.surface,
                        },
                      ]}
                    >
                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: theme.shape.tile,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: theme.areas.study.container,
                        }}
                      >
                        <Icon
                          name="cards-outline"
                          size={24}
                          color={theme.areas.study.onContainer}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.onSurface,
                            fontSize: typography.label + 2,
                            fontWeight: "800",
                          }}
                        >
                          {t("declutter.reviewModule", { module: reviewTarget.topic.name })}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.onSurfaceMuted,
                            fontSize: typography.label,
                            fontWeight: "500",
                          }}
                        >
                          {t("declutter.reviewFlashcardsCount", {
                            count: reviewFlashcardCount ?? 0,
                          })}
                        </Text>
                      </View>
                      <Icon name="chevron-right" size={24} color={theme.colors.onSurfaceMuted} />
                    </Animated.View>
                  </Pressable>
                ) : null}
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <StudyShortcut
                    label={t("declutter.notesShortcut")}
                    icon="note-text-outline"
                    onPress={() => open("notes")}
                  />
                  <StudyShortcut
                    label={t("declutter.discoverShortcut")}
                    icon="magnify"
                    onPress={() => open("discover")}
                  />
                  <StudyShortcut
                    label={t("declutter.knowledgeShortcut")}
                    icon="sitemap-outline"
                    testID="study-knowledge-web"
                    onPress={() => open("knowledge")}
                  />
                  <StudyShortcut
                    label={t("declutter.more")}
                    icon="dots-horizontal"
                    onPress={() => open("more")}
                  />
                </View>
                {goalMessage ? (
                  <Notice tone="success" icon="check-circle-outline" text={goalMessage} />
                ) : null}
                {assemblyStatus}
              </>
            ) : null}
          </ContentArrivalStack>
        ) : (
          <ContentArrivalStack signal={arrival} gap={22}>
            {section === "now" ? (
              <GuidedSessionSection onGoCatalog={() => open("subjects")} />
            ) : null}
            {section === "more" ? (
              <>
                {goalChangeBlock}
                <CardRow>
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.ai}
                    icon="bookshelf"
                    title={t("catalog.title")}
                    subtitle={t("catalog.subtitle")}
                    onPress={() => open("catalog")}
                  />
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.home}
                    icon="magnify"
                    title={t("study.search")}
                    subtitle={t("study.searchPlaceholder")}
                    meta={t("study.counts", {
                      subjects: data.counts.subjects,
                      lessons: data.counts.lessons,
                      notes: data.counts.notes,
                    })}
                    onPress={() => open("search")}
                  />
                </CardRow>
                <CardRow>
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.ai}
                    icon="playlist-play"
                    title={t("study.playlists")}
                    subtitle={t("study.addPlaylist")}
                    meta={playlistsMeta}
                    onPress={() => open("playlists")}
                  />
                  <FeatureCard
                    variant="compact"
                    area={theme.areas.practice}
                    icon="tag-multiple-outline"
                    title={t("study.tags")}
                    subtitle={t("study.addTag")}
                    meta={tagsMeta}
                    onPress={() => open("tags")}
                  />
                </CardRow>
                <NavGroup>
                  <ListRow
                    area={theme.areas.settings}
                    label={t("declutter.manageSubjects")}
                    subtitle={subjectsMeta}
                    icon="tune"
                    onPress={() => open("manage")}
                  />
                </NavGroup>
              </>
            ) : null}
            {section === "subjects" ? (
              <>
                {!chosenTrack ? goalPicker : null}
                {goalChangeBlock}
                {autoStatus && !autoStatus.progress.complete ? (
                  <AssemblyStatus progress={autoStatus.progress} assembling={assembling} />
                ) : null}
                <Text style={styles.body}>{t("autoTrack.tapSubjectHint")}</Text>
                {heroSubjects.length === 0 ? (
                  <Card>
                    <Text style={styles.body}>{t("autoTrack.noLessonsYet")}</Text>
                  </Card>
                ) : (
                  subjectGroups.map((group) => (
                    <View key={group.bucket} style={styles.sections}>
                      {subjectGroups.length > 1 ? (
                        <SectionHeader
                          title={t(
                            group.bucket === "inProgress"
                              ? "ux.subjectsContinuing"
                              : group.bucket === "completed"
                                ? "ux.subjectsCompleted"
                                : "ux.subjectsNext",
                          )}
                          icon={
                            group.bucket === "inProgress"
                              ? "play-circle-outline"
                              : group.bucket === "completed"
                                ? "check-circle-outline"
                                : "book-open"
                          }
                        />
                      ) : null}
                      {Array.from({ length: Math.ceil(group.entries.length / 2) }, (_, rowIndex) =>
                        group.entries.slice(rowIndex * 2, rowIndex * 2 + 2),
                      ).map((row) => (
                        <CardRow key={row.map((entry) => entry.id).join("-")}>
                          {row.map((entry) => heroSubjectCard(entry))}
                        </CardRow>
                      ))}
                    </View>
                  ))
                )}
                <NavGroup>
                  <ListRow
                    area={theme.areas.ai}
                    label={t("declutter.catalogExplore")}
                    subtitle={t("catalog.subtitle")}
                    icon="compass-outline"
                    onPress={() => open("catalog")}
                  />
                  <ListRow
                    area={theme.areas.settings}
                    label={t("declutter.manageSubjects")}
                    subtitle={subjectsMeta}
                    icon="tune"
                    onPress={() => open("manage")}
                  />
                </NavGroup>
              </>
            ) : null}
            {section === "review" ? (
              !reviewTarget ? (
                !chosenTrack ? (
                  goalPicker
                ) : (
                  <EmptyState
                    icon="timer-outline"
                    title={t("declutter.quickReview")}
                    body={t("autoTrack.preparingBody")}
                  />
                )
              ) : (
                <>
                  <SectionHeader
                    title={
                      reviewTarget.topic
                        ? t("declutter.reviewModule", { module: reviewTarget.topic.name })
                        : t("declutter.quickReview")
                    }
                    icon={
                      reviewTarget.topic
                        ? profileModuleIcon(
                            reviewTarget.subject.name,
                            reviewTarget.topic.name,
                            chosenTrack,
                          )
                        : profileSubjectIcon(reviewTarget.subject, chosenTrack)
                    }
                    subtitle={reviewTarget.subject.name}
                  />
                  <View style={styles.rowActions}>
                    <AppButton
                      label={t("declutter.reviewPractice")}
                      variant="primary"
                      icon="target"
                      onPress={() => router.navigate("/practice")}
                    />
                    <AppButton
                      label={t("declutter.reviewFlashcards")}
                      variant="tonal"
                      icon="cards-outline"
                      onPress={() =>
                        router.navigate({
                          pathname: "/practice",
                          params: { section: "flashcards" },
                        })
                      }
                    />
                  </View>
                  <SectionHeader title={t("declutter.reviewLessons")} icon="play-box-multiple" />
                  <ModuleHome
                    subject={reviewTarget.subject}
                    topics={data.topics}
                    lessons={data.lessons}
                    onChanged={() => void refresh()}
                    onToggleLesson={(lesson) => void run(() => toggleLessonCompleted(lesson))}
                    onOpenLesson={handleOpenLesson}
                  />
                </>
              )
            ) : null}
            {section === "catalog" ? (
              <CatalogSection
                subjects={data.subjects}
                topics={data.topics}
                onChanged={() => void refresh()}
              />
            ) : null}
            {section === "discover" ? (
              <LessonDiscoverySection
                subjects={data.subjects}
                topics={data.topics}
                playlists={data.playlists}
                lessons={data.lessons}
                onSaved={() => void refresh()}
                onOpenLesson={handleOpenLesson}
              />
            ) : null}
            {section === "knowledge" ? (
              <KnowledgeWebSection
                subjects={data.subjects}
                onOpenSubject={(catalogSubjectId, catalogModuleId) =>
                  void openCatalogSubjectLessons(catalogSubjectId, catalogModuleId)
                }
              />
            ) : null}
            {section === "search" ? <GlobalSearchSection /> : null}
            {section === "manage" ? (
              <>
                {favoritesFilter}
                <SectionHeader title={t("study.categories")} icon="folder-multiple-outline" />
                <Card>
                  {data.categories.length > 0 ? (
                    <View style={styles.rowActions}>
                      {data.categories.map((category) => (
                        <Chip
                          key={category.id}
                          label={category.name}
                          icon="folder-outline"
                          selected={selectedCategoryId === category.id}
                          onPress={() =>
                            setSelectedCategoryId(
                              selectedCategoryId === category.id ? null : category.id,
                            )
                          }
                        />
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.body}>{t("study.noCategories")}</Text>
                  )}
                  <View style={styles.form}>
                    <TextField
                      label={t("study.categoryPlaceholder")}
                      helper={t("ui.required")}
                      icon="folder-plus-outline"
                      value={categoryName}
                      onChangeText={setCategoryName}
                      placeholder={t("study.categoryPlaceholder")}
                    />
                    <View style={styles.rowActions}>
                      <AppButton
                        label={t("study.addCategory")}
                        variant="tonal"
                        icon="plus"
                        busy={busy}
                        disabled={!categoryName.trim()}
                        onPress={() =>
                          run(async () => {
                            if (!categoryName.trim()) return;
                            await createCategory(categoryName);
                            setCategoryName("");
                          })
                        }
                      />
                      {selectedCategoryId ? (
                        <AppButton
                          label={t("study.delete")}
                          variant="danger"
                          icon="trash-can-outline"
                          busy={busy}
                          onPress={() =>
                            confirm(
                              t("ui.delete"),
                              selectedCategory?.name ?? t("study.categories"),
                              t("ui.delete"),
                              async () => {
                                await deleteCategory(selectedCategoryId);
                                setSelectedCategoryId(null);
                              },
                            )
                          }
                        />
                      ) : null}
                    </View>
                  </View>
                </Card>

                <SectionHeader
                  title={t("study.subjects")}
                  icon="bookshelf"
                  actionLabel={t(showSubjectForm ? "ui.showLess" : "ui.add")}
                  onAction={() => setShowSubjectForm(!showSubjectForm)}
                />
                {showSubjectForm ? (
                  <Card>
                    <View style={styles.form}>
                      <TextField
                        label={t("study.subjectPlaceholder")}
                        helper={t("ui.required")}
                        icon="book-plus"
                        value={subjectName}
                        onChangeText={setSubjectName}
                        placeholder={t("study.subjectPlaceholder")}
                      />
                      {selectedCategory ? (
                        <View style={styles.rowActions}>
                          <Chip
                            label={selectedCategory.name}
                            icon="folder-outline"
                            tone="primary"
                            selected
                          />
                        </View>
                      ) : null}
                      <AppButton
                        label={t("study.addSubject")}
                        variant="primary"
                        icon="plus"
                        busy={busy}
                        disabled={!subjectName.trim()}
                        onPress={() =>
                          run(async () => {
                            if (!subjectName.trim()) return;
                            await createSubject(subjectName, selectedCategoryId);
                            setSubjectName("");
                          })
                        }
                      />
                    </View>
                  </Card>
                ) : null}
                {data.subjects.length === 0 ? (
                  <EmptyState
                    icon="bookshelf"
                    title={t("catalog.emptySubjectsTitle")}
                    body={t("catalog.emptySubjectsBody")}
                    actionLabel={t("catalog.openCatalog")}
                    onAction={() => open("catalog")}
                  />
                ) : visibleSubjects.length === 0 ? (
                  <Card>
                    <Text style={styles.body}>{t("study.favoritesOnly")}</Text>
                  </Card>
                ) : (
                  visibleSubjects.map(subjectRow)
                )}

                {selectedSubject ? (
                  <>
                    <SectionHeader
                      title={t("study.selectedSubjectName", { name: selectedSubject.name })}
                      icon={profileSubjectIcon(selectedSubject, chosenTrack)}
                    />
                    <View style={styles.rowActions}>
                      <AppButton
                        label={t("study.backToSubjects")}
                        variant="tonal"
                        icon="arrow-left"
                        onPress={() => setSelectedSubjectId(null)}
                      />
                    </View>
                    <ModuleHome
                      subject={selectedSubject}
                      topics={data.topics}
                      lessons={data.lessons}
                      onChanged={() => void refresh()}
                      onToggleLesson={(lesson) => void run(() => toggleLessonCompleted(lesson))}
                      onOpenLesson={handleOpenLesson}
                    />
                    <Card>
                      <SectionHeader title={t("study.topics")} icon="file-tree" />
                      {flattenTopics(data.topics, selectedSubject.id).length === 0 ? (
                        <Text style={styles.body}>{t("study.noTopics")}</Text>
                      ) : (
                        flattenTopics(data.topics, selectedSubject.id).map(({ topic, depth }) => (
                          <View
                            key={topic.id}
                            style={{ marginLeft: Math.min(depth, 2) * theme.spacing.md }}
                          >
                            <ListRow
                              label={topic.name}
                              icon={
                                depth > 0
                                  ? "subdirectory-arrow-right"
                                  : profileModuleIcon(selectedSubject.name, topic.name, chosenTrack)
                              }
                              selected={parentTopicId === topic.id}
                            />
                            <View style={styles.rowActions}>
                              {depth === 0 ? (
                                <AppButton
                                  label={t("catalog.discoverLessons")}
                                  variant="tonal"
                                  icon="youtube"
                                  onPress={() =>
                                    open("discover", {
                                      catalogQuery: `${selectedSubject.name} ${topic.name}`,
                                      catalogSubject: selectedSubject.name,
                                      catalogTopic: topic.name,
                                    })
                                  }
                                />
                              ) : null}
                              <Chip
                                label={t("study.addSubtopic")}
                                icon="plus"
                                selected={parentTopicId === topic.id}
                                onPress={() => setParentTopicId(topic.id)}
                              />
                              <AppButton
                                label={t("study.delete")}
                                variant="ghost"
                                icon="trash-can-outline"
                                busy={busy}
                                onPress={() =>
                                  confirm(t("ui.delete"), topic.name, t("ui.delete"), () =>
                                    deleteTopic(topic.id),
                                  )
                                }
                              />
                            </View>
                          </View>
                        ))
                      )}
                      <View style={styles.form}>
                        {parentTopic ? (
                          <View style={styles.rowActions}>
                            <Chip
                              label={parentTopic.name}
                              icon={profileModuleIcon(
                                selectedSubject.name,
                                parentTopic.name,
                                chosenTrack,
                              )}
                              tone="primary"
                              selected
                              onPress={() => setParentTopicId(null)}
                            />
                          </View>
                        ) : null}
                        <TextField
                          label={t("study.topicPlaceholder")}
                          helper={t("ui.required")}
                          icon="file-tree"
                          value={topicName}
                          onChangeText={setTopicName}
                          placeholder={t("study.topicPlaceholder")}
                        />
                        <AppButton
                          label={t(parentTopicId ? "study.addSubtopic" : "study.addTopic")}
                          variant="tonal"
                          icon="plus"
                          busy={busy}
                          disabled={!topicName.trim()}
                          onPress={() =>
                            run(async () => {
                              if (!topicName.trim()) return;
                              await createTopic(selectedSubject.id, parentTopicId, topicName);
                              setTopicName("");
                              setParentTopicId(null);
                            })
                          }
                        />
                      </View>
                    </Card>
                  </>
                ) : null}

                <SectionHeader title={t("study.lessons")} icon="play-box-multiple" />
                <Card>
                  <View style={styles.form}>
                    <TextField
                      label={t("study.lessonTitlePlaceholder")}
                      helper={t("ui.required")}
                      icon="text"
                      value={lessonTitle}
                      onChangeText={setLessonTitle}
                      placeholder={t("study.lessonTitlePlaceholder")}
                    />
                    <TextField
                      label={t("study.lessonUrlPlaceholder")}
                      helper={t("ui.optional")}
                      icon="link-variant"
                      value={lessonUrl}
                      onChangeText={setLessonUrl}
                      placeholder={t("study.lessonUrlPlaceholder")}
                      keyboardType="url"
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TextField
                      label={t("study.lessonDescriptionPlaceholder")}
                      helper={t("ui.optional")}
                      icon="text-box-outline"
                      value={lessonDescription}
                      onChangeText={setLessonDescription}
                      placeholder={t("study.lessonDescriptionPlaceholder")}
                      multiline
                    />
                    <Segmented
                      accessibilityLabel={t("study.lessons")}
                      value={lessonKind}
                      onChange={(value) => setLessonKind(value as LessonKind)}
                      options={KINDS.map((kind) => ({
                        value: kind,
                        label: t(KIND_KEYS[kind]),
                        icon: KIND_ICONS[kind],
                      }))}
                    />
                    {selectedSubject || parentTopic ? (
                      <View style={styles.rowActions}>
                        {selectedSubject ? (
                          <Chip
                            label={selectedSubject.name}
                            icon={profileSubjectIcon(selectedSubject, chosenTrack)}
                            tone="primary"
                            selected
                          />
                        ) : null}
                        {parentTopic ? (
                          <Chip
                            label={parentTopic.name}
                            icon={
                              selectedSubject
                                ? profileModuleIcon(
                                    selectedSubject.name,
                                    parentTopic.name,
                                    chosenTrack,
                                  )
                                : "file-tree"
                            }
                            tone="primary"
                            selected
                          />
                        ) : null}
                      </View>
                    ) : null}
                    <AppButton
                      label={t("study.addLesson")}
                      variant="primary"
                      icon="plus"
                      busy={busy}
                      disabled={!lessonTitle.trim()}
                      onPress={() =>
                        run(async () => {
                          if (!lessonTitle.trim()) return;
                          await createLesson({
                            title: lessonTitle,
                            url: lessonUrl,
                            kind: lessonKind,
                            subjectId: selectedSubjectId,
                            topicId: parentTopicId,
                            description: lessonDescription,
                          });
                          setLessonTitle("");
                          setLessonUrl("");
                          setLessonDescription("");
                        })
                      }
                    />
                  </View>
                </Card>
                {recentLessons.length > 0 ? (
                  <Card>
                    <SectionHeader title={t("study.recentlyOpened")} icon="history" />
                    {recentLessons.map((lesson) => (
                      <ListRow
                        key={lesson.id}
                        label={lesson.title}
                        subtitle={t(KIND_KEYS[lesson.kind])}
                        value={lesson.completedAt ? t("study.completed") : undefined}
                        icon={KIND_ICONS[lesson.kind]}
                      />
                    ))}
                  </Card>
                ) : null}
                {visibleLessons.length > 0 ? (
                  <Card>
                    <View style={styles.rowActions}>
                      <Chip label={completedLabel} icon="check-circle-outline" tone="success" />
                    </View>
                    <ProgressBar
                      value={completedVisible / visibleLessons.length}
                      accessibilityLabel={t("study.completed")}
                      color={area.accent}
                    />
                  </Card>
                ) : null}
                {visibleLessons.length === 0 ? (
                  <EmptyState
                    icon="play-box-multiple"
                    title={t("study.lessons")}
                    body={t("study.noLessons")}
                  />
                ) : (
                  visibleLessons.map(lessonRow)
                )}
              </>
            ) : null}
            {section === "playlists" ? (
              <>
                <SectionHeader title={t("study.playlists")} icon="playlist-play" />
                <Card>
                  <View style={styles.form}>
                    <TextField
                      label={t("study.playlistPlaceholder")}
                      helper={t("ui.required")}
                      icon="playlist-plus"
                      value={playlistName}
                      onChangeText={setPlaylistName}
                      placeholder={t("study.playlistPlaceholder")}
                    />
                    <AppButton
                      label={t("study.addPlaylist")}
                      variant="tonal"
                      icon="plus"
                      busy={busy}
                      disabled={!playlistName.trim()}
                      onPress={() =>
                        run(async () => {
                          if (!playlistName.trim()) return;
                          await createPlaylist(playlistName);
                          setPlaylistName("");
                        })
                      }
                    />
                  </View>
                </Card>
                {data.playlists.length === 0 ? (
                  <EmptyState
                    icon="playlist-play"
                    title={t("study.playlists")}
                    body={t("study.noPlaylists")}
                  />
                ) : (
                  data.playlists.map((playlist) => {
                    const items = data.playlistItems.filter(
                      (item) => item.playlistId === playlist.id,
                    );
                    const itemsLabel = `${items.length} ${t("study.lessons")}`;
                    return (
                      <Card key={playlist.id}>
                        <View style={styles.headerRow}>
                          <View style={styles.badge}>
                            <Icon
                              name="playlist-play"
                              size={24}
                              color={theme.colors.onPrimaryContainer}
                            />
                          </View>
                          <View style={styles.headerTexts}>
                            <Text style={styles.label}>{playlist.name}</Text>
                          </View>
                          <Chip label={itemsLabel} icon="play-box-multiple" />
                        </View>
                        {items.map((item) => {
                          const itemLesson = data.lessons.find((l) => l.id === item.lessonId);
                          return (
                            <View key={item.id}>
                              <ListRow
                                label={itemLesson?.title ?? item.lessonId}
                                subtitle={itemLesson ? t(KIND_KEYS[itemLesson.kind]) : undefined}
                                icon={
                                  itemLesson ? KIND_ICONS[itemLesson.kind] : "play-box-multiple"
                                }
                              />
                              <View style={styles.rowActions}>
                                <AppButton
                                  label={t("study.removeFromPlaylist")}
                                  variant="ghost"
                                  icon="playlist-remove"
                                  busy={busy}
                                  onPress={() => run(() => removePlaylistItem(item.id))}
                                />
                              </View>
                            </View>
                          );
                        })}
                        <View style={styles.rowActions}>
                          <AppButton
                            label={t("study.selectPlaylist")}
                            variant="tonal"
                            icon="check"
                            selected={selectedPlaylistId === playlist.id}
                            onPress={() => setSelectedPlaylistId(playlist.id)}
                          />
                          <AppButton
                            label={t("study.delete")}
                            variant="danger"
                            icon="trash-can-outline"
                            busy={busy}
                            onPress={() =>
                              confirm(t("ui.delete"), playlist.name, t("ui.delete"), () =>
                                deletePlaylist(playlist.id),
                              )
                            }
                          />
                        </View>
                      </Card>
                    );
                  })
                )}
              </>
            ) : null}
            {section === "notes" ? (
              <>
                {favoritesFilter}
                <SectionHeader title={t("study.notes")} icon="note-text-outline" />
                <Card>
                  <View style={styles.form}>
                    <TextField
                      label={t("study.noteTitlePlaceholder")}
                      helper={t("ui.required")}
                      icon="text"
                      value={noteTitle}
                      onChangeText={setNoteTitle}
                      placeholder={t("study.noteTitlePlaceholder")}
                    />
                    <TextField
                      label={t("study.noteBodyPlaceholder")}
                      helper={t("ui.optional")}
                      icon="note-text-outline"
                      value={noteBody}
                      onChangeText={setNoteBody}
                      placeholder={t("study.noteBodyPlaceholder")}
                      multiline
                      textAlignVertical="top"
                    />
                    {selectedSubject ? (
                      <View style={styles.rowActions}>
                        <Chip
                          label={selectedSubject.name}
                          icon={profileSubjectIcon(selectedSubject, chosenTrack)}
                          tone="primary"
                          selected
                        />
                      </View>
                    ) : null}
                    <AppButton
                      label={t("study.addNote")}
                      variant="tonal"
                      icon="note-plus-outline"
                      busy={busy}
                      disabled={!noteTitle.trim()}
                      onPress={() =>
                        run(async () => {
                          if (!noteTitle.trim()) return;
                          await createNote(noteTitle, noteBody, selectedSubjectId);
                          setNoteTitle("");
                          setNoteBody("");
                        })
                      }
                    />
                  </View>
                </Card>
                {data.notes.length === 0 ? (
                  <EmptyState
                    icon="note-text-outline"
                    title={t("study.notes")}
                    body={t("study.noNotes")}
                  />
                ) : visibleNotes.length === 0 ? (
                  <Card>
                    <Text style={styles.body}>{t("study.favoritesOnly")}</Text>
                  </Card>
                ) : (
                  visibleNotes.map((note) => {
                    const noteSubject = data.subjects.find((s) => s.id === note.subjectId);
                    return (
                      <Card key={note.id}>
                        <View style={styles.headerRow}>
                          {noteSubject ? (
                            <SubjectBadge
                              subjectName={noteSubject.name}
                              storedIcon={noteSubject.icon}
                              track={chosenTrack}
                              size={40}
                            />
                          ) : (
                            <View style={styles.badge}>
                              <Icon
                                name="note-text-outline"
                                size={24}
                                color={theme.colors.onPrimaryContainer}
                              />
                            </View>
                          )}
                          <View style={styles.headerTexts}>
                            <Text style={styles.label}>{note.title}</Text>
                            {noteSubject ? (
                              <Text style={styles.body}>{noteSubject.name}</Text>
                            ) : null}
                          </View>
                          {note.isFavorite ? (
                            <Icon name="star" size={22} color={theme.colors.warning} />
                          ) : null}
                        </View>
                        {note.body ? <Text style={styles.body}>{note.body}</Text> : null}
                        <ReadAloudButton
                          text={[note.title, note.body].filter(Boolean).join(". ")}
                          title={note.title}
                        />
                        <View style={styles.rowActions}>
                          <AppButton
                            label={t(note.isFavorite ? "study.unfavorite" : "study.favorite")}
                            variant="tonal"
                            icon={note.isFavorite ? "star" : "star-outline"}
                            selected={note.isFavorite}
                            busy={busy}
                            onPress={() => run(() => toggleNoteFavorite(note))}
                          />
                          <AppButton
                            label={t("study.delete")}
                            variant="danger"
                            icon="trash-can-outline"
                            busy={busy}
                            onPress={() =>
                              confirm(t("ui.delete"), note.title, t("ui.delete"), () =>
                                deleteNote(note.id),
                              )
                            }
                          />
                        </View>
                      </Card>
                    );
                  })
                )}
              </>
            ) : null}
            {section === "tags" ? (
              <>
                <SectionHeader title={t("study.tags")} icon="tag-multiple-outline" />
                <Card>
                  {data.tags.map((tag) => (
                    <ListRow
                      key={tag.id}
                      label={tag.name}
                      value={t("study.delete")}
                      icon="tag-outline"
                      onPress={() =>
                        confirm(t("ui.delete"), tag.name, t("ui.delete"), () => deleteTag(tag.id))
                      }
                    />
                  ))}
                  <View style={styles.form}>
                    {selectedLesson ? (
                      <View style={styles.rowActions}>
                        <Chip
                          label={selectedLesson.title}
                          icon={KIND_ICONS[selectedLesson.kind]}
                          tone="primary"
                          selected
                        />
                      </View>
                    ) : null}
                    <TextField
                      label={t("study.tagPlaceholder")}
                      helper={t("ui.required")}
                      icon="tag-plus-outline"
                      value={tagName}
                      onChangeText={setTagName}
                      placeholder={t("study.tagPlaceholder")}
                    />
                    <View style={styles.rowActions}>
                      <AppButton
                        label={t("study.addTag")}
                        variant="tonal"
                        icon="plus"
                        busy={busy}
                        disabled={!tagName.trim()}
                        onPress={() =>
                          run(async () => {
                            if (!tagName.trim()) return;
                            await createTag(tagName);
                            setTagName("");
                          })
                        }
                      />
                      {selectedLessonId ? (
                        <AppButton
                          label={t("study.tagLessonPlaceholder")}
                          variant="tonal"
                          icon="tag-plus-outline"
                          busy={busy}
                          disabled={!tagName.trim()}
                          onPress={() =>
                            run(async () => {
                              if (!tagName.trim()) return;
                              await tagLesson(selectedLessonId, tagName);
                              setTagName("");
                            })
                          }
                        />
                      ) : null}
                    </View>
                  </View>
                </Card>
              </>
            ) : null}
          </ContentArrivalStack>
        )}
      </View>
      {playerLesson ? (
        <LessonPlayer
          key={playerLesson.id}
          lesson={playerLesson}
          subjectName={data.subjects.find((entry) => entry.id === playerLesson.subjectId)?.name}
          moduleName={data.topics.find((entry) => entry.id === playerLesson.topicId)?.name}
          onClose={() => {
            setPlayerLesson(null);
            void refresh().catch(() => undefined);
          }}
          onChanged={() => void refresh().catch(() => undefined)}
          nextLesson={(() => {
            const subject = data.subjects.find((entry) => entry.id === playerLesson.subjectId);
            if (!subject) return null;
            const line = subjectProgress(
              subject,
              data.topics,
              data.lessons,
              chosenTrack,
            ).modules.flatMap((entry) => entry.lessons);
            return nextLessonAfter(line, playerLesson.id);
          })()}
          onNextLesson={(next) => handleOpenLesson(next)}
          onPractice={() => {
            setPlayerLesson(null);
            router.navigate({
              pathname: "/practice",
              params: {
                section: "fixation",
                count: "5",
                moduleSubjectId: playerLesson.subjectId ?? undefined,
                moduleTopicId: playerLesson.topicId ?? undefined,
                nonce: String(Date.now()),
              },
            });
          }}
          onReviewFlashcards={() => {
            setPlayerLesson(null);
            router.navigate({
              pathname: "/practice",
              params: {
                section: "flashcards",
                start: "1",
                moduleSubjectId: playerLesson.subjectId ?? undefined,
                nonce: String(Date.now()),
              },
            });
          }}
        />
      ) : null}
    </Screen>
  );
}
