/**
 * Pure catalog logic: localized names, diacritics-insensitive search,
 * added-state detection against profile subjects/topics, and the
 * add-to-profile plan (dedup/merge: existing subject/topic names —
 * matched normalized in either locale — are reused, only missing
 * modules/subtopics are created; never duplicate silently).
 */
import { normalizeSearchText, type Subject, type Topic } from "@study-platform/core";
import type { Locale } from "@study-platform/i18n";

import {
  CATALOG_SUBJECTS,
  CATALOG_TRACKS,
  type CatalogModule,
  type CatalogSubject,
  type CatalogTrack,
  type LocalizedName,
} from "./catalog-data";

export function catalogName(name: LocalizedName, locale: Locale): string {
  return name[locale] ?? name["pt-BR"];
}

export function subjectById(id: string): CatalogSubject | null {
  return CATALOG_SUBJECTS.find((subject) => subject.id === id) ?? null;
}

export function trackById(id: string): CatalogTrack | null {
  return CATALOG_TRACKS.find((track) => track.id === id) ?? null;
}

export function trackSubjects(track: CatalogTrack): CatalogSubject[] {
  return track.subjectIds
    .map(subjectById)
    .filter((subject): subject is CatalogSubject => subject !== null);
}

export function moduleCount(subjects: CatalogSubject[]): number {
  return subjects.reduce((total, subject) => total + subject.modules.length, 0);
}

function matches(name: LocalizedName, normalizedQuery: string): boolean {
  return (
    normalizeSearchText(name["pt-BR"]).includes(normalizedQuery) ||
    normalizeSearchText(name["en-US"]).includes(normalizedQuery)
  );
}

export interface CatalogSearchHit {
  track: CatalogTrack;
  subject: CatalogSubject;
  /** Set when the hit is a module inside the subject. */
  module: CatalogModule | null;
}

/** Search tracks/subjects/modules; empty query returns no hits. */
export function searchCatalog(query: string): CatalogSearchHit[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  const hits: CatalogSearchHit[] = [];
  for (const track of CATALOG_TRACKS) {
    for (const subject of trackSubjects(track)) {
      if (matches(subject.name, normalized) || matches(track.name, normalized)) {
        hits.push({ track, subject, module: null });
        continue;
      }
      for (const catalogModule of subject.modules) {
        if (
          matches(catalogModule.name, normalized) ||
          catalogModule.subtopics.some((sub) => matches(sub.name, normalized))
        ) {
          hits.push({ track, subject, module: catalogModule });
        }
      }
    }
  }
  return hits.slice(0, 40);
}

/* Added state ------------------------------------------------------- */

export interface SubjectAddedState {
  /** Existing profile subject matched by name, if any. */
  existingSubjectId: string | null;
  /** Catalog module ids already present as root topics. */
  presentModuleIds: ReadonlySet<string>;
  totalModules: number;
}

function nameMatches(name: LocalizedName, existingName: string): boolean {
  const normalized = normalizeSearchText(existingName);
  return (
    normalized === normalizeSearchText(name["pt-BR"]) ||
    normalized === normalizeSearchText(name["en-US"])
  );
}

export function findExistingSubject(subject: CatalogSubject, subjects: Subject[]): Subject | null {
  return subjects.find((entry) => nameMatches(subject.name, entry.name)) ?? null;
}

export function subjectAddedState(
  subject: CatalogSubject,
  subjects: Subject[],
  topics: Topic[],
): SubjectAddedState {
  const existing = findExistingSubject(subject, subjects);
  const present = new Set<string>();
  if (existing) {
    const rootTopics = topics.filter(
      (topic) => topic.subjectId === existing.id && topic.parentTopicId === null,
    );
    for (const catalogModule of subject.modules) {
      if (rootTopics.some((topic) => nameMatches(catalogModule.name, topic.name))) {
        present.add(catalogModule.id);
      }
    }
  }
  return {
    existingSubjectId: existing?.id ?? null,
    presentModuleIds: present,
    totalModules: subject.modules.length,
  };
}

/* Add plan ---------------------------------------------------------- */

/** Selection: catalog subject id -> module ids, or "all". */
export type CatalogSelection = ReadonlyMap<string, ReadonlySet<string> | "all">;

export interface PlannedTopic {
  catalogSubjectId: string;
  /** Existing profile subject id, or null when it will be created. */
  existingSubjectId: string | null;
  /** Catalog module id for root topics; subtopic id otherwise. */
  catalogId: string;
  name: string;
  /** Catalog module id of the parent, or null for root topics. */
  parentCatalogId: string | null;
  /** Localized parent module name (to resolve existing roots). */
  parentName: string | null;
  sortOrder: number;
}

export interface CatalogAddPlan {
  subjectsToCreate: { catalogSubjectId: string; name: string; sortOrder: number }[];
  topicsToCreate: PlannedTopic[];
  /** Modules already present (skipped, dedup). */
  skippedModules: number;
}

