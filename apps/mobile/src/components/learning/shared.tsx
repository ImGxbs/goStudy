/**
 * Shared Practice-tab building blocks (Stage 5, One UI pass): token
 * styles, guided text fields, chip pickers, feedback notices and
 * large selectable option rows. Theme tokens only, font scale
 * respected, every interactive element at least 48dp with an
 * accessibility label, and meaning never carried by color alone
 * (selected/feedback states always pair icon + text).
 *
 * The TextField/ChipRow props are unchanged from the original API
 * (other sections import them); they now render through the shared
 * design-system components.
 */
import { memo, useEffect, useMemo, useRef } from "react";
import { Alert, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { dedupeOptionsByValue } from "../option-dedupe";
import { useTranslation } from "react-i18next";

import {
  isEditedOfficialCopy,
  isUnofficialQuestion,
  questionSourceName,
  type Question,
} from "@study-platform/core";

import { expandedOriginLabel, questionOriginKey } from "../../services/discovery-logic";

import { FeedbackPulse, usePressMotion, useReducedMotion } from "../../motion";
import { resolveMotion } from "../../motion-logic";
import { DrawnCheck, GlowSweep } from "../../session/session-viva";
import { ANSWER_CHOREOGRAPHY } from "../../session/session-viva-logic";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import {
  radioAccessibilityState,
  spokenLabel,
  validRadioPosition,
  type RadioPosition,
} from "../accessibility-logic";
import { Chip } from "../chip";
import { MetaLine, QuestionMetaLine, UnofficialBadge } from "../meta-line";
import { ICON_SIZES, registryIcon } from "../icon-registry";
import { RHYTHM, typeRoles } from "../ui-rhythm";
import { richTextPlain } from "../../services/rich-text-logic";
import { Icon, type IconName } from "../icon";
import { RichText } from "../rich-text";
import { TextField as DesignTextField } from "../text-field";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

/** The text/layout styles every learning section shares. */
export function useLearningStyles() {
  const theme = useTheme();
  const typography = useTypography();
  // Memoized: StyleSheet.create on every render gave every style
  // prop a new identity, defeating memo() on rows/chips/buttons
  // below and re-registering ~30 styles per keystroke/scroll frame
  // in the flashcard deck.
  return useMemo(
    () =>
      StyleSheet.create({
        sections: { gap: theme.spacing.md },
        footerNote: { color: theme.colors.onSurfaceMuted, fontSize: 12, lineHeight: 17 },
        /** Hub stack: 32dp between sections (Direction A rhythm). */
        sectionStack: { gap: RHYTHM.sectionGap },
        body: {
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
        },
        label: {
          color: theme.colors.onSurface,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "600",
        },
        heading: {
          color: theme.colors.onSurface,
          fontSize: typography.heading,
          lineHeight: typography.heading * typography.lineHeightMultiplier,
          fontWeight: "700",
        },
        /**
         * Question stem: long-form reading type (16-18sp, medium),
         * never the display/title tier — a texto-base stem at title
         * size filled the whole screen (Gabriel, 2026-12-22).
         */
        prompt: {
          color: theme.colors.onSurface,
          fontSize: typography.questionStem,
          lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
          fontWeight: "500",
        },
        /** Texto-base / quoted passage inside a stem: one step down. */
        baseText: {
          color: theme.colors.onSurface,
          fontSize: typography.questionBaseText,
          lineHeight: typography.questionBaseText * typography.readingLineHeightMultiplier,
          fontWeight: "400",
        },
        /** Answer alternative text. */
        alternative: {
          color: theme.colors.onSurface,
          fontSize: typography.questionAlternative,
          lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
          fontWeight: "500",
        },
        caption: {
          color: theme.colors.onSurfaceMuted,
          ...typeRoles(typography).meta,
          fontVariant: ["tabular-nums"] as const,
        },
        meta: {
          color: theme.colors.primary,
          fontSize: typography.label,
          fontWeight: "600" as const,
          fontVariant: ["tabular-nums"] as const,
        },
        success: { color: theme.colors.success, fontSize: typography.body, fontWeight: "700" },
        error: { color: theme.colors.error, fontSize: typography.body, fontWeight: "700" },
        warning: { color: theme.colors.warning, fontSize: typography.body, fontWeight: "700" },
        input: {
          borderWidth: 1,
          borderColor: theme.colors.outline,
          borderRadius: theme.shape.medium,
          padding: theme.spacing.md,
          color: theme.colors.onSurface,
          fontSize: typography.body,
          minHeight: 48,
        },
        actions: { gap: theme.spacing.sm },
        rowActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
        /**
         * Two-column card/button grid row (hub cards, grade buttons).
         * minWidth: 0 on both row and items: without it a long button
         * label's intrinsic min-content width starves its sibling and
         * the sibling's label wraps syllable-by-syllable.
         */
        gridRow: { flexDirection: "row", gap: theme.spacing.sm, minWidth: 0 },
        gridItem: { flex: 1, flexShrink: 1, minWidth: 0 },
        /** Inset sub-card inside a Card (options, pairs, review entries). */
        subCard: {
          backgroundColor: theme.colors.surfaceVariant,
          borderRadius: theme.shape.large,
          padding: theme.spacing.md,
          gap: theme.spacing.sm,
        },
        divider: { height: 1, backgroundColor: theme.colors.divider },
      }),
    [theme, typography],
  );
}

interface TextFieldProps {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  /** Visible label; defaults to the placeholder text. */
  label?: string;
  helper?: string;
  error?: string;
  icon?: IconName | undefined;
  multiline?: boolean;
  numeric?: boolean;
  editable?: boolean;
  autoFocus?: boolean;
  testID?: string;
}

/** Guided field: visible label above, helper/error below. */
export function TextField({
  value,
  onChangeText,
  placeholder,
  label,
  helper,
  error,
  icon,
  multiline = false,
  numeric = false,
  editable = true,
  autoFocus = false,
  testID,
}: TextFieldProps) {
  return (
    <DesignTextField
      testID={testID}
      label={label ?? placeholder}
      helper={helper}
      error={error}
      icon={icon}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      multiline={multiline}
      numberOfLines={multiline ? 3 : undefined}
      textAlignVertical={multiline ? "top" : undefined}
      editable={editable}
      autoFocus={autoFocus}
      keyboardType={numeric ? "numeric" : "default"}
    />
  );
}

export interface ChipOption {
  value: string;
  label: string;
  icon?: IconName | undefined;
}

interface ChipRowProps {
  label?: string;
  options: ChipOption[];
  /** Selected option value; null = none selected. */
  selected: string | null;
  onSelect: (value: string) => void;
}

/**
 * Wrapping row of selectable chips (subject/topic/type pickers,
 * filters). Selected = filled container + check icon + state.
 */
export function ChipRow({ label, options, selected, onSelect }: ChipRowProps) {
  const styles = useLearningStyles();
  // Duplicate option values (e.g. two subjects resolving to the same
  // id) collided on key={option.value} — first occurrence wins.
  const uniqueOptions = dedupeOptionsByValue(options);
  return (
    <View style={styles.actions}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.rowActions} accessibilityRole="radiogroup">
        {uniqueOptions.map((option, index) => (
          <Chip
            key={option.value}
            accessibilityRole="radio"
            position={{ index, total: uniqueOptions.length }}
            label={option.label}
            icon={option.icon}
            selected={selected === option.value}
            onPress={() => onSelect(option.value)}
          />
        ))}
      </View>
    </View>
  );
}

