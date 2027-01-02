import { act, fireEvent, screen } from "@testing-library/react-native";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useUiStore } from "../store/ui-store";
import { renderWithProviders } from "../test-utils/render";
import { ThemeProvider } from "../theme-context";
import { GlassSheet, GlassSheetHostProvider } from "./glass-sheet";
import { LensBudgetProvider, useLensBudget } from "./glass-surface";

/**
 * Morph fix B+C integration (Gabriel's Praticar → CEFET-RJ
 * video): an expanded sheet holds its lens-budget slot from
 * open through return — the island is totally out, no dispute
 * against the transformed capture — and its material is cheap
 * while the internal scroll moves, refracting only settled +
 * stopped. GlassSurface is wrapped (real implementation) only
 * to observe the sheet's cheapMaterial/holdLensBudget props.
 */

const mockSheetSurfaceProps: {
  cheapMaterial: boolean | undefined;
  holdLensBudget: boolean | undefined;
}[] = [];

jest.mock("./glass-surface", () => {
  const actual = jest.requireActual("./glass-surface") as typeof import("./glass-surface");
  const React = jest.requireActual("react") as typeof import("react");
  return {
    ...actual,
    GlassSurface: (props: Record<string, unknown>) => {
      if (props.lensRole === "sheet") {
        mockSheetSurfaceProps.push({
          cheapMaterial: props.cheapMaterial as boolean | undefined,
          holdLensBudget: props.holdLensBudget as boolean | undefined,
        });
      }
      return React.createElement(
        actual.GlassSurface as React.ComponentType<Record<string, unknown>>,
        props,
      );
    },
  };
});

jest.useFakeTimers();

/** Island lens candidate that never cheapens itself: the budget
 *  alone must keep it out while the expanded sheet holds. */
function IslandLensProbe() {
  const allowed = useLensBudget("island", true);
  return <Text>{allowed ? "ilha-com-lente" : "ilha-fora-do-orcamento"}</Text>;
}

function ExpandedHarness() {
  const [visible, setVisible] = useState(false);
  const scrollOffsetRef = useRef(0);
  // Expose the offset ref to the test through a pressable that
  // simulates the internal ScrollView reporting movement.
  const scrollStep = () => {
    scrollOffsetRef.current += 120;
  };
  return (
    <ThemeProvider>
      <LensBudgetProvider>
        <GlassSheetHostProvider>
          <View>
            <IslandLensProbe />
            <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
              <Text>Abrir filtros</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={scrollStep}>
              <Text>Rolar lista</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setVisible(false)}>
              <Text>Fechar filtros</Text>
            </Pressable>
            <GlassSheet
              visible={visible}
              onClose={() => setVisible(false)}
              closeLabel="Fechar"
              origin={{ x: 20, y: 300, width: 350, height: 64 }}
              scrollOffsetRef={scrollOffsetRef}
              style={{ height: "94%", maxHeight: "94%" }}
            >
              <Text>CEFET-RJ · ENEM · ETEC</Text>
            </GlassSheet>
          </View>
        </GlassSheetHostProvider>
      </LensBudgetProvider>
    </ThemeProvider>
  );
}

/** Partial (non-expanded) morph sheet: no declared height. */
function PartialHarness() {
  const [visible, setVisible] = useState(false);
  return (
    <ThemeProvider>
      <LensBudgetProvider>
        <GlassSheetHostProvider>
          <View>
            <IslandLensProbe />
            <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
              <Text>Abrir detalhes</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setVisible(false)}>
              <Text>Fechar detalhes</Text>
            </Pressable>
            <GlassSheet
              visible={visible}
              onClose={() => setVisible(false)}
              closeLabel="Fechar"
              origin={{ x: 20, y: 300, width: 350, height: 96 }}
            >
              <Text>Detalhes da banca</Text>
            </GlassSheet>
          </View>
        </GlassSheetHostProvider>
      </LensBudgetProvider>
    </ThemeProvider>
  );
}

const lastSheetProps = () => mockSheetSurfaceProps[mockSheetSurfaceProps.length - 1];

/** RNTL never lays out: report the measured sheet height the
 *  morph entrance waits for, like the device would. */
async function fireSheetLayout(
  container: {
    queryAll: (predicate: (node: { props: Record<string, unknown> }) => boolean) => {
      props: Record<string, unknown>;
    }[];
  },
  height = 780,
) {
  const node = container.queryAll(
    (candidate) =>
      typeof candidate.props.onLayout === "function" &&
      typeof candidate.props.onTouchStartCapture === "function",
  )[0];
  if (!node) throw new Error("sheet wrapper not found");
  await act(async () => {
    (node.props.onLayout as (event: unknown) => void)({
      nativeEvent: { layout: { x: 0, y: 64, width: 390, height } },
    });
  });
}

