/** Metas A+: hero action with remaining, grade without hero
 * repetition, ready suggestion, drawer ready/stepper, empty. */
import { screen, userEvent } from "@testing-library/react-native";

import type { Goal, GoalProgress, Subject } from "@study-platform/core";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { GoalsSection, type GoalsSectionProps } from "./goals-section";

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

function goal(patch: Partial<Goal> & { id: string }): Goal {
  return {
    ...base,
    kind: "daily",
    targetMinutes: 45,
    targetSessions: null,
    targetQuestions: null,
    subjectId: null,
    startsOn: "2026-12-01",
    endsOn: null,
    ...patch,
  } as Goal;
}

function progress(patch: Partial<GoalProgress> = {}): GoalProgress {
  return {
    window: {
      start: new Date("2026-12-29T03:00:00.000Z"),
      end: new Date("2026-12-30T03:00:00.000Z"),
      startKey: "2026-12-29",
      endKeyExclusive: "2026-12-30",
    },
    minutes: 33,
    sessions: 1,
    questions: 0,
    minutesRatio: 33 / 45,
    sessionsRatio: null,
    questionsRatio: null,
    met: false,
    ended: false,
    notStarted: false,
    ...patch,
  };
}

function props(patch: Partial<GoalsSectionProps> = {}): GoalsSectionProps {
  return {
    goals: [
      goal({ id: "g1" }),
      goal({ id: "g2", targetMinutes: null, targetQuestions: 20, subjectId: "s1" }),
      goal({ id: "g3", kind: "weekly", targetMinutes: 300 }),
      goal({ id: "g4", kind: "monthly", targetMinutes: null, targetSessions: 16 }),
    ],
    goalProgress: {
      g1: progress(),
      g2: progress({ questions: 20, minutesRatio: null, questionsRatio: 1, met: true }),
      g3: progress({ minutes: 185, minutesRatio: 185 / 300 }),
      g4: progress({ sessions: 12, minutesRatio: null, sessionsRatio: 12 / 16 }),
    },
    subjects: [subject("s1", "Matemática")],
    busy: false,
    onSave: jest.fn(async () => undefined),
    onDelete: jest.fn(async () => undefined),
    onStudy: jest.fn(),
    onPractice: jest.fn(),
    onOpenExamGoal: jest.fn(),
    examSummary: {
      examName: "ENEM",
      targetName: "Medicina",
      cutoffScore: 700,
      estimate: 642,
      gap: 58,
      daysRemaining: 128,
    },
    ...patch,
  };
}

describe("GoalsSection (A+)", () => {
  it("hero carries what is left; grade has the rest + ready suggestion; exam strip honest", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderWithProviders(<GoalsSection {...p} />);

    expect(screen.getByText("Faltam 12 min")).toBeTruthy();
    expect(screen.getByText(/33 de 45 min · conta das suas sessões/)).toBeTruthy();
    // Hero goal does not repeat in the grade.
    expect(screen.queryByTestId("goals-tile-g1")).toBeNull();
    expect(screen.getByTestId("goals-tile-g2")).toBeTruthy();
    expect(screen.getByText(/fechada hoje/)).toBeTruthy();
    expect(screen.getByTestId("goals-tile-g3")).toBeTruthy();
    // Ready suggestion complements (4 sessions/week).
    expect(screen.getByTestId("goals-accept-weeklySessions4")).toBeTruthy();
    // Exam strip with estimate × cutoff.
    expect(screen.getByText(/Prova: ENEM · faltam 128 dias/)).toBeTruthy();
    expect(screen.getByText(/estimativa 642 · corte 700 · faltam 58/)).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/progress");
    expect(chrome?.footer?.actionLabel).toBe("+ Nova meta");
    expect(chrome?.footer?.summarySubtitle).toMatch(/1 meta fechada/);

    await user.press(screen.getByTestId("goals-hero"));
    expect(p.onStudy).toHaveBeenCalledWith(expect.objectContaining({ id: "g1" }), 12);

    await user.press(screen.getByTestId("goals-accept-weeklySessions4"));
    expect(p.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "weekly", targetSessions: 4 }),
    );
  });

  it("questions goal practices with remaining count; drawer shows owned ready + stepper", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({
      goals: [
        goal({ id: "g2", targetMinutes: null, targetQuestions: 20, subjectId: "s1" }),
        goal({ id: "g3", kind: "weekly", targetMinutes: 300 }),
      ],
      goalProgress: {
        g2: progress({ questions: 14, minutesRatio: null, questionsRatio: 14 / 20 }),
        g3: progress({ minutes: 185, minutesRatio: 185 / 300 }),
      },
      examSummary: null,
    });
    await renderWithProviders(<GoalsSection {...p} />);

    expect(screen.getByText("Faltam 6 questões")).toBeTruthy();
    expect(screen.getByText("Tem prova em vista?")).toBeTruthy();
    await user.press(screen.getByTestId("goals-hero"));
    expect(p.onPractice).toHaveBeenCalledWith(expect.objectContaining({ id: "g2" }), 6);

    // Open the create drawer through the fixed bar.
    const chrome = useUiStore.getState().questionChrome;
    chrome?.footer?.onPress();
    expect(await screen.findByText("Nova meta")).toBeTruthy();
    expect(screen.getAllByText("você já tem ✓").length).toBeGreaterThan(0);
    expect(screen.getByText("300 min")).toBeTruthy();
    await user.press(screen.getByTestId("goals-stepper-plus"));
    expect(screen.getByText("330 min")).toBeTruthy();
    await user.press(screen.getByTestId("goals-create-submit"));
    expect(p.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "weekly", targetMinutes: 330 }),
      undefined,
    );
  });

  it("empty: hero accepts the recommended ready goal directly", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ goals: [], goalProgress: {}, examSummary: null });
    await renderWithProviders(<GoalsSection {...p} />);

    expect(screen.getByText("30 min por dia")).toBeTruthy();
    expect(screen.getByText("OUTRAS PRONTAS")).toBeTruthy();
    await user.press(screen.getByTestId("goals-hero"));
    expect(p.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "daily", targetMinutes: 30 }),
    );
    await user.press(screen.getByTestId("goals-accept-weeklyMinutes300"));
    expect(p.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "weekly", targetMinutes: 300 }),
    );
  });
});
