/**
 * R1.1 Estudar agora: one tap starts today's guided session
 * (due flashcards -> next lesson -> short practice -> wrong
 * returns), composed automatically, blocks skippable and resumable
 * exactly where the student stopped (device-local state). Empty
 * profiles are guided to the goal picker, never a dead end.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { openLesson, toggleLessonCompleted } from "../../services/content-service";
import type { AnswerDraft } from "../../services/learning-logic";
import {
  advanceGuided,
  guidedEstimatedMinutes,
  guidedProgress,
  type GuidedBlock,
  type GuidedBlockKind,
  type GuidedSession,
} from "../../refinement/refinement-logic";
import type { Attempt } from "@study-platform/core";

import {
  completeGuidedSession,
  loadAttemptsByIds,
  loadRefinementData,
  startGuidedSession,
  type RefinementData,
} from "../../refinement/refinement-service";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { saveGuidedSession, saveResumeState } from "../../refinement/resume-store";
import { useTheme } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { HeroCard } from "../hero-card";
import type { IconName } from "../icon";
import { useLearningStyles, Notice } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { FlashcardRunner, QuestionRunner } from "./runners";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";
import { LessonPlayer } from "./lesson-player";
import { youtubeVideoId } from "../../refinement/refinement2c-logic";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const BLOCK_ICONS: Record<GuidedBlockKind, IconName> = {
  flashcards: "cards-outline",
  lesson: "play",
  practice: "target",
  wrong: "book-refresh-outline",
};
const BLOCK_KEYS: Record<GuidedBlockKind, string> = {
  flashcards: "refinement.blockFlashcards",
  lesson: "refinement.blockLesson",
  practice: "refinement.blockPractice",
  wrong: "refinement.blockWrong",
};

export function GuidedSessionSection({ onGoCatalog }: { onGoCatalog: () => void }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const [data, setData] = useState<RefinementData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [session, setSession] = useState<GuidedSession | null>(null);
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [blockAttempts, setBlockAttempts] = useState<Record<string, Attempt>>({});
  // Theory slice 8: real question result accumulated across blocks
  // for the peak-end closing (reset on a new session).
  const [sessionResult, setSessionResult] = useState({
    correct: 0,
    total: 0,
    repairedCount: 0,
    correctedTrap: null as string | null,
  });

  // Android back from a started guided session returns to its
  // start card (progress is saved; Continuar resumes the block)
  // before the section itself pops.
  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      setStarted(false);
      return true;
    },
    { enabled: started },
  );

  const reload = useCallback(async () => {
    const loaded = await loadRefinementData();
    setData(loaded);
    setLoadFailed(loaded === null);
    setSession(loaded?.guided ?? null);
    return loaded;
  }, []);

  useEffect(() => {
    reload().catch(() => setLoadFailed(true));
  }, [reload]);

  // Exact resume: restore recorded attempts of the current block so
  // an answered question shows its feedback instead of re-answering.
  const currentAttemptIds = session?.blocks[session.currentBlock]?.attemptIds;
  useEffect(() => {
    const ids = currentAttemptIds ? Object.values(currentAttemptIds) : [];
    if (ids.length === 0) {
      setBlockAttempts({});
      return;
    }
    let cancelled = false;
    loadAttemptsByIds(ids)
      .then((attempts) => {
        if (!cancelled) setBlockAttempts(attempts);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentAttemptIds]);

  const persist = useCallback(async (next: GuidedSession) => {
    setSession(next);
    await saveGuidedSession(next);
    if (!next.completedAt) {
      await saveResumeState({
        kind: "guided",
        sessionId: next.id,
        updatedAt: new Date().toISOString(),
      });
    }
  }, []);

  const start = async (forceNew = false) => {
    setBusy(true);
    setEmpty(false);
    try {
      const created = await startGuidedSession({ forceNew });
      if (!created) {
        setEmpty(true);
        return;
      }
      setSession(created);
      setSessionResult({ correct: 0, total: 0, repairedCount: 0, correctedTrap: null });
      setStarted(true);
      await reload();
      setSession(created);
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const finishingRef = useRef(false);
  const finishBlock = async (status: "done" | "skipped") => {
    if (!session || finishingRef.current) return;
    finishingRef.current = true;
    try {
      const next = advanceGuided(session, status, new Date().toISOString());
      if (next.completedAt) {
        const recorded = await completeGuidedSession(next).catch(() => next);
        setSession(recorded);
        await reload();
        setSession(recorded);
        return;
      }
      await persist(next);
      await reload();
      setSession(next);
    } catch {
      Alert.alert(t("refinement.errorGeneric"));
    } finally {
      finishingRef.current = false;
    }
  };

  const updateBlock = (patch: Partial<GuidedBlock>) => {
    if (!session) return;
    const next: GuidedSession = {
      ...session,
      blocks: session.blocks.map((block, index) =>
        index === session.currentBlock ? { ...block, ...patch } : block,
      ),
      updatedAt: new Date().toISOString(),
    };
    setSession(next);
    void saveGuidedSession(next).catch(() => undefined);
  };

  if (!data) {
    return loadFailed ? (
      <EmptyState
        icon="alert-circle-outline"
        title={t("refinement.errorGeneric")}
        body={t("practice.noProfileBody")}
        actionLabel={t("practice.modes.retry")}
        onAction={() => void reload().catch(() => setLoadFailed(true))}
      />
    ) : (
      <Card>
        <ActivityIndicator color={theme.colors.primary} size="small" />
        <Text style={styles.body}>{t("ui.loading")}</Text>
      </Card>
    );
  }

  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string | null) =>
    id ? (data.topics.find((topic) => topic.id === id)?.name ?? null) : null;

  if (empty || (!session && data.subjects.length === 0)) {
    return (
      <EmptyState
        icon="compass-outline"
        title={t("refinement.nowEmptyTitle")}
        body={t("refinement.nowEmptyBody")}
        actionLabel={t("refinement.nowEmptyCta")}
        onAction={onGoCatalog}
      />
    );
  }

  if (!started) {
    const progress = session ? guidedProgress(session) : null;
    return (
      <View style={styles.sections}>
        <HeroCard
          area={theme.areas.study}
          icon="play"
          eyebrow={t("refinement.nowTitle")}
          title={
            session?.completedAt
              ? t("refinement.nowDone")
              : session
                ? t("refinement.nowContinue", {
                    current: Math.min(session.currentBlock + 1, session.blocks.length),
                    total: session.blocks.length,
                  })
                : t("refinement.nowTitle")
          }
          subtitle={
            session?.completedAt
              ? t("refinement.nowDoneSubtitle")
              : session
                ? t("refinement.nowSubtitle", { minutes: guidedEstimatedMinutes(session) })
                : t("refinement.nowSubtitle", { minutes: 35 })
          }
          badgeLabel={
            progress
              ? t("refinement.sessionSummary", { done: progress.done, total: progress.total })
              : undefined
          }
          ctaLabel={session?.completedAt ? t("refinement.nowAgain") : t("refinement.nowStart")}
          onPress={() => void start(Boolean(session?.completedAt))}
        />
        {busy ? (
          <Notice tone="primary" icon="progress-clock" text={t("refinement.nowPreparing")} />
        ) : null}
      </View>
    );
  }

  if (!session) return null;

  if (session.completedAt) {
    const progress = guidedProgress(session);
    return (
      <View style={styles.sections}>
        <HeroCard
          area={theme.areas.ai}
          icon="medal-outline"
          title={t("refinement.sessionDoneTitle")}
          subtitle={t("refinement.sessionDoneBody")}
          badgeLabel={t("refinement.sessionSummary", {
            done: progress.done,
            total: progress.total,
          })}
          ctaLabel={t("refinement.nowAgain")}
          onPress={() => void start(true)}
        />
        {/* Theory slice 8: peak-end closing on the real result. */}
        <PeakEndClosingCard
          closing={peakEndClosing({
            correct: sessionResult.total > 0 ? sessionResult.correct : progress.done,
            total: sessionResult.total > 0 ? sessionResult.total : progress.total,
            repairedCount: sessionResult.repairedCount,
            correctedTrap: sessionResult.correctedTrap,
          })}
          summaryText={[
            t("honestMilestones.guidedSummary", progress),
            sessionResult.total > 0 ? t("honestMilestones.guidedQuestions", sessionResult) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          nextText={t("honestMilestones.nextTomorrow")}
          nextLabel={t("refinement.nowAgain")}
          onNext={() => void start(true)}
        />
        <AppButton
          label={t("refinement.backHome")}
          icon="home-outline"
          variant="secondary"
          onPress={() => setStarted(false)}
        />
      </View>
    );
  }

  const block = session.blocks[session.currentBlock];
  if (!block) return null;
  const progress = guidedProgress(session);

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("refinement.nowTitle")}
        icon="play"
        subtitle={t("refinement.blockOf", {
          current: session.currentBlock + 1,
          total: session.blocks.length,
        })}
      />
      <View style={styles.rowActions}>
        {session.blocks.map((entry, index) => (
          <Chip
            key={index}
            label={t(BLOCK_KEYS[entry.kind])}
            icon={entry.status === "done" ? "check" : BLOCK_ICONS[entry.kind]}
            tone={
              entry.status === "done"
                ? "success"
                : index === session.currentBlock
                  ? "primary"
                  : "neutral"
            }
            selected={index === session.currentBlock}
          />
        ))}
      </View>
      <ProgressBar
        value={progress.done / Math.max(1, progress.total)}
        accessibilityLabel={t("refinement.sessionSummary", progress)}
      />

      {block.kind === "flashcards" ? (
        <FlashcardRunner
          key={session.id + block.flashcardIds.join(",")}
          cards={block.flashcardIds
            .map((id) => data.flashcards.find((card) => card.id === id))
            .filter((card): card is NonNullable<typeof card> => Boolean(card))}
          subjectName={subjectName}
          initialIndex={block.index}
          initialRevealed={block.revealed}
          onProgress={(index, revealed, queueIds) =>
            updateBlock({ index, revealed, flashcardIds: queueIds })
          }
          onFinish={() => void finishBlock("done")}
          onQuit={() => setStarted(false)}
        />
      ) : null}

      {block.kind === "lesson" ? (
        <LessonBlock data={data} block={block} onDone={() => void finishBlock("done")} />
      ) : null}

      {block.kind === "practice" || block.kind === "wrong" ? (
        <QuestionRunner
          key={session.id + block.kind + block.questionIds.join(",")}
          questions={block.questionIds
            .map((id) => data.questions.find((question) => question.id === id))
            .filter((question): question is NonNullable<typeof question> => Boolean(question))}
          subjectName={subjectName}
          topicName={topicName}
          feedback="immediate"
          initial={{
            index: block.index,
            drafts: block.drafts as Record<string, AnswerDraft>,
            attempts: blockAttempts,
          }}
          onProgress={(runnerProgress) =>
            updateBlock({
              index: runnerProgress.index,
              drafts: runnerProgress.drafts as Record<string, unknown>,
              attemptIds: runnerProgress.attemptIds,
            })
          }
          onFinish={(attempts, meta) => {
            const ids = block.questionIds;
            setSessionResult((previous) => ({
              correct:
                previous.correct + ids.filter((id) => attempts[id]?.isCorrect === true).length,
              total: previous.total + ids.length,
              repairedCount: previous.repairedCount + meta.repairedIds.length,
              correctedTrap: previous.correctedTrap ?? Object.values(meta.repairedTraps)[0] ?? null,
            }));
            void finishBlock("done");
          }}
          onQuit={() => setStarted(false)}
        />
      ) : null}

      <View style={styles.gridRow}>
        <View style={styles.gridItem}>
          <AppButton
            label={t("refinement.skipBlock")}
            icon="skip-next"
            variant="secondary"
            compact
            onPress={() => void finishBlock("skipped")}
          />
        </View>
        <View style={styles.gridItem}>
          <AppButton
            label={t("refinement.pauseSession")}
            icon="pause"
            variant="ghost"
            compact
            onPress={() => setStarted(false)}
          />
        </View>
      </View>
    </View>
  );
}

