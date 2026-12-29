/**
 * Lembretes C: default reminder offset for NEW tasks.
 *
 * One portable per-profile preference (`taskReminderDefault`,
 * additive .studyprofile key — older files simply lack it and
 * older apps ignore it on import; no schema migration). The
 * default stays "none" until the student picks otherwise in the
 * Lembretes adjustments drawer: existing tasks always keep the
 * offset they were created with, only the new-task form starts
 * pre-marked. Writes go through the profile guard (M1).
 */
import { nowIso } from "@study-platform/core";
import { PreferencesRepository } from "@study-platform/db";

import { REMINDER_OFFSETS, type ReminderOffset } from "./planning-logic";
import { captureProfileToken, resolveProfileContext } from "./profile-guard";
import { getAppDatabase, getThisDeviceId } from "./profile-service";

const KEY = "taskReminderDefault";

export function parseTaskReminderDefault(value: unknown): ReminderOffset {
  return REMINDER_OFFSETS.includes(value as ReminderOffset) ? (value as ReminderOffset) : "none";
}

export async function loadTaskReminderDefault(): Promise<ReminderOffset> {
  try {
    const ctx = await resolveProfileContext(getAppDatabase);
    if (!ctx) return "none";
    const preference = await new PreferencesRepository(ctx.driver).get(ctx.profileId, KEY);
    return parseTaskReminderDefault(preference?.value);
  } catch {
    return "none";
  }
}

export async function saveTaskReminderDefault(offset: ReminderOffset): Promise<ReminderOffset> {
  const parsed = parseTaskReminderDefault(offset);
  const ctx = await resolveProfileContext(getAppDatabase, captureProfileToken());
  if (ctx) {
    await new PreferencesRepository(ctx.driver).set({
      profileId: ctx.profileId,
      key: KEY,
      value: parsed,
      updatedAt: nowIso(),
      originDeviceId: getThisDeviceId() ?? "unknown-device",
    });
  }
  return parsed;
}
