/** Mais B: goal pill pre-selected, 2x2 destination grade with "0"
 * seals on empty organize tiles, wide Gerenciar row, summary bar
 * armed above the island in the chrome store. */
import { screen, userEvent } from "@testing-library/react-native";
import { Text } from "react-native";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { MoreSection } from "./more-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/study",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.useFakeTimers();

describe("MoreSection (B)", () => {
  it("opens on goal pill + grade + bar, destinations in 1 tap", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onOpen = jest.fn();
    const onToggleGoalPicker = jest.fn();
    await renderWithProviders(
      <MoreSection
        goalName="ETEC (Centro Paula Souza)"
        counts={{ subjects: 17, lessons: 146, notes: 0, playlists: 0, tags: 0 }}
        goalPicker={<Text>goal-picker</Text>}
        goalPickerOpen={false}
        onToggleGoalPicker={onToggleGoalPicker}
        onOpen={onOpen}
      />,
    );

    expect(screen.getByText("Seu objetivo")).toBeTruthy();
    expect(screen.getByText("ETEC (Centro Paula Souza)")).toBeTruthy();
    expect(screen.queryByText("goal-picker")).toBeNull();
    await user.press(screen.getByTestId("more-change-goal"));
    expect(onToggleGoalPicker).toHaveBeenCalledTimes(1);

    expect(screen.getByTestId("more-tile-catalog")).toBeTruthy();
    expect(screen.getByText("146 aulas/materiais · 17 disciplinas")).toBeTruthy();
    expect(screen.getByText("Nenhuma ainda · crie a partir de uma aula")).toBeTruthy();
    // Seals are decorative for TalkBack (count is in the tile label).
    expect(screen.getAllByText("0", { includeHiddenElements: true })).toHaveLength(2);
    expect(screen.getByText("17 disciplinas · favoritar e ajustar")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.actionLabel).toBe("Ver matérias");
    expect(chrome?.footer?.summaryTitle).toBe("Objetivo ETEC (Centro Paula Souza) ativo");
    chrome?.footer?.onPress();
    expect(onOpen).toHaveBeenCalledWith("subjects");

    await user.press(screen.getByTestId("more-tile-playlists"));
    expect(onOpen).toHaveBeenCalledWith("playlists");
    await user.press(screen.getByTestId("more-tile-manage"));
    expect(onOpen).toHaveBeenCalledWith("manage");
  });
});
