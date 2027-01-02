import { act, fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";

import { useUiStore } from "../store/ui-store";
import { renderWithProviders } from "../test-utils/render";
import { IslandTabBar, type IslandTabBarProps } from "./island-tab-bar";

/**
 * Pilot P2: the island keeps its 4 tabs, labels and selection
 * semantics while the droplet indicator travels (or crossfades
 * under reduced motion) and content fades without sliding. Motion
 * physics live in island-motion-logic tests; here we pin the
 * component contract QA/device verdicts rely on.
 */

const ROUTES = [
  { key: "index-key", name: "index" },
  { key: "study-key", name: "study" },
  { key: "practice-key", name: "practice" },
  { key: "progress-key", name: "progress" },
];
const LABELS = {
  index: "Início",
  study: "Estudar",
  practice: "Praticar",
  progress: "Progresso",
};

function props(index: number, navigateToTab: (routeKey: string) => void): IslandTabBarProps {
  return {
    state: { index, routes: ROUTES },
    descriptors: Object.fromEntries(
      ROUTES.map((route) => [
        route.key,
        {
          options: {
            tabBarLabel: LABELS[route.name as keyof typeof LABELS],
            tabBarAccessibilityLabel: LABELS[route.name as keyof typeof LABELS],
          },
        },
      ]),
    ),
    emitter: { emit: () => ({ defaultPrevented: false }) },
    navigateToTab,
  };
}

/** Stateful harness so index changes keep the test providers. */
function Harness({
  navigateToTab,
  register,
}: {
  navigateToTab: (routeKey: string) => void;
  register: (setIndex: (index: number) => void) => void;
}) {
  const [index, setIndex] = useState(0);
  register(setIndex);
  return <IslandTabBar {...props(index, navigateToTab)} />;
}

describe("island tab bar (Pilot P2 droplet)", () => {
  afterEach(() => {
    useUiStore.setState({ reduceMotion: false, nowBar: null });
  });

  it("renders the 4 tabs with labels and exactly one selected", async () => {
    await renderWithProviders(<IslandTabBar {...props(0, jest.fn())} />);
    for (const label of Object.values(LABELS)) {
      expect(screen.getByRole("tab", { name: label })).toBeOnTheScreen();
      expect(screen.getByText(label)).toBeOnTheScreen();
    }
    expect(screen.getByRole("tab", { name: "Início" })).toBeSelected();
    expect(screen.getByRole("tab", { name: "Praticar" })).not.toBeSelected();
  });

  it("pressing another tab navigates; pressing the active tab does not", async () => {
    const navigateToTab = jest.fn();
    await renderWithProviders(<IslandTabBar {...props(0, navigateToTab)} />);
    await fireEvent.press(screen.getByTestId("tab-practice"));
    expect(navigateToTab).toHaveBeenCalledTimes(1);
    expect(navigateToTab).toHaveBeenCalledWith("practice-key");
    await fireEvent.press(screen.getByTestId("tab-index"));
    expect(navigateToTab).toHaveBeenCalledTimes(1);
  });

  it("index change moves selection without unmounting the island", async () => {
    const navigateToTab = jest.fn();
    let setIndex: (index: number) => void = () => {};
    await renderWithProviders(
      <Harness navigateToTab={navigateToTab} register={(fn) => (setIndex = fn)} />,
    );
    await act(async () => setIndex(3));
    expect(screen.getByRole("tab", { name: "Progresso" })).toBeSelected();
    expect(screen.getByRole("tab", { name: "Início" })).not.toBeSelected();
    // Rapid retarget back across the island stays interruptible.
    await act(async () => setIndex(1));
    expect(screen.getByRole("tab", { name: "Estudar" })).toBeSelected();
  });

  it("reduced motion: selection still moves (crossfade path, no travel)", async () => {
    useUiStore.setState({ reduceMotion: true });
    const navigateToTab = jest.fn();
    let setIndex: (index: number) => void = () => {};
    await renderWithProviders(
      <Harness navigateToTab={navigateToTab} register={(fn) => (setIndex = fn)} />,
    );
    await act(async () => setIndex(2));
    expect(screen.getByRole("tab", { name: "Praticar" })).toBeSelected();
    await act(async () => setIndex(0));
    expect(screen.getByRole("tab", { name: "Início" })).toBeSelected();
  });
});
