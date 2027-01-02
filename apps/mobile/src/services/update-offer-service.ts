/**
 * Update-offer orchestration (sheet A, Gabriel 2026-12-31):
 * peeks bank pack + OTA + app release on entry without
 * downloading, presents one offer, and only Baixar agora
 * downloads (progress reported, studying continues, pack part
 * cancellable; OTA applies next launch; a new APK opens its
 * release page). Depois snoozes a day, Recusar esta silences
 * this exact offer — both leave the waiting card + badge.
 */
import { Directory, File, Paths } from "expo-file-system";
import { Linking } from "react-native";

import { compareVersions } from "../practice/content-pack-logic";
import {
  cancelContentPackDownload,
  checkContentPacksNow,
  loadContentPackOffer,
  loadContentPackSnapshot,
  peekContentPacks,
} from "../practice/content-pack-service";
import { logBestEffortFailure } from "./diagnostics-service";
import { fetchOtaUpdate, loadOtaSnapshot, maybeAutoCheckOta } from "./ota-update-service";
import {
  EMPTY_OFFER_STATE,
  mergePersistedOffer,
  parseOfferState,
  refuseOffer,
  snoozeOffer,
  updateOfferDecision,
  type UpdateOffer,
  type UpdateOfferDecision,
  type UpdateOfferState,
} from "./update-offer-logic";

export type { UpdateOffer, UpdateOfferDecision };

export type UpdateOfferPhase = "idle" | "downloading" | "done" | "error" | "cancelled";

export interface UpdateOfferSnapshot {
  offer: UpdateOffer | null;
  decision: UpdateOfferDecision;
  phase: UpdateOfferPhase;
  /** 0..1 while the bank pack downloads; null = indeterminate. */
  progress: number | null;
  downloadedBytes: number;
  totalBytes: number;
  /** OTA patch downloaded and waiting: offer Reiniciar agora. */
  restartAvailable: boolean;
}

