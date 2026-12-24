/**
 * Refinement 2 Slice B application service (R2.1/R2.13/R2.15).
 *
 * - ENEM mock preparation draws from the local bank first, then
 *   fills deficient areas keylessly from the expanded official bank
 *   (banca enem_inep, area-filtered) and the ENEM API — never AI,
 *   never a key, never off-area padding. A short area stays short
 *   and the coverage record says so.
 * - Each mock part is a normal Exam entity (answers, snapshots,
 *   history and the R1.6 goal estimate reuse Stage 5 machinery);
 *   the mock record linking parts/essay/TRI result is a portable
 *   preference. Day 2's exam is created only when day 2 starts, so
 *   its official timer starts then and the mock survives restarts
 *   between days.
 * - SISU simulations and match best times are portable preferences;
 *   SISU cutoffs are user-entered only (approved Q6).
 * No schema or .studyprofile format-version change.
 */
import * as Crypto from "expo-crypto";

import {
  normalizeSearchText,
  nowIso,
  PREFERENCE_KEYS,
  uuidv7,
  type EssaySubmission,
  type Locale,
  type Question,
  type Subject,
} from "@study-platform/core";
import { PreferencesRepository } from "@study-platform/db";
import { ENEM_AREA_FOR_MATERIA, type QuestionCandidate } from "@study-platform/discovery";

