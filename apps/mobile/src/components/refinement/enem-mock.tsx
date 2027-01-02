/**
 * R2.1 real ENEM mock + quick mock, in Praticar → Ferramentas.
 * Full mock: official areas/order/timing (day 1 Linguagens +
 * Ciências Humanas + essay slot 5h30; day 2 Ciências da Natureza +
 * Matemática 5h), two-day or single structure, completable across
 * app restarts (exam slots + mock record + R1.2 resume pointer),
 * answers/commentary hidden until the whole mock finishes, TRI
 * result labeled as a rough estimate with its range. Quick mock:
 * 15 questions, ~30 min. Home is ENEM/SISU A "Nota e próximo
 * passo" (enem-sisu-home): hero estimate/leverage or contextual
 * continue, tappable areas, grade and fixed bar; SISU form only
 * in the Ajustar sheet (user-entered cutoffs only). Questions
 * come from the local bank filled by the
 * expanded official bank / ENEM API — keyless, no AI, partial
 * coverage stated honestly.
 *
 * Responder questão A+C+B (2026-12-30): EXAM mode on the unified
 * shell — selecting auto-saves (selection never lost on map
 * jump/finish/timer; the old Confirmar gate and 45 inline chips
 * are gone), Anterior · Próxima · Finalizar pinned above the
 * island, ExamMapSheet (respondida/branco/marcada/atual +
 * pendentes), mark for review, pause hides the question and
 * freezes the clock in session (remaining is not persisted in
 * the mock record — leaving keeps answers + resume pointer, the
 * wall clock from the exam start keeps counting; copy says only
 * what is true), finish sheet naming the blanks, exit sheet,
 * SaveErrorNotice retry, input locked while saving, no
 * confidence/feedback during. Result review =
 * ReviewQuestionCard (conceptLabel subject · area; explanation
 * from attached/cached commentary; TutorPanel explicit-tap
 * only, cached per question, never auto-generated, never
 * blocking navigation). No Alert.alert left in this file.
 */
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  isAnnulledQuestion,
  type Attempt,
  type EssaySubmission,
  type Question,
} from "@study-platform/core";

import { listEssays } from "../../refinement/ai-tools-service";
import {
  abandonEnemMock,
  activeEnemMock,
  attachEssayToMock,
  finishEnemPart,
  loadEnemMocks,
  prepareEnemMock,
  startEnemDay2,
  subjectAreaMap,
  type EnemPrepareProgress,
} from "../../refinement/refinement2b-service";
import {
  ENEM_AREA_LABEL_KEYS,
  ENEM_DAY_TIME_LIMIT_SECONDS,
  latestFinishedEnemMock,
  QUICK_MOCK_TIME_LIMIT_SECONDS,
  type EnemArea,
  type EnemMockKind,
  type EnemMockRecord,
  type EnemMockStructure,
} from "../../refinement/refinement2b-logic";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import {
  draftFromAnswer,
  draftToAnswer,
  emptyDraft,
  formatClock,
  isDraftComplete,
  type AnswerDraft,
} from "../../services/learning-logic";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import {
  answerExamQuestion,
  examEntries,
  type PracticeData,
} from "../../services/learning-service";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useTheme } from "../../theme-context";
import { applyExtraTime } from "../../product/slice7-logic";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  AnswerSessionHeader,
  ExamMapSheet,
  ExitSessionSheet,
  FinishExamSheet,
  PausedSessionView,
  ReviewQuestionCard,
  SaveErrorNotice,
} from "../answer-session/answer-session";
import { blankIndexes } from "../answer-session/answer-session-logic";
import { GlassIconTile } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { SectionBack } from "../hub";
import { QuestionAnnotationBar } from "../learning/annotation";
import { AnswerInput } from "../learning/answer-input";
import { QuestionStemCard } from "../learning/question-stem";
import { Notice, QuestionChips, useLearningStyles } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { useScreenScroll, type MeasurableNode } from "../screen";
import { SectionHeader } from "../section-header";
import { InlineLoading } from "../skeleton";
import { TutorPanel } from "./ai-tools";
import { CelebrationHero } from "../celebration-p6";
import { celebrationP6Eligible } from "../celebration-p6-logic";
import {
  AnimatedResultCount,
  ResultDeltaEntrance,
  useResultCountController,
} from "../../result-count";
import { countIntegerAt } from "../../result-count-logic";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { isMilestoneSession } from "../../session/session-viva-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";
import { QuestionReadAloud } from "./read-aloud";
import { EnemSisuHome } from "./enem-sisu-home";
import { pickEnemTrainingSubject } from "../../refinement/enem-sisu-a-logic";

type Part = "day1" | "day2" | "single";

const FILTER_ICON = "filter-outline" as const;
const CELEBRATION_LOADING_TEST_ID = "enem-celebration-loading";
const PAUSE_ICON = "pause-circle-outline" as const;
const MAP_SHEET = "map" as const;
const FINISH_SHEET = "finish" as const;
const EXIT_SHEET = "exit" as const;

function sessionKey(session: SessionState): string {
  return session.record.id + ":" + session.part;
}

interface SessionState {
  record: EnemMockRecord;
  part: Part;
  questions: Question[];
  index: number;
  drafts: Record<string, AnswerDraft>;
  attempts: Record<string, Attempt | null>;
  startedAtMs: number;
  timeLimitSeconds: number;
}

type ViewState =
  | { kind: "home" }
  | { kind: "preparing" }
  | { kind: "empty" }
  | { kind: "session"; session: SessionState }
  // Pilot C B: justFinished only when arriving from finishing the
  // mock — opening a past result from history never re-celebrates.
  | { kind: "result"; record: EnemMockRecord; justFinished?: boolean | undefined };

