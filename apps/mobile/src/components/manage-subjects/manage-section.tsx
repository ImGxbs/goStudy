/**
 * Gerenciar matérias — sketch A+ (Gabriel improved A, approved
 * A+ and said "Implementa", 2026-12-29): quiet hero ("Nada pra
 * montar aqui"), Todas/Favoritas chips, 2xN grade where only
 * favorites are vivid and the rest tonal (favoriting lights the
 * card; the star is the only favorite mark), star and "⋯" as
 * 48dp targets, tap opens the subject, "⋯" opens the GlassSheet
 * adjust drawer (favorite switch, rename, category, Abrir
 * matéria, archive/restore as the safe card, delete separated
 * with the ready-made-content warning), quiet Arquivadas entry
 * with restore (archiving used to be one-way), create in a
 * drawer from the fixed bar above the island. The 0.1 manual
 * workshop (categories/topics/lessons forms always open,
 * "Selecionar matéria", FAB + Adicionar duplicated) left the
 * surface; manual topic/lesson work survives quiet behind
 * "Tópicos e aulas · manual" in the adjust drawer, since the
 * subject page has no manual creation. Island untouched, glass
 * only on the floating bar/drawers, no floating gear.
 */
import { useMemo, useRef, useState } from "react";
import { Alert, Animated, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Category, Lesson, LessonKind, Subject, Topic } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import type { CatalogTrack } from "../../catalog/catalog-data";
import { profileModuleIcon } from "../../knowledge-web/knowledge-icons";
import { usePressMotion } from "../../motion";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { GradientSurface } from "../gradient-surface";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { IconButton } from "../icon-button";
import { ListRow, NavGroup } from "../list-row";
import { Segmented } from "../segmented";
import { SubjectBadge } from "../subject-badge";
import { TextField } from "../text-field";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { gradeRows } from "../catalog/catalog-home-logic";
import {
  flattenSubjectTopics,
  manageCounts,
  manageEntries,
  type ManageEntry,
  type ManageFilter,
} from "./manage-logic";

export interface ManageLessonInput {
  title: string;
  url: string;
  kind: LessonKind;
  subjectId: string;
  topicId: string | null;
  description: string;
}

export interface ManageSectionProps {
  /** Active subjects in goal order. */
  subjects: Subject[];
  archivedSubjects: Subject[];
  categories: Category[];
  topics: Topic[];
  lessons: Lesson[];
  track: CatalogTrack | null;
  goalName: string | null;
  busy: boolean;
  onOpenSubject: (subjectId: string) => void;
  onViewSubjects: () => void;
  onToggleFavorite: (subject: Subject) => Promise<void>;
  onRename: (subject: Subject, name: string) => Promise<void>;
  onSetCategory: (subject: Subject, categoryId: string | null) => Promise<void>;
  onCreateCategory: (name: string) => Promise<string>;
  onDeleteCategory: (category: Category) => Promise<void>;
  onCreateSubject: (name: string, categoryId: string | null) => Promise<void>;
  onArchive: (subject: Subject) => Promise<void>;
  onRestore: (subject: Subject) => Promise<void>;
  onDeleteSubject: (subject: Subject) => Promise<void>;
  onCreateTopic: (subjectId: string, parentTopicId: string | null, name: string) => Promise<void>;
  onDeleteTopic: (topic: Topic) => Promise<void>;
  onDiscoverTopic: (subject: Subject, topic: Topic) => void;
  onCreateLesson: (input: ManageLessonInput) => Promise<void>;
  onOpenLesson: (lesson: Lesson) => void;
  onToggleLessonFavorite: (lesson: Lesson) => Promise<void>;
  onToggleLessonCompleted: (lesson: Lesson) => Promise<void>;
  onDeleteLesson: (lesson: Lesson) => Promise<void>;
  onTagLesson: (lesson: Lesson) => void;
  onAddLessonToPlaylist: ((lesson: Lesson) => Promise<void>) | null;
}

const KINDS: LessonKind[] = ["video", "article", "document", "link", "other"];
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

