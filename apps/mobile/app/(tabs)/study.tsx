import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../../src/components/app-text";
import { useTranslation } from "react-i18next";

import type { Lesson, LessonKind } from "@study-platform/core";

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
import { Screen } from "../../src/components/screen";
import { SectionHeader } from "../../src/components/section-header";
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
import { NotesSection } from "../../src/components/notes/notes-section";
import { MoreSection } from "../../src/components/study-more/more-section";
import { ManageSection } from "../../src/components/manage-subjects/manage-section";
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
  restoreSubject,
  setSubjectCategory,
  tagLesson,
  toggleLessonCompleted,
  toggleLessonFavorite,
  toggleNoteFavorite,
  updateNote,
  toggleSubjectFavorite,
  type StudyData,
} from "../../src/services/content-service";
import { LessonPlayer } from "../../src/components/refinement/lesson-player";
import { youtubeVideoId } from "../../src/refinement/refinement2c-logic";
import { GuidedSessionSection } from "../../src/components/refinement/guided-session";
import { GlobalSearchSection } from "../../src/components/global-search/search-section";
import { usePressMotion } from "../../src/motion";
import { useTheme, useTypography } from "../../src/theme-context";
import { profileModuleIcon, profileSubjectIcon } from "../../src/knowledge-web/knowledge-icons";