function partTimeLimit(record: EnemMockRecord, part: Part): number {
  // Slice 7 tempo extra preset applies to every mock part.
  const extra = useUiStore.getState().extraTimePercent;
  if (record.kind === "quick") return applyExtraTime(QUICK_MOCK_TIME_LIMIT_SECONDS, extra);
  if (part === "day1") return applyExtraTime(ENEM_DAY_TIME_LIMIT_SECONDS[1], extra);
  if (part === "day2") return applyExtraTime(ENEM_DAY_TIME_LIMIT_SECONDS[2], extra);
  return applyExtraTime(ENEM_DAY_TIME_LIMIT_SECONDS[1] + ENEM_DAY_TIME_LIMIT_SECONDS[2], extra);
}

function currentPart(record: EnemMockRecord): Part {
  if (record.structure === "single") return "single";
  return record.examIds.day2 ? "day2" : "day1";
}

export function EnemMockSection({
  data,
  onChanged,
  onOpenEssay,
  autoResume = false,
}: {
  data: PracticeData;
  onChanged: () => void;
  onOpenEssay: () => void;
  autoResume?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [mocks, setMocks] = useState<EnemMockRecord[]>([]);
  const [essays, setEssays] = useState<EssaySubmission[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<ViewState>({ kind: "home" });
  const [progress, setProgress] = useState<EnemPrepareProgress | null>(null);
  const [structure, setStructure] = usePreservedState<EnemMockStructure>(
    "enem:structure",
    "two-day",
  );
  const [busy, setBusy] = useState(false);
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [homeNotice, setHomeNotice] = useState<string | null>(null);
  const [abandonPrompt, setAbandonPrompt] = useState(false);
  const router = useRouter();

  // Area tap destination: Fixação of the area's weakest subject
  // in the latest mock (deepest bank otherwise), computed once
  // per data/mock change — never per render over the whole bank.
  const trainingSubjectByArea = useMemo(() => {
    const latestMock = latestFinishedEnemMock(mocks);
    const areaBySubject = subjectAreaMap(data.subjects);
    const questionCount = new Map<string, number>();
    for (const question of data.questions) {
      questionCount.set(question.subjectId, (questionCount.get(question.subjectId) ?? 0) + 1);
    }
    const mockOutcome = new Map<string, { correct: number; total: number }>();
    if (latestMock) {
      const examIds = new Set(
        [latestMock.examIds.day1, latestMock.examIds.day2, latestMock.examIds.single].filter(
          (id): id is string => Boolean(id),
        ),
      );
      const subjectByQuestion = new Map(data.questions.map((q) => [q.id, q.subjectId]));
      for (const attempt of data.attempts) {
        if (!attempt.examId || !examIds.has(attempt.examId)) continue;
        const subjectId = subjectByQuestion.get(attempt.questionId);
        if (!subjectId) continue;
        const entry = mockOutcome.get(subjectId) ?? { correct: 0, total: 0 };
        entry.total += 1;
        if (attempt.isCorrect) entry.correct += 1;
        mockOutcome.set(subjectId, entry);
      }
    }
    const byArea = new Map<EnemArea, string | null>();
    for (const area of [
      "linguagens",
      "ciencias-humanas",
      "ciencias-natureza",
      "matematica",
    ] as const) {
      byArea.set(
        area,
        pickEnemTrainingSubject(
          data.subjects
            .filter((subject) => areaBySubject.get(subject.id) === area)
            .map((subject) => ({
              subjectId: subject.id,
              questionCount: questionCount.get(subject.id) ?? 0,
              mockCorrect: mockOutcome.get(subject.id)?.correct ?? 0,
              mockTotal: mockOutcome.get(subject.id)?.total ?? 0,
            })),
        ),
      );
    }
    return byArea;
  }, [data, mocks]);

  const trainArea = useCallback(
    (area: EnemArea) => {
      const subjectId = trainingSubjectByArea.get(area) ?? null;
      router.navigate({
        pathname: "/practice",
        params: subjectId
          ? {
              section: "fixation",
              moduleSubjectId: subjectId,
              count: "5",
              nonce: String(Date.now()),
            }
          : { section: "fixation", count: "5", nonce: String(Date.now()) },
      });
    },
    [router, trainingSubjectByArea],
  );

  const reload = useCallback(async () => {
    const [loadedMocks, loadedEssays] = await Promise.all([
      loadEnemMocks().catch(() => []),
      listEssays().catch(() => []),
    ]);
    setMocks(loadedMocks);
    setEssays(loadedEssays.filter((essay) => essay.correction !== null));
    setLoaded(true);
    return loadedMocks;
  }, []);
  useEffect(() => {
    reload().catch(() => undefined);
  }, [reload, data]);

  const names = {
    day1: t("refinement2b.enemExamNameDay1"),
    day2: t("refinement2b.enemExamNameDay2"),
    single: t("refinement2b.enemExamNameSingle"),
    quick: t("refinement2b.enemExamNameQuick"),
  };

  const openSession = useCallback(
    async (record: EnemMockRecord, part: Part, startedAtOverrideMs?: number) => {
      const examId = record.examIds[part];
      if (!examId) return;
      const entries = await examEntries(examId);
      const questions = entries.map((entry) => entry.question);
      if (questions.length === 0) return;
      const attempts: Record<string, Attempt | null> = Object.fromEntries(
        entries.map((entry) => [entry.question.id, entry.attempt]),
      );
      let drafts: Record<string, AnswerDraft> = Object.fromEntries(
        questions.map((q) => [
          q.id,
          attempts[q.id] ? draftFromAnswer(q, attempts[q.id]!.answer) : emptyDraft(q),
        ]),
      );
      let index = Math.max(
        0,
        questions.findIndex((q) => !attempts[q.id]),
      );
      // R1.2: restore the student's own drafts/position for this mock.
      const resume = await loadResumeStateRaw().catch(() => null);
      if (
        resume?.kind === "practice" &&
        (resume.mode === "enem-mock" || resume.mode === "quick-mock") &&
        (resume.selection as { mockId?: string; part?: string }).mockId === record.id &&
        (resume.selection as { part?: string }).part === part
      ) {
        drafts = { ...drafts, ...(resume.drafts as Record<string, AnswerDraft>) };
        index = Math.min(Math.max(0, resume.index), questions.length - 1);
      }
      const exam = data.exams.find((entry) => entry.id === examId);
      const startedAtMs =
        startedAtOverrideMs ??
        (exam?.startedAt ? Date.parse(exam.startedAt) : Date.parse(record.startedAt) || Date.now());
      setView({
        kind: "session",
        session: {
          record,
          part,
          questions,
          index,
          drafts,
          attempts,
          startedAtMs,
          timeLimitSeconds: partTimeLimit(record, part),
        },
      });
    },
    [data.exams],
  );

  // Home Continuar deep-link: reopen the active mock session.
  const resumeTried = useRef(false);
  useEffect(() => {
    if (!autoResume || resumeTried.current || !loaded) return;
    resumeTried.current = true;
    const active = activeEnemMock(mocks);
    if (active && active.status === "in_progress") {
      openSession(active, currentPart(active)).catch(() => undefined);
    }
  }, [autoResume, loaded, mocks, openSession]);

  const abort = useAbortOnUnmount();
  const start = async (kind: EnemMockKind) => {
    setView({ kind: "preparing" });
    setProgress(null);
    setExpiredNotice(false);
    try {
      const record = await prepareEnemMock({
        kind,
        structure,
        locale,
        names,
        onProgress: setProgress,
        signal: abort.start(),
      });
      onChanged();
      await reload();
      if (!record) {
        setView({ kind: "empty" });
        return;
      }
      await openSession(record, currentPart(record), Date.now());
    } catch (error) {
      if (!isCancellation(error)) setHomeNotice(t("practice.errorGeneric"));
      setView({ kind: "home" });
    }
  };

  const finishPart = useCallback(
    async (session: SessionState, expired: boolean): Promise<boolean> => {
      setBusy(true);
      try {
        const record = await finishEnemPart(session.record, session.part);
        onChanged();
        await reload();
        if (expired) setExpiredNotice(true);
        if (record.status === "finished") {
          saveResumeStateSoon(null);
          setView({ kind: "result", record, justFinished: true });
        } else {
          setView({ kind: "home" });
        }
        return true;
      } catch {
        // Session surfaces SaveErrorNotice + retry; answers kept.
        return false;
      } finally {
        setBusy(false);
      }
    },
    [onChanged, reload],
  );

  // Android back: preparing consumes (fill lands in the session,
  // cannot unwind underneath it); empty returns to the mock home.
  // Session/result register their own handlers below.
  useBackHandler(BACK_PRIORITY.session, () => true, {
    enabled: view.kind === "preparing",
  });
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setView({ kind: "home" });
      return true;
    },
    { enabled: view.kind === "empty" },
  );

  if (!loaded) {
    return (
      <Card>
        <InlineLoading label={t("profiles.loading")} />
      </Card>
    );
  }

  const active = activeEnemMock(mocks);
  const latest = latestFinishedEnemMock(mocks);
  const history = mocks.filter((entry) => entry.status === "finished");

  const essaySlot = (record: EnemMockRecord) => {
    const latestEssay = essays[0] ?? null;
    return (
      <Card>
        {homeNotice ? (
          <Notice
            tone="error"
            icon="alert-circle"
            text={homeNotice}
            origin="action"
            actionLabel={t("ui.close")}
            onAction={() => setHomeNotice(null)}
          />
        ) : null}
        <SectionHeader
          title={t("refinement2b.enemEssaySlotTitle")}
          icon="file-document-edit-outline"
          subtitle={t("refinement2b.enemEssaySlotBody")}
        />
        {record.essayScore !== null ? (
          <Notice
            origin="static"
            tone="success"
            icon="check-circle"
            text={t("refinement2b.enemEssayAttached", { score: record.essayScore })}
          />
        ) : latestEssay?.correction ? (
          <AppButton
            label={t("refinement2b.enemEssayAttach", { score: latestEssay.correction.total })}
            icon="link-variant"
            variant="tonal"
            busy={busy}
            onPress={() =>
              void (async () => {
                setBusy(true);
                try {
                  const updated = await attachEssayToMock(record, latestEssay);
                  await reload();
                  if (view.kind === "result")
                    setView({ kind: "result", record: updated, justFinished: view.justFinished });
                  if (view.kind === "session") {
                    setView({
                      kind: "session",
                      session: { ...view.session, record: updated },
                    });
                  }
                } catch {
                  setHomeNotice(t("practice.errorGeneric"));
                } finally {
                  setBusy(false);
                }
              })()
            }
          />
        ) : (
          <Notice
            tone="primary"
            icon="information-outline"
            text={t("refinement2b.enemEssayNone")}
          />
        )}
        <AppButton
          label={t("refinement2b.enemEssayOpen")}
          icon="pencil-outline"
          variant="secondary"
          onPress={onOpenEssay}
        />
      </Card>
    );
  };

  const coverageView = (record: EnemMockRecord) => (
    <Card>
      <SectionHeader title={t("refinement2b.enemCoverageTitle")} icon="layers-outline" />
      {record.coverage.map((entry) => (
        <View key={entry.area} style={styles.actions}>
          <Text style={styles.body}>
            {t("refinement2b.enemCoverage", {
              area: t(ENEM_AREA_LABEL_KEYS[entry.area]),
              have: entry.have,
              target: entry.target,
            })}
          </Text>
          <ProgressBar
            value={entry.target > 0 ? entry.have / entry.target : 0}
            accessibilityLabel={t("refinement2b.enemCoverage", {
              area: t(ENEM_AREA_LABEL_KEYS[entry.area]),
              have: entry.have,
              target: entry.target,
            })}
            color={entry.partial ? theme.colors.warning : theme.colors.success}
          />
        </View>
      ))}
      {record.partial ? (
        <Notice
          origin="static"
          tone="warning"
          icon="information-outline"
          text={t("refinement2b.enemPartialNote")}
        />
      ) : null}
    </Card>
  );

  switch (view.kind) {
    case "preparing":
      return (
        <Card>
          <GlassIconTile area={theme.areas.practice} icon="school-outline" />
          <Text style={styles.heading} accessibilityRole="header">
            {t("refinement2b.enemPreparing")}
          </Text>
          <InlineLoading
            label={
              progress?.area
                ? t("refinement2b.enemPreparingArea", {
                    area: t(ENEM_AREA_LABEL_KEYS[progress.area]),
                  })
                : t("refinement2b.enemPreparingPool")
            }
          />
          {progress ? (
            <>
              <ProgressBar
                value={progress.target > 0 ? progress.have / progress.target : 0}
                accessibilityLabel={t("refinement2b.enemPreparingProgress", {
                  have: progress.have,
                  target: progress.target,
                })}
              />
              <Text style={styles.caption}>
                {t("refinement2b.enemPreparingProgress", {
                  have: progress.have,
                  target: progress.target,
                })}
              </Text>
            </>
          ) : null}
        </Card>
      );
    case "empty":
      return (
        <View style={styles.sections}>
          <SectionBack onBack={() => setView({ kind: "home" })} />
          <EmptyState
            icon="school-outline"
            title={t("refinement2b.enemEmptyTitle")}
            body={t("refinement2b.enemEmptyBody")}
            actionLabel={t("practice.modes.retry")}
            onAction={() => setView({ kind: "home" })}
          />
        </View>
      );
    case "session":
      return (
        <EnemSession
          key={sessionKey(view.session)}
          session={view.session}
          data={data}
          busy={busy}
          essaySlot={
            view.session.record.kind === "full" && view.session.part !== "day2"
              ? essaySlot(view.session.record)
              : null
          }
          onQuit={() => setView({ kind: "home" })}
          onFinish={(expired) => finishPart(view.session, expired)}
        />
      );
    case "result":
      return (
        <EnemResult
          record={view.record}
          justFinished={view.justFinished ?? false}
          data={data}
          essaySlot={view.record.kind === "full" ? essaySlot(view.record) : null}
          coverage={coverageView(view.record)}
          expiredNotice={expiredNotice}
          onBack={() => {
            setExpiredNotice(false);
            setView({ kind: "home" });
          }}
        />
      );
    case "home":
      break;
  }

  const continueActive = () => {
    if (!active) return;
    if (active.status === "awaiting_day2") {
      void (async () => {
        setBusy(true);
        try {
          const record = await startEnemDay2(active, names.day2, data.questions);
          onChanged();
          await reload();
          await openSession(record, "day2", Date.now());
        } catch {
          setHomeNotice(t("practice.errorGeneric"));
        } finally {
          setBusy(false);
        }
      })();
      return;
    }
    void openSession(active, currentPart(active)).catch(() =>
      setHomeNotice(t("practice.errorGeneric")),
    );
  };

  const abandonActive = () => {
    if (!active) return;
    setAbandonPrompt(true);
  };

  const confirmAbandon = () => {
    if (!active) return;
    setAbandonPrompt(false);
    void abandonEnemMock(active)
      .then(async () => {
        saveResumeStateSoon(null);
        onChanged();
        await reload();
      })
      .catch(() => setHomeNotice(t("practice.errorGeneric")));
  };

  return (
    <View style={styles.sections}>
      {homeNotice ? (
        <Notice
          tone="error"
          icon="alert-circle"
          text={homeNotice}
          origin="action"
          actionLabel={t("ui.close")}
          onAction={() => setHomeNotice(null)}
        />
      ) : null}
      <EnemSisuHome
        active={active}
        latest={latest}
        history={history}
        linkedEssayScore={active?.essayScore ?? latest?.essayScore ?? null}
        structure={structure}
        onStructureChange={setStructure}
        busy={busy}
        expiredNotice={expiredNotice}
        onStartQuick={() => void start("quick")}
        onStartFull={() => void start("full")}
        onContinueActive={continueActive}
        onAbandonActive={abandonActive}
        onOpenEssay={onOpenEssay}
        onOpenResult={(record) => setView({ kind: "result", record })}
        onTrainArea={trainArea}
        trainingSubjectName={(area) => {
          const subjectId = trainingSubjectByArea.get(area);
          return data.subjects.find((subject) => subject.id === subjectId)?.name ?? null;
        }}
      />
      <GlassSheet
        visible={abandonPrompt}
        onClose={() => setAbandonPrompt(false)}
        closeLabel={t("ui.close")}
      >
        <View style={styles.actions}>
          <Text
            accessibilityRole="header"
            style={{ color: theme.colors.onSurface, fontSize: 20, fontWeight: "800" }}
          >
            {t("refinement2b.enemAbandon")}
          </Text>
          <Text style={styles.body}>{t("refinement2b.enemAbandonConfirm")}</Text>
          <AppButton
            label={t("refinement2b.enemAbandon")}
            icon="close-circle-outline"
            variant="danger"
            onPress={confirmAbandon}
          />
          <AppButton
            label={t("practice.cancel")}
            icon="close"
            variant="ghost"
            onPress={() => setAbandonPrompt(false)}
          />
        </View>
      </GlassSheet>
    </View>
  );
}

