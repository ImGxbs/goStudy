import { describe, expect, it } from "vitest";

import type { Subject, Topic } from "@study-platform/core";

import {
  applyClozeMarks,
  flashcardPresets,
  flashcardStudyContext,
  hasClozeMarks,
  inferManualTarget,
  parseQuickCapture,
} from "./flashcard-creation-logic";

const subject = (id: string, name: string): Subject => ({ id, name }) as Subject;
const topic = (id: string, subjectId: string, name: string): Topic =>
  ({ id, subjectId, name }) as Topic;

const mat = subject("mat", "Matemática");
const funcoes = topic("fun", "mat", "Funções");

describe("flashcardStudyContext", () => {
  it("prefers continue-watching (subject, module, lesson)", () => {
    const context = flashcardStudyContext({
      subjects: [mat],
      topics: [funcoes],
      continueWatching: {
        subject: mat,
        topic: funcoes,
        lesson: { id: "l1", title: "Função afim" },
      },
      latestAttemptSubjectId: null,
    });
    expect(context).toMatchObject({
      subjectId: "mat",
      topicId: "fun",
      lessonTitle: "Função afim",
    });
  });

  it("falls back to first subject, null only with no subject", () => {
    expect(
      flashcardStudyContext({
        subjects: [mat],
        topics: [funcoes],
        continueWatching: null,
        latestAttemptSubjectId: null,
      })?.topicId,
    ).toBe("fun");
    expect(
      flashcardStudyContext({
        subjects: [],
        topics: [],
        continueWatching: null,
        latestAttemptSubjectId: null,
      }),
    ).toBeNull();
  });
});

describe("flashcardPresets", () => {
  const context = {
    subjectId: "mat",
    subjectName: "Matemática",
    topicId: "fun",
    topicName: "Funções",
    lessonId: "l1",
    lessonTitle: "Função afim",
  };
  const data = {
    subjects: [mat],
    topics: [funcoes],
    questions: [],
    attempts: [],
    accuracyBySubject: [{ subjectId: "mat", accuracy: 0.4, answered: 10 }],
  };

  it("module/errors/lesson presets, difficulty follows mastery", () => {
    const presets = flashcardPresets({ context, data, cardsInModule: 6 });
    expect(presets.map((preset) => preset.id)).toEqual(["module", "errors", "lesson"]);
    expect(presets[0]?.count).toBe(6);
    expect(presets[0]?.action.difficulty).toBe("easy");
    expect(presets[2]?.action.sourceText).toBe("Função afim");
  });

  it("no lesson preset without a current lesson", () => {
    const presets = flashcardPresets({
      context: { ...context, lessonId: null, lessonTitle: null },
      data,
      cardsInModule: 0,
    });
    expect(presets.map((preset) => preset.id)).toEqual(["module", "errors"]);
  });
});

describe("inferManualTarget", () => {
  const context = {
    subjectId: "mat",
    subjectName: "Matemática",
    topicId: "fun",
    topicName: "Funções",
    lessonId: null,
    lessonTitle: null,
  };

  it("new card inherits study context; edit keeps its own", () => {
    expect(
      inferManualTarget({
        context,
        editing: null,
        overrideSubjectId: null,
        overrideTopicId: null,
        overrideTouched: false,
      }),
    ).toEqual({ subjectId: "mat", topicId: "fun" });
    expect(
      inferManualTarget({
        context,
        editing: { subjectId: "fis", topicId: null },
        overrideSubjectId: null,
        overrideTopicId: null,
        overrideTouched: false,
      }),
    ).toEqual({ subjectId: "fis", topicId: null });
  });

  it("explicit Mais opções override wins", () => {
    expect(
      inferManualTarget({
        context,
        editing: null,
        overrideSubjectId: "qui",
        overrideTopicId: "org",
        overrideTouched: true,
      }),
    ).toEqual({ subjectId: "qui", topicId: "org" });
  });
});

describe("parseQuickCapture", () => {
  it("structured lines become cards locally", () => {
    expect(parseQuickCapture("Capital da França :: Paris\n2+2 - 4")).toEqual([
      { front: "Capital da França", back: "Paris" },
      { front: "2+2", back: "4" },
    ]);
  });

  it("prose returns null (AI path), empty returns null", () => {
    expect(
      parseQuickCapture("A fotossíntese converte luz em energia química nas plantas."),
    ).toBeNull();
    expect(parseQuickCapture("  \n ")).toBeNull();
  });
});

describe("cloze marks", () => {
  it("==term== becomes engine syntax, numbered", () => {
    expect(applyClozeMarks("A capital é ==Paris==, na ==França==")).toBe(
      "A capital é {{c1::Paris}}, na {{c2::França}}",
    );
    expect(hasClozeMarks("==Paris==")).toBe(true);
    expect(hasClozeMarks("sem marca")).toBe(false);
  });
});
