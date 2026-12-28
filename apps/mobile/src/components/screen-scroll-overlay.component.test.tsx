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
import { fireEvent, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { renderWithProviders } from "../test-utils/render";
import { Screen } from "./screen";

jest.useFakeTimers();

describe("screen scroll overlays", () => {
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
