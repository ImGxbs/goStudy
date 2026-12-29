/**
 * Buscar questões A · Pronto p/ você (Gabriel approved A pure,
 * 2026-12-29), replacing the giant always-open form:
 *  1. Single title (the Screen shell already says "Buscar
 *     questões"); the hero is the search already mounted from
 *     what is being studied (module/subject via continue-
 *     watching, catalog deep-link wins) — Buscar 10 oficiais in
 *     1 tap, destination inferred and said in hero + bar.
 *  2. Grade 2×2 of one-tap presets (ENEM recente · Vestibulares
 *     · Militares e técnico · Outra matéria); the whole old form
 *     lives only in the GlassSheet "Ajustar", officials and
 *     unofficial sources in separate groups, unofficial always
 *     "Não oficial · {fonte}".
 *  3. Results compact and pre-marked (new marked, "já tem"
 *     unmarked/sealed), tap expands the preview (alternatives,
 *     provenance/license, edit, spoiler off by default — the
 *     gabarito never shows before attempting); only one preview
 *     mounted at a time and the tail renders on demand, so a
 *     weak phone never mounts 20 forms.
 *  4. Fixed bar above the island in every state (focus-owned,
 *     pathname /practice): ready, searching+cancel, results
 *     (Mais + Salvar N), saved (Praticar agora / Ver no banco),
 *     empty (afrouxar), error (tentar de novo), offline
 *     (praticar do banco). No dead ends, no guilt copy.
 * Engine preserved: 7 keyless sources, official-first, dedup on
 * save (official wins), provenance/license recorded, catalog
 * deep-link, preserved state between visits.
 */
import * as Network from "expo-network";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import { normalizeSearchText, type Question, type Subject, type Topic } from "@study-platform/core";
import {
  ALL_PRACTICE_BANCAS,
  ENEM_YEARS,
  EXPANDED_BANCAS,
  isDiscoveryError,
  OPENTDB_CATEGORIES,
  type EnemDiscipline,
  type QuestionCandidate,
} from "@study-platform/discovery";
import type { AreaTokens } from "@study-platform/theme";

import { loadContinueWatching } from "../../catalog/auto-track-service";
import { enemAreaIcon, profileSubjectIcon, subjectIcon } from "../../knowledge-web/knowledge-icons";
import {
  appendedSelection,
  initialSelection,
  selectedItems,
  toggleSelected,
} from "../../services/ai-logic";
import {
  candidateProvenance,
  discoveryErrorMessageKey,
  duplicateQuestionIndexes,
  enemDisciplineForSubject,
} from "../../services/discovery-logic";
import {
  saveQuestionCandidatesReturning,
  searchQuestionsOnline,
} from "../../services/discovery-service";
import { hasRichImages } from "../../services/rich-text-logic";
import { usePreservedState } from "../../store/use-preserved-state";
import type { QuestionChrome } from "../../store/ui-store";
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
import { ChipRow, Notice, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { Segmented } from "../segmented";
import { TextField } from "../text-field";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  hiddenCounts,
  inferredDestination,
  loosenedFilters,
  materiaForSubjectName,
  presetBancas,
  QUESTION_MATERIAS,
  questionBarKind,
  readySearch,
  resultCounts,
  type QuestionPresetId,
  type StudyContext,
} from "./question-discovery-logic";

const NONE = "none";
const COUNTS = ["5", "10", "20"] as const;
const VISIBLE_STEP = 10;
const CHECK_COLOR = "#FFFFFF";
const HERO_TEST_ID = "question-search-hero";
const BAR_TEST_ID = "question-search-bar";
const MORE_BAR_TEST_ID = "question-search-more";
const MORE_ROW_TEST_ID = "question-search-more-row";
const presetTestId = (id: QuestionPresetId) => `question-search-preset-${id}`;
const rowTestId = (index: number) => `question-search-row-${index}`;
const toggleTestId = (index: number) => `question-search-toggle-${index}`;

export interface QuestionDiscoveryProps {
  subjects: Subject[];
  topics: Topic[];
  questions: Question[];
  onSaved: () => void;
}

const DISCIPLINES: { value: EnemDiscipline; labelKey: string }[] = [
  { value: "linguagens", labelKey: "discovery.disciplineLinguagens" },
  { value: "ciencias-humanas", labelKey: "discovery.disciplineHumanas" },
  { value: "ciencias-natureza", labelKey: "discovery.disciplineNatureza" },
  { value: "matematica", labelKey: "discovery.disciplineMatematica" },
];

const MATERIAS = QUESTION_MATERIAS.map((value) => ({
  value,
  labelKey: `discovery.materia${value.charAt(0).toUpperCase()}${value.slice(1)}`,
}));

const EXPANDED_YEARS = [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016];

type QuestionSource =
  "expanded-bank" | "enem" | "mmmlu" | "oab" | "poscomp" | "trivia-api" | "opentdb";

const UNOFFICIAL_SOURCES: { value: QuestionSource; name: string; icon: IconName }[] = [
  { value: "mmmlu", name: "MMMLU", icon: "translate" },
  { value: "oab", name: "OAB/FGV", icon: "scale-balance" },
  { value: "poscomp", name: "POSCOMP", icon: "laptop" },
  { value: "trivia-api", name: "The Trivia API", icon: "help-circle-outline" },
  { value: "opentdb", name: "Open Trivia DB", icon: "help-circle-outline" },
];

const UNOFFICIAL_SUBJECTS: Partial<Record<QuestionSource, { value: string; labelKey: string }[]>> =
  {
    mmmlu: [
      { value: "matematica", labelKey: "discovery.materiaMatematica" },
      { value: "fisica", labelKey: "discovery.materiaFisica" },
      { value: "quimica", labelKey: "discovery.materiaQuimica" },
      { value: "biologia", labelKey: "discovery.materiaBiologia" },
      { value: "historia", labelKey: "discovery.materiaHistoria" },
      { value: "geografia", labelKey: "discovery.materiaGeografia" },
      { value: "filosofia", labelKey: "discovery.materiaFilosofia" },
      { value: "sociologia", labelKey: "discovery.materiaSociologia" },
      { value: "informatica", labelKey: "discovery.materiaInformatica" },
      { value: "administracao", labelKey: "discovery.materiaAdministracao" },
      { value: "contabilidade", labelKey: "discovery.materiaContabilidade" },
      { value: "raciocinio-logico", labelKey: "discovery.materiaRaciocinioLogico" },
    ],
    oab: [
      { value: "direito-constitucional", labelKey: "discovery.materiaDireitoConstitucional" },
      { value: "direito-administrativo", labelKey: "discovery.materiaDireitoAdministrativo" },
      { value: "direito-penal", labelKey: "discovery.materiaDireitoPenal" },
      { value: "direito-civil", labelKey: "discovery.materiaDireitoCivil" },
    ],
    poscomp: [{ value: "informatica", labelKey: "discovery.materiaInformatica" }],
    "trivia-api": [
      { value: "ingles", labelKey: "discovery.materiaIngles" },
      { value: "atualidades", labelKey: "discovery.materiaAtualidades" },
    ],
  };

