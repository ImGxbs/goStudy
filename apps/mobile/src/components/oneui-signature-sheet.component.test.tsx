/**
 * One UI signature (pilot v3) sheet depth contract: only the One
 * UI pair gets the rounded, clipped receding layer behind an open
 * sheet; other themes and reduced motion keep the content in
 * place (crossfade only). QA B1: the radius/clip exists only
 * while sheet presence is > 0 — at rest the root layer is square
 * and unclipped, so One UI light shows no permanent dark corners
 * from the window behind it. Depth numbers (scale 0.95 / sink
 * 18dp / dim 0.18 at full presence) are pinned in
 * oneui-signature-logic tests — native-driver timing does not
 * advance the JS presence value under jest, so here we pin the
 * gate wiring on one mounted host across theme switches (the
 * host mounts once at the app root in production).
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useUiStore } from "../store/ui-store";
import { ThemeProvider } from "../theme-context";
import { renderWithProviders } from "../test-utils/render";
import { GlassSheet, GlassSheetHostProvider } from "./glass-sheet";

jest.useFakeTimers();

const flattenStyle = (style: unknown): Record<string, unknown> => {
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
  }
  return style && typeof style === "object" ? (style as Record<string, unknown>) : {};
};

const transformValue = (style: unknown, key: string): number | undefined => {
  const transform = flattenStyle(style).transform;
  if (!Array.isArray(transform)) return undefined;
  for (const entry of transform) {
    if (entry && typeof entry === "object" && key in entry) {
      const value = (entry as Record<string, unknown>)[key];
      return typeof value === "number" ? value : undefined;
    }
  }
  return undefined;
};

function SheetHarness() {
  const [visible, setVisible] = useState(false);
  return (
    <GlassSheetHostProvider>
      <View>
        <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
          <Text>Abrir bancas</Text>
        </Pressable>
        <GlassSheet
          visible={visible}
          onClose={() => setVisible(false)}
          closeLabel="Fechar"
          bodyDraggable
        >
          <Text>ENEM · ETEC · OBMEP</Text>
        </GlassSheet>
      </View>
    </GlassSheetHostProvider>
  );
}

afterEach(async () => {
  cleanup();
  await act(async () => {
    useUiStore.setState({ themeId: "initial-dark", reduceMotion: false, nowBar: null });
  });
});

describe("One UI signature: sheet pushes content in depth", () => {
  it("depth layer only in One UI; neutral in other themes and reduced motion", async () => {
    const tree = (
      <ThemeProvider>
        <SheetHarness />
      </ThemeProvider>
    );
    // Light pair on purpose (QA B1): permanent dark corners only
    // showed against the light background.
    useUiStore.getState().setThemeId("one-ui-light");
    const result = await renderWithProviders(tree);
    const depthStyle = () => flattenStyle(screen.getByTestId("sheet-depth-content").props.style);
    // At rest (presence 0): square and unclipped, scale 1 — no
    // dark corners exposed behind the light content.
    expect(depthStyle().borderRadius).toBe(0);
    expect(depthStyle().overflow).toBe("visible");
    expect(transformValue(screen.getByTestId("sheet-depth-content").props.style, "scale")).toBe(1);
    expect(flattenStyle(screen.getByTestId("sheet-depth-dim").props.style).opacity).toBe(0);

    // Sheet opens: presence > 0 rounds and clips the receding layer.
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    expect(depthStyle().borderRadius).toBe(36);
    expect(depthStyle().overflow).toBe("hidden");
    await fireEvent.press(screen.getByLabelText("Fechar"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    // Return landed (presence back to 0): square and unclipped again.
    expect(depthStyle().borderRadius).toBe(0);
    expect(depthStyle().overflow).toBe("visible");

    // Other theme on the same mounted host: no depth layer.
    await act(async () => useUiStore.getState().setThemeId("liquid-glass"));
    await result.rerenderWithProviders(tree);
    expect(depthStyle().borderRadius).toBe(0);
    expect(depthStyle().overflow).toBe("visible");
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    // Presence > 0 alone never clips outside the One UI pair.
    expect(depthStyle().borderRadius).toBe(0);
    expect(depthStyle().overflow).toBe("visible");
    expect(transformValue(screen.getByTestId("sheet-depth-content").props.style, "scale")).toBe(1);
    expect(flattenStyle(screen.getByTestId("sheet-depth-dim").props.style).opacity).toBe(0);
    await fireEvent.press(screen.getByLabelText("Fechar"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    // Reduced motion in One UI: crossfade only, content in place.
    await act(async () => useUiStore.setState({ themeId: "one-ui-dark", reduceMotion: true }));
    await result.rerenderWithProviders(tree);
    expect(depthStyle().borderRadius).toBe(0);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    expect(depthStyle().borderRadius).toBe(0);
    expect(depthStyle().overflow).toBe("visible");
    expect(transformValue(screen.getByTestId("sheet-depth-content").props.style, "scale")).toBe(1);
    expect(
      transformValue(screen.getByTestId("sheet-depth-content").props.style, "translateY"),
    ).toBe(0);
  });
});
