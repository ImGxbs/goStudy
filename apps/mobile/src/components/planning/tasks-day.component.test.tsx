/** Tarefas/Agenda C+: week strip with real load, Comece por
 * hero, timeline with now marker or numbered queue, compact
 * rows opening the detail drawer, + Nova bar armed in chrome. */
import { screen, userEvent } from "@testing-library/react-native";

import { TASK_FIELD_DEFAULTS, type Subject, type Task } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { TasksDay } from "./tasks-day";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/progress",
  };
});

const TZ = "America/Sao_Paulo";
// Tuesday 2026-12-29 11:06 local.
const NOW = Date.parse("2026-12-29T14:06:00.000Z");

let seq = 0;
function task(partial: Partial<Task>): Task {
  seq += 1;
  return {
    id: `task-${seq}`,
    profileId: "profile-1",
    title: `Tarefa ${seq}`,
    description: null,
    subjectId: "mat",
    topicId: null,
    startsAt: null,
    endsAt: null,
    dueAt: null,
    reminderAt: null,
    priority: "normal",
    status: "pending",
    completedAt: null,
    createdAt: `2026-12-20T12:00:${String(seq).padStart(2, "0")}.000Z`,
    updatedAt: "2026-12-20T12:00:00.000Z",
    deletedAt: null,
    ...TASK_FIELD_DEFAULTS,
    ...partial,
  } as Task;
}

const subjects = [{ id: "mat", name: "Matemática" }] as unknown as Subject[];

async function renderDay(tasks: Task[], handlers = {}) {
  const props = {
    tasks,
    subjects,
    topics: [],
    timeZone: TZ,
    nowMs: NOW,
    onToggle: jest.fn(),
    onEdit: jest.fn(),
    onDelete: jest.fn(),
    onNew: jest.fn(),
    onStart: jest.fn(),
    ...handlers,
  };
  return {
    props,
    ...(await renderWithProviders(
      <GlassSheetHostProvider>
        <TasksDay {...props} />
      </GlassSheetHostProvider>,
    )),
  };
}

describe("TasksDay C+", () => {
  beforeEach(() => {
    useUiStore.setState({ questionChrome: null });
  });

  it("timed day: hero is the overdue task, timeline + quando der, bar armed", async () => {
    const overdue = task({
      title: "Questões de Geometria",
      priority: "high",
      startsAt: "2026-12-29T12:00:00.000Z",
      endsAt: "2026-12-29T13:00:00.000Z",
    });
    const later = task({
      title: "Assistir aula de Funções",
      startsAt: "2026-12-29T17:00:00.000Z",
      endsAt: "2026-12-29T17:40:00.000Z",
    });
    const anytime = task({ title: "Revisar flashcards", dueAt: "2026-12-30T02:59:00.000Z" });
    const { props } = await renderDay([later, anytime, overdue]);

    expect(screen.getByTestId("tasks-hero")).toBeTruthy();
    expect(screen.getAllByText("Questões de Geometria").length).toBeGreaterThan(0);
    expect(screen.getByText("Quando der hoje · sem horário")).toBeTruthy();
    expect(screen.getByText("Linha do tempo")).toBeTruthy();
    expect(screen.getByText(/livre até as 14:00/)).toBeTruthy();
    expect(screen.getByTestId("tasks-day-2026-12-29")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/progress");
    expect(chrome?.footer?.actionLabel).toBe("+ Nova");
    expect(chrome?.footer?.summaryTitle).toContain("1 atrasada");

    await userEvent.press(screen.getByTestId("tasks-hero"));
    expect(props.onStart).toHaveBeenCalledWith(expect.objectContaining({ id: overdue.id }));
  });

  it("no timed tasks: numbered queue hero instead of an empty timeline", async () => {
    const yesterday = task({
      title: "Venceu ontem",
      priority: "high",
      dueAt: "2026-12-29T02:59:00.000Z",
    });
    const today = task({ title: "Ler texto", dueAt: "2026-12-30T02:59:00.000Z" });
    await renderDay([today, yesterday]);
    expect(screen.getByText("Seu dia, sem grade")).toBeTruthy();
    expect(screen.getByText("Fila de hoje · toque e faça")).toBeTruthy();
    expect(screen.queryByText("Linha do tempo")).toBeNull();
    expect(screen.getAllByText("Venceu ontem").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ler texto").length).toBeGreaterThan(0);
  });

  it("row tap opens the detail drawer with edit/delete/complete", async () => {
    const only = task({ title: "Única", dueAt: "2026-12-30T02:59:00.000Z" });
    const { props } = await renderDay([only]);
    await userEvent.press(screen.getByTestId(`tasks-row-${only.id}`));
    expect(screen.getByText("Editar")).toBeTruthy();
    expect(screen.getByText("Excluir")).toBeTruthy();
    await userEvent.press(screen.getByText("Editar"));
    expect(props.onEdit).toHaveBeenCalledWith(
      expect.objectContaining({ id: only.id }),
      expect.anything(),
    );
  });

  it("empty day is honest with a create action, never a blank hero", async () => {
    const { props } = await renderDay([]);
    expect(screen.getByText("Nada neste dia")).toBeTruthy();
    await userEvent.press(screen.getByText("Nova tarefa"));
    expect(props.onNew).toHaveBeenCalled();
  });
});
