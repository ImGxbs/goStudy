/** E4 Primeira vitória + Pilot P4: first-win alternatives get
 * main practice's flat answer-rank press + selection haptic
 * (minimal route, geometry unchanged) with NO selection pop
 * spring, reduced motion fades with no sink, low-end keeps
 * the same flat press, the post-attempt feedback settles
 * calmly (banner fade/seal, no correct/pop bounce), and the
 * answer/explanation stay hidden until the attempt is
 * confirmed in the real session preview. */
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
    // Pilot P4: no third (pop) transform — press scale + depth only.
    transformCount: flat.transform.length,
  };
}

/** usePressMotion builds scale/translateY/opacity interpolations
 * per option; the scale target is the outputRange starting at 1
 * that is not the opacity fade ([1, 0.97] at answer rank, P1). */
function pressScaleTargets(interpolate: jest.SpyInstance): number[] {
  return interpolate.mock.calls
    .map((call) => (call[0] as { outputRange: number[] }).outputRange)
    .filter((range) => range[0] === 1 && range[1] !== 0.97)
    .map((range) => range[1] as number);
}

function opacityFadeTargets(interpolate: jest.SpyInstance): number[] {
  return interpolate.mock.calls
    .map((call) => (call[0] as { outputRange: number[] }).outputRange)
    .filter((range) => range[0] === 1 && range[1] === 0.97)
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

describe("FirstWinOption flat answer press, no pop (E4/P4)", () => {
  it("answer-rank press sinks to 0.982 flat (<200ms, no bounce), selection does not pop, geometry unchanged", async () => {
    const interpolate = jest.spyOn(Animated.Value.prototype, "interpolate");
    const spring = jest.spyOn(Animated, "spring");
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<OptionHarness />);
    const option = screen.getByTestId("first-win-option-1");

    // At rest: approved 56dp geometry, no scale/opacity offset.
    expect(surface("first-win-option-1").minHeight).toBe(56);
    expect(surface("first-win-option-1").pressScale).toBe(1);
    expect(surface("first-win-option-1").transformCount).toBe(2);
    expect(surface("first-win-option-1").opacity).toBe(1);
    // Press wiring: Pilot P1 answer rank — pill deviation 0.06
    // at 30% = 0.982 target (same as OptionRow).
    expect(pressScaleTargets(interpolate)).toContain(0.982);
    // Pre-attempt: nothing in the spoken label marks correctness.
    expect(option).not.toHaveAccessibleName(/correta|certa|errada/i);

    timing.mockClear();
    await fireEvent(option, "pressIn");
    expect(selectionHaptic).toHaveBeenCalled();
    // Answer rank press-in: 70ms timing.
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 1, duration: 70, useNativeDriver: true }),
    );

    // Release is flat 110ms timing — no spring bounce on press
    // (70 + 110 = 180ms < 200ms).
    timing.mockClear();
    spring.mockClear();
    await fireEvent(option, "pressOut");
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 0, duration: 110, useNativeDriver: true }),
    );
    expect(spring).not.toHaveBeenCalled();
    spring.mockClear();
    await fireEvent.press(option);
    expect(screen.getByTestId("first-win-option-1")).toBeChecked();
    // Pilot P4: selection is border/background + radio state —
    // no pop spring anywhere in the answer session.
    expect(spring).not.toHaveBeenCalled();
  });

  it("reduced motion: fade only, no sink, selection still announced", async () => {
    useUiStore.getState().setReduceMotion(true);
    const interpolate = jest.spyOn(Animated.Value.prototype, "interpolate");
    const spring = jest.spyOn(Animated, "spring");
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<OptionHarness />);
    const option = screen.getByTestId("first-win-option-0");

    // No sink (scale target 1); the opacity fade stays.
    expect(pressScaleTargets(interpolate)).not.toContain(0.982);
    expect(pressScaleTargets(interpolate)).toContain(1);
    expect(opacityFadeTargets(interpolate).length).toBeGreaterThan(0);

    timing.mockClear();
    await fireEvent(option, "pressIn");
    // Reduced press collapses to the <=80ms fade (70ms answer in).
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 1, duration: 70, useNativeDriver: true }),
    );

    await fireEvent(option, "pressOut");
    spring.mockClear();
    await fireEvent.press(option);
    expect(screen.getByTestId("first-win-option-0")).toBeChecked();
    expect(spring).not.toHaveBeenCalled();
  });

  it("low-end (not reduced): flat press stays with timing return", async () => {
    useUiStore.getState().setLowEndMode("on");
    const interpolate = jest.spyOn(Animated.Value.prototype, "interpolate");
    const spring = jest.spyOn(Animated, "spring");
    const timing = jest.spyOn(Animated, "timing");
    await renderWithProviders(<OptionHarness />);
    const option = screen.getByTestId("first-win-option-0");

    // Weak phone is not reduced: the answer-rank sink remains.
    expect(pressScaleTargets(interpolate)).toContain(0.982);

    timing.mockClear();
    await fireEvent(option, "pressIn");
    expect(selectionHaptic).toHaveBeenCalled();
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 1, duration: 70, useNativeDriver: true }),
    );

    // Return is the flat answer timing, not the spring.
    spring.mockClear();
    timing.mockClear();
    await fireEvent(option, "pressOut");
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 0, duration: 110, useNativeDriver: true }),
    );
    expect(spring).not.toHaveBeenCalled();

    await fireEvent.press(option);
    expect(screen.getByTestId("first-win-option-0")).toBeChecked();
    // No selection spring on low-end either.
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
    expect(surface("first-win-option-0").transformCount).toBe(2);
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

    // Selecting (flat press/haptic, no pop) is not an attempt.
    await user.press(correct);
    expect(selectionHaptic).toHaveBeenCalled();
    expect(correct).toBeChecked();
    expect(screen.queryByText(explanationProbe)).not.toBeOnTheScreen();
    expect(screen.queryByText("Isso aí!")).not.toBeOnTheScreen();

    const spring = jest.spyOn(Animated, "spring");
    await user.press(screen.getByText("Responder"));
    expect(await screen.findByText("Isso aí!")).toBeOnTheScreen();
    expect(screen.getByText(explanationProbe)).toBeOnTheScreen();
    // Pilot P4: correct feedback is the calm banner fade — no
    // "correct" spring bounce (scale spring to 1). The footer
    // Responder's own press-release spring (to 0) is not feedback.
    expect(
      spring.mock.calls.filter((call) => (call[1] as { toValue?: number }).toValue === 1),
    ).toHaveLength(0);
  });

  it("wrong feedback settles calmly (amber seal fade), no pop bounce", async () => {
    const pack = packForTrack("enem");
    if (!pack) throw new Error("enem starter pack missing");
    const question = pack.questions[0];
    if (!question) throw new Error("starter question missing");
    const wrongIndex = question.correctIndex === 0 ? 1 : 0;

    const user = userEvent.setup();
    await renderWithProviders(<FirstWinSession preview />);
    await user.press(await screen.findByText("Aquecer com 3 questões"));
    await user.press(await screen.findByTestId(`first-win-option-${wrongIndex}`));
    expect(screen.queryByText("Quase — olha o porquê")).not.toBeOnTheScreen();

    const spring = jest.spyOn(Animated, "spring");
    await user.press(screen.getByText("Responder"));
    expect(await screen.findByText("Quase — olha o porquê")).toBeOnTheScreen();
    // Pilot P4: wrong is banner-wrong (opacity settle + seal),
    // never the old "pop" spring (scale spring to 1).
    expect(
      spring.mock.calls.filter((call) => (call[1] as { toValue?: number }).toValue === 1),
    ).toHaveLength(0);
  });
});
