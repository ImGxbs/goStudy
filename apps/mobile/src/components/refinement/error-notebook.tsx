/**
 * Caderno de erros A · Dominar hoje (Gabriel, 2026-12-28),
 * replacing the stacked giant group cards (duplicated title,
 * permanent notice, binary "Voltou hoje" seal, accordion):
 *  1. Single title (the Screen shell already says "Caderno de
 *     erros"); total + ⓘ rule drawer on top (returns in 1/3/7
 *     days, leaves with spaced hint-free correct answers).
 *  2. One corrective gradient hero: how many returned today, the
 *     real dueCount split by subject (top 3 + rest) and
 *     "▶ Refazer as de hoje" — a cross-group session in motor
 *     order (confident error first, then dueAt), 20 at a time,
 *     always stated. Nothing due: next real return date +
 *     "Refazer mesmo assim" of the priority group.
 *  3. Compact group rows: icon, name, "17 questões · 15 voltaram
 *     hoje" (real number), ▶ redoes only that group. Tapping the
 *     row opens the GlassSheet group drawer: full question list
 *     (meta, stem, answer key behind an explicit "Ver gabarito"
 *     spoiler — declared change from the old open accordion,
 *     annotation, tutor), progress dots ●○ for spaced correct
 *     sessions with an honest label and the confident badge
 *     (sketch C mix-in), pagination of 5.
 *  4. Pinned bar above the island (setup B pattern, focus-owned
 *     so it never leaks to other tabs): "N quase dominando —
 *     falta 1 acerto espaçado" + "Ver quais" drawer with those
 *     questions and direct re-practice. Hidden when none are
 *     almost mastering — the hero already carries the action.
 * Runner, exact resume (mode "errors") and the peak-end closing
 * are unchanged. Glass only on the bar/drawers; island and
 * Responder untouched.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import type { Question } from "@study-platform/core";

import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import type { AnswerDraft } from "../../services/learning-logic";
import { loadResumeStateRaw, saveResumeStateSoon } from "../../refinement/resume-store";
import type { ErrorNotebookEntry, ErrorNotebookGroup } from "../../refinement/refinement-logic";
import {
  loadAttemptsByIds,
  loadRefinementData,
  type RefinementData,
} from "../../refinement/refinement-service";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { HeroCard } from "../hero-card";
import { Icon } from "../icon";
import { QuestionAnnotationBar } from "../learning/annotation";
import { AnswerKeyView } from "../learning/answer-input";
import { QuestionMeta, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { InlineLoading } from "../skeleton";
import { SubjectBadge } from "../subject-badge";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { TutorPanel } from "./ai-tools";
import {
  ERROR_SESSION_CAP,
  almostMasteringEntries,
  dueSplitBySubject,
  nextReturnAt,
  sortNotebookGroups,
  spacedDots,
  todaySessionQuestionIds,
} from "./error-notebook-logic";
import { QuestionRunner } from "./runners";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";

const PAGE_SIZE = 5;
const INFO_TEST_ID = "errors-info";
const HERO_TEST_ID = "errors-hero";
const GROUP_REPRACTICE_TEST_ID = "errors-group-repractice";
const ALMOST_REPRACTICE_TEST_ID = "errors-almost-repractice";
const groupTestId = (key: string) => "errors-group-" + key;
const groupPlayTestId = (key: string) => "errors-group-play-" + key;
const showAnswerTestId = (id: string) => "errors-show-answer-" + id;

export function ErrorNotebookSection({
  autoStartDue = false,
}: {
  /** Ferramentas A hero: land straight in today's redo session. */
  autoStartDue?: boolean;
} = {}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const router = useRouter();
  const locale = useUiStore((state) => state.locale);
  const [data, setData] = useState<RefinementData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [repractice, setRepractice] = useState<Question[] | null>(null);
  const [resumeInitial, setResumeInitial] = useState<{
    index: number;
    drafts: Record<string, AnswerDraft>;
    attempts: Record<string, import("@study-platform/core").Attempt>;
  } | null>(null);
  const [closing, setClosing] = useState<{
    correct: number;
    total: number;
    repairedCount: number;
    correctedTrap: string | null;
  } | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [openGroupKey, setOpenGroupKey] = useState<string | null>(null);
  const [almostOpen, setAlmostOpen] = useState(false);
  // Answer keys start hidden on every drawer open; each reveal is
  // an explicit tap (never shown before the student asks).
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [resumeChecked, setResumeChecked] = useState(false);

  const reload = useCallback(async () => {
    const loaded = await loadRefinementData();
    setData(loaded);
    setLoadFailed(loaded === null);
  }, []);
  useEffect(() => {
    reload().catch(() => setLoadFailed(true));
  }, [reload]);

  // R1.2: reopen an unfinished re-practice exactly.
  useEffect(() => {
    if (!data || repractice) return;
    let cancelled = false;
    void (async () => {
      const resume = await loadResumeStateRaw().catch(() => null);
      if (cancelled) return;
      if (!resume || resume.kind !== "practice" || resume.mode !== "errors") {
        setResumeChecked(true);
        return;
      }
      const byId = new Map(data.questions.map((q) => [q.id, q]));
      const questions = resume.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q));
      if (questions.length === 0) {
        setResumeChecked(true);
        return;
      }
      const attempts = await loadAttemptsByIds(Object.values(resume.attemptIds)).catch(() => ({}));
      if (cancelled) return;
      setResumeInitial({
        index: resume.index,
        drafts: resume.drafts as Record<string, AnswerDraft>,
        attempts,
      });
      setRepractice(questions);
      setResumeChecked(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.profileId]);

  const groups = useMemo(() => (data ? sortNotebookGroups(data.notebookGroups) : []), [data]);
  const almost = useMemo(() => almostMasteringEntries(groups), [groups]);

  // Ferramentas A: hero "Refazer agora" starts today's session
  // once, as soon as the notebook loads (resume of an unfinished
  // session above still wins — auto-start waits for its check).
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (!autoStartDue || autoStartedRef.current || !data || repractice || !resumeChecked) return;
    const due = groups.reduce((sum, group) => sum + group.dueCount, 0);
    if (due === 0) return;
    const byId = new Map(data.questions.map((q) => [q.id, q]));
    const questions = todaySessionQuestionIds(
      data.wrongStates,
      new Set(byId.keys()),
      new Date().toISOString(),
    )
      .map((id) => byId.get(id))
      .filter((q): q is Question => Boolean(q));
    if (questions.length === 0) return;
    autoStartedRef.current = true;
    setResumeInitial(null);
    setRepractice(questions.slice(0, ERROR_SESSION_CAP));
  }, [autoStartDue, data, groups, repractice, resumeChecked]);

  // Pinned almost-mastering bar above the island (setup B
  // pattern). Focus-owned + pathname-scoped: never leaks to other
  // tabs, and it stands down while a session/closing owns the
  // screen. No almost-mastering questions: no bar at all.
  const showBar =
    data !== null && data.notebookCount > 0 && !repractice && !closing && almost.length > 0;
  const chrome = useMemo<QuestionChrome>(
    () => ({
      pathname: "/practice",
      hideHeader: false,
      footer: showBar
        ? {
            label: t("refinement.errorsAlmostBarA11y", { count: almost.length }),
            actionLabel: t("refinement.errorsAlmostAction"),
            actionIcon: "chevron-up",
            summaryTitle: t("refinement.errorsAlmostTitle", { count: almost.length }),
            summarySubtitle: t("refinement.errorsAlmostSubtitle"),
            busy: false,
            disabled: false,
            onPress: () => {
              setRevealedIds({});
              setVisibleCount(PAGE_SIZE);
              setAlmostOpen(true);
            },
            testID: "errors-almost-bar",
          }
        : null,
    }),
    [showBar, almost.length, t],
  );
  useOwnedQuestionChrome(chrome);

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
        <InlineLoading label={t("ui.loading")} />
      </Card>
    );
  }

  const subjectName = (id: string) =>
    data.subjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string | null) =>
    id ? (data.topics.find((topic) => topic.id === id)?.name ?? null) : null;
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(new Date(iso));
  const questionById = new Map(data.questions.map((q) => [q.id, q]));
  const questionsFor = (entries: readonly ErrorNotebookEntry[]): Question[] =>
    entries
      .map((entry) => questionById.get(entry.questionId))
      .filter((q): q is Question => Boolean(q));
  const groupName = (group: ErrorNotebookGroup) =>
    [subjectName(group.subjectId), topicName(group.moduleTopicId)].filter(Boolean).join(" · ");
  const groupMeta = (group: ErrorNotebookGroup) =>
    [
      group.entries.length === 1
        ? t("refinement.errorsGroupCountOne")
        : t("refinement.errorsGroupCount", { count: group.entries.length }),
      group.dueCount === 0
        ? t("refinement.errorsGroupDueNone")
        : group.dueCount === 1
          ? t("refinement.errorsGroupDueOne")
          : t("refinement.errorsGroupDue", { due: group.dueCount }),
    ].join(" · ");

  const startSession = (questions: Question[]) => {
    if (questions.length === 0) return;
    setOpenGroupKey(null);
    setAlmostOpen(false);
    setInfoOpen(false);
    setResumeInitial(null);
    setRepractice(questions.slice(0, ERROR_SESSION_CAP));
  };

  if (repractice) {
    return (
      <View style={styles.sections}>
        <QuestionRunner
          questions={repractice}
          subjectName={subjectName}
          topicName={topicName}
          feedback="immediate"
          initial={resumeInitial ?? undefined}
          onProgress={(progress) =>
            saveResumeStateSoon({
              kind: "practice",
              mode: "errors",
              selection: {},
              questionIds: repractice.map((q) => q.id),
              index: progress.index,
              drafts: progress.drafts as Record<string, unknown>,
              attemptIds: progress.attemptIds,
              examId: null,
              startedAt: new Date().toISOString(),
              timeLimitSeconds: null,
              partial: false,
              targetCount: repractice.length,
              dateKey: null,
              updatedAt: new Date().toISOString(),
            })
          }
          onFinish={(attempts, meta) => {
            saveResumeStateSoon(null);
            // Theory slice 8: peak-end closing for the re-practice;
            // every correct here corrected a notebook question.
            setClosing({
              correct: repractice.filter((question) => attempts[question.id]?.isCorrect === true)
                .length,
              total: repractice.length,
              repairedCount: meta.repairedIds.length,
              correctedTrap: Object.values(meta.repairedTraps)[0] ?? null,
            });
            setRepractice(null);
            setResumeInitial(null);
            void reload();
          }}
          onQuit={() => {
            setRepractice(null);
            void reload();
          }}
        />
      </View>
    );
  }

  if (closing) {
    return (
      <View style={styles.sections}>
        <PeakEndClosingCard
          closing={peakEndClosing({
            correct: closing.correct,
            total: closing.total,
            repairedCount: closing.repairedCount,
            correctedTrap: closing.correctedTrap,
            correctedCount: closing.correct,
          })}
          nextLabel={t("refinement.errorsTitle")}
          onNext={() => setClosing(null)}
        />
      </View>
    );
  }

  if (data.notebookCount === 0) {
    return (
      <EmptyState
        icon="check-circle-outline"
        title={t("refinement.errorsEmptyTitle")}
        body={t("refinement.errorsEmptyBody")}
        actionLabel={t("emptyStates.practiceDailyAction")}
        actionIcon="play"
        onAction={() =>
          router.navigate({
            pathname: "/practice",
            params: { section: "daily", nonce: String(Date.now()) },
          })
        }
      />
    );
  }

  const dueCount = groups.reduce((sum, group) => sum + group.dueCount, 0);
  const split = dueSplitBySubject(groups);
  const splitLabel = [
    ...split.top.map((entry) => `${subjectName(entry.subjectId)} ${entry.count}`),
    ...(split.restCount > 0 ? [t("refinement.errorsDueRest", { count: split.restCount })] : []),
  ].join(" · ");
  const priorityGroup = groups[0] ?? null;
  const nextReturn = dueCount === 0 ? nextReturnAt(groups, new Date().toISOString()) : null;
  const sessionNote = t("refinement.errorsSessionNote", { cap: ERROR_SESSION_CAP });
  const openGroup = groups.find((group) => group.key === openGroupKey) ?? null;

  const openDrawer = (key: string) => {
    setRevealedIds({});
    setVisibleCount(PAGE_SIZE);
    setOpenGroupKey(key);
  };

  // One notebook question inside a drawer: full meta, spaced
  // progress dots + confident badge (sketch C), stem, answer key
  // behind the explicit spoiler, annotation and tutor.
  const entryCard = (entry: ErrorNotebookEntry, groupLabel?: string) => {
    const question = questionById.get(entry.questionId);
    if (!question) return null;
    const dots = spacedDots(entry);
    const revealed = revealedIds[entry.questionId] === true;
    return (
      <View key={entry.questionId} style={styles.subCard}>
        {groupLabel ? <Text style={styles.caption}>{groupLabel}</Text> : null}
        <QuestionMeta
          question={question}
          subject={subjectName(question.subjectId)}
          extra={[
            t("refinement.errorsWrongCount", { count: entry.wrongCount }),
            entry.due
              ? t("refinement.errorsDue")
              : entry.dueAt
                ? t("refinement.errorsNextReturn", { date: formatDate(entry.dueAt) })
                : null,
            entry.correctStreak === 1 ? t("refinement.errorsOneCorrect") : null,
            entry.reason === "confirm" ? t("learningScience.confirmMasteryChip") : null,
            entry.spacedCorrectSessions > 0
              ? t("learningScience.consolidationChip", {
                  sessions: entry.spacedCorrectSessions,
                })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
        <View style={local.dotsRow}>
          <View
            style={local.dots}
            accessibilityRole="progressbar"
            accessibilityLabel={t("refinement.errorsSpacedLabel", {
              count: entry.spacedCorrectSessions,
            })}
            accessibilityValue={{ min: 0, max: dots.total, now: dots.filled }}
          >
            {Array.from({ length: dots.total }, (_, dotIndex) => (
              <View
                key={dotIndex}
                style={[
                  local.dot,
                  dotIndex < dots.filled
                    ? { backgroundColor: theme.colors.success }
                    : {
                        borderWidth: 1.5,
                        borderColor: theme.colors.outline,
                        backgroundColor: "transparent",
                      },
                ]}
              />
            ))}
          </View>
          <Text style={styles.caption}>
            {t("refinement.errorsSpacedLabel", { count: entry.spacedCorrectSessions })}
          </Text>
          {entry.highConfidenceError ? (
            <Chip label={t("refinement.errorsConfidentBadge")} tone="warning" size="small" />
          ) : null}
        </View>
        {entry.lastWrongAt ? (
          <Text style={styles.caption}>
            {t("refinement.errorsLastWrong", { date: formatDate(entry.lastWrongAt) })}
          </Text>
        ) : null}
        <RichText text={question.prompt} style={styles.prompt} />
        {revealed ? (
          <AnswerKeyView question={question} />
        ) : (
          <AppButton
            testID={showAnswerTestId(entry.questionId)}
            label={t("refinement.errorsShowAnswer")}
            icon="eye-outline"
            variant="tonal"
            onPress={() => setRevealedIds((current) => ({ ...current, [entry.questionId]: true }))}
          />
        )}
        {/* R2.12: bookmark + personal note in the notebook. */}
        <QuestionAnnotationBar question={question} noteVisible onChanged={() => void reload()} />
        <TutorPanel
          question={question}
          attempt={data.latestAttemptByQuestion.get(question.id) ?? null}
          subjectName={subjectName(question.subjectId)}
          topicName={topicName(question.topicId)}
        />
      </View>
    );
  };

  const showMoreButton = (total: number) =>
    total > visibleCount ? (
      <AppButton
        label={[
          t("ui.showMore"),
          t("ui.showingCount", { shown: Math.min(visibleCount, total), total }),
        ].join(" · ")}
        icon="chevron-down"
        variant="tonal"
        onPress={() => setVisibleCount((current) => current + PAGE_SIZE)}
      />
    ) : null;

  return (
    <View style={styles.sections}>
      {/* Total + rule ⓘ: the Screen title already names the screen. */}
      <View style={local.topRow}>
        <Text style={styles.caption}>
          {data.notebookCount === 1
            ? t("refinement.errorsTotalOne")
            : t("refinement.errorsTotal", { count: data.notebookCount })}
        </Text>
        <Pressable
          testID={INFO_TEST_ID}
          accessibilityRole="button"
          accessibilityLabel={t("refinement.errorsInfoLabel")}
          onPress={() => setInfoOpen(true)}
          android_ripple={
            theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
          }
          style={[local.infoButton, { backgroundColor: theme.colors.surfaceContainerHighest }]}
        >
          <Icon name="information-outline" size={22} color={theme.colors.onSurface} />
        </Pressable>
      </View>

      {dueCount > 0 ? (
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.practice}
          icon="book-refresh-outline"
          eyebrow={t("refinement.errorsHeroEyebrow")}
          title={
            dueCount === 1
              ? t("refinement.errorsHeroDueOne")
              : t("refinement.errorsHeroDue", { count: dueCount })
          }
          subtitle={splitLabel || undefined}
          ctaLabel={t("refinement.errorsHeroCta")}
          footerLabel={sessionNote}
          accessibilityLabel={[
            dueCount === 1
              ? t("refinement.errorsHeroDueOne")
              : t("refinement.errorsHeroDue", { count: dueCount }),
            t("refinement.errorsHeroCtaA11y"),
            sessionNote,
          ].join(". ")}
          accessibilityHint={splitLabel || undefined}
          onPress={() =>
            startSession(
              todaySessionQuestionIds(
                data.wrongStates,
                new Set(questionById.keys()),
                new Date().toISOString(),
              )
                .map((id) => questionById.get(id))
                .filter((q): q is Question => Boolean(q)),
            )
          }
        />
      ) : priorityGroup ? (
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.practice}
          icon="book-refresh-outline"
          eyebrow={t("refinement.errorsHeroEyebrow")}
          title={t("refinement.errorsHeroNoneTitle")}
          subtitle={
            nextReturn
              ? t("refinement.errorsHeroNoneSubtitle", {
                  date: formatDate(nextReturn),
                  group: groupName(priorityGroup),
                })
              : t("refinement.errorsHeroNoneSubtitleNoDate", {
                  group: groupName(priorityGroup),
                })
          }
          ctaLabel={t("refinement.errorsHeroNoneCta")}
          footerLabel={sessionNote}
          accessibilityLabel={[
            t("refinement.errorsHeroNoneTitle"),
            t("refinement.errorsHeroNoneCtaA11y", { group: groupName(priorityGroup) }),
            sessionNote,
          ].join(". ")}
          onPress={() => startSession(questionsFor(priorityGroup.entries))}
        />
      ) : null}

      <View style={local.topRow}>
        <Text
          accessibilityRole="header"
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.heading,
            fontWeight: "800",
          }}
        >
          {t("refinement.errorsByGroup")}
        </Text>
        <Text style={[styles.caption, local.ruleCaption]}>{t("refinement.errorsByGroupRule")}</Text>
      </View>

      <View style={local.rows}>
        {groups.map((group) => {
          const name = groupName(group);
          const meta = groupMeta(group);
          const topicSubtitle =
            group.topicId && group.topicId !== group.moduleTopicId
              ? topicName(group.topicId)
              : null;
          return (
            <Pressable
              key={group.key}
              testID={groupTestId(group.key)}
              accessibilityRole="button"
              accessibilityLabel={t("refinement.errorsGroupOpenA11y", { group: name, meta })}
              onPress={() => openDrawer(group.key)}
              android_ripple={
                theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
              }
              style={[
                local.groupRow,
                {
                  backgroundColor: theme.colors.surfaceContainerLow,
                  borderRadius: theme.shape.card,
                  borderCurve: theme.effects.cornerCurve,
                  borderWidth: theme.effects.cardBorderWidth,
                  borderColor: theme.colors.outlineVariant,
                },
              ]}
            >
              <SubjectBadge
                subjectName={subjectName(group.subjectId)}
                moduleName={topicName(group.moduleTopicId)}
                size={44}
              />
              <View style={local.groupTexts}>
                <Text
                  numberOfLines={2}
                  style={{
                    color: theme.colors.onSurface,
                    fontSize: typography.label + 1,
                    fontWeight: "700",
                  }}
                >
                  {name}
                </Text>
                <Text style={styles.caption}>
                  {topicSubtitle ? `${topicSubtitle} · ${meta}` : meta}
                </Text>
              </View>
              <Pressable
                testID={groupPlayTestId(group.key)}
                accessibilityRole="button"
                accessibilityLabel={t("refinement.errorsGroupPlayA11y", { group: name })}
                onPress={(event) => {
                  event.stopPropagation();
                  startSession(questionsFor(group.entries));
                }}
                android_ripple={
                  theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
                }
                style={[
                  local.playButton,
                  { backgroundColor: theme.colors.surfaceContainerHighest },
                ]}
              >
                <Icon name="play" size={22} color={theme.colors.onSurface} />
              </Pressable>
            </Pressable>
          );
        })}
      </View>

      {/* Rule drawer: replaces the old permanent notice. */}
      <GlassSheet
        visible={infoOpen}
        onClose={() => setInfoOpen(false)}
        closeLabel={t("refinement.errorsInfoTitle")}
        bodyDraggable
      >
        <View style={local.sheetStack}>
          <Text
            accessibilityRole="header"
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.heading,
              fontWeight: "800",
            }}
          >
            {t("refinement.errorsInfoTitle")}
          </Text>
          <Text style={styles.body}>{t("refinement.errorsInfoBody")}</Text>
          <Text style={styles.body}>{t("refinement.errorsInfoBody2")}</Text>
          <Text style={styles.body}>{t("refinement.errorsInfoBody3")}</Text>
        </View>
      </GlassSheet>

      {/* Group drawer: list, spoiler answer key, annotation, tutor. */}
      <GlassSheet
        visible={openGroup !== null}
        onClose={() => setOpenGroupKey(null)}
        closeLabel={openGroup ? groupName(openGroup) : t("refinement.errorsTitle")}
      >
        {openGroup ? (
          <ScrollView style={local.sheetScroll} nestedScrollEnabled>
            <View style={local.sheetStack}>
              <Text
                accessibilityRole="header"
                style={{
                  color: theme.colors.onSurface,
                  fontSize: typography.heading,
                  fontWeight: "800",
                }}
              >
                {groupName(openGroup)}
              </Text>
              <Text style={styles.caption}>{groupMeta(openGroup)}</Text>
              <AppButton
                testID={GROUP_REPRACTICE_TEST_ID}
                label={t("refinement.errorsRepractice")}
                icon="target"
                variant="primary"
                onPress={() => startSession(questionsFor(openGroup.entries))}
              />
              {openGroup.entries.slice(0, visibleCount).map((entry) => entryCard(entry))}
              {showMoreButton(openGroup.entries.length)}
            </View>
          </ScrollView>
        ) : null}
      </GlassSheet>

      {/* Almost-mastering drawer, from the pinned bar. */}
      <GlassSheet
        visible={almostOpen}
        onClose={() => setAlmostOpen(false)}
        closeLabel={t("refinement.errorsAlmostDrawerTitle")}
      >
        <ScrollView style={local.sheetScroll} nestedScrollEnabled>
          <View style={local.sheetStack}>
            <Text
              accessibilityRole="header"
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.heading,
                fontWeight: "800",
              }}
            >
              {t("refinement.errorsAlmostDrawerTitle")}
            </Text>
            <Text style={styles.caption}>
              {t("refinement.errorsAlmostDrawerBody", { cap: ERROR_SESSION_CAP })}
            </Text>
            <AppButton
              testID={ALMOST_REPRACTICE_TEST_ID}
              label={t("refinement.errorsAlmostRepractice")}
              icon="target"
              variant="primary"
              onPress={() => startSession(questionsFor(almost))}
            />
            {almost.slice(0, visibleCount).map((entry) => {
              const group = groups.find((item) =>
                item.entries.some((candidate) => candidate.questionId === entry.questionId),
              );
              return entryCard(entry, group ? groupName(group) : subjectName(entry.subjectId));
            })}
            {showMoreButton(almost.length)}
          </View>
        </ScrollView>
      </GlassSheet>
    </View>
  );
}

const local = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 48,
  },
  infoButton: {
    width: 48,
    height: 48,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  ruleCaption: { flexShrink: 1, textAlign: "right" },
  rows: { gap: 8 },
  groupRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 72,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  groupTexts: { flex: 1, minWidth: 0, gap: 2 },
  playButton: {
    width: 48,
    height: 48,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  sheetStack: { gap: 12, paddingBottom: 8 },
  sheetScroll: { maxHeight: 620 },
  dotsRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  dots: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 11, height: 11, borderRadius: 999 },
});
