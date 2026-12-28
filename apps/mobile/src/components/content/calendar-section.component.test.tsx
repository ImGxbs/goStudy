/** Calendar A: goal prefilled from the app track, hero countdown,
 * compact rows without ISO, summary bar armed in the chrome store,
 * detail drawer carries source/alerts. */
import { act, screen, userEvent } from "@testing-library/react-native";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { CalendarSection } from "./calendar-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.mock("../../catalog/auto-track-service", () => ({
  loadAutoTrackState: async () => ({ trackId: "enem" }),
}));

jest.mock("../../content/calendar-alert-prefs-service", () => ({
  loadCalendarAlertPrefs: async () => ({ enabled: true, disabledEntryIds: [] }),
  saveCalendarAlertPrefs: (prefs: unknown) => prefs,
}));

jest.useFakeTimers();

describe("CalendarSection (sketch A)", () => {
  it("opens on the goal hero with countdown, no ISO, bar armed", async () => {
    jest.setSystemTime(new Date("2026-12-28T15:00:00Z"));
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<CalendarSection />);

    await act(async () => undefined);
    expect(screen.getByText("O que vem aí")).toBeTruthy();
    expect(screen.getByText("Meta: ENEM")).toBeTruthy();
    // Hero: ENEM resultado 2027-01-18, em 21 dias, human date.
    expect(screen.getByText("em 21 dias")).toBeTruthy();
    expect(screen.getByText("segunda, 18 de janeiro de 2027")).toBeTruthy();
    // No ISO date anywhere on the surface.
    expect(screen.queryByText(/2027-01-18/)).toBeNull();
    expect(screen.queryByText(/2026-12-22/)).toBeNull();
    // Depois disso + windows with the edital note once in the header.
    expect(screen.getByText("Depois disso")).toBeTruthy();
    expect(screen.getByText("Padrão das últimas edições — confirme no edital.")).toBeTruthy();
    // Summary bar armed above the island, pathname-scoped.
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.summaryTitle).toBe("Alertas ligados, sem exagero");
    expect(chrome?.footer?.summarySubtitle).toBe("máx. 1/dia · 30, 7 e 1 dia antes");
    expect(chrome?.footer?.actionLabel).toBe("Ajustar");

    // Tap a row: detail drawer with source, checked date, toggle.
    await user.press(screen.getByTestId("calendar-row-upe-ssa-gabarito-definitivo-2026"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText(/Fonte: UPE/)).toBeTruthy();
    expect(screen.getByText(/conferido em 22 dez 2026/)).toBeTruthy();
    expect(screen.getByText("Abrir fonte oficial")).toBeTruthy();
    expect(screen.getByTestId("calendar-detail-alert-toggle")).toBeTruthy();
  });
});
