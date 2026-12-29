import { describe, expect, it } from "vitest";

import type { Note, Subject } from "@study-platform/core";

import {
  NO_SUBJECT_GROUP,
  deriveNoteTitle,
  favoriteNotes,
  filterNotes,
  groupNotesBySubject,
  notePreview,
  relativeDate,
  searchNotes,
  sortNotesForGrade,
} from "./notes-logic";

const base = {
  profileId: "p1",
  topicId: null,
  lessonId: null,
  body: "",
  isFavorite: false,
  createdAt: "2026-12-20T12:00:00.000Z",
  updatedAt: "2026-12-20T12:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device",
};

const note = (partial: Partial<Note> & { id: string; title: string }): Note => ({
  ...base,
  subjectId: null,
  ...partial,
});

const subject = (id: string, name: string): Subject =>
  ({
    ...base,
    id,
    name,
    categoryId: null,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
  }) as Subject;

const matematica = subject("mat", "Matemática");
const portugues = subject("por", "Português");
const historia = subject("his", "História");

const notes: Note[] = [
  note({
    id: "n1",
    title: "Funções do 2º grau",
    body: "Vértice e raízes",
    subjectId: "mat",
    isFavorite: true,
    updatedAt: "2026-12-26T12:00:00.000Z",
  }),
  note({
    id: "n2",
    title: "Porcentagem",
    subjectId: "mat",
    updatedAt: "2026-12-28T12:00:00.000Z",
  }),
  note({
    id: "n3",
    title: "Crase",
    subjectId: "por",
    updatedAt: "2026-12-27T12:00:00.000Z",
  }),
  note({ id: "n4", title: "Resumo solto", updatedAt: "2026-12-28T13:00:00.000Z" }),
  note({
    id: "n5",
    title: "Órfã",
    subjectId: "apagada",
    updatedAt: "2026-12-25T12:00:00.000Z",
  }),
];

describe("groupNotesBySubject", () => {
  it("grades only subjects with notes, current first, sem matéria last", () => {
    const groups = groupNotesBySubject(notes, [matematica, portugues, historia], "por");
    expect(groups.map((group) => group.key)).toEqual(["por", "mat", NO_SUBJECT_GROUP]);
    const mat = groups.find((group) => group.key === "mat")!;
    expect(mat.notes.map((entry) => entry.id)).toEqual(["n1", "n2"]);
    expect(mat.latest.id).toBe("n2");
    expect(mat.favoriteCount).toBe(1);
    // Orphan subjectId lands in Sem matéria instead of vanishing.
    const none = groups.at(-1)!;
    expect(none.subject).toBeNull();
    expect(none.notes.map((entry) => entry.id)).toEqual(["n4", "n5"]);
  });

  it("without a current subject, latest note leads", () => {
    const groups = groupNotesBySubject(notes, [matematica, portugues]);
    expect(groups.map((group) => group.key)).toEqual(["mat", "por", NO_SUBJECT_GROUP]);
  });
});

describe("ordering and filters", () => {
  it("favorites first, then recent; chips filter honestly", () => {
    expect(sortNotesForGrade(notes).map((entry) => entry.id)).toEqual([
      "n1",
      "n4",
      "n2",
      "n3",
      "n5",
    ]);
    expect(filterNotes(notes, "favorites").map((entry) => entry.id)).toEqual(["n1"]);
    expect(filterNotes(notes, "recent").map((entry) => entry.id)).toEqual([
      "n4",
      "n2",
      "n3",
      "n1",
      "n5",
    ]);
    expect(favoriteNotes(notes).map((entry) => entry.id)).toEqual(["n1"]);
  });
});

describe("searchNotes", () => {
  it("ignores accents and matches title, body and subject", () => {
    expect(searchNotes(notes, [matematica], "funcoes").map((entry) => entry.id)).toEqual(["n1"]);
    expect(searchNotes(notes, [matematica], "vertice").map((entry) => entry.id)).toEqual(["n1"]);
    expect(searchNotes(notes, [matematica, portugues], "portugues").map((e) => e.id)).toEqual([
      "n3",
    ]);
    expect(searchNotes(notes, [matematica], "funcoes porcentagem")).toEqual([]);
  });
});

describe("deriveNoteTitle / notePreview", () => {
  it("explicit title wins; first body line is the fallback", () => {
    expect(deriveNoteTitle("  Meu título ", "corpo")).toBe("Meu título");
    expect(deriveNoteTitle("", "\n## Bhaskara\nx = ...")).toBe("Bhaskara");
    expect(deriveNoteTitle("", "   \n")).toBe("");
  });

  it("preview strips markup and image lines", () => {
    expect(notePreview("![foto](file:///x.jpg)\n\n**Raízes** reais")).toBe("Raízes reais");
  });
});

describe("relativeDate", () => {
  const now = new Date(2026, 11, 28, 19, 0);
  it("uses real calendar distance", () => {
    expect(relativeDate("2026-12-28T15:00:00", now)).toEqual({ kind: "today" });
    expect(relativeDate("2026-12-27T23:00:00", now)).toEqual({ kind: "yesterday" });
    expect(relativeDate("2026-12-25T12:00:00", now)).toEqual({ kind: "days", count: 3 });
    expect(relativeDate("2026-12-14T12:00:00", now)).toEqual({ kind: "weeks", count: 2 });
    expect(relativeDate("2026-10-28T12:00:00", now)).toEqual({ kind: "months", count: 2 });
    expect(relativeDate("2024-12-28T12:00:00", now)).toEqual({ kind: "years", count: 2 });
  });
});
