import { describe, expect, it } from "vitest";

import type { Lesson, Question } from "@study-platform/core";

import {
  consumeReplacements,
  enqueueReplacement,
  parseReplacementQueue,
  replacementNeedFor,
  REPLACEMENT_QUEUE_CAP,
  withoutQualityFlagged,
} from "./quality-flag-logic";
import {
  applyReplacement,
  healthAfterEmbedUnavailable,
  nextVideoHealth,
  pickReplacementCandidate,
  replacementAttribution,
  type ReplacementCandidate,
} from "./video-health-logic";

const NOW = "2026-12-22T10:00:00.000Z";

describe("report-question replacement queue", () => {
  it("parses defensively and merges duplicate needs", () => {
    expect(parseReplacementQueue(null)).toEqual([]);
    expect(parseReplacementQueue("not json")).toEqual([]);
    expect(parseReplacementQueue('[{"bad":true}]')).toEqual([]);
    const need = { subjectId: "s1", topicId: "t1", difficulty: "easy" as const, queuedAt: NOW };
    const queue = enqueueReplacement(enqueueReplacement([], need), need);
    expect(queue).toHaveLength(1);
    expect(parseReplacementQueue(JSON.stringify(queue))).toEqual(queue);
  });

  it("caps the queue and consumes fulfilled needs", () => {
    let queue = parseReplacementQueue(null);
    for (let index = 0; index < REPLACEMENT_QUEUE_CAP + 5; index += 1) {
      queue = enqueueReplacement(queue, {
        subjectId: `s${index}`,
        topicId: null,
        difficulty: "medium",
        queuedAt: NOW,
      });
    }
    expect(queue).toHaveLength(REPLACEMENT_QUEUE_CAP);
    const after = consumeReplacements(queue, [queue[0]!]);
    expect(after).toHaveLength(REPLACEMENT_QUEUE_CAP - 1);
    expect(after.some((entry) => entry.subjectId === queue[0]!.subjectId)).toBe(false);
  });

  it("builds the need from the reported question and hides flagged items", () => {
    const question = {
      id: "q1",
      subjectId: "s1",
      topicId: "t1",
      difficulty: "hard",
      qualityFlaggedAt: NOW,
    } as Question;
    expect(replacementNeedFor(question, NOW)).toEqual({
      subjectId: "s1",
      topicId: "t1",
      difficulty: "hard",
      queuedAt: NOW,
    });
    const clean = { ...question, id: "q2", qualityFlaggedAt: null } as Question;
    expect(withoutQualityFlagged([question, clean]).map((entry) => entry.id)).toEqual(["q2"]);
  });
});

describe("video health state machine", () => {
  it("unknown (offline) never changes state", () => {
    for (const videoHealth of ["unknown", "ok", "suspect", "dead"] as const) {
      const transition = nextVideoHealth({ videoHealth, videoHealthFailures: 1 }, "unknown");
      expect(transition.changed).toBe(false);
      expect(transition.videoHealth).toBe(videoHealth);
      expect(transition.replaceNow).toBe(false);
    }
  });

  it("gone twice: suspect then dead + replace; available resets", () => {
    const first = nextVideoHealth({ videoHealth: "ok", videoHealthFailures: 0 }, "gone");
    expect(first).toMatchObject({ videoHealth: "suspect", replaceNow: false });
    const second = nextVideoHealth(
      { videoHealth: first.videoHealth, videoHealthFailures: first.videoHealthFailures },
      "gone",
    );
    expect(second).toMatchObject({ videoHealth: "dead", replaceNow: true });
    const recovered = nextVideoHealth(
      { videoHealth: "suspect", videoHealthFailures: 1 },
      "available",
    );
    expect(recovered).toMatchObject({ videoHealth: "ok", videoHealthFailures: 0 });
  });

  it("embed unavailable counts as one definitive signal", () => {
    expect(
      healthAfterEmbedUnavailable({ videoHealth: "unknown", videoHealthFailures: 0 }).videoHealth,
    ).toBe("suspect");
    expect(
      healthAfterEmbedUnavailable({ videoHealth: "suspect", videoHealthFailures: 1 }).replaceNow,
    ).toBe(true);
  });
});

