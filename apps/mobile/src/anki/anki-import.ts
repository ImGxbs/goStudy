/**
 * Applying parsed Anki cards to the goStudy database and
 * collecting goStudy flashcards for .apkg export. Driver-level
 * (no Expo imports) so the whole round-trip is testable against
 * node:sqlite; anki-service.ts wires it to the device.
 *
 * Import is one-tap and automation-first: deck names become
 * subjects/topics (matched by normalized name, created when
 * missing), tags become goStudy tags, duplicates (same
 * normalized front+back, in the profile or earlier in the same
 * file) are skipped, and everything lands in one transaction —
 * a failure imports nothing. Backs stay hidden until reveal,
 * exactly like every other flashcard.
 */
import {
  normalizeSearchText,
  type DatabaseDriver,
  type Flashcard,
  type Subject,
  type Tag,
  type TagAssignment,
  type Topic,
} from "@study-platform/core";
import {
  FlashcardRepository,
  SubjectRepository,
  TagAssignmentRepository,
  TagRepository,
  TopicRepository,
} from "@study-platform/db";

import type { AnkiExportCard } from "./anki-format";
import { ankiDedupKey, deckNameFor, splitDeckName, type ParsedAnkiCard } from "./anki-logic";

export interface AnkiImportOutcome {
  imported: number;
  duplicates: number;
  subjectsCreated: number;
  topicsCreated: number;
  tagsCreated: number;
}

export interface ApplyAnkiImportInput {
  profileId: string;
  deviceId: string;
  cards: readonly ParsedAnkiCard[];
  /** Subject for Anki's built-in Default deck (localized by UI). */
  fallbackSubject: string;
  now?: Date;
  newId: () => string;
}

export async function applyAnkiImport(
  driver: DatabaseDriver,
  input: ApplyAnkiImportInput,
): Promise<AnkiImportOutcome> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const base = {
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    originDeviceId: input.deviceId,
  };
  const outcome: AnkiImportOutcome = {
    imported: 0,
    duplicates: 0,
    subjectsCreated: 0,
    topicsCreated: 0,
    tagsCreated: 0,
  };

  await driver.transaction(async (tx) => {
    const subjectsRepo = new SubjectRepository(tx);
    const topicsRepo = new TopicRepository(tx);
    const tagsRepo = new TagRepository(tx);
    const assignmentsRepo = new TagAssignmentRepository(tx);
    const flashcardsRepo = new FlashcardRepository(tx);

    const subjects = await subjectsRepo.list(input.profileId);
    const subjectByKey = new Map(subjects.map((s) => [normalizeSearchText(s.name), s]));
    let nextSubjectOrder = subjects.reduce((max, s) => Math.max(max, s.sortOrder + 1), 0);

    const topics = await topicsRepo.list(input.profileId);
    const topicByKey = new Map(
      topics.map((topic) => [`${topic.subjectId}\u0000${normalizeSearchText(topic.name)}`, topic]),
    );
    let nextTopicOrder = topics.reduce((max, topic) => Math.max(max, topic.sortOrder + 1), 0);

    const tags = await tagsRepo.list(input.profileId);
    const tagByKey = new Map(tags.map((tag) => [normalizeSearchText(tag.name), tag]));

    const existing = await flashcardsRepo.listFiltered(input.profileId);
    const seen = new Set(existing.map((card) => ankiDedupKey(card.front, card.back)));

    const resolveSubject = async (name: string): Promise<Subject> => {
      const key = normalizeSearchText(name);
      const found = subjectByKey.get(key);
      if (found) {
        if (found.archivedAt !== null) {
          const revived: Subject = { ...found, archivedAt: null, updatedAt: nowIso };
          await subjectsRepo.upsert(revived);
          subjectByKey.set(key, revived);
          return revived;
        }
        return found;
      }
      const subject: Subject = {
        id: input.newId(),
        profileId: input.profileId,
        categoryId: null,
        name,
        colorToken: null,
        icon: null,
        sortOrder: nextSubjectOrder,
        archivedAt: null,
        isFavorite: false,
        ...base,
      };
      nextSubjectOrder += 1;
      await subjectsRepo.upsert(subject);
      subjectByKey.set(key, subject);
      outcome.subjectsCreated += 1;
      return subject;
    };

    const resolveTopic = async (subjectId: string, name: string): Promise<Topic> => {
      const key = `${subjectId}\u0000${normalizeSearchText(name)}`;
      const found = topicByKey.get(key);
      if (found) return found;
      const topic: Topic = {
        id: input.newId(),
        profileId: input.profileId,
        subjectId,
        parentTopicId: null,
        name,
        sortOrder: nextTopicOrder,
        isFavorite: false,
        ...base,
      };
      nextTopicOrder += 1;
      await topicsRepo.upsert(topic);
      topicByKey.set(key, topic);
      outcome.topicsCreated += 1;
      return topic;
    };

    const resolveTag = async (name: string): Promise<Tag> => {
      const key = normalizeSearchText(name);
      const found = tagByKey.get(key);
      if (found) return found;
      const tag: Tag = {
        id: input.newId(),
        profileId: input.profileId,
        name,
        colorToken: null,
        ...base,
      };
      await tagsRepo.upsert(tag);
      tagByKey.set(key, tag);
      outcome.tagsCreated += 1;
      return tag;
    };

    for (const parsed of input.cards) {
      const dedupKey = ankiDedupKey(parsed.front, parsed.back);
      if (seen.has(dedupKey)) {
        outcome.duplicates += 1;
        continue;
      }
      seen.add(dedupKey);
      const { subject: subjectName, topic: topicName } = splitDeckName(
        parsed.deckName,
        input.fallbackSubject,
      );
      const subject = await resolveSubject(subjectName);
      const topic = topicName ? await resolveTopic(subject.id, topicName) : null;
      const flashcard: Flashcard = {
        id: input.newId(),
        profileId: input.profileId,
        subjectId: subject.id,
        topicId: topic?.id ?? null,
        front: parsed.front,
        back: parsed.back,
        source: "imported",
        aiProvider: "anki",
        aiModel: null,
        ...parsed.scheduling,
        ...base,
      };
      await flashcardsRepo.upsert(flashcard);
      for (const tagName of parsed.tags) {
        const tag = await resolveTag(tagName);
        const assignment: TagAssignment = {
          id: input.newId(),
          profileId: input.profileId,
          tagId: tag.id,
          entityType: "flashcard",
          entityId: flashcard.id,
          ...base,
        };
        await assignmentsRepo.upsert(assignment);
      }
      outcome.imported += 1;
    }
  });
  return outcome;
}

