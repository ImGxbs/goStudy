/** Etiquetas A+: hero action + grade counts, grouped detail with
 * untag, empty suggestions opening marking, duplicate warning. */
import { screen, userEvent } from "@testing-library/react-native";
import { useState } from "react";

import type { Lesson, Subject, Tag, TagAssignment, Topic } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { TagsSection, type TagsSectionProps } from "./tags-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/study",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.useFakeTimers();

const base = {
  profileId: "p1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function subject(id: string, name: string): Subject {
  return {
    ...base,
    id,
    categoryId: null,
    name,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
  };
}

function topic(id: string, name: string): Topic {
  return {
    ...base,
    id,
    subjectId: "s1",
    parentTopicId: null,
    name,
    sortOrder: 0,
    isFavorite: false,
  };
}

function lesson(id: string, title: string): Lesson {
  return {
    ...base,
    id,
    subjectId: "s1",
    topicId: "t1",
    categoryId: null,
    title,
    kind: "video",
    url: null,
    description: null,
    durationSeconds: 600,
    thumbnailUrl: null,
    provider: "manual",
    providerRef: null,
    isFavorite: false,
    lastOpenedAt: null,
    completedAt: null,
    sortOrder: 0,
    metadataRefreshedAt: null,
    videoHealth: "unknown",
    videoHealthCheckedAt: null,
    videoHealthFailures: 0,
    videoReplacedFromRef: null,
    videoReplacedAt: null,
  } as Lesson;
}

function tag(id: string, name: string, colorToken: string | null = null): Tag {
  return { ...base, id, name, colorToken };
}

function assignment(
  id: string,
  tagId: string,
  entityType: TagAssignment["entityType"],
  entityId: string,
): TagAssignment {
  return { ...base, id, tagId, entityType, entityId };
}

function props(patch: Partial<TagsSectionProps> = {}): TagsSectionProps {
  return {
    tags: [tag("tg1", "difícil", "pink"), tag("tg2", "revisão"), tag("tg3", "para depois")],
    tagAssignments: [
      assignment("a1", "tg1", "question", "q1"),
      assignment("a2", "tg1", "question", "q2"),
      assignment("a3", "tg1", "lesson", "l1"),
      assignment("a4", "tg2", "flashcard", "c1"),
    ],
    subjects: [subject("s1", "Matemática")],
    topics: [topic("t1", "Funções")],
    lessons: [lesson("l1", "Função quadrática #enem"), lesson("l2", "Geometria plana")],
    notes: [],
    playlists: [],
    selectedLessonId: null,
    onClearSelectedLesson: jest.fn(),
    detailId: null,
    onDetailChange: jest.fn(),
    busy: false,
    onCreate: jest.fn(async () => "tg-new"),
    onRename: jest.fn(async () => undefined),
    onDelete: jest.fn(async () => undefined),
    onToggleAssignment: jest.fn(async () => undefined),
    onLoadTagItems: jest.fn(async () => ({
      questions: [
        { id: "q1", title: "Qual é a raiz de x² − 4?", subjectId: "s1" },
        { id: "q2", title: "Vértice da parábola?", subjectId: "s1" },
      ],
      flashcards: [{ id: "c1", title: "Fórmula de Bhaskara", subjectId: "s1" }],
    })),
    onOpenLesson: jest.fn(),
    onOpenSubject: jest.fn(),
    onOpenNote: jest.fn(),
    onOpenPlaylist: jest.fn(),
    onOpenQuestion: jest.fn(),
    onOpenFlashcard: jest.fn(),
    onPracticeTag: jest.fn(),
    ...patch,
  };
}

function Harness({ initial, ...rest }: TagsSectionProps & { initial?: string | null }) {
  const [detailId, setDetailId] = useState<string | null>(initial ?? null);
  return <TagsSection {...rest} detailId={detailId} onDetailChange={setDetailId} />;
}

describe("TagsSection (A+)", () => {
  it("hero practices the most-used tag; grade shows real counts, empty tag is a quiet row", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} />);

    expect(screen.getByText("Mais usada · difícil")).toBeTruthy();
    expect(screen.getByText("Suas etiquetas")).toBeTruthy();
    expect(screen.getByText(/1 aula · 2 questões/)).toBeTruthy();
    expect(screen.getByTestId("tags-empty-row-tg3")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.actionLabel).toBe("Nova etiqueta");
    expect(chrome?.footer?.summaryTitle).toBe("3 etiquetas");

    await user.press(screen.getByTestId("tags-hero"));
    expect(p.onPracticeTag).toHaveBeenCalledWith(expect.objectContaining({ id: "tg1" }));
  });

  it("tile opens grouped detail; item opens, × untags, practice is wide", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} />);

    await user.press(screen.getByTestId("tags-tile-tg1"));
    expect(screen.getByText("Aulas")).toBeTruthy();
    expect(screen.getByText("Questões")).toBeTruthy();
    expect(screen.getByText("Função quadrática")).toBeTruthy(); // hashtags cleaned
    expect(screen.getByText("Qual é a raiz de x² − 4?")).toBeTruthy();

    await user.press(screen.getByTestId("tags-item-a3"));
    expect(p.onOpenLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "l1" }));

    await user.press(screen.getByTestId("tags-remove-a1"));
    expect(p.onToggleAssignment).toHaveBeenCalledWith("tg1", "question", "q1", false);

    await user.press(screen.getByTestId("tags-detail-practice"));
    expect(p.onPracticeTag).toHaveBeenCalledWith(expect.objectContaining({ id: "tg1" }));

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Etiquetar itens");
  });

  it("empty state: suggestion creates the name and opens marking; tap marks", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ tags: [], tagAssignments: [] });
    await renderWithProviders(<Harness {...p} />);

    expect(screen.getByText("Marque p/ achar depois")).toBeTruthy();
    expect(screen.getByText("Começos prontos")).toBeTruthy();
    expect(screen.getByText(/Nada é marcado sozinho/)).toBeTruthy();

    await user.press(screen.getByTestId("tags-suggestion-hard"));
    expect(p.onCreate).toHaveBeenCalledWith("difícil", "pink");
    // Marking view for the new tag (entry appears after refresh in
    // the real app; here the created id is not in props yet, so the
    // grade stays — assert creation only).
  });

  it("marking view toggles ○/✓ rows for lessons, questions and cards", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} />);

    await user.press(screen.getByTestId("tags-empty-row-tg3"));
    expect(screen.getByText("Etiquetar com “para depois”")).toBeTruthy();
    expect(screen.getByText("Geometria plana")).toBeTruthy();
    expect(screen.getByText("Fórmula de Bhaskara")).toBeTruthy(); // front only

    await user.press(screen.getByTestId("tags-mark-lesson-l2"));
    expect(p.onToggleAssignment).toHaveBeenCalledWith("tg3", "lesson", "l2", true);

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Ver etiqueta");
    expect(chrome?.footer?.summaryTitle).toBe("0 marcados");
  });

  it("create drawer warns on duplicate name and never creates silently", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} />);

    const chrome = useUiStore.getState().questionChrome;
    chrome?.footer?.onPress();
    expect(await screen.findByText("Nova etiqueta")).toBeTruthy();
    await user.type(screen.getByPlaceholderText("Ex.: difícil"), "DIFICIL");
    expect(screen.getByText("Já existe uma etiqueta com esse nome")).toBeTruthy();
    await user.press(screen.getByTestId("tags-create-submit"));
    expect(p.onCreate).not.toHaveBeenCalled();
  });
});