const RESTORE_ICON: IconName = "archive-arrow-up-outline";
const FILTER_ALL: ManageFilter = "all";
const FILTER_FAVORITES: ManageFilter = "favorites";
const VIEW_SUBJECTS_TEST_ID = "manage-view-subjects";
const ARCHIVED_ROW_TEST_ID = "manage-archived-row";
const CREATE_BUTTON_TEST_ID = "manage-create-button";
const ADJUST_FAVORITE_TEST_ID = "manage-adjust-favorite";
const ADJUST_RENAME_TEST_ID = "manage-adjust-rename";
const ADJUST_CATEGORY_TEST_ID = "manage-adjust-category";
const ADJUST_MANUAL_TEST_ID = "manage-adjust-manual";
const ADJUST_OPEN_TEST_ID = "manage-adjust-open";
const ADJUST_ARCHIVE_TEST_ID = "manage-adjust-archive";
const ADJUST_RESTORE_TEST_ID = "manage-adjust-restore";
const ADJUST_DELETE_TEST_ID = "manage-adjust-delete";
const tileTestId = (id: string) => `manage-tile-${id}`;
const archivedTestId = (id: string) => `manage-archived-${id}`;
const restoreTestId = (id: string) => `manage-restore-${id}`;
const starTestId = (id: string) => `manage-star-${id}`;
const adjustTestId = (id: string) => `manage-adjust-${id}`;

function useMetaLabel() {
  const { t } = useTranslation();
  return (moduleCount: number, lessonCount: number) =>
    `${t("declutter.manageModules", { count: moduleCount })} · ${t("declutter.manageLessons", { count: lessonCount })}`;
}

