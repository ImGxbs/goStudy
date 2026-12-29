/** Matéria B+: clean-title continue hero (Assistir + Resumir),
 * numbered trail grade fusing state/mastery (current ring/seal,
 * review orange seal, preparing 0/0, flashcards last tile),
 * placement as quiet row + shortcut, no duplicated mastery
 * list, module drawer (preview + Ver todas, Praticar, override),
 * fixed Praticar bar on /study. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { SubjectLessons } from "./subject-lessons";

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

const mockLoadData = jest.fn();
const mockPreparePlacement = jest.fn();
jest.mock("../../refinement/refinement-service", () => ({
  loadRefinementData: (...args: unknown[]) => mockLoadData(...args),
  loadReviewTopicIds: () => Promise.resolve(new Set(["delta"])),
  preparePlacement: (...args: unknown[]) => mockPreparePlacement(...args),
  applyPlacement: () => Promise.resolve(),
  clearPlacement: () => Promise.resolve(),
  setMasteryOverride: () => Promise.resolve(),
  loadAttemptsByIds: () => Promise.resolve({}),
}));
jest.mock("../../refinement/resume-store", () => ({
  loadResumeStateRaw: () => Promise.resolve(null),
  saveResumeStateSoon: jest.fn(),
}));
jest.mock("../refinement/ai-tools", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  return { SummaryPanel: () => <View testID="summary-panel" /> };
});
jest.mock("../refinement/slice-d-cards", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return {
    ShareModuleButton: ({ topicId }: { topicId: string | null }) => (
      <Text>{topicId ? "Compartilhar módulo" : "Compartilhar matéria"}</Text>
    ),
  };
});
jest.mock("../refinement/runners", () => ({ QuestionRunner: () => null }));
jest.mock("../retention/honest-milestones", () => ({
  NearMilestoneLine: () => null,
  PeakEndClosingCard: () => null,
}));

jest.useFakeTimers();

const base = {
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
  profileId: "p1",
};
const subject: Subject = {
  ...base,
  id: "mat",
  categoryId: null,
  name: "Matemática",
  colorToken: null,
  icon: null,
  sortOrder: 0,
  archivedAt: null,
  isFavorite: false,
};
const topic = (id: string, name: string, sortOrder: number): Topic => ({
  ...base,
  id,
  subjectId: "mat",
  parentTopicId: null,
  name,
  sortOrder,
  isFavorite: false,
});
const topics = [
  topic("alfa", "Alfa", 0),
  topic("beta", "Beta", 1),
  topic("gama", "Gama", 2),
  topic("delta", "Delta", 3),
];
const lesson = (
  id: string,
  topicId: string,
  title: string,
  sortOrder: number,
  completedAt: string | null,
): Lesson => ({
  ...base,
  id,
  subjectId: "mat",
  topicId,
  categoryId: null,
  title,
  kind: "video",
  url: null,
  description: null,
  durationSeconds: 780,
  thumbnailUrl: null,
  provider: "youtube",
  providerRef: null,
  isFavorite: false,
  lastOpenedAt: null,
  completedAt,
  sortOrder,
  metadataRefreshedAt: null,
  videoHealth: "unknown",
  videoHealthCheckedAt: null,
  videoHealthFailures: 0,
  videoReplacedFromRef: null,
  videoReplacedAt: null,
});
const lessons = [
  lesson("l0", "alfa", "Aula única de Alfa", 0, "2026-12-28T00:00:00.000Z"),
  lesson("l1", "beta", "Aula 1 · Beta - Introdução #matematica #videoaula #proflemuel", 0, null),
  lesson("l2", "beta", "Aula 2 · Beta - Ângulos #matematica", 1, null),
  lesson("l3", "beta", "Aula 3 · Beta - Áreas #matematica", 2, null),
  lesson("l4", "beta", "Aula 4 · Beta - Volumes #matematica", 3, null),
  lesson("l5", "delta", "Aula 1 · Delta - Razão #matematica", 0, null),
];

function refinementData() {
  const moduleInfo = (entry: Topic, state: string, score: number) => ({
    subject,
    topic: entry,
    mastery: {
      topicId: entry.id,
      state,
      score,
      accuracy: null,
      lessonFraction: 0,
      overridden: false,
    },
    lessonsTotal: 0,
    lessonsCompleted: 0,
    lessonsOpened: 0,
    gradedAttempts: 0,
    correctAttempts: 0,
    distinctQuestionsAttempted: 0,
    consolidatedFraction: null,
    override: null,
  });
  return {
    profileId: "p1",
    subjects: [subject],
    topics,
    questions: [],
    modulesBySubject: {
      mat: [
        moduleInfo(topics[0]!, "mastered", 90),
        moduleInfo(topics[1]!, "learning", 10),
        moduleInfo(topics[2]!, "not_started", 0),
        moduleInfo(topics[3]!, "learning", 24),
      ],
    },
    placements: {},
    incidenceByTopic: new Map(),
    consolidations: new Map(),
    nearMilestoneByTopic: new Map(),
  };
}

function renderSubject() {
  const onOpenLesson = jest.fn();
  const onToggleLesson = jest.fn();
  return {
    onOpenLesson,
    onToggleLesson,
    ui: (
      <SubjectLessons
        subject={subject}
        topics={topics}
        lessons={lessons}
        trackId={null}
        statuses={{ gama: { status: "preparing" } as never }}
        assembling={false}
        onOpenLesson={onOpenLesson}
        onToggleLesson={onToggleLesson}
      />
    ),
  };
}

describe("SubjectLessons (B+)", () => {
  beforeEach(() => {
    useUiStore.setState({ questionChrome: null });
    mockNavigate.mockReset();
    mockLoadData.mockReset().mockResolvedValue(refinementData());
    mockPreparePlacement
      .mockReset()
      .mockResolvedValue({ subject, modules: [], questions: [], partial: true, filledCount: 0 });
  });

  it("hero limpo + grade fundida, sem lista duplicada, barra Praticar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui, onOpenLesson } = renderSubject();
    await renderWithProviders(ui);

    // Hero: current lesson, hashtags out, Assistir at 1 tap.
    expect(await screen.findByTestId("subject-hero-title")).toBeTruthy();
    expect(screen.getByText("Continuar daqui · Módulo 2 de 4")).toBeTruthy();
    expect(screen.getByText("13 min · 0/4 aulas")).toBeTruthy();
    expect(screen.getByText("Aula 1 · Beta - Introdução")).toBeTruthy();
    expect(screen.queryByText(/#matematica/)).toBeNull();
    await user.press(screen.getByTestId("subject-hero-watch"));
    expect(onOpenLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "l1" }));

    // One numbered trail grade: each module once, fused
    // state/mastery, current seal, review seal, honest
    // preparing, flashcards last; placement demoted to a row.
    expect(screen.getByText("Sua trilha · 1 → 4")).toBeTruthy();
    expect(screen.getByText("2", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByText("Beta")).toHaveLength(1);
    expect(screen.getByText("Você está aqui")).toBeTruthy();
    expect(screen.getByText("Revisar")).toBeTruthy();
    expect(await screen.findByText(/Domínio 24%/)).toBeTruthy();
    expect(screen.getByText(/1\/1 aulas · Dominado · Domínio 90%/)).toBeTruthy();
    expect(screen.getByText(/0\/0 aulas · Preparando as aulas…/)).toBeTruthy();
    expect(screen.getByText("Flashcards da matéria")).toBeTruthy();
    expect(screen.queryByTestId("subject-placement-tile")).toBeNull();
    expect(screen.getByTestId("subject-placement-row")).toBeTruthy();
    expect(screen.getByTestId("subject-placement-shortcut")).toBeTruthy();
    expect(screen.getByText("Teste de nivelamento · opcional")).toBeTruthy();
    expect(screen.getByText("10–15 questões do banco")).toBeTruthy();
    // The duplicated list and the foreign hint are gone.
    expect(screen.queryByText("Domínio dos módulos")).toBeNull();
    expect(screen.queryByText(/Toque em uma matéria/)).toBeNull();
    expect(screen.getByTestId("subject-flashcards")).toBeTruthy();

    // Fixed bar above the island, /study-scoped.
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.summaryTitle).toBe("Praticar Matemática");
    chrome?.footer?.onPress();
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/practice",
      params: { section: "fixation", count: "5", moduleSubjectId: "mat" },
    });
  });

  it("gaveta do módulo: aulas limpas, override, resumo e compartilhar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui, onOpenLesson } = renderSubject();
    await renderWithProviders(ui);
    await screen.findByTestId("subject-hero-title");

    await user.press(screen.getByTestId("subject-module-beta"));
    expect(await screen.findAllByText("Aula 1 · Beta - Introdução")).toHaveLength(2);
    // Preview of 3, Ver todas expands the rest in place.
    expect(screen.queryByText("Aula 4 · Beta - Volumes")).toBeNull();
    await user.press(screen.getByTestId("subject-see-all-lessons"));
    expect(screen.getByText("Aula 4 · Beta - Volumes")).toBeTruthy();
    expect(screen.getByText("Marcar dominado")).toBeTruthy();
    expect(screen.getByText("Compartilhar módulo")).toBeTruthy();
    // Hero lesson summary + drawer module summary.
    expect(screen.getAllByTestId("summary-panel")).toHaveLength(2);
    expect(screen.getByText(/Domínio sobe com aulas/)).toBeTruthy();

    await user.press(screen.getByText("Aula 2 · Beta - Ângulos"));
    expect(onOpenLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "l2" }));
  });

  it("praticar este módulo sorteia do módulo em 1 toque", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui } = renderSubject();
    await renderWithProviders(ui);
    await screen.findByTestId("subject-hero-title");

    await user.press(screen.getByTestId("subject-module-beta"));
    await user.press(await screen.findByTestId("subject-practice-module"));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/practice",
      params: {
        section: "fixation",
        count: "5",
        moduleSubjectId: "mat",
        moduleTopicId: "beta",
      },
    });
  });

  it("linha de nivelamento começa o teste em 1 toque", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui } = renderSubject();
    await renderWithProviders(ui);
    await screen.findByTestId("subject-hero-title");

    await user.press(screen.getByTestId("subject-placement-row"));
    expect(mockPreparePlacement).toHaveBeenCalledWith("mat", expect.anything());
  });
});
