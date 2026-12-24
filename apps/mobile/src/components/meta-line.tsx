/**
 * Meta caption line (Direction A chip diet): metadata that is not
 * selectable state is one quiet caption line, not a row of chips.
 * Chips stay for filters/state the student can tap or toggle.
 *
 * Question meta reads "Matemática · Funções · COTIL 2018" with a
 * difficulty dot + its label text (color is never the only signal:
 * the difficulty word is in the line and in the accessibility
 * label). Attribution/origin stays visible, as before.
 */
import { StyleSheet, View, type ColorValue } from "react-native";
import { Text } from "./app-text";

import {
  profileModuleIcon,
  profileSubjectCatalogId,
  profileSubjectIcon,
} from "../knowledge-web/knowledge-icons";
import { subjectColor } from "../knowledge-web/knowledge-logic";
import { useTheme, useTypography } from "../theme-context";
import { Icon } from "./icon";
import {
  TABULAR_NUMBERS,
  difficultyDotColor,
  metaLineText,
  typeRoles,
  type Difficulty,
} from "./ui-rhythm";

interface MetaLineProps {
  /** Parts joined with " · " (blanks/duplicates dropped). */
  parts: readonly (string | null | undefined)[];
  /** Accent for the whole line (e.g. area.accent); muted default. */
  color?: ColorValue | undefined;
  accessibilityLabel?: string | undefined;
}

/** One caption line of metadata (12/600, tabular numbers). */
export function MetaLine({ parts, color, accessibilityLabel }: MetaLineProps) {
  const theme = useTheme();
  const typography = useTypography();
  const roles = typeRoles(typography);
  const text = metaLineText(parts);
  if (!text) return null;
  return (
    <Text
      style={{
        color: color ?? theme.colors.onSurfaceMuted,
        ...roles.meta,
        ...TABULAR_NUMBERS,
      }}
      accessibilityLabel={accessibilityLabel ?? text}
    >
      {text}
    </Text>
  );
}

interface QuestionMetaLineProps {
  subject?: string | null | undefined;
  topic?: string | null | undefined;
  /** Origin/attribution, e.g. "COTIL 2018" or the source label. */
  origin?: string | null | undefined;
  /**
   * Unofficial-bank label ("Não oficial · Open Trivia DB"): rendered
   * as a distinct warning pill, never as quiet caption text, so an
   * unofficial source can never read as an official exam question
   * (Gabriel, 2026-12-23). When set, callers omit `origin`.
   */
  unofficialLabel?: string | null | undefined;
  difficulty: Difficulty;
  /** Localized difficulty word (Fácil/Média/Difícil). */
  difficultyLabel: string;
  /** Extra trailing note, e.g. edited-copy or most-missed flag. */
  extra?: string | null | undefined;
}

/**
 * Question meta as a single caption line with a difficulty dot.
 * Replaces the subject/topic/difficulty/origin small-chip row in
 * the stem card and bank rows; the stem keeps reading typography.
 */
export function QuestionMetaLine({
  subject,
  topic,
  origin,
  unofficialLabel,
  difficulty,
  difficultyLabel,
  extra,
}: QuestionMetaLineProps) {
  const theme = useTheme();
  const typography = useTypography();
  const roles = typeRoles(typography);
  const text = metaLineText([subject, topic, origin, difficultyLabel, extra]);
  const accessibilityLabel = metaLineText([text, unofficialLabel]);
  const styles = StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.xs,
      flexShrink: 1,
      minWidth: 0,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: theme.shape.full,
      backgroundColor: difficultyDotColor(theme, difficulty),
      flexShrink: 0,
    },
    text: {
      flex: 1,
      flexShrink: 1,
      minWidth: 0,
      color: theme.colors.onSurfaceMuted,
      ...roles.meta,
      ...TABULAR_NUMBERS,
    },
  });
  return (
    <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>
      {subject ? (
        <Icon
          name={topic ? profileModuleIcon(subject, topic) : profileSubjectIcon({ name: subject })}
          size={15}
          color={subjectColor(profileSubjectCatalogId({ name: subject }))}
        />
      ) : null}
      <View style={styles.dot} />
      <Text style={styles.text}>{text}</Text>
      {unofficialLabel ? <UnofficialBadge label={unofficialLabel} /> : null}
    </View>
  );
}

/**
 * Distinct unofficial-bank badge: warning container + warning
 * border + bold label. Meaning is in the text ("Não oficial ·
 * {source}"), never color alone.
 */
export function UnofficialBadge({ label }: { label: string }) {
  const theme = useTheme();
  const typography = useTypography();
  const roles = typeRoles(typography);
  return (
    <View
      style={{
        backgroundColor: theme.colors.warningContainer,
        borderColor: theme.colors.warning,
        borderWidth: 1,
        borderRadius: theme.shape.full,
        paddingHorizontal: theme.spacing.sm,
        paddingVertical: 2,
        flexShrink: 1,
      }}
      accessibilityLabel={label}
    >
      <Text
        style={{
          color: theme.colors.onWarningContainer,
          ...roles.meta,
          fontWeight: "700",
          ...TABULAR_NUMBERS,
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}
