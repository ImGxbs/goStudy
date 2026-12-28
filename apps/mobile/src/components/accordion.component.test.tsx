import { act, fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Pressable, Text } from "react-native";

import { renderWithProviders } from "../test-utils/render";
import { AccordionReveal } from "./accordion";
import { AppButton } from "./app-button";

jest.useFakeTimers();

function Harness() {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Alternar"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
      >
        <Text>Alternar</Text>
      </Pressable>
      <AccordionReveal expanded={expanded} spacing={8}>
        <Text>Conteúdo do acordeão</Text>
      </AccordionReveal>
    </>
  );
}

describe("accordion (Pilot D1)", () => {
  it("never pre-mounts content; mounts on expand, hides from a11y at collapse touch", async () => {
    await renderWithProviders(<Harness />);
    // Closed: content does not exist (no hidden pre-mount).
    expect(screen.queryByText("Conteúdo do acordeão")).toBeNull();
    expect(screen.getByRole("button", { name: "Alternar" }).props.accessibilityState).toEqual({
      expanded: false,
    });

    await fireEvent.press(screen.getByRole("button", { name: "Alternar" }));
    // Expanded state changes at the touch; content mounts inside
    // the clipped measuring frame.
    expect(screen.getByRole("button", { name: "Alternar" }).props.accessibilityState).toEqual({
      expanded: true,
    });
    const content = screen.getByText("Conteúdo do acordeão");
    expect(content).toBeOnTheScreen();
    // Simulate the inner measurement that starts height motion.
    await fireEvent(content, "layout", {
      nativeEvent: { layout: { height: 120, width: 320, x: 0, y: 0 } },
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Conteúdo do acordeão")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Alternar" }));
    expect(screen.getByRole("button", { name: "Alternar" }).props.accessibilityState).toEqual({
      expanded: false,
    });
    // After the collapse animation the content unmounts again.
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("Conteúdo do acordeão")).toBeNull();
  });

  it("AppButton announces expanded and keeps the show more/less label", async () => {
    await renderWithProviders(
      <AppButton label="Ver mais" icon="chevron-down" expanded={false} onPress={() => undefined} />,
    );
    const button = screen.getByRole("button", { name: "Ver mais" });
    expect(button.props.accessibilityState).toMatchObject({ expanded: false });
  });
});
