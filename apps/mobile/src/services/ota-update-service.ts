/**
 * OTA patch service (Gabriel, 2026-12-30).
 *
 * checkAutomatically is NEVER in app.json: this service owns the
 * policy — throttled, Wi-Fi/Ethernet only for automatic checks
 * (data-saver respected), download in background, apply on next
 * launch, dismissible notice in the Offline card, never a modal
 * or gate. A patch that fails to launch falls back to the
 * embedded bundle (expo-updates emergency launch) and the server
 * can also publish a rollback directive. Expo Go: unavailable,
 * silently.
 */
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Directory, File, Paths } from "expo-file-system";
import * as Updates from "expo-updates";

import { getPackNetworkState } from "./data-saver-service";
import { logBestEffortFailure } from "./diagnostics-service";
import {
  isOtaUrlConfigured,
  otaAutoCheckDecision,
  otaRestartAvailable,
  otaUnavailableStatus,
  resolveAvailableUpdateId,
  type OtaStatus,
} from "./ota-update-logic";

export interface OtaSnapshot {
  status: OtaStatus;
  /** Update seen by a peek, not yet downloaded (offer sheet A). */
  availableUpdateId: string | null;
  /** Update id ready to apply on next launch, if any. */
  pendingUpdateId: string | null;
  dismissedUpdateId: string | null;
  currentUpdateId: string | null;
  runtimeVersion: string | null;
  isEmbeddedLaunch: boolean;
  /** Downloaded patch waiting: Reiniciar agora can apply it. */
  restartAvailable: boolean;
}

interface OtaState {
  lastCheckedAtMs: number | null;
  pendingUpdateId: string | null;
  dismissedUpdateId: string | null;
  /** Discovered patch not yet downloaded; persisted so the
   * offer survives a restart inside the throttle window. */
  availableUpdateId: string | null;
  /** Runtime the pending patch was downloaded under. */
  pendingRuntimeVersion: string | null;
}

const EMPTY_STATE: OtaState = {
  lastCheckedAtMs: null,
  pendingUpdateId: null,
  dismissedUpdateId: null,
  availableUpdateId: null,
  pendingRuntimeVersion: null,
};

let status: OtaStatus = "idle";
let availableUpdateId: string | null = null;
/** Cold-launch discovery: first peek of the process always runs. */
let peekedThisLaunch = false;
/**
 * QA 2026-12-31: peek, Baixar agora fetch and manual check
 * share one serial queue — check+fetch never run concurrently
 * in expo-updates, state writes never interleave, and a manual
 * tap during an automatic peek still downloads afterwards
 * instead of joining the peek and losing the download.
 */
let queue: Promise<unknown> = Promise.resolve();
let peekQueued: Promise<OtaSnapshot> | null = null;