function SubjectTile({
  entry,
  area,
  track,
  busy,
  onOpen,
  onToggleFavorite,
  onAdjust,
}: {
  entry: ManageEntry;
  area: AreaTokens;
  track: CatalogTrack | null;
  busy: boolean;
  onOpen: () => void;
  onToggleFavorite: () => void;
  onAdjust: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  const metaLabel = useMetaLabel();
  const { subject } = entry;
  const vivid = subject.isFavorite;
  const titleColor = vivid ? area.onContainer : theme.colors.onSurface;
  const metaColor = vivid ? area.onContainerMuted : theme.colors.onSurfaceMuted;
  const meta = metaLabel(entry.moduleCount, entry.lessonCount);
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0, minHeight: 148 }, press.style]}>
      <GradientSurface
        area={area}
        decorativeIcon="bookshelf"
        vivid={vivid}
        emphasis={vivid ? undefined : "supporting"}
        style={{ flex: 1 }}
      >
        <View style={{ flex: 1, flexDirection: "row" }}>
          <Pressable
            {...press.handlers}
            testID={tileTestId(subject.id)}
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={[
              t("declutter.manageOpenSubject", { name: subject.name }),
              meta,
              vivid ? t("ui.favorite") : null,
            ]
              .filter(Boolean)
              .join(". ")}
            style={{ flex: 1, minWidth: 0, padding: 16, justifyContent: "space-between", gap: 12 }}
          >
            <SubjectBadge
              subjectName={subject.name}
              storedIcon={subject.icon}
              track={track}
              size={44}
            />
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={2}
                style={{
                  color: titleColor,
                  fontSize: typography.label + 4,
                  lineHeight: (typography.label + 4) * 1.2,
                  fontWeight: "800",
                }}
              >
                {subject.name}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  color: metaColor,
                  fontSize: typography.caption + 1,
                  lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                  fontWeight: "500",
                }}
              >
                {meta}
              </Text>
            </View>
          </Pressable>
          <View style={{ paddingTop: 4, paddingRight: 4 }}>
            <Pressable
              testID={starTestId(subject.id)}
              onPress={onToggleFavorite}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={[
                t(vivid ? "study.unfavorite" : "study.favorite"),
                subject.name,
              ].join(". ")}
              accessibilityState={{ selected: vivid, disabled: busy }}
              style={{
                width: 48,
                height: 48,
                borderRadius: theme.shape.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: vivid ? area.glassSurface : "transparent",
              }}
            >
              <Icon
                name={vivid ? "star" : "star-outline"}
                size={24}
                color={vivid ? area.onContainer : theme.colors.onSurfaceMuted}
              />
            </Pressable>
            <Pressable
              testID={adjustTestId(subject.id)}
              onPress={onAdjust}
              accessibilityRole="button"
              accessibilityLabel={t("declutter.manageAdjustSubject", { name: subject.name })}
              style={{
                width: 48,
                height: 48,
                borderRadius: theme.shape.full,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="dots-horizontal" size={24} color={metaColor} />
            </Pressable>
          </View>
        </View>
      </GradientSurface>
    </Animated.View>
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

/** Category picker shared by adjust/create drawers. */
function CategoryPicker({
  categories,
  selectedId,
  busy,
  onSelect,
  onCreateCategory,
  onDeleteCategory,
}: {
  categories: Category[];
  selectedId: string | null;
  busy: boolean;
  onSelect: (categoryId: string | null) => void;
  onCreateCategory: (name: string) => Promise<string>;
  onDeleteCategory?: ((category: Category) => Promise<void>) | undefined;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [newName, setNewName] = useState("");
  const confirmDelete = (category: Category) => {
    Alert.alert(t("ui.delete"), category.name, [
      { text: t("ui.cancel"), style: "cancel" },
      {
        text: t("ui.delete"),
        style: "destructive",
        onPress: () => void onDeleteCategory?.(category),
      },
    ]);
  };
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
        <Chip
          label={t("study.noCategory")}
          icon="folder-outline"
          selected={selectedId === null}
          onPress={() => onSelect(null)}
        />
        {categories.map((category) => (
          <View key={category.id} style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            <Chip
              label={category.name}
              icon="folder-outline"
              selected={selectedId === category.id}
              onPress={() => onSelect(category.id)}
            />
            {onDeleteCategory ? (
              <IconButton
                icon="trash-can-outline"
                label={[t("ui.delete"), category.name].join(". ")}
                busy={busy}
                onPress={() => confirmDelete(category)}
              />
            ) : null}
          </View>
        ))}
      </View>
      <TextField
        label={t("study.categoryPlaceholder")}
        helper={t("ui.optional")}
        icon="folder-plus-outline"
        value={newName}
        onChangeText={setNewName}
        placeholder={t("study.categoryPlaceholder")}
      />
      <AppButton
        label={t("study.addCategory")}
        variant="tonal"
        icon="plus"
        busy={busy}
        disabled={!newName.trim()}
        onPress={async () => {
          if (!newName.trim()) return;
          const id = await onCreateCategory(newName);
          setNewName("");
          onSelect(id);
        }}
      />
    </View>
  );
}

function AdjustDrawer({
  entry,
  categories,
  busy,
  onClose,
  onOpenSubject,
  onToggleFavorite,
  onRename,
  onSetCategory,
  onCreateCategory,
  onDeleteCategory,
  onArchive,
  onRestore,
  onDeleteSubject,
  onManual,
}: {
  entry: ManageEntry;
  categories: Category[];
  busy: boolean;
  onClose: () => void;
  onOpenSubject: () => void;
  onToggleFavorite: () => Promise<void>;
  onRename: (name: string) => Promise<void>;
  onSetCategory: (categoryId: string | null) => Promise<void>;
  onCreateCategory: (name: string) => Promise<string>;
  onDeleteCategory: (category: Category) => Promise<void>;
  onArchive: () => Promise<void>;
  onRestore: () => Promise<void>;
  onDeleteSubject: () => Promise<void>;
  onManual: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const metaLabel = useMetaLabel();
  const { subject } = entry;
  const archived = subject.archivedAt !== null;
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState(subject.name);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const categoryName =
    categories.find((category) => category.id === subject.categoryId)?.name ??
    t("study.noCategory");
  const meta = [
    metaLabel(entry.moduleCount, entry.lessonCount),
    entry.fromGoal ? t("declutter.manageFromGoal") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const confirmDelete = () => {
    Alert.alert(
      t("declutter.manageDeleteSubject"),
      `${subject.name}\n\n${t(
        entry.fromGoal ? "declutter.manageDeleteWarningGoal" : "declutter.manageDeleteWarning",
      )}`,
      [
        { text: t("ui.cancel"), style: "cancel" },
        {
          text: t("declutter.manageDeleteConfirm"),
          style: "destructive",
          onPress: () => {
            void onDeleteSubject().then(onClose);
          },
        },
      ],
    );
  };

  return (
    <ScrollView nestedScrollEnabled>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <DrawerTitle title={subject.name} subtitle={meta} />
        <NavGroup>
          <ListRow
            label={t("declutter.manageFavoriteToggle")}
            subtitle={t("declutter.manageFavoriteHint")}
            icon={subject.isFavorite ? "star" : "star-outline"}
            toggle
            selected={subject.isFavorite}
            value={t(subject.isFavorite ? "settings.motionOn" : "settings.motionOff")}
            testID={ADJUST_FAVORITE_TEST_ID}
            onPress={() => void onToggleFavorite()}
          />
          <ListRow
            label={t("study.rename")}
            subtitle={t("declutter.manageRenameHint")}
            value={subject.name}
            icon="pencil"
            expanded={renameOpen}
            testID={ADJUST_RENAME_TEST_ID}
            onPress={() => setRenameOpen(!renameOpen)}
          />
          <ListRow
            label={t("declutter.manageCategory")}
            subtitle={t("declutter.manageCategoryHint")}
            value={categoryName}
            icon="folder-outline"
            expanded={categoryOpen}
            testID={ADJUST_CATEGORY_TEST_ID}
            onPress={() => setCategoryOpen(!categoryOpen)}
          />
          <ListRow
            label={t("declutter.manageManualRow")}
            subtitle={t("declutter.manageManualRowSubtitle")}
            icon="file-tree"
            testID={ADJUST_MANUAL_TEST_ID}
            onPress={onManual}
          />
        </NavGroup>
        {renameOpen ? (
          <View style={{ gap: theme.spacing.sm }}>
            <TextField
              label={t("study.rename")}
              helper={t("ui.required")}
              icon="pencil"
              value={renameValue}
              onChangeText={setRenameValue}
              placeholder={subject.name}
            />
            <AppButton
              label={t("study.rename")}
              variant="tonal"
              icon="check"
              busy={busy}
              disabled={!renameValue.trim() || renameValue.trim() === subject.name}
              onPress={async () => {
                await onRename(renameValue);
                setRenameOpen(false);
              }}
            />
          </View>
        ) : null}
        {categoryOpen ? (
          <CategoryPicker
            categories={categories}
            selectedId={subject.categoryId}
            busy={busy}
            onSelect={(categoryId) => void onSetCategory(categoryId)}
            onCreateCategory={onCreateCategory}
            onDeleteCategory={onDeleteCategory}
          />
        ) : null}
        {!archived ? (
          <AppButton
            label={t("declutter.manageOpenSubjectButton")}
            variant="primary"
            icon="book-open"
            testID={ADJUST_OPEN_TEST_ID}
            onPress={() => {
              onClose();
              onOpenSubject();
            }}
          />
        ) : null}
        <Card>
          <View style={{ gap: theme.spacing.sm }}>
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label + 2,
                fontWeight: "800",
              }}
            >
              {t(archived ? "declutter.manageRestore" : "study.archive")}
            </Text>
            <Text
              style={{
                color: theme.colors.onSurfaceMuted,
                fontSize: typography.label,
                lineHeight: typography.label * typography.lineHeightMultiplier,
              }}
            >
              {t("declutter.manageArchiveHint")}
            </Text>
            <AppButton
              label={t(archived ? "declutter.manageRestore" : "study.archive")}
              variant="tonal"
              icon={archived ? RESTORE_ICON : "archive-outline"}
              busy={busy}
              testID={archived ? ADJUST_RESTORE_TEST_ID : ADJUST_ARCHIVE_TEST_ID}
              onPress={async () => {
                await (archived ? onRestore() : onArchive());
                onClose();
              }}
            />
          </View>
        </Card>
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
          }}
        >
          {t(
            entry.fromGoal ? "declutter.manageDeleteWarningGoal" : "declutter.manageDeleteWarning",
          )}
        </Text>
        <AppButton
          label={t("declutter.manageDeleteSubject")}
          variant="ghost"
          icon="trash-can-outline"
          busy={busy}
          testID={ADJUST_DELETE_TEST_ID}
          onPress={confirmDelete}
        />
      </View>
    </ScrollView>
  );
}

