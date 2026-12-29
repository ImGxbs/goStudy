/** Gerenciar matérias A+: quiet hero, favorites-first grade with
 * star/adjust targets, adjust drawer, archived restore, fixed bar
 * armed above the island in the chrome store. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import { trackById } from "../../catalog/catalog-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { ManageSection, type ManageSectionProps } from "./manage-section";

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
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function subject(id: string, name: string, patch: Partial<Subject> = {}): Subject {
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
    ...patch,
  };
}

function topic(id: string, subjectId: string): Topic {
  return { ...base, id, subjectId, parentTopicId: null, name: id, sortOrder: 0, isFavorite: false };
}

function lesson(id: string, subjectId: string): Lesson {
  return {
    ...base,
    id,
    subjectId,
    topicId: null,
    categoryId: null,
    title: id,
    kind: "video",
    url: null,
    description: null,
    durationSeconds: null,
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

function props(patch: Partial<ManageSectionProps> = {}): ManageSectionProps {
  const noop = () => jest.fn(async () => undefined);
  return {
    subjects: [
      subject("s1", "Matemática"),
      subject("s2", "Português", { isFavorite: true }),
      subject("s3", "Biologia"),
    ],
    archivedSubjects: [subject("s4", "História", { archivedAt: "2026-12-29T01:00:00.000Z" })],
    categories: [],
    topics: [topic("t1", "s1"), topic("t2", "s1"), topic("t3", "s2")],
    lessons: [lesson("l1", "s1"), lesson("l2", "s2")],
    track: trackById("vestibulinho-etec"),
    goalName: "ETEC (Centro Paula Souza)",
    busy: false,
    onOpenSubject: jest.fn(),
    onViewSubjects: jest.fn(),
    onToggleFavorite: noop(),
    onRename: noop(),
    onSetCategory: noop(),
    onCreateCategory: jest.fn(async () => "c1"),
    onDeleteCategory: noop(),
    onCreateSubject: noop(),
    onArchive: noop(),
    onRestore: noop(),
    onDeleteSubject: noop(),
    onCreateTopic: noop(),
    onDeleteTopic: noop(),
    onDiscoverTopic: jest.fn(),
    onCreateLesson: noop(),
    onOpenLesson: jest.fn(),
    onToggleLessonFavorite: noop(),
    onToggleLessonCompleted: noop(),
    onDeleteLesson: noop(),
    onTagLesson: jest.fn(),
    onAddLessonToPlaylist: null,
    ...patch,
  };
}

describe("ManageSection (A+)", () => {
  it("quiet hero, favorites first, star and tile in 1 tap, bar armed", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<ManageSection {...p} />);

    expect(screen.getByText("Nada pra montar aqui")).toBeTruthy();
    expect(screen.getByText(/ETEC \(Centro Paula Souza\): 3 disciplinas · 2 aulas/)).toBeTruthy();
    expect(screen.getByText("Todas · 3")).toBeTruthy();
    expect(screen.getByText("Favoritas · 1")).toBeTruthy();
    // Favorite first in the grade.
    const tiles = screen.getAllByTestId(/^manage-tile-/);
    expect(tiles[0]?.props.testID).toBe("manage-tile-s2");
    expect(screen.getByText("2 módulos · 1 aula")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.actionLabel).toBe("Nova matéria");
    expect(chrome?.footer?.summaryTitle).toBe("1 favorita destacada");

    await user.press(screen.getByTestId("manage-star-s1"));
    expect(p.onToggleFavorite).toHaveBeenCalledWith(expect.objectContaining({ id: "s1" }));

    await user.press(screen.getByTestId("manage-tile-s1"));
    expect(p.onOpenSubject).toHaveBeenCalledWith("s1");

    // Favorites filter narrows the grade.
    await user.press(screen.getByText("Favoritas · 1"));
    expect(screen.queryByTestId("manage-tile-s1")).toBeNull();
    expect(screen.getByTestId("manage-tile-s2")).toBeTruthy();
  });

  it("adjust drawer: favorite switch, archive safe card, delete warning", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<ManageSection {...p} />);

    await user.press(screen.getByTestId("manage-adjust-s1"));
    expect(await screen.findByText("do seu objetivo", { exact: false })).toBeTruthy();
    expect(screen.getByText(/Excluir apaga o conteúdo pronto/)).toBeTruthy();
    expect(screen.getByTestId("manage-adjust-favorite")).toBeTruthy();

    await user.press(screen.getByTestId("manage-adjust-archive"));
    expect(p.onArchive).toHaveBeenCalledWith(expect.objectContaining({ id: "s1" }));
  });

  it("archived drawer restores without deleting", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<ManageSection {...p} />);

    await user.press(screen.getByTestId("manage-archived-row"));
    expect(await screen.findByText("História")).toBeTruthy();
    await user.press(screen.getByTestId("manage-restore-s4"));
    expect(p.onRestore).toHaveBeenCalledWith(expect.objectContaining({ id: "s4" }));
    expect(p.onDeleteSubject).not.toHaveBeenCalled();
  });

  it("create drawer from the fixed bar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<ManageSection {...p} />);

    useUiStore.getState().questionChrome?.footer?.onPress();
    expect(await screen.findByText(/Seu objetivo já vem pronto/)).toBeTruthy();
    await user.type(screen.getByPlaceholderText("Nome da matéria"), "Química");
    await user.press(screen.getByTestId("manage-create-button"));
    expect(p.onCreateSubject).toHaveBeenCalledWith("Química", null);
  });
});
