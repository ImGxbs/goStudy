/** Ver todas A "Continuar + grade": continue hero in 1 tap, tonal
 * grade without repeating the hero subject, ★ marker only,
 * outside-goal group with the C phrase, completed collapsed (B),
 * fixed bar armed above the island, first-use and empty states. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import { trackById } from "../../catalog/catalog-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { SubjectsAllSection, type SubjectsAllSectionProps } from "./subjects-all-section";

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

function topic(id: string, subjectId: string, name: string): Topic {
  return { ...base, id, subjectId, parentTopicId: null, name, sortOrder: 0, isFavorite: false };
}

function lesson(
  id: string,
  subjectId: string,
  topicId: string,
  patch: Partial<Lesson> = {},
): Lesson {
  return {
    ...base,
    id,
    subjectId,
    topicId,
    categoryId: null,
    title: id,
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

const math = subject("s-math", "Matemática", { isFavorite: true });
const portuguese = subject("s-pt", "Português", { isFavorite: true });
const biology = subject("s-bio", "Ciências");
const history = subject("s-hist", "História");
const robotics = subject("s-rob", "Robótica");
const mathTopic = topic("t-math", "s-math", "Funções");
const ptTopic = topic("t-pt", "s-pt", "Interpretação");
const bioTopic = topic("t-bio", "s-bio", "Células");
const histTopic = topic("t-hist", "s-hist", "Brasil Colônia");
const robTopic = topic("t-rob", "s-rob", "Sensores");

const watched = { completedAt: "2026-12-28T10:00:00.000Z" };
const lessons: Lesson[] = [
  lesson("l-math-1", "s-math", "t-math", { title: "Função afim: gráfico e raiz", ...watched }),
  lesson("l-math-2", "s-math", "t-math", {
    title: "Função quadrática",
    sortOrder: 1,
    lastOpenedAt: "2026-12-29T09:00:00.000Z",
  }),
  lesson("l-pt-1", "s-pt", "t-pt", { title: "Texto e contexto", ...watched }),
  lesson("l-pt-2", "s-pt", "t-pt", { title: "Inferência", sortOrder: 1 }),
  lesson("l-bio-1", "s-bio", "t-bio", { title: "A célula", ...watched }),
  lesson("l-bio-2", "s-bio", "t-bio", { title: "Organelas", sortOrder: 1 }),
  lesson("l-hist-1", "s-hist", "t-hist", { title: "Chegada dos portugueses", ...watched }),
  lesson("l-rob-1", "s-rob", "t-rob", { title: "Sensores ultrassônicos" }),
];

function props(patch: Partial<SubjectsAllSectionProps> = {}): SubjectsAllSectionProps {
  return {
    subjects: [math, portuguese, biology, history, robotics],
    topics: [mathTopic, ptTopic, bioTopic, histTopic, robTopic],
    lessons,
    track: trackById("vestibulinho-etec"),
    continueEntry: { subject: math, topic: mathTopic, lesson: lessons[1] as Lesson },
    assembling: false,
    assemblyProgress: null,
    onOpenSubject: jest.fn(),
    onWatchLesson: jest.fn(),
    onOpenCatalog: jest.fn(),
    onManage: jest.fn(),
    onGoPractice: jest.fn(),
    ...patch,
  };
}

describe("SubjectsAllSection (Ver todas A)", () => {
  it("continue hero watches in 1 tap; grade groups without repeating the hero", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<SubjectsAllSection {...p} />);

    expect(screen.getByText("CONTINUAR · Matemática ★")).toBeTruthy();
    expect(screen.getByText("Função quadrática")).toBeTruthy();
    expect(screen.getByText("Assistir agora")).toBeTruthy();
    // Hero subject never repeats as a grade tile.
    expect(screen.queryByTestId("subjects-all-tile-s-math")).toBeNull();
    // Continuando (Português, Ciências) + fora do objetivo
    // (Robótica) + concluídas recolhidas (História 1/1).
    expect(screen.getByText("Continuando")).toBeTruthy();
    expect(screen.getByTestId("subjects-all-tile-s-pt")).toBeTruthy();
    expect(screen.getByTestId("subjects-all-tile-s-bio")).toBeTruthy();
    expect(screen.getByText("Fora do objetivo · 1")).toBeTruthy();
    expect(screen.getByText("Estudar não troca seu objetivo")).toBeTruthy();
    expect(screen.getByTestId("subjects-all-tile-s-rob")).toBeTruthy();
    expect(screen.queryByTestId("subjects-all-tile-s-hist")).toBeNull();
    // ★ marker on the favorite tile, no goal chips / instruction.
    expect(
      screen.getByTestId("subjects-all-star-s-pt", { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(screen.queryByText(/Trocar de objetivo/)).toBeNull();
    expect(screen.queryByText(/Toque em uma matéria/)).toBeNull();

    await user.press(screen.getByTestId("subjects-all-hero"));
    expect(p.onWatchLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "l-math-2" }));
    expect(p.onOpenSubject).not.toHaveBeenCalled();

    await user.press(screen.getByTestId("subjects-all-tile-s-pt"));
    expect(p.onOpenSubject).toHaveBeenCalledWith("s-pt");

    // Completed line expands in place (sketch B graft).
    await user.press(screen.getByTestId("subjects-all-completed"));
    expect(screen.getByTestId("subjects-all-tile-s-hist")).toBeTruthy();
  });

  it("fixed bar: favorites summary, quiet Gerenciar, Catálogo primary", async () => {
    const p = props();
    await renderWithProviders(<SubjectsAllSection {...p} />);

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.summaryTitle).toBe("2 favoritas destacadas");
    expect(chrome?.footer?.actionLabel).toBe("Catálogo");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Gerenciar");

    chrome?.footer?.onPress();
    expect(p.onOpenCatalog).toHaveBeenCalledTimes(1);
    chrome?.footer?.secondary?.onPress();
    expect(p.onManage).toHaveBeenCalledTimes(1);
  });

  it("first use: hero is the first lesson ready, grade Para começar", async () => {
    const fresh = lessons.map((item) => ({ ...item, completedAt: null, lastOpenedAt: null }));
    const p = props({
      lessons: fresh,
      continueEntry: { subject: math, topic: mathTopic, lesson: fresh[0] as Lesson },
    });
    await renderWithProviders(<SubjectsAllSection {...p} />);

    expect(screen.getByText("PRIMEIRA AULA · Matemática ★")).toBeTruthy();
    expect(screen.getByText("Começar agora")).toBeTruthy();
    expect(screen.getByText("Tudo já vem pronto · sem montar nada")).toBeTruthy();
    expect(screen.getByText("Para começar")).toBeTruthy();
    expect(screen.queryByText("Continuando")).toBeNull();
  });

  it("zero subjects: honest empty state with Catálogo action, no bar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ subjects: [], topics: [], lessons: [], continueEntry: null, track: null });
    await renderWithProviders(<SubjectsAllSection {...p} />);

    expect(screen.getByText("Nenhuma matéria ainda")).toBeTruthy();
    expect(useUiStore.getState().questionChrome).toBeNull();
    await user.press(screen.getByText("Explorar catálogo"));
    expect(p.onOpenCatalog).toHaveBeenCalledTimes(1);
  });

  it("preparing: hero says so honestly and the bar does not block", async () => {
    const p = props({
      lessons: [],
      continueEntry: null,
      assembling: true,
      assemblyProgress: {
        totalModules: 40,
        watchableModules: 12,
        readyModules: 12,
        remainingModules: 28,
        complete: false,
      },
    });
    await renderWithProviders(<SubjectsAllSection {...p} />);

    expect(screen.getByText("Preparando 12 de 40 módulos")).toBeTruthy();
    expect(screen.getAllByText("Aulas sendo preparadas…").length).toBeGreaterThan(0);
    expect(screen.queryByText(/0\/0 aulas/)).toBeNull();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Preparando o resto…");
    expect(chrome?.footer?.summarySubtitle).toBe("as prontas já dá pra assistir");
  });
});
