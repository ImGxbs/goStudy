import { getTheme } from "@study-platform/theme";
import { act, fireEvent, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";

import { EntranceCascadeProvider } from "../motion";
import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { HomeDayHero } from "./home-day-hero";

function hero(onStep = jest.fn(), onAdjust = jest.fn(), onPress = jest.fn()): ReactElement {
  return (
    <EntranceCascadeProvider suppressed>
      <ThemeProvider>
        <HomeDayHero
          eyebrow="Seu dia"
          minutesLabel="~29 min"
          title="Continuar meu dia"
          summaryLabel="2 passos restantes · 1 já feito"
          items={[
            {
              key: "lesson",
              label: "Aula de Português",
              subtitle: "Leitura e interpretação",
              chipLabel: "25 min",
              icon: "play",
              status: "pending",
              current: true,
              onPress: onStep,
            },
            {
              key: "flashcards",
              label: "11 flashcards vencidos",
              subtitle: "Revisão espaçada",
              chipLabel: "~4 min",
              icon: "cards-outline",
              status: "pending",
              onPress: jest.fn(),
            },
            {
              key: "daily",
              label: "Questões do dia",
              subtitle: "Feitas hoje",
              chipLabel: "feito",
              icon: "calendar-check-outline",
              status: "done",
            },
          ]}
          ctaLabel="Começar agora"
          onPress={onPress}
          adjustLabel="ajustar"
          onAdjust={onAdjust}
          accessibilityLabel="Continuar meu dia. Aula de Português"
        />
      </ThemeProvider>
    </EntranceCascadeProvider>
  );
}

describe("HomeDayHero sketch A", () => {
  afterEach(async () => {
    await act(async () => {
      useUiStore.getState().setThemeId("initial-dark");
    });
  });

  it("renders badges, summary, timeline rows and actions", async () => {
    const onStep = jest.fn();
    const onAdjust = jest.fn();
    const onPress = jest.fn();
    await renderWithProviders(hero(onStep, onAdjust, onPress));

    expect(screen.getByText("Seu dia")).toBeOnTheScreen();
    expect(screen.getByText("~29 min")).toBeOnTheScreen();
    expect(screen.getByText("2 passos restantes · 1 já feito")).toBeOnTheScreen();
    expect(screen.getByText("Leitura e interpretação")).toBeOnTheScreen();
    expect(screen.getByText("25 min")).toBeOnTheScreen();
    expect(screen.getByText("feito")).toBeOnTheScreen();
    expect(screen.getByRole("progressbar")).toHaveAccessibilityValue({
      min: 0,
      max: 3,
      now: 1,
    });

    fireEvent.press(screen.getByLabelText("Aula de Português. Leitura e interpretação"));
    fireEvent.press(screen.getByLabelText("ajustar"));
    fireEvent.press(screen.getByLabelText("Continuar meu dia. Aula de Português"));
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onAdjust).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);

    // Sketch A, theme-adaptive: the timeline panel is translucent
    // only over the vivid gradient; Material gets a tonal
    // container, Liquid Glass neutral standard material and
    // Minimalist a flat surface — never glass everywhere.
    const cases: [string, string][] = [
      ["initial-dark", getTheme("initial-dark").areas.practice.glassSurface],
      ["material-dark", getTheme("material-dark").colors.surfaceContainerLow],
      ["liquid-glass", getTheme("liquid-glass").colors.surface],
      ["minimalist-dark", getTheme("minimalist-dark").colors.surface],
    ];
    for (const [themeId, panelBackground] of cases) {
      // ThemeProvider subscribes to the store, so the set alone
      // re-renders; an extra rerender leaks overlapping act scopes
      // and swallows later updates in this suite.
      await act(async () => {
        useUiStore.getState().setThemeId(themeId);
      });
      expect(screen.getByTestId("home-day-panel")).toHaveStyle({
        backgroundColor: panelBackground,
      });
    }
  });
});
