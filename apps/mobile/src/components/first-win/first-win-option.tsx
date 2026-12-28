/**
 * Primeira vitória alternative (animation package E4, pilot
 * approved by Gabriel): the hand-rendered first-session option
 * gets the SAME press + selection pop as main practice's
 * OptionRow — `usePressMotion({ kind: "pill", haptic:
 * "selection" })` (press pill, selection haptic on touch) and
 * the pre-attempt selection pop (+selection-token deviation,
 * spring `pop` via resolveMotion) — instead of swapping
 * color/border in one dry frame. Minimal route chosen over
 * swapping in the whole OptionRow: this card keeps its exact
 * approved geometry (56dp, letter, seals, labels), so zero
 * pixels change at rest; only the finger now gets an answer.
 *
 * Answer-hidden rule untouched: press/pop respond to the
 * finger, never to content. `showCorrect`/`showWrong` are
 * computed by the session only after `result !== null`, and
 * the pop only fires pre-attempt (`disabled` = result shown).
 *
 * Reduced motion vs weak phone stay separate, exactly as
 * OptionRow: reduced = no sink (effectivePressScale -> 1,
 * opacity fade capped at 80ms by usePressMotion) and no pop,
 * selection carried by border/background + radio state;
 * low-end = press stays, pop drops, return is the short
 * timing inside usePressMotion instead of the spring.
 */
import { memo, useEffect, useMemo, useRef } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";
import { Text } from "../app-text";

import { usePressMotion, useReducedMotion } from "../../motion";
import { resolveMotion } from "../../motion-logic";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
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
  /** True once the attempt is graded (result shown): no press/haptic/pop. */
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
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  // Identical call to main practice's OptionRow (shared.tsx).
  const press = usePressMotion({ kind: "pill", haptic: "selection" });
  const pop = useRef(new Animated.Value(1)).current;
  const wasSelected = useRef(selected);
  useEffect(() => {
    // Selection pop, pre-attempt only — same guard shape as
    // OptionRow (`!feedback` there, `!disabled` here): reduced
    // keeps the static border/background, low-end drops the
    // spring but keeps the press.
    if (selected && !wasSelected.current && !disabled && !reduced && !lowEnd) {
      const selectionMotion = resolveMotion(theme.motion, "selection", {
        reducedMotion: reduced,
      });
      pop.setValue(1 + selectionMotion.maxScaleDeviation);
      const animation = Animated.spring(pop, {
        toValue: 1,
        ...selectionMotion.spring,
        useNativeDriver: true,
      });
      animation.start();
      wasSelected.current = selected;
      return () => animation.stop();
    }
    wasSelected.current = selected;
  }, [disabled, lowEnd, pop, reduced, selected, theme]);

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
            transform: [...press.style.transform, { scale: pop }],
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
