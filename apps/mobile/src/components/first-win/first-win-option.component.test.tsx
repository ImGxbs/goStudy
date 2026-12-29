/** E4 Primeira vitória: first-win alternatives get main
 * practice's press pill + selection pop + selection haptic
 * (minimal route, geometry unchanged), reduced motion fades
 * with no pop, low-end keeps the press and drops the pop
 * (separate paths), and the answer/explanation stay hidden
 * until the attempt is confirmed in the real session preview. */
import { fireEvent, screen, userEvent } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { packForTrack } from "../../first-win/first-win-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { FirstWinOption } from "./first-win-option";
import { FirstWinSession } from "./first-win-session";

jest.useFakeTimers();

// Primeira vitória B: the CTA/Responder live in the fixed bar
// (focus-owned chrome, pathname-scoped), so the session must
// render under its real pathname for the bar to appear.
jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/first-win",
    useRouter: () => ({
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: jest.fn(() => false),
    }),
    useLocalSearchParams: () => ({}),
    Link: () => null,
  };
});

// Session preview loads onboarding + starter pack only; the
// service layer (DB/notifications) is out of scope here.
jest.mock("../../first-win/first-win-service", () => ({
  activateFirstWinReminder: jest.fn(async () => "denied"),
  chooseFirstWinIntention: jest.fn(async () => null),
  ensureFirstWinSeeded: jest.fn(async () => null),
  loadFirstWinQuestions: jest.fn(async () => []),
  reminderPlanFor: jest.fn(() => null),
  todayKey: jest.fn(() => "2026-12-28"),
  updateFirstWin: jest.fn(async () => null),
}));
jest.mock("../../refinement/refinement2c-service", () => ({
  loadOnboardingState: jest.fn(async () => null),
}));
jest.mock("../../services/learning-service", () => ({
  solveQuestion: jest.fn(async () => ({ isCorrect: true })),
}));
jest.mock("../retention/retention-cards", () => ({
  PLAN_KEYS: {
    "after-lunch": "retention.plan-after-lunch",
    "after-school-work": "retention.plan-after-school-work",
    "after-dinner": "retention.plan-after-dinner",
  },
}));

const selectionHaptic = Haptics.selectionAsync as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  useUiStore.setState({ questionChrome: null });
  const store = useUiStore.getState();
  store.setReduceMotion(false);
  store.setLowEndMode("auto");
  store.setDeviceWeak(null);
  store.setHapticsEnabled(true);
});

afterEach(() => {
  jest.restoreAllMocks();
  const store = useUiStore.getState();
  store.setReduceMotion(false);
  store.setLowEndMode("auto");
  store.setDeviceWeak(null);
});

/** Flattened surface style at rest (host props resolve the
 * animated transform/opacity to their resting numbers; live
 * native-driver values are asserted via the Animated spies). */
function surface(testID: string) {
  const flat = StyleSheet.flatten(screen.getByTestId(`${testID}-surface`).props.style) as {
    minHeight?: number;
    opacity: number;
    transform: { scale?: number; translateY?: number }[];
  };
  return {
    minHeight: flat.minHeight,
    opacity: flat.opacity,
    pressScale: flat.transform[0]?.scale ?? Number.NaN,
    popScale: flat.transform[2]?.scale ?? Number.NaN,
  };
}

/** usePressMotion builds scale/translateY/opacity interpolations
 * per option; the scale target is the outputRange starting at 1
 * that is not the opacity fade ([1, 0.92]). */
function pressScaleTargets(interpolate: jest.SpyInstance): number[] {
  return interpolate.mock.calls
    .map((call) => (call[0] as { outputRange: number[] }).outputRange)
    .filter((range) => range[0] === 1 && range[1] !== 0.92)
    .map((range) => range[1] as number);
}

function opacityFadeTargets(interpolate: jest.SpyInstance): number[] {
  return interpolate.mock.calls
    .map((call) => (call[0] as { outputRange: number[] }).outputRange)
    .filter((range) => range[0] === 1 && range[1] === 0.92)
    .map((range) => range[1] as number);
}

function OptionHarness() {
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <View accessibilityRole="radiogroup">
      {["14", "11"].map((label, index) => (
        <FirstWinOption
          key={label}
          testID={`first-win-option-${index}`}
          label={label}
          letter={String.fromCharCode(65 + index)}
          selected={selected === index}
          showCorrect={false}
          showWrong={false}
          disabled={false}
          onPress={() => setSelected(index)}
          accessibilityLabel={`${String.fromCharCode(65 + index)}) ${label}. alternativa ${index + 1} de 2`}
        />
      ))}
    </View>
  );
}

