/**
 * Question stem card, exact print geometry (generator
 * screen_questao at PW920 / 2.23): surface card radius 20,
 * padding 18, stem in reading type (17sp regular, 1.47 line
 * height) — never title size, so alternatives arrive sooner
 * (Gabriel, 2026-12-22). Meta (print chips / meta line) renders
 * above the card, not inside it.
 *
 * Perf: plain token surface — no Entrance cascade, glass blur or
 * shadow per question — and memoized so session timer ticks do
 * not re-render the stem.
 */
import { memo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useTheme, useTypography } from "../../theme-context";
import { RichText } from "../rich-text";
import { splitStemParagraphs } from "./question-typography-logic";

interface QuestionStemCardProps {
  prompt: string;
  /** Chips/meta line above the card (subject/topic/origin). */
  meta?: ReactNode;
  /** Footer content under the stem (e.g. read-aloud). */
  children?: ReactNode;
}

export const QuestionStemCard = memo(function QuestionStemCard({
  prompt,
  meta,
  children,
}: QuestionStemCardProps) {
  const theme = useTheme();
  const typography = useTypography();
  const paragraphs = splitStemParagraphs(prompt);
  return (
    <View style={styles.wrap}>
      {meta ? <View>{meta}</View> : null}
      <View style={[styles.card, { backgroundColor: theme.colors.surfaceContainerLow }]}>
        {paragraphs.map((paragraph, index) =>
          paragraph.kind === "baseText" ? (
            <View
              key={index}
              style={[
                styles.baseTextBlock,
                {
                  backgroundColor: theme.colors.surfaceContainerHigh,
                  borderLeftColor: theme.areas.ai.accent,
                },
              ]}
            >
              <RichText
                text={paragraph.text}
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.questionBaseText,
                  lineHeight: typography.questionBaseText * typography.readingLineHeightMultiplier,
                  fontWeight: "400",
                }}
              />
            </View>
          ) : (
            <RichText
              key={index}
              text={paragraph.text}
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.questionStem,
                lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
                fontWeight: "400",
              }}
              accessibilityRole={index === 0 ? "header" : undefined}
            />
          ),
        )}
        {children}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 22 },
  card: {
    borderRadius: 20,
    padding: 18,
    gap: 12,
  },
  baseTextBlock: {
    borderRadius: 16,
    borderLeftWidth: 3,
    padding: 14,
  },
});
