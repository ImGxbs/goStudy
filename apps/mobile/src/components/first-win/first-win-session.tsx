/**
 * "Primeira vitória" session screen (2026-12-23): the scripted
 * ~5-minute first session a fresh student lands in right after
 * choosing a goal — offline concept card, 3 easy original warm-up
 * questions (answers hidden pre-attempt, explanation after, an
 * optional similar reserve question after a miss), then the
 * victory screen with endowed day-1-of-7 progress, tomorrow's
 * exact lesson already decided, a 1-tap morning/night intention,
 * and only then the notification primer previewing the exact
 * reminder (permission is requested solely from its activate tap).
 *
 * Skip/explore is always visible; Android back unwinds one level
 * (questions -> concept -> leave, armed state kept for resume).
 * Preview mode (Settings replay) saves nothing: no attempts, no
 * state writes, no seeding, no permission request.
 */
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Question } from "@study-platform/core";

import {
  calibrationFor,
  firstWeekArc,
  packForTrack,
  starterPackById,
  type FirstWinIntentionId,
  type FirstWinState,
  type FirstWinStep,
  type StarterPack,
} from "../../first-win/first-win-logic";
import {
  activateFirstWinReminder,
  chooseFirstWinIntention,
  ensureFirstWinSeeded,
  loadFirstWinQuestions,
  reminderPlanFor,
  todayKey,
  updateFirstWin,
} from "../../first-win/first-win-service";
import { claimCelebrationOnce } from "../../celebration-logic";
import { Entrance, FeedbackPulse } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { publicQuestionView } from "../../practice/practice-logic";
import { loadOnboardingState } from "../../refinement/refinement2c-service";
import { IF_THEN_PLANS } from "../../retention/slice5-logic";
import { solveQuestion } from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { HeroCard } from "../hero-card";
import { Icon } from "../icon";
import { Notice, useLearningStyles } from "../learning/shared";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { richTextPlain } from "../../services/rich-text-logic";
import { Screen } from "../screen";
import { PLAN_KEYS } from "../retention/retention-cards";
import { SectionHeader } from "../section-header";

/**
 * Pilot C B: the victory day-close plays once per app session for
 * a given win; revisiting the victory screen renders the static
 * trophy seal/text instead of replaying the gesture.
 */
const firstWinCelebrationClaims = new Set<string>();

interface AnswerResult {
  correct: boolean;
  explanation: string | null;
  correctIndex: number | null;
}

function previewQuestions(pack: StarterPack, locale: "pt-BR" | "en-US"): Question[] {
  return pack.questions.map(
    (starter, index) =>
      ({
        id: `preview-${pack.id}-${index}`,
        subjectId: pack.catalogSubjectId,
        topicId: pack.catalogModuleId,
        type: "multiple_choice",
        prompt: starter.prompt[locale],
        explanation: starter.explanation[locale],
        difficulty: "easy",
        payload: { options: starter.options[locale], correctIndex: starter.correctIndex },
      }) as Question,
  );
}

