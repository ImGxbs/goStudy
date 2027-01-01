/**
 * Update-offer sheet A decisions (Gabriel, 2026-12-31): bank
 * pack + OTA patch + new app release are ONE offer on Home
 * entry — Baixar agora / Depois (remind tomorrow) / Recusar
 * esta (only returns on the next version). Offline or no
 * update: no sheet, no card, study as usual. Pure logic; the
 * service feeds real peeks and persisted choices in.
 */
export interface UpdateOffer {
  /** Newer content-pack version waiting, if any. */
  bankVersion: number | null;
  bankRows: number;
  bankBytes: number;
  /** OTA patch id waiting, if any. */
  otaUpdateId: string | null;
  /** Newer app release waiting, if any. */
  appVersion: string | null;
  appUrl: string | null;
}

export interface UpdateOfferState {
  /** "Depois": sheet returns after this instant. */
  snoozedUntilMs: number | null;
  /** Offer key snoozed; a newer offer breaks the snooze. */
  snoozedKey: string | null;
  /** "Recusar esta": offer key refused; a new key re-offers. */
  refusedKey: string | null;
  /** Discovered offer, persisted so a restart inside a throttle
   * window still shows the sheet/card instead of nothing. */
  offer: UpdateOffer | null;
}

export const EMPTY_OFFER_STATE: UpdateOfferState = {
  snoozedUntilMs: null,
  snoozedKey: null,
  refusedKey: null,
  offer: null,
};
export const SNOOZE_MS = 24 * 60 * 60 * 1000;

export function offerHasUpdate(offer: UpdateOffer | null): offer is UpdateOffer {
  return (
    offer !== null &&
    (offer.bankVersion !== null || offer.otaUpdateId !== null || offer.appVersion !== null)
  );
}

/** Identity of one offer; any newer piece makes a new key. */
export function offerKey(offer: UpdateOffer): string {
  return [
    offer.bankVersion !== null ? `bank:${offer.bankVersion}` : "",
    offer.otaUpdateId ? `ota:${offer.otaUpdateId}` : "",
    offer.appVersion ? `app:${offer.appVersion}` : "",
  ]
    .filter(Boolean)
    .join("|");
}

export type UpdateOfferDecision = "sheet" | "waiting-card" | "none";

/**
 * Sheet only on Home entry (never mid-session: the component
 * lives on Home), only when not snoozed/refused. Snoozed or
 * refused still leaves the discreet waiting card + badge.
 */
export function updateOfferDecision(input: {
  offer: UpdateOffer | null;
  state: UpdateOfferState;
  nowMs: number;
  onHome: boolean;
}): UpdateOfferDecision {
  if (!offerHasUpdate(input.offer)) return "none";
  const key = offerKey(input.offer);
  if (input.state.refusedKey === key) return "waiting-card";
  if (
    input.state.snoozedUntilMs !== null &&
    input.nowMs < input.state.snoozedUntilMs &&
    input.state.snoozedKey === key
  ) {
    return "waiting-card";
  }
  return input.onHome ? "sheet" : "waiting-card";
}

export function snoozeOffer(nowMs: number, offer: UpdateOffer | null): UpdateOfferState {
  return {
    snoozedUntilMs: nowMs + SNOOZE_MS,
    snoozedKey: offer ? offerKey(offer) : null,
    refusedKey: null,
    offer,
  };
}

export function refuseOffer(offer: UpdateOffer): UpdateOfferState {
  return { snoozedUntilMs: null, snoozedKey: null, refusedKey: offerKey(offer), offer };
}

/**
 * Fresh peek parts win. A persisted bank offer survives a
 * throttled content peek (which reports nothing) until the
 * installed bank reaches it; OTA/app parts come fresh from
 * their own persisted state, so they are never resurrected here.
 */
export function mergePersistedOffer(input: {
  fresh: UpdateOffer;
  persisted: UpdateOffer | null;
  installedBankVersion: number;
}): UpdateOffer | null {
  const { fresh, persisted } = input;
  const bank =
    fresh.bankVersion !== null && fresh.bankVersion > input.installedBankVersion
      ? fresh
      : fresh.bankVersion !== null
        ? { ...fresh, bankVersion: null, bankRows: 0, bankBytes: 0 }
        : persisted &&
            persisted.bankVersion !== null &&
            persisted.bankVersion > input.installedBankVersion
          ? {
              ...fresh,
              bankVersion: persisted.bankVersion,
              bankRows: persisted.bankRows,
              bankBytes: persisted.bankBytes,
            }
          : fresh;
  return offerHasUpdate(bank) ? bank : null;
}

function parsePersistedOffer(raw: unknown): UpdateOffer | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const offer: UpdateOffer = {
    bankVersion: num(r.bankVersion),
    bankRows: num(r.bankRows) ?? 0,
    bankBytes: num(r.bankBytes) ?? 0,
    otaUpdateId: str(r.otaUpdateId),
    appVersion: str(r.appVersion),
    appUrl: str(r.appUrl),
  };
  return offerHasUpdate(offer) ? offer : null;
}

export function parseOfferState(raw: unknown): UpdateOfferState {
  if (!raw || typeof raw !== "object") return EMPTY_OFFER_STATE;
  const record = raw as Record<string, unknown>;
  return {
    snoozedUntilMs:
      typeof record.snoozedUntilMs === "number" && Number.isFinite(record.snoozedUntilMs)
        ? record.snoozedUntilMs
        : null,
    // Legacy snoozes have no key: they match nothing, so the
    // next discovered offer sheets once instead of hiding a
    // patch the student never saw.
    snoozedKey: typeof record.snoozedKey === "string" ? record.snoozedKey : null,
    refusedKey: typeof record.refusedKey === "string" ? record.refusedKey : null,
    offer: parsePersistedOffer(record.offer),
  };
}
