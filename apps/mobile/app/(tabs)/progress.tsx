import { PlanningScreen } from "../../src/components/planning/planning-screen";

/**
 * Progresso tab (declutter, Gabriel approved 2026-12-22): Desempenho
 * first, then Agenda / Pomodoro / Metas / Tarefas; the rest of the
 * former Planejamento hub lives behind "Mais" in PlanningScreen.
 * Deep links keep the same `section` params as the old planning tab
 * (timer/agenda/tasks/goals/sessions/reminders/performance), now on
 * /progress.
 */
export default function ProgressTab() {
  return <PlanningScreen />;
}