export function FirstWinSession({ preview }: { preview: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const [loaded, setLoaded] = useState(false);
  const [fw, setFw] = useState<FirstWinState | null>(null);
  const [pack, setPack] = useState<StarterPack | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [step, setStep] = useState<FirstWinStep>("concept");
  const [qIndex, setQIndex] = useState(0);
  const [reserveMode, setReserveMode] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [answered, setAnswered] = useState<boolean[]>([]);
  const [reserveAnswered, setReserveAnswered] = useState<boolean[]>([]);
  const [intention, setIntention] = useState<FirstWinIntentionId | null>(null);
  const [reminderStatus, setReminderStatus] = useState<"idle" | "activated" | "denied">("idle");
  const [busy, setBusy] = useState(false);
  const questionStartedAt = useRef(Date.now());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (preview) {
        const onboarding = await loadOnboardingState().catch(() => null);
        const trackId = onboarding?.firstWin?.trackId ?? onboarding?.trackId ?? "enem";
        const previewPack = packForTrack(trackId) ?? starterPackById("mat-operacoes");
        if (cancelled || !previewPack) return;
        setPack(previewPack);
        setQuestions(previewQuestions(previewPack, locale));
        setLoaded(true);
        return;
      }
      const state = await ensureFirstWinSeeded(locale).catch(() => null);
      if (cancelled) return;
      if (!state || state.status === "skipped") {
        setLoaded(true);
        return;
      }
      const seeded = await loadFirstWinQuestions(state).catch(() => []);
      if (cancelled) return;
      setFw(state);
      setPack(starterPackById(state.packId));
      setQuestions(seeded);
      setAnswered(state.answered);
      setReserveAnswered(state.reserveAnswered);
      setIntention(state.intentionId);
      if (state.reminder) setReminderStatus("activated");
      if (state.status === "won" || state.answered.length >= 3) setStep("victory");
      else if (state.step === "questions" || state.answered.length > 0) {
        setStep("questions");
        setQIndex(Math.min(state.answered.length, 2));
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [preview, locale]);

  const leave = () => {
    if (preview && router.canGoBack()) router.back();
    else router.replace("/");
  };

  const skip = async () => {
    if (!preview && fw && fw.status !== "won") {
      await updateFirstWin({ status: "skipped" }, "skipped").catch(() => undefined);
    }
    leave();
  };

  // Back unwinds exactly one level; leaving from the concept keeps
  // the armed state, so Home's hero CTA resumes the session.
  useBackHandler(BACK_PRIORITY.session, () => {
    if (step === "victory") {
      leave();
      return true;
    }
    if (step === "questions") {
      if (reserveMode) {
        setReserveMode(false);
        setResult(null);
        setSelected(null);
      } else {
        setStep("concept");
        setResult(null);
        setSelected(null);
      }
      return true;
    }
    leave();
    return true;
  });

  const local = StyleSheet.create({
    reading: {
      color: theme.colors.onSurface,
      fontSize: typography.questionStem,
      lineHeight: typography.questionStem * typography.readingLineHeightMultiplier,
    },
    body: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
    },
    box: {
      backgroundColor: theme.colors.surfaceVariant,
      borderRadius: theme.shape.medium,
      padding: theme.spacing.md,
      gap: theme.spacing.xs,
    },
    boxText: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "600",
    },
    option: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.medium,
      borderWidth: theme.effects.cardBorderWidth,
      borderColor: theme.colors.outlineVariant,
      backgroundColor: theme.colors.surfaceContainerLow,
    },
    optionSelected: {
      borderColor: theme.colors.primary,
      backgroundColor: theme.colors.surfaceVariant,
    },
    optionCorrect: { borderColor: theme.colors.success },
    optionWrong: { borderColor: theme.colors.error },
    optionLetter: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.body,
      fontWeight: "800",
    },
    optionText: {
      flex: 1,
      minWidth: 0,
      color: theme.colors.onSurface,
      fontSize: typography.questionAlternative,
      lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
    },
    dots: { flexDirection: "row", gap: theme.spacing.xs, alignItems: "center" },
    dot: {
      width: 12,
      height: 12,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.surfaceVariant,
    },
    dotDone: { backgroundColor: theme.colors.success },
    reminderPreview: {
      backgroundColor: theme.colors.surfaceVariant,
      borderRadius: theme.shape.medium,
      padding: theme.spacing.md,
      gap: theme.spacing.xs,
    },
    reminderTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      fontWeight: "800",
    },
  });

  const subjectName = pack ? pack.subjectName[locale] : "";
  const currentQuestion = questions[reserveMode ? 3 + qIndex : qIndex] ?? null;
  const calibration = calibrationFor(answered);
  const arc = fw
    ? firstWeekArc({
        chosenDateKey: fw.chosenDateKey,
        todayKey: todayKey(),
        won: fw.status === "won" || step === "victory",
        flashcardsReviewed: false,
      })
    : null;

  const startQuestions = async () => {
    setStep("questions");
    setQIndex(Math.min(answered.length, 2));
    setResult(null);
    setSelected(null);
    questionStartedAt.current = Date.now();
    if (!preview) {
      await updateFirstWin({ status: "in-progress", step: "questions" }, "concept-done").catch(
        () => undefined,
      );
    }
  };

  const answer = async () => {
    if (!currentQuestion || selected === null || result || busy) return;
    setBusy(true);
    try {
      let correct: boolean;
      if (preview) {
        correct =
          currentQuestion.type === "multiple_choice" &&
          selected === currentQuestion.payload.correctIndex;
      } else {
        const attempt = await solveQuestion(
          currentQuestion,
          { type: "multiple_choice", selectedIndex: selected },
          Date.now() - questionStartedAt.current,
          { context: "practice" },
        );
        correct = attempt.isCorrect === true;
      }
      const nextAnswered = reserveMode ? answered : [...answered, correct];
      const nextReserve = reserveMode ? [...reserveAnswered, correct] : reserveAnswered;
      setAnswered(nextAnswered);
      setReserveAnswered(nextReserve);
      setResult({
        correct,
        explanation: currentQuestion.explanation,
        correctIndex:
          currentQuestion.type === "multiple_choice" ? currentQuestion.payload.correctIndex : null,
      });
      if (!preview) {
        await updateFirstWin(
          {
            status: "in-progress",
            step: "questions",
            answered: nextAnswered,
            reserveAnswered: nextReserve,
          },
          "first-action",
        ).catch(() => undefined);
      }
    } catch {
      // A failed attempt write keeps the question answerable.
    } finally {
      setBusy(false);
    }
  };

  const advance = async () => {
    setResult(null);
    setSelected(null);
    setReserveMode(false);
    questionStartedAt.current = Date.now();
    if (qIndex >= 2) {
      setStep("victory");
      if (!preview) {
        const next = await updateFirstWin(
          { status: "won", step: "victory", wonAt: new Date().toISOString() },
          "won",
        ).catch(() => null);
        if (next) setFw(next);
      }
      return;
    }
    setQIndex(qIndex + 1);
  };

  const trySimilar = () => {
    setReserveMode(true);
    setResult(null);
    setSelected(null);
    questionStartedAt.current = Date.now();
  };

  const pickIntention = async (next: FirstWinIntentionId) => {
    setIntention(next);
    // Changing the intention changes the previewed reminder; the
    // previously activated one stays scheduled verbatim until the
    // new preview is activated (same retention identifier).
    setReminderStatus("idle");
    if (!preview) {
      const updated = await chooseFirstWinIntention(next).catch(() => null);
      if (updated) setFw(updated);
    }
  };

  const reminderPlan = intention ? reminderPlanFor(intention, todayKey()) : null;
  const tomorrowTitle = fw?.tomorrowLesson?.title ?? null;
  const reminderCopy =
    reminderPlan && pack
      ? {
          ...reminderPlan,
          title: t("firstWin.reminderTitle", {
            subject: fw?.tomorrowLesson?.subjectName || subjectName,
          }),
          body: t("firstWin.reminderBody", {
            title: tomorrowTitle ?? pack.moduleName[locale],
          }),
          lessonTitle: tomorrowTitle ?? pack.moduleName[locale],
        }
      : null;

  const activateReminder = async () => {
    if (!reminderCopy || preview || busy) return;
    setBusy(true);
    try {
      const permission = await activateFirstWinReminder(reminderCopy, t("planning.remindersTitle"));
      setReminderStatus(permission === "granted" ? "activated" : "denied");
    } finally {
      setBusy(false);
    }
  };

  const formatTime = (hour: number, minute: number) =>
    new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
      new Date(2026, 0, 1, hour, minute),
    );
  const formatDateKey = (dateKey: string) => {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(new Date(year ?? 2026, (month ?? 1) - 1, day ?? 1));
  };

  const stepFraction = step === "concept" ? 0.15 : step === "questions" ? 0.3 + qIndex * 0.2 : 1;
  const victoryBadge = [answered.filter(Boolean).length, 3].join("/");
  // Pilot C B: first victory was sub-celebrated at a plain correct
  // (300ms). It closes day 1 of the arc, so it gets the day-close
  // level (450ms, once) — above a common achievement, below the
  // celebration ceiling reserved for booklets/marcos maiores.
  // Preview (Settings replay) always shows the gesture.
  const victoryClaimKey = `first-win:${fw?.chosenAt ?? "preview"}`;
  const [victoryClaim, setVictoryClaim] = useState<{ key: string; celebrate: boolean } | null>(
    null,
  );
  if (step === "victory" && victoryClaim?.key !== victoryClaimKey) {
    setVictoryClaim({
      key: victoryClaimKey,
      celebrate: preview || claimCelebrationOnce(firstWinCelebrationClaims, victoryClaimKey),
    });
  }
  const victoryCelebrates = step === "victory" && (victoryClaim?.celebrate ?? false);
  // Theory item 2: 3 ready if–then plans, each labelled with its
  // routine cue, the small action, and the reminder time.
  const planLabels = IF_THEN_PLANS.map((plan) => ({
    id: plan.id,
    label: [
      t(PLAN_KEYS[plan.id]),
      t("firstWin.intentionTime", { time: formatTime(plan.hour, plan.minute) }),
    ].join(" · "),
  }));
  const reminderWhen = reminderCopy
    ? [
        formatDateKey(reminderCopy.dateKey),
        formatTime(reminderCopy.hour, reminderCopy.minute),
      ].join(" · ")
    : "";
  const reminderA11y = reminderCopy
    ? [reminderCopy.title, reminderCopy.body, reminderWhen].join(". ")
    : "";

  return (
    <Screen
      title={t("firstWin.title")}
      subtitle={pack ? t("firstWin.conceptEyebrow", { subject: subjectName }) : undefined}
    >
      <View style={styles.sections}>
        {preview ? <Chip label={t("firstWin.previewChip")} icon="eye-outline" /> : null}
        <ProgressBar
          value={stepFraction}
          accessibilityLabel={t("firstWin.dayOfSeven", { day: arc?.dayOfSeven ?? 1 })}
        />

        {!loaded ? (
          <Text style={local.body} accessibilityLiveRegion="polite">
            {t("ui.loading")}
          </Text>
        ) : !pack || (!preview && !fw) ? (
          <Card>
            <Text style={local.body}>{t("firstWin.sessionUnavailable")}</Text>
            <AppButton label={t("firstWin.finishCta")} icon="home-outline" onPress={leave} />
          </Card>
        ) : step === "concept" ? (
          <Entrance>
            <Card area={theme.areas.study} decorativeIcon="sprout-outline">
              <SectionHeader icon="sprout-outline" title={pack.conceptTitle[locale]} />
              <RichText text={pack.concept[locale]} style={local.reading} />
              <View style={local.box}>
                <Text style={local.boxText}>{pack.workedExample[locale]}</Text>
              </View>
              <Notice
                tone="warning"
                icon="alert-circle-outline"
                text={pack.trap[locale]}
                origin="static"
              />
              <Text style={local.body}>{t("firstWin.conceptMinutes")}</Text>
              <AppButton
                label={t("firstWin.conceptCta")}
                icon="chevron-right"
                variant="cta"
                onPress={() => void startQuestions()}
              />
            </Card>
          </Entrance>
        ) : step === "questions" ? (
          currentQuestion ? (
            <Entrance key={currentQuestion.id}>
              <View style={styles.sections}>
                <View style={styles.rowActions}>
                  <Chip
                    label={t("refinement.questionProgress", {
                      current: qIndex + 1,
                      total: 3,
                    })}
                    icon="help-circle-outline"
                    tone="primary"
                  />
                  <Chip label={t("firstWin.warmupChip")} icon="sprout-outline" size="small" />
                  {reserveMode ? (
                    <Chip label={t("firstWin.reserveChip")} icon="refresh" size="small" />
                  ) : null}
                </View>
                <Card>
                  <RichText
                    text={publicQuestionView(currentQuestion).prompt}
                    style={local.reading}
                  />
                </Card>
                <View style={styles.actions} accessibilityRole="radiogroup">
                  {publicQuestionView(currentQuestion).options.map((option, index) => {
                    const isSelected = selected === index;
                    const showCorrect = result !== null && result.correctIndex === index;
                    const showWrong = result !== null && isSelected && !result.correct;
                    const optionKey = [currentQuestion.id, index].join("-");
                    const optionLabel = [
                      `${String.fromCharCode(65 + index)}) ${richTextPlain(option) || option}`,
                      t("practice.alternativePosition", {
                        position: index + 1,
                        total: publicQuestionView(currentQuestion).options.length,
                      }),
                    ].join(". ");
                    return (
                      <Pressable
                        key={optionKey}
                        style={[
                          local.option,
                          isSelected ? local.optionSelected : null,
                          showCorrect ? local.optionCorrect : null,
                          showWrong ? local.optionWrong : null,
                        ]}
                        disabled={result !== null}
                        onPress={() => setSelected(index)}
                        accessibilityRole="radio"
                        accessibilityState={{
                          selected: isSelected,
                          checked: isSelected,
                          disabled: result !== null,
                        }}
                        accessibilityLabel={optionLabel}
                      >
                        <Text style={local.optionLetter}>{String.fromCharCode(65 + index)}</Text>
                        <RichText text={option} style={local.optionText} />
                        {showCorrect ? (
                          <Icon name="check-circle" size={24} color={theme.colors.success} />
                        ) : showWrong ? (
                          <Icon name="close-circle" size={24} color={theme.colors.error} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
                {result ? (
                  <FeedbackPulse
                    signal={result.correct ? "correct" : "pop"}
                    signalKey={currentQuestion.id}
                  >
                    <View style={styles.actions}>
                      <Notice
                        tone={result.correct ? "success" : "warning"}
                        icon={result.correct ? "check-circle" : "lightbulb-outline"}
                        text={t(result.correct ? "firstWin.correctTitle" : "firstWin.wrongTitle")}
                      />
                      {result.explanation ? (
                        <Card>
                          <RichText text={result.explanation} style={local.body} />
                        </Card>
                      ) : null}
                      {!result.correct && !reserveMode && questions[3 + qIndex] ? (
                        <AppButton
                          label={t("firstWin.trySimilar")}
                          icon="refresh"
                          variant="tonal"
                          onPress={trySimilar}
                        />
                      ) : null}
                      <AppButton
                        label={t("firstWin.nextCta")}
                        icon="chevron-right"
                        variant="cta"
                        onPress={() => void advance()}
                      />
                    </View>
                  </FeedbackPulse>
                ) : (
                  <AppButton
                    label={t("firstWin.answerCta")}
                    icon="check"
                    variant="cta"
                    disabled={selected === null}
                    busy={busy}
                    onPress={() => void answer()}
                  />
                )}
              </View>
            </Entrance>
          ) : (
            <Card>
              <Text style={local.body}>{t("firstWin.sessionUnavailable")}</Text>
            </Card>
          )
        ) : (
          <View style={styles.sections}>
            <FeedbackPulse signal={victoryCelebrates ? "day-close" : null} signalKey={victoryBadge}>
              <HeroCard
                area={theme.areas.practice}
                icon="trophy-outline"
                eyebrow={t("firstWin.dayOfSeven", { day: arc?.dayOfSeven ?? 1 })}
                title={t("firstWin.victoryTitle")}
                subtitle={t(
                  calibration === "steady"
                    ? "firstWin.victorySteady"
                    : calibration === "building"
                      ? "firstWin.victoryBuilding"
                      : "firstWin.victorySupported",
                  { subject: subjectName },
                )}
                badgeLabel={victoryBadge}
                badgeIcon="check-circle-outline"
              />
            </FeedbackPulse>
            <View
              style={local.dots}
              accessibilityLabel={t("firstWin.dayOfSeven", { day: arc?.dayOfSeven ?? 1 })}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                <View
                  key={day}
                  style={[local.dot, day <= (arc?.dayOfSeven ?? 1) ? local.dotDone : null]}
                />
              ))}
              <Text style={local.body}>
                {t("firstWin.dayOfSeven", { day: arc?.dayOfSeven ?? 1 })}
              </Text>
            </View>
            <Text style={local.body}>{t("firstWin.startedNote")}</Text>

            <Card>
              <SectionHeader icon="calendar-check" title={t("firstWin.tomorrowTitle")} />
              <Text style={local.body}>{t("firstWin.tomorrowBody")}</Text>
              {fw?.tomorrowLesson ? (
                <>
                  <Text style={local.reading}>{fw.tomorrowLesson.title}</Text>
                  <Text style={local.body}>
                    {[fw.tomorrowLesson.subjectName, fw.tomorrowLesson.moduleName]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </>
              ) : (
                <Text style={local.reading}>{pack.moduleName[locale]}</Text>
              )}
              {calibration === "supported" ? (
                <Text style={local.body}>{t("firstWin.tomorrowFlashcardsFirst")}</Text>
              ) : null}
            </Card>

            <Card>
              <SectionHeader icon="clock-outline" title={t("retention.planTitle")} />
              <Text style={local.body}>{t("retention.planOfferBody")}</Text>
              <View style={styles.actions} accessibilityRole="radiogroup">
                {planLabels.map((plan) => (
                  <Chip
                    key={plan.id}
                    label={plan.label}
                    icon="check-circle-outline"
                    selected={intention === plan.id}
                    accessibilityRole="radio"
                    onPress={() => void pickIntention(plan.id)}
                  />
                ))}
              </View>
              <Text style={local.body}>{t("retention.planContingency")}</Text>
              {reminderCopy ? (
                <View style={styles.actions}>
                  <Text style={local.body}>{t("firstWin.primerBody")}</Text>
                  <View style={local.reminderPreview} accessibilityLabel={reminderA11y}>
                    <Text style={local.reminderTitle}>{reminderCopy.title}</Text>
                    <Text style={local.body}>{reminderCopy.body}</Text>
                    <Text style={local.body}>{reminderWhen}</Text>
                  </View>
                  {reminderStatus === "activated" ? (
                    <Notice
                      tone="success"
                      icon="bell-check-outline"
                      text={t("firstWin.reminderActivated", {
                        date: formatDateKey(reminderCopy.dateKey),
                        time: formatTime(reminderCopy.hour, reminderCopy.minute),
                      })}
                    />
                  ) : reminderStatus === "denied" ? (
                    <Notice
                      origin="action"
                      tone="primary"
                      icon="bell-off-outline"
                      text={t("firstWin.reminderDenied")}
                    />
                  ) : preview ? null : (
                    <View style={styles.actions}>
                      <AppButton
                        label={t("firstWin.activateReminder")}
                        icon="bell-outline"
                        variant="primary"
                        busy={busy}
                        onPress={() => void activateReminder()}
                      />
                      <AppButton
                        label={t("firstWin.notNow")}
                        icon="close"
                        variant="ghost"
                        onPress={() => setReminderStatus("denied")}
                      />
                    </View>
                  )}
                </View>
              ) : null}
            </Card>

            <AppButton
              label={t("firstWin.finishCta")}
              icon="home-outline"
              variant="cta"
              onPress={leave}
            />
          </View>
        )}

        {loaded && step !== "victory" ? (
          <View style={styles.actions}>
            <AppButton
              label={t("firstWin.skipSession")}
              icon="compass-outline"
              variant="ghost"
              onPress={() => void skip()}
            />
            <Text style={local.body}>{t("firstWin.canChangeLater")}</Text>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
