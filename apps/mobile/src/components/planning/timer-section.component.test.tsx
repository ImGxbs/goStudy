/** Timer C+: fused hero, Seu dia, presets select / bar starts,
 * locked subject, drawer steppers, finish/restart warnings. */
import { screen, userEvent } from "@testing-library/react-native";
import { Alert } from "react-native";

import type {
  Goal,
  GoalProgress,
  StudySession,
  Subject,
  TimerState,
  Topic,
} from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { TimerSection, type TimerSectionProps } from "./timer-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/progress",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.useFakeTimers();

// 2026-12-29 12:00 in America/Sao_Paulo.
const NOW = Date.parse("2026-12-29T15:00:00.000Z");
const CONFIG = {
  focusMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
};
const base = {
  profileId: "p1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function subject(id: string, name: string): Subject {
  return {
    ...base,
    id,
    categoryId: null,
    name,
    colorToken: null,
    icon: null,
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
  } as Subject;
}

function timer(patch: Partial<TimerState> = {}): TimerState {
  return {
    mode: "pomodoro",
    phase: "focus",
    status: "idle",
    subjectId: "s1",
    topicId: "t1",
    config: { ...CONFIG },
    cycle: 1,
    completedFocusCycles: 0,
    sessionStartedAtMs: null,
    phaseStartedAtMs: null,
    phaseAccumulatedMs: 0,
    segmentStartedAtMs: null,
    ...patch,
  };
}

function runningFocus(): TimerState {
  const elapsed = 378_000; // 18:42 left of 25:00
  return timer({
    status: "running",
    cycle: 2,
    completedFocusCycles: 1,
    sessionStartedAtMs: NOW - elapsed - 30 * 60_000,
    phaseStartedAtMs: NOW - elapsed,
    segmentStartedAtMs: NOW - elapsed,
  });
}

function session(id: string, subjectId: string, startedAt: string, minutes: number): StudySession {
  return {
    ...base,
    id,
    subjectId,
    topicId: null,
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
    durationSeconds: minutes * 60,
    kind: "pomodoro",
    notes: null,
  } as StudySession;
}

function goalProgress(minutes: number): GoalProgress {
  return {
    window: {
      start: new Date("2026-12-29T03:00:00.000Z"),
      end: new Date("2026-12-30T03:00:00.000Z"),
      startKey: "2026-12-29",
      endKeyExclusive: "2026-12-30",
    },
    minutes,
    sessions: 2,
    questions: 0,
    minutesRatio: Math.min(1, minutes / 60),
    sessionsRatio: null,
    questionsRatio: null,
    met: minutes >= 60,
    ended: false,
    notStarted: false,
  };
}

function props(patch: Partial<TimerSectionProps> = {}): TimerSectionProps {
  const dailyGoal = {
    ...base,
    id: "g1",
    kind: "daily",
    targetMinutes: 60,
    targetSessions: null,
    targetQuestions: null,
    subjectId: null,
    startsOn: "2026-12-01",
    endsOn: null,
  } as Goal;
  return {
    timer: runningFocus(),
    savedConfig: { ...CONFIG },
    subjects: [subject("s1", "Matemática"), subject("s2", "Português")],
    topics: [{ ...base, id: "t1", subjectId: "s1", name: "Funções" } as Topic],
    sessions: [
      session("a", "s2", "2026-12-29T11:02:00.000Z", 22),
      session("b", "s1", "2026-12-29T12:10:00.000Z", 25),
    ],
    goals: [dailyGoal],
    goalProgress: { g1: goalProgress(47) },
    todayMinutes: 47,
    weekMinutes: 47,
    timeZone: "America/Sao_Paulo",
    nowMs: NOW,
    permission: "granted",
    busy: false,
    feedback: { message: null, error: null },
    onSelectPreset: jest.fn(),
    onConfigureSubject: jest.fn(),
    onStart: jest.fn(),
    onPause: jest.fn(),
    onResume: jest.fn(),
    onFinish: jest.fn(),
    onReset: jest.fn(),
    onSaveConfig: jest.fn(),
    onFocusTotal: jest.fn(),
    onOpenSessions: jest.fn(),
    onOpenGoals: jest.fn(),
    onRequestPermission: jest.fn(),
    ...patch,
  };
}

