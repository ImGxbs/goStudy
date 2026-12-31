/**
 * Question stem card: surface card, reading type, meta above.
 * Package 2B: support text over 600 chars folds to a 4-line
 * preview with "Ler texto completo"; the question itself always
 * stays visible under a "Pergunta" separator. Sibling questions
 * sharing the same base keep the open/closed state (module set
 * keyed by the base text), so a simulado range never re-folds
 * between questions. Short bases never fold.
 */
import { memo, useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { useTheme, useTypography } from "../../theme-context";
import { Icon } from "../icon";
import { RichText } from "../rich-text";
import {
  BASE_TEXT_PREVIEW_LINES,
  baseTextGroupKey,
  shouldFoldBaseText,
  splitStemParagraphs,
} from "./question-typography-logic";

interface QuestionStemCardProps {
  prompt: string;
  meta?: ReactNode;
  children?: ReactNode;
}

/** Bases the student opened this app session (sibling sharing). */
const openedBases = new Set<string>();

export const QuestionStemCard = memo(function QuestionStemCard({
  prompt,
  meta,
  children,
}: QuestionStemCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  // Lag fix (Gabriel, 2026-12-31): the exam timer re-renders
  // the session every second; re-splitting the stem and handing
  // RichText fresh style objects defeated its memo and re-parsed
  // rich/math text per tick.
  const paragraphs = useMemo(() => splitStemParagraphs(prompt), [prompt]);
  const foldable = shouldFoldBaseText(paragraphs);
  const groupKey = foldable ? baseTextGroupKey(paragraphs) : "";
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const expanded = !foldable || expandedKey === groupKey || openedBases.has(groupKey);
  const toggle = () => {
    if (expanded) {
      openedBases.delete(groupKey);
      setExpandedKey(null);
    } else {
      openedBases.add(groupKey);
      setExpandedKey(groupKey);
    }
  };
  const baseStyle = useMemo(
    () => ({
      color: theme.colors.onSurface,
      fontSize: typography.questionBaseText,
      lineHeight: typography.questionBaseText * typography.readingLineHeightMultiplier,
      fontWeight: "400" as const,
    }),
    [theme.colors.onSurface, typography],
  );
  const stemStyle = useMemo(
    () => ({
      color: theme.colors.onSurface,
      fontSize: typography.questionStem,
      lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
      fontWeight: "400" as const,
    }),
    [theme.colors.onSurface, typography],
  );
  let baseRendered = false;
  let separatorRendered = false;
  return (
    <View style={styles.wrap}>
      {meta ? <View>{meta}</View> : null}
      <View style={[styles.card, { backgroundColor: theme.colors.surfaceContainerLow }]}>
        {paragraphs.map((paragraph, index) => {
          if (paragraph.kind === "baseText") {
            const firstBase = !baseRendered;
            baseRendered = true;
            // Folded: only the first base paragraph previews;
            // the rest returns on expand (never lost).
            if (foldable && !expanded && !firstBase) return null;
            return (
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
                {foldable && firstBase ? (
                  <Text
                    style={[styles.baseLabel, { color: theme.colors.onSurfaceMuted }]}
                    accessibilityRole="header"
                  >
                    {t("practice.supportTextLabel")}
                  </Text>
                ) : null}
                <RichText
                  text={paragraph.text}
                  style={baseStyle}
                  numberOfLines={foldable && !expanded ? BASE_TEXT_PREVIEW_LINES : undefined}
                  imageTapToExpand
                />
                {foldable && firstBase ? (
                  <Pressable
                    onPress={toggle}
                    accessibilityRole="button"
                    accessibilityLabel={
                      expanded ? t("practice.supportTextCollapse") : t("practice.supportTextExpand")
                    }
                    accessibilityState={{ expanded }}
                    style={styles.toggle}
                    hitSlop={4}
                  >
                    <Text style={[styles.toggleLabel, { color: theme.colors.primary }]}>
                      {expanded
                        ? t("practice.supportTextCollapse")
                        : t("practice.supportTextExpand")}
                    </Text>
                    <Icon
                      name={expanded ? "chevron-up" : "chevron-down"}
                      size={20}
                      color={theme.colors.primary}
                    />
                  </Pressable>
                ) : null}
              </View>
            );
          }
          const showSeparator = foldable && baseRendered && !separatorRendered;
          if (showSeparator) separatorRendered = true;
          return (
            <View key={index} style={styles.instruction}>
              {showSeparator ? (
                <View style={styles.separatorRow}>
                  <View
                    style={[styles.separatorLine, { backgroundColor: theme.colors.outlineVariant }]}
                  />
                  <Text style={[styles.baseLabel, { color: theme.colors.onSurfaceMuted }]}>
                    {t("practice.questionLabel")}
                  </Text>
                  <View
                    style={[styles.separatorLine, { backgroundColor: theme.colors.outlineVariant }]}
                  />
                </View>
              ) : null}
              <RichText
                text={paragraph.text}
                style={stemStyle}
                accessibilityRole={index === 0 ? "header" : undefined}
                imageTapToExpand
              />
            </View>
          );
        })}
        {children}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 22 },
  card: { borderRadius: 20, padding: 18, gap: 12 },
  baseTextBlock: { borderRadius: 16, borderLeftWidth: 3, padding: 14, gap: 8 },
  baseLabel: { fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6 },
  toggle: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 4 },
  toggleLabel: { fontSize: 14, fontWeight: "800" },
  instruction: { gap: 10 },
  separatorRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  separatorLine: { flex: 1, height: 1 },
});
