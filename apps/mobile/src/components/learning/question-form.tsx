/**
 * Manual question creation for all five types (Stage 5). Subject and
 * topic pickers come from Stage 4 content; payloads are built here
 * and validated again by the core schema at the repository boundary.
 *
 * One UI pass: guided labeled fields, icon chips for type/difficulty,
 * inset sub-cards per option/pair, inline validation notice, and a
 * primary save action with busy state. Logic unchanged.
 */
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";

import type {
  Difficulty,
  Question,
  QuestionPayload,
  QuestionType,
  Subject,
  Topic,
} from "@study-platform/core";

import { commentaryText } from "../../refinement/refinement2a-logic";
import { countBlanks, parseAcceptedAnswers } from "../../services/learning-logic";
import { sectionStateStore } from "../../store/section-state-logic";
import { usePreservedState } from "../../store/use-preserved-state";
import type { QuestionInput } from "../../services/learning-service";
import { AppButton } from "../app-button";
import { Card } from "../card";
import type { IconName } from "../icon";
import { SectionHeader } from "../section-header";
import { ChipRow, Notice, NoticeSlot, TextField, useLearningStyles } from "./shared";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

export const QUESTION_TYPES: QuestionType[] = [
  "multiple_choice",
  "true_false",
  "essay",
  "matching",
  "fill_blank",
];

export const TYPE_KEYS: Record<QuestionType, string> = {
  multiple_choice: "practice.typeMultipleChoice",
  true_false: "practice.typeTrueFalse",
  essay: "practice.typeEssay",
  matching: "practice.typeMatching",
  fill_blank: "practice.typeFillBlank",
};

/** Decorative icon per question type (label text carries meaning). */
export const TYPE_ICONS: Record<QuestionType, IconName> = {
  multiple_choice: "format-list-bulleted",
  true_false: "check-circle-outline",
  essay: "text-box-outline",
  matching: "swap-horizontal",
  fill_blank: "form-textbox",
};

export const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

export const DIFFICULTY_KEYS: Record<Difficulty, string> = {
  easy: "practice.difficultyEasy",
  medium: "practice.difficultyMedium",
  hard: "practice.difficultyHard",
};

/** Decorative icon per difficulty (label text carries meaning). */
export const DIFFICULTY_ICONS: Record<Difficulty, IconName> = {
  easy: "signal-cellular-1",
  medium: "signal-cellular-2",
  hard: "signal-cellular-3",
};

interface QuestionFormProps {
  subjects: Subject[];
  topics: Topic[];
  onSubmit: (input: QuestionInput) => Promise<boolean | void>;
  onCancel: () => void;
  /**
   * R2.10 edit mode: prefill every field from the existing
   * question. The provenance block is stripped from the explanation
   * field (the save path re-appends it, so attribution is retained
   * without making the user edit around it).
   */
  initial?: Question | undefined;
}

