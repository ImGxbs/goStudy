/** Lembretes C: day line, queue, first time, denied, drawers, bar. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Task } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { RemindersSection, type RemindersSectionProps } from "./reminders-section";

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
// 2026-12-29 15:25 in America/Sao_Paulo (Tuesday), the sketch's day.
const NOW = Date.parse("2026-12-29T18:25:00.000Z");
jest.setSystemTime(NOW);

function task(): Task {
  return {
    id: "t1",
    profileId: "p1",
    title: "Revisar Funções",
    description: null,
    subjectId: null,
    topicId: null,
    status: "pending",
    priority: "normal",
    startsAt: "2026-12-29T22:00:00.000Z",
    endsAt: "2026-12-29T23:00:00.000Z",
    dueAt: null,
    reminderAt: "2026-12-29T21:45:00.000Z",
    completedAt: null,
    recurrence: null,
    seriesId: null,
    occurrenceKey: null,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "test",
  } as Task;
}

const SCHEDULED = [
  {
    identifier: "task-t1",
    title: "Lembrete de estudo",
    body: "Revisar Funções",
    fireAtMs: Date.parse("2026-12-29T21:45:00.000Z"),
  },
  {
    identifier: "retention-2026-12-30",
    title: "Um momento para você",
    body: "Quando quiser, sem pressa.",
    fireAtMs: Date.parse("2026-12-30T22:30:00.000Z"),
  },
  {
    identifier: "calendar-enem-2027",
    title: "Prazo chegando",
    body: "Inscrição do edital em 3 dias",
    fireAtMs: Date.parse("2027-01-02T12:00:00.000Z"),
  },
  {
    identifier: "task-t1@2027-01-04",
    title: "Lembrete de estudo",
    body: "Revisar Funções",
    fireAtMs: Date.parse("2027-01-04T21:45:00.000Z"),
  },
];

function props(patch: Partial<RemindersSectionProps> = {}): RemindersSectionProps {
  return {
    permission: "granted",
    scheduled: SCHEDULED,
    loading: false,
    tasks: [task()],
    timeZone: "America/Sao_Paulo",
    nowMs: NOW,
    settings: {
      intentionId: "after-dinner",
      calendarAlertsOn: true,
      schoolHours: { enabled: true, startMinutes: 420, endMinutes: 720, weekdays: [1, 2, 3, 4, 5] },
      defaultOffset: "none",
    },
    busy: false,
    feedback: { message: null, error: null },
    onEnable: jest.fn(),
    onTest: jest.fn(),
    onNewTask: jest.fn(),
    onOpenTask: jest.fn(),
    onOpenCalendar: jest.fn(),
    onOpenTimer: jest.fn(),
    onOpenAndroidSettings: jest.fn(),
    onChangeIntention: jest.fn(),
    onChangeDefaultOffset: jest.fn(),
    onToggleCalendarAlerts: jest.fn(),
    onChangeSchoolHours: jest.fn(),
    ...patch,
  };
}

describe("RemindersSection (C)", () => {
  beforeEach(() => {
    useUiStore.setState({ questionChrome: null });
    jest.setSystemTime(NOW);
  });

  it("day protected: day-line hero, tomorrow onward, tiles, bar Testar + Tarefa", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<RemindersSection {...p} />);

    expect(screen.getByText("seu dia, com poucos avisos")).toBeTruthy();
    expect(screen.getByText("HOJE · 1 AVISO SÓ")).toBeTruthy();
    expect(screen.getByText("18:45 · Revisar Funções")).toBeTruthy();
    expect(screen.getByText("antes disso, silêncio — inclusive na escola")).toBeTruthy();
    expect(screen.getByText("a faixa apagada é o silêncio da escola")).toBeTruthy();
    // Every point of the line is also text.
    expect(screen.getByText("07:00–12:00", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("escola", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("15:25", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("agora", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("18:45", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("aviso", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("19:00", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("tarefa", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByLabelText(/Silêncio na escola das 07:00 às 12:00/)).toBeTruthy();

    expect(screen.getByText("AMANHÃ EM DIANTE")).toBeTruthy();
    expect(screen.getByText("3 avisos")).toBeTruthy();
    expect(screen.getByText("Amanhã 19:30 · Convite do dia")).toBeTruthy();
    expect(screen.getByText("depois do jantar · máx. 1 por dia")).toBeTruthy();
    expect(screen.getByText("Sáb 09:00 · Prazo chegando")).toBeTruthy();
    expect(screen.getByText("Inscrição do edital em 3 dias")).toBeTruthy();
    expect(screen.getByText("14 dias: 4 avisos")).toBeTruthy();
    expect(screen.getByText("Orçamento")).toBeTruthy();
    expect(screen.getByText("Fontes e ajustes")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/progress");
    expect(chrome?.footer?.summaryTitle).toBe("Avisos ativados");
    expect(chrome?.footer?.summarySubtitle).toBe("neste aparelho, sem servidor");
    expect(chrome?.footer?.actionLabel).toBe("+ Tarefa");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Testar");
    chrome?.footer?.secondary?.onPress();
    expect(p.onTest).toHaveBeenCalled();
    chrome?.footer?.onPress();
    expect(p.onNewTask).toHaveBeenCalled();

    // Row -> detail drawer -> origin (convite settings).
    await user.press(screen.getByTestId("reminders-row-retention-2026-12-30"));
    expect(await screen.findByText("Quando quiser, sem pressa.")).toBeTruthy();
    expect(screen.getByText(/em 3h20|quarta-feira, 30 de dezembro · 19:30/)).toBeTruthy();
    await user.press(screen.getByText("Ajustar o convite"));
    expect(await screen.findByText("Orçamento e ajustes")).toBeTruthy();
    await user.press(screen.getByLabelText("Fechar"));
  });

  it("queue drawer: full 14-day queue, detail opens the task in Agenda", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<RemindersSection {...p} />);

    await user.press(screen.getByTestId("reminders-tile-14"));
    expect(await screen.findByText("Programados")).toBeTruthy();
    expect(screen.getAllByText("Seg 18:45 · Revisar Funções")).toHaveLength(2);
    expect(screen.getAllByText("tarefa recorrente das 19:00 · 15 min antes")).toHaveLength(2);
    await user.press(screen.getByTestId("reminders-queue-row-task-t1@2027-01-04"));
    expect(await screen.findByText("Abrir na Agenda")).toBeTruthy();
    await user.press(screen.getByText("Abrir na Agenda"));
    expect(p.onOpenTask).toHaveBeenCalledWith("t1");
  });

  it("quiet granted day: silence celebrated, never an empty rail", async () => {
    await renderWithProviders(<RemindersSection {...props({ scheduled: [] })} />);
    expect(screen.getByText("HOJE · SILÊNCIO TOTAL")).toBeTruthy();
    expect(screen.getByText("Nenhum aviso hoje")).toBeTruthy();
    expect(
      screen.getByText("Nada programado depois de hoje. Silêncio também é o plano."),
    ).toBeTruthy();
    expect(screen.getByText("14 dias: nenhum aviso")).toBeTruthy();
    expect(screen.getByText("15:25", { includeHiddenElements: true })).toBeTruthy();
  });

  it("first time: moment chips select, Ativar confirms once", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({
      permission: "undetermined",
      scheduled: [],
      settings: {
        intentionId: null,
        calendarAlertsOn: true,
        schoolHours: {
          enabled: true,
          startMinutes: 420,
          endMinutes: 720,
          weekdays: [1, 2, 3, 4, 5],
        },
        defaultOffset: "none",
      },
    });
    await renderWithProviders(<RemindersSection {...p} />);

    expect(screen.getByText("um momento do dia, só um")).toBeTruthy();
    expect(screen.getByText("Escolha seu momento")).toBeTruthy();
    expect(screen.getByText("Convite depois do jantar")).toBeTruthy();
    expect(screen.getByText("todo dia 19:30 · 5 min já contam")).toBeTruthy();
    expect(screen.getByText("E as tarefas?")).toBeTruthy();
    expect(screen.getByText("15 min antes, automático nas novas")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Permissão não pedida");
    expect(chrome?.footer?.actionLabel).toBe("Ativar lembretes");
    expect(chrome?.footer?.secondary).toBeUndefined();

    // Chips only select; the bar confirms.
    await user.press(screen.getByLabelText(/07:30 · Ao acordar/));
    expect(p.onEnable).not.toHaveBeenCalled();
    expect(screen.getByText("Convite ao acordar")).toBeTruthy();
    useUiStore.getState().questionChrome?.footer?.onPress();
    expect(p.onEnable).toHaveBeenCalledWith("wake");
  });

  it("denied: a real way out to Android settings, bar included", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ permission: "denied", scheduled: [] });
    await renderWithProviders(<RemindersSection {...p} />);

    expect(screen.getByText("Avisos pausados no Android")).toBeTruthy();
    expect(screen.getByText("Permissão negada no Android")).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.actionLabel).toBe("Abrir configurações do Android");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("+ Tarefa");
    await user.press(screen.getByTestId("reminders-denied-settings"));
    expect(p.onOpenAndroidSettings).toHaveBeenCalled();
  });

  it("unavailable: explained, study unaffected, task still possible", async () => {
    await renderWithProviders(
      <RemindersSection {...props({ permission: "unavailable", scheduled: null })} />,
    );
    expect(screen.getByText("Avisos indisponíveis aqui")).toBeTruthy();
    expect(screen.getByText(/o estudo segue igual/)).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Avisos indisponíveis");
    expect(chrome?.footer?.actionLabel).toBe("+ Tarefa");
    expect(chrome?.footer?.secondary).toBeUndefined();
  });

  it("settings drawer: offset, convite moment, deadlines and school save in place", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<RemindersSection {...p} />);

    await user.press(screen.getByTestId("reminders-settings-row"));
    expect(await screen.findByText("Orçamento e ajustes")).toBeTruthy();
    expect(screen.getByText(/Poucos avisos, de propósito/)).toBeTruthy();

    await user.press(screen.getByText("15 min antes"));
    expect(p.onChangeDefaultOffset).toHaveBeenCalledWith("15m");

    await user.press(screen.getByText("13:00 · Depois do almoço"));
    expect(p.onChangeIntention).toHaveBeenCalledWith("after-lunch");

    await user.press(screen.getByTestId("reminders-deadline-toggle"));
    expect(p.onToggleCalendarAlerts).toHaveBeenCalledWith(false);

    await user.press(screen.getByTestId("reminders-school-toggle"));
    expect(p.onChangeSchoolHours).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, startMinutes: 420, endMinutes: 720 }),
    );
  });
});
