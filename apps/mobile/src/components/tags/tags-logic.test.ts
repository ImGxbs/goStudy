/** Etiquetas A+: counts, order, hero, duplicates, search, groups. */
import { describe, expect, it } from "vitest";

import type { Tag, TagAssignment } from "@study-platform/core";

import {
  buildTagEntries,
  groupAssignments,
  heroTagEntry,
  isDuplicateTagName,
  searchMarkableItems,
  tagColorToken,
} from "./tags-logic";

const base = {
  profileId: "p1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function tag(id: string, name: string, colorToken: string | null = null): Tag {
  return { ...base, id, name, colorToken };
}

function assignment(
  id: string,
  tagId: string,
  entityType: TagAssignment["entityType"],
  entityId: string,
  createdAt = base.createdAt,
): TagAssignment {
  return { ...base, id, tagId, entityType, entityId, createdAt };
}

describe("buildTagEntries", () => {
  it("counts real items by type, most-used first, deduped", () => {
    const entries = buildTagEntries(
      [tag("t1", "revisão"), tag("t2", "difícil"), tag("t3", "para depois")],
      [
        assignment("a1", "t2", "question", "q1"),
        assignment("a2", "t2", "question", "q2"),
        assignment("a3", "t2", "question", "q1"), // duplicate mark
        assignment("a4", "t2", "lesson", "l1"),
        assignment("a5", "t1", "flashcard", "c1"),
        assignment("a6", "ghost", "lesson", "l9"), // deleted tag
      ],
    );
    expect(entries.map((entry) => entry.tag.id)).toEqual(["t2", "t1", "t3"]);
    expect(entries[0]?.total).toBe(3);
    expect(entries[0]?.questionCount).toBe(2);
    expect(entries[0]?.byType.lesson).toBe(1);
    expect(entries[2]?.total).toBe(0);
  });

  it("hero is the most-used tag with items, never an empty one", () => {
    const entries = buildTagEntries([tag("t1", "vazia")], []);
    expect(heroTagEntry(entries)).toBeNull();
    const withItems = buildTagEntries(
      [tag("t1", "vazia"), tag("t2", "usada")],
      [assignment("a1", "t2", "lesson", "l1")],
    );
    expect(heroTagEntry(withItems)?.tag.id).toBe("t2");
  });

  it("groups detail items in study order, skipping empty types", () => {
    const [entry] = buildTagEntries(
      [tag("t1", "difícil")],
      [
        assignment("a1", "t1", "playlist", "p1"),
        assignment("a2", "t1", "question", "q1"),
        assignment("a3", "t1", "lesson", "l1"),
      ],
    );
    expect(entry && groupAssignments(entry).map((group) => group.entityType)).toEqual([
      "lesson",
      "question",
      "playlist",
    ]);
  });
});

describe("names and colors", () => {
  it("duplicate check ignores accents/case and the tag itself", () => {
    const tags = [tag("t1", "Revisão ENEM")];
    expect(isDuplicateTagName(tags, "revisao enem")).toBe(true);
    expect(isDuplicateTagName(tags, "Revisão ENEM", "t1")).toBe(false);
    expect(isDuplicateTagName(tags, "  ")).toBe(false);
  });

  it("stored color wins; missing color falls back by position", () => {
    expect(tagColorToken(tag("t1", "x", "teal"), 0)).toBe("teal");
    expect(tagColorToken(tag("t1", "x", "bogus"), 1)).toBe("violet");
    expect(tagColorToken(tag("t1", "x"), 0)).toBe("pink");
  });
});

describe("searchMarkableItems", () => {
  it("matches without accents and caps the list", () => {
    const items = [
      {
        entityType: "lesson" as const,
        entityId: "l1",
        title: "Função quadrática",
        meta: "Matemática",
      },
      { entityType: "lesson" as const, entityId: "l2", title: "Geometria", meta: "Matemática" },
    ];
    expect(searchMarkableItems(items, "funcao").map((item) => item.entityId)).toEqual(["l1"]);
    expect(searchMarkableItems(items, "", 1)).toHaveLength(1);
  });
});
