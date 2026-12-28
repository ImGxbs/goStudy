import { EntranceCascadeProvider } from "../motion";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { HomeDayHero } from "./home-day-hero";

/**
 * Pilot A day-completion motion. Separate file on purpose: the
 * sketch-A suite's first test leaks overlapping act scopes, so any
 * second render root there comes up empty (pre-existing harness
 * behavior, verified with the pending hero too).
 */
describe("HomeDayHero completion celebration", () => {
  it("all-done hero celebrates once and reports it for persistence", async () => {
    const onCelebrated = jest.fn();
    const view = await renderWithProviders(
      <EntranceCascadeProvider suppressed>
        <ThemeProvider>
          <HomeDayHero
            eyebrow="Seu dia"
            title="Tudo em dia"
            summaryLabel="Você concluiu os passos de hoje"
            items={[
              {
                key: "lesson",
                label: "Aula de Português",
                chipLabel: "feito",
                icon: "play",
                status: "done",
              },
              {
                key: "daily",
                label: "Questões do dia",
                chipLabel: "feito",
                icon: "calendar-check-outline",
                status: "done",
              },
            ]}
            ctaLabel="Praticar mais"
            onPress={jest.fn()}
            accessibilityLabel="Tudo em dia"
            celebrateCompletion
            onCompletionCelebrated={onCelebrated}
          />
        </ThemeProvider>
      </EntranceCascadeProvider>,
    );
    expect(view.getByText("Tudo em dia")).toBeOnTheScreen();
    expect(view.getByRole("progressbar")).toHaveAccessibilityValue({
      min: 0,
      max: 2,
      now: 2,
    });
    expect(onCelebrated).toHaveBeenCalledTimes(1);
  });
});