export function QuestionForm({ subjects, topics, onSubmit, onCancel, initial }: QuestionFormProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  // R2.8: in-progress draft survives section switches, keyed per
  // question being edited (or "new"); cleared after a successful save.
  const draftKey = `qform:${initial?.id ?? "new"}`;
  const [type, setType] = usePreservedState<QuestionType>(
    `${draftKey}:type`,
    initial?.type ?? "multiple_choice",
  );
  const [subjectId, setSubjectId] = usePreservedState<string | null>(
    `${draftKey}:subjectId`,
    initial?.subjectId ?? subjects[0]?.id ?? null,
  );
  const [topicId, setTopicId] = usePreservedState<string | null>(
    `${draftKey}:topicId`,
    initial?.topicId ?? null,
  );
  const [difficulty, setDifficulty] = usePreservedState<Difficulty>(
    `${draftKey}:difficulty`,
    initial?.difficulty ?? "medium",
  );
  const [prompt, setPrompt] = usePreservedState(`${draftKey}:prompt`, initial?.prompt ?? "");
  const [explanation, setExplanation] = usePreservedState(
    `${draftKey}:explanation`,
    initial ? (commentaryText(initial) ?? "") : "",
  );
  const [options, setOptions] = usePreservedState<string[]>(`${draftKey}:options`, () =>
    initial?.type === "multiple_choice" ? [...initial.payload.options] : ["", "", "", ""],
  );
  const [correctIndex, setCorrectIndex] = usePreservedState(
    `${draftKey}:correctIndex`,
    initial?.type === "multiple_choice" ? initial.payload.correctIndex : 0,
  );
  const [tfCorrect, setTfCorrect] = usePreservedState(
    `${draftKey}:tfCorrect`,
    initial?.type === "true_false" ? initial.payload.correct : true,
  );
  const [expected, setExpected] = usePreservedState(
    `${draftKey}:expected`,
    initial?.type === "essay" ? initial.payload.expectedAnswer : "",
  );
  const [rubric, setRubric] = usePreservedState(
    `${draftKey}:rubric`,
    initial?.type === "essay" ? (initial.payload.rubric ?? "") : "",
  );
  const [pairs, setPairs] = usePreservedState<{ left: string; right: string }[]>(
    `${draftKey}:pairs`,
    () =>
      initial?.type === "matching"
        ? initial.payload.pairs.map((pair) => ({ ...pair }))
        : [
            { left: "", right: "" },
            { left: "", right: "" },
            { left: "", right: "" },
          ],
  );
  const [fillText, setFillText] = usePreservedState(
    `${draftKey}:fillText`,
    initial?.type === "fill_blank" ? initial.payload.text : "",
  );
  const [fillAnswers, setFillAnswers] = usePreservedState<string[]>(
    `${draftKey}:fillAnswers`,
    () =>
      initial?.type === "fill_blank"
        ? initial.payload.answers.map((accepted) => accepted.join("; "))
        : [],
  );
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  const subjectTopics = useMemo(
    () => topics.filter((topic) => topic.subjectId === subjectId),
    [topics, subjectId],
  );
  const blanks = countBlanks(fillText);

  const buildPayload = (): QuestionPayload | null => {
    switch (type) {
      case "multiple_choice": {
        const cleaned = options.map((option) => option.trim());
        if (cleaned.length < 2 || cleaned.some((option) => !option)) return null;
        // Null = annulled slot being edited: saving requires the
        // user to explicitly mark a correct option first.
        if (correctIndex === null || correctIndex >= cleaned.length) return null;
        return { options: cleaned, correctIndex };
      }
      case "true_false":
        return { correct: tfCorrect };
      case "essay":
        if (!expected.trim()) return null;
        return { expectedAnswer: expected.trim(), rubric: rubric.trim() || null };
      case "matching": {
        const cleaned = pairs.map((pair) => ({
          left: pair.left.trim(),
          right: pair.right.trim(),
        }));
        if (cleaned.length < 2 || cleaned.some((pair) => !pair.left || !pair.right)) {
          return null;
        }
        const lefts = new Set(cleaned.map((pair) => pair.left.toLowerCase()));
        const rights = new Set(cleaned.map((pair) => pair.right.toLowerCase()));
        if (lefts.size !== cleaned.length || rights.size !== cleaned.length) return null;
        return { pairs: cleaned };
      }
      case "fill_blank": {
        if (blanks < 1) return null;
        const answers = Array.from({ length: blanks }, (_, index) =>
          parseAcceptedAnswers(fillAnswers[index] ?? ""),
        );
        if (answers.some((accepted) => accepted.length === 0)) return null;
        return { text: fillText.trim(), answers };
      }
    }
  };

  const submit = async () => {
    const payload = buildPayload();
    if (!subjectId || !prompt.trim() || !payload) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setBusy(true);
    try {
      const ok = await onSubmit({
        subjectId,
        topicId,
        type,
        prompt,
        explanation,
        difficulty,
        payload,
      });
      if (ok !== false) {
        // Saved: the preserved draft must not resurrect next time.
        for (const field of [
          "type",
          "subjectId",
          "topicId",
          "difficulty",
          "prompt",
          "explanation",
          "options",
          "correctIndex",
          "tfCorrect",
          "expected",
          "rubric",
          "pairs",
          "fillText",
          "fillAnswers",
        ]) {
          sectionStateStore.delete(`${draftKey}:${field}`);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <SectionHeader
        title={t(initial ? "refinement2.editQuestion" : "practice.newQuestion")}
        subtitle={t(TYPE_KEYS[type])}
        icon={TYPE_ICONS[type]}
      />
      {initial && initial.source === "imported" ? (
        <Notice
          tone="warning"
          icon="pencil-outline"
          text={t("refinement2.editOfficialNote")}
          origin="static"
        />
      ) : null}
      <ChipRow
        label={t("practice.filterType")}
        options={QUESTION_TYPES.map((value) => ({
          value,
          label: t(TYPE_KEYS[value]),
          icon: TYPE_ICONS[value],
        }))}
        selected={type}
        onSelect={(value) => setType(value as QuestionType)}
      />
      <ChipRow
        label={t("practice.subjectLabel")}
        options={subjects.map((subject) => ({
          value: subject.id,
          label: subject.name,
          icon: profileSubjectIcon(subject),
        }))}
        selected={subjectId}
        onSelect={(value) => {
          setSubjectId(value);
          setTopicId(null);
        }}
      />
      {subjectTopics.length > 0 ? (
        <ChipRow
          label={t("practice.topicLabel")}
          options={[
            { value: "", label: t("practice.topicNone") },
            ...subjectTopics.map((topic) => ({
              value: topic.id,
              label: topic.name,
              icon: profileModuleIcon(
                subjects.find((s) => s.id === subjectId)?.name ?? "",
                topic.name,
              ),
            })),
          ]}
          selected={topicId ?? ""}
          onSelect={(value) => setTopicId(value || null)}
        />
      ) : null}
      <ChipRow
        label={t("practice.filterDifficulty")}
        options={DIFFICULTIES.map((value) => ({
          value,
          label: t(DIFFICULTY_KEYS[value]),
          icon: DIFFICULTY_ICONS[value],
        }))}
        selected={difficulty}
        onSelect={(value) => setDifficulty(value as Difficulty)}
      />
      <TextField
        value={prompt}
        onChangeText={setPrompt}
        placeholder={t("practice.promptPlaceholder")}
        icon="help-circle-outline"
        multiline
      />

      {type === "multiple_choice" ? (
        <View style={styles.actions}>
          {options.map((option, index) => (
            <View key={index} style={styles.subCard}>
              <TextField
                value={option}
                onChangeText={(value) => {
                  const next = [...options];
                  next[index] = value;
                  setOptions(next);
                }}
                placeholder={t("practice.optionPlaceholder", { number: index + 1 })}
              />
              <View style={styles.actions}>
                <AppButton
                  label={t(
                    correctIndex === index ? "practice.correctOption" : "practice.markCorrect",
                  )}
                  icon="check-circle"
                  variant="tonal"
                  selected={correctIndex === index}
                  onPress={() => setCorrectIndex(index)}
                />
                {options.length > 2 ? (
                  <AppButton
                    label={t("practice.removeOption")}
                    icon="trash-can-outline"
                    variant="danger"
                    onPress={() => {
                      setOptions(options.filter((_, i) => i !== index));
                      if (correctIndex !== null && correctIndex >= options.length - 1)
                        setCorrectIndex(0);
                    }}
                  />
                ) : null}
              </View>
            </View>
          ))}
          {options.length < 10 ? (
            <AppButton
              label={t("practice.addOption")}
              icon="plus"
              variant="tonal"
              onPress={() => setOptions([...options, ""])}
            />
          ) : null}
        </View>
      ) : null}

      {type === "true_false" ? (
        <ChipRow
          label={t("practice.correctAnswerLabel")}
          options={[
            { value: "true", label: t("practice.trueLabel"), icon: "check" },
            { value: "false", label: t("practice.falseLabel"), icon: "close" },
          ]}
          selected={tfCorrect ? "true" : "false"}
          onSelect={(value) => setTfCorrect(value === "true")}
        />
      ) : null}

      {type === "essay" ? (
        <View style={styles.actions}>
          <TextField
            value={expected}
            onChangeText={setExpected}
            placeholder={t("practice.expectedPlaceholder")}
            icon="key-variant"
            multiline
          />
          <TextField
            value={rubric}
            onChangeText={setRubric}
            placeholder={t("practice.rubricPlaceholder")}
            helper={t("ui.optional")}
            icon="clipboard-text-outline"
            multiline
          />
        </View>
      ) : null}

      {type === "matching" ? (
        <View style={styles.actions}>
          {pairs.map((pair, index) => (
            <View key={index} style={styles.subCard}>
              <TextField
                value={pair.left}
                onChangeText={(value) => {
                  const next = [...pairs];
                  next[index] = { ...pair, left: value };
                  setPairs(next);
                }}
                placeholder={t("practice.leftPlaceholder", { number: index + 1 })}
              />
              <TextField
                value={pair.right}
                onChangeText={(value) => {
                  const next = [...pairs];
                  next[index] = { ...pair, right: value };
                  setPairs(next);
                }}
                placeholder={t("practice.rightPlaceholder", { number: index + 1 })}
                icon="link-variant"
              />
              {pairs.length > 2 ? (
                <AppButton
                  label={t("practice.removePair")}
                  icon="trash-can-outline"
                  variant="danger"
                  onPress={() => setPairs(pairs.filter((_, i) => i !== index))}
                />
              ) : null}
            </View>
          ))}
          {pairs.length < 20 ? (
            <AppButton
              label={t("practice.addPair")}
              icon="plus"
              variant="tonal"
              onPress={() => setPairs([...pairs, { left: "", right: "" }])}
            />
          ) : null}
        </View>
      ) : null}

      {type === "fill_blank" ? (
        <View style={styles.actions}>
          <TextField
            value={fillText}
            onChangeText={setFillText}
            placeholder={t("practice.fillTextPlaceholder")}
            helper={t("practice.fillAnswersHint")}
            icon="form-textbox"
            multiline
          />
          {Array.from({ length: blanks }, (_, index) => (
            <TextField
              key={index}
              value={fillAnswers[index] ?? ""}
              onChangeText={(value) => {
                const next = [...fillAnswers];
                next[index] = value;
                setFillAnswers(next);
              }}
              label={t("practice.blankLabel", { number: index + 1 })}
              placeholder={t("practice.blankAnswerPlaceholder", { number: index + 1 })}
              icon="pencil"
            />
          ))}
        </View>
      ) : null}

      <TextField
        value={explanation}
        onChangeText={setExplanation}
        placeholder={t("practice.explanationPlaceholder")}
        helper={t("ui.optional")}
        icon="lightbulb-outline"
        multiline
      />
      <NoticeSlot reserved={false}>
        {invalid ? (
          <Notice tone="error" icon="alert-circle" text={t("practice.errorInvalidForm")} />
        ) : null}
      </NoticeSlot>
      <View style={styles.actions}>
        <View>
          <AppButton
            label={t(initial ? "refinement2.saveEdit" : "practice.createQuestion")}
            icon="check"
            variant="primary"
            busy={busy}
            onPress={() => void submit()}
          />
        </View>
        <View>
          <AppButton
            label={t("practice.cancel")}
            icon="close"
            variant="ghost"
            disabled={busy}
            onPress={onCancel}
          />
        </View>
      </View>
    </Card>
  );
}
