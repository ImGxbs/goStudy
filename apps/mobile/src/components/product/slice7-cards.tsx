/**
 * Slice 7 product surfaces: "Ouvir revisão" TTS queue, school-hours
 * mode + day pack + printable sheet, Anki txt/csv + cloze creation,
 * mind maps from summaries, widget preparation card, accessibility
 * presets and the capacity-aware hours/day plan card.
 *
 * All offline/keyless: device TTS over on-device text (never
 * YouTube audio), answers only post-attempt or behind an explicit
 * reveal tap, 4 tabs preserved (sections live in Praticar ›
 * Ferramentas / Settings / Progresso).
 */
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { localDateKey, nowIso } from "@study-platform/core";

import {
  capacityPlan,
  composeDayPack,
  composeListenQueue,
  exportAnkiText,
  EXTRA_TIME_OPTIONS,
  HOURS_PER_DAY_OPTIONS,
  isSchoolHoursAt,
  makeClozeFront,
  mindMapFromSummary,
  parseAnkiText,
  printableOnePageHtml,
  type DayPack,
  type ListenItem,
  type Slice7Settings,
  type WidgetSnapshot,
} from "../../product/slice7-logic";
import {
  importAnkiCards,
  loadSlice7Data,
  loadSlice7Settings,
  loadWidgetSnapshot,
  refreshWidgetSnapshot,
  saveSlice7Settings,
  type Slice7Data,
} from "../../product/slice7-service";
import { AnkiError } from "../../anki/anki-logic";
import { importApkgFromUri, shareApkgExport } from "../../anki/anki-service";
import { chunkSpokenText, spokenText } from "../../refinement/refinement2c-logic";
import { loadReadAloudRate } from "../../refinement/refinement2c-service";
import { createFlashcard } from "../../services/learning-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { deviceTimeZone } from "../../services/planning-logic";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { ChipRow, Notice, TextField, useLearningStyles } from "../learning/shared";
import { ListRow } from "../list-row";
import { SectionHeader } from "../section-header";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

function useSlice7Data() {
  const [data, setData] = useState<Slice7Data | null>(null);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const next = await loadSlice7Data().catch((error) => {
      logBestEffortFailure("slice7_data_load_failed", error);
      return null;
    });
    setData(next);
    setLoaded(true);
    return next;
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, loaded, reload, setData };
}

async function shareTextFile(name: string, content: string, mimeType: string): Promise<boolean> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(file.uri, { mimeType });
  return true;
}

/* ------------------------------------------------------------------ */
/* Ouvir revisão — offline TTS queue                                   */
/* ------------------------------------------------------------------ */

type ListenPhase = "idle" | "playing" | "paused" | "waitingReveal" | "done" | "unavailable";

