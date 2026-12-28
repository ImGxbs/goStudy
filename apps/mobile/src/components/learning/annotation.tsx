/**
 * Refinement 2 Slice A question annotation (R2.12) + tags (R2.18):
 * bookmark toggle, personal note editor, and tag editor shared by
 * the bank, solve panel, practice runners, result review and the
 * error notebook.
 *
 * Answer safety: the bookmark toggle is always safe. The note
 * content is only rendered when `noteVisible` is true — callers
 * pass true only post-answer (review/error notebook) or behind an
 * explicit user tap in the bank — so a note can never reveal an
 * answer before an attempt. The editor itself starts from the
 * stored note only in those same contexts.
 */
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Question, Tag, TagAssignment } from "@study-platform/core";

import { parseTagInput } from "../../refinement/refinement2a-logic";
import { setEntityTags } from "../../services/content-service";
import {
  reportQuestionQuality,
  setQuestionBookmarked,
  setQuestionNote,
  unreportQuestionQuality,
} from "../../services/learning-service";
import { AppButton } from "../app-button";
import { Chip } from "../chip";
import { IconButton } from "../icon-button";
import { Notice, NoticeSlot, TextField, useLearningStyles } from "./shared";

const QUESTION_ENTITY = "question" as const;

interface TagEditorProps {
  entityType: "question" | "flashcard";
  entityId: string;
  tags: Tag[];
  tagAssignments: TagAssignment[];
  onChanged?: (() => void) | undefined;
}

/** Current tags as chips + comma-separated editor (R2.18). */
export function TagEditor({
  entityType,
  entityId,
  tags,
  tagAssignments,
  onChanged,
}: TagEditorProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const currentNames = tagAssignments
    .filter((a) => a.entityType === entityType && a.entityId === entityId && !a.deletedAt)
    .map((a) => tags.find((tag) => tag.id === a.tagId)?.name)
    .filter((name): name is string => Boolean(name));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await setEntityTags(entityType, entityId, parseTagInput(draft));
      setEditing(false);
      onChanged?.();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.actions}>
      <View style={styles.rowActions}>
        {currentNames.map((name) => (
          <Chip key={name} label={name} icon="tag-outline" />
        ))}
        <Chip
          label={t(editing ? "practice.cancel" : "refinement2.editTags")}
          icon="tag-plus-outline"
          selected={editing}
          onPress={() => {
            setDraft(currentNames.join(", "));
            setEditing(!editing);
          }}
        />
      </View>
      {editing ? (
        <>
          <TextField
            value={draft}
            onChangeText={setDraft}
            label={t("refinement2.tagsLabel")}
            placeholder={t("refinement2.tagsPlaceholder")}
            helper={t("refinement2.tagsHint")}
            icon="tag-outline"
          />
          {failed ? (
            <Notice tone="error" icon="alert-circle" text={t("practice.errorGeneric")} />
          ) : null}
          <AppButton
            label={t("refinement2.saveTags")}
            icon="check"
            variant="tonal"
            busy={busy}
            onPress={() => void save()}
          />
        </>
      ) : null}
    </View>
  );
}

interface QuestionAnnotationBarProps {
  question: Question;
  /**
   * True only post-answer or behind an explicit reveal tap. When
   * false, only the bookmark toggle renders (note stays hidden).
   */
  noteVisible: boolean;
  /**
   * Slice 1 question screen: extras as quiet icon buttons in the
   * caller's icon row (fragment; expanded note/report panels take
   * a full-width line below the icons). Note/report still render
   * only when noteVisible (post-attempt).
   */
  iconOnly?: boolean | undefined;
  /** Tag data; when provided, the tag editor renders too. */
  tags?: Tag[] | undefined;
  tagAssignments?: TagAssignment[] | undefined;
  onChanged?: (() => void) | undefined;
}

