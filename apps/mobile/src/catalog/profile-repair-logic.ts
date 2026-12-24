/**
 * Profile repair (APK 0.1 / catalog v3): profiles seeded before the
 * lesson-quality audit keep their pre-audit learning lines forever,
 * because seeding never re-seeds a module that already has lessons.
 * This pure planner computes how to bring one module's line up to
 * the shipped repaired (prebuilt) line WITHOUT losing anything the
 * student did:
 *
 * - Only seeded lessons are ever replaced: a lesson counts as
 *   seeded when it carries the goStudy path-meta header and a
 *   YouTube provider ref. Manual lessons are never touched.
 * - A seeded lesson the student started is protected: completed,
 *   opened, favorited, or referenced by a note/playlist/tag. It is
 *   kept even when the repaired line no longer contains it (moved
 *   after the line, progress fields untouched).
 * - Unstarted, unreferenced seeded lessons that are not in the
 *   repaired line are soft-deleted; repaired-line lessons that are
 *   missing are inserted — unless the student deleted that exact
 *   video from this module before (tombstone), which is respected.
 * - Kept lessons get the repaired line's step/role metadata;
 *   completion/open/favorite state is never part of the plan.
 *
 * The plan is idempotent: planning again over the repaired state
 * yields no changes, so a crashed/partial run can simply re-run.
 */
import type { Lesson } from "@study-platform/core";

import {
  decodePathMeta,
  encodePathMeta,
  stripPathMeta,
  type PlannedLesson,
} from "./lesson-path-logic";

/** Protected extras sort after the repaired line, never inside it. */
export const REPAIR_EXTRA_SORT_BASE = 1000;

export interface LessonLineRepairPlan {
  /** Unstarted seeded lessons to soft-delete (not in repaired line). */
  deleteIds: string[];
  /** Repaired-line lessons to insert (absent, not user-deleted). */
  insert: PlannedLesson[];
  /** Kept lessons whose step/role metadata should refresh. */
  reorder: { id: string; sortOrder: number; description: string | null }[];
  changed: boolean;
}

function isSeeded(lesson: Lesson): boolean {
  return (
    lesson.provider === "youtube" &&
    lesson.providerRef !== null &&
    decodePathMeta(lesson.description) !== null
  );
}

function isProtected(lesson: Lesson, referencedLessonIds: ReadonlySet<string>): boolean {
  return (
    lesson.completedAt !== null ||
    lesson.lastOpenedAt !== null ||
    lesson.isFavorite ||
    referencedLessonIds.has(lesson.id)
  );
}

export function planLessonLineRepair(input: {
  /** Active (non-deleted) lessons currently in the module topic. */
  existing: readonly Lesson[];
  /** The shipped repaired learning line for this module. */
  planned: readonly PlannedLesson[];
  /** Lessons referenced by notes, playlist items or tags. */
  referencedLessonIds: ReadonlySet<string>;
  /** Provider refs the student deleted from this module before. */
  deletedProviderRefs: ReadonlySet<string>;
}): LessonLineRepairPlan {
  const plannedByRef = new Map<string, PlannedLesson>();
  for (const entry of input.planned) {
    if (!plannedByRef.has(entry.candidate.externalId)) {
      plannedByRef.set(entry.candidate.externalId, entry);
    }
  }

  const deleteIds: string[] = [];
  const reorder: LessonLineRepairPlan["reorder"] = [];
  const claimedRefs = new Set<string>();
  let extraIndex = 0;

  for (const lesson of input.existing) {
    if (!isSeeded(lesson)) continue; // manual content: never touched
    const ref = lesson.providerRef!;
    const planned = plannedByRef.get(ref);
    const protectedLesson = isProtected(lesson, input.referencedLessonIds);

    if (planned && !claimedRefs.has(ref)) {
      claimedRefs.add(ref);
      const remainder = stripPathMeta(lesson.description);
      const description = remainder
        ? `${encodePathMeta(planned)}\n${remainder}`
        : encodePathMeta(planned);
      if (lesson.sortOrder !== planned.step || lesson.description !== description) {
        reorder.push({ id: lesson.id, sortOrder: planned.step, description });
      }
      continue;
    }

    /* Not in the repaired line (or a duplicate of a kept lesson). */
    if (!protectedLesson) {
      deleteIds.push(lesson.id);
    } else if (lesson.sortOrder < REPAIR_EXTRA_SORT_BASE) {
      /* Keep the student's lesson and its progress; park it after
         the repaired line instead of inside it. */
      reorder.push({
        id: lesson.id,
        sortOrder: REPAIR_EXTRA_SORT_BASE + extraIndex,
        description: lesson.description,
      });
      extraIndex += 1;
    } else {
      extraIndex += 1;
    }
  }

  const insert = [...plannedByRef.values()].filter(
    (entry) =>
      !claimedRefs.has(entry.candidate.externalId) &&
      !input.deletedProviderRefs.has(entry.candidate.externalId),
  );

  return {
    deleteIds,
    insert,
    reorder,
    changed: deleteIds.length > 0 || insert.length > 0 || reorder.length > 0,
  };
}