export function ListenSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const { data, loaded } = useSlice7Data();
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<ListenPhase>("idle");
  const [revealed, setRevealed] = useState(false);
  const chunksRef = useRef<string[]>([]);
  const chunkIndexRef = useRef(0);
  const generationRef = useRef(0);
  const rateRef = useRef(1);

  const queue = useMemo<ListenItem[]>(
    () =>
      data
        ? composeListenQueue({
            notes: data.notes,
            questions: data.questions,
            attempts: data.attempts,
            flashcards: data.flashcards,
            subjects: data.subjects,
            nowIso: nowIso(),
            labels: {
              trueLabel: t("practice.trueLabel"),
              falseLabel: t("practice.falseLabel"),
              summaryTitle: (title) => t("slice7.listenSummaryTitle", { title }),
              errorTitle: (subject) => t("slice7.listenErrorTitle", { subject }),
              errorIntro: t("slice7.listenErrorIntro"),
              correctAnswerIntro: t("slice7.listenCorrect"),
              cardTitle: (subject) => t("slice7.listenCardTitle", { subject }),
            },
          })
        : [],
    [data, t],
  );
  const item = queue[index] ?? null;

  useEffect(() => {
    loadReadAloudRate()
      .then((rate) => {
        rateRef.current = rate;
      })
      .catch(() => undefined);
    return () => {
      generationRef.current += 1;
      void Speech.stop().catch(() => undefined);
    };
  }, []);

  const speakChunks = useCallback(
    (chunks: string[], fromChunk: number, generation: number, onFinished: () => void) => {
      const chunk = chunks[fromChunk];
      if (chunk === undefined) {
        if (generationRef.current === generation) onFinished();
        return;
      }
      chunkIndexRef.current = fromChunk;
      Speech.speak(chunk, {
        language: locale,
        rate: rateRef.current,
        onDone: () => {
          if (generationRef.current === generation) {
            speakChunks(chunks, fromChunk + 1, generation, onFinished);
          }
        },
        onStopped: () => undefined,
        onError: () => {
          if (generationRef.current === generation) setPhase("unavailable");
        },
      });
    },
    [locale],
  );

  const playItem = useCallback(
    (at: number, reveal: boolean) => {
      const next = queue[at];
      if (!next) {
        setPhase("done");
        return;
      }
      setIndex(at);
      setRevealed(reveal);
      const text = reveal && next.revealText ? next.revealText : next.promptText;
      const chunks = chunkSpokenText(spokenText(text, locale));
      if (chunks.length === 0) {
        setPhase("unavailable");
        return;
      }
      generationRef.current += 1;
      const generation = generationRef.current;
      void Speech.stop().catch(() => undefined);
      chunksRef.current = chunks;
      setPhase("playing");
      speakChunks(chunks, 0, generation, () => {
        if (next.revealText && !reveal) {
          // Flashcard back stays hidden until the explicit reveal.
          setPhase("waitingReveal");
        } else if (at + 1 < queue.length) {
          playItem(at + 1, false);
        } else {
          setPhase("done");
        }
      });
    },
    [locale, queue, speakChunks],
  );

  const pause = () => {
    if (Platform.OS === "android") {
      generationRef.current += 1;
      void Speech.stop().catch(() => undefined);
    } else {
      void Speech.pause().catch(() => undefined);
    }
    setPhase("paused");
  };

  const resume = () => {
    if (!item) return;
    setPhase("playing");
    if (Platform.OS === "android") {
      generationRef.current += 1;
      const generation = generationRef.current;
      const at = index;
      const wasReveal = revealed;
      speakChunks(chunksRef.current, chunkIndexRef.current, generation, () => {
        if (item.revealText && !wasReveal) setPhase("waitingReveal");
        else if (at + 1 < queue.length) playItem(at + 1, false);
        else setPhase("done");
      });
    } else {
      void Speech.resume().catch(() => undefined);
    }
  };

  const stop = () => {
    generationRef.current += 1;
    void Speech.stop().catch(() => undefined);
    setPhase("idle");
    setIndex(0);
    setRevealed(false);
  };

  if (!loaded) return null;
  if (!data || queue.length === 0) {
    return (
      <View style={styles.sections}>
        <SectionHeader
          title={t("slice7.listenTitle")}
          icon="volume-high"
          subtitle={t("slice7.listenSubtitle")}
        />
        <EmptyState
          icon="volume-off"
          title={t("slice7.listenTitle")}
          body={t("slice7.listenEmpty")}
        />
      </View>
    );
  }

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice7.listenTitle")}
        icon="volume-high"
        subtitle={t("slice7.listenSubtitle")}
      />
      <Notice tone="primary" icon="wifi-off" text={t("slice7.listenOffline")} />
      <Card>
        <View style={styles.actions}>
          <Text style={styles.caption} accessibilityLiveRegion="polite">
            {t("slice7.listenProgress", {
              current: Math.min(index + 1, queue.length),
              total: queue.length,
            })}
          </Text>
          {item ? (
            <>
              <Text style={styles.heading} accessibilityRole="header">
                {item.title}
              </Text>
              <Text style={styles.body}>{item.promptText}</Text>
              {revealed && item.revealText ? (
                <Text style={styles.label} accessibilityLiveRegion="polite">
                  {item.revealText}
                </Text>
              ) : null}
            </>
          ) : null}
          <View style={styles.rowActions}>
            {phase === "idle" || phase === "done" || phase === "unavailable" ? (
              <AppButton
                label={t("slice7.listenPlay")}
                icon="play"
                variant="primary"
                onPress={() => playItem(0, false)}
              />
            ) : null}
            {phase === "playing" ? (
              <AppButton
                label={t("slice7.listenPause")}
                icon="pause"
                variant="primary"
                onPress={pause}
              />
            ) : null}
            {phase === "paused" ? (
              <AppButton
                label={t("slice7.listenResume")}
                icon="play"
                variant="primary"
                onPress={resume}
              />
            ) : null}
            {phase === "waitingReveal" ? (
              <AppButton
                label={t("slice7.listenReveal")}
                icon="eye-outline"
                variant="primary"
                onPress={() => playItem(index, true)}
              />
            ) : null}
            <AppButton
              label={t("slice7.listenPrevious")}
              icon="skip-previous"
              variant="tonal"
              disabled={index === 0}
              onPress={() => playItem(Math.max(0, index - 1), false)}
            />
            <AppButton
              label={t("slice7.listenNext")}
              icon="skip-next"
              variant="tonal"
              disabled={index >= queue.length - 1}
              onPress={() => playItem(Math.min(queue.length - 1, index + 1), false)}
            />
            {phase !== "idle" ? (
              <AppButton
                label={t("slice7.listenStop")}
                icon="stop"
                variant="ghost"
                onPress={stop}
              />
            ) : null}
          </View>
          {phase === "unavailable" ? (
            <Text style={styles.caption} accessibilityLiveRegion="polite">
              {t("slice7.listenUnavailable")}
            </Text>
          ) : null}
        </View>
      </Card>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* School-hours mode + day pack + printable sheet                      */
