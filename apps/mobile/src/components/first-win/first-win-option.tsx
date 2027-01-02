/**
 * Primeira vitória alternative (animation package E4, pilot
 * approved by Gabriel): the hand-rendered first-session option
 * gets the SAME flat answer-rank press as main practice's
 * OptionRow — `usePressMotion({ kind: "pill", hierarchy:
 * "answer", haptic: "selection" })`, timing in/out under
 * 200ms with no bounce (Pilot P4: answering is a sanctuary,
 * selection has no pop spring anywhere). Minimal route chosen
 * over swapping in the whole OptionRow: this card keeps its
 * exact approved geometry (56dp, letter, seals, labels), so
 * zero pixels change at rest; only the finger gets an answer.
 *
 * Answer-hidden rule untouched: the press responds to the
 * finger, never to content. `showCorrect`/`showWrong` are
 * computed by the session only after `result !== null`.
 *
 * Reduced motion vs weak phone stay separate, exactly as
 * OptionRow: reduced = no sink (effectivePressScale -> 1,
 * opacity fade capped at 80ms by usePressMotion), selection
 * carried by border/background + radio state; low-end = the
 * same flat timing press stays.
 */
import { memo, useMemo } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";
import { Text } from "../app-text";

import { usePressMotion } from "../../motion";
import { useTheme, useTypography } from "../../theme-context";
import { Icon } from "../icon";
import { RichText } from "../rich-text";

export interface FirstWinOptionProps {
  /** Option text (rich text, as before). */
  label: string;
  /** Leading letter badge, e.g. "A". */
  letter: string;
  selected: boolean;
  /** Post-attempt only: the session passes these solely with a result. */
  showCorrect: boolean;
  showWrong: boolean;
  /** True once the attempt is graded (result shown): no press/haptic. */
  disabled: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  testID?: string | undefined;
}

export const FirstWinOption = memo(function FirstWinOption({
  label,
  letter,
  selected,
  showCorrect,
  showWrong,
  disabled,
  onPress,
  accessibilityLabel,
  testID,
}: FirstWinOptionProps) {
  const theme = useTheme();
  const typography = useTypography();
  // Identical call to main practice's OptionRow (shared.tsx):
  // flat answer-rank press, no selection pop (Pilot P4).
  const press = usePressMotion({ kind: "pill", hierarchy: "answer", haptic: "selection" });

  const local = useMemo(
    () =>
      StyleSheet.create({
        option: {
          minHeight: 56,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.shape.medium,
          borderWidth: theme.effects.cardBorderWidth,
          borderColor: theme.colors.outlineVariant,
          backgroundColor: theme.colors.surfaceContainerLow,
        },
        optionSelected: {
          borderColor: theme.colors.primary,
          backgroundColor: theme.colors.surfaceVariant,
        },
        optionCorrect: { borderColor: theme.colors.success },
        optionWrong: { borderColor: theme.colors.error },
        optionLetter: {
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.body,
          fontWeight: "800",
        },
        optionText: {
          flex: 1,
          minWidth: 0,
          color: theme.colors.onSurface,
          fontSize: typography.questionAlternative,
          lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
        },
      }),
    [theme, typography],
  );

  return (
    <Pressable
      testID={testID}
      {...(disabled ? {} : press.handlers)}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected, disabled }}
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View
        testID={testID ? testID + "-surface" : undefined}
        style={[
          local.option,
          selected ? local.optionSelected : null,
          showCorrect ? local.optionCorrect : null,
          showWrong ? local.optionWrong : null,
          {
            transform: press.style.transform,
            opacity: press.style.opacity,
          },
        ]}
      >
        <Text style={local.optionLetter}>{letter}</Text>
        <RichText text={label} style={local.optionText} />
        {showCorrect ? (
          <Icon name="check-circle" size={24} color={theme.colors.success} />
        ) : showWrong ? (
          <Icon name="close-circle" size={24} color={theme.colors.error} />
        ) : null}
      </Animated.View>
    </Pressable>
  );
});