export type NoticeTone = "primary" | "success" | "warning" | "error";

interface NoticeProps {
  tone: NoticeTone;
  icon: IconName;
  text: string;
  /** Override the feedback choreography (soft-amber wrong answer). */
  feedbackSignal?: "correct" | "wrong" | null | undefined;
  /**
   * Direction A: informational notices demote to a caption line
   * (icon + muted text, no container) so banners mean feedback.
   * Defaults to "caption" for tone="primary", "banner" otherwise.
   */
  emphasis?: "banner" | "caption" | undefined;
  /** Inline recovery action (e.g. retry) — never a native Alert. */
  actionLabel?: string | undefined;
  onAction?: (() => void | Promise<void>) | undefined;
}

/**
 * Feedback banner: tinted container + icon + text (never color
 * alone), announced politely to assistive tech. Informational
 * (primary) notices render as a quiet caption line by default;
 * errors that can be retried carry the retry inline here.
 */
export function Notice({
  tone,
  icon,
  text,
  feedbackSignal,
  emphasis,
  actionLabel,
  onAction,
}: NoticeProps) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "selection" });
  const caption = (emphasis ?? (tone === "primary" ? "caption" : "banner")) === "caption";
  const palette = {
    primary: { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
    success: { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer },
    warning: { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer },
    error: { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer },
  }[tone];
  const styles = StyleSheet.create({
    container: caption
      ? {
          flexDirection: "row" as const,
          alignItems: "center" as const,
          gap: theme.spacing.xs,
          paddingVertical: theme.spacing.xs,
        }
      : {
          flexDirection: "row" as const,
          alignItems: "center" as const,
          gap: theme.spacing.sm,
          backgroundColor: palette.bg,
          borderRadius: theme.shape.large,
          padding: theme.spacing.md,
        },
    text: caption
      ? {
          flex: 1,
          flexShrink: 1,
          minWidth: 0,
          color: theme.colors.onSurfaceMuted,
          ...typeRoles(typography).meta,
        }
      : {
          flex: 1,
          flexShrink: 1,
          minWidth: 0,
          color: palette.fg,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "600" as const,
        },
    action: {
      minHeight: 48,
      minWidth: 48,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: theme.spacing.xs,
      paddingHorizontal: theme.spacing.sm,
    },
    actionLabel: {
      color: caption ? theme.colors.primary : palette.fg,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "800" as const,
    },
  });
  // Pilot A: a banner informs, it does not compete with the option
  // gesture — correct fades in delayed, wrong stays static with
  // the amber seal (shake lives on the option alone).
  const signal =
    feedbackSignal === "correct"
      ? "banner-correct"
      : feedbackSignal === "wrong"
        ? "banner-wrong"
        : feedbackSignal !== undefined
          ? null
          : tone === "success"
            ? "banner-correct"
            : tone === "error"
              ? "banner-wrong"
              : null;
  return (
    <FeedbackPulse signal={signal} signalKey={text}>
      <View style={styles.container} accessibilityLiveRegion="polite">
        <Icon
          name={icon}
          size={caption ? ICON_SIZES.meta : ICON_SIZES.feature}
          color={caption ? theme.colors.onSurfaceMuted : palette.fg}
        />
        <Text style={styles.text}>{text}</Text>
        {actionLabel && onAction ? (
          <Pressable
            {...press.handlers}
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
          >
            <Animated.View style={[styles.action, press.style]}>
              <Icon
                name={registryIcon("retry")}
                size={ICON_SIZES.meta}
                color={caption ? theme.colors.primary : palette.fg}
              />
              <Text style={styles.actionLabel}>{actionLabel}</Text>
            </Animated.View>
          </Pressable>
        ) : null}
      </View>
    </FeedbackPulse>
  );
}

