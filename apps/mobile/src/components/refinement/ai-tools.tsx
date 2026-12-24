/**
 * Refinement 1 AI study tool panels (R1.8 summary, R1.10 tutor +
 * Socratic hint). Automation-first: one tap generates (keyless by
 * default), repeats come from the local cache offline, every result
 * is labeled AI, and errors are honest typed messages with retry.
 * Flashcard backs stay hidden until the student taps to reveal.
 */
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  isAIError,
  type ExplanationDraft,
  type HintDraft,
  type SummaryDraft,
} from "@study-platform/ai";
import type { Attempt, Question } from "@study-platform/core";

import {
  saveSummaryAsNote,
  saveSummaryFlashcards,
  socraticHintWithAi,
  summarizeWithAi,
  tutorExplainWithAi,
  type AiToolResult,
} from "../../refinement/ai-tools-service";
import { aiErrorMessageKey } from "../../services/ai-logic";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { useUiStore } from "../../store/ui-store";
import { useTheme } from "../../theme-context";
import { canShowTutor, recallOmissions } from "../../learning-science/slice4-logic";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { IconButton } from "../icon-button";
import { TextField } from "../text-field";
import { Notice, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { ReadAloudButton } from "./read-aloud";
import { profileModuleIcon } from "../../knowledge-web/knowledge-icons";

/** Localized, honest AI error (rate limit, offline, missing key...). */
export function aiErrorText(error: unknown, t: (key: string) => string): string {
  if (isAIError(error)) return t(aiErrorMessageKey(error.code));
  return t("ai.errorUnavailable");
}

function AiLabels({ fromCache }: { fromCache: boolean }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  return (
    <View style={styles.rowActions}>
      <Chip label={t("aiTools.aiLabel")} icon="robot-outline" tone="primary" />
      {fromCache ? <Chip label={t("aiTools.cachedLabel")} icon="check" tone="success" /> : null}
    </View>
  );
}

/* R1.8 summary ---------------------------------------------------------- */

export interface SummaryPanelProps {
  scope: "lesson" | "module";
  id: string;
  subjectId: string | null;
  subjectName: string;
  topicId: string | null;
  topicName: string | null;
  title: string;
  submoduleNames?: string[];
  lessonTitles?: string[];
  description?: string | null;
  onSaved?: (() => void) | undefined;
}

export function SummaryPanel(props: SummaryPanelProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AiToolResult<SummaryDraft> | null>(null);
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(new Set());
  const [saved, setSaved] = useState<string | null>(null);
  // Slice 4 recall-before-summary: brief optional recall first,
  // then the summary shows what was omitted. Skippable, never a
  // gate; the recall text stays on the device.
  const [recallStep, setRecallStep] = useState(false);
  const [recallText, setRecallText] = useState("");
  const [submittedRecall, setSubmittedRecall] = useState<string | null>(null);
  const abort = useAbortOnUnmount();

  const generate = async (force: boolean) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const result = await summarizeWithAi({
        scope: props.scope,
        id: props.id,
        subjectName: props.subjectName,
        topicName: props.topicName,
        title: props.title,
        submoduleNames: props.submoduleNames ?? [],
        lessonTitles: props.lessonTitles ?? [],
        description: props.description ?? null,
        locale,
        force,
        signal: abort.start(),
      });
      setOutcome(result);
      setRevealed(new Set());
      // Automatic AI: summary flashcards + note save themselves
      // (de-duplicated in the service). No manual save step.
      try {
        await Promise.all([
          saveSummaryFlashcards(
            result.result,
            {
              subjectId: props.subjectId,
              subjectName: props.subjectName,
              topicId: props.topicId,
              topicName: props.topicName,
            },
            { providerId: result.providerId, model: result.model },
          ),
          saveSummaryAsNote(result.result, props.subjectId, {
            keyPoints: t("aiTools.summaryKeyPoints"),
            formulas: t("aiTools.summaryFormulas"),
            studyTip: t("aiTools.summaryStudyTip"),
          }),
        ]);
        setSaved(t("aiTools.summaryAutoSaved"));
        props.onSaved?.();
      } catch (error) {
        // Summary still shows; saving is best-effort infrastructure.
        logBestEffortFailure("summary_auto_save_failed", error);
      }
    } catch (caught) {
      if (!isCancellation(caught)) setError(aiErrorText(caught, t));
    } finally {
      setBusy(false);
    }
  };

  const draft = outcome?.result ?? null;
  const omissions =
    draft && submittedRecall ? recallOmissions(submittedRecall, draft.keyPoints) : null;
  return (
    <View style={styles.actions}>
      {!draft && !recallStep ? (
        <AppButton
          label={t("aiTools.summaryButton")}
          icon="robot-outline"
          variant="tonal"
          busy={busy}
          onPress={() => setRecallStep(true)}
        />
      ) : null}
      {recallStep && !draft ? (
        <Card>
          <View style={styles.actions}>
            <SectionHeader title={t("learningScience.recallTitle")} icon="lightbulb-outline" />
            <Text style={styles.body}>
              {t("learningScience.recallBody", { title: props.title })}
            </Text>
            <TextField
              label={t("learningScience.recallTitle")}
              value={recallText}
              onChangeText={setRecallText}
              placeholder={t("learningScience.recallPlaceholder")}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />
            {/* Stacked: half-width labels ("Comparar com o resumo")
                wrap syllable by syllable inside card padding. */}
            <AppButton
              label={t("learningScience.recallCompare")}
              icon="check"
              variant="primary"
              busy={busy}
              disabled={recallText.trim().length === 0}
              onPress={() => {
                setSubmittedRecall(recallText.trim());
                void generate(false);
              }}
            />
            <AppButton
              label={t("learningScience.recallSkip")}
              icon="chevron-right"
              variant="ghost"
              busy={busy}
              onPress={() => {
                setSubmittedRecall(null);
                void generate(false);
              }}
            />
          </View>
        </Card>
      ) : null}
      {busy ? (
        <View style={styles.rowActions}>
          <ActivityIndicator color={theme.colors.primary} size="small" />
          <Text style={[styles.body, { flex: 1, minWidth: 0 }]} accessibilityLiveRegion="polite">
            {t("aiTools.summaryGenerating")}
          </Text>
        </View>
      ) : null}
      {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
      {draft && outcome ? (
        <Card>
          <View style={styles.actions}>
            <SectionHeader
              title={draft.title}
              icon={
                props.scope === "module"
                  ? profileModuleIcon(props.subjectName, props.topicName ?? props.title)
                  : "text-box-outline"
              }
            />
            <AiLabels fromCache={outcome.fromCache} />
            <Text style={styles.caption}>{t("aiTools.summaryBasedOn")}</Text>
            <RichText text={draft.overview} style={styles.body} />
            {/* R2.3: summary read-aloud; flashcard backs never included. */}
            <ReadAloudButton
              text={[
                draft.title,
                draft.overview,
                ...draft.keyPoints,
                ...draft.formulas.map((formula) => [formula.label, formula.expression].join(": ")),
                draft.studyTip,
              ]
                .filter(Boolean)
                .join(". ")}
              title={draft.title}
            />
            <SectionHeader title={t("aiTools.summaryKeyPoints")} icon="lightbulb-outline" />
            {draft.keyPoints.map((point, index) => (
              <RichText key={index} text={["•", point].join(" ")} style={styles.body} />
            ))}
            {omissions !== null ? (
              omissions.length > 0 ? (
                <View style={styles.actions}>
                  <SectionHeader
                    title={t("learningScience.recallOmissionsTitle")}
                    icon="alert-circle-outline"
                  />
                  <Text style={styles.caption}>{t("learningScience.recallOmissionsBody")}</Text>
                  {omissions.map((point, index) => (
                    <RichText key={index} text={["•", point].join(" ")} style={styles.body} />
                  ))}
                </View>
              ) : (
                <Notice
                  tone="success"
                  icon="check-circle-outline"
                  text={t("learningScience.recallComplete")}
                />
              )
            ) : null}
            {draft.formulas.length > 0 ? (
              <>
                <SectionHeader title={t("aiTools.summaryFormulas")} icon="function-variant" />
                {draft.formulas.map((formula, index) => (
                  <RichText
                    key={index}
                    text={[formula.label, formula.expression].join(": ")}
                    style={styles.label}
                  />
                ))}
              </>
            ) : null}
            {draft.studyTip ? (
              <RichText
                text={[t("aiTools.summaryStudyTip"), draft.studyTip].join(" ")}
                style={styles.body}
              />
            ) : null}
            <SectionHeader title={t("aiTools.summaryFlashcardsTitle")} icon="cards-outline" />
            {draft.flashcards.map((card, index) => (
              <View key={index} style={styles.subCard}>
                <RichText text={card.front} style={styles.label} />
                {revealed.has(index) ? (
                  <RichText text={card.back} style={styles.body} />
                ) : (
                  <AppButton
                    label={t("ai.showAnswerSpoiler")}
                    icon="eye-outline"
                    variant="ghost"
                    onPress={() => setRevealed((previous) => new Set(previous).add(index))}
                  />
                )}
              </View>
            ))}
            {saved ? <Notice tone="success" icon="check" text={saved} /> : null}
            <View style={styles.rowActions}>
              <AppButton
                label={t("aiTools.regenerate")}
                icon="refresh"
                variant="ghost"
                busy={busy}
                onPress={() => void generate(true)}
              />
            </View>
          </View>
        </Card>
      ) : null}
    </View>
  );
}

