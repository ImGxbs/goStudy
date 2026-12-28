/**
 * Automatic reinforcement (Gabriel, 2026-12-22): AI is invisible
 * infrastructure. No prompt, no form, no provider/model choice, no
 * preview/review/confirm, no manual save. The app derives subject,
 * topic, difficulty and count from the student's context (current
 * module, recent errors, weakest subject), generates through the
 * keyless chain, saves with AI provenance, and takes the student
 * straight into the practice/review session. Answers stay hidden
 * until attempted there.
 */
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Text } from "../src/components/app-text";
import { useTranslation } from "react-i18next";

import { isAIError } from "@study-platform/ai";

import { AppButton } from "../src/components/app-button";
import { Card } from "../src/components/card";
import { EmptyState } from "../src/components/empty-state";
import { FeatureCard } from "../src/components/feature-card";
import { CardRow } from "../src/components/hub";
import { useLearningStyles } from "../src/components/learning/shared";
import { Notice } from "../src/components/learning/shared";
import { Screen } from "../src/components/screen";
import { SectionSkeleton } from "../src/components/skeleton";
import { ContentArrival, useContentArrivalSignal } from "../src/components/content-arrival";
import { aiErrorMessageKey } from "../src/services/ai-logic";
import { automaticAiActions, type AutomaticAiAction } from "../src/services/automatic-ai-logic";
import { runAutomaticAiAction } from "../src/services/automatic-ai-service";
import { loadPracticeData, type PracticeData } from "../src/services/learning-service";
import { useUiStore } from "../src/store/ui-store";
import { useTheme } from "../src/theme-context";

const ACTION_COPY: Partial<
  Record<
    AutomaticAiAction["id"],
    { title: string; body: string; icon: "help-circle-outline" | "cards-outline" | "target" }
  >
> = {
  "questions-current": {
    title: "ai.autoCurrentTitle",
    body: "ai.autoCurrentBody",
    icon: "help-circle-outline",
  },
  "flashcards-errors": {
    title: "ai.autoErrorsTitle",
    body: "ai.autoErrorsBody",
    icon: "cards-outline",
  },
  "questions-weak": { title: "ai.autoWeakTitle", body: "ai.autoWeakBody", icon: "target" },
};