export type OptionFeedbackState = "correct" | "wrong" | "reveal" | null;

interface OptionRowProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Leading icon (true/false); a letter badge is used otherwise. */
  icon?: IconName | undefined;
  /** Short badge text, e.g. the option letter. */
  badge?: string;
  /** Grow to share a row (true/false side by side). */
  flex?: boolean;
  /**
   * Sessão viva post-attempt choreography. ONLY set after the
   * attempt is recorded — never pre-attempt (answers stay hidden):
   * correct = drawn check + bounce + green glow sweep; wrong =
   * damped shake + soft amber; reveal = the correct alternative
   * pulses exactly once after a miss.
   */
  feedback?: OptionFeedbackState;
  /** Distinguishes repeated feedback on the same row. */
  feedbackKey?: string | number | undefined;
  /** Text seal paired with feedback color (never color alone). */
  feedbackSeal?: string | undefined;
  testID?: string | undefined;
  /**
   * Position inside the single-choice group (slice 4): TalkBack
   * announces "alternativa 2 de 5" with the radio role + checked
   * state. Spoken only — zero visual change.
   */
  position?: RadioPosition | undefined;
}

/**
 * Answer alternative row, exact print geometry (generator
 * screen_questao at PW920 / 2.23): 59dp tall, radius 20, padding
 * 16, 32dp letter circle (ELEV outline, violet when selected),
 * reading-type label (bold when selected) and the "selecionada"
 * label on the selected row — selection is never color alone.
 * Unselected sits on the surface card color; selected lifts to
 * the ELEV tier with a 1dp violet outline. Post-attempt feedback
 * states keep their seal + icon (never shown pre-attempt).
 *
 * Perf: memoized (callers pass stable onPress), geometry lives in
 * a module StyleSheet, no gradient-border/PressGlow overlays per
 * row; press/selection/feedback motion is native-driver only.
 */
