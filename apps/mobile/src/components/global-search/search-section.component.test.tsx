/** Buscar C+: hero field + current-module hero + type grade with
 * real counts/previews, live typing, filtered list with chips,
 * direct destinations (lesson/note/flashcard/task/module), bar
 * above the island in the chrome store. */
import { act, screen, userEvent } from "@testing-library/react-native";

import type { GlobalSearchResults } from "@study-platform/db";

import {
  globalSearch,
  loadSearchRecents,
  saveSearchRecents,
} from "../../refinement/refinement2d-service";
import { sectionStateStore } from "../../store/section-state-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { ThemeProvider } from "../../theme-context";
import { Screen } from "../screen";
import { GlobalSearchSection } from "./search-section";

const mockNavigate = jest.fn();

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/study",
    useRouter: () => ({ navigate: mockNavigate, push: jest.fn(), back: jest.fn() }),
  };
});

jest.mock("../../refinement/refinement2d-service", () => ({
  globalSearch: jest.fn(),
  loadSearchRecents: jest.fn(),
  saveSearchRecents: jest.fn(() => Promise.resolve()),
}));

jest.useFakeTimers();

const base = {
  profileId: "profile-1",
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device-1",
};

function fixture(over: Partial<GlobalSearchResults> = {}): GlobalSearchResults {
  return {
    subjects: [
      {
        ...base,
        id: "sub-1",
        categoryId: null,
        name: "Matemática",
        colorToken: null,
        icon: null,
        sortOrder: 0,
        archivedAt: null,
        isFavorite: false,
      },
    ],
    modules: [
      {
        ...base,
        id: "top-1",
        subjectId: "sub-1",
        parentTopicId: null,
        name: "Função quadrática",
        sortOrder: 0,
        isFavorite: false,
      },
    ],
    lessons: [
      {
        ...base,
        id: "les-1",
        subjectId: "sub-1",
        topicId: "top-1",
        categoryId: null,
        title: "Função afim do zero",
        kind: "video",
        url: "https://www.youtube.com/watch?v=abc123XYZ_-",
        description: null,
        durationSeconds: 754,
        thumbnailUrl: null,
        provider: "youtube",
        providerRef: "abc123XYZ_-",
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
      },
    ],
    notes: [
      {
        ...base,
        id: "note-1",
        subjectId: "sub-1",
        topicId: null,
        lessonId: null,
        title: "Resumo de funções",
        body: "Vértice da parábola",
        isFavorite: false,
      },
    ],
    questions: [
      {
        id: "q-1",
        prompt: "Qual é o vértice da função quadrática?",
        subjectId: "sub-1",
        topicId: "top-1",
        difficulty: "medium",
        banca: "ENEM",
        examYear: 2024,
        source: "imported",
        aiProvider: null,
        provenanceTier: "unofficial",
        sourceName: "Fonte X",
      },
    ],
    flashcards: [
      {
        ...base,
        id: "card-1",
        subjectId: "sub-1",
        topicId: "top-1",
        front: "Vértice da parábola?",
        back: "RESPOSTA-SECRETA",
        source: "manual",
        aiProvider: null,
        aiModel: null,
        state: "new",
        dueAt: "2026-12-29T10:00:00.000Z",
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
        lapses: 0,
        lastReviewedAt: null,
        stability: null,
        difficultyState: null,
      },
    ],
    tasks: [],
    hasMore: {
      subjects: false,
      modules: false,
      lessons: false,
      notes: false,
      questions: false,
      flashcards: false,
      tasks: false,
    },
    counts: {
      subjects: 1,
      modules: 3,
      lessons: 6,
      notes: 2,
      questions: 128,
      flashcards: 9,
      tasks: 0,
    },
    subjectNames: { "sub-1": "Matemática" },
    topicNames: { "top-1": "Função quadrática" },
    ...over,
  };
}

const current = {
  subjectId: "sub-1",
  subjectName: "Matemática",
  topicId: "top-1",
  topicName: "Função quadrática",
};

beforeEach(() => {
  jest.clearAllMocks();
  sectionStateStore.clear();
  useUiStore.setState({ questionChrome: null, themeId: "initial-dark" });
  (loadSearchRecents as jest.Mock).mockResolvedValue(["ENEM"]);
  (saveSearchRecents as jest.Mock).mockResolvedValue(undefined);
  (globalSearch as jest.Mock).mockImplementation(async (query: string) =>
    query.trim() ? fixture() : fixture(),
  );
});