function LessonBlock({
  data,
  block,
  onDone,
}: {
  data: RefinementData;
  block: GuidedBlock;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const lesson = data.lessons.find((entry) => entry.id === block.lessonId) ?? null;
  if (!lesson) return null;
  const subject = data.subjects.find((entry) => entry.id === lesson.subjectId);
  const topic = data.topics.find((entry) => entry.id === lesson.topicId);
  return (
    <View style={styles.sections}>
      <HeroCard
        area={theme.areas.study}
        icon={
          subject && topic
            ? profileModuleIcon(subject.name, topic.name)
            : subject
              ? profileSubjectIcon(subject)
              : "play"
        }
        eyebrow={t("refinement.blockLesson")}
        title={lesson.title}
        subtitle={[subject?.name, topic?.name].filter(Boolean).join(" · ")}
        ctaLabel={t("refinement.lessonWatch")}
        onPress={() => {
          // R2.2: watch in-app when embeddable, else external.
          if (youtubeVideoId(lesson)) setPlaying(true);
          else void openLesson(lesson).catch(() => Alert.alert(t("refinement.errorGeneric")));
        }}
      />
      <Notice tone="primary" icon="information-outline" text={t("refinement.lessonOpenedHint")} />
      {playing ? (
        <LessonPlayer
          lesson={lesson}
          subjectName={subject?.name}
          moduleName={topic?.name}
          onClose={() => setPlaying(false)}
          onChanged={() => undefined}
        />
      ) : null}
      <AppButton
        label={t("refinement.lessonMarkDone")}
        icon="check"
        variant="primary"
        busy={busy}
        onPress={() => {
          setBusy(true);
          void (async () => {
            try {
              if (!lesson.completedAt) await toggleLessonCompleted(lesson);
            } catch {
              /* block can still finish; completion is best-effort */
            } finally {
              setBusy(false);
              onDone();
            }
          })();
        }}
      />
    </View>
  );
}
