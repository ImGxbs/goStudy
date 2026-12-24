import { describe, expect, it } from "vitest";

import { CATALOG_SUBJECTS } from "../catalog/catalog-data";
import { CONCEPT_GRAPH } from "../catalog/concept-graph";
import {
  MODULE_ICONS,
  moduleIcon,
  nodeIcon,
  profileModuleIcon,
  profileSubjectIcon,
  subjectIcon,
} from "./knowledge-icons";

describe("knowledge web icons", () => {
  it("every subject has its own distinct icon", () => {
    expect(CATALOG_SUBJECTS).toHaveLength(30);
    const icons = CATALOG_SUBJECTS.map((subject) => subject.icon);
    expect(new Set(icons).size).toBe(icons.length);
    for (const subject of CATALOG_SUBJECTS) expect(subjectIcon(subject.id)).toBe(subject.icon);
  });

  it("every module is mapped and distinct from its siblings", () => {
    let moduleCount = 0;
    for (const subject of CATALOG_SUBJECTS) {
      const icons = subject.modules.map((mod) => MODULE_ICONS[mod.id]);
      moduleCount += subject.modules.length;
      expect(icons.every(Boolean)).toBe(true);
      expect(new Set(icons).size).toBe(icons.length);
    }
    expect(moduleCount).toBe(138);
    expect(Object.keys(MODULE_ICONS)).toHaveLength(138);
  });

  it("node icons resolve by kind, subtopics inherit the module icon", () => {
    for (const node of CONCEPT_GRAPH.nodes) {
      const icon = nodeIcon(node);
      expect(icon).toBeTruthy();
      if (node.kind === "subject") expect(icon).toBe(subjectIcon(node.id));
      if (node.kind === "module") expect(icon).toBe(MODULE_ICONS[node.id]);
      if (node.kind === "submodule") expect(icon).toBe(MODULE_ICONS[node.moduleId!]);
    }
  });

  it("whole-app profile resolution reuses the same glyphs", () => {
    // Stale stored icon (materialized before the split) loses to catalog.
    expect(profileSubjectIcon({ name: "Espanhol", icon: "translate" })).toBe(
      subjectIcon("espanhol"),
    );
    expect(profileSubjectIcon({ name: "Physics" })).toBe(subjectIcon("fisica"));
    expect(profileModuleIcon("Matemática", "Funções")).toBe(MODULE_ICONS["mat-funcoes"]);
    expect(profileModuleIcon("Física", "Cinemática")).toBe(MODULE_ICONS["fis-cinematica"]);
    // Custom subject keeps its stored icon; unknown module falls back.
    expect(profileSubjectIcon({ name: "Xadrez", icon: "chess-knight" })).toBe("chess-knight");
    expect(profileModuleIcon("Matemática", "Módulo inventado")).toBe(subjectIcon("matematica"));
  });

  it("unknown ids fall back to the subject icon, never crash", () => {
    expect(moduleIcon("future-module", "fisica")).toBe(subjectIcon("fisica"));
    expect(subjectIcon(null)).toBe("book-open-outline");
    expect(subjectIcon("missing")).toBe("book-open-outline");
  });
});
