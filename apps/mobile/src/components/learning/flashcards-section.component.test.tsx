/** Flashcards A: single review hero with real due split, 2x2
 * creation grid (clean lesson title, no hashtags), wide rows for
 * match game / your cards, forms only inside the sheet. */
import { act, screen, userEvent } from "@testing-library/react-native";
import { Alert } from "react-native";

import type { Flashcard, Subject } from "@study-platform/core";

import { dueFlashcards, gradeFlashcard, type PracticeData } from "../../services/learning-service";
import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { FlashcardsSection } from "./flashcards-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});
jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: false })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: false })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));
jest.mock("../../services/learning-service", () => ({
  createFlashcard: jest.fn(async () => undefined),
  deleteFlashcard: jest.fn(async () => undefined),
  dueFlashcards: jest.fn(async () => []),
  gradeFlashcard: jest.fn(async () => ({})),
  updateFlashcard: jest.fn(async () => undefined),
}));
jest.mock("../../catalog/auto-track-service", () => ({
  loadContinueWatching: jest.fn(async () => null),
}));
jest.mock("../../refinement/refinement2d-service", () => ({
  loadSchedulingSettings: jest.fn(async () => null),
}));
jest.mock("../../refinement/resume-store", () => ({
  loadResumeStateRaw: jest.fn(async () => null),
  saveResumeStateSoon: jest.fn(),
}));
jest.mock("../../practice/flashcard-creation-service", () => ({
  createFlashcardsFromPhoto: jest.fn(async () => ({ savedCount: 0 })),
  createFlashcardsFromText: jest.fn(async () => ({ savedCount: 0 })),
  runFlashcardPreset: jest.fn(async () => ({ savedCount: 0 })),
}));
jest.mock("../refinement/match-game", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return { MatchGame: () => <Text>Jogo de combinar (mock)</Text> };
});
jest.mock("../refinement/slice-d-cards", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return { FsrsSettingsCard: () => <Text>Ajustes FSRS (mock)</Text> };
});

