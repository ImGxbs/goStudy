/**
 * Pilot P4 (responder questão) component surfaces — one test
 * per surface, focused on the QA-fail repairs: interrupt-safe
 * settles (OptionRow / FeedbackPulse / ambient crossfade),
 * calm feedback grammar, confidence fade in both forms,
 * Material Responder theme press scale, DrawnCheck theme
 * change without replay, and the question swap clearing its
 * exiting overlay. FirstWinOption/FirstWinSession live in
 * first-win-option.component.test.tsx.
 */
import { act, screen } from "@testing-library/react-native";
import { Animated, Text } from "react-native";

import { FeedbackPulse } from "../motion";
import { DrawnCheck, QuestionSwap } from "../session/session-viva";
import { useUiStore } from "../store/ui-store";
import { renderWithProviders } from "../test-utils/render";
import { ThemeProvider } from "../theme-context";
import { AnswerPill } from "./answer-pill";
import { AmbientBackground, AmbientFamilyProvider } from "./glass-surface";
import type { AmbientFamily } from "./glass-ambient-logic";
import { OptionRow } from "./learning/shared";
import { ConfidenceChips } from "./learning-science/confidence";

jest.useFakeTimers();

beforeEach(() => {
  jest.clearAllMocks();
  const store = useUiStore.getState();
  store.setThemeId("initial-dark");
  store.setReduceMotion(false);
  store.setLowEndMode("auto");
  store.setDeviceWeak(null);
  store.setHapticsEnabled(true);
});

afterEach(() => {
  jest.restoreAllMocks();
  const store = useUiStore.getState();
  store.setThemeId("initial-dark");
  store.setReduceMotion(false);
  store.setLowEndMode("auto");
  store.setDeviceWeak(null);
});

function timingDurations(timing: jest.SpyInstance): number[] {
  return timing.mock.calls.map((call) => (call[1] as { duration?: number }).duration ?? Number.NaN);
}

function setValues(setValue: jest.SpyInstance): number[] {
  return setValue.mock.calls.map((call) => call[0] as number);
}

describe("P4 OptionRow settle", () => {
  it("theme change mid-settle settles to rest instead of sticking or replaying", async () => {
    const timing = jest.spyOn(Animated, "timing");
    const setValue = jest.spyOn(Animated.Value.prototype, "setValue");
    const row = (
      <ThemeProvider>
        <OptionRow
          testID="option-a"
          label="14"
          badge="A"
          selected
          feedback="correct"
          feedbackKey="q1"
          feedbackSeal="Correta"
          onPress={() => undefined}
        />
      </ThemeProvider>
    );
    const { rerenderWithProviders: rerender } = await renderWithProviders(row);
    // Calm settle started (180ms timing, no spring).
    expect(timingDurations(timing)).toContain(180);
    timing.mockClear();
    setValue.mockClear();

    await act(async () => {
      useUiStore.getState().setThemeId("material-dark");
    });
    await rerender(row);

    // Interrupted settle lands at rest (setValue 1) and the
    // same feedback does not replay its 180ms settle.
    expect(setValues(setValue)).toContain(1);
    expect(timingDurations(timing)).not.toContain(180);
    expect(screen.getByTestId("option-a")).toBeOnTheScreen();
  });

  it("reduced motion is a real 80ms crossfade, and clearing feedback resets", async () => {
    useUiStore.getState().setReduceMotion(true);
    const timing = jest.spyOn(Animated, "timing");
    const setValue = jest.spyOn(Animated.Value.prototype, "setValue");
    const { rerenderWithProviders: rerender } = await renderWithProviders(
      <OptionRow
        testID="option-a"
        label="14"
        badge="A"
        selected
        feedback="wrong"
        feedbackKey="q1"
        feedbackSeal="Sua resposta"
        onPress={() => undefined}
      />,
    );
    // Actual fade: opacity settles 0.55 -> 1 over 80ms.
    expect(setValues(setValue)).toContain(0.55);
    expect(timingDurations(timing)).toContain(80);

    setValue.mockClear();
    await rerender(
      <OptionRow
        testID="option-a"
        label="14"
        badge="A"
        selected={false}
        feedback={null}
        onPress={() => undefined}
      />,
    );
    // Feedback cleared mid-fade: both values back at rest.
    expect(setValues(setValue)).toContain(1);
  });
});

describe("P4 FeedbackPulse reset", () => {
  it("signal change correct -> wrong -> null never inherits stuck scale/opacity", async () => {
    const spring = jest.spyOn(Animated, "spring");
    const setValue = jest.spyOn(Animated.Value.prototype, "setValue");
    const pulse = (signal: "correct" | "wrong" | null) => (
      <FeedbackPulse signal={signal} signalKey="q1">
        <Text>feedback</Text>
      </FeedbackPulse>
    );
    const { rerenderWithProviders: rerender } = await renderWithProviders(pulse("correct"));
    expect(spring).toHaveBeenCalled();

    spring.mockClear();
    setValue.mockClear();
    await rerender(pulse("wrong"));
    // Wrong is opacity-only: scale reset to 1 first, then the
    // calm 0.55 opacity settle — no spring, no stuck squash.
    expect(setValues(setValue)).toContain(1);
    expect(setValues(setValue)).toContain(0.55);
    expect(spring).not.toHaveBeenCalled();

    setValue.mockClear();
    await rerender(pulse(null));
    expect(setValues(setValue)).toContain(1);
  });

  it("reduced toggle mid-gesture settles without replaying the haptic gesture", async () => {
    const spring = jest.spyOn(Animated, "spring");
    const setValue = jest.spyOn(Animated.Value.prototype, "setValue");
    await renderWithProviders(
      <FeedbackPulse signal="correct" signalKey="q1">
        <Text>feedback</Text>
      </FeedbackPulse>,
    );
    spring.mockClear();
    setValue.mockClear();
    await act(async () => {
      useUiStore.getState().setReduceMotion(true);
    });
    expect(setValues(setValue)).toContain(1);
    expect(spring).not.toHaveBeenCalled();
  });
});

