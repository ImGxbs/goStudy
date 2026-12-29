/** Anotações B+C: notebook opens with favorites + subject grade,
 * search ignores accents, subject grade opens note cards, summary
 * bar armed in the chrome store with the current subject. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Note, Subject } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { NotesSection } from "./notes-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/study",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

const base = {
  profileId: "p1",
  topicId: null,
  lessonId: null,
  body: "",
  isFavorite: false,
  createdAt: "2026-12-20T12:00:00.000Z",
  updatedAt: "2026-12-27T12:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device",
};

const subjects = [
  {
    ...base,
    id: "mat",
    name: "Matemática",
    categoryId: null,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
  },
  {
    ...base,
    id: "por",
    name: "Português",
    categoryId: null,
    colorToken: null,
    icon: null,
    sortOrder: 1,
    archivedAt: null,
  },
] as Subject[];

const notes = [
  {
    ...base,
    id: "n1",
    title: "Funções do 2º grau",
    body: "Vértice e raízes",
    subjectId: "mat",
    isFavorite: true,
  },
  { ...base, id: "n2", title: "Porcentagem", subjectId: "mat" },
  { ...base, id: "n3", title: "Resumo solto", subjectId: null },
] as Note[];

jest.useFakeTimers();

describe("NotesSection (B+C)", () => {
  it("opens on favorites + subject grade, bar armed in current subject", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onCreate = jest.fn(async () => undefined);
    await renderWithProviders(
      <NotesSection
        notes={notes}
        subjects={subjects}
        currentSubjectId="mat"
        track={null}
        busy={false}
        onCreate={onCreate}
        onUpdate={jest.fn(async () => undefined)}
        onToggleFavorite={jest.fn(async () => undefined)}
        onDelete={jest.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText("Suas anotações")).toBeTruthy();
    expect(screen.getByText("★ Favoritas")).toBeTruthy();
    expect(screen.getByTestId("notes-subject-mat")).toBeTruthy();
    expect(screen.getByTestId("notes-subject-__no_subject__")).toBeTruthy();
    // Português has no notes: no dead-end card.
    expect(screen.queryByTestId("notes-subject-por")).toBeNull();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.actionLabel).toBe("Nova");
    expect(chrome?.footer?.summarySubtitle).toBe("Nova nasce em Matemática");

    // Search ignores accents and finds across subjects.
    await user.type(screen.getByPlaceholderText("Buscar em todas as anotações"), "funcoes");
    expect(screen.getByTestId("notes-card-n1")).toBeTruthy();
    expect(screen.queryByTestId("notes-card-n2")).toBeNull();
    await user.clear(screen.getByPlaceholderText("Buscar em todas as anotações"));

    // Inside the subject: note grade + new-note card.
    await user.press(screen.getByTestId("notes-subject-mat"));
    expect(screen.getByTestId("notes-card-n2")).toBeTruthy();
    expect(screen.getByTestId("notes-new-card")).toBeTruthy();
    expect(screen.getByText("Todas")).toBeTruthy();
  });
});
