/**
 * Pilot B3: chip + segmented selection continuity keeps the
 * accessibility contract — role/state change on touch, not at
 * animation end — and renders settled on mount in every voice
 * exercised here (goStudy chips, Material/One UI segmented).
 */
import { useState } from "react";
import { screen, userEvent } from "@testing-library/react-native";

import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { Chip } from "./chip";
import { Segmented } from "./segmented";

jest.useFakeTimers();

afterEach(() => {
  useUiStore.getState().setThemeId("initial-dark");
});

describe("Chip selection continuity", () => {
  it("announces radio checked state immediately on touch, both ways", async () => {
    function Harness() {
      const [selected, setSelected] = useState(false);
      return (
        <Chip
          label="Matemática"
          selected={selected}
          accessibilityRole="radio"
          onPress={() => setSelected((current) => !current)}
        />
      );
    }
    await renderWithProviders(<Harness />);
    const chip = screen.getByRole("radio", { name: "Matemática" });
    expect(chip.props.accessibilityState).toMatchObject({ selected: false, checked: false });

    const user = userEvent.setup();
    await user.press(chip);
    expect(
      screen.getByRole("radio", { name: "Matemática" }).props.accessibilityState,
    ).toMatchObject({ selected: true, checked: true });

    await user.press(screen.getByRole("radio", { name: "Matemática" }));
    expect(
      screen.getByRole("radio", { name: "Matemática" }).props.accessibilityState,
    ).toMatchObject({ selected: false, checked: false });
  });

  it("renders a non-interactive tone chip settled with its label", async () => {
    await renderWithProviders(<Chip label="Aprovado" tone="success" selected />);
    expect(screen.getByText("Aprovado")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Aprovado" })).toBeNull();
  });
});

describe("Segmented (Material) selection continuity", () => {
  it("mounts on the middle segment and moves checked state on touch", async () => {
    useUiStore.getState().setThemeId("material-dark");
    function Harness() {
      const [value, setValue] = useState<"7" | "30" | "90">("30");
      return (
        <Segmented
          accessibilityLabel="Período"
          value={value}
          onChange={setValue}
          options={[
            { value: "7", label: "7 dias" },
            { value: "30", label: "30 dias" },
            { value: "90", label: "90 dias" },
          ]}
        />
      );
    }
    await renderWithProviders(<Harness />);
    expect(screen.getByRole("radio", { name: "30 dias" }).props.accessibilityState).toMatchObject({
      selected: true,
      checked: true,
    });

    const user = userEvent.setup();
    await user.press(screen.getByRole("radio", { name: "90 dias" }));
    expect(screen.getByRole("radio", { name: "90 dias" }).props.accessibilityState).toMatchObject({
      selected: true,
      checked: true,
    });
    expect(screen.getByRole("radio", { name: "30 dias" }).props.accessibilityState).toMatchObject({
      selected: false,
      checked: false,
    });
  });
});

describe("Segmented (One UI 9.0) selection continuity", () => {
  it("mounts settled and moves checked state on touch without a check slot", async () => {
    useUiStore.getState().setThemeId("one-ui-dark");
    function Harness() {
      const [value, setValue] = useState<"7" | "30" | "90">("30");
      return (
        <Segmented
          accessibilityLabel="Período"
          value={value}
          onChange={setValue}
          options={[
            { value: "7", label: "7 dias" },
            { value: "30", label: "30 dias" },
            { value: "90", label: "90 dias" },
          ]}
        />
      );
    }
    await renderWithProviders(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );
    expect(screen.getByRole("radio", { name: "30 dias" }).props.accessibilityState).toMatchObject({
      selected: true,
      checked: true,
    });

    const user = userEvent.setup();
    await user.press(screen.getByRole("radio", { name: "7 dias" }));
    expect(screen.getByRole("radio", { name: "7 dias" }).props.accessibilityState).toMatchObject({
      selected: true,
      checked: true,
    });
    expect(screen.getByRole("radio", { name: "30 dias" }).props.accessibilityState).toMatchObject({
      selected: false,
      checked: false,
    });
  });
});
