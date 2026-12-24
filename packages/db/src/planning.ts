/**
 * Planning persistence (Stage 7): tasks/agenda, goals, study
 * sessions. Typed raw-SQL repositories over the injected driver
 * (D5), profile-scoped, soft delete with tombstones, merge-ready.
 * One `task` table serves agenda + task list (optional time block).
 * `study_session` is history: created by timer/manual entry, never
 * edited in the UI, soft-deletable by the user.
 */
import {
  GoalSchema,
  StudySessionSchema,
  TaskSchema,
  type DatabaseDriver,
  type Goal,
  type StudySession,
  type Task,
} from "@study-platform/core";

import { EntityRepository, MERGE_COLS, mergeParams, type Row } from "./content";

export const PLANNING_MIGRATION_SQL = `
  CREATE TABLE task (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    title TEXT NOT NULL,
    description TEXT,
    subject_id TEXT REFERENCES subject(id),
    topic_id TEXT REFERENCES topic(id),
    starts_at TEXT, ends_at TEXT,
    due_at TEXT, reminder_at TEXT,
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done')),
    completed_at TEXT,
    search_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL,
    CHECK ((starts_at IS NULL) = (ends_at IS NULL)),
    CHECK (starts_at IS NULL OR ends_at > starts_at)
  );
  CREATE INDEX idx_task_profile ON task (profile_id, deleted_at, status, due_at);
  CREATE INDEX idx_task_agenda ON task (profile_id, deleted_at, starts_at);
  CREATE INDEX idx_task_subject ON task (subject_id, deleted_at);
  CREATE INDEX idx_task_reminder ON task (profile_id, deleted_at, reminder_at);

  CREATE TABLE goal (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    kind TEXT NOT NULL CHECK (kind IN ('daily','weekly','monthly')),
    target_minutes INTEGER CHECK (target_minutes IS NULL OR target_minutes > 0),
    target_sessions INTEGER CHECK (target_sessions IS NULL OR target_sessions > 0),
    target_questions INTEGER CHECK (target_questions IS NULL OR target_questions > 0),
    subject_id TEXT REFERENCES subject(id),
    starts_on TEXT NOT NULL, ends_on TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL,
    CHECK (target_minutes IS NOT NULL OR target_sessions IS NOT NULL OR target_questions IS NOT NULL)
  );
  CREATE INDEX idx_goal_profile ON goal (profile_id, deleted_at, kind);

  CREATE TABLE study_session (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profile(id),
    subject_id TEXT REFERENCES subject(id),
    topic_id TEXT REFERENCES topic(id),
    started_at TEXT NOT NULL, ended_at TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
    kind TEXT NOT NULL CHECK (kind IN ('manual','free','pomodoro')),
    notes TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, origin_device_id TEXT NOT NULL,
    CHECK (ended_at >= started_at)
  );
  CREATE INDEX idx_session_profile ON study_session (profile_id, deleted_at, started_at);
  CREATE INDEX idx_session_subject ON study_session (subject_id, deleted_at, started_at);
`;

const base = (r: Row) => ({
  id: r.id as string,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
  deletedAt: r.deleted_at as string | null,
  originDeviceId: r.origin_device_id as string,
});

export const rowToTask = (r: Row): Task =>
  TaskSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    title: r.title,
    description: r.description,
    subjectId: r.subject_id,
    topicId: r.topic_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    dueAt: r.due_at,
    reminderAt: r.reminder_at,
    priority: r.priority,
    status: r.status,
    completedAt: r.completed_at,
    recurrence:
      typeof r.recurrence_json === "string" && r.recurrence_json
        ? (JSON.parse(r.recurrence_json) as unknown)
        : null,
    seriesId: r.series_id ?? null,
    occurrenceKey: r.occurrence_key ?? null,
  });

export const rowToGoal = (r: Row): Goal =>
  GoalSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    kind: r.kind,
    targetMinutes: r.target_minutes,
    targetSessions: r.target_sessions,
    targetQuestions: r.target_questions,
    subjectId: r.subject_id,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
  });

export const rowToStudySession = (r: Row): StudySession =>
  StudySessionSchema.parse({
    ...base(r),
    profileId: r.profile_id,
    subjectId: r.subject_id,
    topicId: r.topic_id,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSeconds: r.duration_seconds,
    kind: r.kind,
    notes: r.notes,
  });

export class TaskRepository extends EntityRepository<Task> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "task",
      columns: [
        "id",
        "profile_id",
        "title",
        "description",
        "subject_id",
        "topic_id",
        "starts_at",
        "ends_at",
        "due_at",
        "reminder_at",
        "priority",
        "status",
        "completed_at",
        "recurrence_json",
        "series_id",
        "occurrence_key",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.title,
        e.description,
        e.subjectId,
        e.topicId,
        e.startsAt,
        e.endsAt,
        e.dueAt,
        e.reminderAt,
        e.priority,
        e.status,
        e.completedAt,
        e.recurrence ? JSON.stringify(e.recurrence) : null,
        e.seriesId,
        e.occurrenceKey,
        ...mergeParams(e),
      ],
      fromRow: rowToTask,
      parse: (e) => TaskSchema.parse(e),
      searchText: (e) => `${e.title} ${e.description ?? ""}`,
    });
  }

  /** Live occurrence overrides of one series master (R2.16). */
  async listSeriesOverrides(profileId: string, seriesId: string): Promise<Task[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM task WHERE profile_id = ? AND series_id = ? AND deleted_at IS NULL
       ORDER BY occurrence_key ASC`,
      [profileId, seriesId],
    );
    return rows.map(rowToTask);
  }

  /** Live tasks, agenda first by start, then by due date, then creation. */
  async listForProfile(profileId: string): Promise<Task[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM task WHERE profile_id = ? AND deleted_at IS NULL
       ORDER BY status ASC, COALESCE(starts_at, due_at, created_at) ASC`,
      [profileId],
    );
    return rows.map(rowToTask);
  }
}

export class GoalRepository extends EntityRepository<Goal> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "goal",
      columns: [
        "id",
        "profile_id",
        "kind",
        "target_minutes",
        "target_sessions",
        "target_questions",
        "subject_id",
        "starts_on",
        "ends_on",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.kind,
        e.targetMinutes,
        e.targetSessions,
        e.targetQuestions,
        e.subjectId,
        e.startsOn,
        e.endsOn,
        ...mergeParams(e),
      ],
      fromRow: rowToGoal,
      parse: (e) => GoalSchema.parse(e),
    });
  }
}

export class StudySessionRepository extends EntityRepository<StudySession> {
  constructor(db: DatabaseDriver) {
    super(db, {
      table: "study_session",
      columns: [
        "id",
        "profile_id",
        "subject_id",
        "topic_id",
        "started_at",
        "ended_at",
        "duration_seconds",
        "kind",
        "notes",
        ...MERGE_COLS,
      ],
      toParams: (e) => [
        e.id,
        e.profileId,
        e.subjectId,
        e.topicId,
        e.startedAt,
        e.endedAt,
        e.durationSeconds,
        e.kind,
        e.notes,
        ...mergeParams(e),
      ],
      fromRow: rowToStudySession,
      parse: (e) => StudySessionSchema.parse(e),
    });
  }

  /** Live sessions, most recent first. */
  async listForProfile(profileId: string, limit = 500): Promise<StudySession[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM study_session WHERE profile_id = ? AND deleted_at IS NULL
       ORDER BY started_at DESC LIMIT ?`,
      [profileId, limit],
    );
    return rows.map(rowToStudySession);
  }
}