/* Session ----------------------------------------------------------------- */

function EnemSession({
  session: initial,
  data,
  busy,
  essaySlot,
  onQuit,
  onFinish,
}: {
  session: SessionState;
  data: PracticeData;
  busy: boolean;
  essaySlot: React.ReactNode;
  onQuit: () => void;
  onFinish: (expired: boolean) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [index, setIndex] = useState(initial.index);
  const [drafts, setDrafts] = useState(initial.drafts);
  const [attempts, setAttempts] = useState(initial.attempts);
  const [markedIds, setMarkedIds] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<"map" | "finish" | "exit" | null>(null);
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const finishedRef = useRef(false);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const savedJsonRef = useRef<Record<string, string>>(
    Object.fromEntries(
      initial.questions
        .filter((q) => initial.attempts[q.id])
        .map((q) => [q.id, JSON.stringify(initial.drafts[q.id] ?? emptyDraft(q))]),
    ),
  );
  const saveRetryRef = useRef<(() => Promise<boolean>) | null>(null);
  const saveFailedRef = useRef(false);
  const savingCountRef = useRef(0);
  const pausedAtRef = useRef<number | null>(null);
  const startedAtRef = useRef(initial.startedAtMs);
  const lastTimeUpRetryRef = useRef(0);
  const { record, part, questions } = initial;
  const question = questions[index]!;
  const draft = drafts[question.id] ?? emptyDraft(question);
  const areaOf = (q: Question): EnemArea | null => record.areaByQuestionId[q.id] ?? null;
  const currentArea = areaOf(question);
  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const partTitle =
    part === "day1"
      ? t("refinement2b.enemDay1Short")
      : part === "day2"
        ? t("refinement2b.enemDay2Short")
        : record.kind === "quick"
          ? t("refinement2b.enemQuickTitle")
          : t("refinement2b.enemFullTitle");

  // Effective answered = saved attempt ∪ complete draft whose
  // auto-save is still in flight, so map/finish never call a
  // selected answer blank. Annulled never counts as blank.
  const answeredIndexes = new Set<number>();
  const markedIndexes = new Set<number>();
  const annulledIndexes = new Set<number>();
  questions.forEach((q, qIndex) => {
    const qDraft = drafts[q.id];
    if (attempts[q.id] || (qDraft && isDraftComplete(q, qDraft))) {
      answeredIndexes.add(qIndex);
    }
    if (markedIds.has(q.id)) markedIndexes.add(qIndex);
    if (isAnnulledQuestion(q)) annulledIndexes.add(qIndex);
  });
  const answeredCount = answeredIndexes.size;
  const blankList = blankIndexes({
    total: questions.length,
    answeredIndexes,
    annulledIndexes,
  });

  // R1.2 resume pointer: own drafts/position only, never gabaritos.
  useEffect(() => {
    saveResumeStateSoon({
      kind: "practice",
      mode: record.kind === "quick" ? "quick-mock" : "enem-mock",
      selection: { mockId: record.id, part },
      questionIds: questions.map((q) => q.id),
      index,
      drafts: drafts as Record<string, unknown>,
      attemptIds: Object.fromEntries(
        Object.entries(attempts)
          .filter(([, entry]) => entry !== null)
          .map(([id, entry]) => [id, entry!.id]),
      ),
      examId: record.examIds[part],
      startedAt: new Date(startedAtRef.current).toISOString(),
      timeLimitSeconds: initial.timeLimitSeconds,
      partial: record.partial,
      targetCount: questions.length,
      dateKey: null,
      updatedAt: new Date().toISOString(),
    });
  }, [attempts, drafts, index, initial, part, questions, record]);

  /* Auto-save engine: selecting persists immediately (serialized
   * queue); every transition flushes first, so a selection is
   * never lost on map jump, finish, timer or exit. A failed save
   * keeps the draft + SaveErrorNotice retry. Input locks while
   * a save is in flight. */
  const persistDraft = (q: Question, qDraft: AnswerDraft): Promise<boolean> => {
    const json = JSON.stringify(qDraft);
    if (savedJsonRef.current[q.id] === json) return Promise.resolve(true);
    const runSave = async (): Promise<boolean> => {
      if (savedJsonRef.current[q.id] === json) return true;
      savingCountRef.current += 1;
      setSaving(true);
      try {
        const examId = record.examIds[part];
        if (examId) {
          const recorded = await answerExamQuestion(examId, q, draftToAnswer(q, qDraft));
          setAttempts((previous) => ({ ...previous, [q.id]: recorded }));
        }
        savedJsonRef.current = { ...savedJsonRef.current, [q.id]: json };
        saveFailedRef.current = false;
        setSaveFailed(false);
        saveRetryRef.current = null;
        return true;
      } catch {
        saveFailedRef.current = true;
        setSaveFailed(true);
        saveRetryRef.current = () => persistDraft(q, qDraft);
        return false;
      } finally {
        savingCountRef.current -= 1;
        if (savingCountRef.current <= 0) setSaving(false);
      }
    };
    const result = saveQueueRef.current.then(runSave, runSave);
    saveQueueRef.current = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  const flushCurrent = async (): Promise<boolean> => {
    if (saveFailedRef.current && saveRetryRef.current) {
      const ok = await saveRetryRef.current();
      if (!ok) return false;
    }
    const currentDraft = drafts[question.id];
    if (currentDraft && isDraftComplete(question, currentDraft)) {
      return persistDraft(question, currentDraft);
    }
    await saveQueueRef.current;
    return !saveFailedRef.current;
  };
  const flushRef = useRef(flushCurrent);
  flushRef.current = flushCurrent;

  const onDraftChange = (next: AnswerDraft) => {
    setDrafts((previous) => ({ ...previous, [question.id]: next }));
    if (isDraftComplete(question, next)) void persistDraft(question, next);
  };

  const navigate = async (next: number) => {
    if (paused) return;
    setLocalBusy(true);
    try {
      const ok = await flushRef.current();
      setSheet(null);
      if (!ok) return; // stay; SaveErrorNotice carries the retry
      setIndex(Math.max(0, Math.min(questions.length - 1, next)));
    } finally {
      setLocalBusy(false);
    }
  };
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const finish = async (expired: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setLocalBusy(true);
    try {
      const ok = await flushRef.current();
      if (!ok) {
        // Never finish over an unsaved selection.
        if (expired) lastTimeUpRetryRef.current = Date.now();
        finishedRef.current = false;
        setSheet(null);
        return;
      }
      const done = await onFinish(expired);
      if (!done) {
        finishedRef.current = false;
        saveFailedRef.current = true;
        setSaveFailed(true);
        saveRetryRef.current = () => {
          saveFailedRef.current = false;
          setSaveFailed(false);
          saveRetryRef.current = null;
          return finish(expired).then(() => !saveFailedRef.current);
        };
        setSheet(null);
      }
    } finally {
      setLocalBusy(false);
    }
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  const leave = async () => {
    // A save already failed and the retry notice is on screen:
    // leaving now is the student's conscious discard, never a
    // trap inside the session.
    if (saveFailedRef.current) {
      setSheet(null);
      onQuit();
      return;
    }
    setLocalBusy(true);
    try {
      const ok = await flushRef.current();
      setSheet(null);
      if (!ok) return; // stay; nothing lost, retry on screen
      onQuit();
    } finally {
      setLocalBusy(false);
    }
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  /** Pause hides the question and freezes the clock in session.
   * Remaining time is not persisted in the mock record: leaving
   * keeps answers + resume, the wall clock keeps counting. */
  const togglePause = async () => {
    if (paused) {
      if (pausedAtRef.current !== null) {
        startedAtRef.current += Date.now() - pausedAtRef.current;
        pausedAtRef.current = null;
      }
      setPaused(false);
      return;
    }
    const ok = await flushRef.current();
    if (!ok) return;
    pausedAtRef.current = Date.now();
    setSheet(null);
    setPaused(true);
  };
  const togglePauseRef = useRef(togglePause);
  togglePauseRef.current = togglePause;

  // Official timing: auto-finish this part at zero (flushing the
  // current selection first; a failed save retries throttled).
  useEffect(() => {
    if (paused) return;
    const tick = () => {
      const deadline = startedAtRef.current + initial.timeLimitSeconds * 1000;
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining((previous) => (previous === left ? previous : left));
      if (left <= 0 && Date.now() - lastTimeUpRetryRef.current > 5_000) {
        void finishRef.current(true);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [initial.timeLimitSeconds, paused]);

  // Quitting keeps the mock in progress (resumable, answers
  // auto-saved); confirm in a sheet — button and Android back.
  useBackHandler(BACK_PRIORITY.session, () => {
    if (sheet !== null) {
      setSheet(null);
    } else {
      setSheet(EXIT_SHEET);
    }
    return true;
  });

  const screenScroll = useScreenScroll();
  const rootRef = useRef<MeasurableNode | null>(null);
  useEffect(() => {
    screenScroll?.scrollToField(rootRef.current);
  }, [index, screenScroll]);

  // Island becomes the Now Bar (time + pause) while the mock runs.
  const setNowBar = useUiStore((state) => state.setNowBar);
  useEffect(() => {
    setNowBar({
      label: partTitle,
      detail: t("answerSessionUi.questionOf", {
        current: index + 1,
        total: questions.length,
      }),
      remainingSeconds: remaining,
      progress: questions.length > 0 ? answeredCount / questions.length : 0,
      paused,
      onTogglePause: () => void togglePauseRef.current(),
    });
  }, [answeredCount, index, partTitle, paused, questions.length, remaining, setNowBar, t]);
  useEffect(() => () => setNowBar(null), [setNowBar]);

  /* Fixed bar above the island: Anterior · Próxima only;
   * Finalizar quiet in header flag + Mapa (Gabriel 2026-12-30),
   * last question Próxima becomes Revisar e finalizar. */
  const barActionRef = useRef<() => void>(() => undefined);
  const barSecondaryRef = useRef<() => void>(() => undefined);
  const chrome = useMemo<QuestionChrome>(() => {
    if (paused) return { pathname: "/practice", hideHeader: false, footer: null };
    const isLast = index >= questions.length - 1;
    barActionRef.current = () =>
      isLast ? setSheet(FINISH_SHEET) : void navigateRef.current(index + 1);
    barSecondaryRef.current = () => void navigateRef.current(index - 1);
    const barBusy = busy || localBusy;
    return {
      pathname: "/practice",
      hideHeader: false,
      footer: {
        label: isLast ? t("answerSessionUi.reviewAndFinish") : t("answerSessionUi.next"),
        accessibilityLabel: isLast
          ? t("answerSessionUi.reviewAndFinishLabel")
          : t("practice.modes.nextQuestion"),
        actionLabel: isLast ? t("answerSessionUi.reviewAndFinish") : t("answerSessionUi.next"),
        actionIcon: "chevron-right",
        busy: barBusy,
        disabled: barBusy,
        testID: "enem-bar-next",
        onPress: () => barActionRef.current(),
        secondary: {
          label: t("practice.modes.previousQuestion"),
          actionLabel: t("answerSessionUi.previous"),
          actionIcon: "chevron-left",
          testID: "enem-bar-previous",
          disabled: barBusy || index === 0,
          onPress: () => barSecondaryRef.current(),
        },
      },
    };
  }, [answeredCount, busy, index, localBusy, part, paused, questions.length, t]);
  useOwnedQuestionChrome(chrome);

  const mapPillLabel = [t("answerSessionUi.map"), `${index + 1}/${questions.length}`].join(" ");
  const currentMarked = markedIds.has(question.id);
  const currentAnswered = answeredIndexes.has(index);

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.sections}
    >
      <AnswerSessionHeader
        title={partTitle}
        counter={t("answerSessionUi.questionOf", {
          current: index + 1,
          total: questions.length,
        })}
        progressLabel={t("practice.modes.answeredCount", {
          answered: answeredCount,
          total: questions.length,
        })}
        fraction={questions.length > 0 ? answeredCount / questions.length : 0}
        backLabel={t("practice.modes.quitSession")}
        onBack={() => setSheet(EXIT_SHEET)}
        mapLabel={mapPillLabel}
        mapAccessibilityLabel={t("answerSessionUi.mapLabel", {
          current: index + 1,
          total: questions.length,
          pending: questions.length - answeredCount,
        })}
        onMap={() => setSheet(MAP_SHEET)}
        finishAccessibilityLabel={t("answerSessionUi.finishTitle")}
        onFinish={() => setSheet(FINISH_SHEET)}
        timerLabel={remaining !== null ? formatClock(remaining) : null}
        timerUrgent={remaining !== null && remaining <= 300}
      />
      {record.partial ? (
        <Notice
          origin="static"
          tone="warning"
          icon="information-outline"
          text={t("refinement2b.enemPartialNote")}
        />
      ) : null}
      {saveFailed ? <SaveErrorNotice onRetry={() => void saveRetryRef.current?.()} /> : null}
      {paused ? (
        <PausedSessionView
          onResume={() => void togglePauseRef.current()}
          onLeave={() => void leaveRef.current()}
        />
      ) : (
        <>
          <View style={styles.rowActions}>
            <Chip
              label={t(
                currentMarked ? "answerSessionUi.unmarkReview" : "answerSessionUi.markForReview",
              )}
              icon={currentMarked ? "flag" : "flag-outline"}
              tone="warning"
              selected={currentMarked}
              onPress={() =>
                setMarkedIds((previous) => {
                  const next = new Set(previous);
                  if (next.has(question.id)) {
                    next.delete(question.id);
                  } else {
                    next.add(question.id);
                  }
                  return next;
                })
              }
            />
            <Chip
              label={t("answerSessionUi.pause")}
              icon={PAUSE_ICON}
              onPress={() => void togglePauseRef.current()}
            />
            <Chip
              label={
                saving
                  ? t("answerSessionUi.saving")
                  : currentAnswered
                    ? t("answerSessionUi.savedAuto")
                    : t("practice.pendingBadge")
              }
              icon={saving ? "sync" : currentAnswered ? "check-circle" : "clock-outline"}
              tone={currentAnswered && !saving ? "success" : "neutral"}
              size="small"
            />
          </View>
          <QuestionStemCard
            prompt={question.prompt}
            meta={
              <QuestionChips
                question={question}
                subject={subjectName(question.subjectId)}
                topic={currentArea ? t(ENEM_AREA_LABEL_KEYS[currentArea]) : null}
              />
            }
          >
            <QuestionReadAloud question={question} />
          </QuestionStemCard>
          {/* Alternatives loose under the stem, no extra Card.
              No feedback/confidence during the mock. */}
          <AnswerInput
            key={question.id}
            question={question}
            draft={draft}
            disabled={saving || busy || localBusy}
            onChange={onDraftChange}
          />
          {/* Bookmark anytime; personal note stays hidden until review. */}
          <QuestionAnnotationBar question={question} noteVisible={false} />
          {essaySlot}
        </>
      )}
      <ExamMapSheet
        visible={sheet === MAP_SHEET}
        total={questions.length}
        currentIndex={index}
        answeredIndexes={answeredIndexes}
        markedIndexes={markedIndexes}
        annulledIndexes={annulledIndexes}
        onSelect={(next) => void navigate(next)}
        onFinish={() => setSheet(FINISH_SHEET)}
        onClose={() => setSheet(null)}
      />
      <FinishExamSheet
        visible={sheet === FINISH_SHEET}
        blankDisplayNumbers={blankList.map((blank) => String(blank + 1))}
        busy={busy || localBusy}
        onViewBlanks={() => {
          const first = blankList[0];
          if (first !== undefined) void navigate(first);
        }}
        onFinish={() => void finish(false)}
        onClose={() => setSheet(null)}
      />
      <ExitSessionSheet
        visible={sheet === EXIT_SHEET}
        title={t("refinement2b.enemQuitTitle")}
        body={t("answerSessionUi.exitBody")}
        stayLabel={t("practice.modes.stay")}
        leaveLabel={t("practice.modes.quitConfirm")}
        onStay={() => setSheet(null)}
        onLeave={() => void leave()}
      />
    </View>
  );
}

/* Result ------------------------------------------------------------------ */

function EnemResult({
  record,
  justFinished,
  data,
  essaySlot,
  coverage,
  expiredNotice,
  onBack,
}: {
  record: EnemMockRecord;
  /** Arrived by finishing the mock now (celebrate completion once). */
  justFinished: boolean;
  data: PracticeData;
  essaySlot: React.ReactNode;
  coverage: React.ReactNode;
  expiredNotice: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const [entries, setEntries] = useState<{ question: Question; attempt: Attempt | null }[]>([]);
  const [entriesLoaded, setEntriesLoaded] = useState(false);
  // Pilot P6: a fresh finish lands on the hero celebration
  // before any estimate/score; reopening from history never
  // replays it (justFinished false).
  const [heroDone, setHeroDone] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [visibleCount, setVisibleCount] = useState(10);
  const screenScroll = useScreenScroll();
  const rootRef = useRef<MeasurableNode | null>(null);
  useEffect(() => {
    screenScroll?.scrollToField(rootRef.current);
  }, [screenScroll]);

  // Android back from the result returns to the mock home.
  useBackHandler(BACK_PRIORITY.view, () => {
    onBack();
    return true;
  });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const examIds = [record.examIds.day1, record.examIds.day2, record.examIds.single].filter(
        (id): id is string => Boolean(id),
      );
      const all: { question: Question; attempt: Attempt | null }[] = [];
      for (const examId of examIds) {
        const partEntries = await examEntries(examId).catch(() => []);
        all.push(
          ...partEntries.map((entry) => ({ question: entry.question, attempt: entry.attempt })),
        );
      }
      if (alive) {
        setEntries(all);
        setEntriesLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [record]);

  const result = record.result;
  const wrong = entries.filter((entry) => entry.attempt?.isCorrect !== true);
  const visible = showAll ? entries : wrong;
  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;

  // Theory slice 8: peak-end closing from the real entries/areas.
  const correctCount = entries.filter((entry) => entry.attempt?.isCorrect === true).length;
  const areaResults = (result?.areas ?? [])
    .filter((area) => area.total > 0)
    .map((area) => ({
      label: t(ENEM_AREA_LABEL_KEYS[area.area]),
      correct: area.correct,
      total: area.total,
    }));
  const strongestArea = [...areaResults].sort(
    (a, b) => b.correct / b.total - a.correct / a.total || b.total - a.total,
  )[0];
  const weakestArea = [...areaResults]
    .filter((area) => area.correct < area.total)
    .sort((a, b) => a.correct / a.total - b.correct / b.total || b.total - a.total)[0];
  const closing = peakEndClosing({
    correct: correctCount,
    total: entries.length,
    strongest: strongestArea ?? null,
    weakest: weakestArea ?? null,
    milestone: isMilestoneSession({
      correct: correctCount,
      total: entries.length,
      streak: null,
    }),
  });
  // Pilot P6 owns the fresh-finish moment (hero below, before
  // any estimate); the old 520ms banner does not stack a second
  // celebration after "Ver resultado", and opening this result
  // from history never replays either gesture.
  // Pilot E1 (same pass as Praticar): the estimate counts up to
  // the real value only on a fresh finish; reopening this result
  // from history renders settled, like the celebration. The
  // accessible label is born final; any touch settles the count.
  const countController = useResultCountController();
  const resultTitle =
    result?.overall != null
      ? t("refinement2b.enemResultOverall", { estimate: result.overall })
      : t("refinement2b.enemResultTitle");
  const resultSubtitle =
    result?.overallWithEssay != null
      ? t("refinement2b.enemResultOverallEssay", { estimate: result.overallWithEssay })
      : t("refinement2b.enemResultTitle");
  const resultAccessibilityLabel = `${resultTitle}. ${resultSubtitle}`;

  // Pilot P6 gate: fresh finish shows the hero first (answered
  // count from the loaded entries — never a guessed number;
  // while they load, nothing score-shaped renders). If entries
  // come back empty the result renders as before, hero skipped.
  // No time stat: startedAt->finishedAt spans pauses/days here.
  if (justFinished && !heroDone) {
    if (!entriesLoaded) {
      return <View style={styles.sections} testID={CELEBRATION_LOADING_TEST_ID} />;
    }
    if (
      celebrationP6Eligible({
        mode: "simulado",
        pastExamComplete: null,
        total: entries.length,
      })
    ) {
      const answeredCount = entries.filter((entry) => entry.attempt !== null).length;
      return (
        <View style={styles.sections}>
          <CelebrationHero
            title={t("refinement2b.enemTitle")}
            answered={answeredCount}
            total={entries.length}
            blank={entries.length - answeredCount}
            onSeeResult={() => setHeroDone(true)}
            onReviewLater={onBack}
          />
        </View>
      );
    }
  }

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as MeasurableNode | null;
      }}
      style={styles.sections}
      // Pilot E1: tap/scroll settles the count; never consumed.
      onTouchStartCapture={() => countController.settle()}
    >
      <AnimatedResultCount controller={countController} celebration={false} animate={justFinished}>
        {(progress) => (
          <HeroCard
            area={theme.areas.practice}
            icon="medal-outline"
            title={
              result?.overall != null
                ? t("refinement2b.enemResultOverall", {
                    estimate: countIntegerAt(progress, result.overall),
                  })
                : resultTitle
            }
            subtitle={
              result?.overallWithEssay != null
                ? t("refinement2b.enemResultOverallEssay", {
                    estimate: countIntegerAt(progress, result.overallWithEssay),
                  })
                : resultSubtitle
            }
            accessibilityLabel={resultAccessibilityLabel}
            tabularNumbers
          />
        )}
      </AnimatedResultCount>
      {expiredNotice ? (
        <Notice tone="warning" icon="timer-outline" text={t("refinement2b.enemTimeExpired")} />
      ) : null}
      {entries.length > 0 ? (
        <PeakEndClosingCard
          closing={closing}
          nextLabel={closing.wrong > 0 ? t("honestMilestones.ctaReviewWrong") : undefined}
          onNext={
            closing.wrong > 0
              ? () => {
                  setShowAll(false);
                  setVisibleCount(10);
                }
              : undefined
          }
        />
      ) : null}
      {result ? (
        <Card>
          {result.areas.map((area, areaIndex) =>
            area.estimate !== null ? (
              // Pilot E1: area rows stagger behind the score on a
              // fresh finish (visual only; accessible from mount).
              <ResultDeltaEntrance key={area.area} index={areaIndex} animate={justFinished}>
                <Text style={styles.body}>
                  {t("refinement2b.enemResultArea", {
                    area: t(ENEM_AREA_LABEL_KEYS[area.area]),
                    correct: area.correct,
                    total: area.total,
                    estimate: area.estimate,
                    low: area.low,
                    high: area.high,
                  })}
                </Text>
              </ResultDeltaEntrance>
            ) : null,
          )}
          {result.essayScore !== null ? (
            <Text style={styles.body}>
              {t("refinement2b.enemResultEssay", { score: result.essayScore })}
            </Text>
          ) : null}
          <Notice tone="primary" icon="information-outline" text={t("refinement2b.enemTriNote")} />
        </Card>
      ) : null}
      {coverage}
      {essaySlot}
      <View style={styles.sections}>
        <SectionHeader title={t("refinement2b.enemResultReviewTitle")} icon="history" />
        <AppButton
          label={
            showAll
              ? t("refinement2b.enemResultReviewWrong", { count: wrong.length })
              : t("refinement2b.enemResultReviewAll")
          }
          icon={FILTER_ICON}
          variant="tonal"
          onPress={() => {
            setShowAll(!showAll);
            setVisibleCount(10);
          }}
        />
        {visible.slice(0, visibleCount).map(({ question, attempt }, entryIndex) => (
          <ReviewQuestionCard
            key={question.id}
            question={question}
            attempt={attempt}
            subjectName={subjectName(question.subjectId)}
            topicName={
              record.areaByQuestionId[question.id]
                ? t(ENEM_AREA_LABEL_KEYS[record.areaByQuestionId[question.id]!])
                : null
            }
            extra={String(entryIndex + 1)}
          >
            <QuestionAnnotationBar question={question} noteVisible />
            {/* Explicit tap only, cached per question after
                generation — never auto-generated, never blocks
                navigation; the cascade above stands on its own. */}
            {attempt ? (
              <TutorPanel
                question={question}
                attempt={attempt}
                subjectName={subjectName(question.subjectId)}
                topicName={null}
              />
            ) : null}
          </ReviewQuestionCard>
        ))}
      </View>
      {visible.length > visibleCount ? (
        <AppButton
          label={[
            t("ui.showMore"),
            t("ui.showingCount", {
              shown: Math.min(visibleCount, visible.length),
              total: visible.length,
            }),
          ].join(" · ")}
          icon="chevron-down"
          variant="tonal"
          onPress={() => setVisibleCount((count) => count + 10)}
        />
      ) : null}
      <AppButton
        label={t("practice.modes.backToModes")}
        icon="arrow-left"
        variant="secondary"
        onPress={onBack}
      />
    </View>
  );
}
