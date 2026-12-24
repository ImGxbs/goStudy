import { normalizeSearchText, nowIso, PREFERENCE_KEYS } from "@study-platform/core";
import { MetaRepository, PreferencesRepository } from "@study-platform/db";
import { Directory, File, Paths } from "expo-file-system";

import { catalogSubjectForProfileSubject } from "../catalog/auto-track-logic";
import { CATALOG_SUBJECTS } from "../catalog/catalog-data";
import { trackById } from "../catalog/catalog-logic";
import type { RefinementData } from "../refinement/refinement-service";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import { resolveProfileContext } from "../services/profile-guard";
import { INITIAL_KNOWLEDGE_PACKAGE } from "./knowledge-data";
import {
  emptyPersonalState,
  restorePersonalState,
  validateKnowledgePackage,
  type KnowledgeNodeEvidence,
  type KnowledgePackage,
  type KnowledgePersonalState,
  type LearningState,
} from "./knowledge-logic";

/* Personal state: portable profile preference (included in
 * .studyprofile) + device-meta fallback when no profile exists.
 * Only catalog IDs/history/filters/preferences — never the global
 * knowledge package. */
export async function loadKnowledgePersonal(): Promise<KnowledgePersonalState> {
  try {
    const driver = await getAppDatabase();
    const ctx = await resolveProfileContext(async () => driver);
    if (ctx) {
      const prefs = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
      const value = prefs.find((p) => p.key === PREFERENCE_KEYS.knowledgeWebState)?.value;
      if (value) return restorePersonalState(value);
    }
    const meta = await new MetaRepository(driver).get(PREFERENCE_KEYS.knowledgeWebState);
    return meta ? restorePersonalState(JSON.parse(meta)) : emptyPersonalState();
  } catch {
    return emptyPersonalState();
  }
}
export async function saveKnowledgePersonal(state: KnowledgePersonalState): Promise<void> {
  try {
    const driver = await getAppDatabase();
    await new MetaRepository(driver).set(PREFERENCE_KEYS.knowledgeWebState, JSON.stringify(state));
    const ctx = await resolveProfileContext(async () => driver);
    if (ctx) {
      await new PreferencesRepository(ctx.driver).set({
        profileId: ctx.profileId,
        key: PREFERENCE_KEYS.knowledgeWebState,
        value: state,
        updatedAt: nowIso(),
        originDeviceId: getThisDeviceId() ?? "unknown-device",
      });
    }
  } catch {
    // Best effort: exploration state must never break studying.
  }
}

/* Independent knowledge packages: staging -> full validation ->
 * atomic pointer swap, previous package retained for rollback.
 * A package never writes to personal SQLite tables, so learning
 * progress is preserved by construction. */
function packageDir(): Directory {
  const dir = new Directory(Paths.document, "knowledge-web");
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}
const activeFile = () => new File(packageDir(), "active-package.json");
const previousFile = () => new File(packageDir(), "previous-package.json");
const stagingFile = () => new File(packageDir(), "staging-package.json");

export async function loadActiveKnowledgePackage(): Promise<KnowledgePackage> {
  try {
    const file = activeFile();
    if (file.exists) {
      const parsed = JSON.parse(await file.text()) as KnowledgePackage;
      if (validateKnowledgePackage(parsed).valid) return parsed;
    }
  } catch {
    // Fall through to embedded initial package.
  }
  return INITIAL_KNOWLEDGE_PACKAGE;
}
export async function stageKnowledgePackageText(text: string): Promise<{
  pkg: KnowledgePackage | null;
  errors: string[];
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { pkg: null, errors: ["invalid_json"] };
  }
  const result = validateKnowledgePackage(parsed);
  if (!result.valid) return { pkg: null, errors: result.errors };
  await stagingFile().write(JSON.stringify(parsed));
  return { pkg: parsed as KnowledgePackage, errors: [] };
}
/** Install staged package atomically; previous valid package kept. */
export async function installStagedKnowledgePackage(): Promise<KnowledgePackage> {
  const staging = stagingFile();
  if (!staging.exists) throw new Error("no_staged_package");
  const parsed = JSON.parse(await staging.text()) as KnowledgePackage;
  const result = validateKnowledgePackage(parsed);
  if (!result.valid) throw new Error(result.errors.join(","));
  const active = activeFile();
  if (active.exists) await previousFile().write(await active.text());
  else await previousFile().write(JSON.stringify(INITIAL_KNOWLEDGE_PACKAGE));
  const temp = new File(packageDir(), "active-package.tmp.json");
  await temp.write(JSON.stringify(parsed));
  if (active.exists) active.delete();
  temp.move(active);
  staging.delete();
  return parsed;
}
export async function rollbackKnowledgePackage(): Promise<KnowledgePackage> {
  const previous = previousFile();
  if (!previous.exists) return INITIAL_KNOWLEDGE_PACKAGE;
  const parsed = JSON.parse(await previous.text()) as KnowledgePackage;
  if (!validateKnowledgePackage(parsed).valid) return INITIAL_KNOWLEDGE_PACKAGE;
  await activeFile().write(JSON.stringify(parsed));
  return parsed;
}

/**
 * Honest evidence adapter. Direct subtopic consolidation can reach
 * "consolidated"; module/subject fallback can only show
 * "in_progress" for a subtopic, always labeled by scope. Opening a
 * lesson never creates a state; a single correct day is at most
 * in_progress, spaced correct days are consolidating, and the
 * existing consolidation criterion is consolidated.
 */