/**
 * Manual workshop, quiet: the old always-open topic/lesson forms
 * live here behind the adjust drawer, scoped to one subject.
 */
function ManualDrawer({
  subject,
  track,
  topics,
  lessons,
  busy,
  onCreateTopic,
  onDeleteTopic,
  onDiscoverTopic,
  onCreateLesson,
  onOpenLesson,
  onToggleLessonFavorite,
  onToggleLessonCompleted,
  onDeleteLesson,
  onTagLesson,
  onAddLessonToPlaylist,
}: {
  subject: Subject;
  track: CatalogTrack | null;
  topics: Topic[];
  lessons: Lesson[];
  busy: boolean;
  onCreateTopic: ManageSectionProps["onCreateTopic"];
  onDeleteTopic: ManageSectionProps["onDeleteTopic"];
  onDiscoverTopic: (topic: Topic) => void;
  onCreateLesson: ManageSectionProps["onCreateLesson"];
  onOpenLesson: ManageSectionProps["onOpenLesson"];
  onToggleLessonFavorite: ManageSectionProps["onToggleLessonFavorite"];
  onToggleLessonCompleted: ManageSectionProps["onToggleLessonCompleted"];
  onDeleteLesson: ManageSectionProps["onDeleteLesson"];
  onTagLesson: ManageSectionProps["onTagLesson"];
  onAddLessonToPlaylist: ManageSectionProps["onAddLessonToPlaylist"];
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [topicName, setTopicName] = useState("");
  const [parentTopicId, setParentTopicId] = useState<string | null>(null);
  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonUrl, setLessonUrl] = useState("");
  const [lessonDescription, setLessonDescription] = useState("");
  const [lessonKind, setLessonKind] = useState<LessonKind>("video");
  const flatTopics = flattenSubjectTopics(topics, subject.id);
  const subjectLessons = lessons.filter((lesson) => lesson.subjectId === subject.id);
  const parentTopic = topics.find((topic) => topic.id === parentTopicId) ?? null;

  const confirmDelete = (label: string, work: () => Promise<void>) => {
    Alert.alert(t("ui.delete"), label, [
      { text: t("ui.cancel"), style: "cancel" },
      { text: t("ui.delete"), style: "destructive", onPress: () => void work() },
    ]);
  };

  return (
    <ScrollView nestedScrollEnabled>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <DrawerTitle title={t("declutter.manageManualTitle")} subtitle={subject.name} />
        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.label + 2,
            fontWeight: "800",
          }}
        >
          {t("study.topics")}
        </Text>
        {flatTopics.length === 0 ? (
          <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.label }}>
            {t("study.noTopics")}
          </Text>
        ) : (
          flatTopics.map(({ topic, depth }) => (
            <View
              key={topic.id}
              style={{ marginLeft: Math.min(depth, 2) * theme.spacing.md, gap: theme.spacing.xs }}
            >
              <ListRow
                label={topic.name}
                icon={
                  depth > 0
                    ? "subdirectory-arrow-right"
                    : profileModuleIcon(subject.name, topic.name, track)
                }
                selected={parentTopicId === topic.id}
              />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {depth === 0 ? (
                  <AppButton
                    label={t("catalog.discoverLessons")}
                    variant="tonal"
                    icon="youtube"
                    compact
                    onPress={() => onDiscoverTopic(topic)}
                  />
                ) : null}
                <Chip
                  label={t("study.addSubtopic")}
                  icon="plus"
                  selected={parentTopicId === topic.id}
                  onPress={() => setParentTopicId(parentTopicId === topic.id ? null : topic.id)}
                />
                <AppButton
                  label={t("study.delete")}
                  variant="ghost"
                  icon="trash-can-outline"
                  compact
                  busy={busy}
                  onPress={() => confirmDelete(topic.name, () => onDeleteTopic(topic))}
                />
              </View>
            </View>
          ))
        )}
        <View style={{ gap: theme.spacing.sm }}>
          {parentTopic ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
              <Chip
                label={parentTopic.name}
                icon={profileModuleIcon(subject.name, parentTopic.name, track)}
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
            onPress={async () => {
              if (!topicName.trim()) return;
              await onCreateTopic(subject.id, parentTopicId, topicName);
              setTopicName("");
              setParentTopicId(null);
            }}
          />
        </View>

        <Text
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.label + 2,
            fontWeight: "800",
          }}
        >
          {t("study.lessons")}
        </Text>
        {subjectLessons.length === 0 ? (
          <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.label }}>
            {t("study.noLessons")}
          </Text>
        ) : (
          subjectLessons.map((lesson) => (
            <View key={lesson.id} style={{ gap: theme.spacing.xs }}>
              <ListRow
                label={lesson.title}
                subtitle={[
                  t(KIND_KEYS[lesson.kind]),
                  lesson.completedAt ? t("study.completed") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                icon={KIND_ICONS[lesson.kind]}
                onPress={lesson.url ? () => onOpenLesson(lesson) : undefined}
              />
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
                <IconButton
                  icon={lesson.isFavorite ? "star" : "star-outline"}
                  label={[
                    t(lesson.isFavorite ? "study.unfavorite" : "study.favorite"),
                    lesson.title,
                  ].join(". ")}
                  selected={lesson.isFavorite}
                  busy={busy}
                  onPress={() => void onToggleLessonFavorite(lesson)}
                />
                <IconButton
                  icon={lesson.completedAt ? "check-circle" : "check-circle-outline"}
                  label={[t("study.complete"), lesson.title].join(". ")}
                  selected={Boolean(lesson.completedAt)}
                  busy={busy}
                  onPress={() => void onToggleLessonCompleted(lesson)}
                />
                <IconButton
                  icon="tag-plus-outline"
                  label={[t("study.tagLessonPlaceholder"), lesson.title].join(". ")}
                  onPress={() => onTagLesson(lesson)}
                />
                {onAddLessonToPlaylist ? (
                  <IconButton
                    icon="playlist-plus"
                    label={[t("study.addToPlaylist"), lesson.title].join(". ")}
                    busy={busy}
                    onPress={() => void onAddLessonToPlaylist(lesson)}
                  />
                ) : null}
                <IconButton
                  icon="trash-can-outline"
                  label={[t("ui.delete"), lesson.title].join(". ")}
                  busy={busy}
                  onPress={() => confirmDelete(lesson.title, () => onDeleteLesson(lesson))}
                />
              </View>
            </View>
          ))
        )}
        <View style={{ gap: theme.spacing.sm }}>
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
          <AppButton
            label={t("study.addLesson")}
            variant="primary"
            icon="plus"
            busy={busy}
            disabled={!lessonTitle.trim()}
            onPress={async () => {
              if (!lessonTitle.trim()) return;
              await onCreateLesson({
                title: lessonTitle,
                url: lessonUrl,
                kind: lessonKind,
                subjectId: subject.id,
                topicId: parentTopicId,
                description: lessonDescription,
              });
              setLessonTitle("");
              setLessonUrl("");
              setLessonDescription("");
            }}
          />
        </View>
      </View>
    </ScrollView>
  );
}

