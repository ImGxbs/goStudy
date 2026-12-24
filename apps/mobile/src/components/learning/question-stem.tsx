/**
 * Question stem card: neutral reading surface with a thin area
 * accent, one meta caption line (Direction A chip diet), and
 * reading-scale typography.
 *
 * Replaces the full-bleed gradient hero card that rendered stems
 * at title size (28sp bold) — a texto-base question filled the
 * screen and pushed alternatives below the fold (Gabriel,
 * 2026-12-22). Gradient is now only the accent strip; the stem
 * reads at 16-18sp medium with texto-base paragraphs one step
 * down in an inset block, so alternatives arrive sooner.
 */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useTheme, useTypography } from "../../theme-context";
import { Card } from "../card";
import { RichText } from "../rich-text";
import { splitStemParagraphs } from "./question-typography-logic";

interface QuestionStemCardProps {
  prompt: string;
  /** Meta caption line (subject/topic/origin + difficulty dot). */
  meta?: ReactNode;
  /** Footer content under the stem (e.g. read-aloud). */
  children?: ReactNode;
}

export function QuestionStemCard({ prompt, meta, children }: QuestionStemCardProps) {
  const theme = useTheme();
  const typography = useTypography();
  const area = theme.areas.practice;
  const paragraphs = splitStemParagraphs(prompt);
  const styles = StyleSheet.create({
    accent: {
      height: 4,
      borderRadius: theme.shape.full,
      backgroundColor: area.accent,
      alignSelf: "stretch",
    },
    metaRow: { flexDirection: "column", gap: theme.spacing.xs },
    stem: {
      color: theme.colors.onSurface,
      fontSize: typography.questionStem,
      lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
      fontWeight: "500",
    },
    baseTextBlock: {
      backgroundColor: theme.colors.surfaceVariant,
      borderRadius: theme.shape.large,
      borderLeftWidth: 3,
      borderLeftColor: area.accent,
      padding: theme.spacing.md,
    },
    baseText: {
      color: theme.colors.onSurface,
      fontSize: typography.questionBaseText,
      lineHeight: typography.questionBaseText * typography.readingLineHeightMultiplier,
      fontWeight: "400",
    },
  });
  return (
    <Card>
      <View style={styles.accent} />
      {meta ? <View style={styles.metaRow}>{meta}</View> : null}
      {paragraphs.map((paragraph, index) =>
        paragraph.kind === "baseText" ? (
          <View key={index} style={styles.baseTextBlock}>
            <RichText text={paragraph.text} style={styles.baseText} />
          </View>
        ) : (
          <RichText
            key={index}
            text={paragraph.text}
            style={styles.stem}
            accessibilityRole={index === 0 ? "header" : undefined}
          />
        ),
      )}
      {children}
    </Card>
  );
}
