/**
 * Calendar A alert preferences persistence: one device-local
 * schema_meta JSON value per profile (never exported), same
 * pattern as motion-seen-service. The DB/profile imports are
 * dynamic so light surfaces and component tests do not pull the
 * profile service into their graph. A failed read means defaults
 * (alerts on) — the planner's 1/day budget still applies.
 */
import {
  DEFAULT_CALENDAR_ALERT_PREFS,
  parseCalendarAlertPrefs,
  type CalendarAlertPrefs,
} from "./calendar-a-logic";

let cache: CalendarAlertPrefs | null = null;
let cacheProfileId: string | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function metaForActiveProfile() {
  const [{ MetaRepository, META_KEYS }, { getAppDatabase }] = await Promise.all([
    import("@study-platform/db"),
    import("../services/profile-service"),
  ]);
  const meta = new MetaRepository(await getAppDatabase());
  const activeId = await meta.get(META_KEYS.activeProfileId);
  return {
    meta,
    profileId: activeId || "device",
    key: `${META_KEYS.calendarAlertPrefsPrefix}${activeId || "device"}`,
  };
}

export async function loadCalendarAlertPrefs(): Promise<CalendarAlertPrefs> {
  try {
    const { meta, profileId, key } = await metaForActiveProfile();
    if (cache && cacheProfileId === profileId) return cache;
    cache = parseCalendarAlertPrefs(await meta.get(key));
    cacheProfileId = profileId;
    return cache;
  } catch {
    return cache ?? DEFAULT_CALENDAR_ALERT_PREFS;
  }
}

/** Persist and return the new prefs (cache first, write serialized). */
export function saveCalendarAlertPrefs(prefs: CalendarAlertPrefs): CalendarAlertPrefs {
  cache = prefs;
  writeChain = writeChain
    .then(async () => {
      const { meta, profileId, key } = await metaForActiveProfile();
      if (cacheProfileId !== null && profileId !== cacheProfileId) return;
      cacheProfileId = profileId;
      await meta.set(key, JSON.stringify(prefs));
    })
    .catch(() => undefined);
  return prefs;
}
