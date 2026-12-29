/**
 * Foto de questão B · Trazer p/ o banco (Gabriel chose B,
 * 2026-12-29), replacing the stacked solve-and-show-everything
 * card:
 *  1. Single title (the Screen shell already says "Foto de
 *     questão"); the protagonist is the destination — hero
 *     "Foto vira questão do banco" with Fotografar in 1 tap and
 *     Da galeria beside it, source grid 2×2 below (Câmera ·
 *     Galeria · Colar texto · Já no banco).
 *  2. Picking still solves AND saves by itself (automation-first,
 *     keyless chain, image never stored). The solution does NOT
 *     render here: the result is a confirmation hero ("Questão
 *     no seu banco · preview · N alternativas · IA") with
 *     Praticar agora (session starting with this question,
 *     gabarito only after the attempt, like any bank question)
 *     and Ver no banco. Spoiler lives only in Ajustar, explicit
 *     opt-in, off by default.
 *  3. Form only in the GlassSheet "Ajustar": correct the
 *     destination subject/topic (moves the saved question),
 *     paste/type text fallback (no API-key invite anywhere),
 *     save photo+solution as a note (the only path that keeps
 *     the image), Ler de novo (replaces the saved question,
 *     never duplicates), spoiler.
 *  4. Fixed bar above the island in every state (focus-owned,
 *     pathname /practice): ready, processing+cancel (sources
 *     locked), result, error (retry reuses the same photo),
 *     save-error (retry saves the reading), permission (real
 *     alternative door), offline (practice door). No dead ends,
 *     no guilt copy, result/history preserved between visits.
 * History ("De foto no banco") counts only questions stamped
 * with the photo provenance marker; older photo saves carry no
 * marker and are never guessed into the count.
 */