import { catalogSubjectForProfileSubject } from "../catalog/auto-track-logic";
import { catalogName, subjectById } from "../catalog/catalog-logic";
import { dedupQuestions } from "../catalog/module-prep-logic";
import { existingExternalIds } from "../services/discovery-logic";
import { logBestEffortFailure } from "../services/diagnostics-service";
import { saveQuestionCandidates, searchQuestionsOnline } from "../services/discovery-service";
import { loadFlaggedDedupKeys } from "../services/learning-service";
import { isNetworkFillBlocked } from "../services/data-saver-service";
import { NETWORK_BUDGETS, startNetworkOperation } from "../services/network-deadline";
import {
  abandonExamById,
  createExamWithQuestions,
  examEntries,
  finishExamById,
  gradeFlashcard,
  loadPracticeData,
} from "../services/learning-service";
import { getAppDatabase, getThisDeviceId } from "../services/profile-service";
import {
  assertProfileTokenCurrent,
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import {
  activeEnemMock,
  datasetAreaValue,
  drawEnemMock,
  enemMockPool,
  enemPoolCounts,
  enemTargetPerArea,
  normalizeEnemArea,
  parseEnemMocks,
  parseMatchBestTimes,
  parseSisuSimulations,
  recordMatchBestTime,
  triEstimate,
  upsertEnemMock,
  ENEM_AREAS,
  ENEM_DAY_AREAS,
  ENEM_DAY_TIME_LIMIT_SECONDS,
  QUICK_MOCK_TIME_LIMIT_SECONDS,
  type EnemArea,
  type EnemMockKind,
  type EnemMockRecord,
  type EnemMockStructure,
  type MatchBestTimes,
  type SisuSimulation,
  type TriAreaInput,
} from "./refinement2b-logic";

const randomBytes = (length: number) => Crypto.getRandomBytes(length);
const newId = () => uuidv7(Date.now(), randomBytes(10));

const MAX_ENEM_API_CALLS = 6;
const ENEM_API_YEARS = [2023, 2022, 2021, 2020, 2019, 2018];

/** Representative catalog subject per area (save target + naming). */
const AREA_REPRESENTATIVE: Record<EnemArea, string> = {
  linguagens: "portugues",
  "ciencias-humanas": "historia",
  "ciencias-natureza": "fisica",
  matematica: "matematica",
};

/* Preference plumbing --------------------------------------------------- */

async function context(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return { ...ctx, deviceId: getThisDeviceId() ?? "unknown-device" };
}

async function getPreference(
  key: string,
  token: ProfileToken = captureProfileToken(),
): Promise<unknown> {
  const ctx = await context(token);
  if (!ctx) return null;
  const preferences = await new PreferencesRepository(ctx.driver).listForProfile(ctx.profileId);
  return preferences.find((entry) => entry.key === key)?.value ?? null;
}

async function setPreference(
  key: string,
  value: unknown,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  const ctx = await context(token);
  if (!ctx) return;
  await new PreferencesRepository(ctx.driver).set({
    profileId: ctx.profileId,
    key,
    value,
    updatedAt: nowIso(),
    originDeviceId: ctx.deviceId,
  });
}

export async function loadEnemMocks(token?: ProfileToken): Promise<EnemMockRecord[]> {
  return parseEnemMocks(await getPreference(PREFERENCE_KEYS.enemMocks, token));
}

async function saveEnemMock(
  record: EnemMockRecord,
  token: ProfileToken = captureProfileToken(),
): Promise<EnemMockRecord> {
  const mocks = await loadEnemMocks(token);
  await setPreference(PREFERENCE_KEYS.enemMocks, upsertEnemMock(mocks, record), token);
  return record;
}

export async function loadSisuSimulations(token?: ProfileToken): Promise<SisuSimulation[]> {
  return parseSisuSimulations(await getPreference(PREFERENCE_KEYS.sisuSimulations, token));
}

export async function saveSisuSimulation(
  simulation: Omit<SisuSimulation, "id" | "createdAt">,
): Promise<SisuSimulation[]> {
  const token = captureProfileToken();
  const entry: SisuSimulation = { ...simulation, id: newId(), createdAt: nowIso() };
  const next = [entry, ...(await loadSisuSimulations(token))].slice(0, 30);
  await setPreference(PREFERENCE_KEYS.sisuSimulations, next, token);
  return next;
}

export async function deleteSisuSimulation(id: string): Promise<SisuSimulation[]> {
  const token = captureProfileToken();
  const next = (await loadSisuSimulations(token)).filter((entry) => entry.id !== id);
  await setPreference(PREFERENCE_KEYS.sisuSimulations, next, token);
  return next;
}

export async function loadMatchBestTimes(token?: ProfileToken): Promise<MatchBestTimes> {
  return parseMatchBestTimes(await getPreference(PREFERENCE_KEYS.matchBestTimes, token));
}

/**
 * Persist a finished match round: best time (timed only) and wrong
 * pairs return to review sooner — each wrongly-paired card is
 * graded "again" once, so it becomes due in ~10 minutes under the
 * existing SM-2 rules instead of waiting for its old interval.
 */
export async function finishMatchRound(input: {
  deckKey: string;
  seconds: number;
  pairs: number;
  timed: boolean;
  wrongCardIds: readonly string[];
}): Promise<{ bestTimes: MatchBestTimes; isNewBest: boolean }> {
  const token = captureProfileToken();
  const current = await loadMatchBestTimes(token);
  const { bestTimes, isNewBest } = recordMatchBestTime(current, input.deckKey, {
    seconds: input.seconds,
    pairs: input.pairs,
    timed: input.timed,
    achievedAt: nowIso(),
  });
  if (isNewBest) await setPreference(PREFERENCE_KEYS.matchBestTimes, bestTimes, token);
  for (const cardId of new Set(input.wrongCardIds)) {
    assertProfileTokenCurrent(token);
    await gradeFlashcard(cardId, "again").catch((error) =>
      logBestEffortFailure("essay_flashcard_grade_failed", error),
    );
  }
  return { bestTimes, isNewBest };
}

/* Area classification ----------------------------------------------------- */

/** Profile subject id -> ENEM area, via the catalog discipline. */
export function subjectAreaMap(subjects: readonly Subject[]): Map<string, EnemArea | null> {
  const map = new Map<string, EnemArea | null>();
  for (const subject of subjects) {
    const catalog = catalogSubjectForProfileSubject(subject.name);
    map.set(subject.id, normalizeEnemArea(catalog?.enemDiscipline ?? null));
  }
  return map;
}

function candidateArea(candidate: QuestionCandidate): EnemArea | null {
  const declared = normalizeEnemArea(candidate.area ?? null);
  if (declared) return declared;
  for (const materia of candidate.subjects ?? []) {
    if (materia === "matematica") return "matematica";
    const area = normalizeEnemArea(ENEM_AREA_FOR_MATERIA[materia] ?? null);
    if (area) return area;
  }
  return null;
}

/* Mock preparation -------------------------------------------------------- */

export type EnemPreparePhase = "pool" | "expanded" | "enem" | "ready";
export interface EnemPrepareProgress {
  phase: EnemPreparePhase;
  area: EnemArea | null;
  have: number;
  target: number;
}

export interface EnemExamNames {
  day1: string;
  day2: string;
  single: string;
  quick: string;
}

function representativeTarget(
  subjects: readonly Subject[],
  area: EnemArea,
  locale: Locale,
): { subjectId: string | null; subjectName: string } {
  const catalog = subjectById(AREA_REPRESENTATIVE[area]);
  const name = catalog ? catalogName(catalog.name, locale) : area;
  const existing =
    subjects.find((subject) => normalizeSearchText(subject.name) === normalizeSearchText(name)) ??
    subjects.find(
      (subject) =>
        normalizeEnemArea(catalogSubjectForProfileSubject(subject.name)?.enemDiscipline ?? null) ===
        area,
    );
  // No profile subject for the area yet: find-or-create the
  // representative ENEM subject so the mock works standalone
  // (automation-first; the subject is a real ENEM subject).
  return { subjectId: existing?.id ?? null, subjectName: existing?.name ?? name };
}

/**
 * Prepare and start an ENEM mock (full two-day/single or quick).
 * Local bank first; deficient areas fill from the expanded official
 * bank (enem_inep) then the ENEM API, bounded and sequential.
 * Returns the persisted record; `partial` + coverage are honest
 * when sources cannot fill an area. Null only with no profile.
 */
export async function prepareEnemMock(input: {
  kind: EnemMockKind;
  structure: EnemMockStructure;
  locale: Locale;
  names: EnemExamNames;
  onProgress?: (progress: EnemPrepareProgress) => void;
  signal?: AbortSignal;
}): Promise<EnemMockRecord | null> {
  const token = captureProfileToken();
  const operation = startNetworkOperation({
    totalMs: NETWORK_BUDGETS.enemMockPrepare,
    token,
    parentSignal: input.signal,
  });
  try {
    return await prepareEnemMockWithinBudget(input, operation);
  } finally {
    operation.dispose();
  }
}

async function prepareEnemMockWithinBudget(
  input: Parameters<typeof prepareEnemMock>[0],
  operation: ReturnType<typeof startNetworkOperation>,
): Promise<EnemMockRecord | null> {
  const token = operation.token;
  const practice = await loadPracticeData();
  if (!practice) return null;
  const targets = enemTargetPerArea(input.kind);
  const totalTarget = ENEM_AREAS.reduce((sum, area) => sum + targets[area], 0);
  const seed = `enem-mock:${input.kind}:${Date.now()}`;

  let subjects = practice.subjects;
  let questions = practice.questions;
  // Counts/draw see only official drawable deduped material;
  // `questions` stays the full bank for fill dedup exclusion.
  let eligible = enemMockPool(questions);
  let counts = enemPoolCounts(eligible, subjectAreaMap(subjects));
  const haveTotal = () =>
    ENEM_AREAS.reduce((sum, area) => sum + Math.min(counts[area], targets[area]), 0);
  input.onProgress?.({ phase: "pool", area: null, have: haveTotal(), target: totalTarget });

  const deficient = ENEM_AREAS.filter((area) => counts[area] < targets[area]);
  // Slice 3 data saver: Wi-Fi-only fills draw the mock locally.
  if (deficient.length > 0 && !(await isNetworkFillBlocked())) {
    const flagged = await loadFlaggedDedupKeys();
    const existingPrompts = new Set([
      ...questions.map((q) => normalizeSearchText(q.prompt)),
      ...flagged.prompts,
    ]);
    const bankedIds = new Set([...existingExternalIds(questions), ...flagged.externalIds]);

    /* 1) Expanded official bank, one area query per deficient area. */
    for (const area of deficient) {
      if (operation.expired()) break;
      const need = targets[area] - counts[area];
      input.onProgress?.({ phase: "expanded", area, have: haveTotal(), target: totalTarget });
      try {
        const result = await searchQuestionsOnline(
          "expanded-bank",
          {
            count: Math.min(60, need + 15),
            bancas: ["enem_inep"],
            // Matemática rows declare materia, not area (verified live).
            area: area === "matematica" ? null : datasetAreaValue(area),
            materia: area === "matematica" ? "matematica" : null,
            formato: "multipla_escolha",
            seed: `${seed}:${area}`,
            excludeExternalIds: [...bankedIds],
          },
          operation.signal,
          { totalTimeoutMs: Math.min(operation.remainingMs(), 100_000) },
        );
        const matching = result.candidates.filter((candidate) => candidateArea(candidate) === area);
        // Cache a small surplus too: the next mock draws locally/offline.
        const picked = dedupQuestions(
          matching,
          existingPrompts,
          Math.min(60, need + 15),
          bankedIds,
        );
        if (picked.length > 0) {
          const target = representativeTarget(subjects, area, input.locale);
          assertProfileTokenCurrent(token);
          await saveQuestionCandidates(picked, {
            subjectId: target.subjectId,
            subjectName: target.subjectName,
            topicId: null,
            topicName: null,
          });
          for (const candidate of picked) {
            existingPrompts.add(normalizeSearchText(candidate.prompt));
            bankedIds.add(candidate.externalId);
          }
          counts = { ...counts, [area]: counts[area] + picked.length };
        }
      } catch (error) {
        if (operation.deadline.reason() === "parent") throw error;
        logBestEffortFailure("enem_mock_fill_expanded_failed", error);
        /* best-effort: ENEM API / partial below */
      }
    }

    /* 2) ENEM API per still-deficient discipline (bounded paging). */
    let enemCalls = 0;
    for (const area of ENEM_AREAS) {
      if (counts[area] >= targets[area] || enemCalls >= MAX_ENEM_API_CALLS) continue;
      input.onProgress?.({ phase: "enem", area, have: haveTotal(), target: totalTarget });
      const year = ENEM_API_YEARS[Math.abs(seed.length + area.length) % ENEM_API_YEARS.length]!;
      for (const offset of [0, 20, 40]) {
        if (counts[area] >= targets[area] || enemCalls >= MAX_ENEM_API_CALLS || operation.expired())
          break;
        enemCalls += 1;
        try {
          const result = await searchQuestionsOnline(
            "enem",
            {
              count: 20,
              year,
              discipline: area,
              offset,
            },
            operation.signal,
            { totalTimeoutMs: Math.min(operation.remainingMs(), 30_000) },
          );
          const picked = dedupQuestions(
            result.candidates,
            existingPrompts,
            targets[area] - counts[area] + 5,
            bankedIds,
          );
          if (picked.length === 0) continue;
          const target = representativeTarget(subjects, area, input.locale);
          assertProfileTokenCurrent(token);
          await saveQuestionCandidates(picked, {
            subjectId: target.subjectId,
            subjectName: target.subjectName,
            topicId: null,
            topicName: null,
          });
          for (const candidate of picked) {
            existingPrompts.add(normalizeSearchText(candidate.prompt));
            bankedIds.add(candidate.externalId);
          }
          counts = { ...counts, [area]: counts[area] + picked.length };
        } catch (error) {
          if (operation.deadline.reason() === "parent") throw error;
          logBestEffortFailure("enem_mock_fill_enem_failed", error);
          break;
        }
      }
    }

    const reloaded = await loadPracticeData();
    if (reloaded) {
      subjects = reloaded.subjects;
      questions = reloaded.questions;
      eligible = enemMockPool(questions);
    }
  }

  const draw = drawEnemMock(eligible, subjectAreaMap(subjects), input.kind, seed);
  input.onProgress?.({
    phase: "ready",
    area: null,
    have: draw.questions.length,
    target: totalTarget,
  });
  if (draw.questions.length === 0) return null;

  const byDay = (day: 1 | 2) =>
    draw.questions.filter((q) =>
      ENEM_DAY_AREAS[day].includes(draw.areaByQuestionId[q.id] as EnemArea),
    );
  const record: EnemMockRecord = {
    id: newId(),
    kind: input.kind,
    structure: input.kind === "quick" ? "single" : input.structure,
    status: "in_progress",
    examIds: { day1: null, day2: null, single: null },
    questionIds: { day1: [], day2: [], single: [] },
    areaByQuestionId: draw.areaByQuestionId,
    coverage: draw.coverage,
    partial: draw.partial,
    startedAt: nowIso(),
    finishedAt: null,
    essaySubmissionId: null,
    essayScore: null,
    result: null,
  };

  if (record.structure === "two-day") {
    const day1 = byDay(1);
    const day2 = byDay(2);
    record.questionIds.day1 = day1.map((q) => q.id);
    record.questionIds.day2 = day2.map((q) => q.id);
    assertProfileTokenCurrent(token);
    const created = await createExamWithQuestions({
      name: input.names.day1,
      subjectIds: [...new Set(day1.map((q) => q.subjectId))],
      questionIds: record.questionIds.day1,
      timeLimitSeconds: ENEM_DAY_TIME_LIMIT_SECONDS[1],
    });
    record.examIds.day1 = created.exam.id;
  } else {
    record.questionIds.single = draw.questions.map((q) => q.id);
    assertProfileTokenCurrent(token);
    const created = await createExamWithQuestions({
      name: input.kind === "quick" ? input.names.quick : input.names.single,
      subjectIds: [...new Set(draw.questions.map((q) => q.subjectId))],
      questionIds: record.questionIds.single,
      timeLimitSeconds:
        input.kind === "quick"
          ? QUICK_MOCK_TIME_LIMIT_SECONDS
          : ENEM_DAY_TIME_LIMIT_SECONDS[1] + ENEM_DAY_TIME_LIMIT_SECONDS[2],
    });
    record.examIds.single = created.exam.id;
  }
  return saveEnemMock(record, token);
}

/** Start day 2 (creates its exam now, so the official timer starts). */
export async function startEnemDay2(
  record: EnemMockRecord,
  examName: string,
  questions: readonly Question[],
): Promise<EnemMockRecord> {
  const token = captureProfileToken();
  if (record.examIds.day2) return record;
  const byId = new Map(questions.map((q) => [q.id, q]));
  const day2 = record.questionIds.day2
    .map((id) => byId.get(id))
    .filter((q): q is Question => Boolean(q));
  assertProfileTokenCurrent(token);
  const created = await createExamWithQuestions({
    name: examName,
    subjectIds: [...new Set(day2.map((q) => q.subjectId))],
    questionIds: day2.map((q) => q.id),
    timeLimitSeconds: ENEM_DAY_TIME_LIMIT_SECONDS[2],
  });
  return saveEnemMock(
    {
      ...record,
      status: "in_progress",
      examIds: { ...record.examIds, day2: created.exam.id },
      questionIds: { ...record.questionIds, day2: day2.map((q) => q.id) },
    },
    token,
  );
}

async function computeResult(record: EnemMockRecord): Promise<EnemMockRecord> {
  const examIds = [record.examIds.day1, record.examIds.day2, record.examIds.single].filter(
    (id): id is string => Boolean(id),
  );
  const inputs = new Map<
    EnemArea,
    { area: EnemArea; outcomes: TriAreaInput["outcomes"][number][] }
  >(ENEM_AREAS.map((area) => [area, { area, outcomes: [] }]));
  for (const examId of examIds) {
    const entries = await examEntries(examId).catch((error) => {
      logBestEffortFailure("enem_mock_entries_read_failed", error);
      return [];
    });
    for (const entry of entries) {
      const area = record.areaByQuestionId[entry.question.id];
      if (!area) continue;
      inputs.get(area)?.outcomes.push({
        difficulty: entry.question.difficulty,
        isCorrect: entry.attempt?.isCorrect === true,
      });
    }
  }
  const result = triEstimate([...inputs.values()], record.essayScore);
  return { ...record, result };
}

/**
 * Finish one part. Day 1 of a two-day mock moves to awaiting_day2
 * (answers stay hidden until the whole mock finishes); finishing
 * day 2 / single / quick computes the TRI estimate and finishes.
 */
export async function finishEnemPart(
  record: EnemMockRecord,
  part: "day1" | "day2" | "single",
): Promise<EnemMockRecord> {
  const token = captureProfileToken();
  const examId = record.examIds[part];
  if (examId)
    await finishExamById(examId).catch((error) =>
      logBestEffortFailure("enem_mock_finish_exam_failed", error),
    );
  assertProfileTokenCurrent(token);
  if (part === "day1" && record.structure === "two-day") {
    return saveEnemMock({ ...record, status: "awaiting_day2" }, token);
  }
  const finished = await computeResult({
    ...record,
    status: "finished",
    finishedAt: nowIso(),
  });
  return saveEnemMock(finished, token);
}

/** Link a corrected R1.9 essay to the mock's essay slot. */
export async function attachEssayToMock(
  record: EnemMockRecord,
  essay: EssaySubmission,
): Promise<EnemMockRecord> {
  const token = captureProfileToken();
  const score = essay.correction?.total ?? null;
  let next: EnemMockRecord = {
    ...record,
    essaySubmissionId: essay.id,
    essayScore: score,
  };
  if (next.status === "finished" && next.result) {
    next = await computeResult(next);
  }
  return saveEnemMock(next, token);
}

export async function abandonEnemMock(record: EnemMockRecord): Promise<EnemMockRecord> {
  const token = captureProfileToken();
  for (const examId of [record.examIds.day1, record.examIds.day2, record.examIds.single]) {
    if (examId)
      await abandonExamById(examId).catch((error) =>
        logBestEffortFailure("enem_mock_abandon_exam_failed", error),
      );
  }
  return saveEnemMock({ ...record, status: "abandoned", finishedAt: nowIso() }, token);
}

export { activeEnemMock };
