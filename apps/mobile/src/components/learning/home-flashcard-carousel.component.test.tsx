/** Home flashcard carousel restored (Gabriel, 2026-12-24):
 * front only in the compact preview (answer never visible
 * before attempting), tap expands the real card, and the
 * featured slot is never empty. */
import { screen, userEvent } from "@testing-library/react-native";
import type { Flashcard } from "@study-platform/core";

import { renderWithProviders } from "../../test-utils/render";
import { HomeFlashcardCarousel } from "./home-flashcard-carousel";

jest.useFakeTimers();

const NOW = "2026-12-24T00:00:00.000Z";

function flashcard(id: string, front: string, back: string): Flashcard {
  return {
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    originDeviceId: "test-device",
    id,
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    front,
    back,
    source: "manual",
    aiProvider: null,
    aiModel: null,
    state: "new",
    dueAt: NOW,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    lastReviewedAt: null,
    stability: null,
    difficultyState: null,
  };
}

describe("home flashcard carousel", () => {
  it("shows fronts only and expands on tap", async () => {
    const user = userEvent.setup();
    await renderWithProviders(
      <HomeFlashcardCarousel
        cards={[flashcard("c1", "Frente um", "Verso secreto")]}
        totalFlashcards={1}
        subjectName={() => "Matemática"}
        onOpenSection={() => undefined}
        onReviewed={() => undefined}
      />,
    );
    expect(screen.getByText("Frente um")).toBeOnTheScreen();
    expect(screen.queryByText("Verso secreto")).not.toBeOnTheScreen();

    await user.press(screen.getByLabelText(/Matemática/));
    expect(screen.getByTestId("flashcard-expanded-card")).toBeOnTheScreen();
    expect(screen.queryByText("Verso secreto")).not.toBeOnTheScreen();
  });

  it("never renders empty when nothing is due", async () => {
    const onOpenSection = jest.fn();
    await renderWithProviders(
      <HomeFlashcardCarousel
        cards={[]}
        totalFlashcards={0}
        subjectName={() => "Matemática"}
        onOpenSection={onOpenSection}
        onReviewed={() => undefined}
      />,
    );
    expect(screen.getAllByText(/flashcards/i).length).toBeGreaterThan(0);
  });

  it("first use invites creating, never claims review is up to date", async () => {
    const onOpenSection = jest.fn();
    const onPracticeDaily = jest.fn();
    await renderWithProviders(
      <HomeFlashcardCarousel
        cards={[]}
        totalFlashcards={0}
        subjectName={() => "Matemática"}
        onOpenSection={onOpenSection}
        onPracticeDaily={onPracticeDaily}
        onReviewed={() => undefined}
      />,
    );
    expect(screen.getByText("Seus primeiros flashcards")).toBeOnTheScreen();
    expect(screen.queryByText(/Nenhum flashcard vencido/)).toBeNull();
    expect(
      screen.queryByTestId("empty-state-art-flashcards-em-dia", {
        includeHiddenElements: true,
      }),
    ).toBeNull();

    const user = userEvent.setup();
    await user.press(screen.getByRole("button", { name: "Seus primeiros flashcards" }));
    expect(onOpenSection).toHaveBeenCalledTimes(1);
    expect(onPracticeDaily).not.toHaveBeenCalled();
  });

  it("cards exist, none due: illustrated all-done taps to Questões do dia", async () => {
    const onOpenSection = jest.fn();
    const onPracticeDaily = jest.fn();
    await renderWithProviders(
      <HomeFlashcardCarousel
        cards={[]}
        totalFlashcards={7}
        subjectName={() => "Matemática"}
        onOpenSection={onOpenSection}
        onPracticeDaily={onPracticeDaily}
        onReviewed={() => undefined}
      />,
    );
    expect(screen.getByText("Revisão em dia")).toBeOnTheScreen();
    expect(screen.getByText(/Nenhum flashcard vencido agora/)).toBeOnTheScreen();
    expect(
      screen.getByTestId("empty-state-art-flashcards-em-dia", {
        includeHiddenElements: true,
      }),
    ).toBeOnTheScreen();

    const user = userEvent.setup();
    await user.press(screen.getByRole("button", { name: "Praticar Questões do dia" }));
    expect(onPracticeDaily).toHaveBeenCalledTimes(1);
    expect(onOpenSection).not.toHaveBeenCalled();
  });
});
