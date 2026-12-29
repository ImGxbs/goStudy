import { describe, expect, it } from "vitest";

import {
  isPhotoBankQuestion,
  PHOTO_SOURCE_NAME,
  photoBankHistory,
  photoBarKind,
  photoPreview,
  transcribedReady,
  type PhotoBankQuestionLike,
} from "./photo-logic";

function question(patch: Partial<PhotoBankQuestionLike> = {}): PhotoBankQuestionLike {
  return {
    id: "q1",
    prompt: "A raiz da função f(x) = 2x + 3 é:",
    source: "ai",
    sourceName: PHOTO_SOURCE_NAME,
    subjectId: "mat",
    topicId: null,
    type: "multiple_choice",
    createdAt: "2026-12-29T10:00:00.000Z",
    deletedAt: null,
    ...patch,
  };
}

describe("photo bank history (B)", () => {
  it("counts only marked AI questions, never other AI or manual ones", () => {
    expect(isPhotoBankQuestion(question())).toBe(true);
    expect(isPhotoBankQuestion(question({ sourceName: null }))).toBe(false);
    expect(isPhotoBankQuestion(question({ sourceName: "pollinations" }))).toBe(false);
    expect(isPhotoBankQuestion(question({ source: "manual" }))).toBe(false);
    expect(isPhotoBankQuestion(question({ deletedAt: "2026-12-29T11:00:00.000Z" }))).toBe(false);
  });

  it("orders newest first and drops unmarked rows", () => {
    const history = photoBankHistory([
      question({ id: "old", createdAt: "2026-12-28T10:00:00.000Z" }),
      question({ id: "ai-other", sourceName: null, createdAt: "2026-12-29T12:00:00.000Z" }),
      question({ id: "new", createdAt: "2026-12-29T10:00:00.000Z" }),
    ]);
    expect(history.map((entry) => entry.id)).toEqual(["new", "old"]);
  });

  it("dedupes by id so history rows never share a React key", () => {
    const history = photoBankHistory([
      question({ id: "dup" }),
      question({ id: "dup" }),
      question({ id: "other", createdAt: "2026-12-28T10:00:00.000Z" }),
    ]);
    expect(history.map((entry) => entry.id)).toEqual(["dup", "other"]);
  });
});

describe("photo bar kind (B)", () => {
  const base = { busy: false, hasResult: false, errorKind: null, offline: false } as const;

  it("ready first time, result after saving", () => {
    expect(photoBarKind(base)).toBe("ready");
    expect(photoBarKind({ ...base, hasResult: true })).toBe("result");
  });

  it("processing wins over everything (cancel stays visible)", () => {
    expect(photoBarKind({ ...base, busy: true, hasResult: true, errorKind: "ai" })).toBe(
      "processing",
    );
  });

  it("save failure and permission outrank offline/error", () => {
    expect(photoBarKind({ ...base, errorKind: "save", offline: true })).toBe("save-error");
    expect(photoBarKind({ ...base, errorKind: "permission", offline: true })).toBe("permission");
  });

  it("offline only blocks the empty state, never a saved result", () => {
    expect(photoBarKind({ ...base, offline: true })).toBe("offline");
    expect(photoBarKind({ ...base, offline: true, hasResult: true })).toBe("result");
    expect(photoBarKind({ ...base, errorKind: "ai" })).toBe("error");
    expect(photoBarKind({ ...base, errorKind: "pick" })).toBe("error");
  });
});

describe("photo preview (B)", () => {
  it("collapses whitespace and strips rich markers, no alternatives", () => {
    expect(photoPreview("**A raiz**  da\nfunção f(x) = 2x + 3 é:")).toBe(
      "A raiz da função f(x) = 2x + 3 é:",
    );
    expect(photoPreview("Veja ![figura](https://x.test/a.png) e responda")).toBe("Veja e responda");
  });

  it("caps long stems with an ellipsis at a word boundary", () => {
    const preview = photoPreview("palavra ".repeat(30).trim(), 40);
    expect(preview.length).toBeLessThanOrEqual(41);
    expect(preview.endsWith("…")).toBe(true);
  });
});

describe("transcription gate (B)", () => {
  it("keeps the 10-character minimum", () => {
    expect(transcribedReady("  curta  ")).toBe(false);
    expect(transcribedReady("questão colada inteira")).toBe(true);
  });
});