describe("TimerSection (C+)", () => {
  beforeEach(() => {
    useUiStore.setState({ questionChrome: null });
    jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it("running: fused hero, Seu dia, locked subject, bar Pausar + Encerrar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<TimerSection {...p} />);

    expect(screen.getByText("faltam 13 min p/ fechar o dia · sem culpa")).toBeTruthy();
    expect(screen.getByText("Foco · ciclo 2/4")).toBeTruthy();
    expect(screen.getAllByText("18:42").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("restam de 25 min de foco")).toBeTruthy();
    expect(screen.getByText("depois, pausa de 5 min")).toBeTruthy();
    expect(screen.getByText("Matemática · Funções · travado")).toBeTruthy();
    expect(screen.getByTestId("timer-subject-chip").props.accessibilityState.disabled).toBe(true);

    expect(screen.getByText("Hoje até aqui · 47 min")).toBeTruthy();
    expect(screen.getByText(/08:02 Português 22 · 09:10 Matemática 25/)).toBeTruthy();
    expect(screen.getByText("Agora · Matemática, foco 2")).toBeTruthy();
    expect(screen.getByText("este foco fecha a meta do dia")).toBeTruthy();
    expect(screen.getByText("Depois · pausa de 5 min")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/progress");
    expect(chrome?.footer?.actionLabel).toBe("Pausar");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Encerrar");
    chrome?.footer?.onPress();
    expect(p.onPause).toHaveBeenCalled();
    chrome?.footer?.secondary?.onPress();
    expect(p.onFinish).toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();

    await user.press(screen.getByTestId("timer-focus-total"));
    expect(p.onFocusTotal).toHaveBeenCalled();
    await user.press(screen.getByText("ver sessões ›"));
    expect(p.onOpenSessions).toHaveBeenCalled();
  });

  it("adjust drawer: running warning, preset + stepper, save applies next focus", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<TimerSection {...p} />);

    await user.press(screen.getByTestId("timer-adjust"));
    expect((await screen.findAllByText("Ajustar tempos")).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/a fase atual não muda/)).toBeTruthy();
    expect(screen.getByText(/Matemática · Funções · travado até encerrar/)).toBeTruthy();
    expect(screen.getByText(/Avisos de fim de fase ligados/)).toBeTruthy();

    await user.press(screen.getByTestId("timer-drawer-preset-deep"));
    expect(screen.getByText("50 min")).toBeTruthy();
    await user.press(screen.getByTestId("timer-stepper-focusMinutes-plus"));
    expect(screen.getByText("55 min")).toBeTruthy();
    await user.press(screen.getByTestId("timer-save-times"));
    expect(p.onSaveConfig).toHaveBeenCalledWith(
      { focusMinutes: 55, breakMinutes: 10, longBreakMinutes: 20, cyclesBeforeLongBreak: 2 },
      "pomodoro",
    );
  });

  it("idle empty: presets only select, bar starts, no-goal line is honest", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({
      timer: timer({ topicId: null }),
      sessions: [],
      goals: [],
      goalProgress: {},
      todayMinutes: 0,
      weekMinutes: 0,
    });
    await renderWithProviders(<TimerSection {...p} />);

    expect(screen.getByText("seu dia começa quando você quiser")).toBeTruthy();
    expect(screen.getByText("Comece com 25")).toBeTruthy();
    expect(screen.getByText("Sem meta de minutos?")).toBeTruthy();
    expect(screen.getByText("Definir ›")).toBeTruthy();

    await user.press(screen.getByTestId("timer-preset-50"));
    expect(p.onSelectPreset).toHaveBeenCalledWith(50);
    expect(p.onStart).not.toHaveBeenCalled();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Iniciar foco");
    expect(chrome?.footer?.secondary).toBeUndefined();
    chrome?.footer?.onPress();
    expect(p.onStart).toHaveBeenCalled();

    await user.press(screen.getByText("Definir ›"));
    expect(p.onOpenGoals).toHaveBeenCalled();
  });

  it("subject drawer: topic visible and pickable, subject applies", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ timer: timer({ topicId: null }) });
    await renderWithProviders(<TimerSection {...p} />);

    await user.press(screen.getByTestId("timer-subject-chip"));
    expect(await screen.findByText("Matéria do foco")).toBeTruthy();
    expect(screen.getByText("Funções")).toBeTruthy();
    await user.press(screen.getByTestId("timer-topic-t1"));
    expect(p.onConfigureSubject).toHaveBeenCalledWith("s1", "t1");
  });

  it("meta-prepared focus explains its divergence, no preset pretends selected", async () => {
    const p = props({ timer: timer({ config: { ...CONFIG, focusMinutes: 12 } }) });
    await renderWithProviders(<TimerSection {...p} />);

    expect(screen.getByText("Comece com 12")).toBeTruthy();
    expect(screen.getByText("foco de 12 min da sua meta")).toBeTruthy();
    expect(screen.getByTestId("timer-preset-25").props.accessibilityState.checked).toBe(false);
  });

  it("break: hero cools, Agora is the pause, finishing warns nothing new registers", async () => {
    const p = props({
      timer: timer({
        status: "running",
        phase: "break",
        cycle: 2,
        completedFocusCycles: 2,
        sessionStartedAtMs: NOW - 30 * 60_000,
        phaseStartedAtMs: NOW - 60_000,
        segmentStartedAtMs: NOW - 60_000,
      }),
    });
    await renderWithProviders(<TimerSection {...p} />);

    expect(screen.getByText("Pausa · ciclo 2/4")).toBeTruthy();
    expect(screen.getAllByText("4:00").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Agora · Pausa · volta já")).toBeTruthy();
    expect(screen.getByText("Depois · foco de 25 min")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summarySubtitle).toBe("encerrar não registra nada novo");
    chrome?.footer?.secondary?.onPress();
    expect(p.onFinish).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Encerrar na pausa?",
      expect.stringContaining("Nada novo é registrado"),
      expect.anything(),
    );
  });

  it("paused under 60s: bar Continuar + Encerrar, finish and restart confirm", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({
      timer: timer({
        status: "paused",
        sessionStartedAtMs: NOW - 30_000,
        phaseStartedAtMs: NOW - 30_000,
        phaseAccumulatedMs: 30_000,
      }),
    });
    await renderWithProviders(<TimerSection {...p} />);

    expect(screen.getByText("Foco · ciclo 1/4 · pausado")).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Continuar");
    chrome?.footer?.secondary?.onPress();
    expect(p.onFinish).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Encerrar com menos de 1 min?",
      expect.anything(),
      expect.anything(),
    );

    await user.press(screen.getByText("Reiniciar"));
    expect(p.onReset).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Reiniciar o timer?",
      expect.anything(),
      expect.anything(),
    );
  });

  it("free counts up, no presets, bar finishes and records; goal closed is green ✓", async () => {
    const p = props({
      timer: timer({
        mode: "free",
        status: "running",
        sessionStartedAtMs: NOW - 754_000,
        phaseStartedAtMs: NOW - 754_000,
        segmentStartedAtMs: NOW - 754_000,
      }),
      goalProgress: { g1: goalProgress(75) },
      todayMinutes: 75,
      weekMinutes: 75,
    });
    await renderWithProviders(<TimerSection {...p} />);

    expect(screen.getByText("meta do dia fechada ✓ · sem culpa")).toBeTruthy();
    expect(screen.getByText("✓ meta do dia fechada")).toBeTruthy();
    expect(screen.getAllByText("12:34").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("contando pra cima · sem pressa")).toBeTruthy();
    expect(screen.queryByTestId("timer-preset-25")).toBeNull();
    expect(screen.getByText("Depois · você decide")).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Encerrar e registrar");
  });

  it("no daily goal running: subtitle is today/week, no invented fraction", async () => {
    const p = props({ goals: [], goalProgress: {}, weekMinutes: 190 });
    await renderWithProviders(<TimerSection {...p} />);
    expect(screen.getByText("47 min hoje · 190 na semana")).toBeTruthy();
    expect(screen.getByLabelText("Hoje: 47 minutos · 190 na semana")).toBeTruthy();
  });
});