export const OptionRow = memo(function OptionRow({
  label,
  selected,
  onPress,
  disabled = false,
  icon,
  badge,
  flex = false,
  feedback = null,
  feedbackKey,
  feedbackSeal,
  testID,
  position,
}: OptionRowProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Pilot A: low-end is not reduced. Reduced swaps to the static
  // seal/border; low-end keeps the meaning with cheaper timing
  // (no spring, shorter reveal) instead of losing it.
  const reduced = reducedMotion;
  const press = usePressMotion({ kind: "pill", haptic: "selection" });
  const pop = useRef(new Animated.Value(1)).current;
  const shakeX = useRef(new Animated.Value(0)).current;
  const wasSelected = useRef(selected);
  const previousFeedback = useRef<OptionFeedbackState>(null);
  useEffect(() => {
    if (selected && !wasSelected.current && !feedback && !reduced && !lowEnd) {
      pop.setValue(
        1 + resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).maxScaleDeviation,
      );
      const animation = Animated.spring(pop, {
        toValue: 1,
        ...resolveMotion(theme.motion, "selection", { reducedMotion: reduced }).spring,
        useNativeDriver: true,
      });
      animation.start();
      wasSelected.current = selected;
      return () => animation.stop();
    }
    wasSelected.current = selected;
  }, [feedback, lowEnd, pop, reduced, selected, theme]);
  useEffect(() => {
    if (!feedback || previousFeedback.current === feedback || reduced) {
      previousFeedback.current = feedback;
      return;
    }
    previousFeedback.current = feedback;
    const decelerate = Easing.bezier(
      theme.motion.curve.decelerate[0],
      theme.motion.curve.decelerate[1],
      theme.motion.curve.decelerate[2],
      theme.motion.curve.decelerate[3],
    );
    if (feedback === "wrong") {
      // The one shake: option only, 200ms token (5 x 40ms).
      const animation = Animated.sequence(
        ANSWER_CHOREOGRAPHY.errorShakeOffsets.map((toValue) =>
          Animated.timing(shakeX, {
            toValue,
            duration:
              resolveMotion(theme.motion, "shake", { reducedMotion: reduced }).durationMs /
              ANSWER_CHOREOGRAPHY.errorShakeOffsets.length,
            easing: decelerate,
            useNativeDriver: true,
          }),
        ),
      );
      animation.start();
      return () => animation.stop();
    }
    const feedbackMotion = resolveMotion(theme.motion, "feedback", {
      reducedMotion: reduced,
    });
    pop.setValue(
      feedback === "correct" ? 1 - feedbackMotion.maxScaleDeviation / (lowEnd ? 2 : 1) : 1,
    );
    const animation =
      feedback === "correct"
        ? lowEnd
          ? Animated.timing(pop, {
              toValue: 1,
              duration: 200,
              easing: decelerate,
              useNativeDriver: true,
            })
          : Animated.spring(pop, {
              toValue: 1,
              ...feedbackMotion.spring,
              useNativeDriver: true,
            })
        : // Reveal: 240ms pulse, decelerate on BOTH halves (the old
          // ease-in return started slow exactly where it should
          // settle). Low-end shortens to 160ms.
          Animated.sequence([
            Animated.timing(pop, {
              toValue: ANSWER_CHOREOGRAPHY.revealPulseTo,
              duration: (lowEnd ? 160 : ANSWER_CHOREOGRAPHY.revealPulseMs) / 2,
              easing: decelerate,
              useNativeDriver: true,
            }),
            Animated.timing(pop, {
              toValue: 1,
              duration: (lowEnd ? 160 : ANSWER_CHOREOGRAPHY.revealPulseMs) / 2,
              easing: decelerate,
              useNativeDriver: true,
            }),
          ]);
    animation.start();
    return () => animation.stop();
  }, [feedback, feedbackKey, lowEnd, pop, reduced, shakeX, theme]);
  const palette =
    feedback === "correct" || feedback === "reveal"
      ? {
          bg: theme.colors.successContainer,
          fg: theme.colors.onSuccessContainer,
          border: theme.colors.success,
          badgeBg: theme.colors.success,
          badgeFg: theme.colors.background,
        }
      : feedback === "wrong"
        ? {
            // Soft amber, never harsh red.
            bg: theme.colors.warningContainer,
            fg: theme.colors.onWarningContainer,
            border: theme.colors.warning,
            badgeBg: theme.colors.warning,
            badgeFg: theme.colors.background,
          }
        : {
            // Print: surface row, ELEV selected row + violet
            // outline, ELEV letter circle, violet selected circle.
            // Package 2A: every alternative is a visible card in
            // every theme (the old surface tone vanished into the
            // background on Material/One UI screenshots).
            bg: selected ? theme.colors.primaryContainer : theme.colors.surfaceContainer,
            fg: selected
              ? theme.colors.onPrimaryContainer
              : disabled
                ? theme.colors.onSurfaceMuted
                : theme.colors.onSurface,
            border: selected ? theme.colors.islandSelected : theme.colors.outlineVariant,
            badgeBg: selected ? theme.colors.islandSelected : theme.colors.surfaceContainerHigh,
            badgeFg: selected ? theme.colors.onIslandSelected : theme.colors.onSurface,
          };
  const radioPosition = validRadioPosition(position);
  // Radio semantics carry selection (TalkBack: "selecionado"/
  // checked), so the spoken label no longer repeats the visible
  // "selecionada" tag; position + post-attempt seal stay spoken.
  const accessibilityLabel = spokenLabel([
    badge ? `${badge}) ${richTextPlain(label) || label}` : richTextPlain(label) || label,
    radioPosition ? t("practice.alternativePosition", radioPosition) : null,
    feedback && feedbackSeal ? feedbackSeal : null,
  ]);
  return (
    <Pressable
      testID={testID}
      {...(disabled ? {} : press.handlers)}
      style={flex ? optionStyles.flex : undefined}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={radioAccessibilityState(selected, disabled)}
    >
      <Animated.View
        style={[
          optionStyles.row,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            transform: [...press.style.transform, { scale: pop }, { translateX: shakeX }],
            opacity: press.style.opacity,
          },
          flex ? optionStyles.flex : null,
        ]}
      >
        {feedback === "correct" ? (
          <GlowSweep color={theme.colors.success} signalKey={feedbackKey} />
        ) : null}
        <View
          style={[
            optionStyles.badge,
            { backgroundColor: palette.badgeBg, borderColor: theme.colors.outline },
          ]}
        >
          {icon ? (
            <Icon name={icon} size={18} color={palette.badgeFg} />
          ) : (
            <Text style={[optionStyles.badgeText, { color: palette.badgeFg }]}>{badge ?? ""}</Text>
          )}
        </View>
        <View style={optionStyles.labelWrap}>
          <RichText
            text={label}
            maxImageHeight={220}
            style={{
              color: palette.fg,
              fontSize: typography.questionAlternative,
              lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
              fontWeight: selected || feedback ? "700" : "400",
            }}
          />
          {feedback && feedbackSeal ? (
            <Text style={[optionStyles.seal, { color: palette.fg }]}>{feedbackSeal}</Text>
          ) : null}
        </View>
        {feedback === "correct" || feedback === "reveal" ? (
          <DrawnCheck color={theme.colors.success} signalKey={feedbackKey} />
        ) : feedback === "wrong" ? (
          <Icon name="alert-circle-outline" size={24} color={theme.colors.warning} />
        ) : selected ? (
          <View style={optionStyles.selectedMark}>
            <Icon name="check-circle" size={20} color={theme.colors.islandSelected} />
            <Text style={[optionStyles.selectedLabel, { color: theme.colors.onPrimaryContainer }]}>
              {t("practice.selectedLabel")}
            </Text>
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
});

const optionStyles = StyleSheet.create({
  flex: { flex: 1, flexShrink: 1, minWidth: 0 },
  row: {
    minHeight: 59,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: "hidden",
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 15, fontWeight: "700" },
  labelWrap: { flex: 1, flexShrink: 1, minWidth: 0, gap: 2 },
  seal: { fontSize: 12, fontWeight: "800" },
  selectedMark: { alignItems: "center", gap: 2 },
  selectedLabel: { fontSize: 12, fontWeight: "700" },
});

/**
 * Print question chips (screen_questao): subject chip filled
 * violet, topic + origin chips ELEV with outline — 27dp tall,
 * 12sp bold, 8dp gap. Unofficial sources keep their distinct
 * warning label instead of a plain origin chip (never quiet).
 */
export function QuestionChips({
  question,
  subject,
  topic,
  extra,
}: {
  question: Question;
  subject?: string | null | undefined;
  topic?: string | null | undefined;
  extra?: string | null | undefined;
}) {
  const theme = useTheme();
  const origin = useOriginLabel(question);
  const unofficialLabel = useUnofficialLabel(question);
  const chips: { label: string; selected: boolean; icon?: IconName | undefined }[] = [];
  if (subject)
    chips.push({ label: subject, selected: true, icon: profileSubjectIcon({ name: subject }) });
  if (topic)
    chips.push({
      label: topic,
      selected: false,
      icon: subject ? profileModuleIcon(subject, topic) : undefined,
    });
  if (!unofficialLabel && origin) chips.push({ label: origin, selected: false });
  if (extra) chips.push({ label: extra, selected: false });
  if (chips.length === 0 && !unofficialLabel) return null;
  return (
    <View style={chipStyles.row}>
      {chips.map((chip, chipIndex) => (
        <View
          key={[chip.label, chipIndex].join(":")}
          style={[
            chipStyles.chip,
            chip.selected
              ? { backgroundColor: theme.colors.islandSelected, borderColor: "transparent" }
              : {
                  backgroundColor: theme.colors.surfaceContainerHigh,
                  borderColor: theme.colors.outline,
                },
          ]}
        >
          {chip.icon ? (
            <Icon
              name={chip.icon}
              size={13}
              color={chip.selected ? theme.colors.onIslandSelected : theme.colors.onSurface}
            />
          ) : null}
          <Text
            style={[
              chipStyles.label,
              { color: chip.selected ? theme.colors.onIslandSelected : theme.colors.onSurface },
            ]}
          >
            {chip.label}
          </Text>
        </View>
      ))}
      {unofficialLabel ? <UnofficialBadge label={unofficialLabel} /> : null}
    </View>
  );
}

const chipStyles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 27,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  label: { fontSize: 12, fontWeight: "700" },
});