export function ManageSection(props: ManageSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const metaLabel = useMetaLabel();
  const [filter, setFilter] = useState<ManageFilter>("all");
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [manualId, setManualId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createCategoryId, setCreateCategoryId] = useState<string | null>(null);
  const createRef = useRef(() => setCreateOpen(true));
  createRef.current = () => setCreateOpen(true);

  const counts = useMemo(
    () =>
      manageCounts({
        subjects: props.subjects,
        archivedSubjects: props.archivedSubjects,
        lessons: props.lessons,
      }),
    [props.subjects, props.archivedSubjects, props.lessons],
  );
  const entries = useMemo(
    () =>
      manageEntries({
        subjects: props.subjects,
        topics: props.topics,
        lessons: props.lessons,
        track: props.track,
        filter,
      }),
    [props.subjects, props.topics, props.lessons, props.track, filter],
  );
  const allEntries = useMemo(
    () =>
      manageEntries({
        subjects: [...props.subjects, ...props.archivedSubjects],
        topics: props.topics,
        lessons: props.lessons,
        track: props.track,
        filter: "all",
      }),
    [props.subjects, props.archivedSubjects, props.topics, props.lessons, props.track],
  );
  const entryFor = (id: string | null): ManageEntry | null => {
    if (!id) return null;
    const active = allEntries.find((entry) => entry.subject.id === id);
    if (active) return active;
    const archived = props.archivedSubjects.find((subject) => subject.id === id);
    if (!archived) return null;
    return {
      subject: archived,
      moduleCount: props.topics.filter(
        (topic) => topic.subjectId === id && topic.parentTopicId === null,
      ).length,
      lessonCount: props.lessons.filter((lesson) => lesson.subjectId === id).length,
      fromGoal: false,
    };
  };
  const showAll = () => setFilter("all");
  const showFavorites = () => setFilter("favorites");
  const adjustEntry = entryFor(adjustId);
  const manualEntry = entryFor(manualId);

  const subjectAreas = [
    theme.areas.study,
    theme.areas.home,
    theme.areas.ai,
    theme.areas.planning,
    theme.areas.practice,
    theme.areas.settings,
  ];

  // Fixed bar above the island (setup B pattern, focus-owned,
  // pathname /study): favorites state + Nova matéria drawer.
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: t("declutter.manageNewSubject"),
        actionLabel: t("declutter.manageNewSubject"),
        actionIcon: "plus",
        summaryTitle:
          counts.favorites > 0
            ? t("declutter.manageBarFavorites", { count: counts.favorites })
            : t("declutter.manageBarNone"),
        summarySubtitle:
          counts.favorites > 0
            ? t("declutter.manageBarRest")
            : t("declutter.manageBarNoneSubtitle"),
        busy: props.busy,
        disabled: false,
        testID: "manage-new-subject-bar",
        onPress: () => createRef.current(),
      },
    }),
    [counts.favorites, props.busy, t],
  );
  useOwnedQuestionChrome(chrome);

  return (
    <View style={{ gap: 16 }}>
      <Card>
        <View style={{ gap: theme.spacing.xs }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: theme.spacing.md,
            }}
          >
            <Text
              style={{
                flex: 1,
                minWidth: 0,
                color: theme.colors.onSurface,
                fontSize: typography.label + 4,
                fontWeight: "800",
              }}
            >
              {t("declutter.manageHeroTitle")}
            </Text>
            <Pressable
              testID={VIEW_SUBJECTS_TEST_ID}
              onPress={props.onViewSubjects}
              accessibilityRole="button"
              accessibilityLabel={t("declutter.moreViewSubjects")}
              style={{
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                gap: 2,
                paddingHorizontal: 8,
              }}
            >
              <Text
                style={{
                  color: theme.colors.primary,
                  fontSize: typography.label,
                  fontWeight: "800",
                }}
              >
                {t("declutter.moreViewSubjects")}
              </Text>
              <Icon name="chevron-right" size={18} color={theme.colors.primary} />
            </Pressable>
          </View>
          <Text
            style={{
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.label,
              lineHeight: typography.label * typography.lineHeightMultiplier,
            }}
          >
            {props.goalName
              ? t("declutter.manageHeroBody", {
                  track: props.goalName,
                  subjects: counts.total,
                  lessons: counts.lessons,
                })
              : t("declutter.manageHeroBodyNoGoal", {
                  subjects: counts.total,
                  lessons: counts.lessons,
                })}
          </Text>
        </View>
      </Card>

      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        <Chip
          label={t("declutter.manageAll", { count: counts.total })}
          icon="format-list-bulleted"
          selected={filter === FILTER_ALL}
          onPress={showAll}
        />
        <Chip
          label={t("declutter.manageFavorites", { count: counts.favorites })}
          icon="star"
          selected={filter === FILTER_FAVORITES}
          onPress={showFavorites}
        />
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            textAlign: "right",
          }}
        >
          {t("declutter.manageFavoritesNote")}
        </Text>
      </View>

      {counts.total === 0 ? (
        <EmptyState
          icon="bookshelf"
          title={t("declutter.manageSubjects")}
          body={t("declutter.manageEmpty")}
        />
      ) : entries.length === 0 ? (
        <Card>
          <Text
            style={{
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.label,
              lineHeight: typography.label * typography.lineHeightMultiplier,
            }}
          >
            {t("declutter.manageNoFavorites")}
          </Text>
        </Card>
      ) : (
        gradeRows(entries).map((row, rowIndex) => (
          <CardRow key={row.map((entry) => entry.subject.id).join("-")}>
            {row.map((entry, columnIndex) => (
              <SubjectTile
                key={entry.subject.id}
                entry={entry}
                area={
                  subjectAreas[(rowIndex * 2 + columnIndex) % subjectAreas.length] ??
                  theme.areas.study
                }
                track={props.track}
                busy={props.busy}
                onOpen={() => props.onOpenSubject(entry.subject.id)}
                onToggleFavorite={() => void props.onToggleFavorite(entry.subject)}
                onAdjust={() => setAdjustId(entry.subject.id)}
              />
            ))}
            {row.length === 1 ? <View style={{ flex: 1, minWidth: 0 }} /> : null}
          </CardRow>
        ))
      )}

      <NavGroup>
        <ListRow
          label={t("declutter.manageArchivedRow")}
          subtitle={t("declutter.manageArchivedRowSubtitle")}
          value={counts.archived > 0 ? String(counts.archived) : undefined}
          icon="archive-outline"
          testID={ARCHIVED_ROW_TEST_ID}
          onPress={() => setArchivedOpen(true)}
        />
      </NavGroup>

      <GlassSheet
        visible={adjustEntry !== null}
        onClose={() => setAdjustId(null)}
        closeLabel={t("declutter.manageSubjects")}
      >
        {adjustEntry ? (
          <AdjustDrawer
            key={adjustEntry.subject.id}
            entry={adjustEntry}
            categories={props.categories}
            busy={props.busy}
            onClose={() => setAdjustId(null)}
            onOpenSubject={() => props.onOpenSubject(adjustEntry.subject.id)}
            onToggleFavorite={() => props.onToggleFavorite(adjustEntry.subject)}
            onRename={(name) => props.onRename(adjustEntry.subject, name)}
            onSetCategory={(categoryId) => props.onSetCategory(adjustEntry.subject, categoryId)}
            onCreateCategory={props.onCreateCategory}
            onDeleteCategory={props.onDeleteCategory}
            onArchive={() => props.onArchive(adjustEntry.subject)}
            onRestore={() => props.onRestore(adjustEntry.subject)}
            onDeleteSubject={() => props.onDeleteSubject(adjustEntry.subject)}
            onManual={() => {
              setManualId(adjustEntry.subject.id);
              setAdjustId(null);
            }}
          />
        ) : null}
      </GlassSheet>

      <GlassSheet
        visible={manualEntry !== null}
        onClose={() => setManualId(null)}
        closeLabel={t("declutter.manageManualTitle")}
      >
        {manualEntry ? (
          <ManualDrawer
            key={manualEntry.subject.id}
            subject={manualEntry.subject}
            track={props.track}
            topics={props.topics}
            lessons={props.lessons}
            busy={props.busy}
            onCreateTopic={props.onCreateTopic}
            onDeleteTopic={props.onDeleteTopic}
            onDiscoverTopic={(topic) => {
              setManualId(null);
              props.onDiscoverTopic(manualEntry.subject, topic);
            }}
            onCreateLesson={props.onCreateLesson}
            onOpenLesson={props.onOpenLesson}
            onToggleLessonFavorite={props.onToggleLessonFavorite}
            onToggleLessonCompleted={props.onToggleLessonCompleted}
            onDeleteLesson={props.onDeleteLesson}
            onTagLesson={(lesson) => {
              setManualId(null);
              props.onTagLesson(lesson);
            }}
            onAddLessonToPlaylist={props.onAddLessonToPlaylist}
          />
        ) : null}
      </GlassSheet>

      <GlassSheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        closeLabel={t("declutter.manageCreateTitle")}
      >
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <DrawerTitle
              title={t("declutter.manageCreateTitle")}
              subtitle={t("declutter.manageCreateHint")}
            />
            <TextField
              label={t("declutter.manageCreateName")}
              helper={t("ui.required")}
              icon="book-plus"
              value={createName}
              onChangeText={setCreateName}
              placeholder={t("declutter.manageCreateName")}
            />
            <Text
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.label + 2,
                fontWeight: "800",
              }}
            >
              {[t("declutter.manageCategory"), t("declutter.manageCategoryHint")].join(" · ")}
            </Text>
            <CategoryPicker
              categories={props.categories}
              selectedId={createCategoryId}
              busy={props.busy}
              onSelect={setCreateCategoryId}
              onCreateCategory={props.onCreateCategory}
            />
            <AppButton
              label={t("declutter.manageCreateButton")}
              variant="primary"
              icon="plus"
              busy={props.busy}
              disabled={!createName.trim()}
              testID={CREATE_BUTTON_TEST_ID}
              onPress={async () => {
                if (!createName.trim()) return;
                await props.onCreateSubject(createName, createCategoryId);
                setCreateName("");
                setCreateCategoryId(null);
                setCreateOpen(false);
              }}
            />
          </View>
        </ScrollView>
      </GlassSheet>

      <GlassSheet
        visible={archivedOpen}
        onClose={() => setArchivedOpen(false)}
        closeLabel={t("declutter.manageArchivedRow")}
      >
        <ScrollView nestedScrollEnabled>
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <DrawerTitle
              title={t("declutter.manageArchivedRow")}
              subtitle={t("declutter.manageArchivedRowSubtitle")}
            />
            {props.archivedSubjects.length === 0 ? (
              <Text
                style={{
                  color: theme.colors.onSurfaceMuted,
                  fontSize: typography.label,
                  lineHeight: typography.label * typography.lineHeightMultiplier,
                }}
              >
                {t("declutter.manageArchivedEmpty")}
              </Text>
            ) : (
              props.archivedSubjects.map((subject) => {
                const entry = entryFor(subject.id);
                return (
                  <View
                    key={subject.id}
                    style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ListRow
                        label={subject.name}
                        subtitle={
                          entry ? metaLabel(entry.moduleCount, entry.lessonCount) : undefined
                        }
                        icon="archive-outline"
                        testID={archivedTestId(subject.id)}
                        onPress={() => {
                          setArchivedOpen(false);
                          setAdjustId(subject.id);
                        }}
                      />
                    </View>
                    <AppButton
                      label={t("declutter.manageRestore")}
                      variant="tonal"
                      icon={RESTORE_ICON}
                      compact
                      busy={props.busy}
                      testID={restoreTestId(subject.id)}
                      onPress={() => void props.onRestore(subject)}
                    />
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      </GlassSheet>
    </View>
  );
}
