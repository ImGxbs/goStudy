/**
 * Minimalist signature (Gabriel approved pilot) component
 * contract: hairline indicator on a whole 4-tab island (no
 * capsule), sheet fades in place, chip press inverts ink
 * only, Responder calms by ink crossfade, session progress
 * is a 2dp hairline — and none of it mounts outside the
 * Minimalist pair. Reduced motion resolves the same
 * crossfade (numbers in minimalist-signature-logic tests);
 * feel is Gabriel's device verdict.
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Entrance, FadeThrough, PressGlow, usePressMotion, type PressMotion } from "../motion";
import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { AnswerPill } from "./answer-pill";
import { AnswerSessionHeader } from "./answer-session/answer-session";
import { Chip } from "./chip";
import { GlassSheet, GlassSheetHostProvider } from "./glass-sheet";
import { IslandTabBar, type IslandTabBarProps } from "./island-tab-bar";

jest.useFakeTimers();

afterEach(async () => {
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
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

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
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

async function fireLayouts(container: {
  queryAll: (predicate: (node: { props: Record<string, unknown> }) => boolean) => {
    props: Record<string, unknown>;
  }[];
}) {
  const nodes = container.queryAll((node) => typeof node.props.onLayout === "function");
  for (const node of nodes) {
    await fireEvent(node as never, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 56 } },
    });
  }
}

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

describe("Minimalist signature scene 2: hairline indicator", () => {
  it.each(["minimalist-dark", "minimalist-light"])(
    "%s island stays whole, hairline crossfades without travel",
    async (themeId) => {
      useUiStore.getState().setThemeId(themeId);
      let setIndex: (index: number) => void = () => undefined;
      const { container } = await renderWithProviders(
        <IslandHarness
          register={(fn) => {
            setIndex = fn;
          }}
        />,
      );
      await fireLayouts(container as never);
      for (const label of ["Início", "Estudar", "Praticar", "Progresso"]) {
        expect(screen.getByText(label)).toBeOnTheScreen();
      }
      const hairline = screen.getByTestId("minimalist-hairline");
      const style = StyleSheet.flatten(hairline.props.style);
      expect(style?.height).toBe(2);
      expect(style?.width).toBe(30);
      // Tab change: outgoing hairline ghosts in place, the
      // new one fades in — then the ghost leaves, no travel.
      await act(async () => setIndex(2));
      expect(screen.getByTestId("minimalist-hairline-ghost")).toBeOnTheScreen();
      expect(screen.getByTestId("minimalist-hairline")).toBeOnTheScreen();
      await advance(400);
      expect(screen.queryByTestId("minimalist-hairline-ghost")).toBeNull();
      expect(screen.getByTestId("minimalist-hairline")).toBeOnTheScreen();
    },
  );

  it.each(["one-ui-dark", "material-dark", "liquid-glass"])(
    "%s island mounts no hairline",
    async (themeId) => {
      useUiStore.getState().setThemeId(themeId);
      const { container } = await renderWithProviders(<IslandHarness register={() => undefined} />);
      await fireLayouts(container as never);
      expect(screen.queryByTestId("minimalist-hairline")).toBeNull();
    },
  );

  it("reduced motion keeps the same hairline (scene 6)", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    useUiStore.setState({ reduceMotion: true });
    let setIndex: (index: number) => void = () => undefined;
    const { container } = await renderWithProviders(
      <IslandHarness
        register={(fn) => {
          setIndex = fn;
        }}
      />,
    );
    await fireLayouts(container as never);
    await act(async () => setIndex(1));
    expect(screen.getByTestId("minimalist-hairline")).toBeOnTheScreen();
    await advance(400);
    expect(screen.queryByTestId("minimalist-hairline-ghost")).toBeNull();
  });
});

describe("Minimalist signature scene 3: sheet in place", () => {
  it("sheet opens and closes whole in Minimalist, theme flip mid-open settles", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    await renderWithProviders(<SheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir detalhe" }));
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
    await act(async () => useUiStore.getState().setThemeId("one-ui-dark"));
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
    await act(async () => useUiStore.getState().setThemeId("minimalist-light"));
    await advance(600);
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
  });
});

describe("Minimalist signature scene 4: press ink invert only", () => {
  it("chip press mounts the ink inversion; other themes do not", async () => {
    useUiStore.getState().setThemeId("minimalist-light");
    await renderWithProviders(
      <ThemeProvider>
        <Chip label="Fixação" onPress={() => undefined} />
      </ThemeProvider>,
    );
    const chip = screen.getByRole("button", { name: "Fixação" });
    await fireEvent(chip, "pressIn");
    expect(screen.getByTestId("minimalist-chip-ink")).toBeOnTheScreen();
    expect(
      screen.getByTestId("minimalist-chip-ink-label", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    await fireEvent(chip, "pressOut");
    await advance(300);
  });

  it("material chip mounts no ink inversion", async () => {
    useUiStore.getState().setThemeId("material-dark");
    await renderWithProviders(
      <ThemeProvider>
        <Chip label="Fixação" onPress={() => undefined} />
      </ThemeProvider>,
    );
    await fireEvent(screen.getByRole("button", { name: "Fixação" }), "pressIn");
    expect(screen.queryByTestId("minimalist-chip-ink")).toBeNull();
  });
});

describe("Minimalist signature scene 5: calm Responder + hairline progress", () => {
  it("selection crossfades the ink, then settles; mounting enabled never calms", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    const pill = (disabled: boolean) => (
      <ThemeProvider>
        <AnswerPill label="Responder" disabled={disabled} onPress={() => undefined} />
      </ThemeProvider>
    );
    const { rerenderWithProviders } = await renderWithProviders(pill(true));
    expect(screen.queryByTestId("minimalist-responder-calm")).toBeNull();
    await rerenderWithProviders(pill(false));
    expect(screen.getByTestId("minimalist-responder-calm")).toBeOnTheScreen();
    expect(
      screen.getByTestId("minimalist-responder-calm-fg", { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    await advance(400);
    expect(screen.queryByTestId("minimalist-responder-calm")).toBeNull();
    expect(screen.getByTestId("answer-pill")).toBeOnTheScreen();
  });

  it("session progress is a 2dp hairline only in Minimalist", async () => {
    useUiStore.getState().setThemeId("minimalist-light");
    const header = (
      <ThemeProvider>
        <AnswerSessionHeader
          title="CEFET-RJ"
          counter="7 de 30"
          progressLabel="Questão 7 de 30"
          fraction={7 / 30}
          backLabel="Voltar"
          onBack={() => undefined}
        />
      </ThemeProvider>
    );
    const { rerenderWithProviders } = await renderWithProviders(header);
    const track = screen.getByTestId("minimalist-progress-hairline");
    expect(StyleSheet.flatten(track.props.style)?.height).toBe(2);
    await act(async () => useUiStore.getState().setThemeId("one-ui-light"));
    await rerenderWithProviders(header);
    expect(screen.queryByTestId("minimalist-progress-hairline")).toBeNull();
  });
});

/** Current value of a rendered Animated interpolation/value. */
const animatedValue = (value: unknown): number =>
  typeof value === "number" ? value : (value as { __getValue: () => number }).__getValue();

