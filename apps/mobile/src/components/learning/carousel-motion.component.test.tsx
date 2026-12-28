/** Front C1 (animation package C): carousel depth + press +
 * expanded open/close continuity. The close is animated now, so
 * onClose fires only after the return/fade lands — these tests
 * advance fake timers past the flight instead of expecting the
 * old dry cut. Geometry/mode decisions are unit-tested in
 * carousel-motion-logic.test.ts; here only the wiring. */
import { act, screen, userEvent } from "@testing-library/react-native";
import type { Flashcard } from "@study-platform/core";

import { renderWithProviders } from "../../test-utils/render";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { HomeFlashcardCarousel } from "./home-flashcard-carousel";

jest.useFakeTimers();

const NOW = "2026-12-28T00:00:00.000Z";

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

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe("front C1 expanded continuity", () => {
  it("closes with an animated exit: onClose only after it lands", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={[flashcard("c1", "Frente um", "Verso um")]}
        initialIndex={0}
        subjectName={() => "Matemática"}
        onClose={onClose}
      />,
    );
    await advance(1000); // opening settles
    expect(screen.getByTestId("flashcard-expanded-card")).toBeOnTheScreen();
    expect(screen.queryByText("Verso um")).not.toBeOnTheScreen();

    await user.press(screen.getByTestId("flashcard-close"));
    await advance(1000); // 220ms accelerate exit (goStudy theme)
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("re-measures the origin card on close when an origin was given", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const originRect = { x: 16, y: 300, width: 312, height: 148 };
    const onMeasureOriginRect = jest.fn(async () => originRect);
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={[flashcard("c1", "Frente um", "Verso um")]}
        initialIndex={0}
        subjectName={() => "Matemática"}
        onClose={onClose}
        originRect={originRect}
        onMeasureOriginRect={onMeasureOriginRect}
      />,
    );
    await advance(1000);
    await user.press(screen.getByTestId("flashcard-close"));
    await advance(1000);
    expect(onMeasureOriginRect).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("announces carousel position to TalkBack (3 de 12 style)", async () => {
    await renderWithProviders(
      <HomeFlashcardCarousel
        cards={[
          flashcard("c1", "Frente um", "Verso um"),
          flashcard("c2", "Frente dois", "Verso dois"),
          flashcard("c3", "Frente três", "Verso três"),
        ]}
        totalFlashcards={3}
        subjectName={() => "Matemática"}
        onOpenSection={() => undefined}
        onReviewed={() => undefined}
      />,
    );
    expect(screen.getByLabelText("Matemática. 2 de 3. Toque para expandir")).toBeOnTheScreen();
    // Fronts only: depth/press never reveal an answer.
    expect(screen.queryByText("Verso dois")).not.toBeOnTheScreen();
  });
});
