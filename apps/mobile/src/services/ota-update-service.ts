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
import { isOtaUrlConfigured, otaAutoCheckDecision, type OtaStatus } from "./ota-update-logic";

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
}

interface OtaState {
  lastCheckedAtMs: number | null;
  pendingUpdateId: string | null;
  dismissedUpdateId: string | null;
}

let status: OtaStatus = "idle";
let availableUpdateId: string | null = null;
let running: Promise<OtaSnapshot> | null = null;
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
    if (!file.exists)
      return { lastCheckedAtMs: null, pendingUpdateId: null, dismissedUpdateId: null };
    const raw = JSON.parse(file.textSync()) as Partial<OtaState>;
    return {
      lastCheckedAtMs: typeof raw.lastCheckedAtMs === "number" ? raw.lastCheckedAtMs : null,
      pendingUpdateId: typeof raw.pendingUpdateId === "string" ? raw.pendingUpdateId : null,
      dismissedUpdateId: typeof raw.dismissedUpdateId === "string" ? raw.dismissedUpdateId : null,
    };
  } catch {
    return { lastCheckedAtMs: null, pendingUpdateId: null, dismissedUpdateId: null };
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
    availableUpdateId,
    pendingUpdateId: state.pendingUpdateId,
    dismissedUpdateId: state.dismissedUpdateId,
    currentUpdateId: Updates.updateId,
    runtimeVersion: Updates.runtimeVersion,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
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
  const state = loadState();
  try {
    status = "checking";
    notify();
    const check = await Updates.checkForUpdateAsync();
    saveState({ ...loadState(), lastCheckedAtMs: Date.now() });
    if (check.isRollBackToEmbedded) {
      await Updates.fetchUpdateAsync();
      saveState({ ...loadState(), pendingUpdateId: "rollback-embedded", dismissedUpdateId: null });
      availableUpdateId = null;
      status = "ready-next-launch";
      return loadOtaSnapshot();
    }
    if (!check.isAvailable) {
      availableUpdateId = null;
      status = "up-to-date";
      return loadOtaSnapshot();
    }
    availableUpdateId = (check.manifest as { id?: string } | undefined)?.id ?? "available";
    status = "idle";
  } catch (error) {
    logBestEffortFailure("ota_peek_failed", error);
    status = "error";
    saveState({ ...state, lastCheckedAtMs: Date.now() });
  } finally {
    notify();
  }
  return loadOtaSnapshot();
}

/** Download the peeked patch; applies on next launch. */
export async function fetchOtaUpdate(): Promise<OtaSnapshot> {
  if (isExpoGo() || !Updates.isEnabled) {
    status = "unavailable";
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
        dismissedUpdateId: null,
      });
      availableUpdateId = null;
      status = "ready-next-launch";
    } else {
      availableUpdateId = null;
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
  return fetchOtaUpdate();
}

function startCheck(): Promise<OtaSnapshot> {
  if (!running) {
    running = runCheck().finally(() => {
      running = null;
    });
  }
  return running;
}

/** Automatic pass on launch/foreground: throttled, Wi-Fi only. */
export async function maybeAutoCheckOta(): Promise<OtaSnapshot> {
  const network = await getPackNetworkState().catch(() => null);
  const decision = otaAutoCheckDecision({
    enabled: Updates.isEnabled,
    isExpoGo: isExpoGo(),
    url: configuredUrl(),
    unmetered: network?.unmetered ?? false,
    wifiOnlyFills: network?.wifiOnlyFills ?? true,
    lastCheckedAtMs: loadState().lastCheckedAtMs,
    nowMs: Date.now(),
  });
  if (decision !== "run") {
    status = decision;
    notify();
    return loadOtaSnapshot();
  }
  // Offer sheet A: automatic pass only peeks; the download
  // waits for Baixar agora on Home entry.
  if (!running) {
    running = runPeek().finally(() => {
      running = null;
    });
  }
  return running;
}

/** Explicit tap in the Offline card: may use mobile data. */
export async function checkOtaNow(): Promise<OtaSnapshot> {
  if (isExpoGo() || !Updates.isEnabled) {
    status = "unavailable";
    notify();
    return loadOtaSnapshot();
  }
  if (!isOtaUrlConfigured(configuredUrl())) {
    status = "not-configured";
    notify();
    return loadOtaSnapshot();
  }
  return startCheck();
}
