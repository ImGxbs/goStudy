/**
 * Answer input for all five question types (Stage 5), shared by the
 * solve flow and mock exams so correction behaves identically in
 * both. Controlled component: the parent owns the AnswerDraft.
 * Also renders the answer key (gabarito) and a grade result.
 *
 * One UI pass: choices are large selectable rows (badge/icon +
 * label + check when selected), matching pairs are chips inside
 * sub-cards, and feedback/gabarito are icon + text containers —
 * never color alone.
 */
import { memo, useCallback, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { isAnnulledQuestion, type Question } from "@study-platform/core";
import { formatPercent } from "@study-platform/i18n";

import {
  assignMatch,
  fillBlankSegments,
  shuffledOrder,
  type AnswerDraft,
} from "../../services/learning-logic";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Chip } from "../chip";
import { Icon } from "../icon";
import { RichText } from "../rich-text";
import { CommentaryView } from "../refinement/commentary";
import { ReadAloudButton } from "../refinement/read-aloud";
import { Notice, OptionRow, TextField, useLearningStyles } from "./shared";
import { matchSupportDiagram } from "../../assets/diagrams-logic";
import { matchMicroAnimation } from "../../assets/microanimations-logic";
import { MicroAnimationView } from "./microanimation";
import { SupportDiagramView } from "./support-diagram";

interface AnswerInputProps {
  question: Question;
  draft: AnswerDraft;
  onChange: (draft: AnswerDraft) => void;
  /** Lock editing (e.g. after the result is shown). */
  disabled?: boolean;
  /** Learning loops repair retry: MC option indexes / TF value the
   * student already tried and got wrong — marked, not selectable. */
  disabledMcIndexes?: ReadonlySet<number> | undefined;
  disabledTfValue?: boolean | null | undefined;
  /**
   * Sessão viva post-attempt feedback. Callers pass this ONLY after
   * the attempt is recorded (never in simulado, never pre-attempt),
   * so the correct alternative is never revealed early.
   */
  feedback?: { isCorrect: boolean | null; signalKey?: string | number } | null | undefined;
}

