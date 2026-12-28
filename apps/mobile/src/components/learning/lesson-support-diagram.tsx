/**
 * Piloto D front 2: collapsible "Apoio visual da aula" card below
 * the lesson player. Renders only when the conservative matcher
 * finds exactly one diagram for the lesson title (+ module) under
 * the lesson's subject — no match, no card, no placeholder, no
 * manual choice. Starts expanded (study support, not an answer);
 * collapsing is the student's choice and does not persist.
 * The diagram block itself is the shared SupportDiagramView:
 * labeled simplified/not-official, alt text, tap to enlarge.
 * Collapsed content unmounts, so it leaves the accessibility
 * tree too, not just the screen.
 */
import { memo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AccordionChevron, AccordionReveal } from "../accordion";
import { Icon } from "../icon";
import { SupportDiagramView } from "./support-diagram";
import { lessonSupportDiagramId } from "./support-diagram-surfaces-logic";

export const LessonSupportDiagram = memo(function LessonSupportDiagram({
  title,
  moduleName,
  subjectName,
}: {
  title: string;
  moduleName?: string | null | undefined;
  subjectName?: string | null | undefined;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [expanded, setExpanded] = useState(true);
  const diagramId = lessonSupportDiagramId({ title, moduleName, subjectName });
  if (!diagramId) return null;

  const styles = StyleSheet.create({
    container: {
      backgroundColor: theme.colors.surfaceContainer,
      borderRadius: theme.shape.large,
      borderWidth: 1,
      borderColor: theme.colors.outlineVariant,
      padding: theme.spacing.sm,
      gap: theme.spacing.sm,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      minHeight: 48,
      paddingHorizontal: theme.spacing.sm,
    },
    title: {
      flex: 1,
      color: theme.colors.onSurface,
      fontSize: typography.heading,
      lineHeight: typography.heading * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    action: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
  });

  const heading = t("refinement2c.lessonSupportTitle");
  const containerTestID = "lesson-support-diagram";
  const toggleTestID = "lesson-support-diagram-toggle";
  return (
    <View style={styles.container} testID={containerTestID}>
      <Pressable
        testID={toggleTestID}
        onPress={() => setExpanded((current) => !current)}
        accessibilityRole="button"
        accessibilityLabel={heading}
        accessibilityState={{ expanded }}
        style={styles.header}
      >
        <Icon name="image-outline" size={22} color={theme.colors.onSurface} />
        <Text style={styles.title}>{heading}</Text>
        <Text style={styles.action}>
          {t(expanded ? "refinement2c.lessonSupportCollapse" : "refinement2c.lessonSupportExpand")}
        </Text>
        <AccordionChevron expanded={expanded} size={22} color={theme.colors.onSurfaceMuted} />
      </Pressable>
      <AccordionReveal expanded={expanded} spacing={theme.spacing.sm}>
        <SupportDiagramView diagramId={diagramId} />
      </AccordionReveal>
    </View>
  );
});