import * as ImagePicker from "expo-image-picker";
import * as Network from "expo-network";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { PhotoSolutionDraft } from "@study-platform/ai";
import type { Question, Subject, Topic } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import {
  movePhotoQuestionToSubject,
  savePhotoSolutionAsNote,
  savePhotoSolutionToBank,
  solvePhotoWithAi,
} from "../../refinement/ai-tools-service";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore, type QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";
import { ChipRow, Notice, TextField, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import { aiErrorText } from "./ai-tools";
import { photoBankHistory, photoBarKind, photoPreview, transcribedReady } from "./photo-logic";

const HERO_TEST_ID = "photo-hero";
const BAR_TEST_ID = "photo-bar";
const MORE_BAR_TEST_ID = "photo-bar-more";
const tileTestId = (id: string) => `photo-source-${id}`;
const historyTestId = (id: string) => `photo-history-${id}`;
/** Short Fixação session opened by Praticar agora (pinned first). */
const PRACTICE_COUNT = 5;
const HISTORY_VISIBLE = 5;

interface SavedResult {
  questionId: string;
  subjectId: string;
  subjectName: string;
  topicName: string | null;
  preview: string;
  /** Null = essay-type (no trustworthy alternatives). */
  optionsCount: number | null;
  draft: PhotoSolutionDraft;
  providerId: string;
  model: string;
  photoUri: string | null;
  noteSaved: boolean;
}

interface PhotoError {
  kind: "permission" | "pick" | "ai" | "save";
  message: string;
  /** Which door was denied (permission only). */
  source?: "camera" | "gallery";
  /** Vision failed on a photo: paste is the named fallback. */
  visionFailed?: boolean;
}

interface PendingSave {
  draft: PhotoSolutionDraft;
  providerId: string;
  model: string;
  replaceQuestionId: string | null;
  photoUri: string | null;
}

interface LastInput {
  imageDataUrl: string | null;
  transcribedText: string | null;
  photoUri: string | null;
  replace: boolean;
}

export interface PhotoSectionProps {
  subjects: Subject[];
  topics: Topic[];
  questions: Question[];
  onChanged: () => void;
}

export function PhotoSection({ subjects, questions, onChanged }: PhotoSectionProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const abort = useAbortOnUnmount();

  // Result/pending/error survive section switches; the photo
  // data URL never does (base64 stays in memory only).
  const [result, setResult] = usePreservedState<SavedResult | null>("photo:result", null);
  const [pendingSave, setPendingSave] = usePreservedState<PendingSave | null>(
    "photo:pendingSave",
    null,
  );
  const [error, setError] = usePreservedState<PhotoError | null>("photo:error", null);
  const [transcribed, setTranscribed] = usePreservedState("photo:transcribed", "");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [spoiler, setSpoiler] = useState(false);
  const [movedTo, setMovedTo] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [destSubjectName, setDestSubjectName] = useState("");
  const [destTopic, setDestTopic] = useState("");
  const busyRef = useRef(false);
  const lastInputRef = useRef<LastInput | null>(null);

  useEffect(() => {
    let alive = true;
    Network.getNetworkStateAsync()
      .then((state) => {
        if (alive) setOffline(state.isConnected === false || state.isInternetReachable === false);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const history = useMemo(() => photoBankHistory(questions), [questions]);
  const subjectNameById = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject.name])),
    [subjects],
  );
  // The saved result may be fresher than the bank snapshot.
  const historyCount = Math.max(
    history.length,
    result && !history.some((entry) => entry.id === result.questionId)
      ? history.length + 1
      : history.length,
  );

  /* Bring pipeline: read -> classify -> save, all automatic ---- */

  const saveDraft = async (pending: PendingSave): Promise<boolean> => {
    try {
      const saved = await savePhotoSolutionToBank(
        pending.draft,
        { providerId: pending.providerId, model: pending.model },
        t("aiTools.photoSubjectFallback"),
        { replaceQuestionId: pending.replaceQuestionId },
      );
      const subjectName =
        subjectNameById.get(saved.subjectId) ??
        pending.draft.subjectGuess?.trim() ??
        t("aiTools.photoSubjectFallback");
      setResult({
        questionId: saved.id,
        subjectId: saved.subjectId,
        subjectName,
        topicName: pending.draft.topicGuess,
        preview: photoPreview(pending.draft.extractedText),
        optionsCount: saved.type === "multiple_choice" ? pending.draft.options.length : null,
        draft: pending.draft,
        providerId: pending.providerId,
        model: pending.model,
        photoUri: pending.photoUri,
        noteSaved: false,
      });
      setPendingSave(null);
      setError(null);
      setSpoiler(false);
      setMovedTo(null);
      onChanged();
      return true;
    } catch {
      // The reading exists; only the save failed. Said on screen
      // with a retry that saves this same reading (no re-read,
      // no duplicate).
      setPendingSave(pending);
      setError({ kind: "save", message: t("photoUi.saveError") });
      return false;
    }
  };

  const bring = async (input: LastInput) => {
    if (busyRef.current) return;
    lastInputRef.current = input;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setSheetError(null);
    try {
      const outcome = await solvePhotoWithAi({
        signal: abort.start(),
        imageDataUrl: input.imageDataUrl,
        transcribedText: input.transcribedText,
        subjectName: t("aiTools.photoSubjectFallback"),
        locale,
      });
      setOffline(false);
      await saveDraft({
        draft: outcome.result,
        providerId: outcome.providerId,
        model: outcome.model,
        replaceQuestionId: input.replace ? (result?.questionId ?? null) : null,
        photoUri: input.photoUri,
      });
    } catch (caught) {
      if (isCancellation(caught)) return;
      const code = (caught as { code?: unknown })?.code;
      if (code === "network") setOffline(true);
      setError({
        kind: "ai",
        message:
          input.imageDataUrl && !input.transcribedText
            ? t("photoUi.visionUnavailable")
            : aiErrorText(caught, t),
        visionFailed: Boolean(input.imageDataUrl && !input.transcribedText),
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const bringRef = useRef(bring);
  bringRef.current = bring;

  const pick = async (fromCamera: boolean) => {
    if (busyRef.current) return;
    setError(null);
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError({
          kind: "permission",
          source: fromCamera ? "camera" : "gallery",
          message: t(fromCamera ? "photoUi.permissionCameraBody" : "photoUi.permissionGalleryBody"),
        });
        return;
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.7,
        base64: true,
      };
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      // Automatic: reading starts on pick, no extra tap/form.
      await bring({
        imageDataUrl: asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : null,
        transcribedText: null,
        photoUri: asset.uri,
        replace: false,
      });
    } catch {
      setError({ kind: "pick", message: t("photoUi.pickError") });
    }
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;

  const bringText = () => {
    if (!transcribedReady(transcribed) || busyRef.current) return;
    setAdjustOpen(false);
    void bring({
      imageDataUrl: null,
      transcribedText: transcribed.trim(),
      photoUri: null,
      replace: false,
    });
  };

  const retry = () => {
    if (error?.kind === "save" && pendingSave) {
      void (async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        try {
          await saveDraft(pendingSave);
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
      })();
      return;
    }
    const last = lastInputRef.current;
    if (last) {
      void bring(last);
      return;
    }
    // Photo bytes never survive leaving the section; paste is
    // the honest retry door then.
    setAdjustOpen(true);
  };
  const retryRef = useRef(retry);
  retryRef.current = retry;

  const reread = () => {
    const last = lastInputRef.current;
    if (!last || busyRef.current) return;
    setAdjustOpen(false);
    void bring({ ...last, replace: true });
  };

  /* Destinations ------------------------------------------------ */

  const practiceNow = () => {
    if (!result) return;
    if (result.optionsCount !== null) {
      router.navigate({
        pathname: "/practice",
        params: {
          section: "fixation",
          count: String(PRACTICE_COUNT),
          moduleSubjectId: result.subjectId,
          questionId: result.questionId,
          nonce: String(Date.now()),
        },
      });
    } else {
      // Essay-type has no session draw; the bank solve panel is
      // its attempt-first home.
      router.navigate({
        pathname: "/practice",
        params: { section: "bank", questionId: result.questionId },
      });
    }
  };
  const practiceNowRef = useRef(practiceNow);
  practiceNowRef.current = practiceNow;

  const viewInBank = (questionId?: string) => {
    router.navigate({
      pathname: "/practice",
      params: questionId
        ? { section: "bank", questionId }
        : { section: "bank", provenanceTier: "ai" },
    });
  };
  const viewInBankRef = useRef(viewInBank);
  viewInBankRef.current = viewInBank;

  const practiceBank = () =>
    router.navigate({
      pathname: "/practice",
      params: { section: "daily", nonce: String(Date.now()) },
    });
  const practiceBankRef = useRef(practiceBank);
  practiceBankRef.current = practiceBank;

  const openAdjust = () => {
    setDestSubjectName(result?.subjectName ?? "");
    setDestTopic(result?.topicName ?? "");
    setSheetError(null);
    setAdjustOpen(true);
  };
  const openAdjustRef = useRef(openAdjust);
  openAdjustRef.current = openAdjust;

  /* Ajustar actions --------------------------------------------- */

  const applyDestination = async () => {
    if (!result || busyRef.current) return;
    const question = questions.find((entry) => entry.id === result.questionId);
    const subjectName = destSubjectName.trim();
    if (!subjectName) return;
    busyRef.current = true;
    setBusy(true);
    setSheetError(null);
    try {
      // Fresh bank row when available; otherwise rebuild the
      // carrier from the saved draft (same content/gabarito).
      const carrier: Question =
        question ??
        ({
          id: result.questionId,
          subjectId: result.subjectId,
          topicId: null,
          type: result.optionsCount !== null ? "multiple_choice" : "essay",
          prompt: result.draft.extractedText,
          explanation: [...result.draft.steps, result.draft.finalAnswer].join("\n"),
          difficulty: "medium",
          payload:
            result.optionsCount !== null
              ? {
                  options: result.draft.options,
                  correctIndex: result.draft.correctIndex ?? 0,
                }
              : {
                  expectedAnswer: [...result.draft.steps, result.draft.finalAnswer].join("\n"),
                  rubric: null,
                },
        } as Question);
      const moved = await movePhotoQuestionToSubject(
        carrier,
        subjectName,
        destTopic.trim() || null,
      );
      setResult({
        ...result,
        subjectId: moved.subjectId,
        subjectName,
        topicName: destTopic.trim() || null,
      });
      setMovedTo(subjectName);
      onChanged();
    } catch {
      setSheetError(t("photoUi.moveError"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const saveNote = async () => {
    if (!result || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setSheetError(null);
    try {
      await savePhotoSolutionAsNote(result.draft, result.photoUri, t("aiTools.photoTitle"));
      setResult({ ...result, noteSaved: true });
      onChanged();
    } catch {
      setSheetError(t("photoUi.noteError"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  /* Fixed bar above the island, every state --------------------- */

  const barKind = photoBarKind({
    busy,
    hasResult: result !== null,
    errorKind: error?.kind ?? null,
    offline,
  });
  const chrome = useMemo<QuestionChrome>(() => {
    const footer = (() => {
      switch (barKind) {
        case "processing":
          return {
            label: t("photoUi.cancel"),
            actionLabel: t("photoUi.cancel"),
            actionIcon: "close",
            summaryTitle: t("photoUi.processingTitle"),
            summarySubtitle: t("photoUi.barProcessingSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            onPress: () => abort.cancel(),
          };
        case "result":
          return {
            label: t("photoUi.practiceNow"),
            actionLabel: t("photoUi.practiceNow"),
            actionIcon: "play",
            summaryTitle: t("photoUi.savedIn", { subject: result?.subjectName ?? "" }),
            summarySubtitle: t("photoUi.barResultSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            secondary: {
              label: t("photoUi.viewBank"),
              actionLabel: t("photoUi.viewBank"),
              actionIcon: "layers-outline",
              testID: MORE_BAR_TEST_ID,
              onPress: () => viewInBankRef.current(result?.questionId),
            },
            onPress: () => practiceNowRef.current(),
          };
        case "save-error":
          return {
            label: t("photoUi.saveRetry"),
            actionLabel: t("photoUi.saveRetry"),
            actionIcon: "refresh",
            summaryTitle: t("photoUi.barErrorTitle"),
            summarySubtitle: t("photoUi.saveError"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            secondary: {
              label: t("photoUi.sourcePaste"),
              actionLabel: t("photoUi.sourcePaste"),
              actionIcon: "clipboard-text-outline",
              testID: MORE_BAR_TEST_ID,
              onPress: () => openAdjustRef.current(),
            },
            onPress: () => retryRef.current(),
          };
        case "permission": {
          const deniedCamera = error?.source !== "gallery";
          return {
            label: t("photoUi.sourcePaste"),
            actionLabel: t("photoUi.sourcePaste"),
            actionIcon: "clipboard-text-outline",
            summaryTitle: t(
              deniedCamera ? "photoUi.permissionCameraTitle" : "photoUi.permissionGalleryTitle",
            ),
            summarySubtitle: t(
              deniedCamera ? "photoUi.barPermissionCameraSub" : "photoUi.barPermissionGallerySub",
            ),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            secondary: {
              label: deniedCamera ? t("photoUi.sourceGallery") : t("photoUi.sourceCamera"),
              actionLabel: deniedCamera ? t("photoUi.sourceGallery") : t("photoUi.sourceCamera"),
              actionIcon: deniedCamera ? "image-outline" : "camera-outline",
              testID: MORE_BAR_TEST_ID,
              onPress: () => void pickRef.current(!deniedCamera),
            },
            onPress: () => openAdjustRef.current(),
          };
        }
        case "offline":
          return {
            label: t("photoUi.offlinePractice"),
            actionLabel: t("photoUi.offlinePractice"),
            actionIcon: "play",
            summaryTitle: t("photoUi.barOfflineTitle"),
            summarySubtitle: t("photoUi.barOfflineSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            secondary: {
              label: t("photoUi.viewBank"),
              actionLabel: t("photoUi.viewBank"),
              actionIcon: "layers-outline",
              testID: MORE_BAR_TEST_ID,
              onPress: () => viewInBankRef.current(),
            },
            onPress: () => practiceBankRef.current(),
          };
        case "error":
          return {
            label: t("photoUi.retry"),
            actionLabel: t("photoUi.retry"),
            actionIcon: "refresh",
            summaryTitle: t("photoUi.barErrorTitle"),
            summarySubtitle: t("photoUi.barErrorSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            secondary: {
              label: t("photoUi.sourcePaste"),
              actionLabel: t("photoUi.sourcePaste"),
              actionIcon: "clipboard-text-outline",
              testID: MORE_BAR_TEST_ID,
              onPress: () => openAdjustRef.current(),
            },
            onPress: () => retryRef.current(),
          };
        default:
          return {
            label: t("photoUi.heroCta"),
            actionLabel: t("photoUi.heroCta"),
            actionIcon: "camera-outline",
            summaryTitle: t("photoUi.barReadyTitle"),
            summarySubtitle: t("photoUi.barReadySub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            secondary: {
              label: t("photoUi.sourcePaste"),
              actionLabel: t("photoUi.sourcePaste"),
              actionIcon: "clipboard-text-outline",
              testID: MORE_BAR_TEST_ID,
              onPress: () => openAdjustRef.current(),
            },
            onPress: () => void pickRef.current(true),
          };
      }
    })();
    return { pathname: "/practice", hideHeader: false, footer };
    // Refs carry the actions; labels/state carry the bar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barKind, error?.source, result?.subjectName, result?.questionId, t]);
  useOwnedQuestionChrome(chrome);

  /* Shared pieces ----------------------------------------------- */

  const sectionLabel = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "800" as const,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  };
  const sectionHint = {
    color: theme.colors.onSurfaceMuted,
    fontSize: typography.caption,
    fontWeight: "600" as const,
  };
  const rowSurface = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: theme.spacing.sm,
    minHeight: 64,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.shape.card,
    borderCurve: theme.effects.cornerCurve,
    backgroundColor: theme.colors.surfaceContainerLow,
    borderWidth: theme.effects.cardBorderWidth,
    borderColor: theme.effects.translucent ? theme.colors.glassBorder : theme.colors.outlineVariant,
  };

  const sourceTile = (input: {
    id: string;
    area: AreaTokens;
    icon: IconName;
    title: string;
    subtitle: string;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <GradientSurface
      key={input.id}
      area={input.area}
      decorativeIcon={input.icon}
      emphasis="supporting"
      style={{ flex: 1, minWidth: 0, opacity: input.disabled ? 0.55 : 1 }}
    >
      <Pressable
        testID={tileTestId(input.id)}
        onPress={input.onPress}
        disabled={input.disabled}
        accessibilityRole="button"
        accessibilityLabel={[input.title, input.subtitle].join(". ")}
        accessibilityState={{ disabled: Boolean(input.disabled) }}
        style={{
          flex: 1,
          minHeight: 116,
          padding: 16,
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: theme.spacing.sm,
          }}
        >
          <GlassIconTile area={input.area} icon={input.icon} />
          <Icon name="chevron-right" size={20} color={input.area.onContainerMuted} />
        </View>
        <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
          <Text
            numberOfLines={2}
            style={{
              color: input.area.onContainer,
              fontSize: typography.label + 3,
              lineHeight: (typography.label + 3) * 1.2,
              fontWeight: "800",
            }}
          >
            {input.title}
          </Text>
          <Text
            numberOfLines={2}
            style={{
              color: input.area.onContainerMuted,
              fontSize: typography.caption + 1,
              fontWeight: "600",
            }}
          >
            {input.subtitle}
          </Text>
        </View>
      </Pressable>
    </GradientSurface>
  );

  const sourcesLocked = busy || offline;
  const sources = (
    <View style={{ gap: theme.spacing.sm }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: theme.spacing.sm,
        }}
      >
        <Text style={sectionLabel} accessibilityRole="header">
          {t(result ? "photoUi.sourcesLabelAnother" : "photoUi.sourcesLabel")}
        </Text>
        <Text style={sectionHint}>{t("photoUi.sourcesHint")}</Text>
      </View>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        {sourceTile({
          id: "camera",
          area: theme.areas.ai,
          icon: "camera-outline",
          title: t("photoUi.sourceCamera"),
          subtitle: t("photoUi.sourceCameraSub"),
          disabled: sourcesLocked,
          onPress: () => void pick(true),
        })}
        {sourceTile({
          id: "gallery",
          area: theme.areas.study,
          icon: "image-outline",
          title: t("photoUi.sourceGallery"),
          subtitle: t("photoUi.sourceGallerySub"),
          disabled: sourcesLocked,
          onPress: () => void pick(false),
        })}
      </View>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        {sourceTile({
          id: "paste",
          area: theme.areas.planning,
          icon: "clipboard-text-outline",
          title: t("photoUi.sourcePaste"),
          subtitle: t("photoUi.sourcePasteSub"),
          disabled: sourcesLocked,
          onPress: openAdjust,
        })}
        {sourceTile({
          id: "bank",
          area: theme.areas.practice,
          icon: "layers-outline",
          title: t("photoUi.sourceBank"),
          subtitle:
            historyCount > 0
              ? t("photoUi.bankCount", { count: historyCount })
              : t("photoUi.bankNone"),
          disabled: busy,
          onPress: () => viewInBank(),
        })}
      </View>
      <Text style={sectionHint}>
        {offline && !result ? t("photoUi.offlineLine") : t("photoUi.honestLine")}
      </Text>
    </View>
  );

  const resultMeta = result
    ? [
        result.preview,
        result.optionsCount !== null
          ? t("photoUi.resultMetaOptions", { count: result.optionsCount })
          : t("photoUi.resultMetaEssay"),
        t("aiTools.aiLabel"),
      ].join(" · ")
    : "";

  const hero = busy ? (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.ai}
      icon="camera-outline"
      eyebrow={t("photoUi.heroEyebrow")}
      title={t("photoUi.processingTitle")}
      subtitle={t("photoUi.processingBody")}
      ctaLabel={t("photoUi.cancel")}
      onPress={() => abort.cancel()}
      accessibilityLabel={[t("photoUi.processingTitle"), t("photoUi.processingBody")].join(". ")}
    />
  ) : result ? (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.ai}
      icon="check-circle-outline"
      eyebrow={
        result.topicName
          ? t("photoUi.savedInTopic", {
              subject: result.subjectName,
              topic: result.topicName,
            })
          : t("photoUi.savedIn", { subject: result.subjectName })
      }
      title={t("photoUi.resultEyebrow")}
      subtitle={resultMeta}
      ctaLabel={t("photoUi.practiceNow")}
      secondaryCtaLabel={t("photoUi.viewBank")}
      onSecondaryPress={() => viewInBank(result.questionId)}
      onPress={practiceNow}
      accessibilityLabel={[t("photoUi.resultEyebrow"), resultMeta, t("photoUi.practiceNow")].join(
        ". ",
      )}
    />
  ) : offline ? (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.ai}
      icon="cloud-off-outline"
      eyebrow={t("photoUi.heroEyebrow")}
      title={t("photoUi.offlineTitle")}
      subtitle={t("photoUi.offlineBody")}
      ctaLabel={t("photoUi.offlinePractice")}
      secondaryCtaLabel={t("photoUi.viewBank")}
      onSecondaryPress={() => viewInBank()}
      onPress={practiceBank}
      accessibilityLabel={[
        t("photoUi.offlineTitle"),
        t("photoUi.offlineBody"),
        t("photoUi.offlinePractice"),
      ].join(". ")}
    />
  ) : (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.ai}
      icon="camera-outline"
      eyebrow={t("photoUi.heroEyebrow")}
      title={t("photoUi.heroTitle")}
      subtitle={t("photoUi.heroBody")}
      ctaLabel={t("photoUi.heroCta")}
      secondaryCtaLabel={t("photoUi.heroGallery")}
      onSecondaryPress={() => void pick(false)}
      onPress={() => void pick(true)}
      accessibilityLabel={[
        t("photoUi.heroTitle"),
        t("photoUi.heroBody"),
        t("photoUi.heroCta"),
      ].join(". ")}
    />
  );

  const historySection = (
    <View style={{ gap: theme.spacing.sm }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: theme.spacing.sm,
        }}
      >
        <Text style={sectionLabel} accessibilityRole="header">
          {t("photoUi.historyLabel")}
        </Text>
        {historyCount > 0 ? (
          <Text style={sectionHint}>{t("photoUi.historyHint", { count: historyCount })}</Text>
        ) : null}
      </View>
      {history.length === 0 ? (
        <View style={rowSurface}>
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.areas.ai.container,
            }}
          >
            <Icon name="camera-outline" size={20} color={theme.areas.ai.onContainer} />
          </View>
          <Text style={[styles.caption, { flex: 1, minWidth: 0 }]}>
            {t("photoUi.historyEmpty")}
          </Text>
        </View>
      ) : (
        history.slice(0, HISTORY_VISIBLE).map((entry) => {
          const subjectName =
            subjectNameById.get(entry.subjectId) ??
            (result?.questionId === entry.id
              ? result.subjectName
              : t("aiTools.photoSubjectFallback"));
          return (
            <Pressable
              key={entry.id}
              testID={historyTestId(entry.id)}
              onPress={() => viewInBank(entry.id)}
              accessibilityRole="button"
              accessibilityLabel={[
                photoPreview(entry.prompt),
                t("photoUi.historyRowSub", { subject: subjectName }),
                t("photoUi.viewBank"),
              ].join(". ")}
              style={rowSurface}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: theme.areas.ai.container,
                }}
              >
                <Icon name="robot-outline" size={20} color={theme.areas.ai.onContainer} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.onSurface,
                    fontWeight: "700",
                    fontSize: typography.body,
                  }}
                >
                  {photoPreview(entry.prompt)}
                </Text>
                <Text style={styles.caption} numberOfLines={1}>
                  {t("photoUi.historyRowSub", { subject: subjectName })}
                </Text>
              </View>
              <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
            </Pressable>
          );
        })
      )}
      {history.length > HISTORY_VISIBLE ? (
        <AppButton
          label={t("photoUi.historyMore")}
          icon="layers-outline"
          variant="ghost"
          onPress={() => viewInBank()}
        />
      ) : null}
    </View>
  );

  /* Ajustar drawer ------------------------------------------------ */

  const destinationOptions = useMemo(() => {
    const names = subjects.map((subject) => subject.name);
    if (result && !names.includes(result.subjectName)) names.unshift(result.subjectName);
    return names.map((name) => ({ value: name, label: name }));
  }, [subjects, result]);
  const destinationChanged =
    result !== null &&
    (destSubjectName.trim() !== result.subjectName ||
      destTopic.trim() !== (result.topicName ?? ""));

  const adjustSheet = (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 4 }}>
        <Text
          accessibilityRole="header"
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.heading,
            fontWeight: "800",
          }}
        >
          {t("photoUi.adjustTitle")}
        </Text>
        <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.body }}>
          {t("photoUi.adjustBody")}
        </Text>
      </View>

      {sheetError ? <Notice tone="error" icon="alert-circle-outline" text={sheetError} /> : null}
      {movedTo ? (
        <Notice tone="success" icon="check" text={t("photoUi.moved", { subject: movedTo })} />
      ) : null}

      {result ? (
        <>
          <ChipRow
            label={t("photoUi.destinationLabel")}
            options={destinationOptions}
            selected={destSubjectName || null}
            onSelect={setDestSubjectName}
          />
          <Text style={styles.caption}>{t("photoUi.destinationHelper")}</Text>
          <TextField
            label={t("photoUi.topicLabel")}
            icon="tag-outline"
            value={destTopic}
            onChangeText={setDestTopic}
            placeholder={t("photoUi.topicPlaceholder")}
          />
          {destinationChanged ? (
            <AppButton
              label={t("photoUi.applyDestination", { subject: destSubjectName.trim() })}
              icon="check"
              variant="primary"
              busy={busy}
              disabled={!destSubjectName.trim()}
              onPress={() => void applyDestination()}
            />
          ) : null}
        </>
      ) : null}

      <TextField
        label={t("photoUi.pasteLabel")}
        helper={t("photoUi.pasteHelper")}
        icon="clipboard-text-outline"
        value={transcribed}
        onChangeText={setTranscribed}
        placeholder={t("aiTools.photoTranscribePlaceholder")}
        multiline
      />
      <AppButton
        label={t("photoUi.pasteCta")}
        icon="layers-outline"
        variant="primary"
        busy={busy}
        disabled={!transcribedReady(transcribed) || offline}
        onPress={bringText}
      />

      {result ? (
        <View style={{ gap: theme.spacing.sm }}>
          {lastInputRef.current ? (
            <AppButton
              label={[t("photoUi.reread"), t("photoUi.rereadSub")].join(" · ")}
              icon="refresh"
              variant="tonal"
              busy={busy}
              onPress={reread}
            />
          ) : null}
          {result.photoUri ? (
            result.noteSaved ? (
              <Notice tone="success" icon="check" text={t("aiTools.photoSavedNote")} />
            ) : (
              <AppButton
                label={t("aiTools.photoSaveNote")}
                icon="note-plus-outline"
                variant="tonal"
                busy={busy}
                onPress={() => void saveNote()}
              />
            )
          ) : null}
          <Text style={styles.caption}>{t("photoUi.spoilerBody")}</Text>
          <View style={styles.rowActions}>
            <Chip
              icon={spoiler ? "eye-off-outline" : "eye-outline"}
              label={t(spoiler ? "photoUi.spoilerHide" : "photoUi.spoilerShow")}
              selected={spoiler}
              onPress={() => setSpoiler((current) => !current)}
            />
          </View>
          {spoiler ? (
            <Card>
              <View style={styles.actions}>
                <Text style={styles.label}>{t("photoUi.stepsLabel")}</Text>
                {result.draft.steps.map((step, index) => (
                  <RichText
                    key={index}
                    text={[String(index + 1) + ".", step].join(" ")}
                    style={styles.body}
                  />
                ))}
                <Text style={styles.label}>{t("photoUi.answerLabel")}</Text>
                <RichText text={result.draft.finalAnswer} style={styles.body} />
              </View>
            </Card>
          ) : null}
        </View>
      ) : null}

      <Text style={styles.caption}>{t("photoUi.privacyLine")}</Text>
    </View>
  );

  /* Screen -------------------------------------------------------- */

  return (
    <View style={styles.sections}>
      <Text style={sectionHint}>
        {t(result ? "photoUi.subtitleResult" : "photoUi.subtitleFirst")}
      </Text>

      {hero}

      {busy ? (
        <View
          style={styles.actions}
          accessible
          accessibilityLabel={t("photoUi.processingTitle")}
          accessibilityLiveRegion="polite"
        >
          {lastInputRef.current?.photoUri ? (
            <Image
              source={{ uri: lastInputRef.current.photoUri }}
              style={{
                width: "100%",
                height: 180,
                borderRadius: theme.shape.large,
                backgroundColor: theme.colors.surfaceVariant,
              }}
              resizeMode="contain"
              accessibilityLabel={t("photoUi.photoAlt")}
            />
          ) : null}
          {[64, 64].map((height, index) => (
            <View
              key={index}
              style={{
                height,
                borderRadius: theme.shape.card,
                backgroundColor: theme.colors.surfaceVariant,
                opacity: 0.55,
              }}
            />
          ))}
        </View>
      ) : null}

      {error && !busy ? (
        <View style={styles.actions}>
          <Notice
            tone="error"
            icon="alert-circle-outline"
            text={
              error.kind === "permission"
                ? `${t(
                    error.source === "gallery"
                      ? "photoUi.permissionGalleryTitle"
                      : "photoUi.permissionCameraTitle",
                  )}. ${error.message}`
                : error.message
            }
            actionLabel={
              error.kind === "save"
                ? t("photoUi.saveRetry")
                : error.kind === "permission"
                  ? t("photoUi.sourcePaste")
                  : t("photoUi.retry")
            }
            onAction={error.kind === "permission" ? openAdjust : retry}
          />
          {error.visionFailed ? (
            <AppButton
              label={t("photoUi.sourcePaste")}
              icon="clipboard-text-outline"
              variant="tonal"
              onPress={openAdjust}
            />
          ) : null}
        </View>
      ) : null}

      {offline && !result && !busy ? (
        <EmptyState
          icon="cloud-off-outline"
          title={t("photoUi.offlineTitle")}
          body={t("photoUi.offlineBody")}
          actionLabel={t("photoUi.offlinePractice")}
          actionIcon="play"
          onAction={practiceBank}
        />
      ) : null}

      {sources}

      <AppButton
        label={t("photoUi.adjust")}
        icon="tune"
        variant="ghost"
        disabled={busy}
        onPress={openAdjust}
      />

      {historySection}

      <GlassSheet
        visible={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        closeLabel={t("ui.close")}
      >
        <ScrollView
          contentContainerStyle={{ gap: theme.spacing.md, padding: theme.spacing.lg }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {adjustSheet}
        </ScrollView>
      </GlassSheet>
    </View>
  );
}
