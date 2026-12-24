import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import {
  EMPTY_COLLECTION,
  initialScheduling,
  ATTEMPT_FIELD_DEFAULTS,
  QUESTION_FIELD_DEFAULTS,
  uuidv7,
  type ProfileCollection,
} from "@study-platform/core";

import { exportProfileFile, inspectProfileFile, previewMerge } from "../src/index";

const deviceId = uuidv7();
const profileId = uuidv7();
const subjectId = uuidv7();
const questionId = uuidv7();
const flashcardId = uuidv7();
const examId = uuidv7();
const NOW = "2026-12-21T10:00:00.000Z";
const base = { createdAt: NOW, updatedAt: NOW, deletedAt: null, originDeviceId: deviceId };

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
  questions: [
    {
      id: questionId,
      profileId,
      subjectId,
      topicId: null,
      type: "multiple_choice",
      prompt: "Quanto é 2+2?",
      explanation: null,
      difficulty: "easy",
      source: "manual",
      aiProvider: null,
      aiModel: null,
      ...QUESTION_FIELD_DEFAULTS,
      sortOrder: 0,
      payload: { options: ["3", "4"], correctIndex: 1 },
      ...base,
    },
    {
      id: uuidv7(),
      profileId,
      subjectId,
      topicId: null,
      type: "fill_blank",
      prompt: "Complete.",
      explanation: null,
      difficulty: "medium",
      source: "imported",
      aiProvider: null,
      aiModel: null,
      ...QUESTION_FIELD_DEFAULTS,
      sortOrder: 1,
      payload: { text: "A capital é ___.", answers: [["Brasília", "brasilia"]] },
      ...base,
    },
  ],
  questionLists: [{ id: uuidv7(), profileId, name: "Revisão", description: null, ...base }],
  attempts: [
    {
      id: uuidv7(),
      profileId,
      questionId,
      examId: null,
      answer: { type: "multiple_choice", selectedIndex: 1 },
      isCorrect: true,
      score: 1,
      answeredAt: NOW,
      durationMs: 4000,
      ...ATTEMPT_FIELD_DEFAULTS,
      ...base,
    },
  ],
  exams: [
    {
      id: examId,
      profileId,
      name: "Simulado 1",
      config: {
        subjectIds: [subjectId],
        topicIds: [],
        difficulties: [],
        types: [],
        questionListId: null,
        count: 1,
        timeLimitSeconds: 600,
        shuffle: true,
      },
      status: "finished",
      startedAt: NOW,
      finishedAt: NOW,
      timeLimitSeconds: 600,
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
      questionId,
      sortOrder: 0,
      attemptId: null,
      questionSnapshot: null,
      ...base,
    },
  ],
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
      state: "review",
      intervalDays: 6,
      repetitions: 2,
      lastReviewedAt: NOW,
      ...base,
    },
  ],
  flashcardReviews: [
    {
      id: uuidv7(),
      profileId,
      flashcardId,
      grade: "good",
      reviewedAt: NOW,
      previousIntervalDays: 1,
      nextIntervalDays: 6,
      previousState: "review",
      nextState: "review",
      easeFactor: 2.5,
      durationMs: null,
      ...base,
    },
  ],
};
// Link list item + exam attempt after ids exist.
collection.questionListItems = [
  {
    id: uuidv7(),
    profileId,
    listId: collection.questionLists[0]!.id,
    questionId,
    sortOrder: 0,
    ...base,
  },
];
collection.examQuestions[0]!.attemptId = collection.attempts[0]!.id;

let counter = 0;
const randomBytes = (length: number) =>
  new Uint8Array(length).map(() => (counter = (counter + 37) % 256));

const options = {
  collection,
  appVersion: "0.1.0",
  schemaVersion: 3,
  originDeviceId: deviceId,
  activeProfileId: profileId,
  randomBytes,
};

