/**
 * Slice 4 confidence capture + calibration feedback.
 * "Chutei / Tenho certeza" is one optional tap, never blocking:
 * the confirm button works with no selection, and tapping the
 * selected chip again clears it. Post-answer, high-confidence
 * errors get contrastive feedback (hypercorrection), lucky
 * guesses are told they return to confirm mastery.
 */
import { useEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Attempt, Question } from "@study-platform/core";

import { calibrationKind } from "../../learning-science/slice4-logic";
import { chosenAnswerText, correctAnswerText } from "../../refinement/ai-tools-logic";
import { useReducedMotion } from "../../motion";
import { ANSWER_CHOREOGRAPHY } from "../../session/session-viva-logic";
import { useTheme } from "../../theme-context";
import { Chip } from "../chip";
import { IconButton } from "../icon-button";
import { Notice, useLearningStyles } from "../learning/shared";

export type ConfidenceValue = "guess" | "sure" | null;

export function ConfidenceChips({
  value,
  onChange,
  disabled = false,
  iconOnly = false,
}: {
  value: ConfidenceValue;
  onChange: (value: ConfidenceValue) => void;
  disabled?: boolean;
  /**
   * Slice 1 question screen: two quiet icon buttons in the
   * caller's icon row; the prompt + choice ride the accessibility
   * labels, selected pairs filled icon + surface + state.
   */
  iconOnly?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  // Pilot P4: confidence surfaces by fade + a 4dp rise on
  // mount (named chips and iconOnly alike), never blocking
  // Responder. The layout is the caller's — chips mount with
  // the question and leave with the feedback cascade, so no
  // reserved slot is claimed here. Reduced: 80ms crossfade.
  const entrance = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(entrance, {
      toValue: 1,
      duration: reducedMotion ? 80 : ANSWER_CHOREOGRAPHY.confidenceFadeMs,
      easing: Easing.bezier(
        theme.motion.curve.decelerate[0],
        theme.motion.curve.decelerate[1],
        theme.motion.curve.decelerate[2],
        theme.motion.curve.decelerate[3],
      ),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
    // Entrance runs once on mount; theme changes don't replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrance]);
  if (disabled) return null;
  if (iconOnly) {
    return (
      <Animated.View
        testID={["confidence", "chips"].join("-")}
        style={{
          flexDirection: "row",
          gap: theme.spacing.sm,
          opacity: entrance,
          transform: [
            {
              translateY: entrance.interpolate({
                inputRange: [0, 1],
                outputRange: [reducedMotion ? 0 : ANSWER_CHOREOGRAPHY.confidenceRiseDp, 0],
              }),
            },
          ],
        }}
      >
        <IconButton
          icon={value === "guess" ? "help-circle" : "help-circle-outline"}
          label={[t("learningScience.confidencePrompt"), t("learningScience.confidenceGuess")].join(
            " ",
          )}
          selected={value === "guess"}
          onPress={() => onChange(value === "guess" ? null : "guess")}
        />
        <IconButton
          icon={value === "sure" ? "check-circle" : "check-circle-outline"}
          label={[t("learningScience.confidencePrompt"), t("learningScience.confidenceSure")].join(
            " ",
          )}
          selected={value === "sure"}
          onPress={() => onChange(value === "sure" ? null : "sure")}
        />
      </Animated.View>
    );
  }
  return (
    <Animated.View
      testID={["confidence", "chips"].join("-")}
      style={[
        styles.actions,
        {
          opacity: entrance,
          transform: [
            {
              translateY: entrance.interpolate({
                inputRange: [0, 1],
                outputRange: [reducedMotion ? 0 : ANSWER_CHOREOGRAPHY.confidenceRiseDp, 0],
              }),
            },
          ],
        },
      ]}
    >
      <Text style={styles.caption}>{t("learningScience.confidencePrompt")}</Text>
      <View style={styles.rowActions}>
        <Chip
          label={t("learningScience.confidenceGuess")}
          icon="help-circle-outline"
          selected={value === "guess"}
          onPress={() => onChange(value === "guess" ? null : "guess")}
        />
        <Chip
          label={t("learningScience.confidenceSure")}
          icon="check-circle-outline"
          selected={value === "sure"}
          onPress={() => onChange(value === "sure" ? null : "sure")}
        />
      </View>
    </Animated.View>
  );
}

/** Post-answer calibration feedback; renders nothing without signal. */
export function CalibrationFeedback({
  question,
  attempt,
}: {
  question: Question;
  attempt: Attempt;
}) {
  const { t } = useTranslation();
  const kind = calibrationKind(attempt.confidence ?? null, attempt.isCorrect);
  if (kind === "none") return null;
  const labels = { trueLabel: t("practice.trueLabel"), falseLabel: t("practice.falseLabel") };
  if (kind === "hypercorrection") {
    const text = [
      t("learningScience.hypercorrectionTitle"),
      t("learningScience.hypercorrectionBody", {
        chosen: chosenAnswerText(question, attempt.answer, labels) ?? "—",
        correct: correctAnswerText(question, labels),
      }),
    ].join(". ");
    return <Notice tone="warning" icon="alert-circle-outline" text={text} origin="action" />;
  }
  if (kind === "luckyGuess") {
    const text = [t("learningScience.luckyGuessTitle"), t("learningScience.luckyGuessBody")].join(
      " ",
    );
    return <Notice tone="primary" icon="lightbulb-outline" text={text} origin="action" />;
  }
  return (
    <Notice
      origin="action"
      tone={kind === "calibratedSure" ? "success" : "primary"}
      icon={kind === "calibratedSure" ? "check-circle-outline" : "information-outline"}
      text={t(
        kind === "calibratedSure" ? "learningScience.calibratedSure" : "learningScience.knownGap",
      )}
    />
  );
}
