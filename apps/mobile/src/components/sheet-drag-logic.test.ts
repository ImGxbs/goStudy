import { describe, expect, it } from "vitest";

import {
  canSheetDragFromZone,
  crossedSheetCloseThreshold,
  rawSheetDragOffset,
  resistedSheetDragOffset,
  sheetCloseDurationMs,
  sheetCloseThresholdDp,
  sheetDragZoneForTouch,
  sheetReleaseDecision,
  sheetShellOpacityFactor,
  sheetVeilAlpha,
  sheetVeilFactor,
  shouldActivateSheetDrag,
} from "./sheet-drag-logic";

describe("shouldActivateSheetDrag (Pilot B1)", () => {
  it("needs more than 10dp downward", () => {
    expect(shouldActivateSheetDrag(0, 10)).toBe(false);
    expect(shouldActivateSheetDrag(0, 11)).toBe(true);
    expect(shouldActivateSheetDrag(0, -30)).toBe(false);
  });

  it("needs dy > 1.4 x |dx| so horizontal gestures survive", () => {
    expect(shouldActivateSheetDrag(10, 14)).toBe(false);
    expect(shouldActivateSheetDrag(10, 15)).toBe(true);
    expect(shouldActivateSheetDrag(-20, 28)).toBe(false);
    expect(shouldActivateSheetDrag(-20, 29)).toBe(true);
  });
});

describe("sheetDragZoneForTouch", () => {
  it("the top 48dp strip is the handle", () => {
    expect(sheetDragZoneForTouch({ offsetFromTopDp: 0, offsetFromRightDp: 200 })).toBe("handle");
    expect(sheetDragZoneForTouch({ offsetFromTopDp: 47, offsetFromRightDp: 200 })).toBe("handle");
    expect(sheetDragZoneForTouch({ offsetFromTopDp: 48, offsetFromRightDp: 200 })).toBe("body");
  });

  it("the × corner is not handle, so the button keeps working", () => {
    expect(sheetDragZoneForTouch({ offsetFromTopDp: 10, offsetFromRightDp: 71 })).toBe("body");
    expect(sheetDragZoneForTouch({ offsetFromTopDp: 10, offsetFromRightDp: 72 })).toBe("handle");
  });
});

describe("canSheetDragFromZone", () => {
  it("the handle always drags, even with scrolled content", () => {
    expect(canSheetDragFromZone({ zone: "handle", scrollOffsetY: 300 })).toBe(true);
    expect(canSheetDragFromZone({ zone: "handle" })).toBe(true);
  });

  it("the body drags only at the top of a registered scroll", () => {
    expect(canSheetDragFromZone({ zone: "body", scrollOffsetY: 0 })).toBe(true);
    expect(canSheetDragFromZone({ zone: "body", scrollOffsetY: -4 })).toBe(true);
    expect(canSheetDragFromZone({ zone: "body", scrollOffsetY: 1 })).toBe(false);
    expect(canSheetDragFromZone({ zone: "body", scrollOffsetY: 300 })).toBe(false);
  });

  it("a sheet with no internal scroll drags by the whole body", () => {
    expect(canSheetDragFromZone({ zone: "body", bodyDraggable: true })).toBe(true);
  });

  it("without registration only the handle drags", () => {
    expect(canSheetDragFromZone({ zone: "body" })).toBe(false);
    expect(canSheetDragFromZone({ zone: "body", scrollOffsetY: null })).toBe(false);
  });
});

describe("sheetCloseThresholdDp", () => {
  it("is 140dp for tall sheets and 35% of height for short ones", () => {
    expect(sheetCloseThresholdDp(600)).toBe(140);
    expect(sheetCloseThresholdDp(400)).toBe(140);
    expect(sheetCloseThresholdDp(300)).toBe(105);
    expect(sheetCloseThresholdDp(200)).toBe(70);
  });

  it("falls back to 140dp before the height is measured", () => {
    expect(sheetCloseThresholdDp(0)).toBe(140);
    expect(sheetCloseThresholdDp(Number.NaN)).toBe(140);
  });
});

describe("resistedSheetDragOffset", () => {
  it("follows the finger 1:1 downward", () => {
    expect(resistedSheetDragOffset(0)).toBe(0);
    expect(resistedSheetDragOffset(87)).toBe(87);
  });

  it("resists upward at 0.25 with a -24dp cap", () => {
    expect(resistedSheetDragOffset(-40)).toBe(-10);
    expect(resistedSheetDragOffset(-96)).toBe(-24);
    expect(resistedSheetDragOffset(-400)).toBe(-24);
  });

  it("rawSheetDragOffset inverts the displayed offset", () => {
    expect(rawSheetDragOffset(50)).toBe(50);
    expect(rawSheetDragOffset(-10)).toBe(-40);
    expect(rawSheetDragOffset(-24)).toBe(-96);
    expect(rawSheetDragOffset(resistedSheetDragOffset(-60))).toBe(-60);
  });
});