describe("GlassSheet expanded morph fix B+C", () => {
  beforeEach(() => {
    mockSheetSurfaceProps.length = 0;
    useUiStore.setState({ themeId: "liquid-glass", reduceMotion: false });
  });

  afterEach(async () => {
    await act(async () => {
      useUiStore.setState({ themeId: "initial-dark", reduceMotion: false });
    });
  });

  it("fix B: island out of the budget while expanded sheet opens, settles and returns", async () => {
    const { container } = await renderWithProviders(<ExpandedHarness />);
    expect(screen.getByText("ilha-com-lente")).toBeTruthy();

    await fireEvent.press(screen.getByText("Abrir filtros"));
    await fireSheetLayout(container);
    expect(screen.getByText("CEFET-RJ · ENEM · ETEC")).toBeTruthy();
    // Cheap during the morph, but already holding the slot.
    expect(lastSheetProps()).toEqual({ cheapMaterial: true, holdLensBudget: true });
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    // Settled: the sheet refracts, the island stays out.
    expect(lastSheetProps()?.cheapMaterial).toBe(false);
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();

    // Caller-driven close: the backdrop path's exit waits on a
    // native getValue callback jest's mock never answers (async
    // on device); backdrop exit itself is pinned in
    // glass-sheet.component.test.tsx.
    await fireEvent.press(screen.getByText("Fechar filtros"));
    // Return morph: cheap again, slot still held — the island
    // rematerializes visually but cannot take the lens back
    // until the sheet has fully exited.
    expect(lastSheetProps()).toEqual({ cheapMaterial: true, holdLensBudget: true });
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(screen.queryByText("CEFET-RJ · ENEM · ETEC")).toBeNull();
    expect(screen.getByText("ilha-com-lente")).toBeTruthy();
  });

  it("fix B: partial morph sheet holds the slot from morph through return", async () => {
    const { container } = await renderWithProviders(<PartialHarness />);
    expect(screen.getByText("ilha-com-lente")).toBeTruthy();

    await fireEvent.press(screen.getByText("Abrir detalhes"));
    // Partial height: never expanded, so the old expandedHold
    // gate left holdLensBudget false and the island re-entered
    // the budget while the cheap morph disputed the capture.
    await fireSheetLayout(container, 320);
    expect(screen.getByText("Detalhes da banca")).toBeTruthy();
    expect(lastSheetProps()).toEqual({ cheapMaterial: true, holdLensBudget: true });
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    expect(lastSheetProps()?.cheapMaterial).toBe(false);
    expect(lastSheetProps()?.holdLensBudget).toBe(true);
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();

    await fireEvent.press(screen.getByText("Fechar detalhes"));
    expect(lastSheetProps()).toEqual({ cheapMaterial: true, holdLensBudget: true });
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(screen.queryByText("Detalhes da banca")).toBeNull();
    expect(screen.getByText("ilha-com-lente")).toBeTruthy();
  });

  it("fix C: cheap while the internal scroll moves, refraction only after it stops", async () => {
    const { container } = await renderWithProviders(<ExpandedHarness />);
    await fireEvent.press(screen.getByText("Abrir filtros"));
    await fireSheetLayout(container);
    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    expect(lastSheetProps()?.cheapMaterial).toBe(false);

    // Internal list starts moving (offset reports): cheap.
    await fireEvent.press(screen.getByText("Rolar lista"));
    await act(async () => {
      jest.advanceTimersByTime(60);
    });
    expect(lastSheetProps()?.cheapMaterial).toBe(true);
    expect(lastSheetProps()?.holdLensBudget).toBe(true);
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();

    // Momentum: offset keeps changing inside the quiet window,
    // the lens must not relight mid-fling.
    await act(async () => {
      jest.advanceTimersByTime(120);
    });
    await fireEvent.press(screen.getByText("Rolar lista"));
    await act(async () => {
      jest.advanceTimersByTime(120);
    });
    expect(lastSheetProps()?.cheapMaterial).toBe(true);

    // Stopped: quiet window passes, refraction returns.
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(lastSheetProps()?.cheapMaterial).toBe(false);
    expect(screen.getByText("ilha-fora-do-orcamento")).toBeTruthy();
  });
});
