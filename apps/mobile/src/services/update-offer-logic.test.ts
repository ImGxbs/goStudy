import { describe, expect, it } from "vitest";

import {
  EMPTY_OFFER_STATE,
  offerKey,
  parseOfferState,
  refuseOffer,
  snoozeOffer,
  updateOfferDecision,
  type UpdateOffer,
} from "./update-offer-logic";

const NOW = Date.parse("2026-12-31T20:00:00.000Z");
const OFFER: UpdateOffer = {
  bankVersion: 5,
  bankRows: 660,
  bankBytes: 300_000,
  otaUpdateId: "ota-1",
  appVersion: null,
  appUrl: null,
};

describe("updateOfferDecision (sheet A)", () => {
  it("shows the sheet on Home entry when an update waits", () => {
    expect(
      updateOfferDecision({ offer: OFFER, state: EMPTY_OFFER_STATE, nowMs: NOW, onHome: true }),
    ).toBe("sheet");
  });

  it("never sheets mid-session (off Home): waiting card only", () => {
    expect(
      updateOfferDecision({ offer: OFFER, state: EMPTY_OFFER_STATE, nowMs: NOW, onHome: false }),
    ).toBe("waiting-card");
  });

  it("no update / offline peek: nothing renders", () => {
    expect(
      updateOfferDecision({ offer: null, state: EMPTY_OFFER_STATE, nowMs: NOW, onHome: true }),
    ).toBe("none");
    expect(
      updateOfferDecision({
        offer: { ...OFFER, bankVersion: null, otaUpdateId: null },
        state: EMPTY_OFFER_STATE,
        nowMs: NOW,
        onHome: true,
      }),
    ).toBe("none");
  });

  it("Depois snoozes the sheet for a day, card stays; tomorrow it sheets again", () => {
    const state = snoozeOffer(NOW);
    expect(updateOfferDecision({ offer: OFFER, state, nowMs: NOW + 1000, onHome: true })).toBe(
      "waiting-card",
    );
    expect(
      updateOfferDecision({ offer: OFFER, state, nowMs: NOW + 25 * 60 * 60 * 1000, onHome: true }),
    ).toBe("sheet");
  });

  it("Recusar esta silences this offer; a newer version re-offers", () => {
    const state = refuseOffer(OFFER);
    expect(updateOfferDecision({ offer: OFFER, state, nowMs: NOW, onHome: true })).toBe(
      "waiting-card",
    );
    const newer = { ...OFFER, bankVersion: 6 };
    expect(offerKey(newer)).not.toBe(offerKey(OFFER));
    expect(updateOfferDecision({ offer: newer, state, nowMs: NOW, onHome: true })).toBe("sheet");
  });

  it("parses persisted state defensively", () => {
    expect(parseOfferState(null)).toEqual(EMPTY_OFFER_STATE);
    expect(parseOfferState({ snoozedUntilMs: "x", refusedKey: 3 })).toEqual(EMPTY_OFFER_STATE);
    expect(parseOfferState({ snoozedUntilMs: NOW, refusedKey: "bank:5" })).toEqual({
      snoozedUntilMs: NOW,
      refusedKey: "bank:5",
    });
  });
});