let offer: UpdateOffer | null = null;
let phase: UpdateOfferPhase = "idle";
let progress: number | null = null;
let downloadedBytes = 0;
let totalBytes = 0;
let cancelRequested = false;
/** Bumped when a download starts; peeks from before it are stale. */
let downloadGeneration = 0;
let peeking: Promise<UpdateOfferSnapshot> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeUpdateOffer(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function stateFile(): File {
  const dir = new Directory(Paths.document, "update-offer");
  if (!dir.exists) dir.create({ intermediates: true });
  return new File(dir, "state.json");
}

function loadState(): UpdateOfferState {
  try {
    const file = stateFile();
    if (!file.exists) return EMPTY_OFFER_STATE;
    return parseOfferState(JSON.parse(file.textSync()) as unknown);
  } catch {
    return EMPTY_OFFER_STATE;
  }
}

function saveState(state: UpdateOfferState): void {
  try {
    stateFile().write(JSON.stringify(state));
  } catch (error) {
    logBestEffortFailure("update_offer_state_save_failed", error);
  }
}

/**
 * QA 2026-12-31 (M1): a persisted offer is re-validated before
 * it can render — a patch downloaded via the manual check, a
 * bank installed by another path, or a newer APK already
 * installed must not be re-offered from stale state while the
 * peek is still resolving.
 */
function sanitizeOffer(candidate: UpdateOffer | null): UpdateOffer | null {
  if (!candidate) return null;
  const ota = loadOtaSnapshot();
  const snapshot = loadContentPackSnapshot();
  const clean: UpdateOffer = {
    ...candidate,
    bankVersion:
      candidate.bankVersion !== null && candidate.bankVersion > snapshot.version
        ? candidate.bankVersion
        : null,
    bankRows:
      candidate.bankVersion !== null && candidate.bankVersion > snapshot.version
        ? candidate.bankRows
        : 0,
    bankBytes:
      candidate.bankVersion !== null && candidate.bankVersion > snapshot.version
        ? candidate.bankBytes
        : 0,
    otaUpdateId: candidate.otaUpdateId === ota.availableUpdateId ? candidate.otaUpdateId : null,
    // QA B1: persisted appUpdate is never revalidated against
    // the installed version, so require strictly newer too —
    // installing the offered APK must end the offer.
    appVersion:
      candidate.appVersion !== null &&
      candidate.appVersion === snapshot.appUpdate?.version &&
      compareVersions(candidate.appVersion, snapshot.appVersion) > 0
        ? candidate.appVersion
        : null,
    appUrl:
      candidate.appVersion !== null &&
      candidate.appVersion === snapshot.appUpdate?.version &&
      compareVersions(candidate.appVersion, snapshot.appVersion) > 0
        ? candidate.appUrl
        : null,
  };
  return clean.bankVersion !== null || clean.otaUpdateId !== null || clean.appVersion !== null
    ? clean
    : null;
}

/** Hydrate the in-memory offer from the persisted discovery. */
function currentOffer(): UpdateOffer | null {
  offer = sanitizeOffer(offer ?? loadState().offer);
  return offer;
}

export function loadUpdateOfferSnapshot(onHome = true): UpdateOfferSnapshot {
  const current = currentOffer();
  return {
    offer: current,
    decision: updateOfferDecision({
      offer: current,
      state: loadState(),
      nowMs: Date.now(),
      onHome,
    }),
    phase,
    progress,
    downloadedBytes,
    totalBytes,
    restartAvailable: loadOtaSnapshot().restartAvailable,
  };
}

/**
 * Entry peek (Home focus/foreground): Wi-Fi-gated inside each
 * peek, silent offline. Never downloads.
 */
export function peekUpdateOffer(): Promise<UpdateOfferSnapshot> {
  const generationAtStart = downloadGeneration;
  peeking ??= (async () => {
    try {
      const [bank] = await Promise.all([
        peekContentPacks().catch(() => loadContentPackOffer()),
        maybeAutoCheckOta().catch(() => loadOtaSnapshot()),
      ]);
      const ota = loadOtaSnapshot();
      const appUpdate = loadContentPackSnapshot().appUpdate;
      const next: UpdateOffer = {
        bankVersion: bank?.version ?? null,
        bankRows: bank?.rows ?? 0,
        bankBytes: bank?.bytes ?? 0,
        otaUpdateId: ota.availableUpdateId,
        appVersion: appUpdate?.version ?? null,
        appUrl: appUpdate?.url ?? null,
      };
      // QA 2026-12-31 (M2): a peek resolving after Baixar
      // agora started/finished must not resurrect the offer
      // or erase the done confirmation.
      if (phase === "downloading" || generationAtStart !== downloadGeneration) {
        return loadUpdateOfferSnapshot();
      }
      offer = sanitizeOffer(
        mergePersistedOffer({
          fresh: next,
          persisted: loadState().offer,
          installedBankVersion: loadContentPackSnapshot().version,
        }),
      );
      // Persist the discovery: a restart inside a throttle
      // window must still show the sheet/card (2026-12-31).
      saveState({ ...loadState(), offer });
      // QA B2: done is acknowledged on the sheet; a later peek
      // (started after the download) may offer the next update.
      if (phase === "done" || phase === "error" || phase === "cancelled") phase = "idle";
    } catch (error) {
      logBestEffortFailure("update_offer_peek_failed", error);
      offer = currentOffer();
    } finally {
      notify();
    }
    return loadUpdateOfferSnapshot();
  })().finally(() => {
    peeking = null;
  });
  return peeking;
}

/** Baixar agora: bank pack (progress + cancel), then OTA, then APK page. */
export async function downloadUpdateOffer(): Promise<UpdateOfferSnapshot> {
  const current = currentOffer();
  if (!current || phase === "downloading") return loadUpdateOfferSnapshot();
  downloadGeneration += 1;
  cancelRequested = false;
  phase = "downloading";
  progress = current.bankVersion !== null ? 0 : null;
  downloadedBytes = 0;
  totalBytes = current.bankBytes;
  notify();
  try {
    if (current.bankVersion !== null) {
      const snapshot = await checkContentPacksNow((downloaded, total) => {
        downloadedBytes = downloaded;
        totalBytes = total;
        progress = total > 0 ? Math.min(1, downloaded / total) : null;
        notify();
      });
      if (snapshot.status === "error") throw new Error("content pack download failed");
    }
    if (current.otaUpdateId) {
      progress = null;
      notify();
      const ota = await fetchOtaUpdate();
      if (ota.status === "error") throw new Error("ota download failed");
    }
    if (current.appVersion && current.appUrl) {
      await Linking.openURL(current.appUrl);
    }
    offer = null;
    phase = "done";
    progress = 1;
    saveState(EMPTY_OFFER_STATE);
  } catch (error) {
    logBestEffortFailure("update_offer_download_failed", error);
    phase = cancelRequested ? "cancelled" : "error";
    progress = null;
  } finally {
    notify();
  }
  return loadUpdateOfferSnapshot();
}

/** Cancel the bank-pack part (OTA fetch has no cancel API). */
export function cancelUpdateOfferDownload(): void {
  cancelRequested = true;
  cancelContentPackDownload();
}

/** Depois: sheet returns tomorrow; waiting card stays. */
export function snoozeUpdateOffer(): void {
  saveState(snoozeOffer(Date.now(), currentOffer()));
  notify();
}

/** Recusar esta: only the next version re-offers the sheet. */
export function refuseUpdateOffer(): void {
  const current = currentOffer();
  if (current) saveState(refuseOffer(current));
  notify();
}

/** Done sheet acknowledged: phase returns to idle for good. */
export function acknowledgeUpdateOfferDone(): void {
  if (phase === "done") phase = "idle";
  notify();
}
