import { describe, expect, it } from "vitest";

import { getTheme } from "@study-platform/theme";

import {
  NOTICE_EXIT_MS,
  noticeSkeletonVisible,
  noticeSlotMinHeight,
  resolveNoticeMotion,
  resolveNoticeOrigin,
  type NoticeTone,
} from "./notice-logic";

function notice(
  themeId: string,
  tone: NoticeTone,
  options?: {
    origin?: "static" | "action";
    reducedMotion?: boolean;
    lowEnd?: boolean;
    followsGesture?: "correct" | "wrong" | null;
    inSlot?: boolean;
  },
) {
  const theme = getTheme(themeId);
  return resolveNoticeMotion(theme.motion, theme.id, {
    tone,
    origin: options?.origin ?? "action",
    reducedMotion: options?.reducedMotion ?? false,
    lowEnd: options?.lowEnd ?? false,
    followsGesture: options?.followsGesture ?? null,
    inSlot: options?.inSlot ?? false,
  });
}

describe("notice origin default (Pilot D3)", () => {
  it("primary caption is born static, banners are born action", () => {
    expect(resolveNoticeOrigin({ tone: "primary" })).toBe("static");
    for (const tone of ["success", "warning", "error"] as const) {
      expect(resolveNoticeOrigin({ tone })).toBe("action");
    }
    expect(resolveNoticeOrigin({ tone: "primary", emphasis: "banner" })).toBe("action");
    expect(resolveNoticeOrigin({ tone: "success", emphasis: "caption" })).toBe("static");
  });

  it("explicit origin always wins over the default", () => {
    expect(resolveNoticeOrigin({ tone: "success", origin: "static" })).toBe("static");
    expect(resolveNoticeOrigin({ tone: "primary", origin: "action" })).toBe("action");
  });
});

describe("notice voices per tone (Pilot D3)", () => {
  it("static never animates, vibrates or announces, in any theme", () => {
    for (const themeId of [
      "initial-dark",
      "one-ui-dark",
      "liquid-glass",
      "material-dark",
      "minimalist-dark",
    ]) {
      for (const tone of ["primary", "success", "warning", "error"] as const) {
        const resolved = notice(themeId, tone, { origin: "static" });
        expect(resolved.animate).toBe(false);
        expect(resolved.durationMs).toBe(0);
        expect(resolved.haptic).toBeNull();
        expect(resolved.liveRegion).toBe("none");
        expect(resolved.fromOpacity).toBe(1);
      }
    }
  });

  it("success rises, error settles from 55% with the seal, warning/primary stay quiet", () => {
    const success = notice("initial-dark", "success");
    expect(success).toMatchObject({
      durationMs: 180,
      delayMs: 0,
      riseDp: 6,
      fromOpacity: 0,
      haptic: "success",
      liveRegion: "polite",
      seal: false,
      animateHeight: true,
    });
    expect(success.curve).toEqual([0.05, 0.7, 0.1, 1]);

    const error = notice("initial-dark", "error");
    expect(error).toMatchObject({
      durationMs: 150,
      delayMs: 0,
      riseDp: 0,
      fromOpacity: 0.55,
      haptic: "warning",
      seal: true,
    });

    for (const tone of ["warning", "primary"] as const) {
      expect(notice("initial-dark", tone)).toMatchObject({
        durationMs: 180,
        riseDp: 0,
        haptic: null,
        seal: false,
        liveRegion: "polite",
      });
    }
  });

  it("Pilot A answer banner is unchanged: correct 150+60, wrong settles sealed", () => {
    expect(notice("initial-dark", "success", { followsGesture: "correct" })).toMatchObject({
      durationMs: 150,
      delayMs: 60,
      riseDp: 0,
      haptic: "success",
      seal: false,
    });
    expect(notice("material-dark", "warning", { followsGesture: "wrong" })).toMatchObject({
      durationMs: 150,
      delayMs: 0,
      fromOpacity: 0.55,
      haptic: "warning",
      seal: true,
      spring: null,
    });
  });

  it("in a reserved slot the height never animates (swap in place)", () => {
    expect(notice("initial-dark", "success", { inSlot: true }).animateHeight).toBe(false);
    expect(notice("initial-dark", "success").animateHeight).toBe(true);
  });
});

