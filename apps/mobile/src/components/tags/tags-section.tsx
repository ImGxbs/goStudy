/**
 * Etiquetas — sketch A+ "Grade de etiquetas" with the dedicated
 * empty sketch (Gabriel chose A improved, asked for the empty
 * state drawn, then approved both, 2026-12-29), replacing the
 * 0.1 inline section in study.tsx (tap on a tag DELETED it, no
 * counts, always-open create form, apply only by typed name
 * through Gerenciar, no rename, colorToken unused, title said
 * twice, dead empty state).
 *
 *  1. Hero is an action: practice the most-used tag's questions
 *     at 1 tap (bank tag filter), or view its items. The same tag
 *     stays in the grade as the only vivid card; the rest are
 *     tonal in their own color (colorToken finally used).
 *  2. Grade 2xN (Mais B / Matéria B+ language): name, big real
 *     count, breakdown by type and a real preview item. Tap opens
 *     the detail; ⋯ renames/recolors/deletes. Empty tags leave
 *     the grade as quiet rows that open marking.
 *  3. Detail: type chips with counts, wide Practice, grouped
 *     tappable items (lesson plays, question/flashcard never show
 *     answer/back before attempting), × untags, ⋯ menu, fixed
 *     bar "+ Etiquetar" above the island.
 *  4. Marking view (empty sketch screen 2): lessons, questions
 *     and cards in ○/✓ rows with accent-insensitive search; tap
 *     marks, tap again unmarks; bar shows the real marked count
 *     and lands on the detail.
 *  5. Empty (Gabriel's real state: 0 tags): hero "Marque p/
 *     achar depois" + 4 ready-made suggestions; 1 tap creates the
 *     name and opens marking — nothing is marked by itself.
 *     Coming from Gerenciar with a lesson selected, the banner
 *     shows its current tags as toggle chips, and creating a tag
 *     marks that lesson (the explicit intent of that path).
 *
 * Island/Responder untouched; glass only on bar/drawers.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type {
  Lesson,
  Note,
  Playlist,
  Subject,
  Tag,
  TagAssignment,
  TaggableEntityType,
  Topic,
} from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { usePressMotion } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import type { TaggablePracticeItems } from "../../services/content-service";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { gradeRows } from "../catalog/catalog-home-logic";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { cleanLessonTitle } from "../learning/flashcards-home-logic";
import { TextField } from "../text-field";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  buildTagEntries,
  groupAssignments,
  heroTagEntry,
  isDuplicateTagName,
  searchMarkableItems,
  tagColorToken,
  TAG_COLOR_TOKENS,
  TAG_SUGGESTIONS,
  type MarkableItem,
  type TagColorToken,
  type TagEntry,
  type TagSuggestionId,
} from "./tags-logic";

export interface TagsSectionProps {
  tags: Tag[];
  tagAssignments: TagAssignment[];
  subjects: Subject[];
  topics: Topic[];
  lessons: Lesson[];
  notes: Note[];
  playlists: Playlist[];
  /** Lesson preselected from Gerenciar matérias (tag-this-lesson). */
  selectedLessonId: string | null;
  onClearSelectedLesson: () => void;
  /** Open detail id (shared state in study.tsx for back unwind). */
  detailId: string | null;
  onDetailChange: (tagId: string | null) => void;
  busy: boolean;
  /** Returns the new tag id, or "" when creation failed. */
  onCreate: (name: string, colorToken: TagColorToken) => Promise<string>;
  onRename: (tag: Tag, name: string, colorToken: TagColorToken) => Promise<void>;
  onDelete: (tag: Tag) => Promise<void>;
  onToggleAssignment: (
    tagId: string,
    entityType: TaggableEntityType,
    entityId: string,
    present: boolean,
  ) => Promise<void>;
  onLoadTagItems: () => Promise<TaggablePracticeItems>;
  onOpenLesson: (lesson: Lesson) => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenNote: (noteId: string) => void;
  onOpenPlaylist: (playlistId: string) => void;
  onOpenQuestion: (questionId: string) => void;
  onOpenFlashcard: (cardId: string) => void;
  /** Practice this tag's questions in the filtered bank. */
  onPracticeTag: (tag: Tag) => void;
}

type SheetState =
  { kind: "create" } | { kind: "menu"; tagId: string } | { kind: "rename"; tagId: string } | null;

