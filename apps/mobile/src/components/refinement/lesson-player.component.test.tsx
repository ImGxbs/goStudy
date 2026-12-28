/** Player A+B: one close, next-in-track visible before completing,
 * no empty Apoio tab, Praticar/Cartões are entry cards (front only). */
import { screen, userEvent } from "@testing-library/react-native";

import type { Lesson } from "@study-platform/core";

import { renderWithProviders } from "../../test-utils/render";
import { LessonPlayer } from "./lesson-player";

jest.mock("react-native-webview", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native") as typeof import("react-native");
  return { WebView: (props: object) => <View {...props} testID="lesson-webview" /> };
});
jest.mock("../../refinement/refinement2c-service", () => ({
  loadWatchProgress: jest.fn(async () => null),
  saveWatchProgress: jest.fn(async () => undefined),
}));
jest.mock("../../services/content-service", () => ({
  markLessonOpened: jest.fn(async () => undefined),
  openLesson: jest.fn(async () => undefined),
  setLessonCompleted: jest.fn(async () => undefined),
}));
jest.mock("../../services/learning-service", () => ({
  dueFlashcards: jest.fn(async () => [
    {
      id: "card-1",
      subjectId: "mat",
      topicId: "funcoes",
      front: "O que é uma função?",
      back: "RESPOSTA-SECRETA",
    },
    { id: "card-2", subjectId: "fis", topicId: null, front: "Outra matéria", back: "x" },
  ]),
}));
jest.mock("../../services/video-health-service", () => ({
  markLessonEmbedUnavailable: jest.fn(async () => undefined),
}));
jest.mock("../../services/diagnostics-service", () => ({
  logBestEffortFailure: jest.fn(),
}));

jest.useFakeTimers();

function lesson(overrides: Partial<Lesson> = {}): Lesson {
  return {
    id: "lesson-1",
    profileId: "profile-1",
    subjectId: "mat",
    topicId: "funcoes",
    categoryId: null,
    title: "Funções do 1º grau",
    kind: "video",
    url: "https://www.youtube.com/watch?v=abcdefghijk",
    description: null,
    durationSeconds: 1200,
    thumbnailUrl: null,
    provider: "youtube",
    providerRef: "abcdefghijk",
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
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "device-1",
    revision: 1,
    ...overrides,
  } as Lesson;
}

describe("LessonPlayer A+B", () => {
  it("one close, context line, next visible before completing, Praticar entry", async () => {
    const onPractice = jest.fn();
    const onNextLesson = jest.fn();
    const next = lesson({ id: "lesson-2", title: "Funções do 2º grau" });
    await renderWithProviders(
      <LessonPlayer
        lesson={lesson()}
        subjectName="Matemática"
        moduleName="Funções"
        onClose={() => undefined}
        onChanged={() => undefined}
        nextLesson={next}
        onNextLesson={onNextLesson}
        onPractice={onPractice}
        onReviewFlashcards={() => undefined}
      />,
    );
    expect(screen.getAllByRole("button", { name: "Fechar player" })).toHaveLength(1);
    expect(screen.getByText("‹ Matemática · Funções")).toBeOnTheScreen();
    // Next in track before completing (not a reward afterwards).
    expect(screen.getByText("A seguir na trilha")).toBeOnTheScreen();
    expect(screen.getByText("Funções do 2º grau")).toBeOnTheScreen();
    expect(screen.getByText("Já assisti")).toBeOnTheScreen();
    // No diagram matches this title conservatively in a way the
    // test depends on: either Apoio exists or Praticar opens.
    const user = userEvent.setup();
    const practiceTab = screen.queryByRole("radio", { name: /Praticar/ });
    if (practiceTab) await user.press(practiceTab);
    expect(screen.getByText("5 questões deste módulo")).toBeOnTheScreen();
    await user.press(screen.getByRole("button", { name: "Começar 5" }));
    expect(onPractice).toHaveBeenCalledTimes(1);
    await user.press(
      screen.getByRole("button", { name: "A seguir na trilha: Funções do 2º grau" }),
    );
    expect(onNextLesson).toHaveBeenCalledWith(next);
  });

  it("Cartões shows the module front and due count, never the back", async () => {
    await renderWithProviders(
      <LessonPlayer
        lesson={lesson()}
        subjectName="Matemática"
        moduleName="Funções"
        onClose={() => undefined}
        onChanged={() => undefined}
        onPractice={() => undefined}
        onReviewFlashcards={() => undefined}
      />,
    );
    const user = userEvent.setup();
    const cardsTab = screen.getByRole("radio", { name: /Cartões/ });
    await user.press(cardsTab);
    expect(await screen.findByText("O que é uma função?")).toBeOnTheScreen();
    expect(screen.getByText("1 vencidos neste módulo")).toBeOnTheScreen();
    expect(screen.queryByText("RESPOSTA-SECRETA")).toBeNull();
  });
});
