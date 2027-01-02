/**
 * Liquid Glass signature (Gabriel approved pilot) component
 * contract: sheet materializes (rim + sweep), Responder ignites
 * on selection, droplet carries highlight/halo and its hue
 * crossfades, hero overlay travels card -> header — and none of
 * it mounts outside the Liquid Glass pair (One UI neutral),
 * under reduced motion (crossfade only) or on low-end (light
 * layers dropped). Numbers live in liquid-glass-signature-logic
 * tests; feel is Gabriel's device verdict.
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Animated, Pressable, Text, View } from "react-native";

import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { AnswerPill } from "./answer-pill";
import { GlassSheet, GlassSheetHostProvider } from "./glass-sheet";
import { IslandTabBar, type IslandTabBarProps } from "./island-tab-bar";
import { LiquidHeroMorphOverlay } from "./liquid-hero-morph";
import { resolveLiquidGlassSignature } from "./liquid-glass-signature-logic";

jest.useFakeTimers();

afterEach(async () => {
  cleanup();
  await act(async () => {
    useUiStore.setState({
      themeId: "initial-dark",
      reduceMotion: false,
      nowBar: null,
      lowEndMode: "auto",
    });
  });
});

function SheetHarness() {
  const [visible, setVisible] = useState(false);
  return (
    <ThemeProvider>
      <GlassSheetHostProvider>
        <View>
          <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
            <Text>Abrir fixação</Text>
          </Pressable>
          <GlassSheet visible={visible} onClose={() => setVisible(false)} closeLabel="Fechar">
            <Text>Fixação</Text>
          </GlassSheet>
        </View>
      </GlassSheetHostProvider>
    </ThemeProvider>
  );
}

const islandProps = (index: number): IslandTabBarProps => ({
  state: {
    index,
    routes: [
      { key: "index-key", name: "index" },
      { key: "study-key", name: "study" },
      { key: "practice-key", name: "practice" },
      { key: "progress-key", name: "progress" },
    ],
  },
  descriptors: {
    "index-key": { options: { tabBarLabel: "Início" } },
    "study-key": { options: { tabBarLabel: "Estudar" } },
    "practice-key": { options: { tabBarLabel: "Praticar" } },
    "progress-key": { options: { tabBarLabel: "Progresso" } },
  },
  emitter: { emit: () => ({ defaultPrevented: false }) },
  navigateToTab: () => undefined,
});

function IslandHarness({ register }: { register: (setIndex: (index: number) => void) => void }) {
  const [index, setIndex] = useState(0);
  register(setIndex);
  return (
    <ThemeProvider>
      <IslandTabBar {...islandProps(index)} />
    </ThemeProvider>
  );
}

/** Fire layout on every measured node so widths resolve in Jest. */
async function fireLayouts(container: {
  queryAll: (predicate: (node: { props: Record<string, unknown> }) => boolean) => {
    props: Record<string, unknown>;
  }[];
}) {
  const nodes = container.queryAll((node) => typeof node.props.onLayout === "function");
  for (const node of nodes) {
    await fireEvent(node as never, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 64 } },
    });
  }
}

describe("Liquid Glass signature scene 1: materialization", () => {
  it("sheet gains rim + sweep in Liquid Glass", async () => {
    useUiStore.getState().setThemeId("liquid-glass");
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir fixação" }));
    expect(screen.getByTestId("liquid-sheet-rim")).toBeOnTheScreen();
    expect(screen.getByTestId("liquid-sheet-sweep")).toBeOnTheScreen();
  });

  it("One UI sheet mounts neither layer (signature neutral)", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir fixação" }));
    expect(screen.queryByTestId("liquid-sheet-rim")).toBeNull();
    expect(screen.queryByTestId("liquid-sheet-sweep")).toBeNull();
  });

  it("reduced motion: crossfade only, no rim/sweep layers", async () => {
    useUiStore.setState({ themeId: "liquid-glass", reduceMotion: true });
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir fixação" }));
    expect(screen.queryByTestId("liquid-sheet-rim")).toBeNull();
    expect(screen.queryByTestId("liquid-sheet-sweep")).toBeNull();
  });

  it("low-end: rim kept, sweep layer dropped", async () => {
    useUiStore.setState({ themeId: "liquid-glass", lowEndMode: "on" });
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir fixação" }));
    expect(screen.getByTestId("liquid-sheet-rim")).toBeOnTheScreen();
    expect(screen.queryByTestId("liquid-sheet-sweep")).toBeNull();
  });
});