/* R1.10 tutor (post-answer) ---------------------------------------------- */

export interface TutorPanelProps {
  question: Question;
  attempt: Attempt | null;
  subjectName: string;
  topicName: string | null;
}

export function TutorPanel({ question, attempt, subjectName, topicName }: TutorPanelProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [busyMode, setBusyMode] = useState<"explain_error" | "simple" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<
    (AiToolResult<ExplanationDraft> & { mode: "explain_error" | "simple" }) | null
  >(null);
  const abort = useAbortOnUnmount();

  const labels = { trueLabel: t("practice.trueLabel"), falseLabel: t("practice.falseLabel") };
  const busyExplain = busyMode === "explain_error";
  const busySimple = busyMode === "simple";
  const explain = async (mode: "explain_error" | "simple") => {
    setBusyMode(mode);
    setError(null);
    try {
      const result = await tutorExplainWithAi({
        question,
        attempt,
        mode,
        subjectName,
        topicName,
        labels,
        locale,
        signal: abort.start(),
      });
      setOutcome({ ...result, mode });
    } catch (caught) {
      if (!isCancellation(caught)) setError(aiErrorText(caught, t));
    } finally {
      setBusyMode(null);
    }
  };

  // Slice 4 guardrail: the tutor explains only after an attempt —
  // it never substitutes the student's own try.
  if (!canShowTutor(attempt)) return null;
  return (
    <View style={styles.actions}>
      {/* Stacked: "Explicar como se eu tivesse 12 anos" cannot fit a
          half-width button without mid-word wraps at font 1.3. */}
      <AppButton
        label={t(
          attempt && attempt.isCorrect === false
            ? "aiTools.tutorExplainError"
            : "aiTools.tutorExplain",
        )}
        icon="robot-outline"
        variant="tonal"
        busy={busyExplain}
        onPress={() => void explain("explain_error")}
      />
      <AppButton
        label={t("aiTools.tutorSimple")}
        icon="lightbulb-outline"
        variant="tonal"
        busy={busySimple}
        onPress={() => void explain("simple")}
      />
      {busyMode ? (
        <View style={styles.rowActions}>
          <ActivityIndicator color={theme.colors.primary} size="small" />
          <Text style={[styles.body, { flex: 1, minWidth: 0 }]} accessibilityLiveRegion="polite">
            {t("aiTools.tutorGenerating")}
          </Text>
        </View>
      ) : null}
      {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
      {outcome ? (
        <Card>
          <View style={styles.actions}>
            <SectionHeader
              title={t(
                outcome.mode === "simple" ? "aiTools.tutorSimpleTitle" : "aiTools.tutorTitle",
              )}
              icon="robot-outline"
            />
            <AiLabels fromCache={outcome.fromCache} />
            <RichText text={outcome.result.explanation} style={styles.body} />
            <ReadAloudButton
              text={[outcome.result.explanation, ...outcome.result.keyPoints].join(". ")}
              title={t("aiTools.tutorTitle")}
            />
            {outcome.result.keyPoints.length > 0 ? (
              <>
                <SectionHeader title={t("aiTools.tutorKeyPoints")} icon="lightbulb-outline" />
                {outcome.result.keyPoints.map((point, index) => (
                  <RichText key={index} text={["•", point].join(" ")} style={styles.body} />
                ))}
              </>
            ) : null}
          </View>
        </Card>
      ) : null}
    </View>
  );
}

/* R1.10 Socratic hint (pre-answer, opt-in, answer-free) ------------------- */

export interface HintPanelProps extends TutorPanelProps {
  /**
   * Slice 4 guardrail: the student attempts first (any draft,
   * even a guess), then hints escalate. When false the panel only
   * explains that order instead of offering a hint.
   */
  hasAttemptDraft?: boolean;
  /** Highest ladder level reached, recorded on the attempt. */
  onHintLevel?: ((level: number) => void) | undefined;
  /**
   * Slice 1 question screen: quiet lightbulb icon in the caller's
   * icon row; hints/errors expand on a full-width line below.
   * The attempt-first guardrail becomes a tap-to-read notice.
   */
  iconOnly?: boolean | undefined;
}

export function HintPanel({
  question,
  subjectName,
  topicName,
  hasAttemptDraft = true,
  onHintLevel,
  iconOnly = false,
}: HintPanelProps) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hints, setHints] = useState<AiToolResult<HintDraft>[]>([]);
  const [showAttemptFirst, setShowAttemptFirst] = useState(false);
  const abort = useAbortOnUnmount();

  const labels = { trueLabel: t("practice.trueLabel"), falseLabel: t("practice.falseLabel") };
  const nextLevel = Math.min(3, hints.length + 1) as 1 | 2 | 3;
  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await socraticHintWithAi({
        question,
        subjectName,
        topicName,
        labels,
        locale,
        level: nextLevel,
        signal: abort.start(),
      });
      setHints((previous) => [...previous, result]);
      onHintLevel?.(nextLevel);
    } catch (caught) {
      if (isCancellation(caught)) return;
      setError(
        isAIError(caught) && caught.message.includes("revealed")
          ? t("aiTools.hintDiscarded")
          : aiErrorText(caught, t),
      );
    } finally {
      setBusy(false);
    }
  };

  if (!hasAttemptDraft && hints.length === 0) {
    if (iconOnly) {
      return (
        <>
          <IconButton
            icon="lightbulb-outline"
            label={t("aiTools.hintButton")}
            selected={showAttemptFirst}
            onPress={() => setShowAttemptFirst((previous) => !previous)}
          />
          {showAttemptFirst ? (
            <View style={{ width: "100%" }}>
              <Notice
                tone="primary"
                icon="lightbulb-outline"
                text={t("learningScience.hintAttemptFirst")}
              />
            </View>
          ) : null}
        </>
      );
    }
    return (
      <Notice
        tone="primary"
        icon="lightbulb-outline"
        text={t("learningScience.hintAttemptFirst")}
      />
    );
  }
  if (iconOnly) {
    return (
      <>
        <IconButton
          icon={hints.length > 0 ? "lightbulb" : "lightbulb-outline"}
          label={
            hints.length === 0
              ? t("aiTools.hintButton")
              : hints.length < 3
                ? t("learningScience.hintNextLevel", { level: nextLevel })
                : t("learningScience.hintLadderDone")
          }
          selected={hints.length > 0}
          busy={busy}
          onPress={() => {
            if (hints.length < 3 && !busy) void ask();
          }}
        />
        {busy || error || hints.length > 0 ? (
          <View style={[styles.actions, { width: "100%" }]}>
            {busy ? (
              <View style={styles.rowActions}>
                <ActivityIndicator color={theme.colors.primary} size="small" />
                <Text
                  style={[styles.body, { flex: 1, minWidth: 0 }]}
                  accessibilityLiveRegion="polite"
                >
                  {t("aiTools.hintGenerating")}
                </Text>
              </View>
            ) : null}
            {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
            {hints.map((outcome, index) => (
              <Card key={index}>
                <View style={styles.actions}>
                  <SectionHeader
                    title={t("learningScience.hintLevelLabel", { level: index + 1 })}
                    icon="lightbulb-outline"
                  />
                  <AiLabels fromCache={outcome.fromCache} />
                  <RichText text={outcome.result.hint} style={styles.body} />
                  <RichText text={outcome.result.guidingQuestion} style={styles.label} />
                </View>
              </Card>
            ))}
            {hints.length >= 3 ? (
              <Notice tone="primary" icon="check" text={t("learningScience.hintLadderDone")} />
            ) : null}
          </View>
        ) : null}
      </>
    );
  }
  return (
    <View style={styles.actions}>
      {hints.length < 3 ? (
        <AppButton
          label={
            hints.length === 0
              ? t("aiTools.hintButton")
              : t("learningScience.hintNextLevel", { level: nextLevel })
          }
          icon="lightbulb-outline"
          variant="ghost"
          busy={busy}
          onPress={() => void ask()}
        />
      ) : (
        <Notice tone="primary" icon="check" text={t("learningScience.hintLadderDone")} />
      )}
      {busy ? (
        <View style={styles.rowActions}>
          <ActivityIndicator color={theme.colors.primary} size="small" />
          <Text style={[styles.body, { flex: 1, minWidth: 0 }]} accessibilityLiveRegion="polite">
            {t("aiTools.hintGenerating")}
          </Text>
        </View>
      ) : null}
      {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
      {hints.map((outcome, index) => (
        <Card key={index}>
          <View style={styles.actions}>
            <SectionHeader
              title={t("learningScience.hintLevelLabel", { level: index + 1 })}
              icon="lightbulb-outline"
            />
            <AiLabels fromCache={outcome.fromCache} />
            <RichText text={outcome.result.hint} style={styles.body} />
            <RichText text={outcome.result.guidingQuestion} style={styles.label} />
          </View>
        </Card>
      ))}
    </View>
  );
}
