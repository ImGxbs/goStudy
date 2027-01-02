/**
 * Anki e cloze C · Cofre dos cartões (Gabriel chose sketch C,
 * pure, 2026-12-29), replacing the 0.1 stack (triplicated
 * title, neutral cards, subject chips + open cloze form as the
 * door, four format buttons, no real data, dead ends):
 *  1. State first: one vivid hero with the real vault (total ·
 *     due · cloze, offline on this device), Revisar vencidos +
 *     Exportar tudo.
 *  2. Maiores baralhos by subject — a tap lands straight in
 *     Flashcards scoped to that subject (reviewing the due
 *     ones when there are due ones). The vault guards and
 *     moves cards; reviewing stays in Flashcards, said out
 *     loud in the bridge header so this never becomes a second
 *     library (the sketch's known hub risk).
 *  3. Tonal 2x2 bridge: Importar do Anki / Exportar / Nova
 *     lacuna / Sem duplicar, each opening a GlassSheet. The
 *     format choice lives inside the import sheet (C pure: no
 *     unified "one button detects everything" routing from A,
 *     no ready-made cloze suggestion from B — declared
 *     deviations from two sketch microcopy lines). The app
 *     pre-picks the subject for .txt/.csv and cloze (biggest
 *     deck); the sheet says the .apkg ignores that pick and
 *     maps decks itself.
 *  4. Every outcome is a result sheet with a next step
 *     (Revisar agora / Ver nos Flashcards / retry / other
 *     format) — import and cloze no longer end in a sentence.
 *     First use is the sketch's three ways to fill the vault;
 *     loading is a skeleton; load failure retries; no
 *     subjects explains itself with an action.
 *  5. Fixed bar above the island (focus-owned, pathname
 *     /practice): due waiting + Revisar, or in-day/first-use
 *     + Importar. Island untouched; glass only on the bar and
 *     sheets; content tonal/opaque, theme tokens only.
 *
 * Engine untouched: .apkg/.txt/.csv import/export, dedupe,
 * exact counts, guards and native cloze are the existing
 * src/anki + slice7 paths, offline/keyless. Cloze term and
 * card backs never render before the attempt — the creation
 * preview is the blanked front.
 */
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { nowIso } from "@study-platform/core";
import type { AreaTokens } from "@study-platform/theme";

import { AnkiError } from "../../anki/anki-logic";
import { importApkgFromUri, shareApkgExport } from "../../anki/anki-service";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
import { usePressMotion } from "../../motion";
import { exportAnkiText, makeClozeFront, parseAnkiText } from "../../product/slice7-logic";
import { importAnkiCards, loadSlice7Data, type Slice7Data } from "../../product/slice7-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { createFlashcard } from "../../services/learning-service";
import type { QuestionChrome } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { EmptyState } from "../empty-state";
import { GlassSheet } from "../glass-sheet";
import { HeroCard } from "../hero-card";
import { CardRow } from "../hub";
import { Icon, type IconName } from "../icon";
import { ChipRow, Notice, TextField } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { HubSkeleton } from "../skeleton";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  clozeDraft,
  vaultDefaultSubjectId,
  vaultDueInScope,
  vaultScreenKind,
  vaultSummary,
  VAULT_DECK_LIMIT,
  type VaultDeck,
} from "./card-vault-logic";

export interface CardVaultSectionProps {
  onChanged?: () => void;
  /** Straight into Flashcards: scoped subject (null = all) and
   * whether to start the due review on landing. */
  onOpenFlashcards: (subjectId: string | null, startReview: boolean) => void;
  /** Ver matérias / Assistir às aulas: the subject catalog. */
  onOpenSubjects: () => void;
}

const HERO_TEST_ID = "card-vault-hero";
const LOADING_TEST_ID = "card-vault-loading";
const deckTestId = (subjectId: string) => `card-vault-deck-${subjectId}`;
const TILE_TEST_IDS = {
  import: "card-vault-tile-import",
  export: "card-vault-tile-export",
  cloze: "card-vault-tile-cloze",
  dedupe: "card-vault-tile-dedupe",
  offline: "card-vault-tile-offline",
  noGuilt: "card-vault-tile-no-guilt",
} as const;