export function buildKnowledgeEvidence(
  data: RefinementData | null,
): Map<string, KnowledgeNodeEvidence> {
  const out = new Map<string, KnowledgeNodeEvidence>();
  const blank = (nodeId: string): KnowledgeNodeEvidence => ({
    nodeId, state: "no_evidence", scope: "none", attempts: 0,
    distinctQuestions: 0, lastEvidenceAt: null, lessonsCompleted: 0,
    lessonsTotal: 0, flashcardsDue: 0, flashcardsTotal: 0,
  });
  for (const subject of CATALOG_SUBJECTS) {
    out.set(subject.id, blank(subject.id));
    for (const mod of subject.modules) {
      out.set(mod.id, blank(mod.id));
      for (const sub of mod.subtopics) out.set(sub.id, blank(sub.id));
    }
  }
  if (!data) return out;
  const track = data.goalTrackId ? trackById(data.goalTrackId) : null;
  const now = Date.now();
  for (const catalogSubject of CATALOG_SUBJECTS) {
    const matches = data.subjects.filter((profileSubject) => {
      const roots = data.topics.filter((t) => t.subjectId === profileSubject.id && !t.parentTopicId);
      return catalogSubjectForProfileSubject(profileSubject.name, track, roots.map((t) => t.name))?.id === catalogSubject.id;
    });
    if (matches.length !== 1) continue; // ambiguous identity: no evidence attached
    const profileSubject = matches[0]!;
    const roots = data.topics.filter((t) => t.subjectId === profileSubject.id && !t.parentTopicId);
    const moduleInfos = data.modulesBySubject[profileSubject.id] ?? [];
    let subjectState: LearningState = "no_evidence";
    let subjectAttempts = 0;
    for (const catalogModule of catalogSubject.modules) {
      const rootMatches = roots.filter((t) =>
        [catalogModule.name["pt-BR"], catalogModule.name["en-US"]].some(
          (name) => normalizeSearchText(name) === normalizeSearchText(t.name),
        ),
      );
      if (rootMatches.length !== 1) continue;
      const root = rootMatches[0]!;
      const info = moduleInfos.find((entry) => entry.topic.id === root.id);
      const moduleEvidence = out.get(catalogModule.id)!;
      moduleEvidence.attempts = info?.gradedAttempts ?? 0;
      moduleEvidence.distinctQuestions = info?.distinctQuestionsAttempted ?? 0;
      moduleEvidence.lessonsCompleted = info?.lessonsCompleted ?? 0;
      moduleEvidence.lessonsTotal = info?.lessonsTotal ?? 0;
      const moduleCards = data.flashcards.filter((c) => c.topicId === root.id);
      moduleEvidence.flashcardsTotal = moduleCards.length;
      moduleEvidence.flashcardsDue = moduleCards.filter((c) => Date.parse(c.dueAt) <= now).length;
      const moduleConsolidation = data.consolidations.get(root.id);
      if (info?.mastery.state === "mastered" || moduleConsolidation?.consolidated) {
        moduleEvidence.state = "consolidated"; moduleEvidence.scope = "module";
      } else if ((info?.consolidatedFraction ?? 0) >= 0.6 && (info?.gradedAttempts ?? 0) >= 3) {
        moduleEvidence.state = "consolidating"; moduleEvidence.scope = "module";
      } else if ((info?.gradedAttempts ?? 0) > 0 || moduleConsolidation) {
        moduleEvidence.state = "in_progress"; moduleEvidence.scope = "module";
      }
      moduleEvidence.lastEvidenceAt = moduleConsolidation?.lastCorrectAt ?? null;
      subjectAttempts += moduleEvidence.attempts;
      if (moduleEvidence.state !== "no_evidence" && subjectState === "no_evidence")
        subjectState = "in_progress";

      const children = data.topics.filter((t) => t.parentTopicId === root.id);
      for (const catalogSub of catalogModule.subtopics) {
        const childMatches = children.filter((t) =>
          [catalogSub.name["pt-BR"], catalogSub.name["en-US"]].some(
            (name) => normalizeSearchText(name) === normalizeSearchText(t.name),
          ),
        );
        const evidence = out.get(catalogSub.id)!;
        evidence.lessonsCompleted = moduleEvidence.lessonsCompleted;
        evidence.lessonsTotal = moduleEvidence.lessonsTotal;
        if (childMatches.length === 1) {
          const consolidation = data.consolidations.get(childMatches[0]!.id);
          const cards = data.flashcards.filter((c) => c.topicId === childMatches[0]!.id);
          evidence.flashcardsTotal = cards.length;
          evidence.flashcardsDue = cards.filter((c) => Date.parse(c.dueAt) <= now).length;
          if (consolidation) {
            evidence.scope = "subtopic";
            evidence.lastEvidenceAt = consolidation.lastCorrectAt;
            evidence.state = consolidation.consolidated
              ? "consolidated"
              : consolidation.sessions >= 2
                ? "consolidating"
                : "in_progress";
            continue;
          }
        }
        // Inherited evidence: labeled, never precise subtopic mastery.
        if (moduleEvidence.state !== "no_evidence") {
          evidence.state = "in_progress";
          evidence.scope = "module";
          evidence.attempts = moduleEvidence.attempts;
          evidence.distinctQuestions = moduleEvidence.distinctQuestions;
          evidence.lastEvidenceAt = moduleEvidence.lastEvidenceAt;
        }
      }
    }
    const subjectEvidence = out.get(catalogSubject.id)!;
    subjectEvidence.state = subjectState;
    subjectEvidence.scope = subjectState === "no_evidence" ? "none" : "subject";
    subjectEvidence.attempts = subjectAttempts;
  }
  return out;
}
