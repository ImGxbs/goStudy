/**
 * Question bank — combined redesign (Gabriel, 2026-12-22):
 * "Mas e as coisas que o usuário está estudando? Será que é
 * possível unir as melhores coisas das 3 opções".
 *
 * A (presets-first): hero centered on what the student is studying
 * (continue-watching subject/module/lesson, x/y progress, plain
 * summary, Começar in 1 tap) + one-tap intent presets.
 * B (by subject): subjects in progress first with answered x/y and
 * Continuar; every subject behind one disclosure.
 * C (search-first): search field + promoted chips + result count;
 * compact rows with Resolver visible as soon as searching.
 * All 14 filter dimensions live in one sheet with per-value
 * counts, removable applied chips, zero-result diagnosis naming
 * the culprit, and footer "Começar com 10 de N" (apply = start).
 *
 * Duplication removed: errors/favorites/saved sets have one
 * address each (preset / sheet), Nova questão and lists demoted
 * to Mais opções, most-missed detail behind the same disclosure.
 * Answers never render before an attempt (SolvePanel owns that).
 */
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState, useDeferredValue } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Difficulty, Question, QuestionType } from "@study-platform/core";
import { isMergedQuestion } from "@study-platform/discovery";
import { formatPercent } from "@study-platform/i18n";

import { subjectProgress, type ContinueWatching } from "../../catalog/auto-track-logic";
import { loadAutoTrackState, loadContinueWatching } from "../../catalog/auto-track-service";
import { trackById } from "../../catalog/catalog-logic";
import {
  activeFilterCount,
  appliedFilterChips,
  bancaForTrack,
  BANK_DEFAULT_SESSION_SIZE,
  BANK_SESSION_SIZES,
  bankPresets,
  clearFilterKey,
  drawBankSession,
  filterValueCounts,
  studyingContext,
  subjectBankRows,
  type BankPresetId,
} from "../../practice/bank-home-logic";
import { commentaryQuestionIds } from "../../refinement/refinement2b-logic";
import { CommentaryCoverageChip, useAiCache } from "../refinement/commentary";
import {
  diagnoseEmptyBank,
  EMPTY_BANK_FILTERS,
  filterBankQuestions,
  type BankFilters,
} from "../../refinement/refinement2a-logic";
import { loadStudyData } from "../../services/content-service";
import { saveQuestionCandidatesReturning } from "../../services/discovery-service";
import {
  buildSeedBank,
  isSeedQuestionId,
  loadQuestionSeedCandidates,
  mergeBankPool,
  releaseQuestionSeedMemory,
  seedCandidateToCandidate,
  type SeedBank,
} from "../../practice/question-seed-logic";
import {
  addToQuestionList,
  createQuestion,
  createQuestionList,
  deleteQuestion,
  deleteQuestionList,
  removeFromQuestionList,
  updateQuestion,
  type PracticeData,
} from "../../services/learning-service";
import {
  autoPresetName,
  filtersAreEmpty,
  removeFilterPreset,
  upsertFilterPreset,
  type FilterPreset,
} from "../../product/slice7-logic";
import { loadSlice7Settings, newSlice7Id, saveSlice7Settings } from "../../product/slice7-service";
import { logBestEffortFailure } from "../../services/diagnostics-service";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { usePreservedState } from "../../store/use-preserved-state";
import { useUiStore } from "../../store/ui-store";
import { useTheme } from "../../theme-context";
import { AccordionReveal } from "../accordion";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { FeatureCard } from "../feature-card";
import { GlassSheet, useSheetOrigin } from "../glass-sheet";
import { HeroCard } from "../hero-card";
import type { IconName } from "../icon";
import { ListRow } from "../list-row";
import { richTextPlain } from "../../services/rich-text-logic";
import { ProgressBar } from "../progress-bar";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { useScreenScroll, type MeasurableNode } from "../screen";
import { SectionFlashList } from "../section-flash-list";
import { QuestionAnnotationBar } from "./annotation";
import {
  DIFFICULTY_ICONS,
  DIFFICULTY_KEYS,
  QuestionForm,
  TYPE_ICONS,
  TYPE_KEYS,
} from "./question-form";
import { ChipRow, Notice, TextField, confirmDestructive, useLearningStyles } from "./shared";
import { QuestionMeta } from "./shared";
import { SolvePanel } from "./solve-panel";
import { profileModuleIcon, profileSubjectIcon } from "../../knowledge-web/knowledge-icons";
import {
  emptyExposureState,
  exposureForQuestion,
  type QuestionExposureState,
} from "../../practice/question-exposure-logic";
import {
  loadQuestionExposureState,
  recordShownQuestions,
} from "../../practice/question-exposure-service";

interface QuestionBankProps {
  data: PracticeData;
  run: (work: () => Promise<void>) => Promise<boolean>;
  onRecorded: () => void;
  /** Hub quick action: increments to open the new-question form. */
  openFormSignal?: number;
  /** Module home deep-link: pre-filter to one subject/module. */
  initialSubjectId?: string | null;
  initialTopicId?: string | null;
  /** R1.2 resume deep-link: open this exact question. */
  initialQuestionId?: string | null;
  /** Etiquetas A+ deep-link: pre-filter to one tag. */
  initialTagId?: string | null;
  /** Foto de questão B deep-link: pre-filter to one provenance
   * tier ("Já no banco" lands on the AI questions). */
  initialProvenanceTier?: BankFilters["provenanceTier"];
}

const ANY_STATE: BankFilters["state"] = "any";

const PRESET_ICONS: Record<BankPresetId, IconName> = {
  module: "book-open-variant",
  errors: "close-circle-outline",
  favorites: "bookmark-outline",
  banca: "bank-outline",
};

const EMPTY_DRAFT_COUNTS = {
  subjects: [],
  topics: [],
  difficulties: [],
  types: [],
  bancas: [],
  provenanceTiers: [],
  years: [],
  orgaos: [],
  cargos: [],
  areas: [],
  states: [],
  commentary: [],
  tags: [],
  bookmarked: 0,
};

