import { describe, expect, it } from "vitest";

import {
  applyWatchMessage,
  chunkSpokenText,
  dailyGoalProgress,
  embedErrorKind,
  emptyWatchProgress,
  focusSnapshot,
  freezeAvailableThisWeek,
  isDeliberateExit,
  nextOnboardingState,
  nextReadAloudRate,
  onboardingSurface,
  parseDailyGoal,
  parseEmbedMessage,
  parseOnboardingState,
  parseReadAloudRate,
  parseWatchProgressMap,
  shouldCelebrateDailyGoal,
  spokenQuestionText,
  spokenText,
  watchFraction,
  youtubeEmbedHtml,
  youtubeEmbedUrl,
  youtubeVideoId,
  YT_STATE,
} from "./refinement2c-logic";

const NOW = "2026-12-22T12:00:00.000Z";

describe("R2.2 official embed playback", () => {
  it("extracts the video id from providerRef, then URL; non-YouTube is null", () => {
    expect(youtubeVideoId({ provider: "youtube", providerRef: "dQw4w9WgXcQ", url: null })).toBe(
      "dQw4w9WgXcQ",
    );
    expect(
      youtubeVideoId({
        provider: "manual",
        providerRef: null,
        url: "https://www.youtube.com/watch?v=abcDEF123_-",
      }),
    ).toBe("abcDEF123_-");
    expect(
      youtubeVideoId({ provider: "manual", providerRef: null, url: "https://example.com/aula" }),
    ).toBeNull();
    expect(youtubeVideoId({ provider: "youtube", providerRef: "bad id!", url: null })).toBeNull();
  });

  it("builds the official nocookie embed with no autoplay", () => {
    const url = youtubeEmbedUrl("dQw4w9WgXcQ");
    expect(url).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(url).not.toContain("autoplay");
    const html = youtubeEmbedHtml("dQw4w9WgXcQ");
    expect(html).toContain("https://www.youtube.com/iframe_api");
    expect(html).toContain("youtube-nocookie.com");
    // No stream extraction surface anywhere in the embed page.
    expect(html).not.toMatch(/googlevideo|get_video_info|download/i);
  });

  it("parses embed messages and rejects junk", () => {
    expect(parseEmbedMessage('{"type":"progress","currentTime":42,"duration":100}')).toEqual({
      type: "progress",
      currentTime: 42,
      duration: 100,
    });
    expect(parseEmbedMessage("not json")).toBeNull();
    expect(parseEmbedMessage('{"type":"nope"}')).toBeNull();
  });

  it("classifies owner-disabled embeds for graceful external fallback", () => {
    expect(embedErrorKind(101)).toBe("disabled");
    expect(embedErrorKind(150)).toBe("disabled");
    expect(embedErrorKind(100)).toBe("unavailable");
    expect(embedErrorKind(5)).toBe("other");
  });

  it("completes at >=90% position or on ENDED, not before", () => {
    let progress = emptyWatchProgress(100, NOW);
    progress = applyWatchMessage(
      progress,
      { type: "progress", currentTime: 80, duration: 100 },
      5,
      NOW,
    );
    expect(progress.completed).toBe(false);
    expect(watchFraction(progress)).toBeCloseTo(0.8);
    progress = applyWatchMessage(
      progress,
      { type: "progress", currentTime: 91, duration: 100 },
      5,
      NOW,
    );
    expect(progress.completed).toBe(true);

    const ended = applyWatchMessage(
      emptyWatchProgress(null, NOW),
      { type: "state", state: YT_STATE.ended, currentTime: 30, duration: 0 },
      0,
      NOW,
    );
    expect(ended.completed).toBe(true);
  });

  it("falls back to accumulated playing time only without position", () => {
    let progress = emptyWatchProgress(100, NOW);
    progress = applyWatchMessage(progress, { type: "ready", duration: 100 }, 95, NOW);
    expect(progress.completed).toBe(true);
    // Unknown duration: never auto-completes (manual mark only).
    const unknown = applyWatchMessage(
      emptyWatchProgress(null, NOW),
      { type: "ready", duration: 0 },
      9999,
      NOW,
    );
    expect(unknown.completed).toBe(false);
    expect(watchFraction(unknown)).toBeNull();
  });

  it("parses the watch-progress preference tolerantly and capped", () => {
    expect(parseWatchProgressMap("junk")).toEqual({});
    const parsed = parseWatchProgressMap({
      a: {
        furthestSeconds: 10,
        playedSeconds: 12,
        durationSeconds: 100,
        completed: false,
        updatedAt: NOW,
      },
      b: "junk",
    });
    expect(Object.keys(parsed)).toEqual(["a"]);
    expect(parsed.a?.furthestSeconds).toBe(10);
  });
});