export const AnswerInput = memo(function AnswerInput({
  question,
  draft,
  onChange,
  disabled = false,
  disabledMcIndexes,
  disabledTfValue = null,
  feedback = null,
}: AnswerInputProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const matchingOrder = useMemo(
    () =>
      question.type === "matching" ? shuffledOrder(question.payload.pairs.length, question.id) : [],
    [question],
  );
  // Perf: stable select callbacks (refs carry the latest draft)
  // so memoized alternative rows only re-render when their own
  // selected/feedback state changes, not on every keystroke/tick.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const selectMc = useCallback((index: number) => {
    onChangeRef.current({ ...draftRef.current, mcIndex: index });
  }, []);
  const selectTf = useCallback((value: boolean) => {
    onChangeRef.current({ ...draftRef.current, tfValue: value });
  }, []);

  switch (question.type) {
    case "multiple_choice":
      return (
        <View style={altStyles.list} accessibilityRole="radiogroup">
          {question.payload.options.map((option, index) => {
            const isCorrectOption =
              feedback !== null &&
              (index === question.payload.correctIndex ||
                (question.payload.alsoCorrectIndices ?? []).includes(index));
            const isChosen = draft.mcIndex === index;
            const state = !feedback
              ? null
              : isCorrectOption && isChosen
                ? ("correct" as const)
                : isCorrectOption
                  ? ("reveal" as const)
                  : isChosen && feedback.isCorrect === false
                    ? ("wrong" as const)
                    : null;
            return (
              <McOptionRow
                key={index}
                index={index}
                total={question.payload.options.length}
                label={option}
                selected={isChosen}
                disabled={disabled || (disabledMcIndexes?.has(index) ?? false)}
                feedback={state}
                feedbackKey={feedback?.signalKey}
                feedbackSeal={
                  state === "correct"
                    ? t("sessionViva.correctSeal")
                    : state === "reveal"
                      ? t("sessionViva.revealSeal")
                      : state === "wrong"
                        ? t("sessionViva.wrongSeal")
                        : undefined
                }
                onSelect={selectMc}
                testID={"question-option-" + index}
              />
            );
          })}
        </View>
      );
    case "true_false": {
      const tfState = (value: boolean) =>
        !feedback
          ? null
          : question.payload.correct === value && draft.tfValue === value
            ? ("correct" as const)
            : question.payload.correct === value
              ? ("reveal" as const)
              : draft.tfValue === value && feedback.isCorrect === false
                ? ("wrong" as const)
                : null;
      const tfSeal = (value: boolean) =>
        tfState(value) === "correct"
          ? t("sessionViva.correctSeal")
          : tfState(value) === "reveal"
            ? t("sessionViva.revealSeal")
            : tfState(value) === "wrong"
              ? t("sessionViva.wrongSeal")
              : undefined;
      return (
        <View style={altStyles.tfRow} accessibilityRole="radiogroup">
          <TfOptionRow
            value
            position={{ index: 0, total: 2 }}
            label={t("practice.trueLabel")}
            icon="check"
            feedback={tfState(true)}
            feedbackKey={feedback?.signalKey}
            feedbackSeal={tfSeal(true)}
            selected={draft.tfValue === true}
            disabled={disabled || disabledTfValue === true}
            onSelect={selectTf}
            testID="question-option-true"
          />
          <TfOptionRow
            value={false}
            position={{ index: 1, total: 2 }}
            label={t("practice.falseLabel")}
            icon="close"
            feedback={tfState(false)}
            feedbackKey={feedback?.signalKey}
            feedbackSeal={tfSeal(false)}
            selected={draft.tfValue === false}
            disabled={disabled || disabledTfValue === false}
            onSelect={selectTf}
            testID="question-option-false"
          />
        </View>
      );
    }
    case "essay":
      return (
        <TextField
          value={draft.essayText}
          onChangeText={(essayText) => onChange({ ...draft, essayText })}
          placeholder={t("practice.essayWritePlaceholder")}
          icon="pencil"
          multiline
          editable={!disabled}
        />
      );
    case "matching":
      return (
        <View style={styles.actions}>
          <Notice tone="primary" icon="gesture-tap" text={t("practice.matchingHint")} />
          {question.payload.pairs.map((pair, leftIndex) => (
            <View key={leftIndex} style={styles.subCard}>
              <RichText text={pair.left} style={styles.alternative} />
              <View style={styles.rowActions} accessibilityRole="radiogroup">
                {matchingOrder.map((rightIndex, positionIndex) => {
                  const right = question.payload.pairs[rightIndex];
                  if (!right) return null;
                  return (
                    <Chip
                      key={rightIndex}
                      accessibilityRole="radio"
                      position={{ index: positionIndex, total: matchingOrder.length }}
                      label={right.right}
                      icon="link-variant"
                      size="small"
                      selected={draft.matching[leftIndex] === rightIndex}
                      onPress={
                        disabled
                          ? undefined
                          : () =>
                              onChange({
                                ...draft,
                                matching: assignMatch(draft.matching, leftIndex, rightIndex),
                              })
                      }
                    />
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      );
    case "fill_blank": {
      const segments = fillBlankSegments(question.payload.text);
      const rendered = segments
        .map((segment, index) =>
          index < segments.length - 1
            ? `${segment}(${t("practice.blankLabel", { number: index + 1 })})`
            : segment,
        )
        .join("");
      return (
        <View style={styles.actions}>
          <View style={styles.subCard}>
            <RichText text={rendered} style={styles.prompt} />
          </View>
          {question.payload.answers.map((_, index) => (
            <TextField
              key={index}
              value={draft.fillValues[index] ?? ""}
              onChangeText={(value) => {
                const fillValues = [...draft.fillValues];
                fillValues[index] = value;
                onChange({ ...draft, fillValues });
              }}
              label={t("practice.blankLabel", { number: index + 1 })}
              placeholder={t("practice.blankAnswerPlaceholder", { number: index + 1 })}
              icon="pencil"
              editable={!disabled}
            />
          ))}
        </View>
      );
    }
  }
});

type OptionFeedback = "correct" | "wrong" | "reveal" | null;

const McOptionRow = memo(function McOptionRow({
  index,
  total,
  label,
  selected,
  disabled,
  feedback,
  feedbackKey,
  feedbackSeal,
  onSelect,
  testID,
}: {
  index: number;
  total: number;
  label: string;
  selected: boolean;
  disabled: boolean;
  feedback: OptionFeedback;
  feedbackKey: string | number | undefined;
  feedbackSeal: string | undefined;
  onSelect: (index: number) => void;
  testID?: string;
}) {
  const onPress = useCallback(() => onSelect(index), [index, onSelect]);
  return (
    <OptionRow
      label={label}
      position={{ index, total }}
      badge={String.fromCharCode(65 + index)}
      selected={selected}
      disabled={disabled}
      feedback={feedback}
      feedbackKey={feedbackKey}
      feedbackSeal={feedbackSeal}
      onPress={onPress}
      testID={testID}
    />
  );
});

const TfOptionRow = memo(function TfOptionRow({
  value,
  position,
  label,
  icon,
  selected,
  disabled,
  feedback,
  feedbackKey,
  feedbackSeal,
  onSelect,
  testID,
}: {
  value: boolean;
  position: { index: number; total: number };
  label: string;
  icon: "check" | "close";
  selected: boolean;
  disabled: boolean;
  feedback: OptionFeedback;
  feedbackKey: string | number | undefined;
  feedbackSeal: string | undefined;
  onSelect: (value: boolean) => void;
  testID?: string;
}) {
  const onPress = useCallback(() => onSelect(value), [value, onSelect]);
  return (
    <OptionRow
      flex
      label={label}
      position={position}
      icon={icon}
      selected={selected}
      disabled={disabled}
      feedback={feedback}
      feedbackKey={feedbackKey}
      feedbackSeal={feedbackSeal}
      onPress={onPress}
      testID={testID}
    />
  );
});

/** Alternative cards: tighter 8dp stack (package 2A). */
const altStyles = StyleSheet.create({
  list: { gap: 8 },
  tfRow: { flexDirection: "row", gap: 8 },
});

/**
 * The gabarito for a question, shown after answering.
 * `subjectName` (when the caller knows it) gates the optional
 * goStudy support diagram: keyword + subject must agree.
 */
export function AnswerKeyView({
  question,
  subjectName,
}: {
  question: Question;
  subjectName?: string | null | undefined;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  // Annulled slot: there is no gabarito — never show a fake
  // correct alternative in review.
  if (isAnnulledQuestion(question)) {
    return (
      <Notice
        origin="static"
        tone="warning"
        icon="alert-circle-outline"
        text={t("practice.pastExams.annulledAnswerKey")}
      />
    );
  }
  const lines: string[] = [];
  switch (question.type) {
    case "multiple_choice":
      lines.push(
        question.payload.correctIndex === null
          ? ""
          : [question.payload.correctIndex, ...(question.payload.alsoCorrectIndices ?? [])]
              .map((index) => question.payload.options[index] ?? "")
              .filter(Boolean)
              .join("  ·  "),
      );
      break;
    case "true_false":
      lines.push(t(question.payload.correct ? "practice.trueLabel" : "practice.falseLabel"));
      break;
    case "essay":
      lines.push(question.payload.expectedAnswer);
      if (question.payload.rubric) lines.push(question.payload.rubric);
      break;
    case "matching":
      for (const pair of question.payload.pairs) {
        lines.push(`${pair.left} → ${pair.right}`);
      }
      break;
    case "fill_blank":
      question.payload.answers.forEach((accepted, index) => {
        lines.push(`${t("practice.blankLabel", { number: index + 1 })}: ${accepted.join(" / ")}`);
      });
      break;
  }
  const styles = StyleSheet.create({
    container: {
      backgroundColor: theme.colors.successContainer,
      borderRadius: theme.shape.large,
      padding: theme.spacing.md,
      gap: theme.spacing.sm,
    },
    header: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    title: {
      flex: 1,
      color: theme.colors.onSuccessContainer,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    line: {
      color: theme.colors.onSuccessContainer,
      fontSize: typography.questionAlternative,
      lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
    },
  });
  const diagramId = matchSupportDiagram({
    prompt: question.prompt,
    subjectName,
    area: question.area,
  });
  const microAnimation = matchMicroAnimation({
    prompt: question.prompt,
    subjectName,
    area: question.area,
    diagramId,
  });
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Icon name="key-variant" size={22} color={theme.colors.onSuccessContainer} />
          <Text style={styles.title} accessibilityRole="header">
            {t("practice.answerKey")}
          </Text>
        </View>
        {lines.map((line, index) => (
          <RichText key={index} text={line} style={styles.line} maxImageHeight={220} />
        ))}
        {/* R2.3: post-answer only (this view never renders pre-attempt). */}
        <ReadAloudButton text={lines.join(". ")} title={t("practice.answerKey")} />
      </View>
      {/* R2.13: commentary with origin label (official/AI/user),
          provenance lines stripped; cached tutor explanations
          included. Post-answer only, like the gabarito above. */}
      <CommentaryView question={question} />
      {/* Piloto A support diagram: original goStudy art, simplified,
          labeled not-official. Only here (post-answer), never in
          booklet rendering; conservative keyword+subject match. */}
      {diagramId ? <SupportDiagramView diagramId={diagramId} /> : null}
      {/* Piloto B/D micro-animation: conservative keyword+subject
          match (quadratic via its support diagram, MRU × MRUV via
          its own matcher; a competing diagram match suppresses
          it), only here post-answer. Poster/static first, no
          autoplay, MP4 downloads on explicit tap. */}
      {microAnimation ? <MicroAnimationView meta={microAnimation} /> : null}
    </View>
  );
}

interface GradeResultViewProps {
  isCorrect: boolean | null;
  score: number | null;
  /**
   * Pilot D3: live grading is "action" (Pilot A banner);
   * review/result lists pass "static" so opening the review
   * never replays fades or haptics per entry.
   */
  origin?: "static" | "action";
}

/** Correct / incorrect / partial verdict: container + icon + text. */
export function GradeResultView({ isCorrect, score, origin = "action" }: GradeResultViewProps) {
  const { t } = useTranslation();
  const locale = useUiStore((state) => state.locale);
  if (isCorrect === true) {
    return (
      <Notice
        tone="success"
        icon="check-circle"
        text={t("practice.resultCorrect")}
        origin={origin}
        feedbackSignal="correct"
      />
    );
  }
  if (score !== null && score > 0) {
    return (
      <Notice
        tone="warning"
        icon="alert-circle"
        text={t("practice.resultPartial", { score: formatPercent(score, locale) })}
        origin={origin}
      />
    );
  }
  if (isCorrect === false) {
    // Sessão viva: soft amber + warning haptic, never harsh red.
    return (
      <Notice
        tone="warning"
        icon="alert-circle-outline"
        text={t("practice.resultIncorrect")}
        origin={origin}
        feedbackSignal="wrong"
      />
    );
  }
  return null;
}
