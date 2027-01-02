/** Pilot P5 wiring: attempt pause (answer out of the tree),
 * intentional "Virar cartão" (card tap does not flip in review),
 * grade cascade buttons with intervals, graded exit to the next
 * card front-only, visible compact pile, inline flip swapping
 * faces only past profile. Legacy (Home) expanded keeps the
 * tap-to-flip hint — the carousel path is untouched. */
import { act, screen, userEvent } from "@testing-library/react-native";
import { Text } from "react-native";
import type { Flashcard } from "@study-platform/core";

import { renderWithProviders } from "../../test-utils/render";
import { useSheetPresenceOpen } from "../sheet-presence";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { resolveFlashcardP5Motion } from "./flashcard-p5-motion-logic";
import { P5CompactStack, P5GradeCascadeItem, P5InlineCard } from "./flashcard-p5-motion";

function PresenceProbe() {
  const open = useSheetPresenceOpen();
  return <Text>{open ? "ilha-desmaterializada" : "ilha-presente"}</Text>;
}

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

const cards = [
  flashcard("c1", "Qual organela produz ATP?", "Mitocôndria"),
  flashcard("c2", "Ano da Proclamação da República?", "1889"),
];

describe("P5 expanded review card", () => {
  it("attempt pause, intentional flip, grades, next front-only", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onGrade = jest.fn(async () => undefined);
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={cards}
        initialIndex={0}
        subjectName={() => "Biologia"}
        onClose={() => undefined}
        onGrade={onGrade}
        gradeLabel={(_card, grade) => `${grade} · 1 d`}
        reviewMotion
      />,
    );
    await advance(600); // ~450ms expansion lands
    // Attempt pause: front + invite, answer nowhere in the tree.
    expect(screen.getByText("Qual organela produz ATP?")).toBeOnTheScreen();
    expect(screen.getByText("Pense na resposta antes de virar")).toBeOnTheScreen();
    expect(screen.queryByText("Mitocôndria")).not.toBeOnTheScreen();
    expect(screen.getByTestId("flashcard-flip")).toBeOnTheScreen();

    // Tapping the card itself does NOT flip in review (P5).
    await user.press(screen.getByTestId("flashcard-expanded-card"));
    await advance(600);
    expect(screen.queryByText("Mitocôndria")).not.toBeOnTheScreen();

    // Intentional Virar cartão: back only past profile.
    await user.press(screen.getByTestId("flashcard-flip"));
    await advance(10);
    expect(screen.queryByText("Mitocôndria")).not.toBeOnTheScreen();
    await advance(600);
    expect(screen.getByText("Mitocôndria")).toBeOnTheScreen();
    // Grade cascade buttons carry their intervals.
    for (const grade of ["again", "hard", "good", "easy"]) {
      expect(screen.getByTestId(`flashcard-grade-${grade}`)).toBeOnTheScreen();
      expect(screen.getByText(`${grade} · 1 d`)).toBeOnTheScreen();
    }

    await advance(1000); // cascade armed + settled
    // Grade Bom: exit, next card born from the pile front-only.
    await user.press(screen.getByTestId("flashcard-grade-good"));
    await advance(1000);
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Ano da Proclamação da República?")).toBeOnTheScreen();
    expect(screen.queryByText("1889")).not.toBeOnTheScreen();
    expect(screen.getByText("Pense na resposta antes de virar")).toBeOnTheScreen();
  });

  it("grade save failure returns the card instead of advancing", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onGrade = jest.fn(async () => {
      throw new Error("save-failed");
    });
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={cards}
        initialIndex={0}
        subjectName={() => "Biologia"}
        onClose={() => undefined}
        onGrade={onGrade}
        gradeLabel={(_card, grade) => `${grade} · 1 d`}
        reviewMotion
      />,
    );
    await advance(600);
    await user.press(screen.getByTestId("flashcard-flip"));
    await advance(1000);
    expect(screen.getByText("Mitocôndria")).toBeOnTheScreen();
    await user.press(screen.getByTestId("flashcard-grade-good"));
    await advance(1500);
    // Still the same card, back up, grades available to retry;
    // the next card was not consumed by the failed grade.
    expect(screen.getByText("Mitocôndria")).toBeOnTheScreen();
    expect(screen.queryByText("Ano da Proclamação da República?")).not.toBeOnTheScreen();
    expect(screen.getByTestId("flashcard-grade-good")).toBeOnTheScreen();
  });

  it("closing during a grade save does not poison the next opening", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    let resolveGrade: (() => void) | null = null;
    const onGrade = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveGrade = resolve;
        }),
    );
    const onClose = jest.fn();
    const element = (visible: boolean) => (
      <ExpandedFlashcard
        visible={visible}
        cards={cards}
        initialIndex={0}
        subjectName={() => "Biologia"}
        onClose={onClose}
        onGrade={onGrade}
        gradeLabel={(_card, grade) => `${grade} · 1 d`}
        reviewMotion
      />
    );
    const { rerenderWithProviders } = await renderWithProviders(element(true));
    await advance(600);
    await user.press(screen.getByTestId("flashcard-flip"));
    await advance(1000);
    await user.press(screen.getByTestId("flashcard-grade-good"));
    // Close while the save is still in flight, then let it land.
    await user.press(screen.getByTestId("flashcard-close"));
    await advance(1000);
    expect(onClose).toHaveBeenCalled();
    await act(async () => {
      resolveGrade?.();
    });
    await advance(1000);
    await rerenderWithProviders(element(false));
    await rerenderWithProviders(element(true));
    await advance(600);
    // The reopened card flips and grades normally (grading flag
    // from the interrupted save must not stick).
    await user.press(screen.getByTestId("flashcard-flip"));
    await advance(1000);
    expect(screen.getByText("Mitocôndria")).toBeOnTheScreen();
  });

  it("controls are inert while expanding; island presence releases on forced close", async () => {
    const element = (visible: boolean) => (
      <>
        <PresenceProbe />
        <ExpandedFlashcard
          visible={visible}
          cards={cards}
          initialIndex={0}
          subjectName={() => "Biologia"}
          onClose={() => undefined}
          onGrade={async () => undefined}
          reviewMotion
        />
      </>
    );
    const { rerenderWithProviders } = await renderWithProviders(element(true));
    await advance(10);
    // Still flying to center: controls invisible and unreachable,
    // island dematerialized under the veil.
    expect(screen.queryByTestId("flashcard-flip")).not.toBeOnTheScreen();
    expect(screen.getByText("ilha-desmaterializada")).toBeOnTheScreen();
    await advance(600);
    expect(screen.getByTestId("flashcard-flip")).toBeOnTheScreen();
    await rerenderWithProviders(element(false));
    await advance(100);
    expect(screen.getByText("ilha-presente")).toBeOnTheScreen();
  });

  it("legacy expanded (Home path) keeps tap-to-flip, no attempt hint", async () => {
    await renderWithProviders(
      <ExpandedFlashcard
        visible
        cards={cards}
        initialIndex={0}
        subjectName={() => "Biologia"}
        onClose={() => undefined}
        onGrade={async () => undefined}
      />,
    );
    await advance(600);
    expect(screen.getByText("Toque para virar")).toBeOnTheScreen();
    expect(screen.queryByText("Pense na resposta antes de virar")).not.toBeOnTheScreen();
  });
});