/* ------------------------------------------------------------------ */

const SCHOOL_WINDOWS = [
  { start: 7 * 60, end: 12 * 60 + 30 },
  { start: 13 * 60, end: 18 * 60 },
  { start: 7 * 60, end: 17 * 60 },
] as const;

const bulletLine = (text: string) => ["•", text].join(" ");

const hoursOptionLabel = (option: number) => `${String(option).replace(".", ",")}h`;

const formatMinutes = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function SchoolSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { data, loaded, reload } = useSlice7Data();
  const [pack, setPack] = useState<DayPack | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const settings = data?.settings ?? null;

  const update = async (next: Slice7Settings) => {
    await saveSlice7Settings(next).catch((error) =>
      logBestEffortFailure("slice7_settings_save_failed", error),
    );
    await reload();
  };

  const preparePack = (): DayPack | null => {
    if (!data) return null;
    const next = composeDayPack({
      dateKey: localDateKey(new Date(), deviceTimeZone()),
      flashcards: data.flashcards,
      questions: data.questions,
      attempts: data.attempts,
      lessons: data.lessons,
      subjects: data.subjects,
      nowIso: nowIso(),
      labels: {
        dueCards: (count) => t("slice7.dayPackDueCards", { count }),
        errors: (count) => t("slice7.dayPackErrors", { count }),
        lesson: (title, subject) => t("slice7.dayPackLesson", { title, subject }),
        empty: t("slice7.dayPackEmpty"),
      },
    });
    setPack(next);
    return next;
  };

  const sharePrintable = async () => {
    if (!data) return;
    const dayPack = pack ?? preparePack();
    if (!dayPack) return;
    const html = printableOnePageHtml({
      title: t("slice7.printableTitle"),
      dateLabel: dayPack.dateKey,
      packLines: dayPack.lines,
      summaries: data.notes
        .filter((note) => !note.deletedAt)
        .slice(0, 3)
        .map((note) => ({ title: note.title, body: note.body })),
      footer: t("slice7.printableFooter"),
    });
    const shared = await shareTextFile("gostudy-folha-do-dia.html", html, "text/html").catch(
      () => false,
    );
    if (!shared) setMessage(t("profiles.errorGeneric"));
  };

  if (!loaded || !settings) return null;
  const school = settings.schoolHours;
  const activeNow = isSchoolHoursAt(school, new Date(), deviceTimeZone());

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice7.schoolTitle")}
        icon="school-outline"
        subtitle={t("slice7.schoolSubtitle")}
      />
      <Card>
        <View style={styles.actions}>
          <ListRow
            icon="bell-off-outline"
            label={t("slice7.schoolEnable")}
            subtitle={t("slice7.schoolNote")}
            value={t(school.enabled ? "slice7.on" : "slice7.off")}
            selected={school.enabled}
            toggle
            onPress={() =>
              void update({
                ...settings,
                schoolHours: { ...school, enabled: !school.enabled },
              })
            }
          />
          <View style={styles.rowActions}>
            {SCHOOL_WINDOWS.map((window) => (
              <Chip
                key={window.start}
                label={t("slice7.schoolWindow", {
                  start: formatMinutes(window.start),
                  end: formatMinutes(window.end),
                })}
                icon="clock-outline"
                selected={school.startMinutes === window.start && school.endMinutes === window.end}
                onPress={() =>
                  void update({
                    ...settings,
                    schoolHours: {
                      ...school,
                      enabled: true,
                      startMinutes: window.start,
                      endMinutes: window.end,
                    },
                  })
                }
              />
            ))}
          </View>
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {t(activeNow ? "slice7.schoolActiveNow" : "slice7.schoolInactive")}
          </Text>
        </View>
      </Card>
      <Card>
        <SectionHeader title={t("slice7.dayPackTitle")} icon="bag-personal-outline" />
        <View style={styles.actions}>
          {pack ? (
            pack.lines.map((line) => (
              <Text key={line} style={styles.body}>
                {bulletLine(line)}
              </Text>
            ))
          ) : (
            <Text style={styles.body}>{t("slice7.dayPackEmpty")}</Text>
          )}
          <AppButton
            label={t("slice7.dayPackPrepare")}
            icon="bag-personal-outline"
            variant="primary"
            onPress={() => void preparePack()}
          />
          <AppButton
            label={t("slice7.printableShare")}
            icon="printer-outline"
            variant="tonal"
            onPress={() => void sharePrintable()}
          />
          {message ? <Text style={styles.caption}>{message}</Text> : null}
        </View>
      </Card>
      <WidgetCard />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Widget preparation (standalone-only, honest in Expo Go)             */