describe("sheetReleaseDecision", () => {
  const sheetHeightDp = 600; // threshold 140

  it("closes past the distance threshold", () => {
    expect(sheetReleaseDecision({ dy: 140, vy: 0, sheetHeightDp })).toBe("close");
    expect(sheetReleaseDecision({ dy: 139, vy: 0, sheetHeightDp })).toBe("return");
  });

  it("closes on a downward flick from a real drag", () => {
    expect(sheetReleaseDecision({ dy: 25, vy: 0.55, sheetHeightDp })).toBe("close");
    expect(sheetReleaseDecision({ dy: 24, vy: 0.9, sheetHeightDp })).toBe("return");
    expect(sheetReleaseDecision({ dy: 80, vy: 0.54, sheetHeightDp })).toBe("return");
  });

  it("an upward flick returns even past the threshold", () => {
    expect(sheetReleaseDecision({ dy: 300, vy: -0.4, sheetHeightDp })).toBe("return");
    expect(sheetReleaseDecision({ dy: 300, vy: -0.39, sheetHeightDp })).toBe("close");
  });

  it("short sheets use the 35% threshold", () => {
    expect(sheetReleaseDecision({ dy: 105, vy: 0, sheetHeightDp: 300 })).toBe("close");
    expect(sheetReleaseDecision({ dy: 104, vy: 0, sheetHeightDp: 300 })).toBe("return");
  });
});

describe("crossedSheetCloseThreshold", () => {
  it("fires only on the move that crosses", () => {
    expect(crossedSheetCloseThreshold({ previousDy: 139, dy: 140, sheetHeightDp: 600 })).toBe(true);
    expect(crossedSheetCloseThreshold({ previousDy: 140, dy: 150, sheetHeightDp: 600 })).toBe(
      false,
    );
    expect(crossedSheetCloseThreshold({ previousDy: 100, dy: 120, sheetHeightDp: 600 })).toBe(
      false,
    );
  });
});

describe("sheetCloseDurationMs", () => {
  it("is remaining / max(vy, 0.8), clamped to [120, exitMs + 60]", () => {
    // Slow release from the threshold of a 600dp sheet, exit 180.
    expect(sheetCloseDurationMs({ remainingDp: 460, vy: 0, exitMs: 180 })).toBe(240);
    // Fast flick leaves fast, but never under 120ms.
    expect(sheetCloseDurationMs({ remainingDp: 460, vy: 2, exitMs: 180 })).toBe(230);
    expect(sheetCloseDurationMs({ remainingDp: 100, vy: 3, exitMs: 180 })).toBe(120);
    // Material exit 200 -> cap 260.
    expect(sheetCloseDurationMs({ remainingDp: 800, vy: 0.5, exitMs: 200 })).toBe(260);
  });

  it("low-end caps the exit at 160ms", () => {
    expect(sheetCloseDurationMs({ remainingDp: 460, vy: 0, exitMs: 200, lowEnd: true })).toBe(160);
    expect(sheetCloseDurationMs({ remainingDp: 100, vy: 3, exitMs: 200, lowEnd: true })).toBe(120);
  });
});

describe("veil and shell while dragging", () => {
  it("veil alpha is 0.38 x (1 - clamp(dy / 0.6 height))", () => {
    expect(sheetVeilAlpha(0, 600)).toBeCloseTo(0.38);
    expect(sheetVeilAlpha(180, 600)).toBeCloseTo(0.19);
    expect(sheetVeilAlpha(360, 600)).toBeCloseTo(0);
    expect(sheetVeilAlpha(600, 600)).toBe(0);
    expect(sheetVeilAlpha(-50, 600)).toBeCloseTo(0.38);
    expect(sheetVeilFactor(180, 600)).toBeCloseTo(0.5);
  });

  it("shell stays opaque until 60% of the height, then fades", () => {
    expect(sheetShellOpacityFactor(0, 600)).toBe(1);
    expect(sheetShellOpacityFactor(360, 600)).toBe(1);
    expect(sheetShellOpacityFactor(480, 600)).toBeCloseTo(0.5);
    expect(sheetShellOpacityFactor(600, 600)).toBe(0);
    expect(sheetShellOpacityFactor(700, 600)).toBe(0);
  });

  it("unmeasured height keeps veil and shell at rest", () => {
    expect(sheetVeilAlpha(100, 0)).toBe(0.38);
    expect(sheetShellOpacityFactor(100, 0)).toBe(1);
  });
});