let queueBusy = 0;
function enqueue(op: () => Promise<OtaSnapshot>): Promise<OtaSnapshot> {
  queueBusy += 1;
  const run = queue.then(op, op).finally(() => {
    queueBusy -= 1;
  });
  queue = run.catch(() => undefined);
  return run;
}
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeOta(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function stateFile(): File {
  const dir = new Directory(Paths.document, "ota");
  if (!dir.exists) dir.create({ intermediates: true });
  return new File(dir, "state.json");
}

function loadState(): OtaState {
  try {
    const file = stateFile();
    if (!file.exists) return EMPTY_STATE;
    const raw = JSON.parse(file.textSync()) as Partial<OtaState>;
    return {
      lastCheckedAtMs: typeof raw.lastCheckedAtMs === "number" ? raw.lastCheckedAtMs : null,
      pendingUpdateId: typeof raw.pendingUpdateId === "string" ? raw.pendingUpdateId : null,
      dismissedUpdateId: typeof raw.dismissedUpdateId === "string" ? raw.dismissedUpdateId : null,
      availableUpdateId: typeof raw.availableUpdateId === "string" ? raw.availableUpdateId : null,
      pendingRuntimeVersion:
        typeof raw.pendingRuntimeVersion === "string" ? raw.pendingRuntimeVersion : null,
    };
  } catch {
    return EMPTY_STATE;
  }
}

function saveState(state: OtaState): void {
  try {
    stateFile().write(JSON.stringify(state));
  } catch (error) {
    logBestEffortFailure("ota_state_save_failed", error);
  }
}

function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

function configuredUrl(): string | null {
  const updates = Constants.expoConfig?.updates as { url?: string } | undefined;
  return updates?.url ?? null;
}

export function loadOtaSnapshot(): OtaSnapshot {
  const state = loadState();
  return {
    status,
    availableUpdateId: resolveAvailableUpdateId({
      persistedId: availableUpdateId ?? state.availableUpdateId,
      currentUpdateId: Updates.updateId,
      pendingUpdateId: state.pendingUpdateId,
    }),
    pendingUpdateId: state.pendingUpdateId,
    dismissedUpdateId: state.dismissedUpdateId,
    currentUpdateId: Updates.updateId,
    runtimeVersion: Updates.runtimeVersion,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
    restartAvailable: otaRestartAvailable({
      pendingUpdateId: state.pendingUpdateId,
      currentUpdateId: Updates.updateId,
      isEmbeddedLaunch: Updates.isEmbeddedLaunch,
      unavailable:
        otaUnavailableStatus({ isExpoGo: isExpoGo(), enabled: Updates.isEnabled }) !== null,
      isEmergencyLaunch: Updates.isEmergencyLaunch,
      dismissedUpdateId: state.dismissedUpdateId,
      pendingRuntimeVersion: state.pendingRuntimeVersion,
      runtimeVersion: Updates.runtimeVersion,
    }),
  };
}

export function dismissOtaNotice(): void {
  const state = loadState();
  saveState({ ...state, dismissedUpdateId: state.pendingUpdateId });
  notify();
}

/**
 * Peek (offer sheet A, 2026-12-31): check only, download waits
 * for Baixar agora. Rollback directives apply immediately —
 * they remove a broken patch, never offer a choice.
 */
async function runPeek(): Promise<OtaSnapshot> {
  peekedThisLaunch = true;
  try {
    status = "checking";
    notify();
    const check = await Updates.checkForUpdateAsync();
    saveState({ ...loadState(), lastCheckedAtMs: Date.now() });
    if (check.isRollBackToEmbedded) {
      await Updates.fetchUpdateAsync();
      saveState({
        ...loadState(),
        pendingUpdateId: "rollback-embedded",
        pendingRuntimeVersion: Updates.runtimeVersion,
        dismissedUpdateId: null,
        availableUpdateId: null,
      });
      availableUpdateId = null;
      status = "ready-next-launch";
      return loadOtaSnapshot();
    }
    if (!check.isAvailable) {
      availableUpdateId = null;
      saveState({ ...loadState(), availableUpdateId: null });
      status = "up-to-date";
      return loadOtaSnapshot();
    }
    availableUpdateId = (check.manifest as { id?: string } | undefined)?.id ?? "available";
    saveState({ ...loadState(), availableUpdateId });
    status = "idle";
  } catch (error) {
    logBestEffortFailure("ota_peek_failed", error);
    status = "error";
    // QA 2026-12-31: a failed peek stamps no throttle and
    // re-arms cold-launch discovery, so a captive portal at
    // launch cannot hide a patch for the throttle window.
    // No state write here: it would clobber concurrent writes.
    peekedThisLaunch = false;
  } finally {
    notify();
  }
  return loadOtaSnapshot();
}

/** Download the peeked patch; applies on next launch. */
export function fetchOtaUpdate(): Promise<OtaSnapshot> {
  return enqueue(fetchOtaUpdateInner);
}

async function fetchOtaUpdateInner(): Promise<OtaSnapshot> {
  const unavailable = otaUnavailableStatus({
    isExpoGo: isExpoGo(),
    enabled: Updates.isEnabled,
  });
  if (unavailable) {
    status = unavailable;
    notify();
    return loadOtaSnapshot();
  }
  try {
    status = "downloading";
    notify();
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) {
      saveState({
        ...loadState(),
        pendingUpdateId: fetched.manifest?.id ?? availableUpdateId ?? "new",
        pendingRuntimeVersion: Updates.runtimeVersion,
        dismissedUpdateId: null,
        availableUpdateId: null,
      });
      availableUpdateId = null;
      status = "ready-next-launch";
    } else {
      availableUpdateId = null;
      saveState({ ...loadState(), availableUpdateId: null });
      status = "up-to-date";
    }
  } catch (error) {
    logBestEffortFailure("ota_fetch_failed", error);
    status = "error";
  } finally {
    notify();
  }
  return loadOtaSnapshot();
}

