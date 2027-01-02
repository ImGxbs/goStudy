import { act, fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { backRegistry } from "../navigation/back-registry";
import { useUiStore } from "../store/ui-store";
import { renderWithProviders } from "../test-utils/render";
import { captureSheetOrigin, GlassSheet, GlassSheetHostProvider } from "./glass-sheet";
import { useSheetPresenceOpen } from "./sheet-presence";

/**
 * Pilot P3 sheet morph component contract: an origin sheet opens
 * with its content, presence dematerializes the island while it
 * is open and releases the moment closing starts, and reduced
 * motion keeps the same open/close semantics (crossfade). Morph
 * geometry/spring band live in sheet-morph-logic tests; feel is
 * Gabriel's device verdict.
 */

jest.useFakeTimers();

function PresenceProbe() {
  const open = useSheetPresenceOpen();
  return <Text>{open ? "ilha-desmaterializada" : "ilha-presente"}</Text>;
}

function Harness({ withOrigin }: { withOrigin: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <GlassSheetHostProvider>
      <View>
        <PresenceProbe />
        <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
          <Text>Abrir bancas</Text>
        </Pressable>
        <GlassSheet
          visible={visible}
          onClose={() => setVisible(false)}
          closeLabel="Fechar"
          bodyDraggable
          origin={withOrigin ? { x: 20, y: 300, width: 350, height: 96 } : null}
        >
          <Text>ENEM · ETEC · OBMEP</Text>
        </GlassSheet>
      </View>
    </GlassSheetHostProvider>
  );
}

/** Fix A harness: recapture is a manually-resolved measure. */
function RecaptureHarness({
  recaptureOrigin,
}: {
  recaptureOrigin: () => Promise<{ x: number; y: number; width: number; height: number } | null>;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <GlassSheetHostProvider>
      <View>
        <PresenceProbe />
        <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
          <Text>Abrir bancas</Text>
        </Pressable>
        <GlassSheet
          visible={visible}
          onClose={() => setVisible(false)}
          closeLabel="Fechar"
          bodyDraggable
          origin={{ x: 20, y: 300, width: 350, height: 96 }}
          recaptureOrigin={recaptureOrigin}
        >
          <Text>ENEM · ETEC · OBMEP</Text>
        </GlassSheet>
      </View>
    </GlassSheetHostProvider>
  );
}

/** Both origin call-site shapes: auto-height vs declared 94%. */
function LayoutHarness({ declaredHeight }: { declaredHeight: boolean }) {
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
          origin={{ x: 20, y: 300, width: 350, height: 96 }}
          style={declaredHeight ? { height: "94%", maxHeight: "94%" } : undefined}
        >
          <Text>ENEM · ETEC · OBMEP</Text>
        </GlassSheet>
      </View>
    </GlassSheetHostProvider>
  );
}

function Counter() {
  const [count, setCount] = useState(0);
  return (
    <Pressable accessibilityRole="button" onPress={() => setCount((value) => value + 1)}>
      <Text>{`contador ${count}`}</Text>
    </Pressable>
  );
}

function OriginFlipHarness() {
  const [visible, setVisible] = useState(false);
  const [withOrigin, setWithOrigin] = useState(true);
  return (
    <GlassSheetHostProvider>
      <View>
        <Pressable accessibilityRole="button" onPress={() => setVisible(true)}>
          <Text>Abrir bancas</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setWithOrigin((value) => !value)}>
          <Text>Alternar origem</Text>
        </Pressable>
        <GlassSheet
          visible={visible}
          onClose={() => setVisible(false)}
          closeLabel="Fechar"
          bodyDraggable
          origin={withOrigin ? { x: 20, y: 300, width: 350, height: 96 } : null}
        >
          <Counter />
        </GlassSheet>
      </View>
    </GlassSheetHostProvider>
  );
}