export function QuestionBank({
  data,
  run,
  onRecorded,
  openFormSignal = 0,
  initialSubjectId = null,
  initialTopicId = null,
  initialQuestionId = null,
  initialTagId = null,
  initialProvenanceTier = null,
}: QuestionBankProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useLearningStyles();
  const theme = useTheme();
  const screenScroll = useScreenScroll();
  const solvingRef = useRef<MeasurableNode | null>(null);
  const locale = useUiStore((state) => state.locale);
  // R2.8: filters/search/drafts survive tab/section switches.
  const [filters, setFilters] = usePreservedState<BankFilters>("bank:filters", EMPTY_BANK_FILTERS);
  const [showForm, setShowForm] = usePreservedState("bank:showForm", false);
  const [editingId, setEditingId] = usePreservedState<string | null>("bank:editingId", null);
  const [solvingId, setSolvingId] = usePreservedState<string | null>("bank:solvingId", null);
  const [selectedListId, setSelectedListId] = usePreservedState<string | null>(
    "bank:selectedListId",
    null,
  );
  const [listName, setListName] = usePreservedState("bank:listName", "");
  const [sessionSize, setSessionSize] = usePreservedState(
    "bank:sessionSize",
    BANK_DEFAULT_SESSION_SIZE,
  );
  const [revealedNotes, setRevealedNotes] = useState<ReadonlySet<string>>(new Set());
  const [creatingList, setCreatingList] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Pilot P3: the filter sheet morphs from the Personalizar row
  // when opened from it (chip opens keep the rise); its internal
  // scroll offset gates body drag (handle always drags).
  const sheetOrigin = useSheetOrigin();
  const personalizeNodeRef = useRef<unknown>(null);
  const sheetScrollOffsetRef = useRef(0);
  const [draftFilters, setDraftFilters] = useState<BankFilters>(EMPTY_BANK_FILTERS);
  const [showAllSubjects, setShowAllSubjects] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Pilot D1: only the touched question's options animate; the
  // previously open row settles instantly.
  const [animatedQuestionId, setAnimatedQuestionId] = useState<string | null>(null);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [sessionIndex, setSessionIndex] = useState(0);
  // Exposure memory (repetition fix): questions shown but not
  // attempted rank behind unseen ones on the next draw. The
  // persistent registry (portable preference, travels in
  // .studyprofile) is loaded per profile; the in-memory map covers
  // the current mount until the async record lands.
  const exposedAtRef = useRef<Map<string, number>>(new Map());
  const [exposureState, setExposureState] = useState<QuestionExposureState>(emptyExposureState);
  const recordExposure = (questions: readonly Question[]) => {
    const now = Date.now();
    for (const question of questions) exposedAtRef.current.set(question.id, now);
    void recordShownQuestions(questions, now).then((next) => {
      if (next) setExposureState(next);
    });
  };
  useEffect(() => {
    // Seed ids are shared across profiles; never leak exposure.
    exposedAtRef.current.clear();
    setExposureState(emptyExposureState());
    let cancelled = false;
    void loadQuestionExposureState().then((state) => {
      if (!cancelled) setExposureState(state);
    });
    return () => {
      cancelled = true;
    };
  }, [data.profileId]);
  // What the student is studying (continue-watching + goal track).
  const [continueEntry, setContinueEntry] = useState<ContinueWatching | null>(null);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [lessonsProgress, setLessonsProgress] = useState<{ watched: number; total: number }>({
    watched: 0,
    total: 0,
  });
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadContinueWatching().catch(() => null),
      loadAutoTrackState().catch(() => null),
      loadStudyData().catch(() => null),
    ]).then(([entry, state, studyData]) => {
      if (cancelled) return;
      setContinueEntry(entry);
      setTrackId(state?.trackId ?? null);
      if (entry && studyData) {
        const track = state ? trackById(state.trackId) : null;
        const progress = subjectProgress(entry.subject, studyData.topics, studyData.lessons, track);
        setLessonsProgress({ watched: progress.lessonsWatched, total: progress.lessonsTotal });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [data.profileId]);

  const [presets, setPresets] = useState<FilterPreset[]>([]);
  const [presetMessage, setPresetMessage] = useState<string | null>(null);
  useEffect(() => {
    loadSlice7Settings()
      .then((settings) => setPresets(settings.filterPresets))
      .catch(() => undefined);
  }, []);
  const persistPresets = (next: FilterPreset[]) => {
    setPresets(next);
    void loadSlice7Settings()
      .then((settings) => saveSlice7Settings({ ...settings, filterPresets: next }))
      .catch((error) => logBestEffortFailure("filter_preset_save_failed", error));
  };
  const lastSignal = useRef(openFormSignal);

  const patchFilters = (patch: Partial<BankFilters>) => {
    setFilters((current) => ({ ...EMPTY_BANK_FILTERS, ...current, ...patch }));
  };
  const patchDraft = (patch: Partial<BankFilters>) =>
    setDraftFilters((current) => ({ ...EMPTY_BANK_FILTERS, ...current, ...patch }));

  useEffect(() => {
    if (openFormSignal !== lastSignal.current) {
      lastSignal.current = openFormSignal;
      if (data.subjects.length > 0) setShowForm(true);
    }
  }, [openFormSignal]);

  useEffect(() => {
    if (initialSubjectId || initialTopicId) {
      patchFilters({
        subjectId: initialSubjectId ?? filters.subjectId,
        topicId: initialTopicId ?? filters.topicId,
      });
    }
    // Deep-link props only; preserved filters otherwise win.
  }, [initialSubjectId, initialTopicId]);

  useEffect(() => {
    if (initialQuestionId) setSolvingId(initialQuestionId);
  }, [initialQuestionId]);

  useEffect(() => {
    if (initialTagId) patchFilters({ tagId: initialTagId });
    // Deep-link prop only; preserved filters otherwise win.
  }, [initialTagId]);

  useEffect(() => {
    if (initialProvenanceTier) patchFilters({ provenanceTier: initialProvenanceTier });
    // Deep-link prop only; preserved filters otherwise win.
  }, [initialProvenanceTier]);

  // Resolver/editar opens the panel above the bank home; bring it
  // into view instead of leaving the student at the tapped row.
  useEffect(() => {
    if (solvingId !== null || showForm || editingId !== null) {
      screenScroll?.scrollToField(solvingRef.current);
    }
  }, [solvingId, showForm, editingId, screenScroll]);

  // Full in-app bank (Gabriel, 2026-12-24): the embedded seed is
  // decoded lazily once and merged virtually with local questions,
  // so filters/counts/sessions expose all ~18k usable questions —
  // not only the ones already saved on this device.
  const [seedBank, setSeedBank] = useState<SeedBank | null>(null);
  const seedLoadRef = useRef<Promise<SeedBank> | null>(null);
  const loadSeedBank = () => {
    if (!seedLoadRef.current) {
      seedLoadRef.current = loadQuestionSeedCandidates().then((candidates) =>
        buildSeedBank({
          candidates,
          subjects: data.subjects,
          localQuestions: data.questions,
          profileId: data.profileId,
        }),
      );
    }
    return seedLoadRef.current;
  };
  // Leaving the bank drops the decoded seed + virtual bank
  // retention (OOM crash, 2026-12-26); returning re-decodes.
  useEffect(() => () => releaseQuestionSeedMemory(), []);

  useEffect(() => {
    seedLoadRef.current = null;
    let alive = true;
    loadSeedBank()
      .then((bank) => {
        if (alive) setSeedBank(bank);
      })
      .catch((error) => logBestEffortFailure("question_seed_load_failed", error));
    return () => {
      alive = false;
    };
    // Rebuild when local bank/subjects change (materialized seed
    // questions drop out of the virtual pool, never double-count).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.subjects, data.questions, data.profileId]);
  const pool = useMemo(
    () =>
      mergeBankPool(
        data.questions.filter(
          (question) =>
            !isMergedQuestion(
              question.prompt,
              question.type === "multiple_choice" ? question.payload.options : undefined,
            ),
        ),
        seedBank?.questions ?? [],
      ),
    [data.questions, seedBank],
  );
  const allSubjects = useMemo(
    () => [...data.subjects, ...(seedBank?.subjects ?? [])],
    [data.subjects, seedBank],
  );

  const subjectName = (id: string) => allSubjects.find((subject) => subject.id === id)?.name ?? id;
  const topicName = (id: string) => data.topics.find((topic) => topic.id === id)?.name ?? id;

  const aiCache = useAiCache();
  const cachedCommentaryIds = useMemo(
    () => commentaryQuestionIds(data.questions, aiCache),
    [data.questions, aiCache],
  );
  const context = useMemo(
    () =>
      studyingContext({
        current: continueEntry
          ? {
              subjectId: continueEntry.subject.id,
              topicId: continueEntry.topic?.id ?? null,
              lessonTitle: continueEntry.lesson.title,
              lessonsWatched: lessonsProgress.watched,
              lessonsTotal: lessonsProgress.total,
            }
          : null,
        subjects: data.subjects,
        topics: data.topics,
        questions: pool,
        attempts: data.attempts,
      }),
    [continueEntry, lessonsProgress, data, pool],
  );
  const track = trackId ? trackById(trackId) : null;
  const banca = bancaForTrack(trackId);
  const presetList = useMemo(
    () =>
      bankPresets({
        context,
        banca,
        questions: pool,
        attempts: data.attempts,
        tagAssignments: data.tagAssignments,
      }),
    [context, banca, data, pool],
  );
  const subjectRows = useMemo(
    () =>
      subjectBankRows({
        subjects: allSubjects,
        questions: pool,
        attempts: data.attempts,
        context,
      }),
    [data, context, allSubjects, pool],
  );
  // Perf: typing/search updates stay responsive; filtering runs on
  // the deferred value instead of every keystroke.
  const deferredFilters = useDeferredValue(filters);
  const visibleQuestions = useMemo(
    () =>
      filterBankQuestions(
        pool,
        data.attempts,
        data.tagAssignments,
        deferredFilters,
        cachedCommentaryIds,
      ),
    [data, pool, deferredFilters, cachedCommentaryIds],
  );
  // Perf: faceted counts are 50-100 full scans; only compute while
  // the filter sheet is actually open.
  const draftQuestions = useMemo(
    () =>
      !sheetOpen
        ? []
        : filterBankQuestions(
            pool,
            data.attempts,
            data.tagAssignments,
            draftFilters,
            cachedCommentaryIds,
          ),
    [sheetOpen, data, pool, draftFilters, cachedCommentaryIds],
  );
  const draftDiagnosis = useMemo(
    () =>
      sheetOpen && draftQuestions.length === 0 && pool.length > 0
        ? diagnoseEmptyBank(
            pool,
            data.attempts,
            data.tagAssignments,
            draftFilters,
            cachedCommentaryIds,
          )
        : null,
    [sheetOpen, draftQuestions.length, data, pool, draftFilters, cachedCommentaryIds],
  );
  const draftCounts = useMemo(
    () =>
      !sheetOpen
        ? EMPTY_DRAFT_COUNTS
        : filterValueCounts({
            questions: pool,
            attempts: data.attempts,
            tagAssignments: data.tagAssignments,
            filters: draftFilters,
            cachedCommentaryIds,
          }),
    [sheetOpen, data, pool, draftFilters, cachedCommentaryIds],
  );
  const searching = filters.search.trim().length > 0 || activeFilterCount(filters) > 0;
  const selectedList = data.questionLists.find((list) => list.id === selectedListId) ?? null;
  const listQuestionIds = new Set(
    data.questionListItems
      .filter((item) => item.listId === selectedListId)
      .map((item) => item.questionId),
  );
  const editing = data.questions.find((question) => question.id === editingId) ?? null;
  const solving = data.questions.find((question) => question.id === solvingId) ?? null;
  const inSession = sessionIds.length > 0 && solvingId !== null;

  /**
   * Materialize drawn seed questions into real local rows through
   * the normal save path (dedup + provenance), grouped by subject.
   * Returns seed-id -> saved-id; failures keep the local subset.
   */
  const materializeSeedQuestions = async (
    drawn: readonly Question[],
  ): Promise<Map<string, string>> => {
    const idMap = new Map<string, string>();
    if (!seedBank) return idMap;
    const groups = new Map<string, { seedId: string; externalId: string }[]>();
    for (const question of drawn) {
      if (!isSeedQuestionId(question.id)) continue;
      const entry = seedBank.candidateBySeedId.get(question.id);
      if (!entry) continue;
      const group = groups.get(entry.subjectName) ?? [];
      group.push({ seedId: question.id, externalId: entry.candidate.externalId });
      groups.set(entry.subjectName, group);
    }
    for (const [subjectNameValue, group] of groups) {
      const candidates = group
        .map((item) => seedBank.candidateBySeedId.get(item.seedId)?.candidate)
        .filter((candidate) => candidate !== undefined)
        .map((candidate) => seedCandidateToCandidate(candidate));
      const saved = await saveQuestionCandidatesReturning(candidates, {
        subjectId: null,
        subjectName: subjectNameValue,
        topicId: null,
        topicName: null,
      });
      for (const item of group) {
        const match = saved.find((question) =>
          question.explanation?.includes(`ref:${item.externalId}`),
        );
        if (match) idMap.set(item.seedId, match.id);
      }
    }
    return idMap;
  };

  const startSession = (sessionFilters: BankFilters, size = sessionSize) => {
    const filtered = filterBankQuestions(
      pool,
      data.attempts,
      data.tagAssignments,
      sessionFilters,
      cachedCommentaryIds,
    );
    // Fresh seed per start + exposure history: unseen questions
    // shuffle first, exposed-unattempted and answered refill
    // oldest-first — no more same first questions every session.
    const lastSeenAtById = new Map(exposedAtRef.current);
    for (const question of filtered) {
      const exposed = exposureForQuestion(exposureState, question);
      if (exposed) {
        lastSeenAtById.set(
          question.id,
          Math.max(lastSeenAtById.get(question.id) ?? 0, exposed.lastSeenAt),
        );
      }
    }
    const drawn = drawBankSession(filtered, data.attempts, size, {
      seed: `bank:${Date.now()}:${Math.random().toString(36).slice(2)}`,
      lastSeenAtById,
    });
    if (drawn.length === 0) return;
    recordExposure(drawn);
    setFilters({ ...EMPTY_BANK_FILTERS, ...sessionFilters });
    setSheetOpen(false);
    if (!drawn.some((question) => isSeedQuestionId(question.id))) {
      setSessionIds(drawn.map((question) => question.id));
      setSessionIndex(0);
      setSolvingId(drawn[0]?.id ?? null);
      return;
    }
    void run(async () => {
      const idMap = await materializeSeedQuestions(drawn);
      const ids = drawn
        .map((question) => idMap.get(question.id) ?? question.id)
        .filter((id) => !isSeedQuestionId(id));
      if (ids.length === 0) return;
      // Materialized rows replace seed ids in the pool; exposure
      // must follow the saved ids or the same questions resurface.
      recordExposure(
        ids
          .map((id) => pool.find((question) => question.id === id))
          .filter((question): question is Question => Boolean(question)),
      );
      setSessionIds(ids);
      setSessionIndex(0);
      setSolvingId(ids[0] ?? null);
      onRecorded();
    });
  };
  const advanceSession = () => {
    const next = sessionIndex + 1;
    if (next >= sessionIds.length) {
      setSessionIds([]);
      setSessionIndex(0);
      setSolvingId(null);
      return;
    }
    setSessionIndex(next);
    setSolvingId(sessionIds[next] ?? null);
  };
  const exitSession = () => {
    setSessionIds([]);
    setSessionIndex(0);
    setSolvingId(null);
  };

  // Android back closes the deepest open layer first: filter
  // sheet, session, solving panel, form, list creation, disclosure.
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      if (sheetOpen) setSheetOpen(false);
      else if (inSession) exitSession();
      else if (solvingId !== null) setSolvingId(null);
      else if (editingId !== null) setEditingId(null);
      else if (showForm) setShowForm(false);
      else if (creatingList) setCreatingList(false);
      else if (moreOpen) setMoreOpen(false);
      else return false;
      return true;
    },
    {
      enabled:
        sheetOpen ||
        inSession ||
        solvingId !== null ||
        editingId !== null ||
        showForm ||
        creatingList ||
        moreOpen,
    },
  );

  const confirmDeleteQuestion = (question: Question) =>
    confirmDestructive({
      title: t("practice.delete"),
      message: richTextPlain(question.prompt) || question.prompt,
      cancelLabel: t("practice.cancel"),
      confirmLabel: t("practice.delete"),
      onConfirm: () =>
        void run(async () => {
          await deleteQuestion(question.id);
          if (solvingId === question.id) setSolvingId(null);
          if (editingId === question.id) setEditingId(null);
        }),
    });

  const saveDraftPreset = () => {
    const name = autoPresetName(draftFilters, {
      subjectName: draftFilters.subjectId ? subjectName(draftFilters.subjectId) : null,
      topicName: draftFilters.topicId ? topicName(draftFilters.topicId) : null,
      difficultyLabel: draftFilters.difficulty ? t(DIFFICULTY_KEYS[draftFilters.difficulty]) : null,
      wrong: t("slice7.presetWrong"),
      unanswered: t("slice7.presetUnanswered"),
      bookmarked: t("slice7.presetBookmarked"),
      fallback: t("slice7.presetNameFallback"),
    });
    persistPresets(
      upsertFilterPreset(presets, {
        id: newSlice7Id(),
        name,
        filters: { ...EMPTY_BANK_FILTERS, ...draftFilters },
        createdAt: new Date().toISOString(),
      }),
    );
    setPresetMessage(t("slice7.presetsSaved", { name }));
  };

  const chipLabel = (key: keyof BankFilters, value: string): string => {
    switch (key) {
      case "subjectId":
        return subjectName(value);
      case "topicId":
        return topicName(value);
      case "difficulty":
        return t(DIFFICULTY_KEYS[value as Difficulty]);
      case "type":
        return t(TYPE_KEYS[value as QuestionType]);
      case "state":
        return t(
          value === "wrong"
            ? "refinement2.stateWrong"
            : value === "answered"
              ? "refinement2.stateAnswered"
              : "refinement2.stateUnanswered",
        );
      case "commentary":
        return t(value === "with" ? "refinement2.commentaryWith" : "refinement2.commentaryWithout");
      case "provenanceTier":
        return t(`provenance.tier.${value}`);
      case "bookmarkedOnly":
        return t("refinement2.bookmarkedOnly");
      case "tagId":
        return data.tags.find((tag) => tag.id === value)?.name ?? value;
      default:
        return value;
    }
  };

  /** Compact result row (C): prompt preview + Resolver, management
   *  behind the overflow toggle — never 5 equal buttons per card. */
  const questionRow = (question: Question, extraMeta?: string) => {
    const expanded = expandedId === question.id;
    return (
      <Card>
        {/* Keyed by id: a recycled cell must never carry another
            question's image state (RichText) into this row. The
            prefix matters: AccordionReveal below is a sibling and
            keys must be unique among siblings (duplicate-key
            warning, 2026-12-29). */}
        <RichText
          key={`prompt-${question.id}`}
          text={richTextPlain(question.prompt) || question.prompt}
          style={styles.alternative}
          numberOfLines={3}
        />
        <QuestionMeta
          question={question}
          subject={subjectName(question.subjectId)}
          extra={extraMeta}
        />
        <CommentaryCoverageChip question={question} cache={aiCache} />
        <View style={styles.rowActions}>
          <AppButton
            label={t("practice.solve")}
            icon="play"
            variant="primary"
            onPress={() => {
              setSessionIds([]);
              recordExposure([question]);
              if (!isSeedQuestionId(question.id)) {
                setSolvingId(question.id);
                return;
              }
              // Seed question: materialize into a real local row
              // first so the attempt records against SQLite.
              void run(async () => {
                const idMap = await materializeSeedQuestions([question]);
                const savedId = idMap.get(question.id);
                if (savedId) {
                  setSolvingId(savedId);
                  onRecorded();
                }
              });
            }}
          />
          {isSeedQuestionId(question.id) ? null : (
            <Chip
              label={t("bankHome.moreOptions")}
              icon="chevron-down"
              expanded={expanded}
              animateExpanded={animatedQuestionId === question.id}
              selected={expanded}
              onPress={() => {
                setAnimatedQuestionId(question.id);
                setExpandedId(expanded ? null : question.id);
              }}
            />
          )}
        </View>
        {/* Keyed by question: a recycled FlashList cell must
            never carry another row's reveal state. */}
        <AccordionReveal
          key={`reveal-${question.id}`}
          expanded={expanded}
          animate={animatedQuestionId === question.id}
          spacing={theme.spacing.sm}
        >
          <View style={styles.actions}>
            <QuestionAnnotationBar
              key={`annotations-${question.id}`}
              question={question}
              noteVisible={revealedNotes.has(question.id)}
              tags={data.tags}
              tagAssignments={data.tagAssignments}
              onChanged={onRecorded}
            />
            <View style={styles.rowActions}>
              {question.personalNote && !revealedNotes.has(question.id) ? (
                <Chip
                  label={t("refinement2.showNote")}
                  icon="note-text-outline"
                  onPress={() => setRevealedNotes((current) => new Set(current).add(question.id))}
                />
              ) : null}
              {revealedNotes.has(question.id) ? (
                <Chip
                  label={t("refinement2.hideNote")}
                  icon="eye-off-outline"
                  onPress={() =>
                    setRevealedNotes((current) => {
                      const next = new Set(current);
                      next.delete(question.id);
                      return next;
                    })
                  }
                />
              ) : null}
            </View>
            <View style={styles.actions}>
              <AppButton
                label={t("refinement2.edit")}
                icon="pencil-outline"
                variant="tonal"
                onPress={() => {
                  setEditingId(question.id);
                  setShowForm(false);
                }}
              />
              {selectedList ? (
                listQuestionIds.has(question.id) ? (
                  <AppButton
                    label={t("practice.removeFromList")}
                    icon="playlist-remove"
                    variant="tonal"
                    onPress={() =>
                      void run(() => removeFromQuestionList(selectedList.id, question.id))
                    }
                  />
                ) : (
                  <AppButton
                    label={t("practice.addToList")}
                    icon="playlist-plus"
                    variant="tonal"
                    onPress={() => void run(() => addToQuestionList(selectedList.id, question.id))}
                  />
                )
              ) : null}
              <AppButton
                label={t("practice.delete")}
                icon="trash-can-outline"
                variant="danger"
                onPress={() => confirmDeleteQuestion(question)}
              />
            </View>
          </View>
        </AccordionReveal>
      </Card>
    );
  };

  const openSheet = async (originNode?: unknown) => {
    // Measure before any await that could scroll the row away.
    await sheetOrigin.capture(originNode ?? null);
    setDraftFilters({ ...EMPTY_BANK_FILTERS, ...filters });
    setPresetMessage(null);
    // Counts must include the embedded seed, never local-only
    // totals while the seed is still decoding.
    if (!seedBank) {
      try {
        setSeedBank(await loadSeedBank());
      } catch (error) {
        logBestEffortFailure("question_seed_load_failed", error);
      }
    }
    setSheetOpen(true);
  };

  /** Sheet chip row with per-value counts; zero-count values are
   *  visible but not tappable (count known before tapping). */
  const countChipRow = (
    label: string,
    options: { value: string; label: string; count: number; icon?: IconName }[],
    selected: string | null,
    onSelect: (value: string | null) => void,
  ) =>
    options.length > 0 ? (
      <View style={styles.actions}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.rowActions}>
          <Chip
            label={t("practice.filterAll")}
            selected={selected === null}
            onPress={() => onSelect(null)}
          />
          {options.map((option) => (
            <Chip
              key={option.value}
              label={t("bankHome.filterCountValue", {
                label: option.label,
                count: option.count,
              })}
              icon={option.icon}
              selected={selected === option.value}
              onPress={
                option.count > 0 || selected === option.value
                  ? () => onSelect(selected === option.value ? null : option.value)
                  : undefined
              }
            />
          ))}
        </View>
      </View>
    ) : null;

  // Pilot P3 unification: the old full-screen Modal slide is a
  // GlassSheet now — same filters/CTA, but it morphs from the
  // Personalizar row, drags closed from the handle (body only at
  // scroll top), dematerializes the island and rides the cheap
  // material while moving. Tall sheet: 94% height, internal
  // scroll bounded by the shell.
  const sheet = (
    <GlassSheet
      visible={sheetOpen}
      onClose={() => setSheetOpen(false)}
      closeLabel={t("ui.close")}
      origin={sheetOrigin.origin}
      recaptureOrigin={sheetOrigin.recapture}
      scrollOffsetRef={sheetScrollOffsetRef}
      style={{ height: "94%", maxHeight: "94%" }}
    >
      <View style={sheetStyles.root}>
        <SectionHeader
          title={t("bankHome.personalize")}
          subtitle={t("bankHome.personalizeSubtitle")}
          icon="filter-variant"
          actionLabel={t("ui.close")}
          onAction={() => setSheetOpen(false)}
        />
        {appliedFilterChips(draftFilters).length > 0 ? (
          <View style={styles.rowActions}>
            {appliedFilterChips(draftFilters).map((chip) => (
              <Chip
                key={chip.key}
                label={chipLabel(chip.key, chip.value)}
                icon="close"
                tone="primary"
                accessibilityLabel={t("bankHome.removeFilter", {
                  label: chipLabel(chip.key, chip.value),
                })}
                onPress={() => setDraftFilters(clearFilterKey(draftFilters, chip.key))}
              />
            ))}
            <Chip
              label={t("bankHome.clearAll")}
              icon="filter-off"
              onPress={() =>
                setDraftFilters({ ...EMPTY_BANK_FILTERS, search: draftFilters.search })
              }
            />
          </View>
        ) : null}
        {/* flex:1 pins the start CTA to the sheet bottom; without it
            a short filter list leaves a giant empty area under it. */}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.sections, { paddingBottom: theme.spacing.md }]}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={(event) => {
            sheetScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
          }}
        >
          {countChipRow(
            t("practice.filterSubject"),
            draftCounts.subjects.map((entry) => ({
              value: entry.value,
              label: subjectName(entry.value),
              icon: profileSubjectIcon({ name: subjectName(entry.value) }),
              count: entry.count,
            })),
            draftFilters.subjectId,
            (subjectId) => patchDraft({ subjectId, topicId: null }),
          )}
          {draftFilters.subjectId
            ? countChipRow(
                t("practice.filterTopic"),
                data.topics
                  .filter((topic) => topic.subjectId === draftFilters.subjectId)
                  .map((topic) => ({
                    value: topic.id,
                    label: topic.name,
                    // From the one-pass faceted counts; this used
                    // to run a full 18k filter scan per topic on
                    // every render.
                    count: draftCounts.topics.find((entry) => entry.value === topic.id)?.count ?? 0,
                    icon: profileModuleIcon(subjectName(draftFilters.subjectId ?? ""), topic.name),
                  })),
                draftFilters.topicId,
                (topicId) => patchDraft({ topicId }),
              )
            : null}
          {countChipRow(
            t("refinement2.filterState"),
            draftCounts.states.map((entry) => ({
              value: entry.value,
              label: chipLabel("state", entry.value),
              count: entry.count,
            })),
            draftFilters.state === "any" ? null : draftFilters.state,
            (state) => patchDraft({ state: (state ?? "any") as BankFilters["state"] }),
          )}
          {countChipRow(
            t("practice.filterDifficulty"),
            draftCounts.difficulties.map((entry) => ({
              value: entry.value,
              label: t(DIFFICULTY_KEYS[entry.value as Difficulty]),
              count: entry.count,
              icon: DIFFICULTY_ICONS[entry.value as Difficulty],
            })),
            draftFilters.difficulty,
            (difficulty) => patchDraft({ difficulty: difficulty as Difficulty | null }),
          )}
          {countChipRow(
            t("refinement2.filterBanca"),
            draftCounts.bancas.map((entry) => ({
              value: entry.value,
              label: entry.value,
              count: entry.count,
              icon: "bank-outline" as const,
            })),
            draftFilters.banca,
            (bancaValue) => patchDraft({ banca: bancaValue }),
          )}
          {countChipRow(
            t("provenance.filterOrigin"),
            draftCounts.provenanceTiers.map((entry) => ({
              value: entry.value,
              label: t(`provenance.tier.${entry.value}`),
              count: entry.count,
              icon:
                entry.value === "official"
                  ? ("bank-outline" as const)
                  : entry.value === "unofficial"
                    ? ("alert-outline" as const)
                    : entry.value === "ai"
                      ? ("robot-outline" as const)
                      : ("account-outline" as const),
            })),
            draftFilters.provenanceTier,
            (provenanceTier) =>
              patchDraft({
                provenanceTier: provenanceTier as BankFilters["provenanceTier"],
              }),
          )}
          {countChipRow(
            t("refinement2.filterYear"),
            draftCounts.years.map((entry) => ({
              value: entry.value,
              label: entry.value,
              count: entry.count,
              icon: "calendar" as const,
            })),
            draftFilters.examYear ? String(draftFilters.examYear) : null,
            (year) => patchDraft({ examYear: year ? Number(year) : null }),
          )}
          {countChipRow(
            t("refinement2.filterOrgao"),
            draftCounts.orgaos.map((entry) => ({
              value: entry.value,
              label: entry.value,
              count: entry.count,
              icon: "bank-outline" as const,
            })),
            draftFilters.orgao,
            (orgao) => patchDraft({ orgao }),
          )}
          {countChipRow(
            t("refinement2.filterCargo"),
            draftCounts.cargos.map((entry) => ({
              value: entry.value,
              label: entry.value,
              count: entry.count,
              icon: "briefcase-outline" as const,
            })),
            draftFilters.cargo,
            (cargo) => patchDraft({ cargo }),
          )}
          {countChipRow(
            t("refinement2.filterArea"),
            draftCounts.areas.map((entry) => ({
              value: entry.value,
              label: entry.value,
              count: entry.count,
              icon: "shape-outline" as const,
            })),
            draftFilters.area,
            (area) => patchDraft({ area }),
          )}
          {countChipRow(
            t("practice.filterType"),
            draftCounts.types.map((entry) => ({
              value: entry.value,
              label: t(TYPE_KEYS[entry.value as QuestionType]),
              count: entry.count,
              icon: TYPE_ICONS[entry.value as QuestionType],
            })),
            draftFilters.type,
            (type) => patchDraft({ type: type as QuestionType | null }),
          )}
          {countChipRow(
            t("refinement2.filterCommentary"),
            draftCounts.commentary.map((entry) => ({
              value: entry.value,
              label: chipLabel("commentary", entry.value),
              count: entry.count,
              icon: "comment-text-outline" as const,
            })),
            draftFilters.commentary === "any" ? null : draftFilters.commentary,
            (commentary) =>
              patchDraft({ commentary: (commentary ?? "any") as BankFilters["commentary"] }),
          )}
          {countChipRow(
            t("refinement2.filterTag"),
            draftCounts.tags.map((entry) => ({
              value: entry.value,
              label: data.tags.find((tag) => tag.id === entry.value)?.name ?? entry.value,
              count: entry.count,
              icon: "tag-outline" as const,
            })),
            draftFilters.tagId,
            (tagId) => patchDraft({ tagId }),
          )}
          <View style={styles.rowActions}>
            <Chip
              label={t("bankHome.filterCountValue", {
                label: t("refinement2.bookmarkedOnly"),
                count: draftCounts.bookmarked,
              })}
              icon={draftFilters.bookmarkedOnly ? "bookmark" : "bookmark-outline"}
              selected={draftFilters.bookmarkedOnly}
              accessibilityRole="switch"
              onPress={() => patchDraft({ bookmarkedOnly: !draftFilters.bookmarkedOnly })}
            />
          </View>
          <SectionHeader title={t("bankHome.savedPresets")} icon="bookmark-multiple-outline" />
          {presets.length === 0 ? (
            <Text style={styles.body}>{t("slice7.presetsEmpty")}</Text>
          ) : (
            <View style={styles.rowActions}>
              {presets.map((preset) => (
                <View
                  key={preset.id}
                  style={[styles.rowActions, { flexShrink: 1, maxWidth: "100%" }]}
                >
                  <Chip
                    label={preset.name}
                    icon="filter-variant"
                    selected={JSON.stringify(draftFilters) === JSON.stringify(preset.filters)}
                    onPress={() => setDraftFilters({ ...EMPTY_BANK_FILTERS, ...preset.filters })}
                  />
                  <Chip
                    label={t("practice.delete")}
                    icon="trash-can-outline"
                    accessibilityLabel={t("slice7.presetDelete", { name: preset.name })}
                    onPress={() => persistPresets(removeFilterPreset(presets, preset.id))}
                  />
                </View>
              ))}
            </View>
          )}
          <AppButton
            label={t("bankHome.savePreset")}
            icon="bookmark-plus-outline"
            variant="tonal"
            disabled={filtersAreEmpty(draftFilters)}
            onPress={saveDraftPreset}
          />
          {presetMessage ? (
            <Text
              testID="bank-results-count"
              style={styles.caption}
              accessibilityLiveRegion="polite"
            >
              {presetMessage}
            </Text>
          ) : null}
        </ScrollView>
        {draftQuestions.length === 0 ? (
          <View style={styles.actions}>
            <Notice
              origin="static"
              tone="warning"
              icon="filter-off"
              text={
                draftDiagnosis?.culprit
                  ? t(`refinement2.emptyFilter.${draftDiagnosis.culprit}`)
                  : t("bankHome.noResults")
              }
            />
            {draftDiagnosis?.culprit ? (
              <AppButton
                label={t("bankHome.broaden")}
                icon="filter-off"
                variant="tonal"
                onPress={() =>
                  setDraftFilters(
                    clearFilterKey(draftFilters, draftDiagnosis.culprit as keyof BankFilters),
                  )
                }
              />
            ) : null}
          </View>
        ) : (
          <AppButton
            label={
              draftQuestions.length > sessionSize
                ? t("bankHome.startWith", { size: sessionSize, total: draftQuestions.length })
                : t("bankHome.startWithAll", { total: draftQuestions.length })
            }
            icon="play"
            variant="primary"
            onPress={() => startSession(draftFilters)}
          />
        )}
      </View>
    </GlassSheet>
  );

  const heroSummary = context
    ? [
        track ? track.name[locale] : null,
        context.unansweredCount > 0
          ? t("bankHome.summaryUnanswered", { count: context.unansweredCount })
          : t("bankHome.summaryAll", { count: context.questionCount }),
      ]
        .filter(Boolean)
        .join(" · ")
    : t("bankHome.heroGoalSubtitle");
  const inProgressRows = subjectRows.filter((row) => row.inProgress);
  const baseSubjectRows =
    inProgressRows.length > 0 ? inProgressRows.slice(0, 4) : subjectRows.slice(0, 4);
  const baseSubjectIds = new Set(baseSubjectRows.map((row) => row.subjectId));
  const extraSubjectRows = subjectRows.filter((row) => !baseSubjectIds.has(row.subjectId));
  // Pilot D1: base subject rows stay mounted; the remaining
  // rows are the accordion content (measured-height reveal),
  // instead of the shown-rows slice swapping dry.
  const subjectRow = (row: (typeof subjectRows)[number]) => {
    const rowLabel = [row.subjectName, t("bankHome.continue")].join(". ");
    return (
      <Card key={row.subjectId}>
        <ListRow
          icon={profileSubjectIcon({ name: row.subjectName })}
          label={row.subjectName}
          subtitle={
            row.currentTopicName ??
            t("bankHome.answeredProgress", {
              answered: row.answeredCount,
              total: row.questionCount,
            })
          }
          value={
            row.currentTopicName
              ? t("bankHome.answeredProgress", {
                  answered: row.answeredCount,
                  total: row.questionCount,
                })
              : undefined
          }
          selected={row.current}
          accessibilityLabel={rowLabel}
          onPress={
            row.questionCount > 0
              ? () =>
                  startSession({
                    ...EMPTY_BANK_FILTERS,
                    subjectId: row.subjectId,
                    state: (row.answeredCount < row.questionCount
                      ? "unanswered"
                      : "any") as BankFilters["state"],
                  })
              : undefined
          }
        />
        <ProgressBar
          value={row.fraction}
          accessibilityLabel={t("bankHome.answeredProgress", {
            answered: row.answeredCount,
            total: row.questionCount,
          })}
        />
      </Card>
    );
  };

  // Search results are the virtualized rows (FlashList): the full
  // filtered set scrolls with only the visible window mounted —
  // no manual "show more" window over the ~18k bank. Everything
  // above (hero, presets, subjects, search) is the list header,
  // the demoted creation/lists block is the footer, so order and
  // visual identity match the old ScrollView exactly.
  const resultRows = searching ? visibleQuestions : [];
  return (
    <>
      <SectionFlashList
        data={resultRows}
        keyExtractor={(question) => question.id}
        renderItem={(question) => questionRow(question)}
        extraData={{ expandedId, revealedNotes, aiCache, data }}
        header={
          <View style={styles.sections}>
            <SectionHeader title={t("practice.bankTitle")} icon="help-circle-outline" />

            <View
              ref={(node) => {
                solvingRef.current = node as unknown as MeasurableNode | null;
              }}
              style={styles.sections}
            >
              {editing ? (
                <QuestionForm
                  key={editing.id}
                  subjects={data.subjects}
                  topics={data.topics}
                  initial={editing}
                  onCancel={() => setEditingId(null)}
                  onSubmit={async (input) => {
                    const ok = await run(async () => {
                      await updateQuestion(editing.id, input);
                    });
                    if (ok) setEditingId(null);
                    return ok;
                  }}
                />
              ) : showForm ? (
                <QuestionForm
                  subjects={data.subjects}
                  topics={data.topics}
                  onCancel={() => setShowForm(false)}
                  onSubmit={async (input) => {
                    const ok = await run(async () => {
                      await createQuestion(input);
                    });
                    if (ok) setShowForm(false);
                    return ok;
                  }}
                />
              ) : null}

              {solving ? (
                <View style={styles.sections}>
                  {inSession ? (
                    <View style={styles.actions}>
                      <Text style={styles.label} accessibilityLiveRegion="polite">
                        {t("bankHome.sessionProgress", {
                          current: sessionIndex + 1,
                          total: sessionIds.length,
                        })}
                      </Text>
                      <ProgressBar
                        value={(sessionIndex + 1) / sessionIds.length}
                        accessibilityLabel={t("bankHome.sessionProgress", {
                          current: sessionIndex + 1,
                          total: sessionIds.length,
                        })}
                      />
                    </View>
                  ) : null}
                  <SolvePanel
                    key={solving.id}
                    question={solving}
                    subjectName={subjectName(solving.subjectId)}
                    topicName={solving.topicId ? topicName(solving.topicId) : null}
                    onRecorded={onRecorded}
                    onClose={inSession ? advanceSession : () => setSolvingId(null)}
                  />
                  {inSession ? (
                    <AppButton
                      label={t("bankHome.exitSession")}
                      icon="close"
                      variant="ghost"
                      onPress={exitSession}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* A — what you're studying, 1 tap to question 1. */}
            {data.subjects.length === 0 ? (
              <Card>
                <Notice
                  tone="warning"
                  icon="book-open"
                  text={t("practice.needSubjectHint")}
                  origin="static"
                />
                <AppButton
                  label={t("practice.goToStudy")}
                  icon="book-open"
                  variant="primary"
                  onPress={() => router.navigate("/study")}
                />
              </Card>
            ) : (
              <>
                <HeroCard
                  area={theme.areas.practice}
                  icon={
                    context
                      ? context.topicName
                        ? profileModuleIcon(context.subjectName, context.topicName)
                        : profileSubjectIcon({ name: context.subjectName })
                      : "book-open-variant"
                  }
                  eyebrow={context ? t("bankHome.studyingEyebrow") : t("bankHome.goalEyebrow")}
                  title={
                    context
                      ? [context.subjectName, context.topicName].filter(Boolean).join(" · ")
                      : t("bankHome.heroGoalTitle")
                  }
                  subtitle={
                    context?.lessonTitle ? `${context.lessonTitle} · ${heroSummary}` : heroSummary
                  }
                  badgeLabel={
                    context && context.lessonsTotal > 0
                      ? t("bankHome.lessonsProgress", {
                          watched: context.lessonsWatched,
                          total: context.lessonsTotal,
                        })
                      : undefined
                  }
                  badgeIcon="play-circle-outline"
                  progress={
                    context && context.lessonsTotal > 0
                      ? {
                          value: context.fraction,
                          label: t("bankHome.lessonsProgress", {
                            watched: context.lessonsWatched,
                            total: context.lessonsTotal,
                          }),
                        }
                      : undefined
                  }
                  ctaLabel={context && context.questionCount > 0 ? t("bankHome.start") : undefined}
                  onPress={
                    context && context.questionCount > 0
                      ? () =>
                          startSession({
                            ...EMPTY_BANK_FILTERS,
                            subjectId: context.subjectId,
                            topicId: context.topicId,
                            state: context.unansweredCount > 0 ? "unanswered" : "any",
                          })
                      : undefined
                  }
                />
                <ChipRow
                  label={t("bankHome.sessionSize")}
                  options={BANK_SESSION_SIZES.map((size) => ({
                    value: String(size),
                    label: String(size),
                  }))}
                  selected={String(sessionSize)}
                  onSelect={(value) => setSessionSize(Number(value))}
                />
                {pool.length === 0 ? (
                  <EmptyState
                    icon="help-circle-outline"
                    title={t("practice.bankTitle")}
                    body={t("bankHome.emptyBank")}
                    actionLabel={t("bankHome.goStudy")}
                    onAction={() => router.navigate("/study")}
                  />
                ) : (
                  <>
                    {baseSubjectRows.map(subjectRow)}
                    <AccordionReveal
                      expanded={showAllSubjects}
                      spacing={theme.spacing.md}
                      contentStyle={{ gap: theme.spacing.md }}
                    >
                      {extraSubjectRows.map(subjectRow)}
                    </AccordionReveal>
                    {extraSubjectRows.length > 0 ? (
                      <AppButton
                        label={t(
                          showAllSubjects ? "bankHome.hideSubjects" : "bankHome.showAllSubjects",
                        )}
                        icon="chevron-down"
                        expanded={showAllSubjects}
                        variant="ghost"
                        onPress={() => setShowAllSubjects(!showAllSubjects)}
                      />
                    ) : null}

                    {/* C — search + promoted chips + compact results. */}
                    <TextField
                      value={filters.search}
                      onChangeText={(search) => patchFilters({ search })}
                      testID="bank-search"
                      label={t("bankHome.searchPlaceholder")}
                      placeholder={t("practice.searchPlaceholder")}
                      icon="magnify"
                    />
                    <View style={styles.rowActions}>
                      <Chip
                        label={
                          filters.subjectId
                            ? subjectName(filters.subjectId)
                            : t("practice.filterSubject")
                        }
                        icon={
                          filters.subjectId
                            ? profileSubjectIcon({ name: subjectName(filters.subjectId) })
                            : "book-open"
                        }
                        selected={filters.subjectId !== null}
                        onPress={() => void openSheet()}
                      />
                      <Chip
                        label={
                          filters.state !== ANY_STATE
                            ? chipLabel("state", filters.state)
                            : t("refinement2.filterState")
                        }
                        icon="check-circle-outline"
                        selected={filters.state !== ANY_STATE}
                        onPress={() => void openSheet()}
                      />
                      <Chip
                        label={
                          filters.difficulty
                            ? t(DIFFICULTY_KEYS[filters.difficulty])
                            : t("practice.filterDifficulty")
                        }
                        icon={DIFFICULTY_ICONS.medium}
                        selected={filters.difficulty !== null}
                        onPress={() => void openSheet()}
                      />
                      <Chip
                        label={
                          activeFilterCount(filters) > 0
                            ? t("bankHome.filtersCount", { count: activeFilterCount(filters) })
                            : t("bankHome.filters")
                        }
                        icon="filter-variant"
                        selected={activeFilterCount(filters) > 0}
                        onPress={() => void openSheet()}
                      />
                    </View>
                    {appliedFilterChips(filters).length > 0 ? (
                      <View style={styles.rowActions}>
                        {appliedFilterChips(filters).map((chip) => (
                          <Chip
                            key={chip.key}
                            label={chipLabel(chip.key, chip.value)}
                            icon="close"
                            selected
                            accessibilityLabel={t("bankHome.removeFilter", {
                              label: chipLabel(chip.key, chip.value),
                            })}
                            onPress={() => setFilters(clearFilterKey(filters, chip.key))}
                          />
                        ))}
                        <Chip
                          label={t("bankHome.clearAll")}
                          icon="filter-off"
                          onPress={() => setFilters(EMPTY_BANK_FILTERS)}
                        />
                      </View>
                    ) : null}
                    <View
                      ref={(node) => {
                        personalizeNodeRef.current = node;
                      }}
                    >
                      <ListRow
                        icon="filter-variant"
                        label={t("bankHome.personalize")}
                        subtitle={t("bankHome.personalizeSubtitle")}
                        value={
                          activeFilterCount(filters) > 0
                            ? String(activeFilterCount(filters))
                            : undefined
                        }
                        onPress={() => void openSheet(personalizeNodeRef.current)}
                      />
                    </View>
                    {searching ? (
                      visibleQuestions.length === 0 ? (
                        <View style={styles.actions}>
                          <Notice
                            tone="warning"
                            icon="filter-off"
                            text={t("bankHome.noResults")}
                            origin="static"
                          />
                          <AppButton
                            label={t("bankHome.clearAll")}
                            icon="filter-off"
                            variant="tonal"
                            onPress={() => setFilters(EMPTY_BANK_FILTERS)}
                          />
                        </View>
                      ) : (
                        <Text style={styles.caption} accessibilityLiveRegion="polite">
                          {t("bankHome.resultsCount", { count: visibleQuestions.length })}
                        </Text>
                      )
                    ) : null}
                  </>
                )}
              </>
            )}
          </View>
        }
        footer={
          <View style={styles.sections}>
            {/* Demoted: creation, most-missed detail, lists — one address. */}
            <ListRow
              icon="dots-horizontal"
              label={t("bankHome.moreOptions")}
              subtitle={[t("bankHome.newQuestionHint"), t("bankHome.listsHint")].join(" · ")}
              expanded={moreOpen}
              onPress={() => setMoreOpen(!moreOpen)}
            />
            <AccordionReveal expanded={moreOpen} spacing={theme.spacing.md}>
              <View style={styles.sections}>
                {data.subjects.length > 0 && !showForm && !editing ? (
                  <AppButton
                    label={t("practice.newQuestion")}
                    icon="plus"
                    variant="tonal"
                    onPress={() => setShowForm(true)}
                  />
                ) : null}
                <SectionHeader title={t("practice.mostMissedTitle")} icon="trending-down" />
                {data.mostMissed.length === 0 ? (
                  <Notice
                    tone="success"
                    icon="check-circle"
                    text={t("practice.mostMissedEmpty")}
                    origin="static"
                  />
                ) : (
                  data.mostMissed.map((entry) => (
                    <View key={entry.question.id}>
                      {questionRow(
                        entry.question,
                        t("practice.mostMissedMeta", {
                          incorrect: entry.incorrect,
                          attempts: entry.attempts,
                          rate: formatPercent(entry.missRate, locale),
                        }),
                      )}
                    </View>
                  ))
                )}
                <SectionHeader title={t("practice.listsTitle")} icon="format-list-bulleted" />
                <Card>
                  <TextField
                    value={listName}
                    onChangeText={setListName}
                    label={t("practice.listsTitle")}
                    placeholder={t("practice.listNamePlaceholder")}
                    icon="playlist-plus"
                  />
                  <AppButton
                    label={t("practice.createList")}
                    icon="plus"
                    variant="tonal"
                    busy={creatingList}
                    disabled={!listName.trim()}
                    onPress={() =>
                      void (async () => {
                        setCreatingList(true);
                        try {
                          await run(async () => {
                            if (!listName.trim()) return;
                            await createQuestionList(listName);
                            setListName("");
                          });
                        } finally {
                          setCreatingList(false);
                        }
                      })()
                    }
                  />
                  {data.questionLists.length === 0 ? (
                    <Text style={styles.body}>{t("practice.noLists")}</Text>
                  ) : (
                    data.questionLists.map((list) => {
                      const members = data.questionListItems.filter(
                        (item) => item.listId === list.id,
                      );
                      const isSelected = selectedListId === list.id;
                      return (
                        <View key={list.id} style={styles.actions}>
                          <ListRow
                            icon="playlist-check"
                            label={list.name}
                            value={t("practice.listCount", { count: members.length })}
                            selected={isSelected}
                            accessibilityLabel={[t("practice.selectList"), list.name].join(": ")}
                            onPress={() => setSelectedListId(isSelected ? null : list.id)}
                          />
                          <View style={styles.rowActions}>
                            {members.length > 0 ? (
                              <AppButton
                                label={t("bankHome.start")}
                                icon="play"
                                compact
                                variant="tonal"
                                onPress={() => {
                                  const ids = members
                                    .map((item) => item.questionId)
                                    .filter((id) => data.questions.some((q) => q.id === id));
                                  if (ids.length === 0) return;
                                  setSessionIds(ids.slice(0, sessionSize));
                                  setSessionIndex(0);
                                  setSolvingId(ids[0] ?? null);
                                }}
                              />
                            ) : null}
                            <AppButton
                              label={t("practice.delete")}
                              icon="trash-can-outline"
                              compact
                              variant="danger"
                              onPress={() =>
                                confirmDestructive({
                                  title: t("practice.delete"),
                                  message: list.name,
                                  cancelLabel: t("practice.cancel"),
                                  confirmLabel: t("practice.delete"),
                                  onConfirm: () =>
                                    void run(async () => {
                                      await deleteQuestionList(list.id);
                                      if (selectedListId === list.id) setSelectedListId(null);
                                    }),
                                })
                              }
                            />
                          </View>
                          {isSelected ? (
                            members.length === 0 ? (
                              <Notice
                                tone="primary"
                                icon="information-outline"
                                text={t("practice.listEmpty")}
                              />
                            ) : (
                              members.map((item) => {
                                const question = data.questions.find(
                                  (q) => q.id === item.questionId,
                                );
                                if (!question) return null;
                                return (
                                  <View key={item.id} style={styles.subCard}>
                                    <ListRow
                                      icon={TYPE_ICONS[question.type]}
                                      label={richTextPlain(question.prompt) || question.prompt}
                                    />
                                    <AppButton
                                      label={t("practice.removeFromList")}
                                      icon="playlist-remove"
                                      variant="tonal"
                                      onPress={() =>
                                        void run(() => removeFromQuestionList(list.id, question.id))
                                      }
                                    />
                                  </View>
                                );
                              })
                            )
                          ) : null}
                        </View>
                      );
                    })
                  )}
                </Card>
              </View>
            </AccordionReveal>
          </View>
        }
      />
      {sheet}
    </>
  );
}

const sheetStyles = StyleSheet.create({
  root: { flex: 1, gap: 12 },
});
