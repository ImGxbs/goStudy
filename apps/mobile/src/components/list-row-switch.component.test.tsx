/**
 * Pilot B2: the toggle row keeps its switch role/state and the
 * Ativado/Desativado text, the row stays the touch target, and
 * the visual switch (goStudy brand switch in the default theme)
 * is decorative 52x32 hidden from accessibility.
 */
import { screen, userEvent } from "@testing-library/react-native";
import { useState } from "react";

import { renderWithProviders } from "../test-utils/render";
import { ListRow } from "./list-row";

jest.useFakeTimers();

function ToggleRow() {
  const [on, setOn] = useState(true);
  return (
    <ListRow
      label="Somente Wi-Fi"
      value={on ? "Ativado" : "Desativado"}
      toggle
      selected={on}
      onPress={() => setOn((current) => !current)}
    />
  );
}

describe("ListRow sliding switch (Pilot B2)", () => {
  it("announces switch state, keeps the value text, hides the visual", async () => {
    await renderWithProviders(<ToggleRow />);

    const row = screen.getByRole("switch", { name: /Somente Wi-Fi/ });
    expect(row.props.accessibilityState).toEqual({ checked: true, disabled: false });
    expect(screen.getByText("Ativado")).toBeOnTheScreen();

    const visual = screen.getByTestId("list-row-switch", { includeHiddenElements: true });
    expect(visual.props.style.width).toBe(52);
    expect(visual.props.style.height).toBe(32);
    expect(visual.props.pointerEvents).toBe("none");
    expect(visual.props.accessibilityElementsHidden).toBe(true);
    expect(visual.props.importantForAccessibility).toBe("no-hide-descendants");

    const user = userEvent.setup();
    await user.press(row);
    expect(screen.getByText("Desativado")).toBeOnTheScreen();
    expect(screen.getByRole("switch", { name: /Somente Wi-Fi/ }).props.accessibilityState).toEqual({
      checked: false,
      disabled: false,
    });

    await user.press(screen.getByRole("switch", { name: /Somente Wi-Fi/ }));
    expect(screen.getByText("Ativado")).toBeOnTheScreen();
    expect(screen.getByRole("switch", { name: /Somente Wi-Fi/ }).props.accessibilityState).toEqual({
      checked: true,
      disabled: false,
    });
  });
});
