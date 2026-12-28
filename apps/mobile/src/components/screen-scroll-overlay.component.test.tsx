/**
 * Regression (animation package D4, Gabriel device crash
 * 2026-12-28): Animated.event with useNativeDriver returns an
 * AnimatedEvent OBJECT, not a callable handler. The shell handed
 * it to a plain ScrollView, whose _handleScroll called it as a
 * function — "Object is not a function" on the first scroll of
 * the subject-lessons screen (the only sticky/pill consumer).
 * The shell must render Animated.ScrollView so the native event
 * attaches, and scrolling with overlays must not throw.
 */
import { cleanup, fireEvent, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { useUiStore } from "../store/ui-store";
import { renderWithProviders } from "../test-utils/render";
import { Screen } from "./screen";

jest.useFakeTimers();

afterEach(() => {
  cleanup();
});

describe("screen scroll overlays", () => {
  it("keeps the JS-driven summary-bar bottom off the native-driven chrome node", async () => {
    // Regression (Gabriel device console error 2026-12-28):
    // "Style property 'bottom' is not supported by native
    // animated module". The summary bar put the JS-driven
    // animated `bottom` (islandHeightAnim) and the
    // native-driven keyboard chrome (opacity/transform) on the
    // SAME Animated.View. They must live on split nodes, like
    // the island shell.
    useUiStore.getState().setQuestionChrome({
      pathname: "/",
      hideHeader: false,
      footer: {
        label: "Começar Artes",
        actionLabel: "Começar",
        summaryTitle: "Artes",
        summarySubtitle: "10 questões · inéditas primeiro",
        busy: false,
        disabled: false,
        onPress: () => undefined,
      },
    });
    try {
      const result = await renderWithProviders(
        <Screen title="Fixação" transitionKey="fixation:test">
          <Text>Matérias</Text>
        </Screen>,
      );
      const flattenStyle = (style: unknown): Record<string, unknown> => {
        if (Array.isArray(style)) {
          return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
        }
        return style && typeof style === "object" ? (style as Record<string, unknown>) : {};
      };
      // Host tree resolves animated values to numbers, so assert
      // on style KEYS: before the fix one node carried bottom +
      // opacity + transform together.
      const styles = result.container
        .queryAll(() => true)
        .map((instance) => flattenStyle(instance.props.style));
      // The summary bar really rendered (not a vacuous pass):
      // floating position above the island, bottom > 0.
      const bottomNodes = styles.filter(
        (style) =>
          style.position === "absolute" &&
          typeof style.bottom === "number" &&
          style.bottom > 0 &&
          typeof style.left === "number" &&
          style.left > 0,
      );
      expect(bottomNodes.length).toBeGreaterThan(0);
      for (const style of bottomNodes) {
        expect(style).not.toHaveProperty("opacity");
        expect(style).not.toHaveProperty("transform");
      }
      // The keyboard chrome lives on its own node instead.
      const chromeNodes = styles.filter(
        (style) => "opacity" in style && "transform" in style && !("bottom" in style),
      );
      expect(chromeNodes.length).toBeGreaterThan(0);
    } finally {
      useUiStore.getState().setQuestionChrome(null);
    }
  });
  it("scrolls without throwing when sticky header and return pill are present", async () => {
    const result = await renderWithProviders(
      <Screen
        title="Aulas da matéria"
        transitionKey="subject-lessons:test"
        anchored
        anchor={{ y: 1200, height: 80, nonce: "lesson-1" }}
        returnPill={{ label: "Voltar à aula atual", icon: "play" }}
        stickyHeader={{ showAfterY: 400, content: <Text>Módulo atual</Text> }}
      >
        <Text>Conteúdo das aulas</Text>
      </Screen>,
    );
    // Host tree (RNTL v14): the shell scroller is the node with
    // the overlay scroll throttle. Its onScroll must be callable
    // — before the fix it was the AnimatedEvent object itself.
    const [scrollView] = result.container.queryAll(
      (instance) => instance.props.scrollEventThrottle === 16,
    );
    if (!scrollView) throw new Error("shell scroller not found");
    expect(typeof scrollView.props.onScroll).toBe("function");
    fireEvent.scroll(scrollView, {
      nativeEvent: {
        contentOffset: { x: 0, y: 900 },
        contentSize: { width: 400, height: 4000 },
        layoutMeasurement: { width: 400, height: 800 },
      },
    });
    fireEvent.scroll(scrollView, {
      nativeEvent: {
        contentOffset: { x: 0, y: 0 },
        contentSize: { width: 400, height: 4000 },
        layoutMeasurement: { width: 400, height: 800 },
      },
    });
    expect(screen.getByText("Conteúdo das aulas")).toBeOnTheScreen();
  });
});
