/**
 * Device-local persistence for Refinement 1 R1.1/R1.2: the guided
 * "Estudar agora" session and the unified continue-where-I-left
 * resume pointer, in schema_meta per profile (never exported).
 * Kept dependency-light (profile-service + db meta only) so content,
 * practice and flashcard flows can save resume without import cycles.
 *
 * M1: the profile token is captured at call time and the write goes
 * through the guarded driver, so a queued write can never land in
 * another profile; the queue is registered as a profile-switch
 * drain so pending writes flush before the generation bump.
 */
import { logBestEffortFailure } from "../services/diagnostics-service";
import { MetaRepository, META_KEYS } from "@study-platform/db";

import {
  captureProfileToken,
  registerProfileDrain,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase } from "../services/profile-service";
import { createWriteChain } from "../store/section-state-logic";
import {
  parseGuidedSession,
  parseResumeState,
  type GuidedSession,
  type ResumeState,
} from "./refinement-logic";

async function metaContext(token: ProfileToken = captureProfileToken()): Promise<{
  meta: MetaRepository;
  profileId: string;
} | null> {
  try {
    const ctx = await resolveProfileContext(getAppDatabase, token);
    if (!ctx) return null;
    return { meta: new MetaRepository(ctx.driver), profileId: ctx.profileId };
  } catch (error) {
    logBestEffortFailure("resume_context_failed", error);
    return null;
  }
}

export async function loadGuidedSessionRaw(token?: ProfileToken): Promise<GuidedSession | null> {
  const ctx = await metaContext(token);
  if (!ctx) return null;
  return parseGuidedSession(await ctx.meta.get(`${META_KEYS.guidedSessionPrefix}${ctx.profileId}`));
}

// Writes are serialized in call order (see createWriteChain): the
// UI saves on every answer/keystroke without awaiting, and a slow
// earlier write must never overwrite a newer position or resurrect
// a cleared pointer. The token is captured at call time so a
// profile switch mid-queue cannot redirect the write — it either
// drains before the switch or aborts as stale.
const enqueueWrite = createWriteChain();
let writeTail: Promise<void> = Promise.resolve();

function enqueue(
  token: ProfileToken,
  work: (ctx: NonNullable<Awaited<ReturnType<typeof metaContext>>>) => Promise<void>,
): Promise<void> {
  const ctxPromise = metaContext(token);
  const result = enqueueWrite(async () => {
    const ctx = await ctxPromise;
    if (!ctx) return;
    await work(ctx);
  });
  writeTail = result.catch(() => undefined);
  return result;
}

// M1: profile switching drains this queue before bumping the
// generation, so the last resume position of the old profile lands.
registerProfileDrain(() => flushPendingResume());

export function saveGuidedSession(
  session: GuidedSession | null,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  return enqueue(token, async (ctx) => {
    await ctx.meta.set(
      `${META_KEYS.guidedSessionPrefix}${ctx.profileId}`,
      session ? JSON.stringify(session) : "",
    );
  });
}

export async function loadResumeStateRaw(token?: ProfileToken): Promise<ResumeState | null> {
  const ctx = await metaContext(token);
  if (!ctx) return null;
  return parseResumeState(await ctx.meta.get(`${META_KEYS.resumeStatePrefix}${ctx.profileId}`));
}

export function saveResumeState(
  resume: ResumeState | null,
  token: ProfileToken = captureProfileToken(),
): Promise<void> {
  return enqueue(token, async (ctx) => {
    await ctx.meta.set(
      `${META_KEYS.resumeStatePrefix}${ctx.profileId}`,
      resume ? JSON.stringify(resume) : "",
    );
  });
}

/**
 * Fire-and-forget variant for UI progress callbacks. Perf:
 * coalesced latest-only — typing a draft fired one SQLite write
 * per keystroke through the queue. Calls within 400ms collapse to
 * the newest value; the profile-switch drain flushes any pending
 * value first, so nothing is lost on switch/kill-after-drain.
 */
let pendingResume: { value: ResumeState | null; timer: ReturnType<typeof setTimeout> } | null =
  null;

function flushPendingResume(): Promise<void> {
  if (!pendingResume) return writeTail;
  clearTimeout(pendingResume.timer);
  const { value } = pendingResume;
  pendingResume = null;
  return saveResumeState(value).catch((error) =>
    logBestEffortFailure("resume_state_save_failed", error),
  );
}

export function saveResumeStateSoon(resume: ResumeState | null): void {
  if (pendingResume) clearTimeout(pendingResume.timer);
  pendingResume = {
    value: resume,
    timer: setTimeout(() => void flushPendingResume(), 400),
  };
}

export function saveGuidedSessionSoon(session: GuidedSession | null): void {
  void saveGuidedSession(session).catch((error) =>
    logBestEffortFailure("guided_session_save_failed", error),
  );
}