async function runCheck(): Promise<OtaSnapshot> {
  const peeked = await runPeek();
  if (!peeked.availableUpdateId) return peeked;
  return fetchOtaUpdateInner();
}

/** Automatic pass on launch/foreground: throttled, Wi-Fi only. */
export async function maybeAutoCheckOta(): Promise<OtaSnapshot> {
  // QA minor: join an in-flight peek instead of clobbering its
  // status with an idle/waiting-wifi decision snapshot.
  if (peekQueued) return peekQueued;
  const network = await getPackNetworkState().catch(() => null);
  if (peekQueued) return peekQueued;
  const decision = otaAutoCheckDecision({
    enabled: Updates.isEnabled,
    isExpoGo: isExpoGo(),
    url: configuredUrl(),
    unmetered: network?.unmetered ?? false,
    wifiOnlyFills: network?.wifiOnlyFills ?? true,
    lastCheckedAtMs: loadState().lastCheckedAtMs,
    nowMs: Date.now(),
    coldLaunch: !peekedThisLaunch,
  });
  if (decision !== "run") {
    status = decision;
    notify();
    return loadOtaSnapshot();
  }
  // Offer sheet A: automatic pass only peeks; the download
  // waits for Baixar agora on Home entry.
  peekQueued ??= enqueue(runPeek).finally(() => {
    peekQueued = null;
  });
  return peekQueued;
}

/** Explicit tap in the Offline card: may use mobile data. */
export async function checkOtaNow(): Promise<OtaSnapshot> {
  const unavailable = otaUnavailableStatus({
    isExpoGo: isExpoGo(),
    enabled: Updates.isEnabled,
  });
  if (unavailable) {
    status = unavailable;
    notify();
    return loadOtaSnapshot();
  }
  if (!isOtaUrlConfigured(configuredUrl())) {
    status = "not-configured";
    notify();
    return loadOtaSnapshot();
  }
  return enqueue(runCheck);
}

/**
 * Reiniciar agora (Gabriel, 2027-01-01): reload into the
 * downloaded patch immediately instead of close-and-open twice.
 * Serialized on the same queue so it never races a check/fetch.
 * QA: reloadAsync RESOLVES right before posting the reload —
 * resolve means success ("restarting", keep the button busy;
 * the process is about to die), never failure. Only a reject
 * is "failed"; no waiting patch / unavailable is "unavailable".
 * Either way the patch still applies on next launch.
 */
export type OtaRestartResult = "restarting" | "unavailable" | "failed";

export function restartOtaNow(): Promise<OtaRestartResult> {
  // QA: never queue a restart behind a slow peek/check/fetch —
  // it would fire after the user walked away and started
  // studying. Busy queue = refuse now; the user retries.
  if (queueBusy > 0) return Promise.resolve("failed");
  queueBusy += 1;
  const run = queue.then(async (): Promise<OtaRestartResult> => {
    const unavailable = otaUnavailableStatus({
      isExpoGo: isExpoGo(),
      enabled: Updates.isEnabled,
    });
    if (unavailable || !loadOtaSnapshot().restartAvailable) {
      if (unavailable) status = unavailable;
      notify();
      return "unavailable";
    }
    try {
      await Updates.reloadAsync();
      return "restarting";
    } catch (error) {
      logBestEffortFailure("ota_restart_failed", error);
      status = "error";
      notify();
      return "failed";
    }
  }).finally(() => {
    queueBusy -= 1;
  });
  queue = run.catch(() => undefined);
  return run;
}
