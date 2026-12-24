/**
 * Catalog application service: add selection to active profile
 * (transactional, dedup/merge via pure planner) and the optional
 * automation-first starter plan (agenda tasks + weekly goal from
 * module order). Lesson/question/flashcard automation stays in the
 * existing discovery/AI flows with preview-before-save.
 */
import { normalizeSearchText } from "@study-platform/core";
import type { Locale } from "@study-platform/i18n";

import { applyCatalogPlan, loadStudyData } from "../services/content-service";
import { assertProfileTokenCurrent, captureProfileToken } from "../services/profile-guard";
import { loadPlanningData, saveGoal, saveTask } from "../services/planning-service";
import { planCatalogAdd, starterPlan, type CatalogSelection } from "./catalog-logic";

export interface CatalogAddOutcome {
  subjectsCreated: number;
  topicsCreated: number;
  skippedModules: number;
  subjectIds: Map<string, string>;
}

export async function addCatalogSelection(
  selection: CatalogSelection,
  locale: Locale,
): Promise<CatalogAddOutcome> {
  const token = captureProfileToken();
  const data = await loadStudyData();
  if (!data) throw new Error("No active profile");
  const plan = planCatalogAdd(selection, data.subjects, data.topics, locale);
  assertProfileTokenCurrent(token);
  const result = await applyCatalogPlan(plan);
  // Subjects fully present produce no plan rows; resolve their ids too.
  if (result.subjectIds.size < selection.size) {
    const refreshed = await loadStudyData();
    if (refreshed) {
      const { findExistingSubject, subjectById } = await import("./catalog-logic");
      for (const subjectId of selection.keys()) {
        if (result.subjectIds.has(subjectId)) continue;
        const catalogSubject = subjectById(subjectId);
        const existing = catalogSubject
          ? findExistingSubject(catalogSubject, refreshed.subjects)
          : null;
        if (existing) result.subjectIds.set(subjectId, existing.id);
      }
    }
  }
  return { ...result, skippedModules: plan.skippedModules };
}

/**
 * Create starter agenda tasks (one per day, module order, capped)
 * plus a weekly minutes goal if none exists. Dedup: tasks whose
 * title already exists are skipped. Returns created counts.
 * `titleFor` localizes the task title (subject — module).
 */
export async function createStarterPlan(
  selection: CatalogSelection,
  locale: Locale,
  titleFor: (subjectName: string, moduleName: string) => string,
): Promise<{ tasksCreated: number; goalCreated: boolean }> {
  const token = captureProfileToken();
  const items = starterPlan(selection, locale);
  const [study, planning] = await Promise.all([loadStudyData(), loadPlanningData()]);
  if (!study || !planning) throw new Error("No active profile");
  const existingTitles = new Set(planning.tasks.map((task) => normalizeSearchText(task.title)));
  let tasksCreated = 0;
  for (const item of items) {
    const title = titleFor(item.subjectName, item.moduleName);
    if (existingTitles.has(normalizeSearchText(title))) continue;
    const subject = study.subjects.find(
      (entry) => normalizeSearchText(entry.name) === normalizeSearchText(item.subjectName),
    );
    const topic = subject
      ? study.topics.find(
          (entry) =>
            entry.subjectId === subject.id &&
            entry.parentTopicId === null &&
            normalizeSearchText(entry.name) === normalizeSearchText(item.moduleName),
        )
      : undefined;
    const start = new Date();
    start.setDate(start.getDate() + item.dayOffset);
    start.setHours(19, 0, 0, 0);
    const end = new Date(start.getTime() + 50 * 60 * 1000);
    assertProfileTokenCurrent(token);
    await saveTask({
      title,
      description: null,
      subjectId: subject?.id ?? null,
      topicId: topic?.id ?? null,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      dueAt: null,
      reminderAt: null,
      priority: "normal",
    });
    tasksCreated += 1;
  }
  let goalCreated = false;
  if (!planning.goals.some((goal) => goal.kind === "weekly")) {
    assertProfileTokenCurrent(token);
    await saveGoal({
      kind: "weekly",
      targetMinutes: 300,
      targetSessions: null,
      targetQuestions: null,
      subjectId: null,
    });
    goalCreated = true;
  }
  return { tasksCreated, goalCreated };
}
