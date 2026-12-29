/**
 * Anotações B+C (Gabriel, 2026-12-28) — replaces the 0.1 notes
 * form (creation form first, giant cards, no edit) with one flow:
 *  1. Caderno (C): global search, ★ Favoritas cards that open
 *     directly, and subjects in a 2×N colored grade (icon, count,
 *     latest note; "Sem matéria" honest gray). Summary bar pinned
 *     above the island: "+ Nova" already born in the current
 *     subject.
 *  2. Inside a subject (B): note cards 2×N with subject color
 *     strip, star, fixed height, 3-line preview, chips
 *     Todas/Favoritas/Recentes, "+ Nova anotação" card inheriting
 *     the open subject.
 *  3. Note open in a GlassSheet: reading typography, Ouvir,
 *     Editar (new), Favoritar, Mover de matéria; delete quiet at
 *     the end with confirmation, never in the list.
 * Title is optional (first body line becomes the title). Glass
 * only on the bar/sheets; cards stay content material per theme.
 * Island untouched; the bar is focus-owned so it never leaks.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import type { Note, Subject } from "@study-platform/core";

import type { CatalogTrack } from "../../catalog/catalog-data";
import { profileSubjectCatalogId } from "../../knowledge-web/knowledge-icons";
import { subjectColor } from "../../knowledge-web/knowledge-logic";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { Icon } from "../icon";
import { ListRow } from "../list-row";
import { ReadAloudButton } from "../refinement/read-aloud";
import { SectionHeader } from "../section-header";
import { SubjectBadge } from "../subject-badge";
import { TextField } from "../text-field";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  NO_SUBJECT_GROUP,
  deriveNoteTitle,
  favoriteNotes,
  filterNotes,
  groupNotesBySubject,
  notePreview,
  relativeDate,
  searchNotes,
  type NotesFilter,
} from "./notes-logic";

const STAR = "★";
const NEW_CARD_TEST_ID = "notes-new-card";
const MOVE_ICON = "folder-move-outline" as const;
const noteCardTestId = (id: string) => "notes-card-" + id;
const subjectCardTestId = (key: string) => "notes-subject-" + key;
const DOT = " · ";

interface EditorState {
  noteId: string | null;
  subjectId: string | null;
}

export function NotesSection({
  initialNoteId = null,
  notes,
  subjects,
  currentSubjectId,
  track,
  busy,
  onCreate,
  onUpdate,
  onToggleFavorite,
  onDelete,
}: {
  /** Buscar C+ deep link: open this note directly, once. */
  initialNoteId?: string | null;
  notes: Note[];
  subjects: Subject[];
  currentSubjectId: string | null;
  track: CatalogTrack | null;
  busy: boolean;
  onCreate: (title: string, body: string, subjectId: string | null) => Promise<void>;
  onUpdate: (note: Note, title: string, body: string, subjectId: string | null) => Promise<void>;
  onToggleFavorite: (note: Note) => Promise<void>;
  onDelete: (note: Note) => Promise<void>;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<NotesFilter>("all");
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [moveOpen, setMoveOpen] = useState(false);

  // Buscar C+: a search result lands on the note itself, not the
  // notebook list. Consumed once per id so closing the sheet (or
  // re-renders with the same param) never reopens it.
  const openedInitialRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialNoteId || openedInitialRef.current === initialNoteId) return;
    if (!notes.some((note) => note.id === initialNoteId)) return;
    openedInitialRef.current = initialNoteId;
    setOpenNoteId(initialNoteId);
  }, [initialNoteId, notes]);

  const groups = useMemo(
    () => groupNotesBySubject(notes, subjects, currentSubjectId),
    [notes, subjects, currentSubjectId],
  );
  const openGroup = groups.find((group) => group.key === groupKey) ?? null;
  const favorites = useMemo(() => favoriteNotes(notes, 4), [notes]);
  const searching = query.trim().length > 0;
  const searchResults = useMemo(
    () => (searching ? searchNotes(notes, subjects, query) : []),
    [searching, notes, subjects, query],
  );
  const openNote = notes.find((note) => note.id === openNoteId) ?? null;
  const currentSubject = subjects.find((subject) => subject.id === currentSubjectId) ?? null;
  const newNoteSubject =
    openGroup && openGroup.key !== NO_SUBJECT_GROUP ? openGroup.subject : currentSubject;
  const newNoteSubjectId = openGroup
    ? openGroup.key === NO_SUBJECT_GROUP
      ? null
      : openGroup.key
    : (currentSubject?.id ?? null);

  const subjectNameOf = (note: Note): string =>
    subjects.find((subject) => subject.id === note.subjectId)?.name ?? t("notes.noSubject");
  const colorOf = (subject: Subject | null): string =>
    subject
      ? subjectColor(profileSubjectCatalogId({ name: subject.name }, track))
      : theme.colors.outline;
  const whenLabel = (note: Note): string => {
    const relative = relativeDate(note.updatedAt, new Date());
    return relative.kind === "today"
      ? t("notes.today")
      : relative.kind === "yesterday"
        ? t("notes.yesterday")
        : relative.kind === "days"
          ? t("notes.daysAgo", { count: relative.count })
          : relative.kind === "weeks"
            ? t("notes.weeksAgo", { count: relative.count })
            : relative.kind === "months"
              ? t("notes.monthsAgo", { count: relative.count })
              : t("notes.yearsAgo", { count: relative.count });
  };
  const countLabel = (count: number): string =>
    count === 1 ? t("notes.noteCountOne") : t("notes.noteCount", { count });

  const openEditor = (state: EditorState, note?: Note) => {
    setEditor(state);
    setDraftTitle(note?.title ?? "");
    setDraftBody(note?.body ?? "");
  };
  const openNew = () => openEditor({ noteId: null, subjectId: newNoteSubjectId });

  // Pinned summary bar above the island (setup B pattern).
  const chrome = useMemo(
    () => ({
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: newNoteSubject
          ? t("notes.newNoteNamed", { subject: newNoteSubject.name })
          : t("notes.newNoteCard"),
        actionLabel: t("notes.newNote"),
        actionIcon: "plus",
        summaryTitle:
          notes.length === 1
            ? t("notes.barTitleOne")
            : t("notes.barTitle", { count: notes.length }),
        summarySubtitle: newNoteSubject
          ? t("notes.barSubtitleIn", { subject: newNoteSubject.name })
          : t("notes.barSubtitleNone"),
        busy: false,
        disabled: false,
        onPress: openNew,
        testID: "notes-new",
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes.length, newNoteSubject?.id, newNoteSubjectId, t],
  );
  useOwnedQuestionChrome(chrome);

  // Android back unwinds one level: subject grade -> notebook.
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setGroupKey(null);
      setQuery("");
      return true;
    },
    { enabled: groupKey !== null },
  );

  const noteCard = (note: Note, showSubject: boolean, fullWidth = false) => {
    const subject = subjects.find((entry) => entry.id === note.subjectId) ?? null;
    const preview = notePreview(note.body);
    return (
      <Pressable
        key={note.id}
        testID={noteCardTestId(note.id)}
        accessibilityRole="button"
        accessibilityLabel={t("notes.cardA11y", {
          title: note.title,
          subject: subjectNameOf(note),
          when: whenLabel(note),
        })}
        onPress={() => setOpenNoteId(note.id)}
        android_ripple={
          theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
        }
        style={[
          styles.noteCard,
          fullWidth ? styles.noteCardFull : null,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.colors.outlineVariant,
          },
        ]}
      >
        <View style={[styles.colorStrip, { backgroundColor: colorOf(subject) }]} />
        <View style={styles.noteCardBody}>
          <View style={styles.noteCardTop}>
            <Text
              numberOfLines={2}
              style={[
                styles.noteTitle,
                { color: theme.colors.onSurface, fontSize: typography.label + 1 },
              ]}
            >
              {note.title}
            </Text>
            {note.isFavorite ? <Icon name="star" size={18} color={theme.colors.warning} /> : null}
          </View>
          {preview ? (
            <Text
              numberOfLines={3}
              style={[styles.notePreview, { color: theme.colors.onSurfaceVariant }]}
            >
              {preview}
            </Text>
          ) : null}
          <Text style={[styles.noteMeta, { color: theme.colors.onSurfaceVariant }]}>
            {showSubject ? subjectNameOf(note) + DOT + whenLabel(note) : whenLabel(note)}
          </Text>
        </View>
      </Pressable>
    );
  };

  const subjectGrade = (
    <View style={styles.grid}>
      {groups.map((group) => {
        const name = group.subject?.name ?? t("notes.noSubject");
        return (
          <Pressable
            key={group.key}
            testID={subjectCardTestId(group.key)}
            accessibilityRole="button"
            accessibilityLabel={t("notes.subjectCardA11y", {
              subject: name,
              count: countLabel(group.notes.length),
              title: group.latest.title,
            })}
            onPress={() => {
              setGroupKey(group.key);
              setFilter("all");
              setQuery("");
            }}
            android_ripple={
              theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
            }
            style={[
              styles.subjectCard,
              {
                backgroundColor: theme.colors.surfaceContainerLow,
                borderRadius: theme.shape.card,
                borderCurve: theme.effects.cornerCurve,
                borderWidth: theme.effects.cardBorderWidth,
                borderColor: theme.colors.outlineVariant,
              },
            ]}
          >
            <View style={[styles.colorStrip, { backgroundColor: colorOf(group.subject) }]} />
            <View style={styles.subjectCardBody}>
              <View style={styles.subjectCardTop}>
                {group.subject ? (
                  <SubjectBadge
                    subjectName={group.subject.name}
                    storedIcon={group.subject.icon}
                    track={track}
                    size={40}
                  />
                ) : (
                  <View
                    style={[
                      styles.grayBadge,
                      { backgroundColor: theme.colors.surfaceContainerHighest },
                    ]}
                  >
                    <Icon
                      name="note-text-outline"
                      size={22}
                      color={theme.colors.onSurfaceVariant}
                    />
                  </View>
                )}
                <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />
              </View>
              <Text
                numberOfLines={2}
                style={[
                  styles.subjectName,
                  { color: theme.colors.onSurface, fontSize: typography.label + 2 },
                ]}
              >
                {name}
              </Text>
              <Text style={[styles.noteMeta, { color: theme.colors.onSurfaceVariant }]}>
                {countLabel(group.notes.length)}
                {group.favoriteCount > 0 ? DOT + STAR + " " + group.favoriteCount : ""}
              </Text>
              <Text
                numberOfLines={2}
                style={[styles.notePreview, { color: theme.colors.onSurfaceVariant }]}
              >
                {group.subject
                  ? t("notes.latest", { title: group.latest.title })
                  : t("notes.noSubjectSub")}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );

  const notebook = (
    <View style={styles.stack}>
      <View>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.title, fontWeight: "800" }}
        >
          {t("notes.title")}
        </Text>
        <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: typography.body }}>
          {notes.length === 1
            ? t("notes.subtitleOne")
            : t("notes.subtitle", { count: notes.length })}
        </Text>
      </View>
      <TextField
        label={t("ui.search")}
        icon="magnify"
        value={query}
        onChangeText={setQuery}
        placeholder={t("notes.searchPlaceholder")}
        returnKeyType="search"
      />
      {searching ? (
        searchResults.length === 0 ? (
          <EmptyState
            icon="magnify"
            title={t("notes.emptySearchTitle")}
            body={t("notes.searchEmpty")}
          />
        ) : (
          <View style={styles.grid}>{searchResults.map((note) => noteCard(note, true))}</View>
        )
      ) : notes.length === 0 ? (
        <EmptyState
          icon="note-text-outline"
          title={t("notes.emptyTitle")}
          body={t("notes.emptyBody")}
        />
      ) : (
        <>
          {favorites.length > 0 ? (
            <>
              <SectionHeader title={STAR + " " + t("notes.favorites")} icon="star" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.favoritesRow}
              >
                {favorites.map((note) => (
                  <View key={note.id} style={styles.favoriteWrap}>
                    {noteCard(note, true, true)}
                  </View>
                ))}
              </ScrollView>
            </>
          ) : null}
          <SectionHeader title={t("notes.subjects")} icon="bookshelf" />
          {subjectGrade}
        </>
      )}
    </View>
  );

  const subjectView = openGroup ? (
    <View style={styles.stack}>
      <View style={styles.subjectHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("notes.backToNotebook")}
          onPress={() => {
            setGroupKey(null);
            setQuery("");
          }}
          style={[styles.backButton, { borderColor: theme.colors.outlineVariant }]}
        >
          <Icon name="arrow-left" size={20} color={theme.colors.onSurface} />
        </Pressable>
        {openGroup.subject ? (
          <SubjectBadge
            subjectName={openGroup.subject.name}
            storedIcon={openGroup.subject.icon}
            track={track}
            size={40}
          />
        ) : null}
        <View style={styles.subjectHeaderTexts}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.title,
              fontWeight: "800",
            }}
          >
            {openGroup.subject?.name ?? t("notes.noSubject")}
          </Text>
          <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: typography.body }}>
            {countLabel(openGroup.notes.length)}
          </Text>
        </View>
      </View>
      <TextField
        label={t("ui.search")}
        icon="magnify"
        value={query}
        onChangeText={setQuery}
        placeholder={t("notes.searchInSubject")}
        returnKeyType="search"
      />
      <View style={styles.chipRow}>
        {(
          [
            ["all", t("notes.filterAll")],
            ["favorites", STAR + " " + t("notes.filterFavorites")],
            ["recent", t("notes.filterRecent")],
          ] as [NotesFilter, string][]
        ).map(([value, label], index) => (
          <Chip
            key={value}
            label={label}
            selected={filter === value}
            accessibilityRole="radio"
            position={{ index: index + 1, total: 3 }}
            onPress={() => setFilter(value)}
          />
        ))}
      </View>
      {(() => {
        const visible = searching
          ? searchNotes(openGroup.notes, subjects, query)
          : filterNotes(openGroup.notes, filter);
        return visible.length === 0 ? (
          <EmptyState
            icon="note-text-outline"
            title={
              searching
                ? t("notes.emptySearchTitle")
                : filter === "favorites"
                  ? t("notes.emptyFavorites")
                  : t("notes.emptySubject")
            }
            body={searching ? t("notes.searchEmpty") : t("notes.emptySubjectBody")}
          />
        ) : (
          <View style={styles.grid}>
            {visible.map((note) => noteCard(note, false))}
            <Pressable
              testID={NEW_CARD_TEST_ID}
              accessibilityRole="button"
              accessibilityLabel={t("notes.newNoteCard")}
              onPress={openNew}
              style={[
                styles.newCard,
                {
                  borderRadius: theme.shape.card,
                  borderCurve: theme.effects.cornerCurve,
                  borderColor: theme.colors.outline,
                },
              ]}
            >
              <Icon name="plus" size={28} color={theme.colors.primary} />
              <Text style={{ color: theme.colors.onSurface, fontWeight: "700" }}>
                {t("notes.newNoteCard")}
              </Text>
            </Pressable>
          </View>
        );
      })()}
    </View>
  ) : null;

  const editorNote = editor?.noteId
    ? (notes.find((note) => note.id === editor.noteId) ?? null)
    : null;
  const derivedTitle = deriveNoteTitle(draftTitle, draftBody);
  const saveEditor = () => {
    if (!editor || !derivedTitle || busy) return;
    const work = editorNote
      ? onUpdate(editorNote, derivedTitle, draftBody, editor.subjectId)
      : onCreate(derivedTitle, draftBody, editor.subjectId);
    void work.then(() => setEditor(null));
  };

  return (
    <>
      {openGroup ? subjectView : notebook}

      {/* Note open: reading + actions live here, never in the list. */}
      <GlassSheet
        visible={openNote !== null}
        onClose={() => setOpenNoteId(null)}
        closeLabel={openNote?.title ?? t("notes.title")}
        bodyDraggable
      >
        {openNote ? (
          <ScrollView style={styles.sheetScroll} nestedScrollEnabled>
            <View style={styles.sheetStack}>
              <Text
                accessibilityRole="header"
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.heading,
                  fontWeight: "800",
                }}
              >
                {openNote.title}
              </Text>
              <Text style={[styles.noteMeta, { color: theme.colors.onSurfaceVariant }]}>
                {subjectNameOf(openNote) + DOT + t("notes.edited", { when: whenLabel(openNote) })}
              </Text>
              {openNote.body ? (
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.body + 1,
                    lineHeight: (typography.body + 1) * 1.45,
                  }}
                >
                  {openNote.body.replace(/!\[[^\]]*\]\([^)]*\)/g, "").trim()}
                </Text>
              ) : null}
              <ReadAloudButton
                text={[openNote.title, openNote.body].filter(Boolean).join(". ")}
                title={openNote.title}
              />
              <View style={styles.actionRow}>
                <AppButton
                  label={t("notes.edit")}
                  icon="pencil-outline"
                  variant="primary"
                  busy={busy}
                  onPress={() =>
                    openEditor({ noteId: openNote.id, subjectId: openNote.subjectId }, openNote)
                  }
                />
                <AppButton
                  label={t(openNote.isFavorite ? "study.unfavorite" : "study.favorite")}
                  icon={openNote.isFavorite ? "star" : "star-outline"}
                  variant="tonal"
                  selected={openNote.isFavorite}
                  busy={busy}
                  onPress={() => void onToggleFavorite(openNote)}
                />
                <AppButton
                  label={t("notes.moveSubject")}
                  icon={MOVE_ICON}
                  variant="tonal"
                  busy={busy}
                  onPress={() => setMoveOpen(true)}
                />
              </View>
              <AppButton
                label={t("notes.deleteNote")}
                icon="trash-can-outline"
                variant="ghost"
                busy={busy}
                onPress={() =>
                  Alert.alert(
                    t("notes.deleteNote"),
                    t("notes.deleteConfirm", {
                      title: openNote.title,
                    }),
                    [
                      { text: t("ui.cancel"), style: "cancel" },
                      {
                        text: t("ui.delete"),
                        style: "destructive",
                        onPress: () => {
                          setOpenNoteId(null);
                          void onDelete(openNote);
                        },
                      },
                    ],
                  )
                }
              />
            </View>
          </ScrollView>
        ) : null}
      </GlassSheet>

      {/* Move to subject: optional organization, inside the note. */}
      <GlassSheet
        visible={moveOpen && openNote !== null}
        onClose={() => setMoveOpen(false)}
        closeLabel={t("notes.moveTitle")}
      >
        <View style={styles.sheetStack}>
          <Text
            accessibilityRole="header"
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.heading,
              fontWeight: "800",
            }}
          >
            {t("notes.moveTitle")}
          </Text>
          <ScrollView style={styles.moveList} nestedScrollEnabled>
            <ListRow
              label={t("notes.noSubject")}
              icon="note-text-outline"
              selected={openNote?.subjectId === null}
              onPress={() => {
                if (!openNote) return;
                setMoveOpen(false);
                void onUpdate(openNote, openNote.title, openNote.body, null);
              }}
            />
            {subjects.map((subject) => (
              <ListRow
                key={subject.id}
                label={subject.name}
                icon="bookshelf"
                selected={openNote?.subjectId === subject.id}
                onPress={() => {
                  if (!openNote) return;
                  setMoveOpen(false);
                  void onUpdate(openNote, openNote.title, openNote.body, subject.id);
                }}
              />
            ))}
          </ScrollView>
        </View>
      </GlassSheet>

      {/* Create/edit drawer: title optional, subject prefilled. */}
      <GlassSheet
        visible={editor !== null}
        onClose={() => setEditor(null)}
        closeLabel={editorNote ? t("notes.editTitle") : t("notes.createTitle")}
      >
        {editor ? (
          <ScrollView style={styles.sheetScroll} nestedScrollEnabled>
            <View style={styles.sheetStack}>
              <Text
                accessibilityRole="header"
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.heading,
                  fontWeight: "800",
                }}
              >
                {editorNote ? t("notes.editTitle") : t("notes.createTitle")}
              </Text>
              <TextField
                label={t("notes.titleLabel")}
                icon="text"
                value={draftTitle}
                onChangeText={setDraftTitle}
                placeholder={t("notes.titlePlaceholder")}
              />
              <TextField
                label={t("notes.bodyLabel")}
                icon="note-text-outline"
                value={draftBody}
                onChangeText={setDraftBody}
                placeholder={t("notes.bodyPlaceholder")}
                multiline
                textAlignVertical="top"
              />
              <Text
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.label,
                  fontWeight: "700",
                }}
              >
                {t("notes.subjectLabel")}
              </Text>
              <View style={styles.chipRow}>
                <Chip
                  label={t("notes.noSubject")}
                  selected={editor.subjectId === null}
                  accessibilityRole="radio"
                  onPress={() => setEditor({ ...editor, subjectId: null })}
                />
                {subjects.map((subject) => (
                  <Chip
                    key={subject.id}
                    label={subject.name}
                    selected={editor.subjectId === subject.id}
                    accessibilityRole="radio"
                    onPress={() => setEditor({ ...editor, subjectId: subject.id })}
                  />
                ))}
              </View>
              <AppButton
                label={editorNote ? t("notes.save") : t("notes.create")}
                icon="check"
                variant="primary"
                busy={busy}
                disabled={!derivedTitle}
                onPress={saveEditor}
              />
            </View>
          </ScrollView>
        ) : null}
      </GlassSheet>
    </>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  favoritesRow: { gap: 12, paddingRight: 4 },
  favoriteWrap: { width: 248 },
  noteCard: { width: "48%", flexGrow: 1, height: 168, overflow: "hidden" },
  noteCardFull: { width: "100%" },
  colorStrip: { height: 6 },
  noteCardBody: { flex: 1, padding: 12, gap: 6 },
  noteCardTop: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  noteTitle: { fontWeight: "800", flex: 1, minWidth: 0 },
  notePreview: { fontSize: 13, lineHeight: 18 },
  noteMeta: { fontSize: 12, fontWeight: "600", marginTop: "auto" },
  subjectCard: { width: "48%", flexGrow: 1, minHeight: 164, overflow: "hidden" },
  subjectCardBody: { flex: 1, padding: 12, gap: 6 },
  subjectCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  grayBadge: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  subjectName: { fontWeight: "800" },
  subjectHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  subjectHeaderTexts: { flex: 1, minWidth: 0, gap: 2 },
  backButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  newCard: {
    width: "48%",
    flexGrow: 1,
    height: 168,
    borderWidth: 1.5,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  sheetStack: { gap: 12, paddingBottom: 8 },
  sheetScroll: { maxHeight: 620 },
  moveList: { maxHeight: 420 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
