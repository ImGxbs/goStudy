/**
 * Slice 9 big-bet surfaces (Praticar › Ferramentas): own-material
 * ingestion, civil-concursos official exams, worked-example fading,
 * offline packs, manipulatives, regionalization.
 *
 * Automation-first: picking material / tapping import is the input;
 * the app does the rest with no review or confirmation. Answers are
 * never previewed — counts only; hidden fading steps need an attempt
 * before reveal. 4 tabs preserved.
 */
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import {
  assessMaterialText,
  buildFadingLadder,
  checkFadingAttempt,
  compareFractions,
  CONCURSOS_INDEX,
  convertBrasiliaTime,
  describeFunction,
  extractPdfText,
  fadingEntryRung,
  fadingNextRung,
  fractionModel,
  isOfficialBancaUrl,
  materialTitle,
  parseOfflinePack,
  pickFadingConcept,
  sampleFunction,
  UF_REGISTRY,
  ufInfo,
  type ConcursosIndexEntry,
  type FunctionKind,
} from "../../bigbets/slice9-logic";
import {
  buildProfileOfflinePack,
  discoverOfficialPdfs,
  importOfflinePack,
  importOfficialExam,
  ingestMaterial,
  loadSlice9Data,
  saveSlice9Settings,
  transcribeMaterialPhoto,
  type Slice9Data,
} from "../../bigbets/slice9-service";
import { correctAnswerText } from "../../refinement/ai-tools-logic";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { deviceTimeZone } from "../../services/planning-logic";
import { isCancellation, useAbortOnUnmount } from "../../services/use-abort-on-unmount";
import { useUiStore } from "../../store/ui-store";
import { useTheme } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import {
  ChipRow,
  Notice,
  NoticeSlot,
  OriginChip,
  TextField,
  useLearningStyles,
} from "../learning/shared";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { InlineLoading } from "../skeleton";