export function planCatalogAdd(
  selection: CatalogSelection,
  subjects: Subject[],
  topics: Topic[],
  locale: Locale,
): CatalogAddPlan {
  const plan: CatalogAddPlan = { subjectsToCreate: [], topicsToCreate: [], skippedModules: 0 };
  let subjectOrder = subjects.length;
  for (const [subjectId, moduleSelection] of selection) {
    const subject = subjectById(subjectId);
    if (!subject) continue;
    const modules =
      moduleSelection === "all"
        ? subject.modules
        : subject.modules.filter((catalogModule) => moduleSelection.has(catalogModule.id));
    if (modules.length === 0) continue;
    const existing = findExistingSubject(subject, subjects);
    if (!existing) {
      plan.subjectsToCreate.push({
        catalogSubjectId: subject.id,
        name: catalogName(subject.name, locale),
        sortOrder: subjectOrder++,
      });
    }
    const existingTopics = existing ? topics.filter((t) => t.subjectId === existing.id) : [];
    modules.forEach((catalogModule, moduleIndex) => {
      const existingRoot = existingTopics.find(
        (topic) => topic.parentTopicId === null && nameMatches(catalogModule.name, topic.name),
      );
      if (!existingRoot) {
        plan.topicsToCreate.push({
          catalogSubjectId: subject.id,
          existingSubjectId: existing?.id ?? null,
          catalogId: catalogModule.id,
          name: catalogName(catalogModule.name, locale),
          parentCatalogId: null,
          parentName: null,
          sortOrder: moduleIndex,
        });
      } else {
        plan.skippedModules += 1;
      }
      catalogModule.subtopics.forEach((subtopic, subIndex) => {
        const present =
          existingRoot !== undefined &&
          existingTopics.some(
            (topic) =>
              topic.parentTopicId === existingRoot.id && nameMatches(subtopic.name, topic.name),
          );
        if (!present) {
          plan.topicsToCreate.push({
            catalogSubjectId: subject.id,
            existingSubjectId: existing?.id ?? null,
            catalogId: subtopic.id,
            name: catalogName(subtopic.name, locale),
            parentCatalogId: catalogModule.id,
            parentName: catalogName(catalogModule.name, locale),
            sortOrder: subIndex,
          });
        }
      });
    });
  }
  return plan;
}

/** Whole-track selection (every subject, every module). */
export function trackSelection(track: CatalogTrack): CatalogSelection {
  return new Map(track.subjectIds.map((id) => [id, "all" as const]));
}

/** One-subject selection, optionally only some modules. */
export function subjectSelection(
  subjectId: string,
  moduleIds?: ReadonlySet<string>,
): CatalogSelection {
  return new Map([[subjectId, moduleIds ?? ("all" as const)]]);
}

/* Automation: starter plan ------------------------------------------ */

export interface StarterPlanItem {
  catalogSubjectId: string;
  subjectName: string;
  moduleName: string;
  /** Days from today the session is scheduled. */
  dayOffset: number;
}

/**
 * Starter study plan from module order: round-robin across the
 * selected subjects (one module per subject per round), capped, one
 * session per day starting tomorrow. Pure/deterministic.
 */
export function starterPlan(
  selection: CatalogSelection,
  locale: Locale,
  cap = 14,
): StarterPlanItem[] {
  const queues: { subject: CatalogSubject; modules: CatalogModule[] }[] = [];
  for (const [subjectId, moduleSelection] of selection) {
    const subject = subjectById(subjectId);
    if (!subject) continue;
    const modules =
      moduleSelection === "all"
        ? subject.modules
        : subject.modules.filter((catalogModule) => moduleSelection.has(catalogModule.id));
    if (modules.length > 0) queues.push({ subject, modules: [...modules] });
  }
  const items: StarterPlanItem[] = [];
  let round = 0;
  while (items.length < cap && queues.some((queue) => queue.modules.length > round)) {
    for (const queue of queues) {
      const catalogModule = queue.modules[round];
      if (!catalogModule || items.length >= cap) continue;
      items.push({
        catalogSubjectId: queue.subject.id,
        subjectName: catalogName(queue.subject.name, locale),
        moduleName: catalogName(catalogModule.name, locale),
        dayOffset: items.length + 1,
      });
    }
    round += 1;
  }
  return items;
}

/** First modules (subject + module) for lesson auto-discovery, capped. */
export function firstModules(
  selection: CatalogSelection,
  locale: Locale,
  cap = 3,
): { catalogSubjectId: string; subjectName: string; moduleName: string; query: string }[] {
  return starterPlan(selection, locale, cap).map((item) => ({
    catalogSubjectId: item.catalogSubjectId,
    subjectName: item.subjectName,
    moduleName: item.moduleName,
    query: `${item.subjectName} ${item.moduleName}`,
  }));
}

/**
 * Resolve a profile subject to its catalog subject. Name alone is
 * ambiguous ("Matemática"/"Português" exist at fundamental and
 * médio level), so when several catalog subjects share the name,
 * the one whose module names overlap the profile's root topics
 * wins; a chosen track's subjects win before that. Slice 8:
 * without this, a vestibulinho student's EF subjects resolved to
 * the ENEM subjects and filled with wrong-level questions.
 */
export function resolveCatalogSubject(
  profileSubjectName: string,
  rootTopicNames: readonly string[] = [],
  track?: CatalogTrack | null,
): CatalogSubject | null {
  const normalized = normalizeSearchText(profileSubjectName);
  const matches = CATALOG_SUBJECTS.filter(
    (entry) =>
      normalizeSearchText(entry.name["pt-BR"]) === normalized ||
      normalizeSearchText(entry.name["en-US"]) === normalized,
  );
  if (matches.length === 0) return null;
  if (track) {
    const inTrack = matches.find((entry) => track.subjectIds.includes(entry.id));
    if (inTrack) return inTrack;
  }
  if (matches.length === 1) return matches[0]!;
  const roots = new Set(rootTopicNames.map((name) => normalizeSearchText(name)));
  let best: CatalogSubject | null = null;
  let bestOverlap = -1;
  for (const entry of matches) {
    const overlap = entry.modules.filter(
      (catalogModule) =>
        roots.has(normalizeSearchText(catalogModule.name["pt-BR"])) ||
        roots.has(normalizeSearchText(catalogModule.name["en-US"])),
    ).length;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = entry;
    }
  }
  return best;
}
