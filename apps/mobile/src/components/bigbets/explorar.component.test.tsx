/** Explorar A+B+C: grid preselects, challenge opens the lab in
 * its preset, equation/readings show real math, summary bar is
 * armed in the chrome store while choosing. */
import { screen, userEvent } from "@testing-library/react-native";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { ExplorarSection } from "./explorar-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

describe("ExplorarSection", () => {
  it("opens on the grid with Abrir armed, challenge lands in the lab preset", async () => {
    const user = userEvent.setup();
    await renderWithProviders(<ExplorarSection />);
    expect(screen.getByText("Escolha um experimento")).toBeTruthy();
    expect(screen.getByTestId("explorar-experiment-quadratic")).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.actionLabel).toBe("Abrir");

    await user.press(screen.getByText("Faça a parábola abrir pra baixo"));
    expect(screen.getByText("Mexa e veja mudar")).toBeTruthy();
    expect(screen.getByText("f(x) = −x² + 4")).toBeTruthy();
    expect(screen.getByText("Abre pra baixo")).toBeTruthy();
    // Lab stage disarms the choose bar.
    expect(useUiStore.getState().questionChrome?.footer).toBeNull();
  });
});
