/**
 * Regression (Gabriel device photo, 2026-12-30): exam footer
 * above the island deformed —
 * side pills starved the primary and "Próxima" wrapped letter
 * by letter. Own file: the scroll-overlay suite leaves shell
 * state that empties a third render.
 */
import { cleanup } from "@testing-library/react-native";
import { Text } from "react-native";

import { useUiStore } from "../store/ui-store";
import { renderWithProviders } from "../test-utils/render";
import { Screen } from "./screen";

jest.useFakeTimers();
afterEach(() => cleanup());

describe("exam footer chrome", () => {
  it("exam footer is Anterior·Próxima only, no Finalizar neighbor, labels one line", async () => {
    // Regression (Gabriel device photo, 2026-12-30): the side
    // pills were flexShrink:0 with 24dp padding and starved the
    // flex:1 primary, so "Próxima" wrapped letter by letter
    // above the island. Then Gabriel flagged accidental
    // Finalizar taps beside Próxima: frequent navigation is
    // now separated from the terminal action — footer carries
    // Anterior · Próxima only (last question: Revisar e
    // finalizar), Finalizar lives in header flag + Mapa.
    useUiStore.getState().setQuestionChrome({
      pathname: "/",
      hideHeader: true,
      footer: {
        label: "Revisar e finalizar",
        accessibilityLabel: "Última questão. Revisar as em branco e finalizar a prova",
        busy: false,
        disabled: false,
        testID: "exam-next",
        onPress: () => undefined,
        secondary: {
          label: "Questão anterior",
          actionLabel: "Anterior",
          actionIcon: "chevron-left",
          testID: "exam-previous",
          disabled: true,
          onPress: () => undefined,
        },
      },
    });
    try {
      const result = await renderWithProviders(
        <Screen title="Simulado" transitionKey="exam-footer:test">
          <Text>Questão 1 de 50</Text>
        </Screen>,
      );
      const flattenStyle = (style: unknown): Record<string, unknown> => {
        if (Array.isArray(style)) {
          return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
        }
        return style && typeof style === "object" ? (style as Record<string, unknown>) : {};
      };
      // Both visible labels render horizontally; no Finalizar
      // pill sits beside the frequent navigation.
      expect(result.queryByText("Finalizar")).toBeNull();
      expect(result.queryByTestId("exam-finish")).toBeNull();
      for (const label of ["Anterior", "Revisar e finalizar"]) {
        const node = result.getByText(label);
        expect(node.props.numberOfLines).toBe(1);
        expect(node.props.adjustsFontSizeToFit).toBe(true);
        expect(node.props.minimumFontScale).toBe(0.75);
      }
      // Accessibility keeps the full sentences.
      expect(result.getByLabelText("Questão anterior")).toBeOnTheScreen();
      expect(
        result.getByLabelText("Última questão. Revisar as em branco e finalizar a prova"),
      ).toBeOnTheScreen();
      // Side slots flex-share the row (never flexShrink:0 hogs)
      // and their pills use compact padding, not 24dp.
      const styles = result.container
        .queryAll(() => true)
        .map((instance) => flattenStyle(instance.props.style));
      const slots = styles.filter((style) => style.flex === 1 && style.minWidth === 0);
      expect(slots.length).toBeGreaterThanOrEqual(1);
      const sidePills = styles.filter(
        (style) => style.flexDirection === "row" && style.minHeight === 52 && style.flex === 1,
      );
      expect(sidePills.length).toBeGreaterThanOrEqual(1);
      for (const pill of sidePills) {
        expect(Number(pill.paddingHorizontal)).toBeLessThanOrEqual(12);
      }
    } finally {
      useUiStore.getState().setQuestionChrome(null);
    }
  });
});
