/**
 * Pilot C B proportional celebrations, component surface: the
 * result banner is non-modal and dismissible at both levels
 * (day-close 450ms, celebration 520ms), and the day-close pulse
 * renders its seal/text immediately — nothing blocks study or
 * navigation while a gesture plays.
 */
import { fireEvent, screen } from "@testing-library/react-native";
import { Text, View } from "react-native";

import { FeedbackPulse } from "./motion";
import { MilestoneBanner } from "./session/session-viva";
import { renderWithProviders } from "./test-utils/render";

describe("proportional celebration banner", () => {
  it("day-close banner shows its text and dismisses without blocking", async () => {
    await renderWithProviders(
      <View>
        <MilestoneBanner text="Questões do dia fechadas" signalKey="daily-1" level="day-close" />
        <Text>Continuar estudando</Text>
      </View>,
    );
    expect(screen.getByTestId("celebration-banner")).toBeOnTheScreen();
    expect(screen.getByText("Questões do dia fechadas")).toBeOnTheScreen();
    // Sibling content is reachable while the gesture plays.
    expect(screen.getByText("Continuar estudando")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button"));
    expect(screen.queryByTestId("celebration-banner")).toBeNull();
    expect(screen.getByText("Continuar estudando")).toBeOnTheScreen();
  });

  it("celebration banner (complete booklet) is equally dismissible", async () => {
    await renderWithProviders(
      <MilestoneBanner
        text="Caderno completo, na ordem original, com tempo oficial."
        signalKey="exam-1"
        level="celebration"
      />,
    );
    expect(screen.getByTestId("celebration-banner")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button"));
    expect(screen.queryByTestId("celebration-banner")).toBeNull();
  });

  it("day-close pulse renders children (seal + text) from frame zero", async () => {
    await renderWithProviders(
      <FeedbackPulse signal="day-close" signalKey="goal-2026-12-27">
        <Text>Meta batida</Text>
      </FeedbackPulse>,
    );
    expect(screen.getByText("Meta batida")).toBeOnTheScreen();
  });
});