describe("replacement selection + application", () => {
  const candidate = (over: Partial<ReplacementCandidate>): ReplacementCandidate => ({
    providerRef: "new12345678",
    title: "Função quadrática completa",
    url: "https://www.youtube.com/watch?v=new12345678",
    thumbnailUrl: null,
    durationSeconds: 900,
    channelTitle: "Canal Novo",
    viewCount: 1000,
    ...over,
  });

  it("excludes existing/dead refs, absurd durations and off-topic titles", () => {
    const picked = pickReplacementCandidate(
      [
        candidate({ providerRef: "dead1234567", viewCount: 999_999 }),
        candidate({ providerRef: "short123456", durationSeconds: 60 }),
        candidate({ providerRef: "offtopic123", title: "Receita de bolo de cenoura" }),
        candidate({ providerRef: "good1234567", viewCount: 10 }),
      ],
      {
        lessonTitle: "Função quadrática",
        moduleName: "Funções",
        subjectName: "Matemática",
        excludeRefs: new Set(["dead1234567"]),
      },
    );
    expect(picked?.providerRef).toBe("good1234567");
    expect(
      pickReplacementCandidate([candidate({ title: "Nada a ver" })], {
        lessonTitle: "Função quadrática",
        moduleName: "Funções",
        subjectName: "Matemática",
        excludeRefs: new Set(),
      }),
    ).toBeNull();
  });

  it("preserves progress/order/topic and swaps attribution", () => {
    const lesson = {
      id: "lesson-1",
      topicId: "topic-1",
      title: "Função quadrática (antiga)",
      description: "[goStudy:path step=3]\nCanal: Canal Antigo · YouTube",
      url: "https://www.youtube.com/watch?v=dead1234567",
      providerRef: "dead1234567",
      thumbnailUrl: "https://i.ytimg.com/old.jpg",
      durationSeconds: 600,
      sortOrder: 3,
      completedAt: NOW,
      lastOpenedAt: NOW,
      isFavorite: true,
      videoHealth: "dead",
      videoHealthFailures: 2,
      videoHealthCheckedAt: NOW,
      videoReplacedFromRef: null,
      videoReplacedAt: null,
      updatedAt: NOW,
    } as Lesson;
    const replaced = applyReplacement(lesson, candidate({}), {
      nowIso: NOW,
      replacedNote: "Vídeo substituído automaticamente (o original saiu do ar).",
    });
    expect(replaced.id).toBe("lesson-1");
    expect(replaced.topicId).toBe("topic-1");
    expect(replaced.sortOrder).toBe(3);
    expect(replaced.completedAt).toBe(NOW);
    expect(replaced.lastOpenedAt).toBe(NOW);
    expect(replaced.isFavorite).toBe(true);
    expect(replaced.providerRef).toBe("new12345678");
    expect(replaced.videoHealth).toBe("ok");
    expect(replaced.videoReplacedFromRef).toBe("dead1234567");
    expect(replaced.description).toContain("[goStudy:path step=3]");
    expect(replaced.description).toContain("Canal: Canal Novo · YouTube");
    expect(replaced.description).not.toContain("Canal Antigo");
    expect(replaced.description).toContain("substituído automaticamente");
  });

  it("attribution is idempotent across repeated replacements", () => {
    const once = replacementAttribution("Intro\nCanal: A · YouTube", "B", "NOTE");
    const twice = replacementAttribution(once, "C", "NOTE");
    expect(twice.match(/NOTE/g)).toHaveLength(1);
    expect(twice).toContain("Canal: C · YouTube");
    expect(twice).not.toContain("Canal: B");
  });
});
