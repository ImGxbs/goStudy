/** Configurações B: theme hero checked, grade with real values,
 * Movimento bar armed above the island, tiles open in 1 tap,
 * theme sheet lists full names. */
import { screen, userEvent } from "@testing-library/react-native";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { SettingsHub } from "./settings-hub";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/settings",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.useFakeTimers();

describe("SettingsHub (B)", () => {
  it("opens on theme hero + grade + motion bar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onOpen = jest.fn();
    const onSelectTheme = jest.fn();
    await renderWithProviders(
      <SettingsHub
        themeId="liquid-glass"
        systemDark
        onSelectTheme={onSelectTheme}
        fontValue="Pequeno"
        languageValue="Português (Brasil)"
        motionSummary="Animação completa · hápticos ligados"
        appVersion="1.3.1"
        onOpen={onOpen}
      />,
    );

    expect(screen.getByText("Liquid Glass")).toBeTruthy();
    expect(screen.getByText("9 temas · nomes inteiros na gaveta")).toBeTruthy();
    expect(screen.getByText("Pequeno")).toBeTruthy();
    expect(screen.getByText("Automática · sem chave")).toBeTruthy();
    expect(screen.getByText("Versão 1.3.1")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/settings");
    expect(chrome?.footer?.actionLabel).toBe("Ajustar");
    expect(chrome?.footer?.summaryTitle).toBe("Movimento e vibração");
    chrome?.footer?.onPress();
    expect(onOpen).toHaveBeenCalledWith("accessibility");

    await user.press(screen.getByTestId("settings-tile-font"));
    expect(onOpen).toHaveBeenCalledWith("font");
    await user.press(screen.getByTestId("settings-profile-pill"));
    expect(onOpen).toHaveBeenCalledWith("profile");

    await user.press(screen.getByTestId("settings-theme-hero"));
    expect(screen.getByText("Material 3 Expressive escuro")).toBeTruthy();
    await user.press(screen.getByTestId("settings-theme-material-dark"));
    expect(onSelectTheme).toHaveBeenCalledWith("material-dark");
  });
});