const HERO_TEST_ID = "tags-hero";
const CREATE_SUBMIT_TEST_ID = "tags-create-submit";
const RENAME_SUBMIT_TEST_ID = "tags-rename-submit";
const MENU_MARK_TEST_ID = "tags-menu-mark";
const MENU_RENAME_TEST_ID = "tags-menu-rename";
const MENU_DELETE_TEST_ID = "tags-menu-delete";
const DETAIL_MENU_TEST_ID = "tags-detail-menu";
const DETAIL_PRACTICE_TEST_ID = "tags-detail-practice";
const CLEAR_LESSON_TEST_ID = "tags-clear-lesson";
const emptyRowTestId = (id: string) => `tags-empty-row-${id}`;
const markKey = (entityType: string, entityId: string) => `${entityType}-${entityId}`;
const tileTestId = (id: string) => `tags-tile-${id}`;
const menuTestId = (id: string) => `tags-menu-${id}`;
const suggestionTestId = (id: TagSuggestionId) => `tags-suggestion-${id}`;
const itemTestId = (assignmentId: string) => `tags-item-${assignmentId}`;
const removeTestId = (assignmentId: string) => `tags-remove-${assignmentId}`;
const markRowTestId = (entityType: string, entityId: string) =>
  `tags-mark-${entityType}-${entityId}`;
const colorTestId = (token: TagColorToken) => `tags-color-${token}`;

const TYPE_ICONS: Record<TaggableEntityType, IconName> = {
  lesson: "play-circle-outline",
  question: "help-circle-outline",
  flashcard: "cards-outline",
  note: "note-text-outline",
  subject: "book-open",
  topic: "book-open-variant",
  playlist: "playlist-play",
};

const SUGGESTION_ICONS: Record<TagSuggestionId, IconName> = {
  hard: "alert-circle-outline",
  review: "refresh",
  pastExam: "bank-outline",
  essay: "pencil-outline",
};

const COLOR_LABEL_KEYS: Record<TagColorToken, string> = {
  pink: "tagsUi.colorPink",
  violet: "tagsUi.colorViolet",
  orange: "tagsUi.colorOrange",
  teal: "tagsUi.colorTeal",
  green: "tagsUi.colorGreen",
  blue: "tagsUi.colorBlue",
};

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

