import { describe, expect, it } from "vitest";

import {
  EMPTY_COLLECTION,
  initialScheduling,
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type ProfileCollection,
  type Question,
} from "@study-platform/core";

import { exportProfileFile, inspectProfileFile } from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const subjectId = uuidv7();
const NOW = "2026-12-22T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };
const randomBytes = (n: number) => new Uint8Array(n).fill(7);

const question: Question = {
  id: uuidv7(),
  profileId,
  subjectId,
  topicId: null,
  type: "multiple_choice",
  prompt: "Quanto é 2+2?",
  explanation: "FUVEST 2023 · Banco de Questões (bsvaz)\nref:ext-1",
  difficulty: "hard",
  source: "imported",
  aiProvider: "expanded-bank",
  aiModel: "license",
  payload: { options: ["3", "4"], correctIndex: 1 },
  sortOrder: 0,
  ...QUESTION_FIELD_DEFAULTS,
  bookmarked: true,
  personalNote: "cai sempre",
  editedAt: NOW,
  banca: "FUVEST",
  examYear: 2023,
  area: "matematica",
  ...base,
};
const flashcardId = uuidv7();
const tagId = uuidv7();
const examId = uuidv7();

const collection: ProfileCollection = {
  ...EMPTY_COLLECTION,
  profiles: [{ id: profileId, displayName: "Gabriel", ...base }],
  devices: [{ id: deviceId, label: "Galaxy S24+", platform: "android", firstSeenAt: NOW, ...base }],
  subjects: [
    {
      id: subjectId,
      profileId,
      categoryId: null,
      name: "Matemática",
      colorToken: null,
      icon: null,
      sortOrder: 0,
      archivedAt: null,
      isFavorite: false,
      ...base,
    },
  ],
  questions: [question],
  flashcards: [
    {
      id: flashcardId,
      profileId,
      subjectId,
      topicId: null,
      front: "2+2?",
      back: "4",
      source: "manual",
      aiProvider: null,
      aiModel: null,
      ...initialScheduling(new Date(NOW)),
      ...base,
    },
  ],
  tags: [{ id: tagId, profileId, name: "revisão", colorToken: null, ...base }],
  tagAssignments: [
    {
      id: uuidv7(),
      profileId,
      tagId,
      entityType: "question",
      entityId: question.id,
      ...base,
    },
    {
      id: uuidv7(),
      profileId,
      tagId,
      entityType: "flashcard",
      entityId: flashcardId,
      ...base,
    },
  ],
  exams: [
    {
      id: examId,
      profileId,
      name: "Simulado",
      config: {
        subjectIds: [],
        topicIds: [],
        difficulties: [],
        types: [],
        questionListId: null,
        count: 1,
        timeLimitSeconds: null,
        shuffle: false,
      },
      status: "finished",
      startedAt: NOW,
      finishedAt: NOW,
      timeLimitSeconds: null,
      totalQuestions: 1,
      correctCount: 1,
      score: 1,
      ...base,
    },
  ],
  examQuestions: [
    {
      id: uuidv7(),
      profileId,
      examId,
      questionId: question.id,
      sortOrder: 0,
      attemptId: null,
      questionSnapshot: question,
      ...base,
    },
  ],
  preferences: [
    {
      profileId,
      key: "reduceMotion",
      value: true,
      updatedAt: NOW,
      originDeviceId: deviceId,
    },
    {
      profileId,
      key: "hapticsEnabled",
      value: false,
      updatedAt: NOW,
      originDeviceId: deviceId,
    },
  ],
};

const exportFile = (input: ProfileCollection, exportKind: "compact" | "full") =>
  exportProfileFile({
    collection: input,
    exportKind,
    appVersion: "1.0.0",
    schemaVersion: 6,
    originDeviceId: deviceId,
    activeProfileId: profileId,
    randomBytes,
  });

describe("Refinement 2 Slice A in .studyprofile", () => {
  it("bookmark/note/metadata/tags travel in compact and full exports", () => {
    for (const kind of ["full", "compact"] as const) {
      const parsed = inspectProfileFile(exportFile(collection, kind));
      expect(parsed.collection.questions).toEqual([question]);
      expect(parsed.collection.tagAssignments.map((a) => a.entityType).sort()).toEqual([
        "flashcard",
        "question",
      ]);
      expect(parsed.collection.preferences).toEqual(collection.preferences);
    }
  });

  it("exam snapshot travels in full backups (history stays frozen)", () => {
    const parsed = inspectProfileFile(exportFile(collection, "full"));
    expect(parsed.collection.examQuestions[0]?.questionSnapshot).toEqual(question);
  });

  it("legacy questions without Slice A fields import with defaults", () => {
    const legacyQuestion = { ...question } as Record<string, unknown>;
    for (const key of [
      "bookmarked",
      "personalNote",
      "editedAt",
      "banca",
      "examYear",
      "orgao",
      "cargo",
      "area",
    ]) {
      delete legacyQuestion[key];
    }
    const legacy = {
      ...collection,
      questions: [legacyQuestion],
      examQuestions: collection.examQuestions.map((slot) => {
        const copy = { ...slot } as Record<string, unknown>;
        delete copy.questionSnapshot;
        return copy;
      }),
    } as unknown as ProfileCollection;
    const parsed = inspectProfileFile(exportFile(legacy, "full"));
    expect(parsed.collection.questions[0]?.bookmarked).toBe(false);
    expect(parsed.collection.questions[0]?.personalNote).toBeNull();
    expect(parsed.collection.questions[0]?.banca).toBeNull();
    expect(parsed.collection.examQuestions[0]?.questionSnapshot).toBeNull();
  });
});