describe("notice voices per theme (Pilot D3)", () => {
  it("One UI rides its own curve at the same durations", () => {
    for (const themeId of ["one-ui-dark", "one-ui-light"]) {
      expect(notice(themeId, "success")).toMatchObject({ durationMs: 180, riseDp: 6 });
      expect(notice(themeId, "success").curve).toEqual([0.22, 0.25, 0, 1]);
      expect(notice(themeId, "error").durationMs).toBe(150);
    }
  });

  it("Liquid Glass: 200/160 on the sheet curve, shorter rise, no glass implied", () => {
    expect(notice("liquid-glass", "success")).toMatchObject({ durationMs: 200, riseDp: 4 });
    expect(notice("liquid-glass", "success").curve).toEqual([0.32, 0.72, 0, 1]);
    expect(notice("liquid-glass", "error").durationMs).toBe(160);
    // Light variant arrives via resolveTheme (system), not getTheme.
    const light = resolveNoticeMotion(getTheme("liquid-glass").motion, "liquid-glass-light", {
      tone: "success",
      origin: "action",
      reducedMotion: false,
    });
    expect(light).toMatchObject({ durationMs: 200, riseDp: 4 });
  });

  it("Material: opacity on effectsDefault, rise on spatialDefault, no overshoot scheme", () => {
    for (const themeId of ["material-dark", "material-light"]) {
      const theme = getTheme(themeId);
      const success = notice(themeId, "success");
      expect(success.durationMs).toBeNull();
      expect(success.spring).toEqual(theme.motion.scheme.effectsDefault);
      expect(success.riseSpring).toEqual(theme.motion.scheme.spatialDefault);
      expect(success.riseDp).toBe(6);
      const error = notice(themeId, "error");
      expect(error.spring).toEqual(theme.motion.scheme.effectsDefault);
      expect(error.riseSpring).toBeNull();
      expect(error.riseDp).toBe(0);
    }
  });

  it("Minimalist is flat and shortest: 150ms, no rise, standard curve", () => {
    for (const themeId of ["minimalist-dark", "minimalist-light"]) {
      expect(notice(themeId, "success")).toMatchObject({ durationMs: 150, riseDp: 0 });
      expect(notice(themeId, "error").durationMs).toBe(150);
      expect(notice(themeId, "success").curve).toEqual([0.2, 0, 0, 1]);
    }
  });

  it("exit is always the 120ms accelerate fade", () => {
    for (const themeId of ["initial-dark", "liquid-glass", "material-dark"]) {
      const resolved = notice(themeId, "error");
      expect(resolved.exitMs).toBe(NOTICE_EXIT_MS);
      expect(resolved.exitCurve).toEqual(getTheme(themeId).motion.curve.accelerate);
    }
  });
});

describe("notice degradations (Pilot D3)", () => {
  it("reduced motion: one 80ms fade, no rise, no delay, dry height", () => {
    const resolved = notice("initial-dark", "success", {
      reducedMotion: true,
      followsGesture: "correct",
    });
    expect(resolved).toMatchObject({
      animate: true,
      durationMs: 80,
      delayMs: 0,
      riseDp: 0,
      animateHeight: false,
      liveRegion: "polite",
    });
    expect(notice("material-dark", "error", { reducedMotion: true }).spring).toBeNull();
  });

  it("low-end is not reduced: 120ms fade, no height reflow, haptic kept", () => {
    const resolved = notice("initial-dark", "error", { lowEnd: true });
    expect(resolved).toMatchObject({
      durationMs: 120,
      riseDp: 0,
      animateHeight: false,
      haptic: "warning",
      seal: true,
    });
    expect(notice("initial-dark", "warning", { lowEnd: true }).haptic).toBeNull();
  });

  it("reduced wins over low-end when both apply", () => {
    expect(
      notice("initial-dark", "success", { reducedMotion: true, lowEnd: true }).durationMs,
    ).toBe(80);
  });
});

describe("notice slot geometry + skeleton delay (Pilot D3)", () => {
  it("banner reserves padding + the taller of icon and body line", () => {
    expect(
      noticeSlotMinHeight({
        emphasis: "banner",
        spacingMd: 16,
        spacingXs: 4,
        bodyLineHeight: 22,
        metaLineHeight: 17,
      }),
    ).toBe(60);
    // Larger font scale reserves a taller slot; never frozen px.
    expect(
      noticeSlotMinHeight({
        emphasis: "banner",
        spacingMd: 16,
        spacingXs: 4,
        bodyLineHeight: 22,
        metaLineHeight: 17,
        fontScale: 1.5,
      }),
    ).toBe(65);
  });

  it("caption reserves its quiet line", () => {
    expect(
      noticeSlotMinHeight({
        emphasis: "caption",
        spacingMd: 16,
        spacingXs: 4,
        bodyLineHeight: 22,
        metaLineHeight: 17,
      }),
    ).toBe(26);
  });

  it("skeleton bars only after 250ms of real waiting", () => {
    expect(noticeSkeletonVisible(0)).toBe(false);
    expect(noticeSkeletonVisible(249)).toBe(false);
    expect(noticeSkeletonVisible(250)).toBe(true);
    expect(noticeSkeletonVisible(Number.NaN)).toBe(false);
  });
});