function styleOpacity(testID: string): number {
  const style = StyleSheet.flatten(screen.getByTestId(testID).props.style) as {
    opacity?: unknown;
  };
  return animatedValue(style.opacity);
}

/** A pressable with no ink inversion of its own (card/row shape). */
function GenericPressHarness(props: {
  inkInvert?: boolean;
  register?: (press: PressMotion) => void;
}) {
  return (
    <ThemeProvider>
      <GenericPressInner {...props} />
    </ThemeProvider>
  );
}

function GenericPressInner({
  inkInvert = false,
  register,
}: {
  inkInvert?: boolean;
  register?: (press: PressMotion) => void;
}) {
  const press = usePressMotion({ haptic: "selection", inkInvert });
  register?.(press);
  return (
    <Pressable
      testID="generic-press"
      {...press.handlers}
      onPress={() => undefined}
      accessibilityRole="button"
      accessibilityLabel="Cartão genérico"
    >
      <Animated.View testID="generic-press-surface" style={press.style}>
        <PressGlow press={press} color="#FFFFFF" />
        <Text>Cartão genérico</Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Interpolation output range of a press style value. Native-
 * driver animations do not update JS values in Jest, so the
 * rendered contract is the range the native side animates
 * between (rest -> pressed), read off the interpolation.
 */
const outputRange = (value: unknown): number[] =>
  (value as { _config: { outputRange: number[] } })._config.outputRange;

describe("Minimalist QA HIGH: no dead press", () => {
  it("generic pressable dips to 0.8 in place; geometry never moves", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    const latest: { current: PressMotion | null } = { current: null };
    await renderWithProviders(
      <GenericPressHarness
        register={(press) => {
          latest.current = press;
        }}
      />,
    );
    expect(styleOpacity("generic-press-surface")).toBe(1);
    // Rest -> pressed: opacity 1 -> 0.8, scale/translateY identity.
    expect(outputRange(latest.current?.style.opacity)).toEqual([1, 0.8]);
    expect(outputRange((latest.current?.style.transform[0] as { scale?: unknown })?.scale)).toEqual(
      [1, 1],
    );
    expect(
      outputRange((latest.current?.style.transform[1] as { translateY?: unknown })?.translateY),
    ).toEqual([0, 0]);
    expect(latest.current?.glow.enabled).toBe(false);
    await fireEvent(screen.getByTestId("generic-press"), "pressIn", {
      nativeEvent: { locationX: 10, locationY: 10 },
    });
    await advance(300);
    await fireEvent(screen.getByTestId("generic-press"), "pressOut");
    await advance(300);
  });

  it("ink-inverting surfaces do not dip on top of the inversion", async () => {
    useUiStore.getState().setThemeId("minimalist-light");
    const latest: { current: PressMotion | null } = { current: null };
    await renderWithProviders(
      <GenericPressHarness
        inkInvert
        register={(press) => {
          latest.current = press;
        }}
      />,
    );
    expect(outputRange(latest.current?.style.opacity)).toEqual([1, 1]);
    await fireEvent(screen.getByTestId("generic-press"), "pressIn", {
      nativeEvent: { locationX: 10, locationY: 10 },
    });
    await advance(300);
    await fireEvent(screen.getByTestId("generic-press"), "pressOut");
    await advance(300);
  });

  it("reduced motion and low-end dip by the same number (scene 6)", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    useUiStore.setState({ reduceMotion: true, lowEndMode: "on" });
    const latest: { current: PressMotion | null } = { current: null };
    await renderWithProviders(
      <GenericPressHarness
        register={(press) => {
          latest.current = press;
        }}
      />,
    );
    expect(outputRange(latest.current?.style.opacity)).toEqual([1, 0.8]);
    expect(outputRange((latest.current?.style.transform[0] as { scale?: unknown })?.scale)).toEqual(
      [1, 1],
    );
  });
});

