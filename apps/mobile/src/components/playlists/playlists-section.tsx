/**
 * Playlists — sketch A "Grade de capas" with the C empty state
 * (Gabriel chose A, 2026-12-29), replacing the 0.1 inline section
 * in study.tsx (always-open create form, every playlist expanded,
 * giant Remover per item, lesson tap doing nothing, invisible
 * "Selecionar playlist" mode, dead empty state, title said 3x).
 *
 *  1. Hero Continuar: next pending lesson of the most recently
 *     touched playlist (derived, see playlists-logic), Tocar at
 *     1 tap opens the player and the fila continues to the next
 *     lesson; Ver fila opens the detail. Finished filas replay.
 *  2. Grade 2xN colorida (Mais B / Matéria B+ language): each
 *     card is a playlist — name, real n aulas, x concluídas,
 *     progress bar, ⋯ for add/rename/delete. Tap opens detail.
 *  3. Detail = fila: numbered tappable lessons (tap plays),
 *     completed ✓, next highlighted, ⋯ per item (subir/descer
 *     reorder on sort_order, remover — no giant button), add
 *     lessons from inside (search drawer over saved lessons with
 *     ✓ on present ones + Descobrir shortcut), rename/delete in
 *     the ⋯. Back unwinds detail → grade (Android back and the
 *     screen header, wired in study.tsx via selectedPlaylistId).
 *  4. Fixed bar above the island (setup B pattern, focus-owned,
 *     pathname /study): real count + Nova playlist opening the
 *     create drawer (name only; duplicate name warns inline and
 *     never creates a silent duplicate).
 *  5. Empty (Gabriel's real state: 0 playlists): hero "Monte sua
 *     primeira fila" + ready-made suggestions (Favoritas, Revisão
 *     da semana, Matéria atual, Descobertas) — 1 tap creates the
 *     playlist already filled with his real lessons; a suggestion
 *     with 0 lessons does not appear; all zero = invite hero to
 *     Descobrir / Ver matérias, never a dead empty.
 *
 * The old invisible select mode is gone from this screen. Opening
 * a detail still arms Gerenciar matérias' add-to-playlist icon
 * for that playlist (selectedPlaylistId is shared state), so that
 * path keeps working as a secondary route — it is just no longer
 * the only one, and what it targets is now visible (the open
 * fila). Island/Responder untouched; glass only on bar/drawers.
 */
import { useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Lesson, Playlist, PlaylistItem, Subject, Topic } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { durationParts } from "../../catalog/auto-track-logic";
import { usePressMotion } from "../../motion";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { gradeRows } from "../catalog/catalog-home-logic";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { cleanLessonTitle } from "../learning/flashcards-home-logic";
import { ProgressBar } from "../progress-bar";
import { TextField } from "../text-field";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  ADD_SEARCH_CAP,
  buildPlaylistEntries,
  continueTarget,
  isDuplicatePlaylistName,
  moveQueueItem,
  playlistSuggestions,
  queueLessonIds,
  searchSavedLessons,
  type PlaylistEntry,
  type PlaylistSuggestion,
  type QueueItem,
  type SuggestionId,
} from "./playlists-logic";

export interface PlaylistsSectionProps {
  playlists: Playlist[];
  playlistItems: PlaylistItem[];
  lessons: Lesson[];
  subjects: Subject[];
  topics: Topic[];
  /** Continue-watching subject (Matéria atual suggestion). */
  currentSubject: { id: string; name: string } | null;
  /** Open fila id (shared selectedPlaylistId in study.tsx). */
  detailId: string | null;
  onDetailChange: (playlistId: string | null) => void;
  busy: boolean;
  /** Returns the new playlist id, or "" when creation failed. */
  onCreate: (name: string) => Promise<string>;
  onCreateFromSuggestion: (name: string, lessonIds: string[]) => Promise<string>;
  onRename: (playlist: Playlist, name: string) => Promise<void>;
  onDelete: (playlist: Playlist) => Promise<void>;
  onAddLesson: (playlistId: string, lesson: Lesson) => Promise<void>;
  onRemoveItem: (item: PlaylistItem) => Promise<void>;
  onReorder: (items: PlaylistItem[]) => Promise<void>;
  /** Open the player; queueLessonIds keeps the fila playing next. */
  onOpenLesson: (lesson: Lesson, queueLessonIds: string[]) => void;
  onDiscover: () => void;
  onViewSubjects: () => void;
}

