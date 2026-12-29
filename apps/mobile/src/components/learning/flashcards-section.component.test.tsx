/** Flashcards A: single review hero with real due split, 2x2
 * creation grid (clean lesson title, no hashtags), wide rows for
 * match game / your cards, forms only inside the sheet. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Flashcard, Subject } from "@study-platform/core";

import type { PracticeData } from "../../services/learning-service";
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
});
