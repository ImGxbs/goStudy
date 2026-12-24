/**
 * Pre-APK M8-lite — versioned loaders.
 *
 * A loader gate stamps every load with (sequence, profile
 * generation). Only the latest load for the still-current profile
 * may land: a slow focus-load resolving after a newer refresh, or
 * after a profile switch, is discarded instead of overwriting
 * fresher/other-profile data. The snapshot cache serves the last
 * landed data immediately on remount (cached snapshot first), keyed
 * by profile so another profile's snapshot is never shown, and is
 * cleared whenever the profile generation changes.
 */
import {
  captureProfileToken,
  currentProfileGeneration,
  subscribeProfileGeneration,
} from "../services/profile-guard";

export interface LoaderToken {
  sequence: number;
  profileGeneration: number;
  profileId: string | null;
}

export interface LoaderGate {
  begin(): LoaderToken;
  isCurrent(token: LoaderToken): boolean;
  invalidate(): void;
}

export function createLoaderGate(): LoaderGate {
  let sequence = 0;
  return {
    begin() {
      sequence += 1;
      const profile = captureProfileToken();
      return {
        sequence,
        profileGeneration: profile.generation,
        profileId: profile.profileId,
      };
    },
    isCurrent(token) {
      return token.sequence === sequence && token.profileGeneration === currentProfileGeneration();
    },
    invalidate() {
      sequence += 1;
    },
  };
}

/* Cached snapshot first ---------------------------------------------- */

const snapshotCache = new Map<string, unknown>();
let cacheSubscribed = false;

function ensureCacheSubscription(): void {
  if (cacheSubscribed) return;
  cacheSubscribed = true;
  subscribeProfileGeneration(() => {
    snapshotCache.clear();
  });
}

function cacheKey(key: string): string {
  const profile = captureProfileToken();
  return `${profile.profileId ?? "none"}:${key}`;
}

export function getLoaderSnapshot<T>(key: string): T | null {
  ensureCacheSubscription();
  const value = snapshotCache.get(cacheKey(key));
  return value === undefined ? null : (value as T);
}

export function setLoaderSnapshot<T>(key: string, value: T): void {
  ensureCacheSubscription();
  snapshotCache.set(cacheKey(key), value);
}

export function clearLoaderSnapshots(): void {
  snapshotCache.clear();
}
