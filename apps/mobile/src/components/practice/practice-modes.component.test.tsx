import { screen } from "@testing-library/react-native";

import { renderWithProviders } from "../../test-utils/render";
import { PracticeModes } from "./practice-modes";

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