describe("FirstWinOption press + selection pop (E4)", () => {
  it("press pill sinks to 0.94 with selection haptic, selection pops, geometry unchanged", async () => {
    const interpolate = jest.spyOn(Animated.Value.prototype, "interpolate");
    const spring = jest.spyOn(Animated, "spring");
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<OptionHarness />);
    const option = screen.getByTestId("first-win-option-1");

    // At rest: approved 56dp geometry, no scale/opacity offset.
    expect(surface("first-win-option-1").minHeight).toBe(56);
    expect(surface("first-win-option-1").pressScale).toBe(1);
    expect(surface("first-win-option-1").popScale).toBe(1);
    expect(surface("first-win-option-1").opacity).toBe(1);
    // Press wiring: pill target 0.94 (same as OptionRow).
    expect(pressScaleTargets(interpolate)).toContain(0.94);
    // Pre-attempt: nothing in the spoken label marks correctness.
    expect(option).not.toHaveAccessibleName(/correta|certa|errada/i);

    timing.mockClear();
    await fireEvent(option, "pressIn");
    expect(selectionHaptic).toHaveBeenCalled();
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 1, duration: 100, useNativeDriver: true }),
    );

    await fireEvent(option, "pressOut");
    spring.mockClear();
    await fireEvent.press(option);
    expect(screen.getByTestId("first-win-option-1")).toBeChecked();
    // Selection pop: spring back to 1 from the +2% deviation.
    expect(spring).toHaveBeenCalledTimes(1);
    expect(spring).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 1, useNativeDriver: true }),
    );
  });

  it("reduced motion: fade only, no sink, no pop, selection still announced", async () => {
    useUiStore.getState().setReduceMotion(true);
    const interpolate = jest.spyOn(Animated.Value.prototype, "interpolate");
    const spring = jest.spyOn(Animated, "spring");
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<OptionHarness />);
    const option = screen.getByTestId("first-win-option-0");

    // No sink (scale target 1); the opacity fade stays.
    expect(pressScaleTargets(interpolate)).not.toContain(0.94);
    expect(pressScaleTargets(interpolate)).toContain(1);
    expect(opacityFadeTargets(interpolate).length).toBeGreaterThan(0);

    timing.mockClear();
    await fireEvent(option, "pressIn");
    // Reduced press collapses to the <=80ms fade.
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 1, duration: 80, useNativeDriver: true }),
    );

    await fireEvent(option, "pressOut");
    spring.mockClear();
    await fireEvent.press(option);
    expect(screen.getByTestId("first-win-option-0")).toBeChecked();
    expect(spring).not.toHaveBeenCalled();
  });

  it("low-end (not reduced): press stays with timing return, pop drops", async () => {
    useUiStore.getState().setLowEndMode("on");
    const interpolate = jest.spyOn(Animated.Value.prototype, "interpolate");
    const spring = jest.spyOn(Animated, "spring");
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<OptionHarness />);
    const option = screen.getByTestId("first-win-option-0");

    // Weak phone is not reduced: the pill sink remains.
    expect(pressScaleTargets(interpolate)).toContain(0.94);

    timing.mockClear();
    await fireEvent(option, "pressIn");
    expect(selectionHaptic).toHaveBeenCalled();
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 1, duration: 100, useNativeDriver: true }),
    );

    // Return is the short timing, not the spring.
    spring.mockClear();
    timing.mockClear();
    await fireEvent(option, "pressOut");
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 0, duration: 100, useNativeDriver: true }),
    );
    expect(spring).not.toHaveBeenCalled();

    await fireEvent.press(option);
    expect(screen.getByTestId("first-win-option-0")).toBeChecked();
    // No selection pop spring on low-end.
    expect(spring).not.toHaveBeenCalled();
  });

  it("disabled post-attempt: no press handlers, no haptic, no re-selection", async () => {
    const onPress = jest.fn();
    await renderWithProviders(
      <FirstWinOption
        testID="first-win-option-0"
        label="11"
        letter="B"
        selected
        showCorrect
        showWrong={false}
        disabled
        onPress={onPress}
        accessibilityLabel="B) 11. alternativa 2 de 4"
      />,
    );
    const user = userEvent.setup();
    await user.press(screen.getByTestId("first-win-option-0"));
    expect(onPress).not.toHaveBeenCalled();
    expect(selectionHaptic).not.toHaveBeenCalled();
    expect(surface("first-win-option-0").popScale).toBe(1);
  });
});

describe("FirstWinSession answer hidden before attempt (E4)", () => {
  it("selecting reveals nothing; explanation appears only after Responder", async () => {
    const pack = packForTrack("enem");
    if (!pack) throw new Error("enem starter pack missing");
    const question = pack.questions[0];
    if (!question) throw new Error("starter question missing");
    const explanationProbe = /A multiplicação vem primeiro/;

    const user = userEvent.setup();
    await renderWithProviders(<FirstWinSession preview />);
    await user.press(await screen.findByText("Aquecer com 3 questões"));

    const correct = await screen.findByTestId(`first-win-option-${question.correctIndex}`);
    expect(screen.queryByText(explanationProbe)).not.toBeOnTheScreen();
    expect(screen.queryByText("Isso aí!")).not.toBeOnTheScreen();
    expect(screen.queryByText("Quase — olha o porquê")).not.toBeOnTheScreen();

    // Selecting (with press/haptic/pop now) is not an attempt.
    await user.press(correct);
    expect(selectionHaptic).toHaveBeenCalled();
    expect(correct).toBeChecked();
    expect(screen.queryByText(explanationProbe)).not.toBeOnTheScreen();
    expect(screen.queryByText("Isso aí!")).not.toBeOnTheScreen();

    await user.press(screen.getByText("Responder"));
    expect(await screen.findByText("Isso aí!")).toBeOnTheScreen();
    expect(screen.getByText(explanationProbe)).toBeOnTheScreen();
  });
});