describe("P4 ambient crossfade (glass-surface)", () => {
  // Each ambient layer paints one gradient (colors prop) in the
  // host tree; count them via toJSON (RNTL v14 has no UNSAFE_*).
  function ambientLayers(result: { toJSON: () => unknown }): number {
    let count = 0;
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      const entry = node as { props?: { colors?: unknown }; children?: unknown[] };
      if (Array.isArray(entry.props?.colors)) count += 1;
      for (const child of entry.children ?? []) walk(child);
    };
    walk(result.toJSON());
    return count;
  }
  const ambient = (family: AmbientFamily) => (
    <ThemeProvider>
      <AmbientFamilyProvider family={family} calm={false}>
        <AmbientBackground />
      </AmbientFamilyProvider>
    </ThemeProvider>
  );

  it("rapid A-B-C keeps at most two layers and clears the previous one", async () => {
    useUiStore.getState().setThemeId("liquid-glass");
    const result = await renderWithProviders(ambient("home"));
    const rerender = result.rerenderWithProviders;
    expect(ambientLayers(result)).toBe(1);

    await rerender(ambient("practice"));
    expect(ambientLayers(result)).toBe(2);
    // Interrupt before the 450ms crossfade finishes.
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    await rerender(ambient("study"));
    expect(ambientLayers(result)).toBe(2);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(ambientLayers(result)).toBe(1);
  });

  it("reduced toggle mid-crossfade drops the previous layer instead of sticking", async () => {
    useUiStore.getState().setThemeId("liquid-glass");
    const result = await renderWithProviders(ambient("home"));
    await result.rerenderWithProviders(ambient("practice"));
    expect(ambientLayers(result)).toBe(2);

    await act(async () => {
      useUiStore.getState().setReduceMotion(true);
    });
    expect(ambientLayers(result)).toBe(1);
  });
});

describe("P4 confidence chips", () => {
  it("named chips fade in and stay optional", async () => {
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<ConfidenceChips value={null} onChange={() => undefined} />);
    expect(screen.getByTestId("confidence-chips")).toBeOnTheScreen();
    expect(screen.getByText("Chutei")).toBeOnTheScreen();
    expect(screen.getByText("Tenho certeza")).toBeOnTheScreen();
    expect(timingDurations(timing)).toContain(180);
  });

  it("iconOnly fades in too (same entrance, icon buttons)", async () => {
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<ConfidenceChips value={null} onChange={() => undefined} iconOnly />);
    expect(screen.getByTestId("confidence-chips")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /Chutei/ })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /Tenho certeza/ })).toBeOnTheScreen();
    expect(timingDurations(timing)).toContain(180);
  });
});

describe("P4 Responder (AnswerPill)", () => {
  it("Material responder scale comes from the theme press scale (0.99)", async () => {
    useUiStore.getState().setThemeId("material-dark");
    const interpolate = jest.spyOn(Animated.Value.prototype, "interpolate");
    await renderWithProviders(
      <ThemeProvider>
        <AnswerPill label="Responder" onPress={() => undefined} />
      </ThemeProvider>,
    );
    const targets = interpolate.mock.calls
      .map((call) => (call[0] as unknown as { outputRange: readonly number[] }).outputRange)
      .filter((range) => range[0] === 1)
      .map((range) => range[1] as number);
    // Responder rank scales the theme deviation:
    // 1 - (1 - 0.99) * 0.55 = 0.9945, never the fixed pill 0.967.
    expect(targets.some((target) => Math.abs(target - 0.9945) < 1e-9)).toBe(true);
    expect(targets.some((target) => Math.abs(target - 0.967) < 1e-9)).toBe(false);
    expect(screen.getByTestId("answer-pill")).toBeOnTheScreen();
  });
});

describe("P4 DrawnCheck", () => {
  it("theme change recolors without replaying the draw", async () => {
    const timing = jest.spyOn(Animated, "timing");
    const check = (
      <ThemeProvider>
        <DrawnCheck color="#22c55e" signalKey="q1" />
      </ThemeProvider>
    );
    const { rerenderWithProviders: rerender } = await renderWithProviders(check);
    const draws = timing.mock.calls.length;
    expect(draws).toBeGreaterThan(0);

    timing.mockClear();
    await act(async () => {
      useUiStore.getState().setThemeId("material-dark");
    });
    await rerender(check);
    // No new draw timings for the same signalKey.
    expect(timing).not.toHaveBeenCalled();
  });
});

describe("P4 question swap", () => {
  it("next question is tappable at once and the exiting overlay clears", async () => {
    const swap = (swapKey: string, label: string) => (
      <QuestionSwap
        swapKey={swapKey}
        items={[<Text key="stem">{label}</Text>, <Text key="options">{`${label} opções`}</Text>]}
      />
    );
    const { rerenderWithProviders: rerender } = await renderWithProviders(swap("q1", "Questão 1"));
    expect(screen.getByText("Questão 1")).toBeOnTheScreen();

    await rerender(swap("q2", "Questão 2"));
    expect(screen.getByText("Questão 2")).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.getByText("Questão 2")).toBeOnTheScreen();
    expect(screen.queryByText("Questão 1")).toBeNull();
  });
});
