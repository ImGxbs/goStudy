/**
 * One UI signature (pilot v3) component contract: scrolling the
 * viewing area collapses the title and elevates the island, an
 * open sheet pushes the content behind it in depth, and neither
 * happens outside the One UI pair (reduced motion: crossfade
 * only). Numbers/physics live in oneui-signature-logic and
 * island-motion-logic tests; feel is Gabriel's device verdict.
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react-native";
import { Text, View } from "react-native";

import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { IslandTabBar, type IslandTabBarProps } from "./island-tab-bar";
import { publishOneUiCollapse } from "./oneui-signature";
import { Screen } from "./screen";

jest.useFakeTimers();

const flattenStyle = (style: unknown): Record<string, unknown> => {
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
  }
  return style && typeof style === "object" ? (style as Record<string, unknown>) : {};
};

const transformValue = (style: unknown, key: string): number | undefined => {
  const transform = flattenStyle(style).transform;
  if (!Array.isArray(transform)) return undefined;
  for (const entry of transform) {
    if (entry && typeof entry === "object" && key in entry) {
      const value = (entry as Record<string, unknown>)[key];
      return typeof value === "number" ? value : undefined;
    }
  }
  return undefined;
};

const islandProps: IslandTabBarProps = {
  state: {
    index: 2,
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
};

afterEach(async () => {
  cleanup();
  await act(async () => {
    publishOneUiCollapse(0);
    useUiStore.setState({
      themeId: "initial-dark",
      reduceMotion: false,
      nowBar: null,
      lowEndMode: "auto",
    });
  });
});

describe("One UI signature: viewing / interaction", () => {
  it("scrolling collapses the title and elevates the island (4 tabs intact)", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    const result = await renderWithProviders(
      <ThemeProvider>
        <View style={{ flex: 1 }}>
          <Screen title="Praticar" subtitle="O app sorteia as questões." transitionKey="hub">
            <Text>CEFET-RJ</Text>
          </Screen>
          <IslandTabBar {...islandProps} />
        </View>
      </ThemeProvider>,
    );
    // Hierarchy preserved: 4 tabs, Praticar selected.
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.getByRole("tab", { name: "Praticar" })).toBeSelected();
    const haloAtRest = flattenStyle(screen.getByTestId("island-elevation-halo").props.style);
    expect(haloAtRest.opacity).toBe(0);

    const scroller = result.container.queryAll(
      (candidate) => typeof candidate.props.onScroll === "function",
    )[0];
    if (!scroller) throw new Error("scroll view not found");
    // Full motion keeps the tight throttle for the collapse.
    expect(scroller.props.scrollEventThrottle).toBe(16);
    await fireEvent(scroller, "scroll", {
      nativeEvent: {
        contentOffset: { x: 0, y: 160 },
        contentSize: { width: 390, height: 2000 },
        layoutMeasurement: { width: 390, height: 800 },
      },
    });
    const haloCollapsed = flattenStyle(screen.getByTestId("island-elevation-halo").props.style);
    expect(haloCollapsed.opacity).toBeCloseTo(0.38);
    expect(
      transformValue(screen.getByTestId("island-elevation-halo").props.style, "translateY"),
    ).toBe(8);

    // Back to the top: elevation releases.
    await fireEvent(scroller, "scroll", {
      nativeEvent: {
        contentOffset: { x: 0, y: 0 },
        contentSize: { width: 390, height: 2000 },
        layoutMeasurement: { width: 390, height: 800 },
      },
    });
    expect(flattenStyle(screen.getByTestId("island-elevation-halo").props.style).opacity).toBe(0);
  });

  it("low-end keeps the 64ms scroll throttle; elevation still publishes (QA B2)", async () => {
    useUiStore.setState({ themeId: "one-ui-dark", lowEndMode: "on" });
    const result = await renderWithProviders(
      <ThemeProvider>
        <View style={{ flex: 1 }}>
          <Screen title="Praticar" subtitle="O app sorteia as questões." transitionKey="hub">
            <Text>CEFET-RJ</Text>
          </Screen>
          <IslandTabBar {...islandProps} />
        </View>
      </ThemeProvider>,
    );
    const scroller = result.container.queryAll(
      (candidate) => typeof candidate.props.onScroll === "function",
    )[0];
    if (!scroller) throw new Error("scroll view not found");
    // The collapse publish alone must not tighten low-end to 16.
    expect(scroller.props.scrollEventThrottle).toBe(64);
    // Simplified, not erased: scrolling still elevates the island
    // to the low-end shadow (0.26), just sampled at 64ms.
    await fireEvent(scroller, "scroll", {
      nativeEvent: {
        contentOffset: { x: 0, y: 160 },
        contentSize: { width: 390, height: 2000 },
        layoutMeasurement: { width: 390, height: 800 },
      },
    });
    expect(
      flattenStyle(screen.getByTestId("island-elevation-halo").props.style).opacity,
    ).toBeCloseTo(0.26);
  });

  it("other themes never elevate the island", async () => {
    useUiStore.getState().setThemeId("material-dark");
    await renderWithProviders(
      <ThemeProvider>
        <IslandTabBar {...islandProps} />
      </ThemeProvider>,
    );
    await act(async () => publishOneUiCollapse(160));
    expect(flattenStyle(screen.getByTestId("island-elevation-halo").props.style).opacity).toBe(0);
  });
});
