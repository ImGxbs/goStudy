/** Slice 5: shared RNTL render with the real pt-BR i18n instance
 * and safe-area metrics. Theme context defaults to the initial
 * dark theme and the zustand UI store carries its real defaults,
 * so no provider is needed for either. */
import { render, type RenderResult } from "@testing-library/react-native";
import { initI18n } from "@study-platform/i18n";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { SafeAreaProvider } from "react-native-safe-area-context";

const i18n = initI18n();

export async function renderWithProviders(ui: ReactElement): Promise<RenderResult> {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 24, left: 0, right: 0, bottom: 0 },
      }}
    >
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </SafeAreaProvider>,
  );
}