function useSlice9Data() {
  const [data, setData] = useState<Slice9Data | null>(null);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const next = await loadSlice9Data().catch((error) => {
      logBestEffortFailure("slice9_data_load_failed", error);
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

/* ------------------------------------------------------------------ */
/* 1. Own-material ingestion                                           */
/* ------------------------------------------------------------------ */

export function MaterialSection({ onChanged }: { onChanged?: () => void }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const abort = useAbortOnUnmount();

  const runIngest = async (title: string, text: string, kind: "pdf" | "text" | "photo") => {
    if (!assessMaterialText(text).usable) {
      setError(t("slice9.materialTooShort"));
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const outcome = await ingestMaterial({
        title,
        text,
        subjectName: t("slice9.materialSubjectName"),
        sourceKind: kind,
        locale,
        signal: abort.start(),
      });
      const lines = [
        t("slice9.materialDone", {
          title: outcome.title,
          flashcards: outcome.flashcards,
          questions: outcome.questions,
        }),
        outcome.aiUsed ? t("slice9.materialAiUsed") : t("slice9.materialLocalOnly"),
      ];
      if (outcome.truncated) {
        lines.push(
          t("slice9.materialTruncated", {
            processed: outcome.processedChars,
            total: outcome.totalChars,
          }),
        );
      }
      setMessage(lines.join("\n"));
      setPasted("");
      onChanged?.();
    } catch (caught) {
      if (isCancellation(caught)) return;
      logBestEffortFailure("material_ingestion_failed", caught);
      setError(t("slice9.materialError"));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        type: ["application/pdf", "text/plain", "text/markdown", "text/*"],
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const isPdf =
        asset.mimeType === "application/pdf" || asset.name.toLowerCase().endsWith(".pdf");
      if (isPdf) {
        const bytes = await new File(asset.uri).bytes();
        const extraction = extractPdfText(bytes);
        if (!extraction.quality.usable) {
          setError(t("slice9.materialPdfUnreadable"));
          return;
        }
        await runIngest(materialTitle(extraction.text, asset.name), extraction.text, "pdf");
      } else {
        const text = await new File(asset.uri).text();
        await runIngest(materialTitle(text, asset.name), text, "text");
      }
    } catch (caught) {
      if (isCancellation(caught)) return;
      logBestEffortFailure("material_pick_failed", caught);
      setError(t("slice9.materialError"));
    }
  };

  const pickPhoto = async () => {
    setError(null);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.7,
        base64: true,
      };
      const result = permission.granted
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets[0]?.base64) return;
      setBusy(true);
      const transcription = await transcribeMaterialPhoto(
        `data:image/jpeg;base64,${result.assets[0].base64}`,
        locale,
        abort.start(),
      );
      setBusy(false);
      await runIngest(
        transcription.title || materialTitle(transcription.text),
        transcription.text,
        "photo",
      );
    } catch (caught) {
      setBusy(false);
      if (isCancellation(caught)) return;
      logBestEffortFailure("material_photo_failed", caught);
      setError(t("slice9.materialPhotoError"));
    }
  };

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice9.materialTitle")}
        icon="file-upload-outline"
        subtitle={t("slice9.materialSub")}
      />
      <Card>
        <View style={styles.actions}>
          <Text style={styles.caption}>{t("slice9.materialPrivacy")}</Text>
          <AppButton
            label={t("slice9.materialPickFile")}
            icon="file-pdf-box"
            variant="primary"
            busy={busy}
            disabled={busy}
            onPress={() => void pickFile()}
          />
          <AppButton
            label={t("slice9.materialPickPhoto")}
            icon="camera-outline"
            variant="tonal"
            disabled={busy}
            onPress={() => void pickPhoto()}
          />
          <TextField
            value={pasted}
            onChangeText={setPasted}
            label={t("slice9.materialPasteLabel")}
            placeholder={t("slice9.materialPastePlaceholder")}
            multiline
          />
          <AppButton
            label={t("slice9.materialPasteButton")}
            icon="creation"
            variant="tonal"
            disabled={busy || pasted.trim().length === 0}
            onPress={() => void runIngest(materialTitle(pasted), pasted, "text")}
          />
          {busy ? (
            <>
              <InlineLoading label={t("slice9.materialBusy")} />
              <AppButton
                label={t("slice9.cancel")}
                variant="ghost"
                onPress={() => abort.cancel()}
              />
            </>
          ) : null}
          <NoticeSlot reserved={false}>
            {message ? <Notice tone="success" icon="check-circle-outline" text={message} /> : null}
            {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
          </NoticeSlot>
        </View>
      </Card>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Civil concursos                                                  */
/* ------------------------------------------------------------------ */

export function ConcursosSection({ onChanged }: { onChanged?: () => void }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [entry, setEntry] = useState<ConcursosIndexEntry>(
    CONCURSOS_INDEX[0] as ConcursosIndexEntry,
  );
  const [pdfUrl, setPdfUrl] = useState("");
  const [gabaritoUrl, setGabaritoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discovered, setDiscovered] = useState<string[]>([]);
  const abort = useAbortOnUnmount();

  const discover = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await discoverOfficialPdfs(entry, abort.start());
      setDiscovered(result.links);
      if (result.links.length === 0) setMessage(t("slice9.concursosDiscoverNone"));
    } finally {
      setBusy(false);
    }
  };

  const importExam = async (url: string) => {
    if (!isOfficialBancaUrl(url) || (gabaritoUrl.trim() && !isOfficialBancaUrl(gabaritoUrl))) {
      setError(t("slice9.concursosOfficialOnly"));
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const outcome = await importOfficialExam({
        entry,
        pdfUrl: url,
        gabaritoUrl: gabaritoUrl.trim() || null,
        subjectName: t("slice9.concursosSubjectName"),
        signal: abort.start(),
      });
      if (!outcome.parse.gatePassed) {
        setError(
          t("slice9.concursosGateFailed", {
            questions: outcome.parse.questions.length,
            detected: outcome.parse.detected,
            coverage: Math.round(outcome.parse.answerCoverage * 100),
          }),
        );
      } else {
        setMessage(
          t("slice9.concursosDone", { saved: outcome.saved, duplicates: outcome.duplicates }),
        );
        onChanged?.();
      }
    } catch (caught) {
      if (isCancellation(caught)) return;
      logBestEffortFailure("concursos_import_failed", caught);
      setError(t("slice9.concursosError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice9.concursosTitle")}
        icon="bank-outline"
        subtitle={t("slice9.concursosSub")}
      />
      <Card>
        <View style={styles.actions}>
          <ChipRow
            options={CONCURSOS_INDEX.map((item) => ({ value: item.id, label: item.banca }))}
            selected={entry.id}
            onSelect={(id) => setEntry(CONCURSOS_INDEX.find((item) => item.id === id) ?? entry)}
          />
          <Text style={styles.body}>{entry.formatNote}</Text>
          <View style={styles.rowActions}>
            <Chip
              label={t("slice9.concursosOpenPortal", { banca: entry.banca })}
              icon="open-in-new"
              onPress={() => void Linking.openURL(entry.portalUrl)}
            />
          </View>
          <AppButton
            label={t("slice9.concursosDiscover")}
            icon="cloud-search-outline"
            variant="tonal"
            busy={busy}
            disabled={busy}
            onPress={() => void discover()}
          />
          {discovered.map((link) => (
            <AppButton
              key={link}
              label={link.split("/").pop() ?? link}
              icon="file-pdf-box"
              variant="secondary"
              disabled={busy}
              onPress={() => void importExam(link)}
            />
          ))}
          <TextField
            value={pdfUrl}
            onChangeText={setPdfUrl}
            label={t("slice9.concursosPdfLabel")}
            placeholder={t("slice9.concursosPdfPlaceholder")}
          />
          <TextField
            value={gabaritoUrl}
            onChangeText={setGabaritoUrl}
            label={t("slice9.concursosGabaritoLabel")}
            placeholder={t("slice9.concursosGabaritoPlaceholder")}
          />
          <AppButton
            label={t("slice9.concursosImport")}
            icon="download-outline"
            variant="primary"
            busy={busy}
            disabled={busy || pdfUrl.trim().length === 0}
            onPress={() => void importExam(pdfUrl.trim())}
          />
          {busy ? <Text style={styles.body}>{t("slice9.concursosBusy")}</Text> : null}
          <NoticeSlot reserved={false}>
            {message ? <Notice tone="success" icon="check-circle-outline" text={message} /> : null}
            {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
          </NoticeSlot>
        </View>
      </Card>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Worked-example fading                                            */
/* ------------------------------------------------------------------ */

export function ExamplesSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { data, loaded, reload } = useSlice9Data();
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [verdict, setVerdict] = useState<"correct" | "tryAgain" | null>(null);

  const concepts = useMemo(() => {
    if (!data) return [];
    const byTopic = new Map<string, { graded: number; wrong: number }>();
    const questionTopic = new Map(data.questions.map((q) => [q.id, q.topicId ?? q.subjectId]));
    for (const attemptRow of data.attempts) {
      if (attemptRow.isCorrect === null || attemptRow.context === "pretest") continue;
      const key = questionTopic.get(attemptRow.questionId);
      if (!key) continue;
      const entry = byTopic.get(key) ?? { graded: 0, wrong: 0 };
      entry.graded++;
      if (!attemptRow.isCorrect) entry.wrong++;
      byTopic.set(key, entry);
    }
    return [...byTopic.entries()].map(([key, stats]) => ({ key, ...stats }));
  }, [data]);

  const concept = pickFadingConcept(concepts);
  const candidates = useMemo(() => {
    if (!data) return [];
    const withExplanation = data.questions.filter(
      (question) => question.explanation && question.qualityFlaggedAt === null,
    );
    if (!concept) return withExplanation;
    const inConcept = withExplanation.filter(
      (question) => (question.topicId ?? question.subjectId) === concept.key,
    );
    const pool = inConcept.length > 0 ? inConcept : withExplanation;
    // Prefer already-attempted questions: a worked example must not
    // spoil an unattempted bank question for later practice.
    const attempted = new Set(data.attempts.map((attempt) => attempt.questionId));
    return [...pool].sort((a, b) => Number(attempted.has(b.id)) - Number(attempted.has(a.id)));
  }, [data, concept]);
  const question = candidates.length > 0 ? candidates[index % candidates.length] : null;

  if (!loaded) return null;
  if (!data || !question) {
    return (
      <View style={styles.sections}>
        <SectionHeader
          title={t("slice9.examplesTitle")}
          icon="stairs"
          subtitle={t("slice9.examplesSub")}
        />
        <Card>
          <Text style={styles.body}>{t("slice9.examplesEmpty")}</Text>
        </Card>
      </View>
    );
  }

  const conceptKey = question.topicId ?? question.subjectId;
  const conceptName =
    data.topics.find((topic) => topic.id === conceptKey)?.name ??
    data.subjects.find((subject) => subject.id === conceptKey)?.name ??
    "";
  const stats = concepts.find((entry) => entry.key === conceptKey);
  const storedRung = data.settings.ladderRungs[conceptKey];
  const rung =
    storedRung ??
    fadingEntryRung({
      graded: stats?.graded ?? 0,
      accuracy: stats && stats.graded > 0 ? 1 - stats.wrong / stats.graded : null,
    });
  const ladder = buildFadingLadder(
    {
      prompt: question.prompt,
      explanation: question.explanation,
      answerText: correctAnswerText(question, {
        trueLabel: t("practice.trueLabel"),
        falseLabel: t("practice.falseLabel"),
      }),
    },
    rung,
  );

  const finish = async (success: boolean) => {
    setVerdict(success ? "correct" : "tryAgain");
    setRevealed(true);
    const next = {
      ...data.settings,
      ladderRungs: { ...data.settings.ladderRungs, [conceptKey]: fadingNextRung(rung, success) },
    };
    await saveSlice9Settings(next).catch((error) =>
      logBestEffortFailure("slice9_ladder_save_failed", error),
    );
  };

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice9.examplesTitle")}
        icon="stairs"
        subtitle={t("slice9.examplesSub")}
      />
      <Card>
        <View style={styles.actions}>
          <View style={styles.rowActions}>
            <Chip label={t("slice9.examplesConcept", { concept: conceptName })} tone="primary" />
            <Chip label={t("slice9.examplesRung", { rung: rung + 1 })} />
          </View>
          <OriginChip question={question} />
          <RichText text={question.prompt} style={styles.prompt} />
          {ladder?.visibleSteps.map((step, stepIndex) => (
            <View key={stepIndex} style={styles.subCard}>
              <RichText text={step} style={styles.body} />
            </View>
          ))}
          {ladder && ladder.hiddenSteps.length > 0 && !revealed ? (
            <>
              <Text style={styles.caption}>{t("slice9.examplesHiddenStep")}</Text>
              <TextField
                value={attempt}
                onChangeText={setAttempt}
                label={t("slice9.examplesAttemptLabel")}
                placeholder={t("slice9.examplesAttemptPlaceholder")}
                multiline
              />
              <AppButton
                label={t("slice9.examplesCheck")}
                icon="check"
                variant="primary"
                disabled={attempt.trim().length === 0}
                onPress={() => void finish(checkFadingAttempt(attempt, ladder))}
              />
              <AppButton
                label={t("slice9.examplesReveal")}
                icon="eye-outline"
                variant="ghost"
                onPress={() => void finish(false)}
              />
            </>
          ) : null}
          {revealed && ladder
            ? ladder.hiddenSteps.map((step, stepIndex) => (
                <View key={1000 + stepIndex} style={styles.subCard}>
                  <RichText text={step} style={styles.body} />
                </View>
              ))
            : null}
          {verdict ? (
            <Notice
              tone={verdict === "correct" ? "success" : "warning"}
              icon={verdict === "correct" ? "check-circle-outline" : "refresh"}
              text={t(verdict === "correct" ? "slice9.examplesCorrect" : "slice9.examplesTryAgain")}
            />
          ) : null}
          {revealed || (ladder && ladder.hiddenSteps.length === 0) ? (
            <AppButton
              label={t("slice9.examplesNext")}
              icon="arrow-right"
              variant="tonal"
              onPress={() => {
                setIndex((value) => value + 1);
                setAttempt("");
                setRevealed(false);
                setVerdict(null);
                void reload();
              }}
            />
          ) : null}
        </View>
      </Card>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Offline packs                                                    */
/* ------------------------------------------------------------------ */

export function PacksSection({ onChanged }: { onChanged?: () => void }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const exportPack = async () => {
    setBusy(true);
    setError(null);
    try {
      const { pack } = await buildProfileOfflinePack(t("slice9.packsTitle"));
      const file = new File(Paths.cache, "gostudy-pacote-offline.json");
      if (file.exists) file.delete();
      file.create();
      await file.write(JSON.stringify(pack));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: "application/json" });
      }
      setMessage(
        t("slice9.packsDone", {
          notes: pack.notes.length,
          flashcards: pack.flashcards.length,
          questions: pack.questions.length,
        }),
      );
    } catch (caught) {
      logBestEffortFailure("offline_pack_export_failed", caught);
      setError(t("slice9.packsError"));
    } finally {
      setBusy(false);
    }
  };

  const importPack = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.[0]) return;
      const raw = await new File(result.assets[0].uri).text();
      const parsed = parseOfflinePack(raw);
      if (!parsed) {
        setError(t("slice9.packsInvalid"));
        return;
      }
      const outcome = await importOfflinePack(parsed, t("slice9.packsSubjectName"));
      setMessage(t("slice9.packsImported", { ...outcome, dropped: parsed.dropped }));
      onChanged?.();
    } catch (caught) {
      logBestEffortFailure("offline_pack_import_failed", caught);
      setError(t("slice9.packsError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice9.packsTitle")}
        icon="package-variant-closed"
        subtitle={t("slice9.packsSub")}
      />
      <Card>
        <View style={styles.actions}>
          <Text style={styles.caption}>{t("slice9.packsNote")}</Text>
          <AppButton
            label={t("slice9.packsExport")}
            icon="share-variant-outline"
            variant="primary"
            busy={busy}
            disabled={busy}
            onPress={() => void exportPack()}
          />
          <AppButton
            label={t("slice9.packsImport")}
            icon="download-outline"
            variant="tonal"
            disabled={busy}
            onPress={() => void importPack()}
          />
          <NoticeSlot reserved={false}>
            {message ? <Notice tone="success" icon="check-circle-outline" text={message} /> : null}
            {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
          </NoticeSlot>
        </View>
      </Card>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Manipulatives                                                    */
/* ------------------------------------------------------------------ */

function Stepper({
  label,
  value,
  onChange,
  step = 1,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min: number;
  max: number;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const minus = "−";
  const plus = "+";
  const valueLabel = `${label}: ${value}`;
  return (
    <View style={styles.rowActions}>
      <Chip
        label={minus}
        accessibilityLabel={t("slice9.manipDecrease", { name: label })}
        onPress={() => onChange(Math.max(min, Math.round((value - step) * 10) / 10))}
      />
      <Text style={styles.label} accessibilityLabel={valueLabel}>
        {valueLabel}
      </Text>
      <Chip
        label={plus}
        accessibilityLabel={t("slice9.manipIncrease", { name: label })}
        onPress={() => onChange(Math.min(max, Math.round((value + step) * 10) / 10))}
      />
    </View>
  );
}

export function ManipulativesSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const [mode, setMode] = useState<"graph" | "fractions">("graph");
  const [kind, setKind] = useState<FunctionKind>("quadratic");
  const [params, setParams] = useState({ a: 1, b: 0, c: -4 });
  const [fractionA, setFractionA] = useState({ numerator: 3, denominator: 4 });
  const [fractionB, setFractionB] = useState({ numerator: 2, denominator: 3 });

  const sampled = useMemo(() => sampleFunction(kind, params), [kind, params]);
  const description = describeFunction(kind, params);
  const modelA = fractionModel(fractionA.numerator, fractionA.denominator);
  const modelB = fractionModel(fractionB.numerator, fractionB.denominator);
  const comparison = compareFractions(fractionA, fractionB);
  const fractionALabel = `${t("slice9.manipFractionA")}: ${modelA.numerator}/${modelA.denominator}`;
  const fractionBLabel = `${t("slice9.manipFractionB")}: ${modelB.numerator}/${modelB.denominator}`;
  const tableRows = sampled.table.map((row) => ({
    x: row.x,
    label: `x = ${row.x} → y = ${row.y}`,
  }));

  const bar = (model: typeof modelA, label: string) => (
    <View
      accessible
      accessibilityLabel={label}
      style={{ flexDirection: "row", gap: 2, minHeight: 28 }}
    >
      {Array.from({ length: model.segments.total }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            borderRadius: 4,
            backgroundColor:
              i < model.segments.filled ? theme.colors.primary : theme.colors.surfaceVariant,
            borderWidth: 1,
            borderColor: theme.colors.outline,
          }}
        />
      ))}
    </View>
  );

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice9.manipTitle")}
        icon="chart-bell-curve-cumulative"
        subtitle={t("slice9.manipSub")}
      />
      <Card>
        <View style={styles.actions}>
          <ChipRow
            options={[
              { value: "graph", label: t("slice9.manipGraph") },
              { value: "fractions", label: t("slice9.manipFractions") },
            ]}
            selected={mode}
            onSelect={(value) => setMode(value as "graph" | "fractions")}
          />
          {mode === "graph" ? (
            <>
              <ChipRow
                options={[
                  { value: "linear", label: t("slice9.manipKindLinear") },
                  { value: "quadratic", label: t("slice9.manipKindQuadratic") },
                  { value: "sine", label: t("slice9.manipKindSine") },
                ]}
                selected={kind}
                onSelect={(value) => setKind(value as FunctionKind)}
              />
              {(["a", "b", "c"] as const).map((name) => (
                <Stepper
                  key={name}
                  label={t("slice9.manipParam", { name, value: params[name] })}
                  value={params[name]}
                  min={-5}
                  max={5}
                  step={0.5}
                  onChange={(value) => setParams((prev) => ({ ...prev, [name]: value }))}
                />
              ))}
              <View
                accessible
                accessibilityLabel={description}
                style={{
                  height: 220,
                  borderRadius: theme.shape.large,
                  backgroundColor: theme.colors.surfaceVariant,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: 0,
                    bottom: 0,
                    width: 1,
                    backgroundColor: theme.colors.outline,
                  }}
                />
                <View
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: `${(1 - (0 - sampled.yMin) / (sampled.yMax - sampled.yMin)) * 100}%`,
                    height: 1,
                    backgroundColor: theme.colors.outline,
                  }}
                />
                {sampled.points.map((point, i) => (
                  <View
                    key={i}
                    style={{
                      position: "absolute",
                      left: `${point.px * 100}%`,
                      top: `${point.py * 100}%`,
                      width: 6,
                      height: 6,
                      marginLeft: -3,
                      marginTop: -3,
                      borderRadius: 3,
                      backgroundColor: theme.colors.primary,
                    }}
                  />
                ))}
              </View>
              <Text style={styles.body}>{description}</Text>
              <Text style={styles.label}>{t("slice9.manipTable")}</Text>
              {tableRows.map((row) => (
                <Text key={row.x} style={styles.caption}>
                  {row.label}
                </Text>
              ))}
            </>
          ) : (
            <>
              <Text style={styles.label}>{fractionALabel}</Text>
              {bar(modelA, t("slice9.manipFractionA"))}
              <Stepper
                label={t("slice9.manipNumerator")}
                value={fractionA.numerator}
                min={0}
                max={24}
                onChange={(value) => setFractionA((prev) => ({ ...prev, numerator: value }))}
              />
              <Stepper
                label={t("slice9.manipDenominator")}
                value={fractionA.denominator}
                min={1}
                max={24}
                onChange={(value) => setFractionA((prev) => ({ ...prev, denominator: value }))}
              />
              <Text style={styles.body}>
                {t("slice9.manipEquivalent", {
                  simplified: `${modelA.simplified.numerator}/${modelA.simplified.denominator}`,
                  decimal: modelA.decimal,
                  percent: modelA.percent,
                })}
              </Text>
              <Text style={styles.label}>{fractionBLabel}</Text>
              {bar(modelB, t("slice9.manipFractionB"))}
              <Stepper
                label={t("slice9.manipNumerator")}
                value={fractionB.numerator}
                min={0}
                max={24}
                onChange={(value) => setFractionB((prev) => ({ ...prev, numerator: value }))}
              />
              <Stepper
                label={t("slice9.manipDenominator")}
                value={fractionB.denominator}
                min={1}
                max={24}
                onChange={(value) => setFractionB((prev) => ({ ...prev, denominator: value }))}
              />
              <Text style={styles.body}>
                {t("slice9.manipEquivalent", {
                  simplified: `${modelB.simplified.numerator}/${modelB.simplified.denominator}`,
                  decimal: modelB.decimal,
                  percent: modelB.percent,
                })}
              </Text>
              <Notice
                tone="primary"
                icon="scale-balance"
                text={t(
                  comparison < 0
                    ? "slice9.manipCompareLess"
                    : comparison > 0
                      ? "slice9.manipCompareGreater"
                      : "slice9.manipCompareEqual",
                )}
              />
            </>
          )}
        </View>
      </Card>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* 6. Regionalization                                                  */