describe("Stage 5 learning collections in .studyprofile", () => {
  it("full backup round-trips learning data (plain and encrypted)", () => {
    const plain = inspectProfileFile(exportProfileFile({ ...options, exportKind: "full" }));
    expect(plain.collection).toEqual(collection);
    expect(plain.manifest.formatVersion).toBe(1);
    expect(plain.manifest.collections.questions?.count).toBe(2);
    expect(plain.manifest.collections.flashcards?.file).toBe("flashcards.json");
    expect(plain.manifest.collections.attempts?.count).toBe(1);

    const encrypted = inspectProfileFile(
      exportProfileFile({ ...options, exportKind: "full", password: "segredo-forte" }),
      "segredo-forte",
    );
    expect(encrypted.collection).toEqual(collection);
  });

  it("compact export carries questions/flashcards but strips history", () => {
    const compact = inspectProfileFile(exportProfileFile({ ...options, exportKind: "compact" }));
    expect(compact.collection.questions).toHaveLength(2);
    expect(compact.collection.questionLists).toHaveLength(1);
    expect(compact.collection.flashcards).toHaveLength(1);
    expect(compact.collection.flashcards[0]?.intervalDays).toBe(6);
    expect(compact.collection.attempts).toEqual([]);
    expect(compact.collection.exams).toEqual([]);
    expect(compact.collection.examQuestions).toEqual([]);
    expect(compact.collection.flashcardReviews).toEqual([]);
    expect(compact.manifest.collections.attempts?.count).toBe(0);
  });

  it("preview counts learning collections; history is append-only", () => {
    const preview = previewMerge(collection, EMPTY_COLLECTION);
    expect(preview.questions.inserted).toBe(2);
    expect(preview.flashcards.inserted).toBe(1);
    expect(preview.attempts.inserted).toBe(1);
    expect(preview.exams.inserted).toBe(1);
    expect(preview.flashcardReviews.inserted).toBe(1);

    // Same history again: unchanged, never "updated", even if newer.
    const mutated: ProfileCollection = {
      ...collection,
      attempts: [{ ...collection.attempts[0]!, updatedAt: "2026-12-22T10:00:00.000Z" }],
      questions: [
        { ...collection.questions[0]!, prompt: "Editada?", updatedAt: "2026-12-22T10:00:00.000Z" },
        collection.questions[1]!,
      ],
    };
    const second = previewMerge(mutated, collection);
    expect(second.attempts).toEqual({
      incoming: 1,
      inserted: 0,
      updated: 0,
      unchanged: 1,
      deleted: 0,
    });
    expect(second.questions.updated).toBe(1);
  });

  it("still imports a Stage 4 file without learning collections", async () => {
    const { sha256 } = await import("@noble/hashes/sha2.js");
    const hex = (bytes: Uint8Array) =>
      [...sha256(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const profileJson = strToU8(
      JSON.stringify({
        profiles: collection.profiles,
        preferences: [],
        devices: collection.devices,
      }),
    );
    const subjectsJson = strToU8(JSON.stringify(collection.subjects));
    const manifestJson = strToU8(
      JSON.stringify({
        magic: "studyprofile",
        formatVersion: 1,
        exportKind: "full",
        exportedAt: NOW,
        appVersion: "0.1.0",
        schemaVersion: 2,
        profile: { id: profileId, displayName: "Gabriel" },
        originDeviceId: deviceId,
        collections: {
          profile: { file: "profile.json", count: 1, sha256: hex(profileJson) },
          subjects: { file: "subjects.json", count: 1, sha256: hex(subjectsJson) },
        },
        encryption: null,
      }),
    );
    const legacy = zipSync({
      "manifest.json": manifestJson,
      "manifest.sha256": strToU8(hex(manifestJson)),
      "profile.json": profileJson,
      "subjects.json": subjectsJson,
    });
    const parsed = inspectProfileFile(legacy);
    expect(parsed.collection.subjects).toHaveLength(1);
    expect(parsed.collection.questions).toEqual([]);
    expect(parsed.collection.flashcards).toEqual([]);
    expect(parsed.collection.attempts).toEqual([]);
  });

  it("rejects a tampered learning collection file", () => {
    const bytes = exportProfileFile({ ...options, exportKind: "full" });
    const entries = unzipSync(bytes);
    entries["questions.json"] = strToU8("[]");
    expect(() => inspectProfileFile(zipSync(entries))).toThrow();
  });
});
