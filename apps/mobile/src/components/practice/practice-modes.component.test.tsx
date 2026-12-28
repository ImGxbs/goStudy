import { act, fireEvent, screen, userEvent, waitFor } from "@testing-library/react-native";

import * as practiceService from "../../practice/practice-service";
import { useUiStore } from "../../store/ui-store";

import { renderWithProviders } from "../../test-utils/render";
import { PracticeModes } from "./practice-modes";

// Press/entrance animations use real timers otherwise and leak
// past teardown (same guard as the other component tests).
jest.useFakeTimers();

afterEach(() => {
  useUiStore.getState().setQuestionChrome(null);
});

jest.mock("../../practice/practice-service", () => ({
  completeDailySession: jest.fn(),
  createExamWithQuestions: jest.fn(),
  // Never resolves: the cold hub must paint before modes data.
  loadPracticeModesData: jest.fn(() => new Promise(() => undefined)),
  prepareSession: jest.fn(() => new Promise(() => undefined)),
  releaseSeedFillMemory: jest.fn(),
}));

jest.mock("../../practice/question-seed-logic", () => ({
  warmQuestionSeedCandidates: jest.fn(),
}));

jest.mock("../../services/device-profile-service", () => ({
  isLowEndModeActive: () => true,
}));

jest.mock("../../refinement/resume-store", () => ({
  loadResumeStateRaw: jest.fn(async () => null),
  saveResumeStateSoon: jest.fn(),
}));

describe("PracticeModes cold hub", () => {
  it("paints hero and mode cards before modes data resolves", async () => {
    await renderWithProviders(
      <PracticeModes
        data={null}
        onChanged={jest.fn()}
        onOpenTools={jest.fn()}
        onGoStudy={jest.fn()}
      />,
    );

    expect(screen.getByTestId("practice-mode-daily")).toBeOnTheScreen();
    expect(screen.getByTestId("practice-mode-fixation")).toBeOnTheScreen();
    expect(screen.getByTestId("practice-mode-review")).toBeOnTheScreen();
    expect(screen.getByTestId("practice-mode-challenge")).toBeOnTheScreen();
    expect(screen.getByTestId("practice-mode-simulado")).toBeOnTheScreen();
    // Sketch A: wide past-exams card + slim tools/offline row.
    expect(screen.getByTestId("practice-past-exams")).toBeOnTheScreen();
    expect(screen.getByTestId("practice-tools")).toBeOnTheScreen();
    expect(screen.getByTestId("practice-offline-toggle")).toBeOnTheScreen();
  });
});

describe("PracticeModes setup B (grade de matérias)", () => {
  it("opens Fixação pre-selected on the grid, with search, ver todas and the fixed summary bar", async () => {
    const subjects = [
      { id: "por", name: "Português" },
      { id: "mat", name: "Matemática" },
      { id: "cie", name: "Ciências" },
      { id: "his", name: "História" },
      { id: "geo", name: "Geografia" },
      { id: "bio", name: "Biologia" },
      { id: "art", name: "Artes" },
      { id: "fra", name: "Francês" },
    ];
    const modesData = {
      practice: {
        subjects,
        topics: [],
        questions: [],
        attempts: [],
        exams: [],
      },
      modules: [],
      tracks: [],
      subjectQuestionCounts: {
        por: 857,
        mat: 917,
        cie: 1067,
        his: 367,
        geo: 327,
        bio: 203,
        art: 90,
        fra: 3,
      },
      goalTrackId: null,
      dailyDoneToday: false,
      streak: 0,
      nearMilestone: null,
    };
    jest.mocked(practiceService.loadPracticeModesData).mockResolvedValue(modesData as never);
    jest.mocked(practiceService.prepareSession).mockResolvedValue({
      mode: "fixation",
      questions: [],
      targetCount: 10,
      partial: true,
      filledCount: 0,
      timeLimitSeconds: null,
      dateKey: null,
    } as never);

    await renderWithProviders(
      <PracticeModes
        data={{} as never}
        onChanged={jest.fn()}
        onOpenTools={jest.fn()}
        onGoStudy={jest.fn()}
      />,
    );
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.press(await screen.findByTestId("practice-mode-fixation"));

    // Direct question + recipe + search, as sketched in B.
    expect(await screen.findByText("Qual matéria quer fixar?")).toBeOnTheScreen();
    expect(screen.getByTestId("practice-setup-search")).toBeOnTheScreen();
    // Six tiles first; the thin subject waits behind "ver todas".
    expect(screen.getByTestId("fixation-subject-0")).toBeOnTheScreen();
    expect(screen.queryByText("Francês")).toBeNull();
    // Pre-selected: the summary bar is already armed above the island.
    expect(useUiStore.getState().questionChrome?.footer).toMatchObject({
      summaryTitle: "Português",
      actionLabel: "Começar",
      testID: "practice-mode-start",
      disabled: false,
    });

    // Tapping another tile moves the check and the summary.
    await user.press(screen.getByTestId("fixation-subject-1"));
    expect(useUiStore.getState().questionChrome?.footer?.summaryTitle).toBe("Matemática");
    expect(screen.getByTestId("fixation-subject-1").props.accessibilityState).toMatchObject({
      selected: true,
      checked: true,
    });

    // "Ver todas" reveals the long tail with its honest count.
    await user.press(screen.getByText("Ver todas as matérias"));
    expect(await screen.findByText("Francês")).toBeOnTheScreen();
    expect(screen.getByText(/poucas no banco/)).toBeOnTheScreen();

    // Search is accent-insensitive.
    fireEvent.changeText(screen.getByTestId("practice-setup-search"), "frances");
    await waitFor(() => expect(screen.queryByText("Matemática")).toBeNull());
    expect(screen.getByText("Francês")).toBeOnTheScreen();
    fireEvent.changeText(screen.getByTestId("practice-setup-search"), "");

    // The fixed bar starts the chosen subject in one tap.
    const footer = useUiStore.getState().questionChrome?.footer;
    expect(footer).not.toBeNull();
    await act(async () => {
      footer?.onPress();
    });
    expect(practiceService.prepareSession).toHaveBeenCalledWith(
      "fixation",
      { subjectId: "mat" },
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    // The pinned chrome is focus/owner-scoped (useOwnedQuestionChrome
    // + root pathname backstop) so this bar cannot leak onto other
    // screens when tabs switch with the setup open (Gabriel,
    // 2026-12-28); blur/unmount cleanup is not observable here —
    // RNTL unmount does not flush under fake timers.
  });
});
