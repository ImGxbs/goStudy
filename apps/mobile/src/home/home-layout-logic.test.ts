import { describe, expect, it } from "vitest";

import type { Lesson, Subject, Topic } from "@study-platform/core";

import {
  continueLearningRows,
  firstName,
  greetingPeriod,
  homeNextStep,
  studyTimeParts,
  subjectTiles,
  weekDotState,
} from "./home-layout-logic";

const subject = (id: string, name: string): Subject =>
  ({
    id,
    profileId: "p1",
    categoryId: null,
    name,
    colorToken: null,
    icon: "book-open",
    sortOrder: 0,
    archivedAt: null,
    isFavorite: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "test",
  }) as Subject;

const topic = (id: string, subjectId: string, name: string): Topic =>
  ({
    id,
    profileId: "p1",
    subjectId,
    parentTopicId: null,
    name,
    sortOrder: 0,
    isFavorite: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    deletedAt: null,
    originDeviceId: "test",
  }) as Topic;

const lesson = (
  id: string,
  subjectId: string,
  topicId: string,
  completedAt: string | null,
  lastOpenedAt: string | null = null,
): Lesson =>
  ({
    id,
    profileId: "p1",
    subjectId,
    topicId,
    title: id,
    completedAt,
    lastOpenedAt,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
  }) as Lesson;

describe("home layout logic", () => {
  it("greets by local time of day", () => {
    expect(greetingPeriod(9)).toBe("morning");
    expect(greetingPeriod(14)).toBe("afternoon");
    expect(greetingPeriod(21)).toBe("evening");
    expect(greetingPeriod(3)).toBe("evening");
  });

  it("uses first name and splits study time", () => {
    expect(firstName("Gabriel Sanches")).toBe("Gabriel");
    expect(studyTimeParts(200)).toEqual({ hours: 3, minutes: 20 });
    expect(studyTimeParts(-5)).toEqual({ hours: 0, minutes: 0 });
  });

  it("maps week dots with rest counting as plan kept", () => {
    const base = {
      dateKey: "2026-12-21",
      weekday: 1,
      active: false,
      isToday: false,
      isFuture: false,
      isRest: false,
      isMarkedRest: false,
    };
    expect(weekDotState({ ...base, active: true })).toBe("done");
    expect(weekDotState({ ...base, isRest: true })).toBe("rest");
    expect(weekDotState({ ...base, isToday: true })).toBe("today");
    expect(weekDotState({ ...base, isFuture: true })).toBe("future");
    expect(weekDotState(base)).toBe("missed");
  });

  it("orders continue rows in-progress first, then not started", () => {
    const subjects = [
      subject("s1", "Matemática"),
      subject("s2", "Português"),
      subject("s3", "Biologia"),
    ];
    const topics = [
      topic("t1", "s1", "Funções"),
      topic("t2", "s2", "Interpretação"),
      topic("t3", "s3", "Fotossíntese"),
    ];
    const lessons = [
      lesson("l1", "s1", "t1", "2026-12-20T00:00:00.000Z", "2026-12-22T00:00:00.000Z"),
      lesson("l2", "s1", "t1", null),
      lesson("l3", "s2", "t2", null),
      lesson("l4", "s3", "t3", "2026-12-19T00:00:00.000Z"),
    ];
    const rows = continueLearningRows(subjects, topics, lessons);
    expect(rows.map((row) => row.subject.id)).toEqual(["s1", "s2"]);
    expect(rows[0]).toMatchObject({
      moduleName: "Funções",
      lessonsWatched: 1,
      lessonsTotal: 2,
      fraction: 0.5,
    });
    expect(subjectTiles(subjects, topics, lessons).map((row) => row.subject.id)).toEqual([
      "s1",
      "s2",
      "s3",
    ]);
  });

  it("never leaves continue empty when everything is watched", () => {
    const subjects = [subject("s1", "Matemática")];
    const topics = [topic("t1", "s1", "Funções")];
    const lessons = [lesson("l1", "s1", "t1", "2026-12-20T00:00:00.000Z")];
    expect(continueLearningRows(subjects, topics, lessons)).toHaveLength(1);
    expect(continueLearningRows([], [], [])).toEqual([]);
  });
});

describe("homeNextStep", () => {
  const none = {
    preparing: false,
    newlyUnlocked: 0,
    agendaHiddenFromFold: false,
    continueLessonPending: false,
    nearMilestone: false,
    studyNowAvailable: false,
  };

  it("ends the screen when nothing real is pending beyond the fold", () => {
    expect(homeNextStep(none)).toBeNull();
  });

  it("picks exactly one line by priority, app-decided", () => {
    expect(homeNextStep({ ...none, studyNowAvailable: true })).toBe("studyNow");
    expect(homeNextStep({ ...none, studyNowAvailable: true, nearMilestone: true })).toBe(
      "nearMilestone",
    );
    expect(
      homeNextStep({
        ...none,
        studyNowAvailable: true,
        nearMilestone: true,
        continueLessonPending: true,
      }),
    ).toBe("continueLesson");
    expect(
      homeNextStep({
        ...none,
        continueLessonPending: true,
        agendaHiddenFromFold: true,
      }),
    ).toBe("agenda");
    expect(homeNextStep({ ...none, agendaHiddenFromFold: true, newlyUnlocked: 2 })).toBe(
      "achievement",
    );
    expect(homeNextStep({ ...none, newlyUnlocked: 1, preparing: true })).toBe("preparing");
  });
});