describe("Minimalist QA MEDIUM: interruption settles", () => {
  it("FadeThrough theme switch mid-fade lands at rest, never frozen dim", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    let swap: (key: string) => void = () => undefined;
    function SwapHarness() {
      const [swapKey, setSwapKey] = useState("a");
      swap = setSwapKey;
      return (
        <ThemeProvider>
          <FadeThrough swapKey={swapKey}>
            <Text>{swapKey === "a" ? "Semana A" : "Semana B"}</Text>
          </FadeThrough>
        </ThemeProvider>
      );
    }
    const { rerenderWithProviders } = await renderWithProviders(<SwapHarness />);
    const opacityOf = () =>
      animatedValue(
        (
          StyleSheet.flatten(screen.getByText("Semana B").parent?.props.style) as {
            opacity?: unknown;
          }
        ).opacity,
      );
    await act(async () => swap("b"));
    await advance(50);
    expect(opacityOf()).toBeLessThan(1);
    await act(async () => useUiStore.getState().setThemeId("one-ui-dark"));
    // Host props are render-time snapshots; the settle ran in
    // the effect after that render, so re-render to read the
    // landed value (on device the native node updates live).
    await rerenderWithProviders(<SwapHarness />);
    expect(opacityOf()).toBe(1);
    await advance(600);
    await rerenderWithProviders(<SwapHarness />);
    expect(opacityOf()).toBe(1);
  });

  it("IslandTab label fade theme switch mid-fade lands at rest", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    let setIndex: (index: number) => void = () => undefined;
    const makeHarness = () => (
      <IslandHarness
        register={(fn) => {
          setIndex = fn;
        }}
      />
    );
    const { container, rerenderWithProviders } = await renderWithProviders(makeHarness());
    await fireLayouts(container as never);
    await act(async () => setIndex(1));
    await advance(50);
    expect(styleOpacity("tab-study-content")).toBeLessThan(1);
    await act(async () => useUiStore.getState().setThemeId("one-ui-dark"));
    await rerenderWithProviders(makeHarness());
    expect(styleOpacity("tab-study-content")).toBe(1);
    await advance(600);
    await rerenderWithProviders(makeHarness());
    expect(styleOpacity("tab-study-content")).toBe(1);
  });

  it("PressGlow peak never resurrects after a theme flip disables it mid-press", async () => {
    useUiStore.getState().setThemeId("initial-dark");
    const latest: { current: PressMotion | null } = { current: null };
    await renderWithProviders(
      <GenericPressHarness
        register={(press) => {
          latest.current = press;
        }}
      />,
    );
    expect(latest.current?.glow.enabled).toBe(true);
    await fireEvent(screen.getByTestId("generic-press"), "pressIn", {
      nativeEvent: { locationX: 10, locationY: 10 },
    });
    await advance(400);
    // Native-driver peak is not JS-visible in Jest; seed the
    // held peak the device would be showing.
    latest.current?.glow.opacity.setValue(0.5);
    latest.current?.glow.scale.setValue(1.4);
    // Flip into Minimalist while held: glow disables, decay
    // would never run on press-out in the new voice.
    await act(async () => useUiStore.getState().setThemeId("minimalist-dark"));
    expect(latest.current?.glow.enabled).toBe(false);
    expect(animatedValue(latest.current?.glow.opacity)).toBe(0);
    expect(animatedValue(latest.current?.glow.scale)).toBe(1);
    await fireEvent(screen.getByTestId("generic-press"), "pressOut");
    await advance(400);
    // Back to a glow theme: remounts at rest, not at peak.
    await act(async () => useUiStore.getState().setThemeId("initial-dark"));
    expect(latest.current?.glow.enabled).toBe(true);
    expect(animatedValue(latest.current?.glow.opacity)).toBe(0);
    expect(animatedValue(latest.current?.glow.scale)).toBe(1);
  });

  it("origin sheet flipped into Minimalist mid-morph lands settled in place", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    function OriginSheetHarness() {
      const [visible, setVisible] = useState(false);
      return (
        <ThemeProvider>
          <GlassSheetHostProvider>
            <View>
              <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
                <Text>Abrir detalhe</Text>
              </Pressable>
              <GlassSheet
                visible={visible}
                onClose={() => setVisible(false)}
                closeLabel="Fechar"
                origin={{ x: 20, y: 300, width: 350, height: 96 }}
              >
                <Text>CEFET-RJ · 2027</Text>
              </GlassSheet>
            </View>
          </GlassSheetHostProvider>
        </ThemeProvider>
      );
    }
    await renderWithProviders(<OriginSheetHarness />);
    await fireEvent.press(screen.getByRole("button", { name: "Abrir detalhe" }));
    // Mid-morph: content still fading in behind the growing shell.
    expect(styleOpacity("sheet-morph-content")).toBeLessThan(1);
    await act(async () => useUiStore.getState().setThemeId("minimalist-dark"));
    expect(styleOpacity("sheet-morph-content")).toBe(1);
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
    await advance(600);
    expect(screen.getByText("CEFET-RJ · 2027")).toBeOnTheScreen();
  });

  it("low-end Minimalist entrance keeps the fade instead of settling dry (scene 1+6)", async () => {
    useUiStore.getState().setThemeId("minimalist-dark");
    useUiStore.setState({ lowEndMode: "on" });
    const makeHarness = () => (
      <ThemeProvider>
        <Entrance>
          <Text>Entrada contida</Text>
        </Entrance>
      </ThemeProvider>
    );
    const { rerenderWithProviders } = await renderWithProviders(makeHarness());
    const opacityOf = () =>
      animatedValue(
        (
          StyleSheet.flatten(screen.getByText("Entrada contida").parent?.props.style) as {
            opacity?: unknown;
          }
        ).opacity,
      );
    // Not settled dry at mount (low-end foundation would rest
    // at 1): the contained fade is actually running.
    expect(opacityOf()).toBeLessThan(1);
    await advance(400);
    // Reduced flipping on settles instantly; re-render reads
    // the landed snapshot.
    await act(async () => useUiStore.setState({ reduceMotion: true }));
    await rerenderWithProviders(makeHarness());
    expect(opacityOf()).toBe(1);
  });
});