const SHEET_TEST_IDS = {
  importApkg: "card-vault-import-apkg",
  importTxt: "card-vault-import-txt",
  exportApkg: "card-vault-export-apkg",
  exportTxt: "card-vault-export-txt",
  clozeSentence: "card-vault-cloze-sentence",
  clozeTerm: "card-vault-cloze-term",
  clozeCreate: "card-vault-cloze-create",
  dedupeImport: "card-vault-dedupe-import",
  resultPrimary: "card-vault-result-primary",
  resultSecondary: "card-vault-result-secondary",
  wayImport: "card-vault-way-import",
  wayCloze: "card-vault-way-cloze",
  wayLessons: "card-vault-way-lessons",
  deckMore: "card-vault-deck-more",
} as const;
const BUSY = {
  apkgImport: "apkgImport",
  txtImport: "txtImport",
  apkgExport: "apkgExport",
  txtExport: "txtExport",
  cloze: "cloze",
} as const;
const NO_GUILT_ICON: IconName = "heart-outline";

type SheetKind = "import" | "export" | "cloze" | "dedupe" | "result";
type BusyKind = "apkgImport" | "txtImport" | "apkgExport" | "txtExport" | "cloze";

interface VaultResult {
  title: string;
  body: string;
  primaryLabel: string;
  primaryAction: () => void;
  secondaryLabel?: string;
  secondaryAction?: () => void;
}

async function shareTextFile(name: string, content: string): Promise<boolean> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(file.uri, { mimeType: "text/plain" });
  return true;
}

/** Tonal bridge tile (pressable) / info tile (static). */
function VaultTile({
  area,
  icon,
  title,
  meta,
  testID,
  onPress,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  meta: string;
  testID: string;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "selection" });
  const content = (
    <>
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: theme.shape.tile,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: area.container,
        }}
      >
        <Icon name={icon} size={20} color={area.onContainer} />
      </View>
      <View style={{ gap: 2, minWidth: 0 }}>
        <Text
          numberOfLines={2}
          style={{
            color: theme.colors.onSurface,
            fontSize: typography.label + 2,
            lineHeight: (typography.label + 2) * 1.2,
            fontWeight: "800",
          }}
        >
          {title}
        </Text>
        <Text
          numberOfLines={2}
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.caption + 1,
            lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
            fontWeight: "500",
          }}
        >
          {meta}
        </Text>
      </View>
    </>
  );
  const style = {
    flex: 1,
    minHeight: 104,
    padding: 14,
    justifyContent: "space-between" as const,
    gap: theme.spacing.sm,
    borderRadius: theme.shape.card,
    borderCurve: theme.effects.cornerCurve,
    borderWidth: theme.effects.cardBorderWidth,
    borderColor: theme.effects.translucent ? theme.colors.glassBorder : theme.colors.outlineVariant,
    backgroundColor: theme.colors.surfaceContainerLow,
    overflow: "hidden" as const,
  };
  if (!onPress) {
    return (
      <View testID={testID} accessible accessibilityLabel={[title, meta].join(". ")} style={style}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, meta].join(". ")}
      style={style}
    >
      {/* Press feedback actually renders (was handlers-only:
          dead press in every theme, Minimalist included). */}
      <Animated.View
        style={[press.style, { flex: 1, justifyContent: "space-between", gap: theme.spacing.sm }]}
      >
        {content}
      </Animated.View>
    </Pressable>
  );
}

/** Deck / way-in row: tonal, icon tile, chevron, ≥64dp. */
function VaultRow({
  area,
  icon,
  title,
  meta,
  testID,
  accessibilityLabel,
  onPress,
}: {
  area: AreaTokens;
  icon: IconName;
  title: string;
  meta: string;
  testID: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "selection" });
  return (
    <Pressable
      testID={testID}
      {...press.handlers}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={{
        minHeight: 64,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        borderRadius: theme.shape.card,
        borderCurve: theme.effects.cornerCurve,
        borderWidth: theme.effects.cardBorderWidth,
        borderColor: theme.effects.translucent
          ? theme.colors.glassBorder
          : theme.colors.outlineVariant,
        backgroundColor: theme.colors.surfaceContainerLow,
        overflow: "hidden",
      }}
    >
      <Animated.View
        style={[
          press.style,
          {
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.md,
          },
        ]}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: theme.shape.tile,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: area.container,
          }}
        >
          <Icon name={icon} size={22} color={area.onContainer} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.label + 2,
              fontWeight: "800",
            }}
          >
            {title}
          </Text>
          <Text
            numberOfLines={2}
            style={{
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.caption + 1,
              fontWeight: "500",
            }}
          >
            {meta}
          </Text>
        </View>
        <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
      </Animated.View>
    </Pressable>
  );
}