// AnswerPill lives in ../answer-pill (slice 1: the Screen shell
// pins it above the island); re-exported for existing imports.
export { AnswerPill } from "../answer-pill";

/** Print note under the alternatives, pre-answer only. */
export function AnswerHiddenNote() {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Text
      testID="answer-hidden-note"
      style={[noteStyles.note, { color: theme.colors.onSurfaceMuted }]}
    >
      {t("practice.answerHiddenNote")}
    </Text>
  );
}

const noteStyles = StyleSheet.create({
  note: { fontSize: 13, lineHeight: 18 },
});

/**
 * Destructive-action confirmation: the existing handler only runs
 * after the user confirms with the danger-styled button.
 */
export function confirmDestructive(options: {
  title: string;
  message: string;
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
}): void {
  Alert.alert(options.title, options.message, [
    { text: options.cancelLabel, style: "cancel" },
    { text: options.confirmLabel, style: "destructive", onPress: options.onConfirm },
  ]);
}

/**
 * Unofficial-bank label ("Não oficial · Open Trivia DB") or null.
 * Unofficial sources are marked everywhere a question appears —
 * bank, session, result/review, solve panel — with distinct
 * warning styling, never as quiet caption text (Gabriel,
 * 2026-12-23).
 */
export function useUnofficialLabel(question: Question): string | null {
  const { t } = useTranslation();
  if (!isUnofficialQuestion(question)) return null;
  const source = questionSourceName(question);
  return source ? t("provenance.unofficialSource", { source }) : t("provenance.unofficial");
}