export default function AiScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const locale = useUiStore((state) => state.locale);
  const [data, setData] = useState<PracticeData | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Pilot C4: fade only if the SectionSkeleton was visible.
  const arrival = useContentArrivalSignal(!loaded);
  const [busyId, setBusyId] = useState<AutomaticAiAction["id"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<AutomaticAiAction | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // M4: leaving the screen cancels the in-flight generation.
  useEffect(() => () => abortRef.current?.abort(), []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      loadPracticeData()
        .then((practice) => {
          if (cancelled) return;
          setData(practice);
          setLoaded(true);
        })
        .catch(() => {
          if (!cancelled) setLoaded(true);
        });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const run = async (action: AutomaticAiAction) => {
    if (busyId) return;
    setLastAction(action);
    setError(null);
    setMessage(null);
    setBusyId(action.id);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const outcome = await runAutomaticAiAction(action, locale, controller.signal);
      if (outcome.savedCount === 0) {
        setMessage(t("ai.autoNoneNew"));
        return;
      }
      // Straight into studying: questions open a Fixação session on
      // the subject, flashcards open the review queue. No preview.
      if (outcome.kind === "questions") {
        router.replace({
          pathname: "/practice",
          params: { section: "fixation", moduleSubjectId: outcome.subjectId },
        });
      } else {
        router.replace({
          pathname: "/practice",
          params: { section: "flashcards", start: "1", moduleSubjectId: outcome.subjectId },
        });
      }
    } catch (caught) {
      if (!(isAIError(caught) && caught.code === "cancelled")) {
        setError(t(isAIError(caught) ? aiErrorMessageKey(caught.code) : "ai.errorUnavailable"));
      }
    } finally {
      setBusyId(null);
      abortRef.current = null;
    }
  };

  const backAction = {
    label: t("ai.backToPractice"),
    onPress: () => (router.canGoBack() ? router.back() : router.replace("/practice")),
  };
  if (loaded && !data) {
    return (
      <Screen title={t("ai.autoTitle")} backAction={backAction}>
        <ContentArrival signal={arrival}>
          <EmptyState
            icon="account-plus"
            title={t("practice.noProfileTitle")}
            body={t("practice.noProfileBody")}
            actionLabel={t("practice.createProfile")}
            onAction={() => router.push("/profiles")}
          />
        </ContentArrival>
      </Screen>
    );
  }

  const actions = data ? automaticAiActions(data) : [];

  return (
    <Screen title={t("ai.autoTitle")} subtitle={t("ai.autoBody")} backAction={backAction}>
      <View style={styles.sectionStack}>
        {!loaded ? (
          <SectionSkeleton />
        ) : actions.length === 0 ? (
          <ContentArrival signal={arrival}>
            <EmptyState
              icon="book-open-outline"
              title={t("ai.autoNoSubjectTitle")}
              body={t("ai.autoNoSubjectBody")}
              actionLabel={t("ai.autoGoStudy")}
              onAction={() =>
                router.navigate({ pathname: "/study", params: { section: "catalog" } })
              }
            />
          </ContentArrival>
        ) : (
          <>
            <ContentArrival signal={arrival} step={0}>
              <CardRow>
                {actions.slice(0, 2).map((action, index) => {
                  const copy = ACTION_COPY[action.id]!;
                  const bodyKey =
                    action.id === "flashcards-errors" && action.errorCount === 0
                      ? "ai.autoErrorsNoneBody"
                      : copy.body;
                  return (
                    <FeatureCard
                      key={action.id}
                      // Emphasis budget: first action is the vivid
                      // "do now" hero; the rest stay neutral + tint.
                      variant={index === 0 ? "vivid" : "compact"}
                      area={theme.areas.ai}
                      icon={copy.icon}
                      title={t(copy.title)}
                      subtitle={t(bodyKey, {
                        subject: action.subjectName,
                        topic: action.topicName ? ` · ${action.topicName}` : "",
                      })}
                      onPress={() => void run(action)}
                    />
                  );
                })}
              </CardRow>
            </ContentArrival>
            {/* Third action stays a demoted compact full-width card
                (CardRow now full-widths odd items itself; compact
                here is hierarchy, not a spacer workaround). */}
            {actions.length > 2 ? (
              <ContentArrival signal={arrival} step={1}>
                {actions.slice(2).map((action) => {
                  const copy = ACTION_COPY[action.id]!;
                  return (
                    <FeatureCard
                      key={action.id}
                      variant="compact"
                      area={theme.areas.ai}
                      icon={copy.icon}
                      title={t(copy.title)}
                      subtitle={t(copy.body, {
                        subject: action.subjectName,
                        topic: action.topicName ? ` · ${action.topicName}` : "",
                      })}
                      onPress={() => void run(action)}
                    />
                  );
                })}
              </ContentArrival>
            ) : null}
          </>
        )}

        {busyId ? (
          <Card>
            <View style={styles.rowActions}>
              <ActivityIndicator color={theme.colors.primary} size="small" />
              <Text
                style={[styles.body, { flex: 1, minWidth: 0 }]}
                accessibilityLiveRegion="polite"
              >
                {t("ai.autoPreparing")}
              </Text>
            </View>
            <AppButton
              label={t("ai.cancel")}
              icon="close"
              variant="ghost"
              onPress={() => abortRef.current?.abort()}
            />
          </Card>
        ) : null}
        {error ? (
          <Notice
            tone="error"
            icon="alert-circle-outline"
            text={error}
            actionLabel={lastAction ? t("practice.modes.retry") : undefined}
            onAction={lastAction ? () => void run(lastAction) : undefined}
          />
        ) : null}
        {message ? <Notice tone="success" icon="check" text={message} /> : null}
        <Text style={styles.caption}>{t("ai.privacyBody")}</Text>
      </View>
    </Screen>
  );
}
