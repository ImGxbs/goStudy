/** Sessões C: constancy heatmap, selected day, drawers, bar. */
import { act, screen, userEvent } from "@testing-library/react-native";
import { Alert } from "react-native";

import type { StudySession, Subject, TimerState, Topic } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { SessionsSection, type SessionsSectionProps } from "./sessions-section";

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

// 2026-12-29 12:00 in America/Sao_Paulo (Tuesday).
const NOW = Date.parse("2026-12-29T15:00:00.000Z");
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

function session(
  id: string,
  subjectId: string | null,
  topicId: string | null,
  startedAt: string,
  minutes: number,
  patch: Partial<StudySession> = {},
): StudySession {
  return {
    ...base,
    id,
    subjectId,
    topicId,
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
    durationSeconds: minutes * 60,
    kind: "pomodoro",
    notes: null,
    ...patch,
  } as StudySession;
}

function timer(patch: Partial<TimerState> = {}): TimerState {
  return {
    mode: "pomodoro",
    phase: "focus",
    status: "idle",
    subjectId: "s1",
    topicId: "t1",
    config: { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 4 },
    cycle: 1,
    completedFocusCycles: 0,
    sessionStartedAtMs: null,
    phaseStartedAtMs: null,
    phaseAccumulatedMs: 0,
    segmentStartedAtMs: null,
    ...patch,
  };
}

const TODAY_MATH = session("a", "s1", "t1", "2026-12-29T12:10:00.000Z", 25, {
  notes: "revisar exercícios",
});
const TODAY_PORT = session("b", "s2", "t2", "2026-12-29T11:02:00.000Z", 22, { kind: "free" });
const YESTERDAY = session("c", "s3", null, "2026-12-28T22:40:00.000Z", 55);
const OLD = session("old", "s1", null, "2026-10-05T12:00:00.000Z", 30, { kind: "manual" });

function props(patch: Partial<SessionsSectionProps> = {}): SessionsSectionProps {
  return {
    sessions: [TODAY_MATH, TODAY_PORT, YESTERDAY, OLD],
    subjects: [subject("s1", "Matemática"), subject("s2", "Português"), subject("s3", "Biologia")],
    topics: [
      { ...base, id: "t1", subjectId: "s1", name: "Funções" } as Topic,
      { ...base, id: "t2", subjectId: "s2", name: "Interpretação" } as Topic,
    ],
    weekPlan: [
      { subjectId: "s1", plannedMinutes: 100, plannedBlocks: 2, studiedMinutes: 25, sessions: 1 },
      { subjectId: "s3", plannedMinutes: 40, plannedBlocks: 1, studiedMinutes: 55, sessions: 1 },
    ],
    timer: timer(),
    timeZone: "America/Sao_Paulo",
    nowMs: NOW,
    busy: false,
    feedback: { message: null, error: null },
    onSaveManual: jest.fn(async () => true),
    onCorrect: jest.fn(async () => true),
    onDelete: jest.fn(async () => undefined),
    onStudyAgain: jest.fn(),
    onOpenTimer: jest.fn(),
    onStartFirstFocus: jest.fn(),
    ...patch,
  };
}