describe("R2.3 read-aloud text", () => {
  it("strips images/URLs/markdown and speaks math in school form", () => {
    const spoken = spokenText(
      "Veja ![figura](https://example.com/x.png) e https://example.com: $\\frac{1}{2}$ de $x^2$",
      "pt-BR",
    );
    expect(spoken).not.toContain("http");
    expect(spoken).not.toContain("figura");
    expect(spoken).toContain("um meio");
    expect(spoken).toContain("ao quadrado");
    expect(spokenText("   ", "pt-BR")).toBe("");
  });

  it("statement read-aloud labels options and never includes the answer", () => {
    const question = {
      type: "multiple_choice",
      prompt: "Quanto é $2+2$?",
      explanation: "SEGREDO da explicação",
      payload: { options: ["3", "4"], correctIndex: 1 },
    } as never;
    const spoken = spokenQuestionText(question, "pt-BR");
    expect(spoken).toContain("A. 3");
    expect(spoken).toContain("B. 4");
    expect(spoken).not.toContain("SEGREDO");
  });

  it("chunks long text on sentence boundaries without dropping content", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Frase número ${i} do resumo.`).join(" ");
    const chunks = chunkSpokenText(text, 200);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 200)).toBe(true);
    expect(chunks.join(" ")).toContain("Frase número 39");
    expect(chunkSpokenText("")).toEqual([]);
    expect(chunkSpokenText("curto")).toEqual(["curto"]);
  });

  it("snaps the rate to offered speeds", () => {
    expect(parseReadAloudRate(1.2)).toBe(1.25);
    expect(parseReadAloudRate("junk")).toBe(1);
    expect(parseReadAloudRate(2)).toBe(2);
    expect(parseReadAloudRate(99)).toBe(2);
    expect(nextReadAloudRate(1.5)).toBe(1.75);
    expect(nextReadAloudRate(1.75)).toBe(2);
    expect(nextReadAloudRate(2)).toBe(0.75);
  });
});

describe("R2.4 total focus mode", () => {
  it("exit is deliberate (hold), never a plain tap", () => {
    expect(isDeliberateExit(100)).toBe(false);
    expect(isDeliberateExit(1200)).toBe(true);
  });

  it("snapshots pomodoro phases honestly", () => {
    expect(
      focusSnapshot({ phase: "focus", remainingMs: 750_000, phaseDurationMs: 1_500_000 }),
    ).toEqual({
      phase: "focus",
      fraction: 0.5,
      remainingSeconds: 750,
    });
    expect(focusSnapshot({ phase: "longBreak", remainingMs: null, phaseDurationMs: 0 })).toEqual({
      phase: "longBreak",
      fraction: null,
      remainingSeconds: null,
    });
  });
});

describe("R2.9 guided first opening", () => {
  it("fresh profile gets the goal card; existing profiles are left alone", () => {
    const base = { state: null, hasGoal: false, hasSubjects: false, hasContinueEntry: false };
    expect(onboardingSurface(base)).toBe("goal");
    expect(onboardingSurface({ ...base, hasSubjects: true })).toBe("none");
    expect(onboardingSurface({ ...base, hasGoal: true })).toBe("none");
  });

  it("skip/done never reappears; preparing becomes ready with a lesson", () => {
    const skipped = nextOnboardingState(null, "skip", null, NOW);
    expect(
      onboardingSurface({
        state: skipped,
        hasGoal: false,
        hasSubjects: false,
        hasContinueEntry: false,
      }),
    ).toBe("none");
    const preparing = nextOnboardingState(null, "choose-goal", "enem", NOW);
    expect(preparing.decisions).toBe(1);
    expect(
      onboardingSurface({
        state: preparing,
        hasGoal: true,
        hasSubjects: true,
        hasContinueEntry: false,
      }),
    ).toBe("preparing");
    expect(
      onboardingSurface({
        state: preparing,
        hasGoal: true,
        hasSubjects: true,
        hasContinueEntry: true,
      }),
    ).toBe("ready");
    const done = nextOnboardingState(preparing, "finish", null, NOW);
    expect(done.step).toBe("done");
    expect(done.decisions).toBeLessThanOrEqual(3);
  });

  it("parses stored state tolerantly (resumable)", () => {
    expect(
      parseOnboardingState({ step: "preparing", trackId: "enem", decisions: 1 }),
    ).toMatchObject({
      step: "preparing",
      trackId: "enem",
    });
    expect(parseOnboardingState({ step: "wall" })).toBeNull();
    expect(parseOnboardingState(null)).toBeNull();
  });
});

describe("R2.11 streak + daily goal", () => {
  it("ring fills by the fuller path; either path meets the goal", () => {
    const goal = { minutes: 25, questions: 10 };
    const partial = dailyGoalProgress(goal, { minutes: 10, questions: 8 });
    expect(partial.fraction).toBeCloseTo(0.8);
    expect(partial.met).toBe(false);
    expect(dailyGoalProgress(goal, { minutes: 0, questions: 10 }).met).toBe(true);
    expect(dailyGoalProgress(goal, { minutes: 30, questions: 0 }).met).toBe(true);
    expect(dailyGoalProgress(goal, { minutes: -5, questions: -1 }).fraction).toBe(0);
  });

  it("parses goal preferences to offered options with defaults", () => {
    expect(parseDailyGoal(null)).toEqual({ minutes: 25, questions: 10 });
    expect(parseDailyGoal({ minutes: 38, questions: 12 })).toEqual({ minutes: 40, questions: 10 });
  });

  it("freeze is consumed only when it bridges active days this week", () => {
    // 2026-12-22 is a Tuesday; Monday is 2026-12-21.
    const bridged = new Set(["2026-12-20", "2026-12-22"]);
    expect(freezeAvailableThisWeek(bridged, "2026-12-22")).toBe(false);
    const clean = new Set(["2026-12-21", "2026-12-22"]);
    expect(freezeAvailableThisWeek(clean, "2026-12-22")).toBe(true);
    expect(freezeAvailableThisWeek(new Set(), "2026-12-22")).toBe(true);
  });

  it("celebrates once per day, only when met", () => {
    expect(
      shouldCelebrateDailyGoal({ met: true, todayKey: "2026-12-22", lastCelebratedKey: null }),
    ).toBe(true);
    expect(
      shouldCelebrateDailyGoal({
        met: true,
        todayKey: "2026-12-22",
        lastCelebratedKey: "2026-12-22",
      }),
    ).toBe(false);
    expect(
      shouldCelebrateDailyGoal({ met: false, todayKey: "2026-12-22", lastCelebratedKey: null }),
    ).toBe(false);
  });
});
