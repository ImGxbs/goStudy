import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { Text } from "./app-text";

import { useTheme, useTypography } from "../theme-context";
import { notifyKeyboardChromeFocus } from "../ux/keyboard-chrome";
import { GlassSurface } from "./glass-surface";
import { useAreaSurface } from "./gradient-surface";
import { Icon, type IconName } from "./icon";
import { useScreenScroll, type MeasurableNode } from "./screen";

interface TextFieldProps extends Omit<TextInputProps, "style" | "placeholderTextColor"> {
  label: string;
  helper?: string | undefined;
  error?: string | undefined;
  icon?: IconName | undefined;
}

/**
 * Guided form field: visible label above, helper/error text below
 * (error also announced via accessibility live region), filled
 * rounded container, at least 56dp tall. Placeholder is a hint only,
 * never the only label.
 */
export function TextField({
  label,
  helper,
  error,
  icon,
  onFocus,
  onBlur,
  multiline,
  numberOfLines,
  scrollEnabled,
  textAlignVertical,
  ...inputProps
}: TextFieldProps) {
  const theme = useTheme();
  const typography = useTypography();
  const area = useAreaSurface();
  const screenScroll = useScreenScroll();
  const containerRef = useRef<MeasurableNode | null>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const [focused, setFocused] = useState(false);
  // M7: focusing any field (essay, annotation, search, edits,
  // photo transcription, settings) scrolls it fully above the
  // keyboard; the caller's onFocus still runs.
  const handleFocus: NonNullable<TextInputProps["onFocus"]> = (event) => {
    setFocused(true);
    // Pilot D2: focus fires before the keyboard rises, so the
    // island/FAB/pill start leaving with it instead of riding up
    // over the field and unmounting in a dry cut at DidShow.
    notifyKeyboardChromeFocus();
    screenScroll?.scrollToField(containerRef.current);
    onFocus?.(event);
  };
  const handleBlur: NonNullable<TextInputProps["onBlur"]> = (event) => {
    setFocused(false);
    onBlur?.(event);
  };
  // Multiline cap: an essay-length value used to grow the field
  // without bound, pushing the submit CTA under the keyboard (and
  // the scroll-to-focused math then aligned the field top, hiding
  // the CTA entirely). Cap at ~8 lines / 200dp and scroll inside
  // the field instead; the caret stays visible via the native
  // internal scroll, and the CTA remains reachable below.
  const lineHeight = typography.body * typography.lineHeightMultiplier;
  const multilineMinHeight = Math.round(lineHeight * Math.max(3, numberOfLines ?? 3));
  const multilineMaxHeight = Math.min(200, Math.round(lineHeight * 8));
  const styles = StyleSheet.create({
    container: { gap: theme.spacing.xs },
    label: {
      color: area
        ? area.onContainer
        : theme.components.expressive
          ? theme.colors.onSurfaceVariant
          : theme.colors.onSurface,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: theme.components.expressive ? "500" : "700",
    },
    field: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: multiline ? "flex-start" : "center",
      gap: theme.spacing.sm,
      // MD3 filled text field: surfaceContainerHighest, extraSmall
      // radius; Liquid Glass: translucent glass field; others keep
      // their large-radius filled container.
      backgroundColor: theme.components.expressive
        ? theme.colors.surfaceContainer
        : theme.colors.surfaceContainerHighest,
      borderRadius: theme.components.expressive
        ? multiline
          ? theme.shape.extraLargeIncreased
          : theme.components.textFieldRadius
        : theme.components.textFieldStyle === "borderless"
          ? // One UI 9.0: pill search field, large-radius form field.
            multiline
            ? theme.shape.large
            : theme.shape.full
          : theme.components.cardStyle === "tonal"
            ? theme.shape.extraSmall
            : theme.shape.large,
      borderCurve: theme.effects.cornerCurve,
      // Borderless at rest; focus/error draw the ring below so
      // the boundary is never carried by fill color alone.
      borderWidth: theme.components.expressive ? 2 : 1,
      // outline, not outlineVariant: the variant measured
      // 1.2-1.8:1 against the card (field boundary invisible in
      // daylight). Focus/error recolor the same 1dp border, so
      // nothing shifts layout.
      borderColor: error
        ? theme.colors.error
        : focused
          ? theme.colors.primary
          : theme.components.expressive || theme.components.textFieldStyle === "borderless"
            ? "transparent"
            : theme.effects.translucent
              ? theme.colors.glassBorder
              : theme.colors.outline,
      overflow: "hidden" as const,
      paddingHorizontal: theme.spacing.md,
    },
    input: {
      flex: 1,
      minWidth: 0,
      color: theme.colors.onSurface,
      fontFamily: typography.fontFamily,
      fontSize: typography.body,
      lineHeight,
      paddingVertical: theme.spacing.sm,
      ...(multiline ? { minHeight: multilineMinHeight, maxHeight: multilineMaxHeight } : null),
    },
    helper: {
      color: area ? area.onContainerMuted : theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      lineHeight: typography.caption * typography.lineHeightMultiplier,
    },
    // On a gradient the semantic red fails AA; bold onContainer +
    // live region + error border carry the signal instead.
    error: {
      color: area ? area.onContainer : theme.colors.error,
      fontSize: typography.caption,
      lineHeight: typography.caption * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
  });
  return (
    <View
      ref={(node) => {
        containerRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.container}
      collapsable={false}
    >
      <Text style={styles.label}>{label}</Text>
      {/* Whole 56dp field focuses the input, not just the text
          area (padding/icon taps were dead zones). */}
      <Pressable accessible={false} onPress={() => inputRef.current?.focus()}>
        <GlassSurface style={styles.field} intensityScale={0.8}>
          {icon ? (
            <View style={multiline ? { paddingTop: theme.spacing.sm } : undefined}>
              <Icon
                name={icon}
                size={20}
                color={
                  theme.components.expressive
                    ? theme.colors.onSurfaceVariant
                    : theme.colors.onSurfaceMuted
                }
              />
            </View>
          ) : null}
          <TextInput
            ref={inputRef}
            {...inputProps}
            multiline={multiline}
            numberOfLines={numberOfLines}
            scrollEnabled={multiline ? (scrollEnabled ?? true) : scrollEnabled}
            textAlignVertical={textAlignVertical ?? (multiline ? "top" : undefined)}
            onFocus={handleFocus}
            onBlur={handleBlur}
            style={styles.input}
            placeholderTextColor={theme.colors.onSurfaceMuted}
            accessibilityLabel={label}
            accessibilityHint={error ?? helper}
            aria-invalid={error ? true : undefined}
          />
        </GlassSurface>
      </Pressable>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : helper ? (
        <Text style={styles.helper}>{helper}</Text>
      ) : null}
    </View>
  );
}
