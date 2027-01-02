/**
 * Material signature (Gabriel approved pilot) component
 * contract: sheet container-transforms (grabber born with the
 * morph), button group press expands/morphs, Responder calms
 * by tonal crossfade, island stays whole with 4 tabs — and
 * none of it mounts outside the Material pair (One UI /
 * Liquid Glass neutral), under reduced motion (crossfade
 * only) or stuck after a theme/reduced/low-end interruption
 * or a double-tap. Numbers live in material-signature-logic
 * tests; feel is Gabriel's device verdict.
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react-native";
import { useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { AnswerPill } from "./answer-pill";
import { GlassSheet, GlassSheetHostProvider } from "./glass-sheet";
import { IslandTabBar, type IslandTabBarProps } from "./island-tab-bar";
import { Segmented } from "./segmented";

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
            <Text>Abrir detalhe</Text>
          </Pressable>
          <GlassSheet visible={visible} onClose={() => setVisible(false)} closeLabel="Fechar">
            <Text>CEFET-RJ · 2027</Text>
          </GlassSheet>
        </View>
      </GlassSheetHostProvider>
    </ThemeProvider>
  );
}

function SegmentedHarness() {
  const [value, setValue] = useState<"fixacao" | "revisar" | "desafie">("fixacao");
  return (
    <ThemeProvider>
      <Segmented
        accessibilityLabel="Como quer praticar?"
        value={value}
        onChange={setValue}
        options={[
          { value: "fixacao", label: "Fixação" },
          { value: "revisar", label: "Revisar" },
          { value: "desafie", label: "Desafie-se" },
        ]}
      />
    </ThemeProvider>
  );
}

const pill = (disabled: boolean) => (
  <ThemeProvider>
    <AnswerPill label="Responder" disabled={disabled} onPress={() => undefined} />
  </ThemeProvider>
);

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
      nativeEvent: { layout: { x: 0, y: 0, width: 120, height: 40 } },
    });
  }
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** Current dp/factor value of a rendered Animated interpolation. */
const animatedValue = (value: unknown): number =>
  typeof value === "number" ? value : (value as { __getValue: () => number }).__getValue();

/** Rendered width (dp) of the segment carrying the press morph. */
function pressedSegmentWidth(): number {
  const style = StyleSheet.flatten(screen.getByTestId("material-segment-pressed").props.style);
  return animatedValue(style?.width);
}

/** Pressed shape morph geometry: radius (dp), height factor, ripple. */
function pressLayerGeometry(): { radius: number; scaleY: number; ripple: number } {
  const layer = screen.getByTestId("material-segment-press-layer");
  const style = StyleSheet.flatten(layer.props.style) as {
    borderRadius?: unknown;
    transform?: { scaleY?: unknown }[];
  };
  const ripple = layer.props.children as { props: { style: unknown } };
  return {
    radius: animatedValue(style.borderRadius),
    scaleY: animatedValue(style.transform?.[0]?.scaleY),
    ripple: animatedValue(StyleSheet.flatten(ripple.props.style as never)?.opacity),
  };
}

describe("Material signature scene 1: container transform", () => {
  it("sheet grabber is born with the morph in Material", async () => {
    useUiStore.getState().setThemeId("material-dark");
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir detalhe" }));
    expect(screen.getByTestId("material-sheet-grabber")).toBeOnTheScreen();
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
  });

  it.each(["one-ui-dark", "liquid-glass"])("%s sheet mounts no Material layer", async (themeId) => {
    useUiStore.getState().setThemeId(themeId);
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir detalhe" }));
    expect(screen.queryByTestId("material-sheet-grabber")).toBeNull();
  });

  it("theme switch mid-sheet settles and never resurrects the morph", async () => {
    useUiStore.getState().setThemeId("material-dark");
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir detalhe" }));
    expect(screen.getByTestId("material-sheet-grabber")).toBeOnTheScreen();
    // Interrupt mid-entrance: no timer advance.
    await act(async () => useUiStore.getState().setThemeId("one-ui-dark"));
    expect(screen.queryByTestId("material-sheet-grabber")).toBeNull();
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
    // Back to Material: content intact, sheet still whole.
    await act(async () => useUiStore.getState().setThemeId("material-dark"));
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
  });
});

