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

async function runCheck(): Promise<OtaSnapshot> {
  const state = loadState();
  try {
    status = "checking";
    notify();
    const check = await Updates.checkForUpdateAsync();
    saveState({ ...loadState(), lastCheckedAtMs: Date.now() });
    if (!check.isAvailable && !check.isRollBackToEmbedded) {
      status = "up-to-date";
      return loadOtaSnapshot();
    }
    if (check.isRollBackToEmbedded) {
      // Fetch applies the rollback directive; embedded bundle
      // runs from next launch.
      await Updates.fetchUpdateAsync();
      saveState({ ...loadState(), pendingUpdateId: "rollback-embedded", dismissedUpdateId: null });
      status = "ready-next-launch";
      return loadOtaSnapshot();
    }
    status = "downloading";
    notify();
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) {
      // Applies on next launch by default; we never reload under
      // the student mid-session.
      saveState({
        ...loadState(),
        pendingUpdateId: fetched.manifest?.id ?? "new",
        dismissedUpdateId: null,
      });
      status = "ready-next-launch";
    } else {
      status = "up-to-date";
    }
  } catch (error) {
    // Silent for auto checks; manual check surfaces status text.
    logBestEffortFailure("ota_check_failed", error);
    status = "error";
    saveState({ ...state, lastCheckedAtMs: Date.now() });
  } finally {
    notify();
  }
  return loadOtaSnapshot();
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
  return startCheck();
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
