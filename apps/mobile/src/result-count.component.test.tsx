import { act, fireEvent, screen } from "@testing-library/react-native";
import { Pressable } from "react-native";
import { Text } from "./components/app-text";

import { initialDarkTheme } from "@study-platform/theme";

import { HeroCard } from "./components/hero-card";
import { AnimatedResultCount, ResultDeltaEntrance } from "./result-count";
import { countIntegerAt, createResultCountController } from "./result-count-logic";
import { useUiStore } from "./store/ui-store";
import { renderWithProviders } from "./test-utils/render";

const FINAL_LABEL = "32 de 40 certas. Resultado · 80% · Tempo: 12:00";

function countingHero(controller = createResultCountController()) {
  return (
    <AnimatedResultCount controller={controller}>
      {(progress) => (
        <HeroCard
          area={initialDarkTheme.areas.practice}
          icon="medal-outline"
          title={`${countIntegerAt(progress, 32)} de 40 certas`}
          subtitle="Resultado · 80% · Tempo: 12:00"
          accessibilityLabel={FINAL_LABEL}
          tabularNumbers
        />
      )}
    </AnimatedResultCount>
  );
}

describe("result count-up hero (Pilot E1)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await act(async () => useUiStore.setState({ reduceMotion: false }));
  });

  it("TalkBack label is born final while the visual number counts", async () => {
    const controller = createResultCountController();
    await renderWithProviders(countingHero(controller));
    // Final value announced from frame 1; intermediates are visual
    // only (hidden from the a11y tree), starting at zero.
    expect(screen.getByLabelText(FINAL_LABEL)).toBeOnTheScreen();
    expect(screen.getByText("0 de 40 certas", { includeHiddenElements: true })).toBeOnTheScreen();
    // Touch settle lands exactly on the real value.
    await act(async () => controller.settle());
    expect(screen.getByText("32 de 40 certas", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByLabelText(FINAL_LABEL)).toBeOnTheScreen();
  });

  it("reduced motion renders the final value immediately, no count", async () => {
    await act(async () => useUiStore.setState({ reduceMotion: true }));
    await renderWithProviders(countingHero());
    expect(screen.getByText("32 de 40 certas", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByLabelText(FINAL_LABEL)).toBeOnTheScreen();
  });

  it("delta row content is tappable from frame 1 during the stagger", async () => {
    const onPress = jest.fn();
    await renderWithProviders(
      <ResultDeltaEntrance index={5}>
        <Pressable accessibilityRole="button" accessibilityLabel="Revisar erros" onPress={onPress}>
          <Text>Revisar erros</Text>
        </Pressable>
      </ResultDeltaEntrance>,
    );
    await fireEvent.press(screen.getByLabelText("Revisar erros"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