/* ------------------------------------------------------------------ */

export function RegionSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const { data, loaded, setData } = useSlice9Data();
  const [dateKey, setDateKey] = useState("");
  const [time, setTime] = useState("13:00");
  const [result, setResult] = useState<string | null>(null);
  const datePlaceholder = "2026-11-08";
  const timePlaceholder = "13:00";
  const [error, setError] = useState<string | null>(null);

  if (!loaded || !data) return null;
  const info = ufInfo(data.settings.uf);
  const targetTz = info?.timeZone ?? deviceTimeZone();

  const chooseUf = async (uf: string) => {
    const next = { ...data.settings, uf };
    setData({ ...data, settings: next });
    await saveSlice9Settings(next).catch((caught) =>
      logBestEffortFailure("slice9_uf_save_failed", caught),
    );
  };

  const convert = () => {
    const conversion = convertBrasiliaTime(dateKey.trim(), time.trim(), targetTz);
    if (!conversion) {
      setError(t("slice9.regionInvalidTime"));
      setResult(null);
      return;
    }
    setError(null);
    const lines = [
      t("slice9.regionResult", {
        brasilia: conversion.brasiliaTime,
        target: conversion.targetTime,
        tz: targetTz,
      }),
    ];
    if (conversion.offsetMinutes === 0) lines.push(t("slice9.regionSameTime"));
    else if (conversion.offsetMinutes < 0)
      lines.push(t("slice9.regionEarlier", { hours: Math.abs(conversion.offsetMinutes) / 60 }));
    else lines.push(t("slice9.regionLater", { hours: conversion.offsetMinutes / 60 }));
    setResult(lines.join("\n"));
  };

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("slice9.regionTitle")}
        icon="map-marker-outline"
        subtitle={t("slice9.regionSub")}
      />
      <Card>
        <View style={styles.actions}>
          <ChipRow
            label={t("slice9.regionPickUf")}
            options={UF_REGISTRY.map((entry) => ({ value: entry.uf, label: entry.uf }))}
            selected={data.settings.uf}
            onSelect={(uf) => void chooseUf(uf)}
          />
          {info ? (
            <>
              <Text style={styles.label}>
                {t("slice9.regionVestibulares", { uf: `${info.name} (${info.uf})` })}
              </Text>
              {info.vestibulares.map((vestibular) => (
                <View key={vestibular.name} style={styles.subCard}>
                  <Text style={styles.label}>{vestibular.name}</Text>
                  <Text style={styles.body}>{vestibular.note}</Text>
                  <Chip
                    label={t(
                      vestibular.verified ? "slice9.regionVerified" : "slice9.regionReference",
                    )}
                    tone={vestibular.verified ? "success" : "neutral"}
                  />
                </View>
              ))}
            </>
          ) : null}
          <Text style={styles.label}>{t("slice9.regionTimeTitle")}</Text>
          <TextField
            value={dateKey}
            onChangeText={setDateKey}
            label={t("slice9.regionDateLabel")}
            placeholder={datePlaceholder}
          />
          <TextField
            value={time}
            onChangeText={setTime}
            label={t("slice9.regionBrasiliaTimeLabel")}
            placeholder={timePlaceholder}
          />
          <AppButton
            label={t("slice9.regionConvert")}
            icon="clock-outline"
            variant="primary"
            onPress={convert}
          />
          <NoticeSlot reserved={false} emphasis="caption">
            {result ? (
              <Notice tone="primary" icon="clock-check-outline" text={result} origin="action" />
            ) : null}
            {error ? <Notice tone="error" icon="alert-circle-outline" text={error} /> : null}
          </NoticeSlot>
        </View>
      </Card>
    </View>
  );
}