export function CardVaultSection(props: CardVaultSectionProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [data, setData] = useState<Slice7Data | null>(null);
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [result, setResult] = useState<VaultResult | null>(null);
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const [pickedSubjectId, setPickedSubjectId] = useState<string | null>(null);
  const [sentence, setSentence] = useState("");
  const [term, setTerm] = useState("");

  const reload = useCallback(async (): Promise<Slice7Data | null> => {
    try {
      const next = await loadSlice7Data();
      if (!next) {
        setPhase("error");
        return null;
      }
      setData(next);
      setPhase("ready");
      return next;
    } catch (error) {
      logBestEffortFailure("card_vault_load_failed", error);
      setPhase("error");
      return null;
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const summary = useMemo(
    () => (data ? vaultSummary(data.flashcards, data.subjects, nowIso()) : null),
    [data],
  );
  const kind = summary ? vaultScreenKind(summary.total) : "firstTime";
  const subjects = data?.subjects ?? [];
  const defaultSubjectId = summary ? vaultDefaultSubjectId(summary, subjects) : null;
  const effectiveSubjectId =
    pickedSubjectId && subjects.some((subject) => subject.id === pickedSubjectId)
      ? pickedSubjectId
      : defaultSubjectId;
  const effectiveSubject = subjects.find((subject) => subject.id === effectiveSubjectId) ?? null;
  const draft = clozeDraft(sentence, term);

  const openFlashcardsRef = useRef(props.onOpenFlashcards);
  openFlashcardsRef.current = props.onOpenFlashcards;
  const openSubjectsRef = useRef(props.onOpenSubjects);
  openSubjectsRef.current = props.onOpenSubjects;
  const onChangedRef = useRef(props.onChanged);
  onChangedRef.current = props.onChanged;

  const showResult = useCallback((next: VaultResult) => {
    setResult(next);
    setSheet("result");
  }, []);

  /** Result next step after cards land: review now when the
   * scope actually has due cards, else land on the deck. */
  const landedResult = useCallback(
    (title: string, body: string, next: Slice7Data | null, subjectId: string | null) => {
      const due =
        next && subjectId !== undefined ? vaultDueInScope(next.flashcards, subjectId, nowIso()) : 0;
      showResult({
        title,
        body,
        primaryLabel:
          due > 0 ? t("ankiVaultUi.resultReviewNow") : t("ankiVaultUi.resultViewFlashcards"),
        primaryAction: () => {
          setSheet(null);
          openFlashcardsRef.current(subjectId, due > 0);
        },
        secondaryLabel: t("ankiVaultUi.resultClose"),
        secondaryAction: () => setSheet(null),
      });
    },
    [showResult, t],
  );

  const apkgErrorMessage = useCallback(
    (error: unknown): string => {
      if (error instanceof AnkiError) {
        if (error.code === "not_apkg") return t("slice7.ankiApkgErrorNotApkg");
        if (error.code === "too_large") return t("slice7.ankiApkgErrorTooLarge");
        if (error.code === "unsupported_schema") return t("slice7.ankiApkgErrorUnsupported");
        if (error.code === "empty_export") return t("slice7.ankiEmpty");
        return t("slice7.ankiApkgErrorCorrupt");
      }
      return t("profiles.errorGeneric");
    },
    [t],
  );

  const importFailed = useCallback(
    (body: string) => {
      showResult({
        title: t("ankiVaultUi.importTitle"),
        body,
        primaryLabel: t("ankiVaultUi.retryImport"),
        primaryAction: () => setSheet("import"),
        secondaryLabel: t("ankiVaultUi.resultClose"),
        secondaryAction: () => setSheet(null),
      });
    },
    [showResult, t],
  );

  // One-tap .apkg import (engine untouched): decks map to
  // subjects/topics by themselves, counts stay exact.
  const importApkg = async () => {
    setBusy("apkgImport");
    try {
      const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.[0]) return;
      const outcome = await importApkgFromUri(
        picked.assets[0].uri,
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
      const next = await reload();
      onChangedRef.current?.();
      landedResult(t("ankiVaultUi.resultImportTitle"), parts.join(", ") + ".", next, null);
    } catch (error) {
      logBestEffortFailure("anki_apkg_import_failed", error);
      importFailed(apkgErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const importText = async () => {
    if (!effectiveSubjectId) return;
    setBusy("txtImport");
    try {
      const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.[0]) return;
      const raw = await new File(picked.assets[0].uri).text();
      const parsed = parseAnkiText(raw);
      const outcome = await importAnkiCards({
        cards: parsed.cards,
        subjectId: effectiveSubjectId,
      });
      const body =
        [
          t("slice7.ankiImportedCards", { count: outcome.imported }),
          t("slice7.ankiImportedDuplicates", { count: outcome.duplicates }),
          t("slice7.ankiImportedSkipped", { count: parsed.skipped }),
        ].join(", ") + ".";
      const next = await reload();
      onChangedRef.current?.();
      landedResult(t("ankiVaultUi.resultImportTitle"), body, next, effectiveSubjectId);
    } catch (error) {
      logBestEffortFailure("anki_import_failed", error);
      importFailed(t("profiles.errorGeneric"));
    } finally {
      setBusy(null);
    }
  };

  const exportFailed = useCallback(
    (body: string) => {
      showResult({
        title: t("ankiVaultUi.exportTitle"),
        body,
        primaryLabel: t("ankiVaultUi.tryOtherFormat"),
        primaryAction: () => setSheet("export"),
        secondaryLabel: t("ankiVaultUi.resultClose"),
        secondaryAction: () => setSheet(null),
      });
    },
    [showResult, t],
  );

  const exportApkg = async () => {
    setBusy("apkgExport");
    try {
      const outcome = await shareApkgExport();
      if (!outcome.shared) {
        exportFailed(t("ankiVaultUi.shareUnavailable"));
        return;
      }
      showResult({
        title: t("ankiVaultUi.resultExportTitle"),
        body: t("slice7.ankiApkgExported", { count: outcome.cards }) + ".",
        primaryLabel:
          summary && summary.due > 0
            ? t("ankiVaultUi.resultReviewNow")
            : t("ankiVaultUi.resultViewFlashcards"),
        primaryAction: () => {
          setSheet(null);
          openFlashcardsRef.current(null, Boolean(summary && summary.due > 0));
        },
        secondaryLabel: t("ankiVaultUi.resultClose"),
        secondaryAction: () => setSheet(null),
      });
    } catch (error) {
      logBestEffortFailure("anki_apkg_export_failed", error);
      exportFailed(apkgErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const exportText = async () => {
    if (!data || data.flashcards.length === 0) {
      exportFailed(t("slice7.ankiEmpty"));
      return;
    }
    setBusy("txtExport");
    try {
      const shared = await shareTextFile("gostudy-anki.txt", exportAnkiText(data.flashcards)).catch(
        () => false,
      );
      if (!shared) {
        exportFailed(t("ankiVaultUi.shareUnavailable"));
        return;
      }
      showResult({
        title: t("ankiVaultUi.resultExportTitle"),
        body: t("ankiVaultUi.resultExportTxt", { count: data.flashcards.length }),
        primaryLabel:
          summary && summary.due > 0
            ? t("ankiVaultUi.resultReviewNow")
            : t("ankiVaultUi.resultViewFlashcards"),
        primaryAction: () => {
          setSheet(null);
          openFlashcardsRef.current(null, Boolean(summary && summary.due > 0));
        },
        secondaryLabel: t("ankiVaultUi.resultClose"),
        secondaryAction: () => setSheet(null),
      });
    } finally {
      setBusy(null);
    }
  };

  const createCloze = async () => {
    if (!effectiveSubjectId || !effectiveSubject) return;
    const front = makeClozeFront(sentence, term);
    if (!front) return;
    setBusy("cloze");
    try {
      await createFlashcard({
        subjectId: effectiveSubjectId,
        topicId: null,
        front,
        back: term.trim(),
      });
      setSentence("");
      setTerm("");
      const next = await reload();
      onChangedRef.current?.();
      landedResult(
        t("ankiVaultUi.resultClozeTitle"),
        t("ankiVaultUi.resultClozeBody", { subject: effectiveSubject.name }),
        next,
        effectiveSubjectId,
      );
    } catch (error) {
      logBestEffortFailure("cloze_create_failed", error);
      showResult({
        title: t("ankiVaultUi.clozeTitle"),
        body: t("profiles.errorGeneric"),
        primaryLabel: t("practice.modes.retry"),
        primaryAction: () => setSheet("cloze"),
        secondaryLabel: t("ankiVaultUi.resultClose"),
        secondaryAction: () => setSheet(null),
      });
    } finally {
      setBusy(null);
    }
  };

  /* Fixed bar above the island (focus-owned, /practice) ------ */
  // Chrome contract: `label` is the accessibility label (full
  // sentence), `actionLabel` is the visible pill text (short).
  // Swapping them put "Revisar 17 cartões vencidos nos
  // Flashcards" inside the pill, wrapping to two lines and
  // squeezing the summary out of the bar (device screenshot).
  const chrome = useMemo<QuestionChrome | null>(() => {
    if (phase !== "ready" || !summary) return null;
    if (kind === "firstTime") {
      return {
        pathname: "/practice",
        hideHeader: false,
        footer: {
          label: t("ankiVaultUi.firstImport"),
          actionLabel: t("ankiVaultUi.barImport"),
          actionIcon: "import",
          summaryTitle: t("ankiVaultUi.firstBarTitle"),
          summarySubtitle: t("ankiVaultUi.firstBarSubtitle"),
          busy: false,
          disabled: false,
          testID: "card-vault-bar-import",
          onPress: () => setSheet("import"),
        },
      };
    }
    if (summary.due > 0) {
      return {
        pathname: "/practice",
        hideHeader: false,
        footer: {
          label: t("ankiVaultUi.reviewDueLabel", { count: summary.due }),
          actionLabel: t("ankiVaultUi.barReview"),
          actionIcon: "play",
          summaryTitle: t("ankiVaultUi.barDueTitle", { count: summary.due }),
          summarySubtitle: t("ankiVaultUi.barDueSubtitle"),
          busy: false,
          disabled: false,
          testID: "card-vault-bar-review",
          onPress: () => openFlashcardsRef.current(null, true),
        },
      };
    }
    return {
      pathname: "/practice",
      hideHeader: false,
      footer: {
        label: t("ankiVaultUi.firstImport"),
        actionLabel: t("ankiVaultUi.barImport"),
        actionIcon: "import",
        summaryTitle: t("ankiVaultUi.barInDayTitle", { count: summary.total }),
        summarySubtitle: t("ankiVaultUi.barInDaySubtitle"),
        busy: false,
        disabled: false,
        testID: "card-vault-bar-import",
        onPress: () => setSheet("import"),
      },
    };
  }, [phase, summary, kind, t]);
  useOwnedQuestionChrome(chrome);

  /* Sheets --------------------------------------------------- */
  const subjectChips = (label: string) =>
    subjects.length > 0 ? (
      <ChipRow
        label={label}
        options={subjects.map((subject) => ({
          value: subject.id,
          label: subject.name,
          icon: profileSubjectIcon(subject),
        }))}
        selected={effectiveSubjectId ?? ""}
        onSelect={setPickedSubjectId}
      />
    ) : (
      <>
        <Notice
          tone="primary"
          icon="information-outline"
          text={t("ankiVaultUi.importNoSubjects")}
        />
        <AppButton
          label={t("ankiVaultUi.firstSubjects")}
          icon="book-open-outline"
          variant="tonal"
          onPress={() => {
            setSheet(null);
            openSubjectsRef.current();
          }}
        />
      </>
    );

  const sheetTitle = (title: string, body?: string) => (
    <View style={{ gap: theme.spacing.xs }}>
      <Text
        accessibilityRole="header"
        style={{
          color: theme.colors.onSurface,
          fontSize: typography.heading,
          fontWeight: "800",
        }}
      >
        {title}
      </Text>
      {body ? (
        <Text
          style={{
            color: theme.colors.onSurfaceMuted,
            fontSize: typography.body,
            lineHeight: typography.body * typography.lineHeightMultiplier,
          }}
        >
          {body}
        </Text>
      ) : null}
    </View>
  );

  const importSheet = (
    <>
      {sheetTitle(t("ankiVaultUi.importTitle"), t("ankiVaultUi.importBody"))}
      <AppButton
        testID={SHEET_TEST_IDS.importApkg}
        label={busy === BUSY.apkgImport ? t("slice7.ankiApkgWorking") : t("slice7.ankiApkgImport")}
        icon="import"
        variant="primary"
        glass="prominent"
        busy={busy === BUSY.apkgImport}
        disabled={busy !== null && busy !== BUSY.apkgImport}
        onPress={() => void importApkg()}
      />
      {subjectChips(t("ankiVaultUi.importSubjectLabel"))}
      <AppButton
        testID={SHEET_TEST_IDS.importTxt}
        label={busy === BUSY.txtImport ? t("slice7.ankiApkgWorking") : t("slice7.ankiImport")}
        icon="import"
        variant="tonal"
        busy={busy === BUSY.txtImport}
        disabled={!effectiveSubjectId || (busy !== null && busy !== BUSY.txtImport)}
        onPress={() => void importText()}
      />
      <Text
        style={{
          color: theme.colors.onSurfaceMuted,
          fontSize: typography.caption + 1,
          lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
        }}
      >
        {t("slice7.ankiImportNote")}
      </Text>
    </>
  );

  const exportSheet = (
    <>
      {sheetTitle(
        t("ankiVaultUi.exportTitle"),
        summary ? t("ankiVaultUi.exportBody", { count: summary.total }) : undefined,
      )}
      <AppButton
        testID={SHEET_TEST_IDS.exportApkg}
        label={busy === BUSY.apkgExport ? t("slice7.ankiApkgWorking") : t("slice7.ankiApkgExport")}
        icon="export"
        variant="primary"
        glass="prominent"
        busy={busy === BUSY.apkgExport}
        disabled={busy !== null && busy !== BUSY.apkgExport}
        onPress={() => void exportApkg()}
      />
      <AppButton
        testID={SHEET_TEST_IDS.exportTxt}
        label={t("slice7.ankiExport")}
        icon="export"
        variant="tonal"
        busy={busy === BUSY.txtExport}
        disabled={busy !== null && busy !== BUSY.txtExport}
        onPress={() => void exportText()}
      />
    </>
  );

  const clozeSheet = (
    <>
      {sheetTitle(t("ankiVaultUi.clozeTitle"), t("ankiVaultUi.clozeBody"))}
      {subjectChips(t("ankiVaultUi.clozeSubjectLabel"))}
      <TextField
        testID={SHEET_TEST_IDS.clozeSentence}
        value={sentence}
        onChangeText={setSentence}
        label={t("slice7.clozeSentence")}
        placeholder={t("slice7.clozeSentence")}
        multiline
      />
      <TextField
        testID={SHEET_TEST_IDS.clozeTerm}
        value={term}
        onChangeText={setTerm}
        label={t("slice7.clozeTerm")}
        placeholder={t("slice7.clozeTerm")}
        {...(draft.termMissing ? { error: t("slice7.clozeInvalid") } : {})}
      />
      {draft.preview ? (
        <View
          accessible
          accessibilityLabel={[t("ankiVaultUi.clozePreviewLabel"), draft.preview].join(". ")}
          style={{
            gap: theme.spacing.xs,
            padding: theme.spacing.md,
            borderRadius: theme.shape.card,
            borderCurve: theme.effects.cornerCurve,
            borderWidth: theme.effects.cardBorderWidth,
            borderColor: theme.colors.outlineVariant,
            backgroundColor: theme.colors.surfaceContainerLow,
          }}
        >
          <Text
            style={{
              color: theme.colors.onSurfaceMuted,
              fontSize: typography.caption + 1,
              fontWeight: "700",
            }}
          >
            {t("ankiVaultUi.clozePreviewLabel")}
          </Text>
          <Text
            style={{
              color: theme.colors.onSurface,
              fontSize: typography.body,
              lineHeight: typography.body * typography.readingLineHeightMultiplier,
              fontWeight: "600",
            }}
          >
            {draft.preview}
          </Text>
        </View>
      ) : null}
      <AppButton
        testID={SHEET_TEST_IDS.clozeCreate}
        label={t("slice7.clozeCreate")}
        icon="plus"
        variant="primary"
        glass="prominent"
        busy={busy === BUSY.cloze}
        disabled={!effectiveSubjectId || !draft.ready || (busy !== null && busy !== BUSY.cloze)}
        onPress={() => void createCloze()}
      />
    </>
  );

  const dedupeSheet = (
    <>
      {sheetTitle(t("ankiVaultUi.dedupeTitle"), t("ankiVaultUi.dedupeBody"))}
      <Notice tone="primary" icon="information-outline" text={t("slice7.ankiApkgNote")} />
      <AppButton
        testID={SHEET_TEST_IDS.dedupeImport}
        label={t("ankiVaultUi.firstImport")}
        icon="import"
        variant="primary"
        glass="prominent"
        onPress={() => setSheet("import")}
      />
    </>
  );

  const resultSheet = result ? (
    <>
      {sheetTitle(result.title, result.body)}
      <AppButton
        testID={SHEET_TEST_IDS.resultPrimary}
        label={result.primaryLabel}
        icon="play"
        variant="primary"
        glass="prominent"
        onPress={result.primaryAction}
      />
      {result.secondaryLabel && result.secondaryAction ? (
        <AppButton
          testID={SHEET_TEST_IDS.resultSecondary}
          label={result.secondaryLabel}
          variant="ghost"
          onPress={result.secondaryAction}
        />
      ) : null}
    </>
  ) : null;

  const sheets = (
    <GlassSheet visible={sheet !== null} onClose={() => setSheet(null)} closeLabel={t("ui.close")}>
      <ScrollView
        contentContainerStyle={{ gap: theme.spacing.md, padding: theme.spacing.lg }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {sheet === "import"
          ? importSheet
          : sheet === "export"
            ? exportSheet
            : sheet === "cloze"
              ? clozeSheet
              : sheet === "dedupe"
                ? dedupeSheet
                : resultSheet}
      </ScrollView>
    </GlassSheet>
  );

  /* Faces ---------------------------------------------------- */
  if (phase === "loading") {
    return (
      <View testID={LOADING_TEST_ID} accessibilityLabel={t("ankiVaultUi.loading")}>
        <HubSkeleton />
      </View>
    );
  }

  if (phase === "error" || !summary || !data) {
    return (
      <EmptyState
        icon="alert-circle-outline"
        title={t("ankiVaultUi.errorTitle")}
        body={t("ankiVaultUi.errorBody")}
        actionLabel={t("practice.modes.retry")}
        actionIcon="refresh"
        onAction={() => {
          setPhase("loading");
          void reload();
        }}
      />
    );
  }

  if (kind === "firstTime") {
    return (
      <View style={{ gap: 22 }}>
        <HeroCard
          testID={HERO_TEST_ID}
          area={theme.areas.practice}
          icon="lock-outline"
          badgeRow
          badgeLabel={t("ankiVaultUi.firstBadge")}
          title={t("ankiVaultUi.firstTitle")}
          subtitle={t("ankiVaultUi.firstSubtitle")}
          ctaLabel={t("ankiVaultUi.firstImport")}
          secondaryCtaLabel={t("ankiVaultUi.firstSubjects")}
          onSecondaryPress={() => openSubjectsRef.current()}
          onPress={() => setSheet("import")}
          accessibilityLabel={[t("ankiVaultUi.firstTitle"), t("ankiVaultUi.firstImport")].join(
            ". ",
          )}
        />
        <View style={{ gap: 13 }}>
          <SectionHeader title={t("ankiVaultUi.firstWaysTitle")} icon="lock-outline" />
          <VaultRow
            area={theme.areas.ai}
            icon="import"
            title={t("ankiVaultUi.tileImport")}
            meta={t("ankiVaultUi.wayImportMeta")}
            testID={SHEET_TEST_IDS.wayImport}
            accessibilityLabel={[t("ankiVaultUi.tileImport"), t("ankiVaultUi.wayImportMeta")].join(
              ". ",
            )}
            onPress={() => setSheet("import")}
          />
          <VaultRow
            area={theme.areas.study}
            icon="form-textbox"
            title={t("ankiVaultUi.wayCloze")}
            meta={t("ankiVaultUi.wayClozeMeta")}
            testID={SHEET_TEST_IDS.wayCloze}
            accessibilityLabel={[t("ankiVaultUi.wayCloze"), t("ankiVaultUi.wayClozeMeta")].join(
              ". ",
            )}
            onPress={() => setSheet("cloze")}
          />
          <VaultRow
            area={theme.areas.planning}
            icon="play-circle-outline"
            title={t("ankiVaultUi.wayLessons")}
            meta={t("ankiVaultUi.wayLessonsMeta")}
            testID={SHEET_TEST_IDS.wayLessons}
            accessibilityLabel={[t("ankiVaultUi.wayLessons"), t("ankiVaultUi.wayLessonsMeta")].join(
              ". ",
            )}
            onPress={() => openSubjectsRef.current()}
          />
          <CardRow>
            <VaultTile
              area={theme.areas.study}
              icon="cloud-off-outline"
              title={t("ankiVaultUi.tileOffline")}
              meta={t("ankiVaultUi.tileOfflineMeta")}
              testID={TILE_TEST_IDS.offline}
            />
            <VaultTile
              area={theme.areas.home}
              icon={NO_GUILT_ICON}
              title={t("ankiVaultUi.tileNoGuilt")}
              meta={t("ankiVaultUi.tileNoGuiltMeta")}
              testID={TILE_TEST_IDS.noGuilt}
            />
          </CardRow>
        </View>
        {sheets}
      </View>
    );
  }

  const heroSubtitleParts = [
    summary.due > 0 ? t("ankiVaultUi.heroDue", { count: summary.due }) : t("ankiVaultUi.heroInDay"),
    ...(summary.cloze > 0 ? [t("ankiVaultUi.heroCloze", { count: summary.cloze })] : []),
    t("ankiVaultUi.heroNothingLocked"),
  ];
  const deckAreas = [theme.areas.study, theme.areas.planning, theme.areas.home, theme.areas.ai];
  const deckMeta = (deck: VaultDeck) =>
    [
      t("ankiVaultUi.deckCards", { count: deck.total }),
      deck.due > 0 ? t("ankiVaultUi.deckDue", { count: deck.due }) : t("ankiVaultUi.deckInDay"),
    ].join(" · ");

  return (
    <View style={{ gap: 22 }}>
      <HeroCard
        testID={HERO_TEST_ID}
        area={theme.areas.practice}
        icon="lock-outline"
        badgeRow
        badgeLabel={t("ankiVaultUi.heroBadge")}
        title={t("ankiVaultUi.heroTitle", { count: summary.total })}
        subtitle={heroSubtitleParts.join(" · ")}
        ctaLabel={summary.due > 0 ? t("ankiVaultUi.reviewDue") : t("ankiVaultUi.viewFlashcards")}
        secondaryCtaLabel={t("ankiVaultUi.exportAll")}
        onSecondaryPress={() => setSheet("export")}
        onPress={() => openFlashcardsRef.current(null, summary.due > 0)}
        accessibilityLabel={
          summary.due > 0
            ? t("ankiVaultUi.reviewDueLabel", { count: summary.due })
            : [
                t("ankiVaultUi.heroTitle", { count: summary.total }),
                t("ankiVaultUi.viewFlashcards"),
              ].join(". ")
        }
      />
      {summary.decks.length > 0 ? (
        <View style={{ gap: 13 }}>
          <SectionHeader
            title={t("ankiVaultUi.decksTitle")}
            icon="cards-outline"
            subtitle={t("ankiVaultUi.decksHint")}
          />
          {summary.decks.slice(0, VAULT_DECK_LIMIT).map((deck, index) => {
            const subject = subjects.find((entry) => entry.id === deck.subjectId);
            const meta = deckMeta(deck);
            return (
              <VaultRow
                key={deck.subjectId}
                area={deckAreas[index % deckAreas.length] ?? theme.areas.study}
                icon={subject ? profileSubjectIcon(subject) : "cards-outline"}
                title={deck.subjectName}
                meta={meta}
                testID={deckTestId(deck.subjectId)}
                accessibilityLabel={t(
                  deck.due > 0 ? "ankiVaultUi.deckReviewLabel" : "ankiVaultUi.deckLabel",
                  { subject: deck.subjectName, meta },
                )}
                onPress={() => openFlashcardsRef.current(deck.subjectId, deck.due > 0)}
              />
            );
          })}
          {summary.hiddenDecks > 0 ? (
            <VaultRow
              area={theme.areas.settings}
              icon="cards"
              title={t("ankiVaultUi.moreDecks", { count: summary.hiddenDecks })}
              meta={t("ankiVaultUi.moreDecksMeta", { count: summary.hiddenCards })}
              testID={SHEET_TEST_IDS.deckMore}
              accessibilityLabel={t("ankiVaultUi.moreDecksLabel")}
              onPress={() => openFlashcardsRef.current(null, false)}
            />
          ) : null}
        </View>
      ) : null}
      <View style={{ gap: 13 }}>
        <SectionHeader
          title={t("ankiVaultUi.bridgeTitle")}
          icon="swap-horizontal"
          subtitle={t("ankiVaultUi.bridgeHint")}
        />
        <CardRow>
          <VaultTile
            area={theme.areas.ai}
            icon="import"
            title={t("ankiVaultUi.tileImport")}
            meta={t("ankiVaultUi.tileImportMeta")}
            testID={TILE_TEST_IDS.import}
            onPress={() => setSheet("import")}
          />
          <VaultTile
            area={theme.areas.practice}
            icon="export"
            title={t("ankiVaultUi.tileExport")}
            meta={t("ankiVaultUi.tileExportMeta", { count: summary.total })}
            testID={TILE_TEST_IDS.export}
            onPress={() => setSheet("export")}
          />
        </CardRow>
        <CardRow>
          <VaultTile
            area={theme.areas.study}
            icon="form-textbox"
            title={t("ankiVaultUi.tileCloze")}
            meta={
              summary.cloze > 0
                ? t("ankiVaultUi.tileClozeMeta", { count: summary.cloze })
                : t("ankiVaultUi.tileClozeMetaNone")
            }
            testID={TILE_TEST_IDS.cloze}
            onPress={() => setSheet("cloze")}
          />
          <VaultTile
            area={theme.areas.home}
            icon="check-circle-outline"
            title={t("ankiVaultUi.tileDedupe")}
            meta={t("ankiVaultUi.tileDedupeMeta")}
            testID={TILE_TEST_IDS.dedupe}
            onPress={() => setSheet("dedupe")}
          />
        </CardRow>
      </View>
      {sheets}
    </View>
  );
}