type SheetState =
  | { kind: "create" }
  | { kind: "menu"; playlistId: string }
  | { kind: "rename"; playlistId: string }
  | { kind: "add"; playlistId: string }
  | { kind: "item"; playlistId: string; itemId: string }
  | null;

const HERO_TEST_ID = "playlists-hero";
const DETAIL_ADD_TEST_ID = "playlists-detail-add";
const DETAIL_MENU_TEST_ID = "playlists-detail-menu";
const CREATE_SUBMIT_TEST_ID = "playlists-create-submit";
const MENU_ADD_TEST_ID = "playlists-menu-add";
const MENU_RENAME_TEST_ID = "playlists-menu-rename";
const MENU_DELETE_TEST_ID = "playlists-menu-delete";
const RENAME_SUBMIT_TEST_ID = "playlists-rename-submit";
const ITEM_UP_TEST_ID = "playlists-item-up";
const ITEM_DOWN_TEST_ID = "playlists-item-down";
const ITEM_REMOVE_TEST_ID = "playlists-item-remove";
const ADD_DISCOVER_TEST_ID = "playlists-add-discover";
const MOVE_UP_ICON: IconName = "arrow-up";
const MOVE_DOWN_ICON: IconName = "arrow-down";
const tileTestId = (id: string) => `playlists-tile-${id}`;
const menuTestId = (id: string) => `playlists-menu-${id}`;
const suggestionTestId = (id: SuggestionId) => `playlists-suggestion-${id}`;
const rowTestId = (itemId: string) => `playlists-row-${itemId}`;
const itemMenuTestId = (itemId: string) => `playlists-item-menu-${itemId}`;
const addRowTestId = (lessonId: string) => `playlists-add-${lessonId}`;

const SUGGESTION_ICONS: Record<SuggestionId, IconName> = {
  favorites: "star",
  weekReview: "calendar-check-outline",
  currentSubject: "book-open",
  discovered: "compass-outline",
};

function useLessonMeta(subjects: Subject[], topics: Topic[]) {
  const { t } = useTranslation();
  const subjectName = (lesson: Lesson) =>
    subjects.find((subject) => subject.id === lesson.subjectId)?.name ?? null;
  const topicName = (lesson: Lesson) =>
    topics.find((topic) => topic.id === lesson.topicId)?.name ?? null;
  const durationLabel = (lesson: Lesson): string | null => {
    const parts = durationParts(lesson.durationSeconds);
    if (!parts) return null;
    return parts.hours > 0
      ? t("autoTrack.durationHours", { hours: parts.hours, minutes: parts.minutes })
      : t("autoTrack.durationMinutes", { minutes: parts.minutes });
  };
  const metaOf = (lesson: Lesson) =>
    [subjectName(lesson), topicName(lesson), durationLabel(lesson)].filter(Boolean).join(" · ");
  return { subjectName, topicName, metaOf };
}

function PlaylistTile({
  entry,
  area,
  onOpen,
  onMenu,
}: {
  entry: PlaylistEntry;
  area: AreaTokens;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const { playlist } = entry;
  const lessonsLabel = t("playlists.lessons", { count: entry.total });
  const completedLabel = t("playlists.completedOf", {
    done: entry.completed,
    total: entry.total,
  });
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0, minHeight: 164 }, press.style]}>
      <GradientSurface area={area} decorativeIcon="playlist-play" vivid style={{ flex: 1 }}>
        <View style={{ flex: 1, flexDirection: "row" }}>
          <Pressable
            {...press.handlers}
            testID={tileTestId(playlist.id)}
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={[
              t("playlists.openPlaylist", { name: playlist.name }),
              lessonsLabel,
              completedLabel,
            ].join(". ")}
            style={{ flex: 1, minWidth: 0, padding: 16, justifyContent: "space-between", gap: 12 }}
          >
            <GlassIconTile area={area} icon="playlist-play" />
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={2}
                style={{
                  color: area.onContainer,
                  fontSize: typography.label + 4,
                  lineHeight: (typography.label + 4) * 1.2,
                  fontWeight: "800",
                }}
              >
                {playlist.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  color: area.onContainerMuted,
                  fontSize: typography.caption + 1,
                  fontWeight: "600",
                }}
              >
                {[lessonsLabel, completedLabel].join(" · ")}
              </Text>
              <ProgressBar
                value={entry.fraction}
                accessibilityLabel={completedLabel}
                color={theme.colors.ctaSurface}
              />
            </View>
          </Pressable>
          <View style={{ paddingTop: 4, paddingRight: 4 }}>
            <Pressable
              testID={menuTestId(playlist.id)}
              onPress={onMenu}
              accessibilityRole="button"
              accessibilityLabel={t("playlists.menuFor", { name: playlist.name })}
              style={{
                width: 48,
                height: 48,
                borderRadius: theme.shape.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: area.glassSurface,
              }}
            >
              <Icon name="dots-horizontal" size={24} color={area.onContainer} />
            </Pressable>
          </View>
        </View>
      </GradientSurface>
    </Animated.View>
  );
}