/**
 * Question origin as meta text (Direction A chip diet; name kept
 * for existing call sites): banca + year for expanded-bank
 * questions ("FUVEST 2023"), otherwise the source label (ENEM,
 * AI, imported, your bank). Unofficial-bank questions render the
 * distinct warning badge instead. Attribution is always visible,
 * never only in the explanation. Prefer QuestionMeta where
 * subject/topic/difficulty are also shown.
 */
export function OriginChip({ question }: { question: Question }) {
  const { t } = useTranslation();
  const unofficialLabel = useUnofficialLabel(question);
  if (unofficialLabel) return <UnofficialBadge label={unofficialLabel} />;
  const label = expandedOriginLabel(question) ?? t(questionOriginKey(question));
  return (
    <MetaLine
      parts={[
        label,
        // R2.10: an edited official question is labeled as an
        // edited copy; the attribution above is always retained.
        isEditedOfficialCopy(question) ? t("refinement2.editedCopy") : null,
      ]}
    />
  );
}

/** Origin label text for QuestionMetaLine composition. */
export function useOriginLabel(question: Question): string {
  const { t } = useTranslation();
  const unofficialLabel = useUnofficialLabel(question);
  if (unofficialLabel) return unofficialLabel;
  const label = expandedOriginLabel(question) ?? t(questionOriginKey(question));
  return isEditedOfficialCopy(question) ? `${label} · ${t("refinement2.editedCopy")}` : label;
}

const QUESTION_DIFFICULTY_KEYS = {
  easy: "practice.difficultyEasy",
  medium: "practice.difficultyMedium",
  hard: "practice.difficultyHard",
} as const;

/**
 * Whole question meta as one caption line (Direction A):
 * "Matemática · Funções · COTIL 2018 · Média" with a difficulty
 * dot. Subject/topic names come from the caller (it owns the
 * catalog); origin + difficulty resolve here so every surface
 * (bank rows, solve panel, practice session) reads identically.
 */
export function QuestionMeta({
  question,
  subject,
  topic,
  extra,
}: {
  question: Question;
  subject?: string | null | undefined;
  topic?: string | null | undefined;
  extra?: string | null | undefined;
}) {
  const { t } = useTranslation();
  const origin = useOriginLabel(question);
  const unofficialLabel = useUnofficialLabel(question);
  return (
    <QuestionMetaLine
      subject={subject}
      topic={topic}
      origin={unofficialLabel ? null : origin}
      unofficialLabel={unofficialLabel}
      difficulty={question.difficulty}
      difficultyLabel={t(QUESTION_DIFFICULTY_KEYS[question.difficulty])}
      extra={extra}
    />
  );
}
