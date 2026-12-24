/**
 * Slice 4 device-local state: modules whose pre-test ("chute sem
 * medo") the student skipped. Device-local meta per profile
 * (schema_meta is never exported); pretest attempts themselves
 * travel as normal entities. Profile-guarded like every other
 * profile-scoped write (Slice 1 M1).
 */
import { MetaRepository, META_KEYS } from "@study-platform/db";

import { logBestEffortFailure } from "../services/diagnostics-service";
import { captureProfileToken, resolveProfileContext } from "../services/profile-guard";
import { getAppDatabase } from "../services/profile-service";

function parseSkipped(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as unknown;
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((entry): entry is string => typeof entry === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export async function loadPretestSkipped(): Promise<Set<string>> {
  try {
    const ctx = await resolveProfileContext(getAppDatabase, captureProfileToken());
    if (!ctx) return new Set();
    const raw = await new MetaRepository(ctx.driver).get(
      `${META_KEYS.pretestSkippedPrefix}${ctx.profileId}`,
    );
    return parseSkipped(raw);
  } catch (error) {
    logBestEffortFailure("pretest_skipped_read_failed", error);
    return new Set();
  }
}

export async function skipPretest(moduleTopicId: string): Promise<void> {
  const ctx = await resolveProfileContext(getAppDatabase, captureProfileToken());
  if (!ctx) return;
  const meta = new MetaRepository(ctx.driver);
  const key = `${META_KEYS.pretestSkippedPrefix}${ctx.profileId}`;
  const skipped = parseSkipped(await meta.get(key));
  skipped.add(moduleTopicId);
  await meta.set(key, JSON.stringify([...skipped].slice(-500)));
}