function SuggestionTile({
  suggestion,
  area,
  title,
  subtitle,
  busy,
  onPress,
}: {
  suggestion: PlaylistSuggestion;
  area: AreaTokens;
  title: string;
  subtitle: string;
  busy: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const lessonsLabel = t("playlists.lessons", { count: suggestion.lessonIds.length });
  return (
    <Pressable
      {...press.handlers}
      testID={suggestionTestId(suggestion.id)}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={[
        t("playlists.createSuggestion", { name: title }),
        lessonsLabel,
        subtitle,
      ].join(". ")}
      accessibilityState={{ disabled: busy }}
      style={{ flex: 1, minWidth: 0, minHeight: 148 }}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        <GradientSurface
          area={area}
          decorativeIcon={SUGGESTION_ICONS[suggestion.id]}
          vivid
          style={{ flex: 1 }}
        >
          <View
            style={{
              flex: 1,
              padding: 16,
              justifyContent: "space-between",
              gap: theme.spacing.md,
            }}
          >
            <GlassIconTile area={area} icon={SUGGESTION_ICONS[suggestion.id]} />
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={2}
                style={{
                  color: area.onContainer,
                  fontSize: typography.label + 4,
                  lineHeight: (typography.label + 4) * 1.2,
                  fontWeight: "800",
                }}
              >
                {title}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  color: area.onContainerMuted,
                  fontSize: typography.caption + 1,
                  lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                  fontWeight: "600",
                }}
              >
                {[lessonsLabel, subtitle].join(" · ")}
              </Text>
            </View>
          </View>
        </GradientSurface>
      </Animated.View>
    </Pressable>
  );
}

function DrawerTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const theme = useTheme();
  const typography = useTypography();
  return (
    <View style={{ gap: 2 }}>
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
      >
        {title}
      </Text>
      {subtitle ? (
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.label,
            lineHeight: typography.label * typography.lineHeightMultiplier,
          }}
        >
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

export function PlaylistsSection(props: PlaylistsSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const { subjectName, topicName, metaOf } = useLessonMeta(props.subjects, props.topics);

  const entries = useMemo(
    () => buildPlaylistEntries(props.playlists, props.playlistItems, props.lessons),
    [props.playlists, props.playlistItems, props.lessons],
  );
  const hero = useMemo(() => continueTarget(entries), [entries]);
  const detailEntry = entries.find((entry) => entry.playlist.id === props.detailId) ?? null;
  const suggestions = useMemo(
    () =>
      props.playlists.length === 0
        ? playlistSuggestions({
            lessons: props.lessons,
            topics: props.topics,
            currentSubjectId: props.currentSubject?.id ?? null,
            nowMs: Date.now(),
          })
        : [],
    [props.playlists.length, props.lessons, props.topics, props.currentSubject],
  );

  const areas = [
    theme.areas.planning,
    theme.areas.study,
    theme.areas.home,
    theme.areas.ai,
    theme.areas.practice,
    theme.areas.settings,
  ];
  const areaAt = (index: number) => areas[index % areas.length] ?? theme.areas.planning;

  const openCreate = () => {
    setNameDraft("");
    setSheet({ kind: "create" });
  };
  const openCreateRef = useRef(openCreate);
  openCreateRef.current = openCreate;

  // Fixed bar above the island (setup B pattern): focus-owned +
  // pathname-scoped, so it never leaks to another tab/section.
  const totalQueued = entries.reduce((sum, entry) => sum + entry.total, 0);
  const totalCompleted = entries.reduce((sum, entry) => sum + entry.completed, 0);
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: t("playlists.newPlaylist"),
        actionLabel: t("playlists.newPlaylist"),
        actionIcon: "plus",
        summaryTitle: t("playlists.barTitle", { count: entries.length }),
        summarySubtitle:
          entries.length === 0
            ? t("playlists.barSubtitleEmpty")
            : t("playlists.barSubtitle", {
                lessons: t("playlists.lessons", { count: totalQueued }),
                done: totalCompleted,
              }),
        busy: false,
        disabled: false,
        testID: "playlists-new-bar",
        onPress: () => openCreateRef.current(),
      },
    }),
    [entries.length, totalQueued, totalCompleted, t],
  );
  useOwnedQuestionChrome(chrome);

  const suggestionCopy = (suggestion: PlaylistSuggestion): { title: string; subtitle: string } => {
    switch (suggestion.id) {
      case "favorites":
        return {
          title: t("playlists.suggestionFavorites"),
          subtitle: t("playlists.suggestionFavoritesSub"),
        };
      case "weekReview":
        return {
          title: t("playlists.suggestionWeekReview"),
          subtitle: t("playlists.suggestionWeekReviewSub"),
        };
      case "currentSubject":
        return {
          title: t("playlists.suggestionCurrentSubject"),
          subtitle: t("playlists.suggestionCurrentSubjectSub", {
            subject: props.currentSubject?.name ?? "",
          }),
        };
      case "discovered":
        return {
          title: t("playlists.suggestionDiscovered"),
          subtitle: t("playlists.suggestionDiscoveredSub"),
        };
    }
  };

  const createFromSuggestion = async (suggestion: PlaylistSuggestion) => {
    // Matéria atual is named after the subject: the fila keeps
    // saying what it is after the "current" subject moves on.
    const name =
      suggestion.id === "currentSubject" && props.currentSubject
        ? props.currentSubject.name
        : suggestionCopy(suggestion).title;
    const id = await props.onCreateFromSuggestion(name, suggestion.lessonIds);
    if (id) props.onDetailChange(id);
  };

  const submitCreate = async () => {
    const name = nameDraft.trim();
    if (!name || isDuplicatePlaylistName(props.playlists, name)) return;
    const id = await props.onCreate(name);
    if (!id) return;
    setSheet(null);
    props.onDetailChange(id);
  };

  const confirmDelete = (entry: PlaylistEntry) => {
    Alert.alert(
      t("playlists.deletePlaylist"),
      t("playlists.deleteConfirm", { name: entry.playlist.name }),
      [
        { text: t("ui.cancel"), style: "cancel" },
        {
          text: t("playlists.deletePlaylist"),
          style: "destructive",
          onPress: () => {
            void props.onDelete(entry.playlist).then(() => {
              setSheet(null);
              if (props.detailId === entry.playlist.id) props.onDetailChange(null);
            });
          },
        },
      ],
    );
  };

  const firstEntry = entries[0] ?? null;
  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };

  /* Grade / empty -------------------------------------------------- */

  const grade = (
    <View style={{ gap: 22 }}>
      {entries.length === 0 ? (
        <>
          <HeroCard
            area={theme.areas.planning}
            icon="playlist-play"
            title={t("playlists.emptyHeroTitle")}
            subtitle={t(
              suggestions.length > 0 ? "playlists.emptyHeroBody" : "playlists.emptyHeroBodyNone",
            )}
            ctaLabel={suggestions.length > 0 ? undefined : t("declutter.discoverButton")}
            secondaryCtaLabel={suggestions.length > 0 ? undefined : t("declutter.moreViewSubjects")}
            onSecondaryPress={suggestions.length > 0 ? undefined : props.onViewSubjects}
            onPress={suggestions.length > 0 ? undefined : props.onDiscover}
            testID={HERO_TEST_ID}
          />
          {suggestions.length > 0 ? (
            <View style={{ gap: theme.spacing.md }}>
              <Text style={sectionLabel}>{t("playlists.suggestionsTitle")}</Text>
              {gradeRows(suggestions).map((row, rowIndex) => (
                <CardRow key={row.map((suggestion) => suggestion.id).join("-")}>
                  {row.map((suggestion, columnIndex) => (
                    <SuggestionTile
                      key={suggestion.id}
                      suggestion={suggestion}
                      area={areaAt(rowIndex * 2 + columnIndex)}
                      {...suggestionCopy(suggestion)}
                      busy={props.busy}
                      onPress={() => void createFromSuggestion(suggestion)}
                    />
                  ))}
                  {row.length === 1 ? <View style={{ flex: 1, minWidth: 0 }} /> : null}
                </CardRow>
              ))}
            </View>
          ) : null}
        </>
      ) : (
        <>
          {hero ? (
            <HeroCard
              area={theme.areas.planning}
              icon="playlist-play"
              eyebrow={t(
                hero.kind === "next" ? "playlists.continueEyebrow" : "playlists.replayEyebrow",
                { name: hero.entry.playlist.name },
              )}
              title={cleanLessonTitle(hero.lesson.title)}
              subtitle={metaOf(hero.lesson) || undefined}
              progress={{
                value: hero.entry.fraction,
                label: t("playlists.completedOf", {
                  done: hero.entry.completed,
                  total: hero.entry.total,
                }),
              }}
              ctaLabel={t("playlists.play")}
              secondaryCtaLabel={t("playlists.viewQueue")}
              onSecondaryPress={() => props.onDetailChange(hero.entry.playlist.id)}
              onPress={() => props.onOpenLesson(hero.lesson, queueLessonIds(hero.entry))}
              accessibilityLabel={[
                t(hero.kind === "next" ? "playlists.continueEyebrow" : "playlists.replayEyebrow", {
                  name: hero.entry.playlist.name,
                }),
                cleanLessonTitle(hero.lesson.title),
              ].join(". ")}
              testID={HERO_TEST_ID}
            />
          ) : (
            <HeroCard
              area={theme.areas.planning}
              icon="playlist-plus"
              title={t("playlists.allEmptyHeroTitle")}
              subtitle={t("playlists.allEmptyHeroBody")}
              ctaLabel={
                firstEntry
                  ? t("playlists.addToNamed", { name: firstEntry.playlist.name })
                  : undefined
              }
              secondaryCtaLabel={t("playlists.viewQueue")}
              onSecondaryPress={
                firstEntry ? () => props.onDetailChange(firstEntry.playlist.id) : undefined
              }
              onPress={
                firstEntry
                  ? () => {
                      setSearchQuery("");
                      setSheet({ kind: "add", playlistId: firstEntry.playlist.id });
                    }
                  : undefined
              }
              testID={HERO_TEST_ID}
            />
          )}
          <View style={{ gap: theme.spacing.md }}>
            <Text style={sectionLabel}>{t("playlists.yourPlaylists")}</Text>
            {gradeRows(entries).map((row, rowIndex) => (
              <CardRow key={row.map((entry) => entry.playlist.id).join("-")}>
                {row.map((entry, columnIndex) => (
                  <PlaylistTile
                    key={entry.playlist.id}
                    entry={entry}
                    area={areaAt(rowIndex * 2 + columnIndex)}
                    onOpen={() => props.onDetailChange(entry.playlist.id)}
                    onMenu={() => setSheet({ kind: "menu", playlistId: entry.playlist.id })}
                  />
                ))}
                {row.length === 1 ? <View style={{ flex: 1, minWidth: 0 }} /> : null}
              </CardRow>
            ))}
          </View>
        </>
      )}
    </View>
  );

  /* Detail = fila --------------------------------------------------- */

  const renderQueueRow = (entry: PlaylistEntry, queueItem: QueueItem, index: number) => {
    const { item, lesson } = queueItem;
    const isNext = entry.next?.item.id === item.id;
    const completed = lesson?.completedAt != null;
    const title = lesson ? cleanLessonTitle(lesson.title) : t("playlists.unavailable");
    const meta = lesson ? metaOf(lesson) : t("playlists.unavailableMeta");
    const a11y = [
      t("playlists.positionOf", { position: index + 1, total: entry.total }),
      title,
      meta || null,
      isNext ? t("playlists.nextLabel") : null,
      completed ? t("study.completed") : null,
      lesson?.isFavorite ? t("ui.favorite") : null,
    ]
      .filter(Boolean)
      .join(". ");
    return (
      <View
        key={item.id}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          minHeight: 64,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: isNext
            ? theme.colors.primaryContainer
            : theme.colors.surfaceContainerLow,
          borderWidth: isNext ? 1 : theme.effects.cardBorderWidth,
          borderColor: isNext
            ? theme.colors.primary
            : theme.effects.translucent
              ? theme.colors.glassBorder
              : theme.colors.outlineVariant,
        }}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 32,
            height: 32,
            borderRadius: theme.shape.full,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: completed
              ? theme.colors.success
              : isNext
                ? theme.colors.primary
                : theme.colors.surfaceVariant,
          }}
        >
          {completed ? (
            <Icon name="check" size={18} color={theme.colors.onPrimary} />
          ) : (
            <Text
              style={{
                color: isNext ? theme.colors.onPrimary : theme.colors.onSurfaceMuted,
                fontSize: typography.caption + 1,
                fontWeight: "800",
              }}
            >
              {index + 1}
            </Text>
          )}
        </View>
        <Pressable
          testID={rowTestId(item.id)}
          disabled={!lesson}
          onPress={() => lesson && props.onOpenLesson(lesson, queueLessonIds(entry))}
          accessibilityRole="button"
          accessibilityLabel={lesson ? t("autoTrack.watchLesson", { title: a11y }) : a11y}
          accessibilityState={{ disabled: !lesson, selected: isNext }}
          style={{ flex: 1, minWidth: 0, minHeight: 48, justifyContent: "center", gap: 2 }}
        >
          <Text
            numberOfLines={2}
            style={{
              color: completed ? theme.colors.onSurfaceMuted : theme.colors.onSurface,
              fontSize: typography.body,
              lineHeight: typography.body * typography.lineHeightMultiplier,
              fontWeight: "700",
            }}
          >
            {title}
          </Text>
          {meta || isNext ? (
            <Text
              numberOfLines={1}
              style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}
            >
              {[isNext ? t("playlists.nextLabel") : null, meta || null].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
        </Pressable>
        {lesson?.isFavorite ? <Icon name="star" size={18} color={theme.colors.warning} /> : null}
        <Pressable
          testID={itemMenuTestId(item.id)}
          onPress={() => setSheet({ kind: "item", playlistId: entry.playlist.id, itemId: item.id })}
          accessibilityRole="button"
          accessibilityLabel={t("playlists.itemMenuFor", { title })}
          style={{
            width: 48,
            height: 48,
            borderRadius: theme.shape.full,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="dots-horizontal" size={24} color={theme.colors.onSurfaceMuted} />
        </Pressable>
      </View>
    );
  };

  const detail = detailEntry ? (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: theme.spacing.sm }}>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.label,
            fontWeight: "600",
          }}
        >
          {[
            t("playlists.lessons", { count: detailEntry.total }),
            t("playlists.completedOf", {
              done: detailEntry.completed,
              total: detailEntry.total,
            }),
          ].join(" · ")}
        </Text>
        <ProgressBar
          value={detailEntry.fraction}
          accessibilityLabel={t("playlists.completedOf", {
            done: detailEntry.completed,
            total: detailEntry.total,
          })}
          color={theme.areas.planning.accent}
        />
      </View>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppButton
            label={t("playlists.addLessons")}
            variant="tonal"
            icon="playlist-plus"
            busy={props.busy}
            testID={DETAIL_ADD_TEST_ID}
            onPress={() => {
              setSearchQuery("");
              setSheet({ kind: "add", playlistId: detailEntry.playlist.id });
            }}
          />
        </View>
        <Pressable
          testID={DETAIL_MENU_TEST_ID}
          onPress={() => setSheet({ kind: "menu", playlistId: detailEntry.playlist.id })}
          accessibilityRole="button"
          accessibilityLabel={t("playlists.menuFor", { name: detailEntry.playlist.name })}
          style={{
            width: 52,
            minHeight: 52,
            borderRadius: theme.shape.full,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.surfaceContainerLow,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.effects.translucent
              ? theme.colors.glassBorder
              : theme.colors.outlineVariant,
          }}
        >
          <Icon name="dots-horizontal" size={24} color={theme.colors.onSurface} />
        </Pressable>
      </View>
      {detailEntry.total === 0 ? (
        <Card>
          <EmptyState
            icon="playlist-plus"
            title={t("playlists.emptyQueueTitle")}
            body={t("playlists.emptyQueueBody")}
            actionLabel={t("playlists.addLessons")}
            onAction={() => {
              setSearchQuery("");
              setSheet({ kind: "add", playlistId: detailEntry.playlist.id });
            }}
          />
        </Card>
      ) : (
        <View style={{ gap: theme.spacing.sm }}>
          {detailEntry.queue.map((queueItem, index) =>
            renderQueueRow(detailEntry, queueItem, index),
          )}
        </View>
      )}
    </View>
  ) : null;

  /* Drawers ---------------------------------------------------------- */

  const sheetEntry =
    sheet && sheet.kind !== "create"
      ? (entries.find((entry) => entry.playlist.id === sheet.playlistId) ?? null)
      : null;

  const nameField = (excludeId?: string) => {
    const duplicate = isDuplicatePlaylistName(props.playlists, nameDraft, excludeId);
    return {
      duplicate,
      field: (
        <TextField
          label={t("playlists.nameLabel")}
          icon="playlist-play"
          value={nameDraft}
          onChangeText={setNameDraft}
          placeholder={t("playlists.namePlaceholder")}
          error={duplicate ? t("playlists.duplicateName") : undefined}
          autoFocus
        />
      ),
    };
  };

  const sheetContent = (() => {
    if (!sheet) return null;
    if (sheet.kind === "create") {
      const { duplicate, field } = nameField();
      return (
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <DrawerTitle title={t("playlists.createTitle")} />
            {field}
            <AppButton
              label={t("playlists.create")}
              variant="primary"
              icon="plus"
              glass="prominent"
              busy={props.busy}
              disabled={!nameDraft.trim() || duplicate}
              testID={CREATE_SUBMIT_TEST_ID}
              onPress={() => void submitCreate()}
            />
          </View>
        </ScrollView>
      );
    }
    if (!sheetEntry) return null;
    const { playlist } = sheetEntry;
    if (sheet.kind === "menu") {
      return (
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <DrawerTitle
              title={playlist.name}
              subtitle={[
                t("playlists.lessons", { count: sheetEntry.total }),
                t("playlists.completedOf", {
                  done: sheetEntry.completed,
                  total: sheetEntry.total,
                }),
              ].join(" · ")}
            />
            <AppButton
              label={t("playlists.addLessons")}
              variant="tonal"
              icon="playlist-plus"
              testID={MENU_ADD_TEST_ID}
              onPress={() => {
                setSearchQuery("");
                setSheet({ kind: "add", playlistId: playlist.id });
              }}
            />
            <AppButton
              label={t("study.rename")}
              variant="tonal"
              icon="pencil-outline"
              testID={MENU_RENAME_TEST_ID}
              onPress={() => {
                setNameDraft(playlist.name);
                setSheet({ kind: "rename", playlistId: playlist.id });
              }}
            />
            <AppButton
              label={t("playlists.deletePlaylist")}
              variant="danger"
              icon="trash-can-outline"
              busy={props.busy}
              testID={MENU_DELETE_TEST_ID}
              onPress={() => confirmDelete(sheetEntry)}
            />
          </View>
        </ScrollView>
      );
    }
    if (sheet.kind === "rename") {
      const { duplicate, field } = nameField(playlist.id);
      return (
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <DrawerTitle title={t("playlists.renameTitle")} subtitle={playlist.name} />
            {field}
            <AppButton
              label={t("ui.save")}
              variant="primary"
              icon="check"
              glass="prominent"
              busy={props.busy}
              disabled={!nameDraft.trim() || duplicate}
              testID={RENAME_SUBMIT_TEST_ID}
              onPress={() =>
                void props.onRename(playlist, nameDraft.trim()).then(() => setSheet(null))
              }
            />
          </View>
        </ScrollView>
      );
    }
    if (sheet.kind === "item") {
      const index = sheetEntry.queue.findIndex((queueItem) => queueItem.item.id === sheet.itemId);
      const queueItem = sheetEntry.queue[index];
      if (!queueItem) return null;
      const title = queueItem.lesson
        ? cleanLessonTitle(queueItem.lesson.title)
        : t("playlists.unavailable");
      const move = (direction: -1 | 1) => {
        const reordered = moveQueueItem(sheetEntry.queue, index, direction);
        if (!reordered) return;
        void props.onReorder(reordered).then(() => setSheet(null));
      };
      return (
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <DrawerTitle
              title={title}
              subtitle={t("playlists.positionOf", {
                position: index + 1,
                total: sheetEntry.total,
              })}
            />
            <AppButton
              label={t("playlists.moveUp")}
              variant="tonal"
              icon={MOVE_UP_ICON}
              busy={props.busy}
              disabled={index <= 0}
              testID={ITEM_UP_TEST_ID}
              onPress={() => move(-1)}
            />
            <AppButton
              label={t("playlists.moveDown")}
              variant="tonal"
              icon={MOVE_DOWN_ICON}
              busy={props.busy}
              disabled={index >= sheetEntry.total - 1}
              testID={ITEM_DOWN_TEST_ID}
              onPress={() => move(1)}
            />
            <AppButton
              label={t("playlists.removeItem")}
              variant="danger"
              icon="playlist-remove"
              busy={props.busy}
              testID={ITEM_REMOVE_TEST_ID}
              onPress={() => void props.onRemoveItem(queueItem.item).then(() => setSheet(null))}
            />
          </View>
        </ScrollView>
      );
    }
    // add lessons from inside the fila
    const presentIds = new Set(sheetEntry.queue.map((queueItem) => queueItem.item.lessonId));
    const results = searchSavedLessons({
      lessons: props.lessons,
      query: searchQuery,
      subjectName,
      topicName,
    });
    const visible = results.slice(0, ADD_SEARCH_CAP);
    return (
      <ScrollView nestedScrollEnabled>
        <View style={{ gap: 14, paddingBottom: 8 }}>
          <DrawerTitle
            title={t("playlists.addTitle", { name: playlist.name })}
            subtitle={t("playlists.lessons", { count: sheetEntry.total })}
          />
          <TextField
            label={t("playlists.searchLabel")}
            icon="magnify"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t("playlists.searchPlaceholder")}
            returnKeyType="search"
          />
          {props.lessons.length === 0 ? (
            <EmptyState
              icon="magnify"
              title={t("playlists.noSavedTitle")}
              body={t("playlists.noSavedBody")}
            />
          ) : visible.length === 0 ? (
            <Text
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.body,
                lineHeight: typography.body * typography.lineHeightMultiplier,
              }}
            >
              {t("playlists.searchEmpty")}
            </Text>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {visible.map((lesson) => {
                const present = presentIds.has(lesson.id);
                const item = sheetEntry.queue.find(
                  (queueItem) => queueItem.item.lessonId === lesson.id,
                )?.item;
                const title = cleanLessonTitle(lesson.title);
                return (
                  <Pressable
                    key={lesson.id}
                    testID={addRowTestId(lesson.id)}
                    disabled={props.busy}
                    onPress={() =>
                      void (present && item
                        ? props.onRemoveItem(item)
                        : props.onAddLesson(playlist.id, lesson))
                    }
                    accessibilityRole="button"
                    accessibilityState={{ selected: present, disabled: props.busy }}
                    accessibilityLabel={[
                      title,
                      metaOf(lesson) || null,
                      present ? t("playlists.inQueue") : t("playlists.addLessons"),
                    ]
                      .filter(Boolean)
                      .join(". ")}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: theme.spacing.sm,
                      minHeight: 56,
                      paddingHorizontal: theme.spacing.md,
                      paddingVertical: theme.spacing.sm,
                      borderRadius: theme.shape.card,
                      borderCurve: theme.effects.cornerCurve,
                      backgroundColor: present
                        ? theme.colors.primaryContainer
                        : theme.colors.surfaceContainerLow,
                      borderWidth: theme.effects.cardBorderWidth,
                      borderColor: theme.effects.translucent
                        ? theme.colors.glassBorder
                        : theme.colors.outlineVariant,
                    }}
                  >
                    <Icon
                      name={present ? "check-circle" : "plus-circle-outline"}
                      size={24}
                      color={present ? theme.colors.primary : theme.colors.onSurfaceMuted}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text
                        numberOfLines={2}
                        style={{
                          color: theme.colors.onSurface,
                          fontSize: typography.body,
                          fontWeight: "700",
                        }}
                      >
                        {title}
                      </Text>
                      {metaOf(lesson) ? (
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.onSurfaceMuted,
                            fontSize: typography.caption + 1,
                          }}
                        >
                          {metaOf(lesson)}
                        </Text>
                      ) : null}
                    </View>
                    {present ? (
                      <Text
                        style={{
                          color: theme.colors.primary,
                          fontSize: typography.caption + 1,
                          fontWeight: "800",
                        }}
                      >
                        {t("playlists.inQueue")}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
              {results.length > visible.length ? (
                <Text
                  style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}
                >
                  {t("ui.showingCount", { shown: visible.length, total: results.length })}
                </Text>
              ) : null}
            </View>
          )}
          <AppButton
            label={t("playlists.discoverShortcut")}
            variant="ghost"
            icon="compass-outline"
            testID={ADD_DISCOVER_TEST_ID}
            onPress={() => {
              setSheet(null);
              props.onDiscover();
            }}
          />
        </View>
      </ScrollView>
    );
  })();

  return (
    <View style={{ gap: 22 }}>
      {detailEntry ? detail : grade}
      <GlassSheet
        visible={sheet !== null}
        onClose={() => setSheet(null)}
        closeLabel={t("ui.close")}
      >
        {sheetContent}
      </GlassSheet>
    </View>
  );
}
