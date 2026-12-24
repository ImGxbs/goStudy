import { memo } from "react";
import { StyleSheet, View } from "react-native";

import type { CatalogTrack } from "../catalog/catalog-data";
import {
  profileModuleIcon,
  profileSubjectCatalogId,
  profileSubjectIcon,
} from "../knowledge-web/knowledge-icons";
import { subjectColor } from "../knowledge-web/knowledge-logic";
import { Icon } from "./icon";

/**
 * Subject/module identity badge used across the whole app
 * (Gabriel, 2026-12-24): the Knowledge Web glyph for the subject
 * (or module) on its subject color, so every surface differentiates
 * subjects by shape + color, never color alone. Decorative for
 * TalkBack — the adjacent label already names the subject.
 */
const ICON_ON_SUBJECT_COLOR = "#FFFFFF";

export const SubjectBadge = memo(function SubjectBadge({
  subjectName,
  storedIcon,
  moduleName,
  track,
  rootTopicNames,
  size = 36,
}: {
  subjectName: string;
  storedIcon?: string | null;
  moduleName?: string | null;
  track?: CatalogTrack | null;
  rootTopicNames?: readonly string[];
  size?: number;
}) {
  const catalogId = profileSubjectCatalogId({ name: subjectName }, track, rootTopicNames);
  const color = subjectColor(catalogId);
  const icon = moduleName
    ? profileModuleIcon(subjectName, moduleName, track)
    : profileSubjectIcon({ name: subjectName, icon: storedIcon }, track, rootTopicNames);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.34),
          backgroundColor: color,
        },
      ]}
    >
      <Icon name={icon} size={Math.round(size * 0.58)} color={ICON_ON_SUBJECT_COLOR} />
    </View>
  );
});

const styles = StyleSheet.create({
  badge: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