describe("Material signature scene 3: expressive press", () => {
  it("pressed segment morphs its shape; release settles and selects", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const { container } = await renderWithProviders(<SegmentedHarness />);
    await fireLayouts(container as never);
    const segment = screen.getByRole("radio", { name: "Revisar" });
    await fireEvent(segment, "pressIn");
    expect(screen.getByTestId("material-segment-press-layer")).toBeOnTheScreen();
    expect(screen.getByTestId("material-segment-pressed")).toBeOnTheScreen();
    await fireEvent(segment, "pressOut");
    await fireEvent.press(segment);
    expect(screen.getByRole("radio", { name: "Revisar" }).props.accessibilityState).toMatchObject({
      selected: true,
      checked: true,
    });
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    // Settled: no stuck expansion layer after the release spring.
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
    expect(screen.queryByTestId("material-segment-pressed")).toBeNull();
  });

  it("compressed neighbours clip their content (QA M1)", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const { container } = await renderWithProviders(<SegmentedHarness />);
    await fireLayouts(container as never);
    const segment = screen.getByRole("radio", { name: "Revisar" });
    await fireEvent(segment, "pressIn");
    // Both neighbours mount clipped while squeezed, so an
    // exact-fit selected neighbour cannot leak label+check.
    const neighbors = screen.getAllByTestId("material-segment-neighbor");
    expect(neighbors).toHaveLength(2);
    for (const neighbor of neighbors) {
      expect(StyleSheet.flatten(neighbor.props.style)?.overflow).toBe("hidden");
    }
    await fireEvent(segment, "pressOut");
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.queryAllByTestId("material-segment-neighbor")).toHaveLength(0);
  });

  it("double-tap across segments never sticks the expansion", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const { container } = await renderWithProviders(<SegmentedHarness />);
    await fireLayouts(container as never);
    const first = screen.getByRole("radio", { name: "Fixação" });
    const second = screen.getByRole("radio", { name: "Desafie-se" });
    await fireEvent(first, "pressIn");
    await fireEvent(first, "pressOut");
    // Second tap lands while the release spring still runs.
    await fireEvent(second, "pressIn");
    expect(screen.getByTestId("material-segment-press-layer")).toBeOnTheScreen();
    await fireEvent(second, "pressOut");
    await fireEvent.press(second);
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
    expect(
      screen.getByRole("radio", { name: "Desafie-se" }).props.accessibilityState,
    ).toMatchObject({ selected: true, checked: true });
  });

  it("double-tap mid-release retargets through rest, never teleports (R1)", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const { container } = await renderWithProviders(<SegmentedHarness />);
    await fireLayouts(container as never);
    const first = screen.getByRole("radio", { name: "Fixação" });
    const second = screen.getByRole("radio", { name: "Desafie-se" });
    await fireEvent(first, "pressIn");
    await advance(160);
    // Full press: 120dp segment expanded x1.30.
    expect(pressedSegmentWidth()).toBeCloseTo(156, 0);
    await fireEvent(first, "pressOut");
    // Timer advance mid-release: the spring is still well
    // away from rest when the second tap lands.
    await advance(64);
    const widthMidRelease = pressedSegmentWidth();
    expect(widthMidRelease).toBeGreaterThan(130);
    expect(widthMidRelease).toBeLessThan(156);
    const setValue = jest.spyOn(Animated.Value.prototype, "setValue");
    await fireEvent(second, "pressIn");
    // No teleport: the old segment keeps its mid-release
    // width in the same frame (the old setValue(0) snapped
    // it straight back to the 120dp rest width, up to ~27dp
    // in one frame), and no value is zeroed synchronously.
    expect(setValue.mock.calls.some(([value]) => value === 0)).toBe(false);
    setValue.mockRestore();
    expect(within(first).getByTestId("material-segment-pressed")).toBeOnTheScreen();
    expect(pressedSegmentWidth()).toBeCloseTo(widthMidRelease, 0);
    // Half the quick retarget window (70ms): shrinking
    // toward rest, new segment not expanding yet.
    await advance(32);
    expect(within(first).getByTestId("material-segment-pressed")).toBeOnTheScreen();
    expect(pressedSegmentWidth()).toBeLessThan(widthMidRelease);
    expect(pressedSegmentWidth()).toBeGreaterThan(120);
    // Retarget completes through rest, then the new segment
    // expands from rest.
    await advance(96);
    expect(within(second).getByTestId("material-segment-pressed")).toBeOnTheScreen();
    expect(within(first).queryByTestId("material-segment-pressed")).toBeNull();
    expect(pressedSegmentWidth()).toBeGreaterThan(120);
    expect(pressedSegmentWidth()).toBeLessThan(156);
    await advance(160);
    expect(pressedSegmentWidth()).toBeCloseTo(156, 0);
    await fireEvent(second, "pressOut");
    await advance(800);
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
    expect(screen.queryByTestId("material-segment-pressed")).toBeNull();
  });

  it("low-end flip mid-press keeps the whole frozen press voice (R2)", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const { container } = await renderWithProviders(<SegmentedHarness />);
    await fireLayouts(container as never);
    const segment = screen.getByRole("radio", { name: "Revisar" });
    await fireEvent(segment, "pressIn");
    await advance(160);
    // Full voice at full press: x1.30, radius 20 -> 10,
    // height x0.93, ripple 0.22.
    expect(pressedSegmentWidth()).toBeCloseTo(156, 0);
    expect(pressLayerGeometry().radius).toBeCloseTo(10, 1);
    expect(pressLayerGeometry().scaleY).toBeCloseTo(0.93, 2);
    expect(pressLayerGeometry().ripple).toBeCloseTo(0.22, 2);
    // Flip low-end mid-press: nothing snaps to the low-end
    // voice (x1.15 / radius 15 / x0.97 / ripple 0.14) — the
    // whole spec froze at press-in, not just the expansion.
    await act(async () => useUiStore.setState({ lowEndMode: "on" }));
    expect(pressedSegmentWidth()).toBeCloseTo(156, 0);
    expect(pressLayerGeometry().radius).toBeCloseTo(10, 1);
    expect(pressLayerGeometry().scaleY).toBeCloseTo(0.93, 2);
    expect(pressLayerGeometry().ripple).toBeCloseTo(0.22, 2);
    // Release also keeps the frozen voice: the spatial spring
    // is still settling after the low-end 100ms timing window
    // would already have cleared the layer.
    await fireEvent(segment, "pressOut");
    await advance(112);
    expect(screen.getByTestId("material-segment-press-layer")).toBeOnTheScreen();
    await advance(800);
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
    // The NEXT press freezes the new low-end voice.
    await fireEvent(segment, "pressIn");
    await advance(160);
    expect(pressedSegmentWidth()).toBeCloseTo(138, 0);
    expect(pressLayerGeometry().radius).toBeCloseTo(15, 1);
    expect(pressLayerGeometry().scaleY).toBeCloseTo(0.97, 2);
    expect(pressLayerGeometry().ripple).toBeCloseTo(0.14, 2);
    await fireEvent(segment, "pressOut");
    await advance(300);
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
  });

  it("reduced motion: no press geometry, selection still crossfades", async () => {
    useUiStore.setState({ themeId: "material-dark", reduceMotion: true });
    const { container } = await renderWithProviders(<SegmentedHarness />);
    await fireLayouts(container as never);
    const segment = screen.getByRole("radio", { name: "Revisar" });
    await fireEvent(segment, "pressIn");
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
    await fireEvent(segment, "pressOut");
    await fireEvent.press(segment);
    expect(screen.getByRole("radio", { name: "Revisar" }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it.each([
    ["theme switch", () => useUiStore.getState().setThemeId("one-ui-dark")],
    ["reduced motion on", () => useUiStore.setState({ reduceMotion: true })],
    ["low-end on", () => useUiStore.setState({ lowEndMode: "on" })],
  ])("press interrupted by %s settles, nothing resurrects", async (_name, interrupt) => {
    useUiStore.getState().setThemeId("material-dark");
    const { container } = await renderWithProviders(<SegmentedHarness />);
    await fireLayouts(container as never);
    const segment = screen.getByRole("radio", { name: "Revisar" });
    await fireEvent(segment, "pressIn");
    expect(screen.getByTestId("material-segment-press-layer")).toBeOnTheScreen();
    // Interrupt mid-press: no timer advance. Low-end keeps a
    // half expansion by design, so its layer may stay while
    // the finger is down; the settle proof is the release.
    await act(async () => interrupt());
    await fireEvent(segment, "pressOut");
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
    expect(screen.queryByTestId("material-segment-pressed")).toBeNull();
    // Back to full Material: no stuck expansion reappears.
    await act(async () => {
      useUiStore.setState({ themeId: "material-dark", reduceMotion: false, lowEndMode: "auto" });
    });
    expect(screen.queryByTestId("material-segment-press-layer")).toBeNull();
  });
});

describe("Material signature scene 5: calm Responder", () => {
  it("selection (disabled -> enabled) crossfades the tonal fill, then settles", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const { rerenderWithProviders } = await renderWithProviders(pill(true));
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
    expect(screen.queryByTestId("material-responder-calm-fg")).toBeNull();
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("material-responder-calm")).toBeOnTheScreen();
    // QA M2: the lit label crossfades with the fill instead of
    // swapping instantly over the disabled surface.
    expect(
      screen.getByTestId("material-responder-calm-fg", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    // No Liquid Glass ignition layers in Material.
    expect(screen.queryByTestId("liquid-responder-reveal")).toBeNull();
    expect(screen.queryByTestId("liquid-responder-front")).toBeNull();
    // Sanctuary budget: the crossfade settles and unmounts.
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
    expect(screen.queryByTestId("material-responder-calm-fg")).toBeNull();
    expect(screen.getByTestId("answer-pill")).toBeEnabled();
  });

  it("mounting already enabled never calms", async () => {
    useUiStore.getState().setThemeId("material-dark");
    await renderWithProviders(pill(false));
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
  });

  it("One UI Responder keeps the instant swap", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    const { rerenderWithProviders } = await renderWithProviders(pill(true));
    await rerenderWithProviders(pill(false));
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
  });

  it("double selection toggle mid-crossfade lands lit, never stuck", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const { rerenderWithProviders } = await renderWithProviders(pill(true));
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("material-responder-calm")).toBeOnTheScreen();
    // Deselect mid-crossfade, then reselect immediately.
    await rerenderWithProviders(pill(true));
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("material-responder-calm")).toBeOnTheScreen();
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
    expect(screen.getByTestId("answer-pill")).toBeEnabled();
  });

  it.each([
    ["theme switch", () => useUiStore.getState().setThemeId("one-ui-dark")],
    ["reduced motion on", () => useUiStore.setState({ reduceMotion: true })],
    ["low-end on", () => useUiStore.setState({ lowEndMode: "on" })],
  ])("calm crossfade interrupted by %s settles lit", async (_name, interrupt) => {
    useUiStore.getState().setThemeId("material-dark");
    const { rerenderWithProviders } = await renderWithProviders(pill(true));
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("material-responder-calm")).toBeOnTheScreen();
    // Interrupt mid-crossfade: no timer advance.
    await act(async () => interrupt());
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
    expect(screen.getByTestId("answer-pill")).toBeEnabled();
    // Back to full Material: nothing resurrects.
    await act(async () => {
      useUiStore.setState({ themeId: "material-dark", reduceMotion: false, lowEndMode: "auto" });
    });
    expect(screen.queryByTestId("material-responder-calm")).toBeNull();
  });
});

describe("Material signature scene 2: Spatial indicator", () => {
  it("island stays whole with 4 full labels while the capsule travels", async () => {
    useUiStore.getState().setThemeId("material-dark");
    let setIndex: (index: number) => void = () => {};
    const { container } = await renderWithProviders(
      <IslandHarness register={(fn) => (setIndex = fn)} />,
    );
    await fireLayouts(container as never);
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    for (const label of ["Início", "Estudar", "Praticar", "Progresso"]) {
      expect(screen.getByText(label)).toBeOnTheScreen();
    }
    await act(async () => setIndex(2));
    expect(screen.getByRole("tab", { name: "Praticar" })).toBeSelected();
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    // No Liquid Glass droplet glass in Material.
    expect(screen.queryByTestId("liquid-droplet-highlight")).toBeNull();
    expect(screen.queryByTestId("liquid-droplet-halo")).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.getAllByRole("tab")).toHaveLength(4);
  });
});