describe("Liquid Glass signature scene 3: Responder ignites", () => {
  const pill = (disabled: boolean) => (
    <ThemeProvider>
      <AnswerPill label="Responder" disabled={disabled} onPress={() => undefined} />
    </ThemeProvider>
  );

  it("selection (disabled -> enabled) sweeps light across the pill", async () => {
    useUiStore.getState().setThemeId("liquid-glass");
    const { container, rerenderWithProviders } = await renderWithProviders(pill(true));
    expect(screen.queryByTestId("liquid-responder-reveal")).toBeNull();
    await fireLayouts(container as never);
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("liquid-responder-reveal")).toBeOnTheScreen();
    expect(screen.getByTestId("liquid-responder-front")).toBeOnTheScreen();
    expect(screen.getByTestId("liquid-responder-glow")).toBeOnTheScreen();
    // Sanctuary budget: ignition settles and unmounts its layers.
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(screen.queryByTestId("liquid-responder-reveal")).toBeNull();
    expect(screen.getByTestId("answer-pill")).toBeOnTheScreen();
  });

  it("mounting already enabled never ignites", async () => {
    useUiStore.getState().setThemeId("liquid-glass");
    await renderWithProviders(pill(false));
    expect(screen.queryByTestId("liquid-responder-reveal")).toBeNull();
  });

  it("One UI Responder keeps the instant swap", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    const { rerenderWithProviders } = await renderWithProviders(pill(true));
    await rerenderWithProviders(pill(false));
    expect(screen.queryByTestId("liquid-responder-reveal")).toBeNull();
    expect(screen.queryByTestId("liquid-responder-front")).toBeNull();
  });

  it("reduced motion: reveal crossfades, no front or glow", async () => {
    useUiStore.setState({ themeId: "liquid-glass", reduceMotion: true });
    const { container, rerenderWithProviders } = await renderWithProviders(pill(true));
    await fireLayouts(container as never);
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("liquid-responder-reveal")).toBeOnTheScreen();
    expect(screen.queryByTestId("liquid-responder-front")).toBeNull();
    expect(screen.queryByTestId("liquid-responder-glow")).toBeNull();
  });
});

describe("Liquid Glass signature scenes 4+5: ambient hue + droplet glass", () => {
  it("droplet carries highlight/halo and hue crossfades on tab change", async () => {
    useUiStore.getState().setThemeId("liquid-glass");
    let setIndex: (index: number) => void = () => {};
    const { container } = await renderWithProviders(
      <IslandHarness register={(fn) => (setIndex = fn)} />,
    );
    await fireLayouts(container as never);
    // Island whole: 4 tabs with full labels, never minimised.
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.getByTestId("liquid-droplet-highlight")).toBeOnTheScreen();
    expect(screen.getByTestId("liquid-droplet-halo")).toBeOnTheScreen();
    await act(async () => setIndex(2));
    expect(screen.getByRole("tab", { name: "Praticar" })).toBeSelected();
    // Outgoing hue rides the droplet; island tint crossfades too.
    expect(screen.getByTestId("liquid-capsule-hue")).toBeOnTheScreen();
    expect(screen.getByTestId("liquid-island-tint-hue")).toBeOnTheScreen();
  });

  it("One UI capsule stays firm: no droplet glass, no hue layers", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    let setIndex: (index: number) => void = () => {};
    const { container } = await renderWithProviders(
      <IslandHarness register={(fn) => (setIndex = fn)} />,
    );
    await fireLayouts(container as never);
    await act(async () => setIndex(2));
    expect(screen.queryByTestId("liquid-droplet-highlight")).toBeNull();
    expect(screen.queryByTestId("liquid-droplet-halo")).toBeNull();
    expect(screen.queryByTestId("liquid-capsule-hue")).toBeNull();
    expect(screen.queryByTestId("liquid-island-tint-hue")).toBeNull();
  });
});

/**
 * QA grave regression: interrupting a signature animation with a
 * theme/reduced/low-end flip must settle its state, never leave
 * a layer mounted or the Responder disabled-looking. Switching
 * BACK to Liquid Glass without advancing timers proves the state
 * itself reset (a render gate alone would resurrect the layer).
 */