interface SearchConfig {
  source: QuestionSource;
  banca: string;
  preset: QuestionPresetId | null;
  presetBancasList: string[] | null;
  materia: string;
  expandedYear: string;
  year: string;
  discipline: EnemDiscipline;
  keyword: string;
  categoryId: string;
  difficulty: string;
  questionType: string;
  count: string;
  subjectId: string;
  subjectName: string;
  unofficialSubject: string;
}

interface SavedInfo {
  count: number;
  subjectId: string | null;
  destination: string;
}

export function QuestionDiscoverySection({ subjects, questions, onSaved }: QuestionDiscoveryProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const styles = useLearningStyles();

  const [source, setSource] = usePreservedState<QuestionSource>(
    "discoverQuestions:source",
    "expanded-bank",
  );
  const [banca, setBanca] = usePreservedState<string>("discoverQuestions:banca", "any");
  const [preset, setPreset] = usePreservedState<QuestionPresetId | null>(
    "discoverQuestions:preset",
    null,
  );
  const [presetBancasList, setPresetBancasList] = usePreservedState<string[] | null>(
    "discoverQuestions:presetBancas",
    null,
  );
  const [materia, setMateria] = usePreservedState<string>("discoverQuestions:materia", "any");
  const [unofficialSubject, setUnofficialSubject] = usePreservedState<string>(
    "discoverQuestions:unofficialSubject",
    "informatica",
  );
  const [expandedYear, setExpandedYear] = usePreservedState<string>(
    "discoverQuestions:expandedYear",
    "any",
  );
  const [year, setYear] = usePreservedState<string>(
    "discoverQuestions:year",
    String(ENEM_YEARS[0] ?? 2023),
  );
  const [discipline, setDiscipline] = usePreservedState<EnemDiscipline>(
    "discoverQuestions:discipline",
    "matematica",
  );
  const [keyword, setKeyword] = usePreservedState("discoverQuestions:keyword", "");
  const [categoryId, setCategoryId] = usePreservedState<string>(
    "discoverQuestions:categoryId",
    "9",
  );
  const [difficulty, setDifficulty] = usePreservedState<string>(
    "discoverQuestions:difficulty",
    "any",
  );
  const [questionType, setQuestionType] = usePreservedState<string>(
    "discoverQuestions:questionType",
    "any",
  );
  const [count, setCount] = usePreservedState<string>("discoverQuestions:count", "10");
  const [subjectId, setSubjectId] = usePreservedState<string>("discoverQuestions:subjectId", NONE);
  const [subjectName, setSubjectName] = usePreservedState("discoverQuestions:subjectName", "");
  const [candidates, setCandidates] = usePreservedState<QuestionCandidate[] | null>(
    "discoverQuestions:candidates",
    null,
  );
  const [selected, setSelected] = usePreservedState<ReadonlySet<number>>(
    "discoverQuestions:selected",
    () => new Set(),
  );
  // Spoiler gate: indexes whose gabarito the user explicitly revealed.
  const [revealed, setRevealed] = usePreservedState<ReadonlySet<number>>(
    "discoverQuestions:revealed",
    () => new Set(),
  );
  const [offset, setOffset] = usePreservedState("discoverQuestions:offset", 0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [savedInfo, setSavedInfo] = useState<SavedInfo | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(VISIBLE_STEP);
  const [context, setContext] = useState<StudyContext | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const lastConfigRef = useRef<SearchConfig | null>(null);
  // Leaving the section cancels the in-flight search.
  useEffect(() => () => abortRef.current?.abort(), []);

  // What is being studied now (same source as Estudar/Descobrir).
  useEffect(() => {
    let alive = true;
    loadContinueWatching()
      .then((entry) => {
        if (!alive || !entry) return;
        setContext({
          subjectId: entry.subject.id,
          subjectName: entry.subject.name,
          moduleName: entry.topic?.name ?? null,
          materia: materiaForSubjectName(entry.subject.name),
        });
      })
      .catch(() => undefined);
    Network.getNetworkStateAsync()
      .then((state) => {
        if (alive) setOffline(state.isConnected === false || state.isInternetReachable === false);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const catalogParams = useLocalSearchParams<{
    catalogSubject?: string;
    catalogKeyword?: string;
  }>();
  const catalogPrefillKey = `${catalogParams.catalogSubject ?? ""}|${catalogParams.catalogKeyword ?? ""}`;
  const catalogSubject = catalogParams.catalogSubject
    ? subjects.find(
        (entry) =>
          normalizeSearchText(entry.name) ===
          normalizeSearchText(catalogParams.catalogSubject ?? ""),
      )
    : undefined;
  // Catalog deep-link lands on the ready hero already filled —
  // subject/keyword prefilled, no hidden forced source.
  const catalogContext: StudyContext | null = catalogParams.catalogSubject
    ? {
        subjectId: catalogSubject?.id ?? NONE,
        subjectName: catalogParams.catalogSubject,
        moduleName: catalogParams.catalogKeyword ?? null,
        materia: materiaForSubjectName(catalogParams.catalogSubject),
      }
    : null;
  const effectiveContext = catalogContext ?? context;
  const ready = readySearch(effectiveContext);

  const handledCatalogRef = useRef<string | null>(null);
  useEffect(() => {
    if (!catalogParams.catalogSubject && !catalogParams.catalogKeyword) return;
    if (handledCatalogRef.current === catalogPrefillKey) return;
    if (catalogParams.catalogSubject && !catalogSubject && subjects.length === 0) return;
    handledCatalogRef.current = catalogPrefillKey;
    setSource("expanded-bank");
    setPreset(null);
    setPresetBancasList(null);
    setBanca("any");
    if (catalogParams.catalogKeyword) setKeyword(catalogParams.catalogKeyword);
    if (catalogParams.catalogSubject) {
      const mappedMateria = materiaForSubjectName(catalogParams.catalogSubject);
      if (mappedMateria) setMateria(mappedMateria);
      const mapped = enemDisciplineForSubject(catalogParams.catalogSubject);
      if (mapped) setDiscipline(mapped);
      if (catalogSubject) {
        setSubjectId(catalogSubject.id);
        setSubjectName("");
      } else {
        setSubjectId(NONE);
        setSubjectName(catalogParams.catalogSubject);
      }
    }
    // Prefill once per distinct catalog deep-link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogPrefillKey, subjects.length]);

  const subject = subjects.find((entry) => entry.id === subjectId) ?? null;
  const duplicates = candidates
    ? duplicateQuestionIndexes(candidates, questions)
    : new Set<number>();
  const counts = resultCounts(candidates?.length ?? 0, duplicates, selected);
  const disciplineLabel =
    DISCIPLINES.find((entry) => entry.value === discipline)?.labelKey ?? DISCIPLINES[0]!.labelKey;
  const categoryLabel =
    OPENTDB_CATEGORIES.find((entry) => String(entry.id) === categoryId)?.nameKey ??
    OPENTDB_CATEGORIES[0]!.nameKey;
  const unofficialSubjects = UNOFFICIAL_SUBJECTS[source] ?? [];
  const effectiveUnofficialSubject =
    unofficialSubjects.find((entry) => entry.value === unofficialSubject)?.value ??
    unofficialSubjects[0]?.value ??
    null;

  const fallbackDestination =
    source === "expanded-bank"
      ? materia !== "any"
        ? t(MATERIAS.find((entry) => entry.value === materia)?.labelKey ?? "discovery.materiaAny")
        : t("discovery.providerExpanded")
      : effectiveUnofficialSubject
        ? t(
            unofficialSubjects.find((entry) => entry.value === effectiveUnofficialSubject)
              ?.labelKey ?? "discovery.materiaAny",
          )
        : t(source === "enem" ? disciplineLabel : categoryLabel);
  const destination = inferredDestination({
    subjectName: subject?.name,
    freeTextName: subjectName,
    fallbackName: fallbackDestination,
  });

  const currentConfig = (): SearchConfig => ({
    source,
    banca,
    preset,
    presetBancasList,
    materia,
    expandedYear,
    year,
    discipline,
    keyword,
    categoryId,
    difficulty,
    questionType,
    count,
    subjectId,
    subjectName,
    unofficialSubject,
  });

  const applyConfig = (config: SearchConfig) => {
    setSource(config.source);
    setBanca(config.banca);
    setPreset(config.preset);
    setPresetBancasList(config.presetBancasList);
    setMateria(config.materia);
    setExpandedYear(config.expandedYear);
    setYear(config.year);
    setDiscipline(config.discipline);
    setKeyword(config.keyword);
    setCategoryId(config.categoryId);
    setDifficulty(config.difficulty);
    setQuestionType(config.questionType);
    setCount(config.count);
    setSubjectId(config.subjectId);
    setSubjectName(config.subjectName);
    setUnofficialSubject(config.unofficialSubject);
  };

  const runSearch = async (
    nextOffset: number,
    append: boolean,
    overrides?: Partial<SearchConfig>,
  ) => {
    if (busyRef.current) return;
    const config: SearchConfig = { ...currentConfig(), ...overrides };
    if (overrides) applyConfig(config);
    lastConfigRef.current = config;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    if (!append) {
      setSavedInfo(null);
      setExpandedIndex(null);
      setVisibleCount(VISIBLE_STEP);
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const unofficial = UNOFFICIAL_SUBJECTS[config.source] ?? [];
    const effectiveUnofficial =
      unofficial.find((entry) => entry.value === config.unofficialSubject)?.value ??
      unofficial[0]?.value ??
      null;
    try {
      const result = await searchQuestionsOnline(
        config.source,
        {
          count: Number(config.count),
          year:
            config.source === "expanded-bank"
              ? config.expandedYear === "any"
                ? null
                : Number(config.expandedYear)
              : Number(config.year),
          discipline: config.discipline,
          keyword: config.keyword.trim() || null,
          keywordStrict: config.source === "expanded-bank" && config.keyword.trim().length > 0,
          categoryId: Number(config.categoryId),
          difficulty:
            config.difficulty === "easy" ||
            config.difficulty === "medium" ||
            config.difficulty === "hard"
              ? config.difficulty
              : null,
          questionType:
            config.questionType === "multiple_choice" || config.questionType === "true_false"
              ? config.questionType
              : null,
          offset: nextOffset,
          bancas:
            config.source === "expanded-bank"
              ? (config.presetBancasList ??
                (config.banca === "any" ? ALL_PRACTICE_BANCAS : [config.banca]))
              : null,
          materia:
            config.source === "expanded-bank" && config.materia !== "any" ? config.materia : null,
          catalogSubjectId: effectiveUnofficial,
          seed:
            config.source === "expanded-bank" || effectiveUnofficial
              ? `search:${nextOffset}:${Date.now()}`
              : null,
        },
        controller.signal,
      );
      setOffline(false);
      const merged =
        append && candidates ? [...candidates, ...result.candidates] : result.candidates;
      const deduped = merged.filter(
        (candidate, index) =>
          merged.findIndex((entry) => entry.externalId === candidate.externalId) === index,
      );
      setCandidates(deduped);
      if (append && candidates) {
        setSelected(
          appendedSelection(
            selected,
            Math.min(candidates.length, deduped.length),
            deduped.length,
            duplicateQuestionIndexes(deduped, questions),
          ),
        );
      } else {
        setSelected(initialSelection(deduped.length, duplicateQuestionIndexes(deduped, questions)));
        // Spoiler opt-in is per search: revealed indexes from the
        // previous result set must never expose new answers.
        setRevealed(new Set());
      }
      setOffset(nextOffset);
    } catch (caught) {
      // Deliberate cancel (exit/unmount) is not an error state.
      if (!(isDiscoveryError(caught) && caught.code === "cancelled")) {
        if (isDiscoveryError(caught) && caught.code === "network") setOffline(true);
        setError(
          t(
            isDiscoveryError(caught)
              ? discoveryErrorMessageKey(caught.code)
              : "discovery.errorUnavailable",
          ),
        );
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
      abortRef.current = null;
    }
  };
  const runSearchRef = useRef(runSearch);
  runSearchRef.current = runSearch;

  /** Hero: officials for the subject/module in study, 1 tap. */
  const searchReady = () => {
    void runSearch(0, false, {
      source: "expanded-bank",
      banca: "any",
      preset: null,
      presetBancasList: null,
      materia: ready.materia,
      expandedYear: "any",
      difficulty: "any",
      // Catalog keyword is the reason for the visit; the module
      // name as strict keyword would mostly empty the search.
      keyword: catalogParams.catalogKeyword ?? "",
      count: "10",
      ...(ready.subjectId && ready.subjectId !== NONE
        ? { subjectId: ready.subjectId, subjectName: "" }
        : catalogContext
          ? { subjectId: NONE, subjectName: catalogContext.subjectName }
          : {}),
    });
  };
  const searchReadyRef = useRef(searchReady);
  searchReadyRef.current = searchReady;

  const searchPreset = (id: QuestionPresetId) => {
    if (id === "outra-materia") {
      setAdjustOpen(true);
      return;
    }
    const contextPatch: Partial<SearchConfig> = {
      materia: ready.materia,
      keyword: "",
      count: "10",
      ...(ready.subjectId && ready.subjectId !== NONE
        ? { subjectId: ready.subjectId, subjectName: "" }
        : {}),
    };
    if (id === "enem") {
      const mapped = effectiveContext
        ? enemDisciplineForSubject(effectiveContext.subjectName)
        : null;
      void runSearch(0, false, {
        ...contextPatch,
        source: "enem",
        preset: "enem",
        presetBancasList: null,
        year: String(ENEM_YEARS[0] ?? year),
        ...(mapped ? { discipline: mapped } : {}),
      });
      return;
    }
    void runSearch(0, false, {
      ...contextPatch,
      source: "expanded-bank",
      banca: "any",
      preset: id,
      presetBancasList: presetBancas(id, EXPANDED_BANCAS),
      expandedYear: "any",
      difficulty: "any",
    });
  };

  const loosen = () => {
    const base = lastConfigRef.current ?? currentConfig();
    const loosened = loosenedFilters({
      banca: base.banca,
      presetBancas: base.presetBancasList,
      materia: base.materia,
      expandedYear: base.expandedYear,
      difficulty: base.difficulty,
      keyword: base.keyword,
    });
    if (!loosened) return;
    void runSearch(0, false, {
      ...base,
      banca: loosened.banca,
      preset: null,
      presetBancasList: null,
      expandedYear: loosened.expandedYear,
      difficulty: loosened.difficulty,
      keyword: loosened.keyword,
    });
  };
  const loosenRef = useRef(loosen);
  loosenRef.current = loosen;
  const canLoosen =
    loosenedFilters({
      banca,
      presetBancas: presetBancasList,
      materia,
      expandedYear,
      difficulty,
      keyword,
    }) !== null;

  const onSave = async () => {
    if (!candidates || busyRef.current || selected.size === 0) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const saved = await saveQuestionCandidatesReturning(selectedItems(candidates, selected), {
        subjectId: subjectId === NONE ? null : subjectId,
        subjectName: destination,
        topicId: null,
        topicName: null,
      });
      setSavedInfo({
        count: saved.length,
        subjectId: saved[0]?.subjectId ?? (subjectId === NONE ? null : subjectId),
        destination,
      });
      setCandidates(null);
      setSelected(new Set());
      setRevealed(new Set());
      setExpandedIndex(null);
      onSaved();
    } catch {
      setError(t("practice.errorGeneric"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const practiceNow = () => {
    if (savedInfo?.subjectId) {
      router.navigate({
        pathname: "/practice",
        params: {
          section: "fixation",
          count: String(Math.min(20, Math.max(1, savedInfo.count))),
          moduleSubjectId: savedInfo.subjectId,
          nonce: String(Date.now()),
        },
      });
    } else {
      router.navigate({
        pathname: "/practice",
        params: { section: "daily", nonce: String(Date.now()) },
      });
    }
  };
  const practiceNowRef = useRef(practiceNow);
  practiceNowRef.current = practiceNow;
  const viewBank = () => {
    router.navigate({
      pathname: "/practice",
      params: {
        section: "bank",
        ...(savedInfo?.subjectId ? { moduleSubjectId: savedInfo.subjectId } : {}),
      },
    });
  };
  const viewBankRef = useRef(viewBank);
  viewBankRef.current = viewBank;
  const practiceBank = () =>
    router.navigate({
      pathname: "/practice",
      params: { section: "daily", nonce: String(Date.now()) },
    });
  const practiceBankRef = useRef(practiceBank);
  practiceBankRef.current = practiceBank;

  /* Fixed bar above the island, every state ----------------------- */

  const barKind = questionBarKind({
    busy,
    offline,
    hasError: error !== null,
    candidates: candidates === null ? null : candidates.length,
    savedCount: savedInfo?.count ?? null,
  });
  const chrome = useMemo<QuestionChrome>(() => {
    const footer = (() => {
      switch (barKind) {
        case "searching":
          return {
            label: t("discovery.cancelSearch"),
            actionLabel: t("discovery.cancelSearch"),
            actionIcon: "close",
            summaryTitle: t("questionSearchUi.barSearchingTitle"),
            summarySubtitle: t("questionSearchUi.barSearchingSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            onPress: () => abortRef.current?.abort(),
          };
        case "results":
          return {
            label: t("questionSearchUi.barSave", { count: counts.selected }),
            actionLabel: t("questionSearchUi.barSave", { count: counts.selected }),
            actionIcon: "download-outline",
            summaryTitle: t("discovery.selectedCount", { count: counts.selected }),
            summarySubtitle: [
              t("questionSearchUi.barResultsSub"),
              t("questionSearchUi.goToDestination", { destination }),
            ].join(" · "),
            busy,
            disabled: counts.selected === 0,
            testID: BAR_TEST_ID,
            secondary: {
              label: t("questionSearchUi.barMore"),
              actionLabel: t("questionSearchUi.barMore"),
              actionIcon: "plus",
              testID: MORE_BAR_TEST_ID,
              disabled: busy,
              onPress: () => void runSearchRef.current(offset + Number(count), true),
            },
            onPress: () => void onSaveRef.current(),
          };
        case "saved":
          return {
            label: t("questionSearchUi.practiceNow"),
            actionLabel: t("questionSearchUi.practiceNow"),
            actionIcon: "play",
            summaryTitle: t("questionSearchUi.savedTitle", { count: savedInfo?.count ?? 0 }),
            summarySubtitle: t("questionSearchUi.barSavedSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            secondary: {
              label: t("questionSearchUi.viewBank"),
              actionLabel: t("questionSearchUi.viewBank"),
              actionIcon: "layers-outline",
              testID: MORE_BAR_TEST_ID,
              onPress: () => viewBankRef.current(),
            },
            onPress: () => practiceNowRef.current(),
          };
        case "offline":
          return {
            label: t("questionSearchUi.offlinePractice"),
            actionLabel: t("questionSearchUi.offlinePractice"),
            actionIcon: "play",
            summaryTitle: t("questionSearchUi.barOfflineTitle"),
            summarySubtitle: t("questionSearchUi.barOfflineSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            onPress: () => practiceBankRef.current(),
          };
        case "error":
          return {
            label: t("discovery.retrySearch"),
            actionLabel: t("discovery.retrySearch"),
            actionIcon: "refresh",
            summaryTitle: t("questionSearchUi.barErrorTitle"),
            summarySubtitle: t("questionSearchUi.barErrorSub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            onPress: () => void runSearchRef.current(0, false, lastConfigRef.current ?? undefined),
          };
        case "empty":
          return {
            label: canLoosen ? t("questionSearchUi.loosen") : t("discovery.retrySearch"),
            actionLabel: canLoosen ? t("questionSearchUi.loosen") : t("discovery.retrySearch"),
            actionIcon: "refresh",
            summaryTitle: t("questionSearchUi.barEmptyTitle"),
            summarySubtitle: t("questionSearchUi.barEmptySub"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            onPress: () =>
              canLoosen
                ? loosenRef.current()
                : void runSearchRef.current(0, false, lastConfigRef.current ?? undefined),
          };
        default:
          return {
            label: t("questionSearchUi.barSearch", { count: 10 }),
            actionLabel: t("questionSearchUi.barSearch", { count: 10 }),
            actionIcon: "magnify",
            summaryTitle: t("questionSearchUi.barReadyTitle"),
            summarySubtitle: effectiveContext
              ? t("questionSearchUi.barReadySub")
              : t("questionSearchUi.barReadySubGeneric"),
            busy: false,
            disabled: false,
            testID: BAR_TEST_ID,
            onPress: () => searchReadyRef.current(),
          };
      }
    })();
    return { pathname: "/practice", hideHeader: false, footer };
    // Refs carry the actions; labels/counts carry the state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    barKind,
    counts.selected,
    destination,
    savedInfo?.count,
    canLoosen,
    offset,
    count,
    busy,
    t,
    effectiveContext?.subjectName,
  ]);
  useOwnedQuestionChrome(chrome);

  /* Shared pieces -------------------------------------------------- */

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

  const presetTile = (input: {
    id: QuestionPresetId;
    area: AreaTokens;
    icon: IconName;
    title: string;
    subtitle: string;
  }) => (
    <GradientSurface
      key={input.id}
      area={input.area}
      decorativeIcon={input.icon}
      emphasis="supporting"
      style={{ flex: 1, minWidth: 0 }}
    >
      <Pressable
        testID={presetTestId(input.id)}
        onPress={() => searchPreset(input.id)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={[input.title, input.subtitle].join(". ")}
        accessibilityState={{ disabled: busy }}
        style={{ flex: 1, minHeight: 116, padding: 16, justifyContent: "space-between", gap: 10 }}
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

  const difficultyLabel = (candidate: QuestionCandidate) =>
    candidate.difficulty === "easy"
      ? t("practice.difficultyEasy")
      : candidate.difficulty === "hard"
        ? t("practice.difficultyHard")
        : t("practice.difficultyMedium");

  const candidateMeta = (candidate: QuestionCandidate) =>
    [
      candidate.bancaNome ?? candidate.category ?? candidate.attribution,
      candidate.year ? String(candidate.year) : null,
      candidate.subjects?.[0] ?? null,
      difficultyLabel(candidate),
    ]
      .filter(Boolean)
      .join(" · ");

  const candidateRow = (candidate: QuestionCandidate, index: number) => {
    const isDuplicate = duplicates.has(index);
    const isSelected = selected.has(index);
    const expanded = expandedIndex === index;
    const provenance = candidateProvenance(candidate);
    const unofficial = provenance.provenanceTier === "unofficial";
    const unofficialLabel = unofficial
      ? t("provenance.unofficialSource", {
          source: provenance.sourceName ?? candidate.attribution,
        })
      : null;
    const mcPayload =
      candidate.type === "multiple_choice" && "options" in candidate.payload
        ? candidate.payload
        : null;
    const tfCorrect =
      candidate.type === "true_false" && "correct" in candidate.payload
        ? candidate.payload.correct
        : null;
    return (
      <View key={candidate.externalId} style={{ gap: theme.spacing.sm }}>
        <View style={rowSurface}>
          <Pressable
            testID={toggleTestId(index)}
            onPress={() => setSelected((current) => toggleSelected(current, index))}
            accessibilityRole={"checkbox" as const}
            accessibilityState={{ checked: isSelected }}
            accessibilityLabel={[
              isDuplicate ? t("questionSearchUi.rowOwned") : t("questionSearchUi.rowNew"),
              unofficialLabel,
              candidate.prompt,
              isSelected ? t("discovery.selectedBadge") : t("discovery.notSelectedBadge"),
            ]
              .filter(Boolean)
              .join(". ")}
            style={{
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: isSelected ? theme.colors.success : "transparent",
                borderWidth: isSelected ? 0 : 2,
                borderColor: theme.colors.outline,
              }}
            >
              {isSelected ? <Icon name="check" size={16} color={CHECK_COLOR} /> : null}
            </View>
          </Pressable>
          <Pressable
            testID={rowTestId(index)}
            onPress={() => setExpandedIndex(expanded ? null : index)}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={[
              candidate.prompt,
              candidateMeta(candidate),
              isDuplicate ? t("questionSearchUi.rowOwned") : t("questionSearchUi.rowNew"),
              unofficialLabel,
            ]
              .filter(Boolean)
              .join(". ")}
            accessibilityHint={
              expanded ? t("questionSearchUi.rowCollapseHint") : t("questionSearchUi.rowExpandHint")
            }
            style={{ flex: 1, minWidth: 0, minHeight: 48, justifyContent: "center", gap: 2 }}
          >
            <Text
              numberOfLines={expanded ? undefined : 1}
              style={{
                color: theme.colors.onSurface,
                fontSize: typography.body,
                lineHeight: typography.body * typography.lineHeightMultiplier,
                fontWeight: "600",
              }}
            >
              {candidate.prompt}
            </Text>
            <Text style={styles.caption} numberOfLines={1}>
              {candidateMeta(candidate)}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs }}>
              <Chip
                icon={isDuplicate ? "check-circle-outline" : "star-outline"}
                {...(isDuplicate ? {} : { tone: "success" as const })}
                size="small"
                label={isDuplicate ? t("discovery.alreadyHaveBadge") : t("discovery.addedNewBadge")}
              />
              {unofficialLabel ? (
                <Chip icon="alert-outline" tone="warning" size="small" label={unofficialLabel} />
              ) : null}
            </View>
          </Pressable>
          <Icon
            name={expanded ? "chevron-up" : "chevron-right"}
            size={20}
            color={theme.colors.onSurfaceMuted}
          />
        </View>
        {expanded ? (
          <Card>
            <View style={styles.rowActions}>
              {unofficialLabel ? (
                <Chip icon="alert-outline" tone="warning" label={unofficialLabel} />
              ) : null}
              <Chip icon="school-outline" label={candidate.attribution} />
              <Chip
                icon="information-outline"
                label={t("discovery.licenseLabel", { license: candidate.license })}
              />
              {candidate.category ? <Chip icon="tag-outline" label={candidate.category} /> : null}
            </View>
            {candidate.hasImages ? (
              <Notice
                tone="warning"
                icon="alert-outline"
                text={t("discovery.hasImages")}
                origin="static"
              />
            ) : null}
            {isDuplicate ? (
              <Notice
                origin="static"
                tone="warning"
                icon="alert-outline"
                text={t("discovery.duplicateQuestion")}
              />
            ) : null}
            {hasRichImages(candidate.prompt) ? (
              <RichText text={candidate.prompt} style={styles.body} />
            ) : null}
            <TextField
              label={t("discovery.editPrompt")}
              icon="pencil-outline"
              value={candidate.prompt}
              multiline
              onChangeText={(prompt) =>
                setCandidates((current) =>
                  (current ?? []).map((entry, entryIndex) =>
                    entryIndex === index ? { ...entry, prompt } : entry,
                  ),
                )
              }
              placeholder={t("discovery.editPrompt")}
            />
            {mcPayload ? (
              <View style={styles.actions}>
                {mcPayload.options.map((option, optionIndex) => (
                  <RichText key={optionIndex} text={option} style={styles.body} />
                ))}
              </View>
            ) : null}
            <Text style={styles.caption}>{t("discovery.answerHidden")}</Text>
            <View style={styles.rowActions}>
              <Chip
                icon={revealed.has(index) ? "eye-off-outline" : "eye-outline"}
                label={
                  revealed.has(index)
                    ? t("discovery.hideAnswerSpoiler")
                    : t("discovery.showAnswerSpoiler")
                }
                selected={revealed.has(index)}
                onPress={() =>
                  setRevealed((current) => {
                    const next = new Set(current);
                    if (next.has(index)) next.delete(index);
                    else next.add(index);
                    return next;
                  })
                }
              />
            </View>
            {revealed.has(index) ? (
              <>
                {mcPayload ? (
                  <Text
                    style={{
                      color: theme.colors.success,
                      fontSize: typography.body,
                      fontWeight: "700",
                    }}
                  >
                    {mcPayload.correctIndex === null
                      ? t("practice.pastExams.annulledAnswerKey")
                      : t("discovery.correctOptionLabel", {
                          option: mcPayload.options[mcPayload.correctIndex] ?? "",
                        })}
                  </Text>
                ) : null}
                {tfCorrect !== null ? (
                  <Text
                    style={{
                      color: theme.colors.success,
                      fontSize: typography.body,
                      fontWeight: "700",
                    }}
                  >
                    {[
                      t("discovery.correctOption"),
                      t(tfCorrect ? "practice.trueLabel" : "practice.falseLabel"),
                    ].join(": ")}
                  </Text>
                ) : null}
                <TextField
                  label={t("discovery.editExplanation")}
                  icon="lightbulb-outline"
                  value={candidate.explanation ?? ""}
                  multiline
                  onChangeText={(explanation) =>
                    setCandidates((current) =>
                      (current ?? []).map((entry, entryIndex) =>
                        entryIndex === index
                          ? { ...entry, explanation: explanation.trim() ? explanation : null }
                          : entry,
                      ),
                    )
                  }
                  placeholder={t("practice.explanationPlaceholder")}
                />
              </>
            ) : null}
          </Card>
        ) : null}
      </View>
    );
  };

  /* Ajustar drawer -------------------------------------------------- */

  const changeSource = (next: QuestionSource) => {
    if (next === source) return;
    setSource(next);
    setPreset(null);
    setPresetBancasList(null);
    // Trocar de fonte limpa resultados E seleção/revelados juntos.
    setCandidates(null);
    setSelected(new Set());
    setRevealed(new Set());
    setExpandedIndex(null);
    setSavedInfo(null);
    setError(null);
    setOffset(0);
  };

  const difficultySegmented = (
    <>
      <Text style={styles.label}>{t("discovery.difficultyLabel")}</Text>
      <Segmented
        accessibilityLabel={t("discovery.difficultyLabel")}
        options={[
          { value: "any", label: t("discovery.difficultyAny") },
          { value: "easy", label: t("practice.difficultyEasy") },
          { value: "medium", label: t("practice.difficultyMedium") },
          { value: "hard", label: t("practice.difficultyHard") },
        ]}
        value={difficulty}
        onChange={setDifficulty}
      />
    </>
  );
  const keywordField = (
    <TextField
      label={t("discovery.keywordLabel")}
      icon="magnify"
      value={keyword}
      onChangeText={setKeyword}
      placeholder={t("discovery.keywordPlaceholder")}
    />
  );

  const adjustSheet = (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: 4 }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.onSurface, fontSize: typography.heading, fontWeight: "800" }}
        >
          {t("questionSearchUi.adjustTitle")}
        </Text>
        <Text style={{ color: theme.colors.onSurfaceMuted, fontSize: typography.body }}>
          {t("questionSearchUi.adjustBody")}
        </Text>
      </View>
      <ChipRow
        label={t("questionSearchUi.officialGroup")}
        options={[
          {
            value: "expanded-bank",
            label: t("discovery.providerExpanded"),
            icon: "bank-outline" as const,
          },
          { value: "enem", label: t("discovery.providerEnem"), icon: "school-outline" as const },
        ]}
        selected={source}
        onSelect={(value) => changeSource(value as QuestionSource)}
      />
      <ChipRow
        label={t("questionSearchUi.unofficialGroup")}
        options={UNOFFICIAL_SOURCES.map((entry) => ({
          value: entry.value,
          label: t("provenance.unofficialSource", { source: entry.name }),
          icon: entry.icon,
        }))}
        selected={source}
        onSelect={(value) => changeSource(value as QuestionSource)}
      />
      <Text style={styles.body}>
        {t(
          source === "expanded-bank"
            ? "discovery.expandedNote"
            : source === "enem"
              ? "discovery.enemNote"
              : source === "mmmlu"
                ? "discovery.mmmluNote"
                : source === "oab"
                  ? "discovery.oabNote"
                  : source === "poscomp"
                    ? "discovery.poscompNote"
                    : source === "trivia-api"
                      ? "discovery.triviaNote"
                      : "discovery.englishNote",
        )}
      </Text>

      {source === "expanded-bank" ? (
        <>
          {preset && presetBancasList ? (
            <Text style={styles.caption}>
              {t("questionSearchUi.presetActive", {
                preset:
                  preset === "vestibulares"
                    ? t("questionSearchUi.presetVestibulares")
                    : t("questionSearchUi.presetMilitares"),
              })}
            </Text>
          ) : null}
          <ChipRow
            label={t("discovery.bancaLabel")}
            options={[
              { value: "any", label: t("discovery.bancaAny"), icon: "bank-outline" as const },
              ...EXPANDED_BANCAS.map((entry) => ({
                value: entry.code,
                label: entry.nome,
                icon: "school-outline" as const,
              })),
            ]}
            selected={presetBancasList ? "" : banca}
            onSelect={(value) => {
              setBanca(value);
              setPreset(null);
              setPresetBancasList(null);
            }}
          />
          <ChipRow
            label={t("discovery.materiaLabel")}
            options={[
              { value: "any", label: t("discovery.materiaAny"), icon: "tag-outline" as const },
              ...MATERIAS.map((entry) => ({
                value: entry.value,
                label: t(entry.labelKey),
                icon: subjectIcon(entry.value),
              })),
            ]}
            selected={materia}
            onSelect={setMateria}
          />
          <Text style={styles.label}>{t("discovery.yearLabel")}</Text>
          <Segmented
            accessibilityLabel={t("discovery.yearLabel")}
            options={[
              { value: "any", label: t("discovery.yearAny") },
              ...EXPANDED_YEARS.map((entry) => ({ value: String(entry), label: String(entry) })),
            ]}
            value={expandedYear}
            onChange={setExpandedYear}
          />
          {difficultySegmented}
          {keywordField}
        </>
      ) : source === "enem" ? (
        <>
          <Text style={styles.label}>{t("discovery.yearLabel")}</Text>
          <Segmented
            accessibilityLabel={t("discovery.yearLabel")}
            options={ENEM_YEARS.map((entry) => ({ value: String(entry), label: String(entry) }))}
            value={year}
            onChange={setYear}
          />
          <ChipRow
            label={t("discovery.disciplineLabel")}
            options={DISCIPLINES.map((entry) => ({
              value: entry.value,
              label: t(entry.labelKey),
              icon: enemAreaIcon(entry.value),
            }))}
            selected={discipline}
            onSelect={(value) => setDiscipline(value as EnemDiscipline)}
          />
          {keywordField}
        </>
      ) : unofficialSubjects.length > 0 ? (
        <>
          <ChipRow
            label={t("discovery.materiaLabel")}
            options={unofficialSubjects.map((entry) => ({
              value: entry.value,
              label: t(entry.labelKey),
              icon: subjectIcon(entry.value),
            }))}
            selected={effectiveUnofficialSubject ?? ""}
            onSelect={setUnofficialSubject}
          />
          {difficultySegmented}
          {keywordField}
        </>
      ) : (
        <>
          <ChipRow
            label={t("discovery.categoryLabel")}
            options={OPENTDB_CATEGORIES.map((entry) => ({
              value: String(entry.id),
              label: t(entry.nameKey),
              icon: "tag-outline" as const,
            }))}
            selected={categoryId}
            onSelect={setCategoryId}
          />
          {difficultySegmented}
          <Text style={styles.label}>{t("discovery.typeLabel")}</Text>
          <Segmented
            accessibilityLabel={t("discovery.typeLabel")}
            options={[
              { value: "any", label: t("discovery.typeAny") },
              { value: "multiple_choice", label: t("discovery.typeMultiple") },
              { value: "true_false", label: t("discovery.typeBoolean") },
            ]}
            value={questionType}
            onChange={setQuestionType}
          />
        </>
      )}

      <Text style={styles.label}>{t("discovery.countLabel")}</Text>
      <Segmented
        accessibilityLabel={t("discovery.countLabel")}
        options={COUNTS.map((entry) => ({ value: entry, label: entry }))}
        value={count}
        onChange={setCount}
      />
      <Text style={styles.caption}>{t("questionSearchUi.destinationNote", { destination })}</Text>
      <ChipRow
        label={t("discovery.subjectLabel")}
        options={[
          ...subjects.map((entry) => ({
            value: entry.id,
            label: entry.name,
            icon: profileSubjectIcon(entry),
          })),
          { value: NONE, label: t("discovery.subjectFreeText"), icon: "pencil-outline" as const },
        ]}
        selected={subjectId}
        onSelect={(value) => {
          setSubjectId(value);
          const picked = subjects.find((entry) => entry.id === value);
          const mapped = picked ? enemDisciplineForSubject(picked.name) : null;
          if (mapped) setDiscipline(mapped);
        }}
      />
      {subjectId === NONE ? (
        <TextField
          label={t("discovery.subjectFreeText")}
          helper={t("questionSearchUi.destinationFreeHelper", {
            destination: fallbackDestination,
          })}
          icon="bookshelf"
          value={subjectName}
          onChangeText={setSubjectName}
          placeholder={fallbackDestination}
        />
      ) : null}
      <AppButton
        label={busy ? t("discovery.searching") : t("questionSearchUi.adjustSearch")}
        icon="magnify"
        variant="primary"
        busy={busy}
        onPress={() => {
          setAdjustOpen(false);
          void runSearch(0, false);
        }}
      />
    </View>
  );

  /* Screen ---------------------------------------------------------- */

  const hasResults = candidates !== null && candidates.length > 0;
  const heroEyebrow = effectiveContext
    ? t("questionSearchUi.heroEyebrowContext", {
        context: ready.contextName ?? effectiveContext.subjectName,
        subject: effectiveContext.subjectName,
      })
    : t("questionSearchUi.heroEyebrowGeneric");

  const hero = savedInfo ? (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.practice}
      icon="check-circle-outline"
      eyebrow={heroEyebrow}
      title={t("questionSearchUi.savedTitle", { count: savedInfo.count })}
      subtitle={t("questionSearchUi.savedBody", { destination: savedInfo.destination })}
      ctaLabel={t("questionSearchUi.practiceNow")}
      secondaryCtaLabel={t("questionSearchUi.viewBank")}
      onSecondaryPress={viewBank}
      onPress={practiceNow}
      accessibilityLabel={[
        t("questionSearchUi.savedTitle", { count: savedInfo.count }),
        t("questionSearchUi.savedBody", { destination: savedInfo.destination }),
        t("questionSearchUi.practiceNow"),
      ].join(". ")}
    />
  ) : hasResults ? (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.practice}
      icon="cloud-search-outline"
      eyebrow={heroEyebrow}
      title={
        counts.fresh > 0
          ? t("questionSearchUi.heroResultsTitle", { count: counts.fresh })
          : t("questionSearchUi.heroResultsTitleNone")
      }
      subtitle={[
        t("questionSearchUi.foundCount", { count: counts.total }),
        counts.owned > 0 ? t("questionSearchUi.ownedCount", { count: counts.owned }) : null,
        t("questionSearchUi.goToDestination", { destination }),
        t("questionSearchUi.answerAfter"),
      ]
        .filter(Boolean)
        .join(" · ")}
      ctaLabel={t("questionSearchUi.heroSave", { count: counts.selected })}
      secondaryCtaLabel={t("questionSearchUi.heroAdjustSearch")}
      onSecondaryPress={() => setAdjustOpen(true)}
      onPress={() => void onSave()}
      accessibilityLabel={[
        counts.fresh > 0
          ? t("questionSearchUi.heroResultsTitle", { count: counts.fresh })
          : t("questionSearchUi.heroResultsTitleNone"),
        t("questionSearchUi.goToDestination", { destination }),
        t("questionSearchUi.heroSave", { count: counts.selected }),
      ].join(". ")}
    />
  ) : busy ? (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.practice}
      icon="cloud-search-outline"
      eyebrow={heroEyebrow}
      title={t("questionSearchUi.barSearchingTitle")}
      subtitle={t("questionSearchUi.barSearchingSub")}
      ctaLabel={t("discovery.cancelSearch")}
      onPress={() => abortRef.current?.abort()}
      accessibilityLabel={t("questionSearchUi.barSearchingTitle")}
    />
  ) : (
    <HeroCard
      testID={HERO_TEST_ID}
      area={theme.areas.practice}
      icon="cloud-search-outline"
      eyebrow={heroEyebrow}
      title={t("questionSearchUi.heroTitle")}
      subtitle={
        ready.destinationName
          ? t("questionSearchUi.heroBodyContext", { destination: ready.destinationName })
          : t("questionSearchUi.heroBodyGeneric")
      }
      ctaLabel={t("questionSearchUi.heroCta", { count: 10 })}
      secondaryCtaLabel={t("questionSearchUi.heroAdjust")}
      onSecondaryPress={() => setAdjustOpen(true)}
      onPress={searchReady}
      accessibilityLabel={[
        t("questionSearchUi.heroTitle"),
        ready.destinationName
          ? t("questionSearchUi.heroBodyContext", { destination: ready.destinationName })
          : t("questionSearchUi.heroBodyGeneric"),
        t("questionSearchUi.heroCta", { count: 10 }),
      ].join(". ")}
    />
  );

  const hidden = hiddenCounts(candidates?.length ?? 0, visibleCount, duplicates);

  return (
    <View style={styles.sections}>
      <Text style={sectionHint}>
        {hasResults || savedInfo
          ? t("questionSearchUi.subtitle")
          : t("questionSearchUi.subtitleFirst")}
      </Text>

      {hero}

      {error && !hasResults ? (
        <View style={styles.actions}>
          <Notice tone="error" icon="alert-circle-outline" text={error} />
          <AppButton
            label={t("discovery.retrySearch")}
            icon="refresh"
            variant="tonal"
            busy={busy}
            onPress={() => void runSearch(0, false, lastConfigRef.current ?? undefined)}
          />
        </View>
      ) : null}
      {error && hasResults ? (
        <Notice tone="error" icon="alert-circle-outline" text={error} />
      ) : null}

      {offline && !hasResults && !savedInfo && !busy ? (
        <EmptyState
          icon="cloud-off-outline"
          title={t("questionSearchUi.offlineTitle")}
          body={t("questionSearchUi.offlineBody")}
          actionLabel={t("questionSearchUi.offlinePractice")}
          actionIcon="play"
          onAction={practiceBank}
        />
      ) : null}

      {!hasResults && !busy ? (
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
              {t("questionSearchUi.presetsLabel")}
            </Text>
            <Text style={sectionHint}>{t("questionSearchUi.presetsHint")}</Text>
          </View>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            {presetTile({
              id: "enem",
              area: theme.areas.home,
              icon: "school-outline",
              title: t("questionSearchUi.presetEnem"),
              subtitle: t("questionSearchUi.presetEnemSub"),
            })}
            {presetTile({
              id: "vestibulares",
              area: theme.areas.study,
              icon: "bank-outline",
              title: t("questionSearchUi.presetVestibulares"),
              subtitle: t("questionSearchUi.presetVestibularesSub"),
            })}
          </View>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            {presetTile({
              id: "militares-tecnico",
              area: theme.areas.planning,
              icon: "flag-outline",
              title: t("questionSearchUi.presetMilitares"),
              subtitle: t("questionSearchUi.presetMilitaresSub"),
            })}
            {presetTile({
              id: "outra-materia",
              area: theme.areas.ai,
              icon: "tag-outline",
              title: t("questionSearchUi.presetOutra"),
              subtitle: t("questionSearchUi.presetOutraSub"),
            })}
          </View>
          <Text style={sectionHint}>{t("questionSearchUi.offlineLine")}</Text>
        </View>
      ) : null}

      {busy && !hasResults ? (
        <View
          style={styles.actions}
          accessible
          accessibilityLabel={t("discovery.searching")}
          accessibilityLiveRegion="polite"
        >
          {[64, 64, 64].map((height, index) => (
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

      {!busy && candidates !== null && candidates.length === 0 ? (
        <View style={styles.actions}>
          <EmptyState
            icon="magnify"
            title={t("discovery.noResultsTitle")}
            body={t("questionSearchUi.emptyBody")}
            actionLabel={canLoosen ? t("questionSearchUi.loosen") : t("discovery.retrySearch")}
            actionIcon="refresh"
            onAction={() =>
              canLoosen ? loosen() : void runSearch(0, false, lastConfigRef.current ?? undefined)
            }
          />
          <AppButton
            label={t("questionSearchUi.heroAdjustSearch")}
            icon="tune"
            variant="ghost"
            onPress={() => setAdjustOpen(true)}
          />
        </View>
      ) : null}

      {hasResults ? (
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
              {t("questionSearchUi.resultsLabel")}
            </Text>
            <Text style={sectionHint}>{t("questionSearchUi.resultsHint")}</Text>
          </View>
          {candidates
            .slice(0, visibleCount)
            .map((candidate, index) => candidateRow(candidate, index))}
          {hidden.hidden > 0 ? (
            <Pressable
              testID={MORE_ROW_TEST_ID}
              onPress={() => setVisibleCount((current) => current + VISIBLE_STEP)}
              accessibilityRole="button"
              accessibilityLabel={[
                t("questionSearchUi.moreRow", { count: hidden.hidden }),
                t("questionSearchUi.freshCount", { count: hidden.fresh }),
                hidden.owned > 0 ? t("questionSearchUi.ownedShort", { count: hidden.owned }) : null,
                t("questionSearchUi.moreRowSame"),
              ]
                .filter(Boolean)
                .join(". ")}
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
                <Icon name="plus" size={20} color={theme.areas.ai.onContainer} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text
                  style={{
                    color: theme.colors.onSurface,
                    fontWeight: "700",
                    fontSize: typography.body,
                  }}
                >
                  {t("questionSearchUi.moreRow", { count: hidden.hidden })}
                </Text>
                <Text style={styles.caption}>
                  {[
                    t("questionSearchUi.freshCount", { count: hidden.fresh }),
                    hidden.owned > 0
                      ? t("questionSearchUi.ownedShort", { count: hidden.owned })
                      : null,
                    t("questionSearchUi.moreRowSame"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <Icon name="chevron-right" size={20} color={theme.colors.onSurfaceMuted} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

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