const KIND_KEYS: Record<LessonKind, string> = {
  video: "study.kindVideo",
  article: "study.kindArticle",
  document: "study.kindDocument",
  link: "study.kindLink",
  other: "study.kindOther",
};
const KIND_ICONS: Record<LessonKind, IconName> = {
  video: "video-outline",
  article: "newspaper-variant-outline",
  document: "file-document-outline",
  link: "link-variant",
  other: "dots-horizontal-circle-outline",
};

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
 * while Gerenciar matérias is the A+ grade (favorites vivid,
 * adjust/create/archive drawers, manual topics/lessons quiet
 * behind the adjust drawer). Notes are the B+C notebook
 * (subject grade + favorites + note drawer, 2026-12-28).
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
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [playlistName, setPlaylistName] = useState("");
  const [tagName, setTagName] = useState("");
  // Presentation-only state: async busy indicator.
  const [busy, setBusy] = useState(false);
  // Zero-marking auto-track + subject-tap hero flow state.
  const locale = useUiStore((state) => state.locale);
  const deepLink = useLocalSearchParams<{
    subjectId?: string;
    lessonId?: string;
    /** Buscar C+: module to focus inside the subject lessons. */
    focusModule?: string;
    /** Buscar C+: note to open directly in Anotações. */
    noteId?: string;
  }>();
  const [autoStatus, setAutoStatus] = useState<AutoTrackStatus | null>(null);
  const [prepStatuses, setPrepStatuses] = useState<Record<string, ModulePrepRecord>>({});
  const [assembling, setAssembling] = useState(isAssembling());
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [goalMessage, setGoalMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [showGoalPicker, setShowGoalPicker] = useState(false);
  const [continueEntry, setContinueEntry] = useState<ContinueWatching | null>(null);
  const [heroSubjectId, setHeroSubjectId] = useState<string | null>(null);
  const [focusModuleName, setFocusModuleName] = useState<string | null>(null);
  const [highlightLessonId, setHighlightLessonId] = useState<string | null>(null);
  // R2.2: YouTube lessons play in-app (official embed); others and
  // owner-disabled embeds fall back to external open.
  const [playerLesson, setPlayerLesson] = useState<Lesson | null>(null);
  const [subjectAnchor, setSubjectAnchor] = useState<SubjectAnchorInfo | null>(null);

  // Home continue-watching deep link: exact subject + next lesson.
  // Buscar C+ module results ride the same path with focusModule.
  useEffect(() => {
    if (typeof deepLink.subjectId === "string" && deepLink.subjectId) {
      setHeroSubjectId(deepLink.subjectId);
      setHighlightLessonId(
        typeof deepLink.lessonId === "string" && deepLink.lessonId ? deepLink.lessonId : null,
      );
      if (typeof deepLink.focusModule === "string" && deepLink.focusModule) {
        setFocusModuleName(deepLink.focusModule);
      }
    }
  }, [deepLink.subjectId, deepLink.lessonId, deepLink.focusModule]);

  // Buscar C+: noteId is one-shot — clear it after Anotações
  // opens the note (child effects run first), so returning to
  // Anotações later does not reopen the same note.
  useEffect(() => {
    if (section === "notes" && deepLink.noteId) {
      router.setParams({ noteId: undefined });
    }
  }, [section, deepLink.noteId, router]);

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
    router.setParams({ subjectId: undefined, lessonId: undefined, focusModule: undefined });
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
      else if (section === "playlists" && selectedPlaylistId !== null) setSelectedPlaylistId(null);
      else if (section === "tags" && selectedLessonId !== null) setSelectedLessonId(null);
      else return false;
      return true;
    },
    {
      enabled:
        heroSubjectId === null &&
        (showGoalPicker ||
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

  const selectedLesson = data.lessons.find((l) => l.id === selectedLessonId) ?? null;
  const subjectsMeta = `${data.counts.subjects} ${t("study.subjects")}`;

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
      subtitle={
        heroSubject
          ? undefined
          : section === null
            ? t("declutter.studySubtitle")
            : section === "more"
              ? subjectsMeta
              : section === "manage"
                ? t("declutter.manageSubtitle", { count: data.counts.subjects })
                : section === "search"
                  ? t("refinement2d.searchSubtitle")
                  : undefined
      }
      backAction={
        heroSubject
          ? { label: t("catalog.backToSubjects"), onPress: closeSubjectLessons }
          : section
            ? { label: t("hub.backToHub"), onPress: close }
            : undefined
      }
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
              <MoreSection
                goalName={chosenTrack ? chosenTrack.name[locale] : null}
                counts={{
                  subjects: data.counts.subjects,
                  lessons: data.counts.lessons,
                  notes: data.counts.notes,
                  playlists: data.counts.playlists,
                  tags: data.tags.length,
                }}
                goalPicker={goalPicker}
                goalPickerOpen={showGoalPicker}
                onToggleGoalPicker={() => setShowGoalPicker(!showGoalPicker)}
                onOpen={(destination) => open(destination)}
              />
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
                onOpenSubjectLessons={(catalogSubjectId, catalogModuleId) =>
                  void openCatalogSubjectLessons(catalogSubjectId, catalogModuleId)
                }
                onViewSubjects={() => open("subjects")}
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
            {section === "search" ? (
              <GlobalSearchSection
                current={
                  continueEntry
                    ? {
                        subjectId: continueEntry.subject.id,
                        subjectName: continueEntry.subject.name,
                        topicId: continueEntry.topic?.id ?? null,
                        topicName: continueEntry.topic?.name ?? null,
                      }
                    : null
                }
                onOpenSubject={(subjectId, focusModule) => {
                  setFocusModuleName(focusModule ?? null);
                  openSubjectLessons(subjectId);
                }}
                onOpenLesson={handleOpenLesson}
              />
            ) : null}
            {section === "manage" ? (
              <ManageSection
                subjects={heroSubjects}
                archivedSubjects={data.archivedSubjects ?? []}
                categories={data.categories}
                topics={data.topics}
                lessons={data.lessons}
                track={chosenTrack}
                goalName={chosenTrack ? chosenTrack.name[locale] : null}
                busy={busy}
                onOpenSubject={(subjectId) => openSubjectLessons(subjectId)}
                onViewSubjects={() => open("subjects")}
                onToggleFavorite={(subject) => run(() => toggleSubjectFavorite(subject))}
                onRename={(subject, name) => run(() => renameSubject(subject, name))}
                onSetCategory={(subject, categoryId) =>
                  run(() => setSubjectCategory(subject, categoryId))
                }
                onCreateCategory={async (name) => {
                  let id = "";
                  await run(async () => {
                    id = await createCategory(name);
                  });
                  return id;
                }}
                onDeleteCategory={(category) => run(() => deleteCategory(category.id))}
                onCreateSubject={(name, categoryId) => run(() => createSubject(name, categoryId))}
                onArchive={(subject) => run(() => archiveSubject(subject))}
                onRestore={(subject) => run(() => restoreSubject(subject))}
                onDeleteSubject={(subject) => run(() => deleteSubject(subject.id))}
                onCreateTopic={(subjectId, parentTopicId, name) =>
                  run(() => createTopic(subjectId, parentTopicId, name))
                }
                onDeleteTopic={(topic) => run(() => deleteTopic(topic.id))}
                onDiscoverTopic={(subject, topic) =>
                  open("discover", {
                    catalogQuery: `${subject.name} ${topic.name}`,
                    catalogSubject: subject.name,
                    catalogTopic: topic.name,
                  })
                }
                onCreateLesson={(input) =>
                  run(async () => {
                    await createLesson(input);
                  })
                }
                onOpenLesson={handleOpenLesson}
                onToggleLessonFavorite={(lesson) => run(() => toggleLessonFavorite(lesson))}
                onToggleLessonCompleted={(lesson) => run(() => toggleLessonCompleted(lesson))}
                onDeleteLesson={(lesson) => run(() => deleteLesson(lesson.id))}
                onTagLesson={(lesson) => {
                  setSelectedLessonId(lesson.id);
                  open("tags");
                }}
                onAddLessonToPlaylist={
                  selectedPlaylistId
                    ? (lesson) =>
                        run(() =>
                          addLessonToPlaylist(
                            selectedPlaylistId,
                            lesson.id,
                            data.playlistItems.filter(
                              (item) => item.playlistId === selectedPlaylistId,
                            ).length,
                          ),
                        )
                    : null
                }
              />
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
              <NotesSection
                initialNoteId={
                  typeof deepLink.noteId === "string" && deepLink.noteId ? deepLink.noteId : null
                }
                notes={data.notes}
                subjects={data.subjects}
                currentSubjectId={continueEntry?.subject.id ?? heroSubjectId}
                track={chosenTrack}
                busy={busy}
                onCreate={(title, body, subjectId) => run(() => createNote(title, body, subjectId))}
                onUpdate={(note, title, body, subjectId) =>
                  run(() => updateNote(note, { title, body, subjectId }))
                }
                onToggleFavorite={(note) => run(() => toggleNoteFavorite(note))}
                onDelete={(note) => run(() => deleteNote(note.id))}
              />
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