export function TagsSection(props: TagsSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [colorDraft, setColorDraft] = useState<TagColorToken>("pink");
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markQuery, setMarkQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TaggableEntityType | null>(null);
  const [practiceItems, setPracticeItems] = useState<TaggablePracticeItems>({
    questions: [],
    flashcards: [],
  });

  const loadTagItemsRef = useRef(props.onLoadTagItems);
  loadTagItemsRef.current = props.onLoadTagItems;
  useEffect(() => {
    let cancelled = false;
    loadTagItemsRef
      .current()
      .then((items) => {
        if (!cancelled) setPracticeItems(items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const entries = useMemo(
    () => buildTagEntries(props.tags, props.tagAssignments),
    [props.tags, props.tagAssignments],
  );
  const hero = useMemo(() => heroTagEntry(entries), [entries]);
  const detailEntry = entries.find((entry) => entry.tag.id === props.detailId) ?? null;
  const markingEntry = entries.find((entry) => entry.tag.id === markingId) ?? null;
  const gradedEntries = entries.filter((entry) => entry.total > 0);
  const emptyEntries = entries.filter((entry) => entry.total === 0);
  const selectedLesson =
    props.lessons.find((lesson) => lesson.id === props.selectedLessonId) ?? null;

  const areaFor = (token: TagColorToken): AreaTokens => {
    switch (token) {
      case "pink":
        return theme.areas.home;
      case "violet":
        return theme.areas.ai;
      case "orange":
        return theme.areas.planning;
      case "teal":
        return theme.areas.study;
      case "green":
        return theme.areas.settings;
      case "blue":
        return theme.areas.practice;
    }
  };
  const entryArea = (entry: TagEntry, index: number) => areaFor(tagColorToken(entry.tag, index));

  const subjectName = (subjectId: string | null) =>
    props.subjects.find((subject) => subject.id === subjectId)?.name ?? null;
  const topicName = (topicId: string | null) =>
    props.topics.find((topic) => topic.id === topicId)?.name ?? null;

  const breakdown = (entry: TagEntry): string =>
    (
      [
        ["lessons", entry.byType.lesson],
        ["questions", entry.byType.question],
        ["cards", entry.byType.flashcard],
        ["notes", entry.byType.note],
        ["subjects", entry.byType.subject],
        ["topics", entry.byType.topic],
        ["playlists", entry.byType.playlist],
      ] as const
    )
      .filter(([, count]) => count > 0)
      .map(([key, count]) => t(`tagsUi.${key}`, { count }))
      .join(" · ");

  const typeLabel = (entityType: TaggableEntityType): string =>
    t(
      entityType === "lesson"
        ? "tagsUi.typeLesson"
        : entityType === "question"
          ? "tagsUi.typeQuestion"
          : entityType === "flashcard"
            ? "tagsUi.typeFlashcard"
            : entityType === "note"
              ? "tagsUi.typeNote"
              : entityType === "subject"
                ? "tagsUi.typeSubject"
                : entityType === "topic"
                  ? "tagsUi.typeTopic"
                  : "tagsUi.typePlaylist",
    );
  const chipLabel = (label: string, count: number) => [label, count].join(" · ");

  interface ResolvedItem {
    title: string;
    meta: string;
    onPress: (() => void) | null;
  }
  const resolveItem = (assignment: TagAssignment): ResolvedItem | null => {
    switch (assignment.entityType) {
      case "lesson": {
        const lesson = props.lessons.find((entry) => entry.id === assignment.entityId);
        if (!lesson) return null;
        return {
          title: cleanLessonTitle(lesson.title),
          meta: [subjectName(lesson.subjectId), topicName(lesson.topicId)]
            .filter(Boolean)
            .join(" · "),
          onPress: () => props.onOpenLesson(lesson),
        };
      }
      case "question": {
        const question = practiceItems.questions.find((entry) => entry.id === assignment.entityId);
        if (!question) return null;
        return {
          title: question.title,
          meta: subjectName(question.subjectId) ?? "",
          onPress: () => props.onOpenQuestion(question.id),
        };
      }
      case "flashcard": {
        const card = practiceItems.flashcards.find((entry) => entry.id === assignment.entityId);
        if (!card) return null;
        return {
          title: card.title,
          meta: subjectName(card.subjectId) ?? "",
          onPress: () => props.onOpenFlashcard(card.id),
        };
      }
      case "note": {
        const note = props.notes.find((entry) => entry.id === assignment.entityId);
        if (!note) return null;
        return {
          title: note.title,
          meta: subjectName(note.subjectId) ?? "",
          onPress: () => props.onOpenNote(note.id),
        };
      }
      case "subject": {
        const subject = props.subjects.find((entry) => entry.id === assignment.entityId);
        if (!subject) return null;
        return {
          title: subject.name,
          meta: t("tagsUi.lessons", {
            count: props.lessons.filter((lesson) => lesson.subjectId === subject.id).length,
          }),
          onPress: () => props.onOpenSubject(subject.id),
        };
      }
      case "topic": {
        const topic = props.topics.find((entry) => entry.id === assignment.entityId);
        if (!topic) return null;
        return {
          title: topic.name,
          meta: subjectName(topic.subjectId) ?? "",
          onPress: () => props.onOpenSubject(topic.subjectId),
        };
      }
      case "playlist": {
        const playlist = props.playlists.find((entry) => entry.id === assignment.entityId);
        if (!playlist) return null;
        return {
          title: playlist.name,
          meta: "",
          onPress: () => props.onOpenPlaylist(playlist.id),
        };
      }
    }
  };

  const previewOf = (entry: TagEntry): string | null => {
    for (const assignment of entry.assignments) {
      const resolved = resolveItem(assignment);
      if (resolved) return resolved.title;
    }
    return null;
  };

  /* Actions -------------------------------------------------------- */

  const openCreate = () => {
    setNameDraft("");
    setColorDraft(TAG_COLOR_TOKENS[entries.length % TAG_COLOR_TOKENS.length] ?? "pink");
    setSheet({ kind: "create" });
  };
  const openCreateRef = useRef(openCreate);
  openCreateRef.current = openCreate;

  const openMarking = (tagId: string) => {
    setMarkQuery("");
    setMarkingId(tagId);
  };
  const openMarkingRef = useRef(openMarking);
  openMarkingRef.current = openMarking;

  const submitCreate = async () => {
    const name = nameDraft.trim();
    if (!name || isDuplicateTagName(props.tags, name)) return;
    const id = await props.onCreate(name, colorDraft);
    if (!id) return;
    setSheet(null);
    if (selectedLesson) {
      // Came from Gerenciar to tag this lesson: creating marks it.
      await props.onToggleAssignment(id, "lesson", selectedLesson.id, true);
      return;
    }
    openMarking(id);
  };

  const suggestionName = (id: TagSuggestionId): string =>
    t(
      id === "hard"
        ? "tagsUi.suggestionHard"
        : id === "review"
          ? "tagsUi.suggestionReview"
          : id === "pastExam"
            ? "tagsUi.suggestionPastExam"
            : "tagsUi.suggestionEssay",
    );

  const createFromSuggestion = async (id: TagSuggestionId, colorToken: TagColorToken) => {
    const name = suggestionName(id);
    const existing = entries.find(
      (entry) => entry.tag.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    const tagId = existing ? existing.tag.id : await props.onCreate(name, colorToken);
    if (!tagId) return;
    if (selectedLesson) {
      await props.onToggleAssignment(tagId, "lesson", selectedLesson.id, true);
    }
    openMarking(tagId);
  };

  const confirmDelete = (entry: TagEntry) => {
    Alert.alert(t("tagsUi.deleteTag"), t("tagsUi.deleteConfirm", { name: entry.tag.name }), [
      { text: t("ui.cancel"), style: "cancel" },
      {
        text: t("tagsUi.deleteTag"),
        style: "destructive",
        onPress: () => {
          void props.onDelete(entry.tag).then(() => {
            setSheet(null);
            if (props.detailId === entry.tag.id) props.onDetailChange(null);
            if (markingId === entry.tag.id) setMarkingId(null);
          });
        },
      },
    ]);
  };

  // Android back unwinds marking -> detail/grade one level.
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setMarkingId(null);
      return true;
    },
    { enabled: markingId !== null },
  );

  /* Fixed bar above the island ------------------------------------- */

  const chrome = useMemo<QuestionChrome>(() => {
    if (markingEntry) {
      return {
        pathname: "/study",
        hideHeader: false,
        footer: {
          label: t("tagsUi.viewTag"),
          actionLabel: t("tagsUi.viewTag"),
          actionIcon: "chevron-right",
          summaryTitle: t("tagsUi.markedCount", { count: markingEntry.total }),
          summarySubtitle: t("tagsUi.markSubtitle"),
          busy: false,
          disabled: false,
          testID: "tags-marking-bar",
          onPress: () => {
            props.onDetailChange(markingEntry.tag.id);
            setMarkingId(null);
          },
        },
      };
    }
    if (detailEntry) {
      return {
        pathname: "/study",
        hideHeader: false,
        footer: {
          label: t("tagsUi.tagItems"),
          actionLabel: t("tagsUi.tagItems"),
          actionIcon: "tag-plus-outline",
          summaryTitle: t("tagsUi.items", { count: detailEntry.total }),
          summarySubtitle: breakdown(detailEntry) || detailEntry.tag.name,
          busy: false,
          disabled: false,
          testID: "tags-detail-bar",
          onPress: () => openMarkingRef.current(detailEntry.tag.id),
        },
      };
    }
    return {
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: t("tagsUi.newTag"),
        actionLabel: t("tagsUi.newTag"),
        actionIcon: "plus",
        summaryTitle: t("tagsUi.barTitle", { count: entries.length }),
        summarySubtitle:
          entries.length === 0 ? t("tagsUi.barSubtitleEmpty") : t("tagsUi.barSubtitle"),
        busy: false,
        disabled: false,
        testID: "tags-new-bar",
        onPress: () => openCreateRef.current(),
      },
    };
    // breakdown reads props through resolveItem-free counts only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markingEntry, detailEntry, entries.length, t]);
  useOwnedQuestionChrome(chrome);

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };

  /* Grade / empty ---------------------------------------------------- */

  const renderTile = (entry: TagEntry, index: number) => {
    const area = entryArea(entry, index);
    const vivid = hero?.tag.id === entry.tag.id;
    const preview = previewOf(entry);
    return (
      <TagTile
        key={entry.tag.id}
        entry={entry}
        area={area}
        vivid={vivid}
        breakdown={breakdown(entry)}
        preview={preview}
        onOpen={() => {
          setTypeFilter(null);
          props.onDetailChange(entry.tag.id);
        }}
        onMenu={() => setSheet({ kind: "menu", tagId: entry.tag.id })}
      />
    );
  };

  const selectedLessonBanner = selectedLesson ? (
    <Card>
      <View style={{ gap: theme.spacing.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.body,
                fontWeight: "800",
              }}
            >
              {t("tagsUi.selectedLessonTitle")}
            </Text>
            <Text
              numberOfLines={2}
              style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.label }}
            >
              {cleanLessonTitle(selectedLesson.title)}
            </Text>
            <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}>
              {t("tagsUi.selectedLessonHint")}
            </Text>
          </View>
          <Pressable
            testID={CLEAR_LESSON_TEST_ID}
            onPress={props.onClearSelectedLesson}
            accessibilityRole="button"
            accessibilityLabel={t("ui.close")}
            style={{
              width: 48,
              height: 48,
              borderRadius: theme.shape.full,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="close" size={24} color={theme.colors.onSurfaceMuted} />
          </Pressable>
        </View>
        {entries.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
            {entries.map((entry) => {
              const marked = entry.assignments.some(
                (assignment) =>
                  assignment.entityType === "lesson" && assignment.entityId === selectedLesson.id,
              );
              return (
                <Chip
                  key={entry.tag.id}
                  label={entry.tag.name}
                  icon="tag-outline"
                  tone="primary"
                  selected={marked}
                  accessibilityLabel={[
                    entry.tag.name,
                    marked ? t("tagsUi.lessonTagged") : t("tagsUi.lessonNotTagged"),
                  ].join(". ")}
                  onPress={() =>
                    void props.onToggleAssignment(
                      entry.tag.id,
                      "lesson",
                      selectedLesson.id,
                      !marked,
                    )
                  }
                />
              );
            })}
          </View>
        ) : null}
      </View>
    </Card>
  ) : null;

  const grade = (
    <View style={{ gap: 22 }}>
      {selectedLessonBanner}
      {entries.length === 0 ? (
        <>
          <HeroCard
            area={theme.areas.study}
            icon="tag-multiple-outline"
            title={t("tagsUi.emptyHeroTitle")}
            subtitle={t("tagsUi.emptyHeroBody")}
            ctaLabel={t("tagsUi.emptyHeroCta")}
            onPress={() => void createFromSuggestion("hard", "pink")}
            testID={HERO_TEST_ID}
          />
          <View style={{ gap: theme.spacing.md }}>
            <Text style={sectionLabel}>{t("tagsUi.suggestionsTitle")}</Text>
            {gradeRows(TAG_SUGGESTIONS).map((row) => (
              <CardRow key={row.map((suggestion) => suggestion.id).join("-")}>
                {row.map((suggestion) => (
                  <SuggestionTile
                    key={suggestion.id}
                    suggestionId={suggestion.id}
                    area={areaFor(suggestion.colorToken)}
                    title={suggestionName(suggestion.id)}
                    subtitle={t("tagsUi.suggestionSub")}
                    busy={props.busy}
                    onPress={() => void createFromSuggestion(suggestion.id, suggestion.colorToken)}
                  />
                ))}
                {row.length === 1 ? <View style={{ flex: 1, minWidth: 0 }} /> : null}
              </CardRow>
            ))}
            <Text
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.label,
                lineHeight: typography.label * typography.lineHeightMultiplier,
              }}
            >
              {t("tagsUi.nothingAuto")}
            </Text>
          </View>
        </>
      ) : (
        <>
          {hero ? (
            <HeroCard
              area={entryArea(hero, 0)}
              icon="tag-outline"
              eyebrow={t("tagsUi.heroEyebrow", { name: hero.tag.name })}
              title={
                hero.questionCount > 0
                  ? t("tagsUi.heroPractice", { count: hero.questionCount })
                  : t("tagsUi.heroViewTitle", { name: hero.tag.name })
              }
              subtitle={
                hero.questionCount > 0
                  ? t("tagsUi.heroPracticeSub", { name: hero.tag.name })
                  : breakdown(hero)
              }
              ctaLabel={
                hero.questionCount > 0
                  ? t("tagsUi.heroPractice", { count: hero.questionCount })
                  : t("tagsUi.viewTag")
              }
              secondaryCtaLabel={hero.questionCount > 0 ? t("tagsUi.viewTag") : undefined}
              onSecondaryPress={
                hero.questionCount > 0
                  ? () => {
                      setTypeFilter(null);
                      props.onDetailChange(hero.tag.id);
                    }
                  : undefined
              }
              onPress={() =>
                hero.questionCount > 0
                  ? props.onPracticeTag(hero.tag)
                  : props.onDetailChange(hero.tag.id)
              }
              testID={HERO_TEST_ID}
            />
          ) : (
            <HeroCard
              area={theme.areas.study}
              icon="tag-plus-outline"
              title={t("tagsUi.emptyHeroTitle")}
              subtitle={t("tagsUi.emptyHeroBody")}
              ctaLabel={t("tagsUi.tagItems")}
              onPress={() => entries[0] && openMarking(entries[0].tag.id)}
              testID={HERO_TEST_ID}
            />
          )}
          {gradedEntries.length > 0 ? (
            <View style={{ gap: theme.spacing.md }}>
              <Text style={sectionLabel}>{t("tagsUi.yourTags")}</Text>
              {gradeRows(gradedEntries).map((row, rowIndex) => (
                <CardRow key={row.map((entry) => entry.tag.id).join("-")}>
                  {row.map((entry, columnIndex) => renderTile(entry, rowIndex * 2 + columnIndex))}
                  {row.length === 1 ? <View style={{ flex: 1, minWidth: 0 }} /> : null}
                </CardRow>
              ))}
            </View>
          ) : null}
          {emptyEntries.length > 0 ? (
            <View style={{ gap: theme.spacing.sm }}>
              {emptyEntries.map((entry) => (
                <Pressable
                  key={entry.tag.id}
                  testID={emptyRowTestId(entry.tag.id)}
                  onPress={() => openMarking(entry.tag.id)}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    entry.tag.name,
                    t("tagsUi.items", { count: 0 }),
                    t("tagsUi.emptyTagHint"),
                  ].join(". ")}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: theme.spacing.sm,
                    minHeight: 56,
                    paddingHorizontal: theme.spacing.md,
                    paddingVertical: theme.spacing.sm,
                    borderRadius: theme.shape.card,
                    borderCurve: theme.effects.cornerCurve,
                    backgroundColor: theme.colors.surfaceContainerLow,
                    borderWidth: theme.effects.cardBorderWidth,
                    borderColor: theme.effects.translucent
                      ? theme.colors.glassBorder
                      : theme.colors.outlineVariant,
                  }}
                >
                  <Icon name="tag-outline" size={22} color={theme.colors.onSurfaceMuted} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.onSurface,
                        fontSize: typography.body,
                        fontWeight: "700",
                      }}
                    >
                      {entry.tag.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.onSurfaceMuted,
                        fontSize: typography.caption + 1,
                      }}
                    >
                      {[t("tagsUi.items", { count: 0 }), t("tagsUi.emptyTagHint")].join(" · ")}
                    </Text>
                  </View>
                  <Pressable
                    testID={menuTestId(entry.tag.id)}
                    onPress={() => setSheet({ kind: "menu", tagId: entry.tag.id })}
                    accessibilityRole="button"
                    accessibilityLabel={t("tagsUi.menuFor", { name: entry.tag.name })}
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
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );

  /* Detail ----------------------------------------------------------- */

  const renderDetailRow = (assignment: TagAssignment) => {
    const resolved = resolveItem(assignment);
    const title = resolved?.title ?? t("tagsUi.unavailable");
    const meta = resolved?.meta || (resolved ? "" : t("tagsUi.unavailableMeta"));
    return (
      <View
        key={assignment.id}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          minHeight: 64,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.shape.card,
          borderCurve: theme.effects.cornerCurve,
          backgroundColor: theme.colors.surfaceContainerLow,
          borderWidth: theme.effects.cardBorderWidth,
          borderColor: theme.effects.translucent
            ? theme.colors.glassBorder
            : theme.colors.outlineVariant,
        }}
      >
        <Icon
          name={TYPE_ICONS[assignment.entityType]}
          size={22}
          color={theme.colors.onSurfaceMuted}
        />
        <Pressable
          testID={itemTestId(assignment.id)}
          disabled={!resolved?.onPress}
          onPress={() => resolved?.onPress?.()}
          accessibilityRole="button"
          accessibilityLabel={[title, meta || null].filter(Boolean).join(". ")}
          accessibilityState={{ disabled: !resolved?.onPress }}
          style={{ flex: 1, minWidth: 0, minHeight: 48, justifyContent: "center", gap: 2 }}
        >
          <Text
            numberOfLines={2}
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.body,
              lineHeight: typography.body * typography.lineHeightMultiplier,
              fontWeight: "700",
            }}
          >
            {title}
          </Text>
          {meta ? (
            <Text
              numberOfLines={1}
              style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.caption + 1 }}
            >
              {meta}
            </Text>
          ) : null}
        </Pressable>
        <Pressable
          testID={removeTestId(assignment.id)}
          disabled={props.busy}
          onPress={() =>
            void props.onToggleAssignment(
              assignment.tagId,
              assignment.entityType,
              assignment.entityId,
              false,
            )
          }
          accessibilityRole="button"
          accessibilityLabel={[t("tagsUi.removeItem"), title].join(". ")}
          style={{
            width: 48,
            height: 48,
            borderRadius: theme.shape.full,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="close" size={22} color={theme.colors.onSurfaceMuted} />
        </Pressable>
      </View>
    );
  };

  const detail = detailEntry ? (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 2 }}>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.label,
            fontWeight: "600",
          }}
        >
          {[t("tagsUi.items", { count: detailEntry.total }), breakdown(detailEntry) || null]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
      {detailEntry.questionCount > 0 ? (
        <AppButton
          label={t("tagsUi.detailPractice", { count: detailEntry.questionCount })}
          variant="primary"
          icon="play"
          glass="prominent"
          testID={DETAIL_PRACTICE_TEST_ID}
          onPress={() => props.onPracticeTag(detailEntry.tag)}
        />
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: theme.spacing.sm, paddingRight: theme.spacing.sm }}
          style={{ flex: 1, minWidth: 0 }}
        >
          <Chip
            label={chipLabel(t("tagsUi.typeAll"), detailEntry.total)}
            tone="primary"
            selected={typeFilter === null}
            onPress={() => setTypeFilter(null)}
          />
          {groupAssignments(detailEntry).map((group) => (
            <Chip
              key={group.entityType}
              label={chipLabel(typeLabel(group.entityType), group.assignments.length)}
              icon={TYPE_ICONS[group.entityType]}
              tone="primary"
              selected={typeFilter === group.entityType}
              onPress={() =>
                setTypeFilter(typeFilter === group.entityType ? null : group.entityType)
              }
            />
          ))}
        </ScrollView>
        <Pressable
          testID={DETAIL_MENU_TEST_ID}
          onPress={() => setSheet({ kind: "menu", tagId: detailEntry.tag.id })}
          accessibilityRole="button"
          accessibilityLabel={t("tagsUi.menuFor", { name: detailEntry.tag.name })}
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
            icon="tag-plus-outline"
            title={t("tagsUi.detailEmptyTitle")}
            body={t("tagsUi.detailEmptyBody")}
            actionLabel={t("tagsUi.tagItems")}
            onAction={() => openMarking(detailEntry.tag.id)}
          />
        </Card>
      ) : (
        groupAssignments(detailEntry)
          .filter((group) => typeFilter === null || group.entityType === typeFilter)
          .map((group) => (
            <View key={group.entityType} style={{ gap: theme.spacing.sm }}>
              <Text style={sectionLabel}>{typeLabel(group.entityType)}</Text>
              {group.assignments.map(renderDetailRow)}
            </View>
          ))
      )}
    </View>
  ) : null;

  /* Marking ---------------------------------------------------------- */

  const markableItems = useMemo<MarkableItem[]>(
    () => [
      ...props.lessons.map((lesson) => ({
        entityType: "lesson" as const,
        entityId: lesson.id,
        title: cleanLessonTitle(lesson.title),
        meta: [subjectName(lesson.subjectId), topicName(lesson.topicId)]
          .filter(Boolean)
          .join(" · "),
      })),
      ...practiceItems.questions.map((question) => ({
        entityType: "question" as const,
        entityId: question.id,
        title: question.title,
        meta: subjectName(question.subjectId) ?? "",
      })),
      ...practiceItems.flashcards.map((card) => ({
        entityType: "flashcard" as const,
        entityId: card.id,
        title: card.title,
        meta: subjectName(card.subjectId) ?? "",
      })),
    ],
    // subjectName/topicName read props arrays directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.lessons, props.subjects, props.topics, practiceItems],
  );

  const marking = markingEntry ? (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 2 }}>
        <Text
          accessibilityRole="header"
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.heading,
            fontWeight: "800",
          }}
        >
          {t("tagsUi.markTitle", { name: markingEntry.tag.name })}
        </Text>
        <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.label }}>
          {[t("tagsUi.markSubtitle"), t("tagsUi.markedCount", { count: markingEntry.total })].join(
            " · ",
          )}
        </Text>
      </View>
      <TextField
        label={t("tagsUi.searchLabel")}
        icon="magnify"
        value={markQuery}
        onChangeText={setMarkQuery}
        placeholder={t("tagsUi.searchPlaceholder")}
        returnKeyType="search"
      />
      {markableItems.length === 0 ? (
        <Card>
          <EmptyState
            icon="tag-plus-outline"
            title={t("tagsUi.noItemsTitle")}
            body={t("tagsUi.noItemsBody")}
          />
        </Card>
      ) : (
        (["lesson", "question", "flashcard"] as const).map((entityType) => {
          const groupItems = searchMarkableItems(
            markableItems.filter((item) => item.entityType === entityType),
            markQuery,
          );
          if (groupItems.length === 0) return null;
          return (
            <View key={entityType} style={{ gap: theme.spacing.sm }}>
              <Text style={sectionLabel}>{typeLabel(entityType)}</Text>
              {groupItems.map((item) => {
                const marked = markingEntry.assignments.some(
                  (assignment) =>
                    assignment.entityType === item.entityType &&
                    assignment.entityId === item.entityId,
                );
                return (
                  <Pressable
                    key={markKey(item.entityType, item.entityId)}
                    testID={markRowTestId(item.entityType, item.entityId)}
                    disabled={props.busy}
                    onPress={() =>
                      void props.onToggleAssignment(
                        markingEntry.tag.id,
                        item.entityType,
                        item.entityId,
                        !marked,
                      )
                    }
                    accessibilityRole="button"
                    accessibilityState={{ selected: marked, disabled: props.busy }}
                    accessibilityLabel={[
                      item.title,
                      item.meta || null,
                      marked ? t("tagsUi.lessonTagged") : t("tagsUi.tagItems"),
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
                      backgroundColor: marked
                        ? theme.colors.primaryContainer
                        : theme.colors.surfaceContainerLow,
                      borderWidth: theme.effects.cardBorderWidth,
                      borderColor: theme.effects.translucent
                        ? theme.colors.glassBorder
                        : theme.colors.outlineVariant,
                    }}
                  >
                    <Icon
                      name={marked ? "check-circle" : "circle-outline"}
                      size={24}
                      color={marked ? theme.colors.primary : theme.colors.onSurfaceMuted}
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
                        {item.title}
                      </Text>
                      {item.meta ? (
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.onSurfaceMuted,
                            fontSize: typography.caption + 1,
                          }}
                        >
                          {item.meta}
                        </Text>
                      ) : null}
                    </View>
                    <Icon
                      name={TYPE_ICONS[item.entityType]}
                      size={20}
                      color={theme.colors.onSurfaceMuted}
                    />
                  </Pressable>
                );
              })}
            </View>
          );
        })
      )}
      {markableItems.length > 0 && searchMarkableItems(markableItems, markQuery).length === 0 ? (
        <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.body }}>
          {t("tagsUi.markEmpty")}
        </Text>
      ) : null}
    </View>
  ) : null;

  /* Drawers ---------------------------------------------------------- */

  const sheetEntry =
    sheet && sheet.kind !== "create"
      ? (entries.find((entry) => entry.tag.id === sheet.tagId) ?? null)
      : null;

  const colorPicker = (
    <View style={{ gap: theme.spacing.sm }}>
      <Text style={sectionLabel}>{t("tagsUi.colorLabel")}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
        {TAG_COLOR_TOKENS.map((token) => {
          const area = areaFor(token);
          const selected = colorDraft === token;
          return (
            <Pressable
              key={token}
              testID={colorTestId(token)}
              onPress={() => setColorDraft(token)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={t(COLOR_LABEL_KEYS[token])}
              style={{
                width: 52,
                height: 52,
                borderRadius: theme.shape.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: area.container,
                borderWidth: selected ? 3 : theme.effects.cardBorderWidth,
                borderColor: selected ? theme.colors.primary : area.glassBorder,
              }}
            >
              {selected ? <Icon name="check" size={24} color={area.onContainer} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const nameField = (excludeId?: string) => {
    const duplicate = isDuplicateTagName(props.tags, nameDraft, excludeId);
    return {
      duplicate,
      field: (
        <TextField
          label={t("tagsUi.nameLabel")}
          icon="tag-outline"
          value={nameDraft}
          onChangeText={setNameDraft}
          placeholder={t("tagsUi.namePlaceholder")}
          error={duplicate ? t("tagsUi.duplicateName") : undefined}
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
            <DrawerTitle title={t("tagsUi.createTitle")} />
            {field}
            {colorPicker}
            <AppButton
              label={t("tagsUi.create")}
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
    const { tag } = sheetEntry;
    if (sheet.kind === "menu") {
      return (
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <DrawerTitle
              title={tag.name}
              subtitle={[
                t("tagsUi.items", { count: sheetEntry.total }),
                breakdown(sheetEntry) || null,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
            <AppButton
              label={t("tagsUi.tagItems")}
              variant="tonal"
              icon="tag-plus-outline"
              testID={MENU_MARK_TEST_ID}
              onPress={() => {
                setSheet(null);
                openMarking(tag.id);
              }}
            />
            <AppButton
              label={t("study.rename")}
              variant="tonal"
              icon="pencil-outline"
              testID={MENU_RENAME_TEST_ID}
              onPress={() => {
                setNameDraft(tag.name);
                setColorDraft(tagColorToken(tag, 0));
                setSheet({ kind: "rename", tagId: tag.id });
              }}
            />
            <AppButton
              label={t("tagsUi.deleteTag")}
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
    const { duplicate, field } = nameField(tag.id);
    return (
      <ScrollView nestedScrollEnabled>
        <View style={{ gap: 14, paddingBottom: 8 }}>
          <DrawerTitle title={t("tagsUi.renameTitle")} subtitle={tag.name} />
          {field}
          {colorPicker}
          <AppButton
            label={t("ui.save")}
            variant="primary"
            icon="check"
            glass="prominent"
            busy={props.busy}
            disabled={!nameDraft.trim() || duplicate}
            testID={RENAME_SUBMIT_TEST_ID}
            onPress={() =>
              void props.onRename(tag, nameDraft.trim(), colorDraft).then(() => setSheet(null))
            }
          />
        </View>
      </ScrollView>
    );
  })();

  return (
    <View style={{ gap: 22 }}>
      {markingEntry ? marking : detailEntry ? detail : grade}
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

function TagTile({
  entry,
  area,
  vivid,
  breakdown,
  preview,
  onOpen,
  onMenu,
}: {
  entry: TagEntry;
  area: AreaTokens;
  vivid: boolean;
  breakdown: string;
  preview: string | null;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const itemsLabel = t("tagsUi.items", { count: entry.total });
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0, minHeight: 164 }, press.style]}>
      <GradientSurface
        area={area}
        decorativeIcon="tag-outline"
        vivid={vivid}
        emphasis={vivid ? undefined : "supporting"}
        style={{ flex: 1 }}
      >
        <View style={{ flex: 1, flexDirection: "row" }}>
          <Pressable
            {...press.handlers}
            testID={tileTestId(entry.tag.id)}
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={[
              t("tagsUi.openTag", { name: entry.tag.name }),
              itemsLabel,
              breakdown || null,
              preview,
            ]
              .filter(Boolean)
              .join(". ")}
            style={{ flex: 1, minWidth: 0, padding: 16, justifyContent: "space-between", gap: 12 }}
          >
            <GlassIconTile area={area} icon="tag-outline" />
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
                {entry.tag.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  color: area.onContainer,
                  fontSize: typography.heading,
                  fontWeight: "800",
                }}
              >
                {entry.total}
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
                {[breakdown || itemsLabel, preview].filter(Boolean).join(" · ")}
              </Text>
            </View>
          </Pressable>
          <View style={{ paddingTop: 4, paddingRight: 4 }}>
            <Pressable
              testID={menuTestId(entry.tag.id)}
              onPress={onMenu}
              accessibilityRole="button"
              accessibilityLabel={t("tagsUi.menuFor", { name: entry.tag.name })}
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
  suggestionId,
  area,
  title,
  subtitle,
  busy,
  onPress,
}: {
  suggestionId: TagSuggestionId;
  area: AreaTokens;
  title: string;
  subtitle: string;
  busy: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Pressable
      {...press.handlers}
      testID={suggestionTestId(suggestionId)}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle].join(". ")}
      accessibilityState={{ disabled: busy }}
      style={{ flex: 1, minWidth: 0, minHeight: 148 }}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        <GradientSurface
          area={area}
          decorativeIcon={SUGGESTION_ICONS[suggestionId]}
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
            <GlassIconTile area={area} icon={SUGGESTION_ICONS[suggestionId]} />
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
                {subtitle}
              </Text>
            </View>
          </View>
        </GradientSurface>
      </Animated.View>
    </Pressable>
  );
}