describe("P5 inline pieces", () => {
  it("compact pile peeks by remaining cards, capped on low-end", async () => {
    const { rerenderWithProviders } = await renderWithProviders(
      <P5CompactStack remainingAfterTop={5} lowEnd={false}>
        <Text>Topo</Text>
      </P5CompactStack>,
    );
    expect(
      screen.getByTestId("flashcard-stack-peek-1", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId("flashcard-stack-peek-2", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    await rerenderWithProviders(
      <P5CompactStack remainingAfterTop={5} lowEnd>
        <Text>Topo</Text>
      </P5CompactStack>,
    );
    expect(
      screen.getByTestId("flashcard-stack-peek-1", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(
      screen.queryByTestId("flashcard-stack-peek-2", { includeHiddenElements: true }),
    ).not.toBeOnTheScreen();
    await rerenderWithProviders(
      <P5CompactStack remainingAfterTop={0} lowEnd={false}>
        <Text>Topo</Text>
      </P5CompactStack>,
    );
    expect(
      screen.queryByTestId("flashcard-stack-peek-1", { includeHiddenElements: true }),
    ).not.toBeOnTheScreen();
  });

  it("inline flip mounts the back only past profile", async () => {
    const motion = resolveFlashcardP5Motion("initial-dark", {
      reducedMotion: false,
      lowEnd: false,
    });
    const { rerenderWithProviders } = await renderWithProviders(
      <P5InlineCard
        revealed={false}
        motion={motion}
        front={<Text>Frente</Text>}
        back={<Text>Verso secreto</Text>}
      />,
    );
    await advance(400);
    expect(screen.getByText("Frente")).toBeOnTheScreen();
    expect(screen.queryByText("Verso secreto")).not.toBeOnTheScreen();
    await rerenderWithProviders(
      <P5InlineCard
        revealed
        motion={motion}
        front={<Text>Frente</Text>}
        back={<Text>Verso secreto</Text>}
      />,
    );
    await advance(10); // before profile
    expect(screen.queryByText("Verso secreto")).not.toBeOnTheScreen();
    // The eased flip curve crosses profile at ~191ms of 450ms,
    // not the linear midpoint: the back must already be mounted
    // just past it (a linear swap timer left the front riding
    // mirrored past edge-on).
    await advance(200);
    expect(screen.getByText("Verso secreto")).toBeOnTheScreen();
    await advance(400);
    expect(screen.getByText("Verso secreto")).toBeOnTheScreen();
  });

  it("grade cascade touches arm late even with no base delay (reduced)", async () => {
    const motion = resolveFlashcardP5Motion("initial-dark", {
      reducedMotion: true,
      lowEnd: false,
    });
    await renderWithProviders(
      <P5GradeCascadeItem index={0} motion={motion} baseDelayMs={0}>
        <Text>Bom · 1 d</Text>
      </P5GradeCascadeItem>,
    );
    const wrapper = () => screen.getByText("Bom · 1 d").parent;
    // The second tap of a flip double-tap must not grade unseen.
    expect(wrapper()?.props.pointerEvents).toBe("none");
    await advance(300);
    expect(wrapper()?.props.pointerEvents).toBe("auto");
  });
});
