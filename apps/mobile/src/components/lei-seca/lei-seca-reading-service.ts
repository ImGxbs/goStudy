/**
 * Lei seca B+ reading-record persistence: one device-local
 * schema_meta JSON value per profile (never exported), same
 * pattern as calendar-alert-prefs-service / motion-seen-service.
 * The DB/profile imports are dynamic so light surfaces (the
 * Ferramentas tile) and component tests do not pull the profile
 * service into their graph. A failed read means an empty record
 * (first-use hub) — reading progress must never break the screen,
 * and the anti-spoiler exclusion still applies within the session
 * from the in-memory state the section keeps.
 */
import {
  EMPTY_LEI_SECA_READING,
  parseLeiSecaReading,
  type LeiSecaReadingState,
} from "./lei-seca-logic";

let cache: LeiSecaReadingState | null = null;
let cacheProfileId: string | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function metaForActiveProfile() {
  const [{ MetaRepository, META_KEYS }, { getAppDatabase }] = await Promise.all([
    import("@study-platform/db"),
    import("../../services/profile-service"),
  ]);
  const meta = new MetaRepository(await getAppDatabase());
  const activeId = await meta.get(META_KEYS.activeProfileId);
  return {
    meta,
    profileId: activeId || "device",
    key: `${META_KEYS.leiSecaReadingPrefix}${activeId || "device"}`,
  };
}

export async function loadLeiSecaReading(): Promise<LeiSecaReadingState> {
  try {
    const { meta, profileId, key } = await metaForActiveProfile();
    if (cache && cacheProfileId === profileId) return cache;
    cache = parseLeiSecaReading(await meta.get(key));
    cacheProfileId = profileId;
    return cache;
  } catch {
    return cache ?? EMPTY_LEI_SECA_READING;
  }
}

/** Synchronous cache peek (tile/hub first paint); null = not loaded. */
export function peekLeiSecaReading(): LeiSecaReadingState | null {
  return cache;
}

/** Persist and return the new record (cache first, write serialized). */
export function saveLeiSecaReading(state: LeiSecaReadingState): LeiSecaReadingState {
  cache = state;
  const snapshot = state;
  writeChain = writeChain
    .then(async () => {
      const { meta, profileId, key } = await metaForActiveProfile();
      // A profile switch mid-write must not stamp the old
      // profile's reading record onto the new one.
      if (cacheProfileId !== null && profileId !== cacheProfileId) return;
      cacheProfileId = profileId;
      await meta.set(key, JSON.stringify(snapshot));
    })
    .catch(() => undefined);
  return state;
}
