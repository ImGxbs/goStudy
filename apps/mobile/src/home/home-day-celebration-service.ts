/**
 * Pilot A "Seu dia" completion celebration persistence.
 *
 * The lightest correct store: one device-local `schema_meta` date
 * key per profile (same pattern as achievements/module-prep state).
 * It is presentation state — "this device already celebrated
 * today" — so it must never travel in .studyprofile export, which
 * rules out profile preferences; no AsyncStorage dependency exists
 * in the app and none was added. The Home loads it alongside the
 * rest of its focus data and passes the verdict to HomeDayHero;
 * marking happens when the celebration actually plays (or renders
 * as the reduced-motion static seal), so later Home visits the
 * same day stay calm and the next day can celebrate again.
 */
import { MetaRepository, META_KEYS } from "@study-platform/db";

import { getAppDatabase } from "../services/profile-service";

async function celebratedKey(meta: MetaRepository): Promise<string> {
  const activeId = await meta.get(META_KEYS.activeProfileId);
  return `${META_KEYS.homeDayCelebratedPrefix}${activeId || "device"}`;
}

/** Date key of the last celebration for the active profile, or null. */
export async function loadHomeDayCelebratedDateKey(): Promise<string | null> {
  const meta = new MetaRepository(await getAppDatabase());
  const value = await meta.get(await celebratedKey(meta));
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** Record that today's completion celebration already played. */
export async function markHomeDayCelebrated(dateKey: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
  const meta = new MetaRepository(await getAppDatabase());
  await meta.set(await celebratedKey(meta), dateKey);
}