describe("SessionsSection (C)", () => {
  beforeEach(() => {
    useUiStore.setState({ questionChrome: null });
    jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it("history: heatmap hero, today selected, tiles, bar Manual + Nova sessão", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<SessionsSection {...p} />);

    expect(screen.getByText("seus dias de estudo, num olhar")).toBeTruthy();
    expect(screen.getByText("ÚLTIMAS 5 SEMANAS · 2 DIAS · 1h42")).toBeTruthy();
    expect(screen.getByText("mais intenso = mais minutos · toque num dia")).toBeTruthy();
    expect(screen.getByText("Hoje · 47 min · 2 sessões")).toBeTruthy();
    expect(screen.getByText("Matemática · Funções")).toBeTruthy();
    expect(screen.getByText("09:10 · Pomodoro")).toBeTruthy();
    expect(screen.getByText("revisar exercícios")).toBeTruthy();
    expect(screen.getByText("Português · Interpretação")).toBeTruthy();
    expect(screen.getByText("08:02 · Timer livre")).toBeTruthy();
    expect(screen.getByText("Semana: 1h42")).toBeTruthy();
    expect(screen.getByText("3 sessões · 2 dias")).toBeTruthy();
    expect(screen.getByText("Por matéria")).toBeTruthy();
    expect(screen.getByText("1 sessão antes destas 5 semanas")).toBeTruthy();

    // Every day is announced in text; future days are disabled.
    expect(
      screen.getByLabelText(/terça-feira, 29 de dezembro, hoje: 47 min, 2 sessões/),
    ).toBeTruthy();
    expect(screen.getByLabelText(/segunda-feira, 28 de dezembro: 55 min, 1 sessão/)).toBeTruthy();
    expect(screen.getByTestId("sessions-day-2026-12-30").props.accessibilityState.disabled).toBe(
      true,
    );
    expect(screen.getByTestId("sessions-day-2026-12-29").props.accessibilityState.selected).toBe(
      true,
    );

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/progress");
    expect(chrome?.footer?.summaryTitle).toBe("Hoje: 47 min");
    expect(chrome?.footer?.summarySubtitle).toBe("constância sem culpa");
    expect(chrome?.footer?.actionLabel).toBe("Nova sessão");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("+ Manual");
    chrome?.footer?.onPress();
    expect(p.onOpenTimer).toHaveBeenCalled();

    // Tapping a day swaps the detail below, without leaving.
    await user.press(screen.getByTestId("sessions-day-2026-12-28"));
    expect(screen.getByText("Ontem · 55 min · 1 sessão")).toBeTruthy();
    expect(screen.getByText("Biologia")).toBeTruthy();
    expect(screen.queryByText("Matemática · Funções")).toBeNull();

    // An empty past day is honest, without guilt.
    await user.press(screen.getByTestId("sessions-day-2026-12-27"));
    expect(
      screen.getByText("Nenhuma sessão neste dia. Sem culpa: o calendário guarda o que houve."),
    ).toBeTruthy();
  });

  it("detail drawer: estudar de novo, corrigir, excluir com confirmação", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<SessionsSection {...p} />);

    await user.press(screen.getByTestId("sessions-row-a"));
    expect(await screen.findByText("Estudar de novo")).toBeTruthy();
    expect(screen.getByText(/25 min de foco · matéria e tópico já preparados/)).toBeTruthy();
    await user.press(screen.getByTestId("sessions-detail-again"));
    expect(p.onStudyAgain).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));

    await user.press(screen.getByTestId("sessions-row-a"));
    await user.press(await screen.findByTestId("sessions-detail-edit"));
    expect(await screen.findByText("Corrigir sessão")).toBeTruthy();
    await user.press(screen.getByText("50 min"));
    await user.press(screen.getByTestId("sessions-form-save"));
    expect(p.onCorrect).toHaveBeenCalledWith("a", {
      subjectId: "s1",
      topicId: "t1",
      startedAt: "2026-12-29T12:10:00.000Z",
      durationMinutes: 50,
      notes: "revisar exercícios",
    });

    await user.press(screen.getByTestId("sessions-row-a"));
    await user.press(await screen.findByTestId("sessions-detail-delete"));
    expect(Alert.alert).toHaveBeenCalledWith(
      "Excluir esta sessão?",
      expect.any(String),
      expect.any(Array),
    );
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as {
      text: string;
      onPress?: () => void;
    }[];
    await act(async () => buttons.find((button) => button.text === "Excluir")?.onPress?.());
    expect(p.onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("manual drawer: today/now pre-filled, subject + topic selectable", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<SessionsSection {...p} />);

    const chrome = useUiStore.getState().questionChrome;
    await act(async () => chrome?.footer?.secondary?.onPress());
    expect(await screen.findByText("Registrar sessão manual")).toBeTruthy();
    expect(screen.getByText(/dia e horário já vêm preenchidos/)).toBeTruthy();

    await user.press(screen.getByTestId("sessions-form-subject"));
    await user.press(await screen.findByTestId("sessions-form-subject-s1"));
    await user.press(screen.getByText("Mais opções"));
    await user.press(screen.getByTestId("sessions-form-topic"));
    await user.press(await screen.findByTestId("sessions-form-topic-t1"));
    // Start pre-filled as now − 25 min (11:35 in São Paulo).
    expect(screen.getByText("11:35")).toBeTruthy();

    await user.press(screen.getByTestId("sessions-form-save"));
    expect(p.onSaveManual).toHaveBeenCalledWith({
      subjectId: "s1",
      topicId: "t1",
      startedAt: "2026-12-29T14:35:00.000Z",
      durationMinutes: 25,
      notes: null,
    });
  });

  it("manual drawer: a future start is refused inside the drawer", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<SessionsSection {...p} />);

    await act(async () => useUiStore.getState().questionChrome?.footer?.secondary?.onPress());
    expect(await screen.findByText("Registrar sessão manual")).toBeTruthy();
    await user.press(screen.getByText("Mais opções"));
    // 11:35 + 45 min = 12:20, after now (12:00).
    await user.press(screen.getByTestId("sessions-form-time-plus"));
    await user.press(screen.getByTestId("sessions-form-time-plus"));
    await user.press(screen.getByTestId("sessions-form-time-plus"));
    await user.press(screen.getByTestId("sessions-form-save"));
    expect(
      await screen.findByText("Esse horário ainda não chegou — confira o dia e o início."),
    ).toBeTruthy();
    expect(p.onSaveManual).not.toHaveBeenCalled();
  });

  it("week and by-subject drawers; older history stays reachable", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<SessionsSection {...p} />);

    await user.press(screen.getByTestId("sessions-by-subject-tile"));
    expect(await screen.findByText("Por matéria · esta semana")).toBeTruthy();
    expect(screen.getByText("estudado 25 min · 1 sessão · planejado 1h40")).toBeTruthy();
    expect(screen.getByText("estudado 55 min · 1 sessão · planejado 40 min")).toBeTruthy();
    expect(screen.getByText("estudado 22 min · 1 sessão · sem plano na Agenda")).toBeTruthy();
    await user.press(screen.getByLabelText("Fechar"));

    await user.press(screen.getByTestId("sessions-week-tile"));
    expect(await screen.findByText("Sua semana")).toBeTruthy();
    await user.press(screen.getByTestId("sessions-week-day-2026-12-28"));
    expect(screen.getByText("Ontem · 55 min · 1 sessão")).toBeTruthy();

    await user.press(screen.getByTestId("sessions-older"));
    expect(await screen.findByText("Sessões anteriores")).toBeTruthy();
    await user.press(screen.getByTestId("sessions-row-old"));
    expect(await screen.findByText("Estudar de novo")).toBeTruthy();
  });

  it("first time: honest empty grid, presets select, bar starts the focus", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ sessions: [], weekPlan: [] });
    await renderWithProviders(<SessionsSection {...p} />);

    expect(screen.getByText("marque hoje no seu calendário")).toBeTruthy();
    expect(screen.getByText("ÚLTIMAS 5 SEMANAS")).toBeTruthy();
    expect(screen.getByText("o contorno é hoje — um foco já pinta o dia")).toBeTruthy();
    expect(screen.getByText("Estudar Matemática")).toBeTruthy();
    expect(screen.getByText("Já estudou fora do app?")).toBeTruthy();
    expect(
      screen.getByText("Ao encerrar o foco, a sessão aparece aqui — sem digitar nada."),
    ).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Nenhuma sessão ainda");
    expect(chrome?.footer?.summarySubtitle).toBe("sem culpa: hoje é o dia 1");
    expect(chrome?.footer?.actionLabel).toBe("Iniciar foco");
    expect(chrome?.footer?.secondary).toBeUndefined();

    await user.press(screen.getByTestId("sessions-preset-50"));
    expect(p.onStartFirstFocus).not.toHaveBeenCalled();
    useUiStore.getState().questionChrome?.footer?.onPress();
    expect(p.onStartFirstFocus).toHaveBeenCalledWith("s1", 50);
  });

  it("running focus: bar becomes voltar ao Timer, never a second start", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const elapsed = 378_000; // 18:42 left of 25:00
    const p = props({
      timer: timer({
        status: "running",
        cycle: 2,
        sessionStartedAtMs: NOW - elapsed,
        phaseStartedAtMs: NOW - elapsed,
        segmentStartedAtMs: NOW - elapsed,
      }),
    });
    await renderWithProviders(<SessionsSection {...p} />);

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Foco em andamento · 18:42");
    expect(chrome?.footer?.actionLabel).toBe("Voltar ao Timer");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("+ Manual");
    chrome?.footer?.onPress();
    expect(p.onOpenTimer).toHaveBeenCalled();

    await user.press(screen.getByTestId("sessions-row-a"));
    expect(await screen.findByTestId("sessions-detail-again")).toBeTruthy();
    expect(screen.queryByText("Estudar de novo")).toBeNull();
  });
});
