import { PlanningScreen } from "../../src/components/planning/planning-screen";

/**
 * Progresso tab (A+C mix, Gabriel approved 2026-12-27): today's
 * corrective hero first, tools in a thin row; the rest of the
 * former Planejamento hub lives behind "Mais" in PlanningScreen.
 * Deep links keep the same `section` params as the old planning tab
 * (timer/agenda/tasks/goals/sessions/reminders/performance), now on
 * /progress.
 */
export default function ProgressTab() {
  return <PlanningScreen />;
}