const base = {
  profileId: "p1",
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

const card = (id: string, subjectId: string): Flashcard =>
  ({
    ...base,
    id,
    subjectId,
    topicId: null,
    front: `Frente ${id}`,
    back: `Verso secreto ${id}`,
    source: "manual",
    aiProvider: null,
    aiModel: null,
    state: "review",
    dueAt: "2020-01-01T00:00:00.000Z",
    intervalDays: 1,
    easeFactor: 2.5,
    repetitions: 1,
    lapses: 0,
    lastReviewedAt: null,
    stability: null,
    difficultyState: null,
  }) as Flashcard;

const flashcards = [card("c1", "mat"), card("c2", "mat"), card("c3", "por")];
const data = {
  profileId: "p1",
  subjects,
  topics: [],
  questions: [],
  questionLists: [],
  questionListItems: [],
  exams: [],
  flashcards,
  stats: { dueFlashcards: 3 },
  mostMissed: [],
  accuracyBySubject: [],
  attempts: [],
  tags: [],
  tagAssignments: [],
} as unknown as PracticeData;

jest.useFakeTimers();

describe("FlashcardsSection (A)", () => {
  it("opens on review hero + creation grid, forms only in sheet", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(
      <GlassSheetHostProvider>
        <FlashcardsSection
          data={data}
          run={jest.fn(async (work: () => Promise<void>) => {
            await work();
            return true;
          })}
          onChanged={jest.fn()}
        />
      </GlassSheetHostProvider>,
    );

    // One hero, due split by subject, no duplicated title/button.
    expect(screen.getByText("3 cartões vencidos")).toBeTruthy();
    expect(screen.getByText("Matemática 2 · Português 1")).toBeTruthy();
    expect(screen.getByText("Revisar agora")).toBeTruthy();
    expect(screen.queryByText("Revisar vencidos (3)")).toBeNull();
    // Creation grid + wide rows; no open forms, no backs.
    expect(screen.getByText("Do meu módulo")).toBeTruthy();
    expect(screen.getByText("Dos meus erros")).toBeTruthy();
    expect(screen.getByText("Outro jeito")).toBeTruthy();
    expect(screen.getByText("Jogo de combinar")).toBeTruthy();
    expect(screen.getByText("Seus cartões")).toBeTruthy();
    expect(screen.queryByText("Captura rápida")).toBeNull();
    expect(screen.queryByText(/Verso secreto/)).toBeNull();

    // "+ Outro jeito" opens the sheet with quick capture + manual.
    await user.press(screen.getByText("Outro jeito"));
    expect(await screen.findByText("Captura rápida")).toBeTruthy();
    expect(screen.getByText("Cartão manual")).toBeTruthy();
  });

  it("your cards opens the manage list without showing backs", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(
      <GlassSheetHostProvider>
        <FlashcardsSection data={data} run={jest.fn(async () => true)} onChanged={jest.fn()} />
      </GlassSheetHostProvider>,
    );
    await user.press(screen.getByText("Seus cartões"));
    expect(await screen.findByText("Frente c1")).toBeTruthy();
    expect(screen.queryByText(/Verso secreto/)).toBeNull();
    expect(screen.queryByText(/lapsos|ease/i)).toBeNull();
  });

  // Pilot P5 session wiring regressions.
  async function startSingleCardReview() {
    jest.clearAllMocks();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    jest.mocked(dueFlashcards).mockResolvedValue([flashcards[0] as Flashcard]);
    await renderWithProviders(
      <GlassSheetHostProvider>
        <FlashcardsSection
          data={data}
          run={jest.fn(async (work: () => Promise<void>) => {
            await work();
            return true;
          })}
          onChanged={jest.fn()}
        />
      </GlassSheetHostProvider>,
    );
    await user.press(screen.getByText("Revisar agora"));
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(screen.getByText("Frente c1")).toBeTruthy();
    expect(screen.queryByText("Verso secreto c1")).toBeNull();
    return user;
  }

  async function advance(ms: number) {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  }

  it("P5: 'De novo' re-queues the same card front-only, answer out of the tree", async () => {
    jest
      .mocked(gradeFlashcard)
      .mockResolvedValue({ flashcard: flashcards[0] } as Awaited<
        ReturnType<typeof gradeFlashcard>
      >);
    const user = await startSingleCardReview();
    await user.press(screen.getByTestId("flashcard-flip-inline"));
    await advance(1000);
    expect(screen.getByText("Verso secreto c1")).toBeTruthy();
    await user.press(screen.getByText(/De novo/));
    // Exit (~420ms) + save land; the same card returns as the
    // next occurrence. Its back must not ride a reverse flip.
    await advance(520);
    expect(screen.getByText("Frente c1")).toBeTruthy();
    expect(screen.queryByText("Verso secreto c1")).toBeNull();
    expect(screen.getByTestId("flashcard-flip-inline")).toBeTruthy();
  });

  it("P5: expanded grade failure stays; last-card success exits before closing", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    jest
      .mocked(gradeFlashcard)
      .mockRejectedValueOnce(new Error("save-failed"))
      .mockResolvedValue({ flashcard: flashcards[0] } as Awaited<
        ReturnType<typeof gradeFlashcard>
      >);
    const user = await startSingleCardReview();
    await user.press(screen.getByTestId("flashcard-preview"));
    // Measure resolves first (mounting the modal), then the
    // ~450ms expansion flight lands and controls arm.
    await advance(300);
    await advance(1000);
    await user.press(screen.getByTestId("flashcard-flip"));
    await advance(1000);
    await advance(500); // grade cascade arms
    expect(screen.getAllByText("Verso secreto c1").length).toBeGreaterThan(0);
    // Save fails: card returns onto the pile, session not advanced.
    await user.press(screen.getByTestId("flashcard-grade-good"));
    await advance(1500);
    expect(jest.mocked(gradeFlashcard).mock.calls.length).toBe(1);
    expect(alert).toHaveBeenCalled();
    expect(screen.getByTestId("flashcard-expanded-card")).toBeTruthy();
    expect(screen.getAllByText("Verso secreto c1").length).toBeGreaterThan(0);
    // Save succeeds on the last card: the modal must survive the
    // throw even though the session is already done behind it.
    await user.press(screen.getByTestId("flashcard-grade-good"));
    // Session is done behind it, yet the modal is still mounted
    // for its exit (it used to unmount with the done branch).
    expect(screen.getByTestId("flashcard-expanded-card")).toBeTruthy();
    await advance(2000);
    expect(screen.queryByTestId("flashcard-expanded-card")).toBeNull();
    alert.mockRestore();
  });
});