describe("GlassSheet Pilot P3 morph", () => {
  afterEach(async () => {
    await act(async () => {
      useUiStore.setState({ reduceMotion: false });
    });
  });

  it("origin sheet opens, island dematerializes, backdrop close releases presence", async () => {
    await renderWithProviders(<Harness withOrigin />);
    expect(screen.getByText("ilha-presente")).toBeTruthy();

    await fireEvent.press(screen.getByText("Abrir bancas"));
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    expect(screen.getByText("ilha-desmaterializada")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByLabelText("Fechar"));
    // Presence releases at close start: the island rematerializes
    // during the return morph, not after it.
    expect(screen.getByText("ilha-presente")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  });

  it("reopening during the return-to-origin comes back instead of sticking mid-morph", async () => {
    await renderWithProviders(<Harness withOrigin />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    // Backdrop close commits the return morph; reopen mid-return.
    await fireEvent.press(screen.getByLabelText("Fechar"));
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    await fireEvent.press(screen.getByText("Abrir bancas"));
    expect(screen.getByText("ilha-desmaterializada")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    // Regression: the return spring kept running under the
    // reopened sheet and unmounted it at the origin.
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    expect(screen.getByText("ilha-desmaterializada")).toBeTruthy();
    // And it still closes normally afterwards (fresh session:
    // onClose/onExited notify again).
    await fireEvent.press(screen.getByLabelText("Fechar"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("ENEM · ETEC · OBMEP")).toBeNull();
    expect(screen.getByText("ilha-presente")).toBeTruthy();
  });

  it("Back while holding the sheet: release still exits instead of freezing the overlay", async () => {
    const { container } = await renderWithProviders(<Harness withOrigin />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    // Drive the sheet's PanResponder handlers directly with a
    // fabricated touchHistory (the shape PanResponder reads):
    // grant, drag down, then Back commits the close while the
    // finger still owns the sheet.
    const touchEvent = (pageY: number, previousPageY: number, timeStamp: number) => ({
      nativeEvent: { touches: [{}], timestamp: timeStamp },
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: timeStamp,
        touchBank: [
          {
            touchActive: true,
            startPageX: 200,
            startPageY: 500,
            currentPageX: 200,
            currentPageY: pageY,
            previousPageX: 200,
            previousPageY,
            currentTimeStamp: timeStamp,
            previousTimeStamp: timeStamp - 100,
          },
        ],
      },
    });
    const panProps = () => {
      const node = container.queryAll(
        (candidate) =>
          typeof candidate.props.onResponderGrant === "function" &&
          typeof candidate.props.onTouchStartCapture === "function",
      )[0];
      if (!node) throw new Error("sheet pan node not found");
      return node.props as Record<string, (event: unknown) => unknown>;
    };

    await act(async () => {
      panProps().onTouchStartCapture?.({});
      panProps().onMoveShouldSetResponderCapture?.(touchEvent(560, 500, 1100));
      panProps().onResponderGrant?.(touchEvent(500, 500, 1000));
      panProps().onResponderMove?.(touchEvent(580, 560, 1200));
    });
    // Back commits while dragging: presence releases, but the
    // finger owns the sheet, so it stays until release.
    await act(async () => {
      backRegistry.dispatch();
    });
    expect(screen.getByText("ilha-presente")).toBeTruthy();
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();

    await act(async () => {
      panProps().onResponderRelease?.(touchEvent(580, 580, 1300));
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    // Regression: the commit set exitingRef, its stopAnimation
    // callback saw draggingRef and started no animation, and
    // release early-returned on exitingRef — notifyExited never
    // fired and the retained overlay blocked the screen forever.
    expect(screen.queryByText("ENEM · ETEC · OBMEP")).toBeNull();
    expect(screen.getByText("ilha-presente")).toBeTruthy();
  });

  it("origin flipping mid-open does not remount sheet content", async () => {
    await renderWithProviders(<OriginFlipHarness />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByText("contador 0"));
    expect(screen.getByText("contador 1")).toBeTruthy();
    // Origin cleared, then restored, while open: morphActive is
    // frozen at the open moment, so the wrapper tree shape (and
    // the content's state) survives both flips.
    await fireEvent.press(screen.getByText("Alternar origem"));
    expect(screen.getByText("contador 1")).toBeTruthy();
    await fireEvent.press(screen.getByText("Alternar origem"));
    expect(screen.getByText("contador 1")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.getByText("contador 1")).toBeTruthy();
  });

  it("fix A: close recaptures the origin before returning, then exits", async () => {
    let resolveRecapture: (rect: { x: number; y: number; width: number; height: number }) => void =
      () => {};
    const recaptureOrigin = jest.fn(
      () =>
        new Promise<{ x: number; y: number; width: number; height: number }>((resolve) => {
          resolveRecapture = resolve;
        }),
    );
    await renderWithProviders(<RecaptureHarness recaptureOrigin={recaptureOrigin} />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByLabelText("Fechar"));
    // The return waits for the fresh rect (element moved since
    // capture: background momentum/layout/keyboard), but onClose
    // already fired — presence released at commitment.
    expect(recaptureOrigin).toHaveBeenCalledTimes(1);
    expect(screen.getByText("ilha-presente")).toBeTruthy();
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    await act(async () => {
      resolveRecapture({ x: 20, y: 520, width: 350, height: 96 });
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("ENEM · ETEC · OBMEP")).toBeNull();
  });

  it("fix A: recapture finding the element gone falls back to a plain exit", async () => {
    const recaptureOrigin = jest.fn(async () => null);
    await renderWithProviders(<RecaptureHarness recaptureOrigin={recaptureOrigin} />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByLabelText("Fechar"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    // No morph to a ghost rect, and the overlay never sticks.
    expect(recaptureOrigin).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("ENEM · ETEC · OBMEP")).toBeNull();
    expect(screen.getByText("ilha-presente")).toBeTruthy();
  });

  it("fix A: a synchronous recapture throw still exits (opening rect kept)", async () => {
    const recaptureOrigin = jest.fn(
      (): Promise<{ x: number; y: number; width: number; height: number } | null> => {
        throw new Error("measure on unmounted node");
      },
    );
    await renderWithProviders(<RecaptureHarness recaptureOrigin={recaptureOrigin} />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByLabelText("Fechar"));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    // Regression: recaptureOrigin().catch only handled async
    // rejection; a sync throw rejected the close continuation
    // and the retained overlay never exited.
    expect(recaptureOrigin).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("ENEM · ETEC · OBMEP")).toBeNull();
    expect(screen.getByText("ilha-presente")).toBeTruthy();
  });

  it("fix A: reopening during the recapture wait cancels the pending exit", async () => {
    let resolveRecapture: (rect: { x: number; y: number; width: number; height: number }) => void =
      () => {};
    const recaptureOrigin = jest.fn(
      () =>
        new Promise<{ x: number; y: number; width: number; height: number }>((resolve) => {
          resolveRecapture = resolve;
        }),
    );
    await renderWithProviders(<RecaptureHarness recaptureOrigin={recaptureOrigin} />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    await fireEvent.press(screen.getByLabelText("Fechar"));
    // Reopen before the measure lands: visible wins, the pending
    // exit continuation must not fire under the reopened sheet.
    await fireEvent.press(screen.getByText("Abrir bancas"));
    await act(async () => {
      resolveRecapture({ x: 20, y: 520, width: 350, height: 96 });
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    expect(screen.getByText("ilha-desmaterializada")).toBeTruthy();
  });

  it("reduced motion keeps open/close semantics (crossfade, no morph)", async () => {
    useUiStore.setState({ reduceMotion: true });
    await renderWithProviders(<Harness withOrigin />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    expect(screen.getByText("ENEM · ETEC · OBMEP")).toBeTruthy();
    expect(screen.getByText("ilha-desmaterializada")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    await fireEvent.press(screen.getByLabelText("Fechar"));
    expect(screen.getByText("ilha-presente")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
  });

  it("morph content wrapper: auto-height sheet gets no flex (no sliver collapse)", async () => {
    // Past-exam details shape (no declared height). flex: 1 on
    // the wrapper implies flexBasis: 0 in Yoga and collapsed
    // the sheet to ~65dp on Gabriel's device (2027-01-01).
    await renderWithProviders(<LayoutHarness declaredHeight={false} />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    const style = StyleSheet.flatten(screen.getByTestId("sheet-morph-content").props.style);
    expect(style.flex).toBeUndefined();
    expect(style.flexBasis).toBeUndefined();
    expect(style.flexShrink).toBe(1);
    expect(style.minHeight).toBe(0);
  });

  it("morph content wrapper: declared 94% sheet fills the shell (flex: 1)", async () => {
    // Question-bank Personalizar shape: bounded internal scroll
    // needs the wrapper to fill the declared-height shell.
    await renderWithProviders(<LayoutHarness declaredHeight />);
    await fireEvent.press(screen.getByText("Abrir bancas"));
    const style = StyleSheet.flatten(screen.getByTestId("sheet-morph-content").props.style);
    expect(style.flex).toBe(1);
    expect(style.minHeight).toBe(0);
  });

  it("captureSheetOrigin resolves the rect, null on any failure", async () => {
    const node = {
      measureInWindow: (callback: (x: number, y: number, w: number, h: number) => void) =>
        callback(20, 300, 350, 96),
    };
    await expect(captureSheetOrigin(node)).resolves.toEqual({
      x: 20,
      y: 300,
      width: 350,
      height: 96,
    });
    await expect(captureSheetOrigin(null)).resolves.toBeNull();
    await expect(captureSheetOrigin({})).resolves.toBeNull();
    const silent = { measureInWindow: () => undefined };
    const pending = captureSheetOrigin(silent);
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    await expect(pending).resolves.toBeNull();
  });
});