describe("Liquid Glass signature interruption settle (QA grave)", () => {
  const pill = (disabled: boolean) => (
    <ThemeProvider>
      <AnswerPill label="Responder" disabled={disabled} onPress={() => undefined} />
    </ThemeProvider>
  );

  it.each([
    ["theme switch", () => useUiStore.getState().setThemeId("one-ui-dark")],
    ["reduced motion on", () => useUiStore.setState({ reduceMotion: true })],
    ["low-end on", () => useUiStore.setState({ lowEndMode: "on" })],
  ])("Responder ignition interrupted by %s settles lit", async (_name, interrupt) => {
    useUiStore.getState().setThemeId("liquid-glass");
    const { container, rerenderWithProviders } = await renderWithProviders(pill(true));
    await fireLayouts(container as never);
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("liquid-responder-reveal")).toBeOnTheScreen();
    // Interrupt mid-ignition: no timer advance.
    await act(async () => interrupt());
    expect(screen.queryByTestId("liquid-responder-reveal")).toBeNull();
    expect(screen.queryByTestId("liquid-responder-front")).toBeNull();
    expect(screen.queryByTestId("liquid-responder-glow")).toBeNull();
    expect(screen.getByTestId("answer-pill")).toBeEnabled();
    // Back to full Liquid Glass: nothing resurrects.
    await act(async () => {
      useUiStore.setState({ themeId: "liquid-glass", reduceMotion: false, lowEndMode: "auto" });
    });
    expect(screen.queryByTestId("liquid-responder-reveal")).toBeNull();
    expect(screen.queryByTestId("liquid-responder-front")).toBeNull();
  });

  it.each([
    ["theme switch", () => useUiStore.getState().setThemeId("one-ui-dark")],
    ["reduced motion on", () => useUiStore.setState({ reduceMotion: true })],
    ["low-end on", () => useUiStore.setState({ lowEndMode: "on" })],
  ])(
    "capsule + tint hue crossfade interrupted by %s drops both layers",
    async (_name, interrupt) => {
      useUiStore.getState().setThemeId("liquid-glass");
      let setIndex: (index: number) => void = () => {};
      const { container } = await renderWithProviders(
        <IslandHarness register={(fn) => (setIndex = fn)} />,
      );
      await fireLayouts(container as never);
      await act(async () => setIndex(2));
      expect(screen.getByTestId("liquid-capsule-hue")).toBeOnTheScreen();
      expect(screen.getByTestId("liquid-island-tint-hue")).toBeOnTheScreen();
      // Interrupt mid-crossfade: no timer advance.
      await act(async () => interrupt());
      expect(screen.queryByTestId("liquid-capsule-hue")).toBeNull();
      expect(screen.queryByTestId("liquid-island-tint-hue")).toBeNull();
      expect(screen.getByRole("tab", { name: "Praticar" })).toBeSelected();
      // Back to full Liquid Glass: the capsule layer never
      // resurrects; a tint crossfade may legitimately start from
      // the other theme's accent, but it must settle and unmount
      // (a stuck layer would survive the timer advance).
      await act(async () => {
        useUiStore.setState({ themeId: "liquid-glass", reduceMotion: false, lowEndMode: "auto" });
      });
      expect(screen.queryByTestId("liquid-capsule-hue")).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(600);
      });
      expect(screen.queryByTestId("liquid-capsule-hue")).toBeNull();
      expect(screen.queryByTestId("liquid-island-tint-hue")).toBeNull();
      expect(screen.getAllByRole("tab")).toHaveLength(4);
    },
  );
});

describe("Liquid Glass signature scene 2: card becomes hero", () => {
  const overlay = (themeId: string, reducedMotion = false) => (
    <ThemeProvider>
      <LiquidHeroMorphOverlay
        morph={{
          from: { x: 24, y: 400, width: 170, height: 88 },
          name: "CEFET-RJ",
          accent: "#F97316",
        }}
        to={{ x: 24, y: 140, width: 342, height: 120 }}
        root={{ x: 0, y: 100, width: 390, height: 700 }}
        progress={new Animated.Value(0.5)}
        spec={resolveLiquidGlassSignature({ themeId, reducedMotion, lowEnd: false })}
      />
    </ThemeProvider>
  );

  it("travelling glass carries the card name toward the hero", async () => {
    useUiStore.getState().setThemeId("liquid-glass");
    await renderWithProviders(overlay("liquid-glass"));
    // Decorative overlay: hidden from TalkBack by design.
    expect(
      screen.getByTestId("liquid-hero-morph", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId("liquid-hero-sweep", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(screen.getByText("CEFET-RJ", { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it("neutral outside Liquid Glass and under reduced motion", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    const first = await renderWithProviders(overlay("one-ui-dark"));
    expect(screen.queryByTestId("liquid-hero-morph", { includeHiddenElements: true })).toBeNull();
    first.unmount();
    useUiStore.setState({ themeId: "liquid-glass", reduceMotion: true });
    await renderWithProviders(overlay("liquid-glass", true));
    expect(screen.queryByTestId("liquid-hero-morph", { includeHiddenElements: true })).toBeNull();
  });
});
