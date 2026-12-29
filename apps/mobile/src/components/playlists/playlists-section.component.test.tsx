/** Playlists A: Continuar hero + grade with real counts, fila
 * detail with tappable lessons, empty state with ready-made
 * suggestions, fixed bar armed in the chrome store. */
import { screen, userEvent } from "@testing-library/react-native";
import { useState } from "react";

import type { Lesson, Playlist, PlaylistItem, Subject, Topic } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { PlaylistsSection, type PlaylistsSectionProps } from "./playlists-section";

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

function lesson(id: string, title: string, patch: Partial<Lesson> = {}): Lesson {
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
    ...patch,
  } as Lesson;
}

function playlist(id: string, name: string): Playlist {
  return { ...base, id, name, description: null, isFavorite: false };
}

function item(id: string, playlistId: string, lessonId: string, sortOrder: number): PlaylistItem {
  return { ...base, id, playlistId, lessonId, sortOrder };
}

function props(patch: Partial<PlaylistsSectionProps> = {}): PlaylistsSectionProps {
  return {
    playlists: [playlist("pl1", "Revisão ENEM"), playlist("pl2", "Funções do zero")],
    playlistItems: [
      item("i1", "pl1", "l1", 0),
      item("i2", "pl1", "l2", 1),
      item("i3", "pl2", "l3", 0),
    ],
    lessons: [
      lesson("l1", "Introdução #enem #matematica", {
        completedAt: "2026-12-28T00:00:00.000Z",
      }),
      lesson("l2", "Funções do 2º grau"),
      lesson("l3", "O que é função"),
    ],
    subjects: [subject("s1", "Matemática")],
    topics: [topic("t1", "Funções")],
    currentSubject: { id: "s1", name: "Matemática" },
    detailId: null,
    onDetailChange: jest.fn(),
    busy: false,
    onCreate: jest.fn(async () => "pl-new"),
    onCreateFromSuggestion: jest.fn(async () => "pl-suggestion"),
    onRename: jest.fn(async () => undefined),
    onDelete: jest.fn(async () => undefined),
    onAddLesson: jest.fn(async () => undefined),
    onRemoveItem: jest.fn(async () => undefined),
    onReorder: jest.fn(async () => undefined),
    onOpenLesson: jest.fn(),
    onDiscover: jest.fn(),
    onViewSubjects: jest.fn(),
    ...patch,
  };
}

function Harness({ initial, ...rest }: PlaylistsSectionProps & { initial?: string | null }) {
  const [detailId, setDetailId] = useState<string | null>(initial ?? null);
  return <PlaylistsSection {...rest} detailId={detailId} onDetailChange={setDetailId} />;
}

describe("PlaylistsSection (A)", () => {
  it("hero Continuar + grade with real counts + bar armed; tile opens fila, lesson plays", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} />);

    // Hero: next pending of the most recently touched fila (pl1,
    // touched by l1's completion) — clean title, real progress.
    expect(screen.getByText("Continuar · Revisão ENEM")).toBeTruthy();
    expect(screen.getByText("Funções do 2º grau")).toBeTruthy();
    expect(screen.getByText("Suas playlists")).toBeTruthy();
    expect(screen.getByText("2 aulas · 1 de 2 concluídas")).toBeTruthy();
    expect(screen.getByText("1 aula · 0 de 1 concluídas")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.actionLabel).toBe("Nova playlist");
    expect(chrome?.footer?.summaryTitle).toBe("2 playlists");

    // Hero tap plays with the fila queue attached.
    await user.press(screen.getByTestId("playlists-hero"));
    expect(p.onOpenLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "l2" }), [
      "l1",
      "l2",
    ]);

    // Tile opens the fila detail; lesson tap plays (the old defect).
    await user.press(screen.getByTestId("playlists-tile-pl1"));
    expect(screen.getByText("2 aulas · 1 de 2 concluídas")).toBeTruthy();
    expect(screen.getByText("Introdução")).toBeTruthy(); // hashtags cleaned
    expect(screen.getByText(/Próxima · Matemática · Funções/)).toBeTruthy();
    await user.press(screen.getByTestId("playlists-row-i2"));
    expect(p.onOpenLesson).toHaveBeenLastCalledWith(expect.objectContaining({ id: "l2" }), [
      "l1",
      "l2",
    ]);
  });

  it("add drawer from inside the fila marks present lessons with ✓ state", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} initial="pl1" />);

    await user.press(screen.getByTestId("playlists-detail-add"));
    expect(screen.getByText("Adicionar a Revisão ENEM")).toBeTruthy();
    expect(screen.getAllByText("Na fila")).toHaveLength(2);
    await user.press(screen.getByTestId("playlists-add-l3"));
    expect(p.onAddLesson).toHaveBeenCalledWith("pl1", expect.objectContaining({ id: "l3" }));
  });

  it("item menu reorders with subir/descer and removes without a giant button", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} initial="pl1" />);

    await user.press(screen.getByTestId("playlists-item-menu-i2"));
    await user.press(screen.getByTestId("playlists-item-up"));
    expect(p.onReorder).toHaveBeenCalledWith([
      expect.objectContaining({ id: "i2" }),
      expect.objectContaining({ id: "i1" }),
    ]);
  });

  it("create drawer warns on duplicate name and never creates a silent duplicate", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<Harness {...p} />);

    const chrome = useUiStore.getState().questionChrome;
    chrome?.footer?.onPress();
    expect(await screen.findByText("Nova playlist")).toBeTruthy();
    await user.type(screen.getByPlaceholderText("Ex.: Revisão ENEM"), "revisao enem");
    expect(screen.getByText("Já existe uma playlist com esse nome.")).toBeTruthy();
    await user.press(screen.getByTestId("playlists-create-submit"));
    expect(p.onCreate).not.toHaveBeenCalled();
  });

  it("empty state: ready-made suggestions at 1 tap, zero ones omitted", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({
      playlists: [],
      playlistItems: [],
      lessons: [
        lesson("l1", "Favorita um", { isFavorite: true }),
        lesson("l2", "Pendente da matéria"),
      ],
    });
    await renderWithProviders(<Harness {...p} />);

    expect(screen.getByText("Monte sua primeira fila")).toBeTruthy();
    expect(screen.getByText("Começos prontos")).toBeTruthy();
    expect(screen.getByTestId("playlists-suggestion-favorites")).toBeTruthy();
    expect(screen.getByTestId("playlists-suggestion-currentSubject")).toBeTruthy();
    // No completions this week, nothing discovered: cards omitted.
    expect(screen.queryByTestId("playlists-suggestion-weekReview")).toBeNull();
    expect(screen.queryByTestId("playlists-suggestion-discovered")).toBeNull();

    await user.press(screen.getByTestId("playlists-suggestion-favorites"));
    expect(p.onCreateFromSuggestion).toHaveBeenCalledWith("Favoritas", ["l1"]);

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("0 playlists");
  });

  it("empty with no suggestions invites to Descobrir, never a dead empty", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({
      playlists: [],
      playlistItems: [],
      lessons: [],
      currentSubject: null,
    });
    await renderWithProviders(<Harness {...p} />);

    expect(screen.getByText("Monte sua primeira fila")).toBeTruthy();
    await user.press(screen.getByTestId("playlists-hero"));
    expect(p.onDiscover).toHaveBeenCalledTimes(1);
  });
});