describe("GlobalSearchSection (C+)", () => {
  it("opens on hero + grade + recents + bar; typing filters live to a direct lesson", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onOpenSubject = jest.fn();
    const onOpenLesson = jest.fn();
    await renderWithProviders(
      <GlobalSearchSection
        current={current}
        onOpenSubject={onOpenSubject}
        onOpenLesson={onOpenLesson}
      />,
    );
    await act(async () => {
      jest.advanceTimersByTime(50);
    });

    // Hero "Comece por aqui" = current module, 1 tap.
    expect(screen.getByText("Comece por aqui")).toBeTruthy();
    expect(screen.getByTestId("search-hero")).toBeTruthy();
    // Grade: real counts + best-item preview; empty type quiet.
    expect(screen.getByTestId("search-type-lessons")).toBeTruthy();
    expect(screen.getByText("128", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("Função afim do zero")).toBeTruthy();
    expect(screen.getByText("Tarefas · nada por aqui")).toBeTruthy();
    expect(screen.queryByTestId("search-type-tasks")).toBeNull();
    // Recents + answers-hidden caption, no repeated title/button.
    expect(screen.getByText("Buscas recentes")).toBeTruthy();
    expect(screen.getByText(/respostas continuam ocultas/)).toBeTruthy();
    expect(screen.queryByText("Buscar em tudo")).toBeNull();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.actionLabel).toBe("Ver tudo");
    expect(chrome?.footer?.summaryTitle).toBe("149 itens no seu perfil");

    // Live typing (debounced, no search button).
    await user.type(screen.getByTestId("search-field"), "funcao");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(globalSearch).toHaveBeenCalledWith("funcao", 10, 0);
    expect(screen.getByText(/149 resultados para/)).toBeTruthy();

    // Type card -> filtered list with chips and right metadata.
    await user.press(screen.getByTestId("search-type-lessons"));
    expect(screen.getByText("Mostrando 1 de 6")).toBeTruthy();
    expect(screen.getByText(/Matemática · Função quadrática · 13 min/)).toBeTruthy();
    expect(useUiStore.getState().questionChrome?.footer?.actionLabel).toBe("Limpar");

    // Item opens the destination directly and remembers the term.
    await user.press(screen.getByTestId("search-item-lessons-les-1"));
    expect(onOpenLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "les-1" }));
    expect(saveSearchRecents).toHaveBeenCalledWith(["funcao", "ENEM"]);

    // Back keeps the term.
    await user.press(screen.getByTestId("search-back-to-grade"));
    expect(screen.getByTestId("search-field").props.value).toBe("funcao");
    expect(screen.getByTestId("search-type-questions")).toBeTruthy();
  });

  it("Ver tudo lists every type; note/flashcard/module open direct, seal kept, back hidden", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onOpenSubject = jest.fn();
    await renderWithProviders(
      <GlobalSearchSection
        current={current}
        onOpenSubject={onOpenSubject}
        onOpenLesson={jest.fn()}
      />,
    );
    await user.type(screen.getByTestId("search-field"), "funcao");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.onPress();
    });

    // Question: statement + unofficial seal, never the answer.
    expect(screen.getByText("Qual é o vértice da função quadrática?")).toBeTruthy();
    expect(screen.getByText(/Não oficial/)).toBeTruthy();
    expect(screen.queryByText(/RESPOSTA-SECRETA/)).toBeNull();
    expect(screen.getByText("Vértice da parábola?")).toBeTruthy();

    await user.press(screen.getByTestId("search-item-notes-note-1"));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/study",
      params: { section: "notes", noteId: "note-1" },
    });

    await user.press(screen.getByTestId("search-item-flashcards-card-1"));
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/practice",
        params: expect.objectContaining({ section: "flashcards", cardId: "card-1" }),
      }),
    );

    await user.press(screen.getByTestId("search-item-modules-top-1"));
    expect(onOpenSubject).toHaveBeenCalledWith("sub-1", "Função quadrática");
  });

  it("empty result offers clickable suggestions and clear", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    (globalSearch as jest.Mock).mockImplementation(async (query: string) =>
      query.trim()
        ? fixture({
            subjects: [],
            modules: [],
            lessons: [],
            notes: [],
            questions: [],
            flashcards: [],
            counts: {
              subjects: 0,
              modules: 0,
              lessons: 0,
              notes: 0,
              questions: 0,
              flashcards: 0,
              tasks: 0,
            },
          })
        : fixture(),
    );
    await renderWithProviders(
      <GlobalSearchSection current={current} onOpenSubject={jest.fn()} onOpenLesson={jest.fn()} />,
    );
    await user.type(screen.getByTestId("search-field"), "xyzabc");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.getByText("Nada para “xyzabc”")).toBeTruthy();
    expect(screen.getByText("Tente:")).toBeTruthy();
    await user.press(screen.getByTestId("search-clear"));
    expect(screen.getByTestId("search-field").props.value).toBe("");
  });

  it("One UI 9.0 floats the same field at the bottom and drops the summary bar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    useUiStore.getState().setThemeId("one-ui-dark");
    await renderWithProviders(
      <ThemeProvider>
        <Screen title="Buscar" transitionKey="search:one-ui">
          <GlobalSearchSection
            current={current}
            onOpenSubject={jest.fn()}
            onOpenLesson={jest.fn()}
          />
        </Screen>
      </ThemeProvider>,
    );
    await act(async () => {
      jest.advanceTimersByTime(50);
    });

    // One field only, hosted by Screen above the island; the
    // pinned summary chrome stays out of the floating slot.
    expect(screen.getAllByTestId("search-field")).toHaveLength(1);
    expect(screen.getByTestId("search-hero")).toBeTruthy();
    expect(useUiStore.getState().questionChrome).toBeNull();

    await user.type(screen.getByTestId("search-field"), "funcao");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(globalSearch).toHaveBeenCalledWith("funcao", 10, 0);
    expect(screen.getByText(/149 resultados para/)).toBeTruthy();
    expect(screen.getByTestId("search-clear")).toBeTruthy();
    expect(useUiStore.getState().questionChrome).toBeNull();
  });
});
