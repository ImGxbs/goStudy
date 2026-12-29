/** Catálogo A: goal hero pre-selected + Trocar, subject grade tap
 * opens lessons, explore never changes the goal (explicit button
 * inside the track; "Completar" only on the current goal), fixed
 * bar armed on /study home only, no-goal hero is the question. */
import { screen, userEvent } from "@testing-library/react-native";

import { sectionStateStore } from "../../store/section-state-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { CatalogSection } from "./catalog-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/study",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

const mockLoadStatus = jest.fn();
const mockChooseGoal = jest.fn();
jest.mock("../../catalog/auto-track-service", () => ({
  chooseGoal: (...args: unknown[]) => mockChooseGoal(...args),
  isAssembling: () => false,
  loadAutoTrackStatus: (...args: unknown[]) => mockLoadStatus(...args),
  resumeAutoTrackAssembly: () => Promise.resolve(),
}));
jest.mock("../../catalog/module-prep-service", () => ({
  loadModulePrepStatuses: () => Promise.resolve({}),
}));

jest.useFakeTimers();

const etecStatus = {
  state: { version: 1, trackId: "vestibulinho-etec", chosenAt: "2026-12-29", queueTopicIds: [] },
  progress: {
    totalModules: 21,
    watchableModules: 21,
    readyModules: 21,
    remainingModules: 0,
    complete: true,
  },
  assembling: false,
};

function renderCatalog() {
  const onOpenSubjectLessons = jest.fn();
  const onViewSubjects = jest.fn();
  return {
    onOpenSubjectLessons,
    onViewSubjects,
    ui: (
      <CatalogSection
        subjects={[]}
        topics={[]}
        onChanged={jest.fn()}
        onOpenSubjectLessons={onOpenSubjectLessons}
        onViewSubjects={onViewSubjects}
      />
    ),
  };
}

describe("CatalogSection (A)", () => {
  beforeEach(() => {
    sectionStateStore.clear();
    useUiStore.setState({ questionChrome: null });
    mockChooseGoal.mockReset().mockResolvedValue({ firstWinArmed: false });
    mockLoadStatus.mockReset().mockResolvedValue(etecStatus);
  });

  it("home: goal hero, subject grade opens lessons, bar armed", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui, onOpenSubjectLessons, onViewSubjects } = renderCatalog();
    await renderWithProviders(ui);

    expect(await screen.findByText("SEU OBJETIVO · JÁ PRONTO")).toBeTruthy();
    expect(screen.getByText("ETEC (Centro Paula Souza)")).toBeTruthy();
    expect(screen.getByText("5 matérias · 21 módulos já prontos p/ você")).toBeTruthy();
    expect(screen.getByText("Suas matérias · toque e assista")).toBeTruthy();
    // No duplicated track list on home.
    expect(screen.queryByTestId("catalog-track-explore-enem")).toBeNull();
    expect(screen.queryByTestId("catalog-track-choose-enem")).toBeNull();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.summaryTitle).toBe("21 módulos prontos");
    expect(chrome?.footer?.summarySubtitle).toBe("sem marcar nada, sem revisar");
    expect(chrome?.footer?.actionLabel).toBe("Ver matérias");
    chrome?.footer?.onPress();
    expect(onViewSubjects).toHaveBeenCalledTimes(1);

    await user.press(screen.getByTestId("catalog-subject-portugues-ef"));
    expect(onOpenSubjectLessons).toHaveBeenCalledWith("portugues-ef", null);
    expect(mockChooseGoal).not.toHaveBeenCalled();
  });

  it("explore: track tap never changes goal; explicit button inside, no misleading Completar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui } = renderCatalog();
    await renderWithProviders(ui);
    await screen.findByText("SEU OBJETIVO · JÁ PRONTO");

    await user.press(screen.getByTestId("catalog-explore-others"));
    expect(screen.getByText("Explorar outras trilhas")).toBeTruthy();
    // Goal track excluded from "outras"; bar cleared off home.
    expect(screen.queryByTestId("catalog-track-explore-vestibulinho-etec")).toBeNull();
    expect(useUiStore.getState().questionChrome).toBeNull();

    await user.press(screen.getByTestId("catalog-track-explore-enem"));
    expect(mockChooseGoal).not.toHaveBeenCalled();
    expect(screen.getByText("Usar como meu objetivo")).toBeTruthy();
    expect(screen.queryByText("Completar minha trilha")).toBeNull();

    await user.press(screen.getByText("Usar como meu objetivo"));
    expect(mockChooseGoal).toHaveBeenCalledWith(
      "enem",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it("Trocar opens explicit choice list without explore copy", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui } = renderCatalog();
    await renderWithProviders(ui);
    await screen.findByText("SEU OBJETIVO · JÁ PRONTO");

    await user.press(screen.getByTestId("catalog-change-goal"));
    expect(screen.getByText("O que você quer conquistar?")).toBeTruthy();
    expect(screen.queryByText("Explorar outras trilhas")).toBeNull();
    expect(screen.getByTestId("catalog-track-choose-enem")).toBeTruthy();
    expect(mockChooseGoal).not.toHaveBeenCalled();
  });

  it("no goal: hero is the question, grade is tracks, tap explores only", async () => {
    mockLoadStatus.mockResolvedValue(null);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const { ui } = renderCatalog();
    await renderWithProviders(ui);

    expect(await screen.findByText("O que você quer conquistar?")).toBeTruthy();
    expect(screen.getByText("Trilhas · toque p/ ver as matérias")).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Ver trilhas");

    await user.press(screen.getByTestId("catalog-track-explore-enem"));
    expect(mockChooseGoal).not.toHaveBeenCalled();
    expect(screen.getByText("Usar como meu objetivo")).toBeTruthy();
  });
});