/** All live flashcards of the profile, shaped for .apkg export. */
export async function collectAnkiExport(
  driver: DatabaseDriver,
  profileId: string,
): Promise<AnkiExportCard[]> {
  const [flashcards, subjects, topics, tags, assignments] = await Promise.all([
    new FlashcardRepository(driver).listFiltered(profileId),
    new SubjectRepository(driver).list(profileId),
    new TopicRepository(driver).list(profileId),
    new TagRepository(driver).list(profileId),
    new TagAssignmentRepository(driver).list(profileId),
  ]);
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
  const topicById = new Map(topics.map((topic) => [topic.id, topic]));
  const tagById = new Map(tags.map((tag) => [tag.id, tag]));
  const tagNamesByCard = new Map<string, string[]>();
  for (const assignment of assignments) {
    if (assignment.entityType !== "flashcard") continue;
    const tag = tagById.get(assignment.tagId);
    if (!tag) continue;
    const list = tagNamesByCard.get(assignment.entityId) ?? [];
    list.push(tag.name);
    tagNamesByCard.set(assignment.entityId, list);
  }
  return flashcards
    .map((card) => ({
      front: card.front,
      back: card.back,
      deckName: deckNameFor(
        subjectById.get(card.subjectId)?.name ?? "goStudy",
        card.topicId ? (topicById.get(card.topicId)?.name ?? null) : null,
      ),
      tags: tagNamesByCard.get(card.id) ?? [],
      scheduling: {
        state: card.state,
        dueAt: card.dueAt,
        intervalDays: card.intervalDays,
        easeFactor: card.easeFactor,
        repetitions: card.repetitions,
        lapses: card.lapses,
        lastReviewedAt: card.lastReviewedAt,
        stability: card.stability,
        difficultyState: card.difficultyState,
      },
    }))
    .sort((a, b) => a.deckName.localeCompare(b.deckName) || a.front.localeCompare(b.front));
}