/* ------------------------------------------------------------------ */

export function WidgetCard() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [snapshot, setSnapshot] = useState<WidgetSnapshot | null>(null);

  const refresh = useCallback(async () => {
    const next = await refreshWidgetSnapshot();
    if (next) setSnapshot(next);
  }, []);
  useEffect(() => {
    loadWidgetSnapshot()
      .then((stored) => {
        if (stored) setSnapshot(stored);
        else void refresh();
      })
      .catch(() => undefined);
  }, [refresh]);

  return (
    <Card>
      <SectionHeader
        title={t("slice7.widgetTitle")}
        icon="widgets-outline"
        subtitle={t("slice7.widgetSubtitle")}
      />
      <View style={styles.actions}>
        <Notice tone="primary" icon="information-outline" text={t("slice7.widgetHonest")} />
        {snapshot ? (
          <>
            <Text style={styles.body}>{t("slice7.widgetDue", { count: snapshot.dueCards })}</Text>
            <Text style={styles.body}>
              {t(snapshot.dailyDone ? "slice7.widgetDailyDone" : "slice7.widgetDailyPending")}
            </Text>
            {snapshot.nextLessonTitle ? (
              <Text style={styles.body}>
                {t("slice7.widgetNextLesson", { title: snapshot.nextLessonTitle })}
              </Text>
            ) : null}
            <Text style={styles.caption}>
              {t("slice7.widgetUpdated", {
                when: snapshot.updatedAt.slice(0, 16).replace("T", " "),
              })}
            </Text>
          </>
        ) : null}
        <AppButton
          label={t("slice7.widgetRefresh")}
          icon="refresh"
          variant="tonal"
          onPress={() => void refresh()}
        />
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Anki .apkg + txt/csv + cloze creation                               */
/* ------------------------------------------------------------------ */

export function AnkiSection({ onChanged }: { onChanged?: () => void }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { data, loaded, reload } = useSlice7Data();
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sentence, setSentence] = useState("");
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [apkgMessage, setApkgMessage] = useState<string | null>(null);
  const [apkgBusy, setApkgBusy] = useState(false);
  const effectiveSubjectId = subjectId ?? data?.subjects[0]?.id ?? null;

  const apkgErrorMessage = (error: unknown): string => {
    if (error instanceof AnkiError) {
      if (error.code === "not_apkg") return t("slice7.ankiApkgErrorNotApkg");
      if (error.code === "too_large") return t("slice7.ankiApkgErrorTooLarge");
      if (error.code === "unsupported_schema") return t("slice7.ankiApkgErrorUnsupported");
      if (error.code === "empty_export") return t("slice7.ankiEmpty");
      return t("slice7.ankiApkgErrorCorrupt");
    }
    return t("profiles.errorGeneric");
  };

  // One-tap .apkg import: no preview/confirmation, result counts
  // say exactly what entered, what was duplicated/invalid, and
  // how much media stayed behind as placeholders.
  const importApkg = async () => {
    setApkgBusy(true);
    setApkgMessage(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.[0]) return;
      const outcome = await importApkgFromUri(
        result.assets[0].uri,
        t("slice7.ankiFallbackSubject"),
      );
      const parts = [
        t("slice7.ankiApkgImported", { count: outcome.imported }),
        t("slice7.ankiImportedDuplicates", { count: outcome.duplicates }),
      ];
      const skipped = outcome.skippedInvalid + outcome.skippedOverLimit;
      if (skipped > 0) parts.push(t("slice7.ankiApkgSkipped", { count: skipped }));
      if (outcome.mediaRefs > 0) {
        parts.push(t("slice7.ankiApkgMedia", { count: outcome.mediaRefs }));
      }
      if (outcome.suspended > 0) {
        parts.push(t("slice7.ankiApkgSuspended", { count: outcome.suspended }));
      }
      setApkgMessage(parts.join(", ") + ".");
      await reload();
      onChanged?.();
    } catch (error) {
      logBestEffortFailure("anki_apkg_import_failed", error);
      setApkgMessage(apkgErrorMessage(error));
    } finally {
      setApkgBusy(false);
    }
  };

  const exportApkg = async () => {
    setApkgBusy(true);
    setApkgMessage(null);
    try {
      const result = await shareApkgExport();
      setApkgMessage(
        result.shared
          ? t("slice7.ankiApkgExported", { count: result.cards }) + "."
          : t("profiles.errorGeneric"),
      );
    } catch (error) {
      logBestEffortFailure("anki_apkg_export_failed", error);
      setApkgMessage(apkgErrorMessage(error));
    } finally {
      setApkgBusy(false);
    }
  };

  const exportCards = async () => {
    if (!data || data.flashcards.length === 0) {
      setMessage(t("slice7.ankiEmpty"));
      return;
    }
    const shared = await shareTextFile(
      "gostudy-anki.txt",
      exportAnkiText(data.flashcards),
      "text/plain",
    ).catch(() => false);
    if (!shared) setMessage(t("profiles.errorGeneric"));
  };

  const importCards = async () => {
    if (!effectiveSubjectId) return;
    setBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.[0]) return;
      const raw = await new File(result.assets[0].uri).text();
      const parsed = parseAnkiText(raw);
      const outcome = await importAnkiCards({ cards: parsed.cards, subjectId: effectiveSubjectId });
      setMessage(
        [
          t("slice7.ankiImportedCards", { count: outcome.imported }),
          t("slice7.ankiImportedDuplicates", { count: outcome.duplicates }),
          t("slice7.ankiImportedSkipped", { count: parsed.skipped }),
        ].join(", ") + ".",
      );
      await reload();
      onChanged?.();
    } catch (error) {
      logBestEffortFailure("anki_import_failed", error);
      setMessage(t("profiles.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const createCloze = async () => {
    if (!effectiveSubjectId) return;
    const front = makeClozeFront(sentence, term);
    if (!front) {
      setMessage(t("slice7.clozeInvalid"));
      return;
    }
    setBusy(true);
    try {
      await createFlashcard({
        subjectId: effectiveSubjectId,
        topicId: null,
        front,
        back: term.trim(),
      });
      setSentence("");
      setTerm("");
      setMessage(t("slice7.clozeCreated"));
      await reload();
      onChanged?.();
    } catch (error) {
      logBestEffortFailure("cloze_create_failed", error);
      setMessage(t("profiles.errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return null;
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice7.ankiTitle")}
        icon="cards-outline"
        subtitle={t("slice7.ankiSubtitle")}
      />
      <Card>
        <View style={styles.actions}>
          {data && data.subjects.length > 0 ? (
            <ChipRow
              label={t("slice7.ankiSubject")}
              options={data.subjects.map((subject) => ({
                value: subject.id,
                label: subject.name,
                icon: profileSubjectIcon(subject),
              }))}
              selected={effectiveSubjectId ?? ""}
              onSelect={setSubjectId}
            />
          ) : null}
          <AppButton
            label={apkgBusy ? t("slice7.ankiApkgWorking") : t("slice7.ankiApkgImport")}
            icon="import"
            variant="primary"
            busy={apkgBusy}
            onPress={() => void importApkg()}
          />
          <AppButton
            label={t("slice7.ankiApkgExport")}
            icon="export"
            variant="tonal"
            busy={apkgBusy}
            onPress={() => void exportApkg()}
          />
          {apkgMessage ? (
            <Text style={styles.body} accessibilityLiveRegion="polite">
              {apkgMessage}
            </Text>
          ) : null}
          <Notice tone="primary" icon="information-outline" text={t("slice7.ankiApkgNote")} />
          <Text style={styles.body}>{t("slice7.ankiImportNote")}</Text>
          <AppButton
            label={t("slice7.ankiImport")}
            icon="import"
            variant="tonal"
            busy={busy}
            disabled={!effectiveSubjectId}
            onPress={() => void importCards()}
          />
          <AppButton
            label={t("slice7.ankiExport")}
            icon="export"
            variant="ghost"
            onPress={() => void exportCards()}
          />
        </View>
      </Card>
      <Card>
        <SectionHeader title={t("slice7.clozeTitle")} icon="form-textbox" />
        <View style={styles.actions}>
          <TextField
            value={sentence}
            onChangeText={setSentence}
            label={t("slice7.clozeSentence")}
            placeholder={t("slice7.clozeSentence")}
            multiline
          />
          <TextField
            value={term}
            onChangeText={setTerm}
            label={t("slice7.clozeTerm")}
            placeholder={t("slice7.clozeTerm")}
          />
          <AppButton
            label={t("slice7.clozeCreate")}
            icon="plus"
            variant="primary"
            busy={busy}
            disabled={!effectiveSubjectId || !sentence.trim() || !term.trim()}
            onPress={() => void createCloze()}
          />
          {message ? (
            <Text style={styles.body} accessibilityLiveRegion="polite">
              {message}
            </Text>
          ) : null}
        </View>
      </Card>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Mind map from a summary                                             */
/* ------------------------------------------------------------------ */

export function MindMapSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const { data, loaded } = useSlice7Data();
  const notes = useMemo(
    () => (data?.notes ?? []).filter((note) => !note.deletedAt && note.body.trim()),
    [data],
  );
  const [noteId, setNoteId] = useState<string | null>(null);
  const note = notes.find((entry) => entry.id === noteId) ?? notes[0] ?? null;
  const map = note ? mindMapFromSummary(note) : null;

  const local = StyleSheet.create({
    center: {
      alignSelf: "center",
      backgroundColor: theme.colors.primaryContainer,
      borderRadius: theme.shape.large,
      padding: theme.spacing.md,
    },
    centerText: {
      color: theme.colors.onPrimaryContainer,
      fontSize: typography.heading,
      fontWeight: "700",
      textAlign: "center",
    },
    branches: { gap: theme.spacing.sm },
    branch: {
      borderLeftWidth: 3,
      borderLeftColor: theme.colors.primary,
      paddingLeft: theme.spacing.md,
      gap: theme.spacing.xs,
    },
    branchLabel: { color: theme.colors.onSurface, fontSize: typography.body, fontWeight: "700" },
    leaf: { color: theme.colors.onSurfaceMuted, fontSize: typography.body },
  });

  if (!loaded) return null;
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice7.mindMapTitle")}
        icon="sitemap-outline"
        subtitle={t("slice7.mindMapSubtitle")}
      />
      {!note || !map ? (
        <EmptyState
          icon="sitemap-outline"
          title={t("slice7.mindMapTitle")}
          body={t("slice7.mindMapEmpty")}
        />
      ) : (
        <Card>
          <View style={styles.actions}>
            <ChipRow
              label={t("slice7.mindMapPick")}
              options={notes.slice(0, 12).map((entry) => ({
                value: entry.id,
                label: entry.title.slice(0, 40),
                icon: "note-text-outline" as const,
              }))}
              selected={note.id}
              onSelect={setNoteId}
            />
            <View
              accessible
              accessibilityLabel={[
                map.center,
                ...map.branches.map((branch) => `${branch.label}: ${branch.children.join(", ")}`),
              ].join(". ")}
            >
              <View style={local.center}>
                <Text style={local.centerText}>{map.center}</Text>
              </View>
              <View style={local.branches}>
                {map.branches.map((branch, branchIndex) => (
                  <View key={branchIndex} style={local.branch}>
                    <Text style={local.branchLabel}>{branch.label}</Text>
                    {branch.children.map((child, childIndex) => (
                      <Text key={childIndex} style={local.leaf}>
                        {bulletLine(child)}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            </View>
          </View>
        </Card>
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Accessibility presets (Settings › Acessibilidade)                   */
/* ------------------------------------------------------------------ */

export function AccessibilityPresetsCard() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [settings, setSettings] = useState<Slice7Settings | null>(null);

  useEffect(() => {
    loadSlice7Settings()
      .then(setSettings)
      .catch(() => undefined);
  }, []);

  const update = async (next: Slice7Settings) => {
    setSettings(next);
    await saveSlice7Settings(next).catch((error) =>
      logBestEffortFailure("slice7_settings_save_failed", error),
    );
  };

  if (!settings) return null;
  const accessibility = settings.accessibility;
  const toggle = (key: "easyReading" | "highContrast" | "readForMe") =>
    void update({
      ...settings,
      accessibility: { ...accessibility, [key]: !accessibility[key] },
    });

  return (
    <Card>
      <View style={styles.actions}>
        <ListRow
          icon="book-open-variant"
          label={t("slice7.easyReading")}
          subtitle={t("slice7.easyReadingNote")}
          value={t(accessibility.easyReading ? "slice7.on" : "slice7.off")}
          selected={accessibility.easyReading}
          toggle
          onPress={() => toggle("easyReading")}
        />
        <ListRow
          icon="contrast-box"
          label={t("slice7.highContrast")}
          subtitle={t("slice7.highContrastNote")}
          value={t(accessibility.highContrast ? "slice7.on" : "slice7.off")}
          selected={accessibility.highContrast}
          toggle
          onPress={() => toggle("highContrast")}
        />
        <ListRow
          icon="volume-high"
          label={t("slice7.readForMe")}
          subtitle={t("slice7.readForMeNote")}
          value={t(accessibility.readForMe ? "slice7.on" : "slice7.off")}
          selected={accessibility.readForMe}
          toggle
          onPress={() => toggle("readForMe")}
        />
        <Text style={styles.label}>{t("slice7.extraTime")}</Text>
        <Text style={styles.body}>{t("slice7.extraTimeNote")}</Text>
        <View style={styles.rowActions}>
          {EXTRA_TIME_OPTIONS.map((percent) => (
            <Chip
              key={percent}
              label={
                percent === 0 ? t("slice7.extraTimeNone") : t("slice7.extraTimeOption", { percent })
              }
              icon="timer-outline"
              selected={accessibility.extraTimePercent === percent}
              onPress={() =>
                void update({
                  ...settings,
                  accessibility: { ...accessibility, extraTimePercent: percent },
                })
              }
            />
          ))}
        </View>
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Capacity-aware hours/day plan (Progresso › meta)                    */
/* ------------------------------------------------------------------ */

export function CapacityPlanCard({
  modulesTotal,
  studyDays,
}: {
  modulesTotal: number;
  studyDays: number;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [settings, setSettings] = useState<Slice7Settings | null>(null);

  useEffect(() => {
    loadSlice7Settings()
      .then(setSettings)
      .catch(() => undefined);
  }, []);

  if (!settings || modulesTotal === 0) return null;
  const hours = settings.hoursPerDay;
  const plan = hours ? capacityPlan({ modulesTotal, studyDays, hoursPerDay: hours }) : null;

  return (
    <Card>
      <SectionHeader title={t("slice7.capacityTitle")} icon="clock-outline" />
      <View style={styles.actions}>
        <Text style={styles.body}>{t("slice7.capacityQuestion")}</Text>
        <View style={styles.rowActions}>
          {HOURS_PER_DAY_OPTIONS.map((option) => (
            <Chip
              key={option}
              label={hoursOptionLabel(option)}
              icon="clock-outline"
              selected={hours === option}
              onPress={() => {
                const next = { ...settings, hoursPerDay: option };
                setSettings(next);
                void saveSlice7Settings(next).catch((error) =>
                  logBestEffortFailure("slice7_settings_save_failed", error),
                );
              }}
            />
          ))}
        </View>
        {plan && hours ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {plan.fits
              ? t("slice7.capacityFits", {
                  modulesText: t("slice7.capacityModules", {
                    count: plan.modulesTotal,
                  }),
                  daysText: t("slice7.capacityDays", { count: plan.studyDays }),
                  minutes: plan.requiredMinutesPerDay,
                })
              : `${t("slice7.capacityRescope", {
                  hours: String(hours).replace(".", ","),
                  fit: plan.modulesFit,
                  modules: plan.modulesTotal,
                  deferred: plan.modulesDeferred,
                })} ${t("slice7.capacitySuggested", {
                  hours: String(plan.suggestedHoursPerDay).replace(".", ","),
                })}`}
          </Text>
        ) : null}
        <Text style={styles.caption}>{t("slice7.capacityNote")}</Text>
      </View>
    </Card>
  );
}