export function QuestionAnnotationBar({
  question,
  noteVisible,
  iconOnly = false,
  tags,
  tagAssignments,
  onChanged,
}: QuestionAnnotationBarProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [bookmarked, setBookmarked] = useState(question.bookmarked);
  const [note, setNote] = useState<string | null>(question.personalNote);
  const [editingNote, setEditingNote] = useState(false);
  const [reported, setReported] = useState(question.qualityFlaggedAt !== null);
  const [reportBusy, setReportBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Re-sync when the surface moves to another question. A reload
  // of the same question (e.g. bookmark toggle refreshing the list)
  // must not close the note editor and lose the draft.
  const lastQuestionId = useRef(question.id);
  useEffect(() => {
    setBookmarked(question.bookmarked);
    setNote(question.personalNote);
    setReported(question.qualityFlaggedAt !== null);
    if (lastQuestionId.current !== question.id) {
      lastQuestionId.current = question.id;
      setEditingNote(false);
      setDraft("");
    }
  }, [question.id, question.bookmarked, question.personalNote, question.qualityFlaggedAt]);

  const bookmarkBusy = useRef(false);
  const toggleBookmark = async () => {
    if (bookmarkBusy.current) return;
    bookmarkBusy.current = true;
    const next = !bookmarked;
    setBookmarked(next);
    setFailed(false);
    try {
      await setQuestionBookmarked(question.id, next);
      onChanged?.();
    } catch {
      setBookmarked(!next);
      setFailed(true);
    } finally {
      bookmarkBusy.current = false;
    }
  };

  // Report-question (pre-APK): one tap, post-attempt only (the
  // chip renders inside noteVisible contexts). Hides the item
  // from every future draw and queues an automatic replacement;
  // undo covers the accidental tap. Never reveals an answer.
  const toggleReport = async () => {
    if (reportBusy) return;
    setReportBusy(true);
    setFailed(false);
    try {
      if (reported) {
        await unreportQuestionQuality(question.id);
        setReported(false);
      } else {
        await reportQuestionQuality(question.id);
        setReported(true);
      }
      onChanged?.();
    } catch {
      setFailed(true);
    } finally {
      setReportBusy(false);
    }
  };

  const saveNote = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const updated = await setQuestionNote(question.id, draft);
      setNote(updated.personalNote);
      setEditingNote(false);
      onChanged?.();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const panels = (
    <>
      {noteVisible && note && !editingNote ? (
        <View style={styles.subCard}>
          <Text style={styles.caption}>{t("refinement2.myNote")}</Text>
          <Text style={styles.body}>{note}</Text>
        </View>
      ) : null}
      {noteVisible && editingNote ? (
        <>
          <TextField
            value={draft}
            onChangeText={setDraft}
            label={t("refinement2.myNote")}
            placeholder={t("refinement2.notePlaceholder")}
            icon="note-text-outline"
            multiline
          />
          <View style={styles.rowActions}>
            <AppButton
              label={t("refinement2.saveNote")}
              compact
              icon="check"
              variant="tonal"
              busy={busy}
              onPress={() => void saveNote()}
            />
            {note ? (
              <AppButton
                label={t("refinement2.deleteNote")}
                compact
                icon="trash-can-outline"
                variant="danger"
                busy={busy}
                onPress={() => {
                  setDraft("");
                  void (async () => {
                    setBusy(true);
                    try {
                      await setQuestionNote(question.id, null);
                      setNote(null);
                      setEditingNote(false);
                      onChanged?.();
                    } catch {
                      setFailed(true);
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              />
            ) : null}
          </View>
        </>
      ) : null}
      <NoticeSlot reserved={false}>
        {noteVisible && reported ? (
          <Notice tone="success" icon="check-circle" text={t("practice.questionReported")} />
        ) : null}
        {failed ? (
          <Notice tone="error" icon="alert-circle" text={t("practice.errorGeneric")} />
        ) : null}
      </NoticeSlot>
      {tags && tagAssignments ? (
        <TagEditor
          entityType={QUESTION_ENTITY}
          entityId={question.id}
          tags={tags}
          tagAssignments={tagAssignments}
          onChanged={onChanged}
        />
      ) : null}
    </>
  );

  if (iconOnly) {
    return (
      <>
        <IconButton
          icon={bookmarked ? "bookmark" : "bookmark-outline"}
          label={t(bookmarked ? "refinement2.bookmarked" : "refinement2.bookmark")}
          selected={bookmarked}
          onPress={() => void toggleBookmark()}
        />
        {noteVisible ? (
          <IconButton
            icon={editingNote ? "note-text" : "note-text-outline"}
            label={t(note ? "refinement2.editNote" : "refinement2.addNote")}
            selected={editingNote}
            onPress={() => {
              setDraft(note ?? "");
              setEditingNote(!editingNote);
            }}
          />
        ) : null}
        {noteVisible ? (
          <IconButton
            icon={reported ? "flag" : "flag-outline"}
            label={t(reported ? "practice.undoReport" : "practice.reportQuestion")}
            selected={reported}
            busy={reportBusy}
            onPress={() => void toggleReport()}
          />
        ) : null}
        {/* Full-width line only when a panel actually shows, so
            the icon row never breaks on an empty container. */}
        {(noteVisible && (note || editingNote || reported)) || failed || tags ? (
          <View style={{ width: "100%", gap: 8 }}>{panels}</View>
        ) : null}
      </>
    );
  }

  return (
    <View style={styles.actions}>
      <View style={styles.rowActions}>
        <Chip
          label={t(bookmarked ? "refinement2.bookmarked" : "refinement2.bookmark")}
          icon={bookmarked ? "bookmark" : "bookmark-outline"}
          selected={bookmarked}
          onPress={() => void toggleBookmark()}
        />
        {noteVisible ? (
          <Chip
            label={t(reported ? "practice.undoReport" : "practice.reportQuestion")}
            icon={reported ? "flag" : "flag-outline"}
            selected={reported}
            onPress={() => void toggleReport()}
          />
        ) : null}
        {noteVisible ? (
          <Chip
            label={t(note ? "refinement2.editNote" : "refinement2.addNote")}
            icon="note-text-outline"
            selected={editingNote}
            onPress={() => {
              setDraft(note ?? "");
              setEditingNote(!editingNote);
            }}
          />
        ) : null}
      </View>
      {panels}
    </View>
  );
}
