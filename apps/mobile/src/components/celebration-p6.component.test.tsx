/**
 * Pilot P6 hero celebration, component surface: skip settles to
 * the final state, reduced motion is born final (crossfade, no
 * motes/skip), the score never leaks into the hero, actions are
 * the deliberate next step, and theme voices change the mote
 * field without changing the gesture.
 */
import { act, fireEvent, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";

import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { CelebrationHero } from "./celebration-p6";

function hero(overrides?: { onSeeResult?: () => void; onReviewLater?: () => void }) {
  return (
    <ThemeProvider>
      <CelebrationHero
        title="Simulado"
        answered={45}
        total={45}
        blank={0}
        timeLabel="1:42:00"
        onSeeResult={overrides?.onSeeResult ?? jest.fn()}
        onReviewLater={overrides?.onReviewLater ?? jest.fn()}
      />
    </ThemeProvider>
  );
}

describe("P6 celebration hero", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await act(async () =>
      useUiStore.setState({ reduceMotion: false, themeId: "initial-dark", lowEndMode: "auto" }),
    );
    jest.restoreAllMocks();
  });

  it("shows completion fact only: count, stats, actions — never a score", async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => undefined);
    await renderWithProviders(hero());
    expect(screen.getByTestId("celebration-p6-hero")).toBeOnTheScreen();
    expect(screen.getByText("Simulado")).toBeOnTheScreen();
    expect(screen.getByText("questões respondidas")).toBeOnTheScreen();
    expect(screen.getByText("1:42:00")).toBeOnTheScreen();
    expect(screen.getByText("Tempo")).toBeOnTheScreen();
    expect(screen.getByText("Em branco")).toBeOnTheScreen();
    expect(screen.getByText("45 de 45 respondidas")).toBeOnTheScreen();
    // Actions appear after the core (or on skip); during it
    // they are hidden from touch and TalkBack alike.
    await fireEvent.press(screen.getByTestId("celebration-p6-skip"));
    expect(screen.getByText("Ver resultado")).toBeOnTheScreen();
    expect(screen.getByText("Revisar depois")).toBeOnTheScreen();
    // No score-shaped content anywhere in the hero.
    expect(screen.queryByText(/%|acert|certas|gabarito/i)).toBeNull();
    // TalkBack announcement carries completion, not a score.
    expect(announce).toHaveBeenCalledTimes(1);
    const announcement = String(announce.mock.calls[0]?.[0]);
    expect(announcement).toContain("45 de 45");
    expect(announcement).not.toMatch(/%|acert/i);
  });

  it("skip pill settles instantly: count final, pill gone", async () => {
    await renderWithProviders(hero());
    expect(screen.getByTestId("celebration-p6-count")).toHaveTextContent("0");
    await fireEvent.press(screen.getByTestId("celebration-p6-skip"));
    expect(screen.getByTestId("celebration-p6-count")).toHaveTextContent("45");
    expect(screen.queryByTestId("celebration-p6-skip")).toBeNull();
    // Actions stay reachable after skipping — no punishment.
    expect(screen.getByText("Ver resultado")).toBeOnTheScreen();
  });

  it("Ver resultado and Revisar depois are the deliberate next steps", async () => {
    const onSeeResult = jest.fn();
    const onReviewLater = jest.fn();
    await renderWithProviders(hero({ onSeeResult, onReviewLater }));
    // QA 2027-01-01: actions are invisible during the core, so
    // they are not pressable/focusable until they appear or the
    // celebration settles — no blind-tap score reveal.
    expect(
      screen.getByTestId("celebration-p6-actions", { includeHiddenElements: true }).props
        .pointerEvents,
    ).toBe("none");
    await fireEvent.press(screen.getByTestId("celebration-p6-skip"));
    expect(screen.getByTestId("celebration-p6-actions").props.pointerEvents).toBe("auto");
    await fireEvent.press(screen.getByTestId("celebration-p6-see-result"));
    expect(onSeeResult).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId("celebration-p6-review-later"));
    expect(onReviewLater).toHaveBeenCalledTimes(1);
  });

  it("reduced motion is born final: count settled, no skip, no motes", async () => {
    await act(async () => useUiStore.setState({ reduceMotion: true, themeId: "liquid-glass" }));
    await renderWithProviders(hero());
    expect(screen.getByTestId("celebration-p6-count")).toHaveTextContent("45");
    expect(screen.queryByTestId("celebration-p6-skip")).toBeNull();
    expect(screen.queryByTestId("celebration-p6-mote-0")).toBeNull();
    expect(screen.getByText("Ver resultado")).toBeOnTheScreen();
    expect(screen.getByText("45 de 45 respondidas")).toBeOnTheScreen();
  });

  it("reduced motion arriving late settles the running celebration", async () => {
    await renderWithProviders(hero());
    expect(screen.getByTestId("celebration-p6-skip")).toBeOnTheScreen();
    await act(async () => useUiStore.setState({ reduceMotion: true }));
    expect(screen.queryByTestId("celebration-p6-skip")).toBeNull();
    expect(screen.getByTestId("celebration-p6-count")).toHaveTextContent("45");
    expect(screen.getByText("Ver resultado")).toBeOnTheScreen();
  });

  it("theme voices: Liquid Glass motes, One UI minimal, Material in between", async () => {
    await act(async () => useUiStore.setState({ themeId: "liquid-glass" }));
    const glass = await renderWithProviders(hero());
    expect(
      screen.getByTestId("celebration-p6-mote-9", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    await act(async () => glass.unmount());

    await act(async () => useUiStore.setState({ themeId: "one-ui-dark" }));
    const oneUi = await renderWithProviders(hero());
    expect(
      screen.getByTestId("celebration-p6-mote-2", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId("celebration-p6-mote-3")).toBeNull();
    await act(async () => oneUi.unmount());

    await act(async () => useUiStore.setState({ themeId: "material-dark" }));
    await renderWithProviders(hero());
    expect(
      screen.getByTestId("celebration-p6-mote-5", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId("celebration-p6-mote-6")).toBeNull();
  });

  it("low-end caps the mote field instead of erasing the moment", async () => {
    await act(async () => useUiStore.setState({ themeId: "liquid-glass", lowEndMode: "on" }));
    await renderWithProviders(hero());
    expect(screen.getByTestId("celebration-p6-hero")).toBeOnTheScreen();
    expect(screen.queryByTestId("celebration-p6-mote-3")).toBeNull();
    expect(screen.getByTestId("celebration-p6-skip")).toBeOnTheScreen();
  });
});
