/**
 * Buscar C+ · grade de tipos (Gabriel chose C, approved C+,
 * 2026-12-29), replacing the 0.1 search form (title said four
 * times, button-to-search, results that dropped you on a list):
 *  1. Hero field focused on open, searches while typing
 *     (debounced, accent-insensitive), clear ×, no button.
 *  2. Hero "Comece por aqui" first — current module > subject >
 *     matching module, 1 tap to the destination. No term: the
 *     current module + recents + the profile grade, never empty.
 *  3. 2×N vivid grade per type with the real count and the best
 *     item previewed inside the card; empty types are quiet
 *     lines, not dead cards. Subjects live in the grade.
 *  4. Tapping a type filters to that type only; chips on top
 *     switch type without going back, back keeps the term, and
 *     tapping an item opens its destination directly (note,
 *     flashcard, task and module deep-links included).
 *  5. Pinned bar above the island (Ver tudo / total / Limpar),
 *     focus-owned + pathname /study — never leaks. Island and
 *     Responder untouched; glass only on the floating bar.
 * Inviolable: questions by statement only, flashcards by front
 * only, unofficial seal kept — answers never before attempting.
 */
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";

import {
  isUnofficialQuestion,
  questionSourceName,
  type Lesson,
  type ProvenanceTier,
} from "@study-platform/core";
import type { GlobalSearchResults } from "@study-platform/db";
import type { AreaTokens } from "@study-platform/theme";

import { durationParts } from "../../catalog/auto-track-logic";
import { usePressMotion } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import {
  globalSearch,
  loadSearchRecents,
  saveSearchRecents,
} from "../../refinement/refinement2d-service";
import { plainSnippet } from "../../refinement/refinement2d-logic";
import { usePreservedState } from "../../store/use-preserved-state";
import type { QuestionChrome } from "../../store/ui-store";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { notifyKeyboardChromeFocus } from "../../ux/keyboard-chrome";
import { Text } from "../app-text";
import { AppButton } from "../app-button";
import { CardRow } from "../hub";
import { Chip } from "../chip";
import { EmptyState } from "../empty-state";
import { FUNCTIONAL_GLASS } from "../glass-logic";
import { GlassSurface } from "../glass-surface";
import { GlassIconTile, GradientSurface } from "../gradient-surface";
import { HeroCard } from "../hero-card";
import { Icon, type IconName } from "../icon";
import { useScreenBottomBar } from "../screen";
import { useOwnedQuestionChrome } from "../use-owned-question-chrome";
import {
  mergeSearchPage,
  parseSearchRecents,
  partitionSearchTypes,
  pushSearchRecent,
  searchBarAction,
  searchSuggestions,
  selectSearchHero,
  totalSearchCount,
  SEARCH_PAGE_SIZE,
  SEARCH_TYPE_ORDER,
  type CurrentStudyContext,
  type SearchFilter,
  type SearchType,
} from "./search-logic";

const TYPE_ICONS: Record<SearchType, IconName> = {
  lessons: "play-box-multiple",
  questions: "help-circle-outline",
  modules: "file-tree",
  subjects: "book-open",
  notes: "note-text-outline",
  flashcards: "cards-outline",
  tasks: "calendar-check-outline",
};

const TYPE_LABEL_KEYS: Record<SearchType, string> = {
  lessons: "refinement2d.groupLessons",
  questions: "refinement2d.groupQuestions",
  modules: "refinement2d.groupModules",
  subjects: "refinement2d.groupSubjects",
  notes: "refinement2d.groupNotes",
  flashcards: "refinement2d.groupFlashcards",
  tasks: "refinement2d.groupTasks",
};

const FIELD_TEST_ID = "search-field";
const CLEAR_TEST_ID = "search-clear";
const HERO_TEST_ID = "search-hero";
const BACK_TEST_ID = "search-back-to-grade";
const DOT = " · ";
const itemKey = (type: SearchType, key: string) => `${type}:${key}`;
const itemTestId = (type: SearchType, key: string) => `search-item-${type}-${key}`;
const typeTestId = (type: SearchType) => `search-type-${type}`;

interface SearchItem {
  key: string;
  title: string;
  meta: string;
  onPress: () => void;
}

export interface GlobalSearchSectionProps {
  /** Continue-watching context for the hero/suggestions. */
  current: CurrentStudyContext | null;
  /** Subject lessons, optionally focused on one module. */
  onOpenSubject: (subjectId: string, focusModuleName?: string | null) => void;
  /** Lesson opens in the player directly. */
  onOpenLesson: (lesson: Lesson) => void;
}

export function GlobalSearchSection({
  current,
  onOpenSubject,
  onOpenLesson,
}: GlobalSearchSectionProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  // Term + filter survive leaving to a destination and coming
  // back (session preserved state, like other sections).
  const [query, setQuery] = usePreservedState("search:query", "");
  const [filter, setFilter] = usePreservedState<SearchFilter | null>("search:filter", null);
  const [results, setResults] = useState<GlobalSearchResults | null>(null);
  const [recents, setRecents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const seqRef = useRef(0);
  const allOffsetRef = useRef(0);
  const firstFetchRef = useRef(true);

  const areas: Record<SearchType, AreaTokens> = {
    lessons: theme.areas.study,
    questions: theme.areas.practice,
    modules: theme.areas.ai,
    subjects: theme.areas.home,
    notes: theme.areas.settings,
    flashcards: theme.areas.planning,
    tasks: theme.areas.planning,
  };

  useEffect(() => {
    let cancelled = false;
    loadSearchRecents()
      .then((raw) => {
        if (!cancelled) setRecents(parseSearchRecents(raw));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const rememberTerm = useCallback((term: string) => {
    if (!term.trim()) return;
    setRecents((previous) => {
      const next = pushSearchRecent(previous, term);
      void saveSearchRecents(next).catch(() => undefined);
      return next;
    });
  }, []);

  const fetchPage = useCallback(async (term: string) => {
    const seq = ++seqRef.current;
    setBusy(true);
    try {
      const page = await globalSearch(term, SEARCH_PAGE_SIZE, 0);
      if (seq !== seqRef.current) return;
      if (!page) {
        setFailed(true);
        return;
      }
      allOffsetRef.current = 0;
      setResults(page);
      setFailed(false);
    } catch {
      if (seq === seqRef.current) setFailed(true);
    } finally {
      if (seq === seqRef.current) setBusy(false);
    }
  }, []);

  // Search while typing: short debounce, first load immediate
  // (profile overview), stale results stay visible while typing.
  useEffect(() => {
    const delay = firstFetchRef.current ? 0 : 250;
    firstFetchRef.current = false;
    const timer = setTimeout(() => void fetchPage(query), delay);
    return () => clearTimeout(timer);
  }, [query, fetchPage]);

  const loadMore = useCallback(async () => {
    if (!results || !filter || busy) return;
    const seq = ++seqRef.current;
    const offset =
      filter === "all" ? allOffsetRef.current + SEARCH_PAGE_SIZE : results[filter].length;
    setBusy(true);
    try {
      const page = await globalSearch(
        query,
        SEARCH_PAGE_SIZE,
        offset,
        filter === "all" ? undefined : filter,
      );
      if (seq !== seqRef.current || !page) return;
      if (filter === "all") allOffsetRef.current = offset;
      setResults((previous) => (previous ? mergeSearchPage(previous, page, filter) : page));
    } catch {
      if (seq === seqRef.current) setFailed(true);
    } finally {
      if (seq === seqRef.current) setBusy(false);
    }
  }, [busy, filter, query, results]);

  const clearSearch = useCallback(() => {
    setQuery("");
    setFilter(null);
    inputRef.current?.focus();
  }, [setFilter, setQuery]);

  // Android back unwinds the filtered list to the grade first,
  // keeping the term (sketch C+ screen 2).
  useBackHandler(
    BACK_PRIORITY.view,
    () => {
      setFilter(null);
      return true;
    },
    { enabled: filter !== null },
  );

  const counts = results?.counts ?? null;
  const total = counts ? totalSearchCount(counts) : 0;
  const hasQuery = query.trim().length > 0;
  const hero = selectSearchHero({ query, current, results });
  const barAction = searchBarAction({ filter, hasQuery });

  const openDestination = useCallback(
    (action: () => void) => {
      rememberTerm(query);
      action();
    },
    [query, rememberTerm],
  );

  // Pinned bar above the island (setup B pattern), focus-owned
  // + pathname-scoped so it never leaks to another tab/section.
  const bottomSearch = theme.components.bottomSearch;
  const chrome = useMemo<QuestionChrome | null>(() => {
    // One UI 9.0: the bottom search field owns the floating slot
    // above the island; the pinned summary bar would collide.
    if (!counts || bottomSearch) return null;
    const summaryTitle =
      filter !== null && filter !== "all"
        ? `${t(TYPE_LABEL_KEYS[filter])} · ${counts[filter]}`
        : hasQuery
          ? t("refinement2d.searchResultsFor", { count: total, query: query.trim() })
          : t("refinement2d.searchProfileCount", { count: total });
    const summarySubtitle =
      filter !== null && filter !== "all" && results
        ? t("refinement2d.searchShowingOf", {
            shown: results[filter].length,
            total: counts[filter],
          })
        : t("refinement2d.searchSubtitle");
    return {
      pathname: "/study",
      hideHeader: false,
      footer: {
        label: summaryTitle,
        actionLabel: t(
          barAction === "viewAll"
            ? "refinement2d.searchViewAll"
            : barAction === "clear"
              ? "refinement2d.searchClear"
              : "refinement2d.searchBackToGrade",
        ),
        actionIcon:
          barAction === "viewAll"
            ? "format-list-bulleted"
            : barAction === "clear"
              ? "close"
              : "view-grid-outline",
        summaryTitle,
        summarySubtitle,
        busy: false,
        disabled: barAction === "viewAll" && total === 0,
        testID: "search-bar-action",
        onPress: () => {
          if (barAction === "viewAll") setFilter("all");
          else if (barAction === "clear") clearSearch();
          else setFilter(null);
        },
      },
    };
  }, [
    barAction,
    bottomSearch,
    clearSearch,
    counts,
    filter,
    hasQuery,
    query,
    results,
    setFilter,
    t,
    total,
  ]);
  useOwnedQuestionChrome(chrome);

  // One UI 9.0 bottom search: the field floats above the island
  // (Screen bottom-bar host) instead of heading the list. The
  // node is memoized on its inputs so registration never loops;
  // typing recreates it once per keystroke and reconciles in
  // place (focus and cursor survive).
  const bottomField = useMemo(
    () =>
      bottomSearch ? (
        <BottomSearchField
          value={query}
          busy={busy}
          placeholder={t("refinement2d.searchPlaceholder")}
          accessibilityLabel={t("refinement2d.searchTitle")}
          clearLabel={t("refinement2d.searchClearField")}
          onChangeText={setQuery}
          onClear={clearSearch}
          onSubmit={() => rememberTerm(query)}
        />
      ) : null,
    [bottomSearch, busy, clearSearch, query, rememberTerm, setQuery, t],
  );
  useScreenBottomBar(bottomField, bottomSearch);

  const durationLabel = (lesson: Lesson): string | null => {
    const parts = durationParts(lesson.durationSeconds);
    if (!parts) return null;
    return parts.hours > 0
      ? t("autoTrack.durationHours", { hours: parts.hours, minutes: parts.minutes })
      : t("autoTrack.durationMinutes", { minutes: parts.minutes });
  };

  const itemsFor = (type: SearchType): SearchItem[] => {
    if (!results) return [];
    const subjectName = (id: string | null) => (id ? (results.subjectNames[id] ?? null) : null);
    const topicName = (id: string | null) => (id ? (results.topicNames[id] ?? null) : null);
    const metaOf = (parts: (string | null | undefined)[]) =>
      parts.filter((part): part is string => Boolean(part)).join(" · ");
    switch (type) {
      case "subjects":
        return results.subjects.map((subject) => ({
          key: subject.id,
          title: subject.name,
          meta: t("refinement2d.searchTypeSubject"),
          onPress: () => openDestination(() => onOpenSubject(subject.id)),
        }));
      case "modules":
        return results.modules.map((topic) => ({
          key: topic.id,
          title: topic.name,
          meta: metaOf([subjectName(topic.subjectId), t("refinement2d.searchTypeModule")]),
          onPress: () => openDestination(() => onOpenSubject(topic.subjectId, topic.name)),
        }));
      case "lessons":
        return results.lessons.map((lesson) => ({
          key: lesson.id,
          title: lesson.title,
          meta: metaOf([
            subjectName(lesson.subjectId),
            topicName(lesson.topicId),
            durationLabel(lesson),
          ]),
          onPress: () => openDestination(() => onOpenLesson(lesson)),
        }));
      case "notes":
        return results.notes.map((note) => ({
          key: note.id,
          title: note.title,
          meta: metaOf([subjectName(note.subjectId), plainSnippet(note.body, 90) || null]),
          onPress: () =>
            openDestination(() =>
              router.navigate({
                pathname: "/study",
                params: { section: "notes", noteId: note.id },
              }),
            ),
        }));
      case "questions":
        return results.questions.map((question) => {
          // Statement only: the engine never selects payload/answer.
          const unofficial = isUnofficialQuestion({
            source: question.source,
            aiProvider: question.aiProvider,
            provenanceTier: question.provenanceTier as ProvenanceTier | null,
            sourceName: question.sourceName,
          });
          const seal = unofficial
            ? t("provenance.unofficialSource", {
                source:
                  questionSourceName({
                    aiProvider: question.aiProvider,
                    sourceName: question.sourceName,
                    banca: question.banca,
                  }) ??
                  question.banca ??
                  "",
              })
            : question.banca
              ? t("refinement2d.questionMeta", {
                  banca: question.banca,
                  year: question.examYear ?? "",
                }).trim()
              : null;
          return {
            key: question.id,
            title: plainSnippet(question.prompt),
            meta: metaOf([seal, subjectName(question.subjectId), topicName(question.topicId)]),
            onPress: () =>
              openDestination(() =>
                router.navigate({
                  pathname: "/practice",
                  params: { section: "bank", questionId: question.id },
                }),
              ),
          };
        });
      case "flashcards":
        return results.flashcards.map((card) => ({
          key: card.id,
          // Front only; the back stays hidden until review.
          title: plainSnippet(card.front),
          meta: metaOf([subjectName(card.subjectId), topicName(card.topicId)]),
          onPress: () =>
            openDestination(() =>
              router.navigate({
                pathname: "/practice",
                params: { section: "flashcards", cardId: card.id, nonce: String(Date.now()) },
              }),
            ),
        }));
      case "tasks":
        return results.tasks.map((task) => {
          const instant = task.startsAt ?? task.dueAt;
          const when = instant
            ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(instant))
            : null;
          return {
            key: task.id,
            title: task.title,
            meta: metaOf([subjectName(task.subjectId), when]),
            onPress: () =>
              openDestination(() =>
                router.navigate({
                  pathname: "/progress",
                  params: { section: "agenda", taskId: task.id },
                }),
              ),
          };
        });
    }
  };

  const styles = StyleSheet.create({
    stack: { gap: 16 },
    field: {
      minHeight: 60,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      paddingLeft: theme.spacing.md,
      paddingRight: theme.spacing.xs,
      borderRadius: theme.shape.full,
      borderCurve: theme.effects.cornerCurve,
      borderWidth: theme.components.expressive ? 2 : 1,
      borderColor: theme.effects.translucent ? theme.colors.glassBorder : theme.colors.outline,
      backgroundColor: theme.components.expressive
        ? theme.colors.surfaceContainer
        : theme.colors.surfaceContainerHighest,
    },
    input: {
      flex: 1,
      minWidth: 0,
      minHeight: 48,
      color: theme.colors.onSurface,
      fontFamily: typography.fontFamily,
      fontSize: typography.body + 1,
      paddingVertical: theme.spacing.sm,
    },
    clearButton: {
      width: 48,
      height: 48,
      borderRadius: theme.shape.full,
      alignItems: "center",
      justifyContent: "center",
    },
    caption: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
      fontWeight: "500",
    },
    sectionLabel: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption,
      fontWeight: "800",
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },
    chipRow: { gap: theme.spacing.sm, paddingRight: theme.spacing.md },
    quietRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      minHeight: 40,
      paddingHorizontal: theme.spacing.xs,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.md,
      minHeight: 64,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.card,
      borderCurve: theme.effects.cornerCurve,
      borderWidth: theme.effects.cardBorderWidth,
      borderColor: theme.effects.translucent
        ? theme.colors.glassBorder
        : theme.colors.outlineVariant,
      backgroundColor: theme.colors.surfaceContainerLow,
    },
    rowIcon: {
      width: 44,
      height: 44,
      borderRadius: theme.shape.tile,
      alignItems: "center",
      justifyContent: "center",
    },
    rowTexts: { flex: 1, minWidth: 0, gap: 2 },
    rowTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.body,
      lineHeight: typography.body * typography.lineHeightMultiplier,
      fontWeight: "700",
    },
    rowMeta: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.caption + 1,
      lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
      fontWeight: "500",
    },
    backRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
    backButton: {
      width: 48,
      height: 48,
      borderRadius: theme.shape.full,
      borderWidth: 1,
      borderColor: theme.colors.outlineVariant,
      alignItems: "center",
      justifyContent: "center",
    },
    listTitle: {
      color: theme.colors.onSurface,
      fontSize: typography.title,
      fontWeight: "800",
    },
  });

  const renderRow = (type: SearchType, item: SearchItem) => (
    <Pressable
      key={itemKey(type, item.key)}
      testID={itemTestId(type, item.key)}
      accessibilityRole="button"
      accessibilityLabel={item.meta ? `${item.title}. ${item.meta}` : item.title}
      onPress={item.onPress}
      android_ripple={
        theme.components.stateLayer ? { color: theme.colors.statePressed } : undefined
      }
      style={styles.row}
    >
      <View style={[styles.rowIcon, { backgroundColor: areas[type].container }]}>
        <Icon name={TYPE_ICONS[type]} size={22} color={areas[type].onContainer} />
      </View>
      <View style={styles.rowTexts}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {item.title}
        </Text>
        {item.meta ? (
          <Text style={styles.rowMeta} numberOfLines={2}>
            {item.meta}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-right" size={22} color={theme.colors.onSurfaceMuted} />
    </Pressable>
  );

  const typeCard = (type: SearchType) => {
    if (!counts) return null;
    const area = areas[type];
    const preview = itemsFor(type)[0]?.title ?? "";
    return (
      <TypeCard
        key={type}
        area={area}
        icon={TYPE_ICONS[type]}
        label={t(TYPE_LABEL_KEYS[type])}
        countLabel={new Intl.NumberFormat(locale).format(counts[type])}
        preview={preview}
        accessibilityLabel={t("refinement2d.searchCardA11y", {
          type: t(TYPE_LABEL_KEYS[type]),
          count: counts[type],
          preview,
        })}
        testID={typeTestId(type)}
        onPress={() => setFilter(type)}
      />
    );
  };

  const grade = counts ? partitionSearchTypes(counts) : { cards: [], quiet: [] };
  const suggestions = searchSuggestions({ query, current, recents });
  const showEmpty = results !== null && hasQuery && total === 0 && filter === null;
  const showProfileEmpty = results !== null && !hasQuery && total === 0 && filter === null;

  const filterChips =
    counts && filter !== null ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {(
          [
            "all",
            ...SEARCH_TYPE_ORDER.filter((type) => counts[type] > 0 || filter === type),
          ] as SearchFilter[]
        ).map((value, index, list) => (
          <Chip
            key={value}
            label={
              value === "all"
                ? `${t("refinement2d.searchViewAll")} ${total}`
                : `${t(TYPE_LABEL_KEYS[value])} ${counts[value]}`
            }
            icon={value === "all" ? "format-list-bulleted" : TYPE_ICONS[value]}
            selected={filter === value}
            accessibilityRole="radio"
            position={{ index: index + 1, total: list.length }}
            accessibilityLabel={
              value === "all"
                ? t("refinement2d.searchTypeA11y", {
                    type: t("refinement2d.searchViewAll"),
                    count: total,
                  })
                : t("refinement2d.searchTypeA11y", {
                    type: t(TYPE_LABEL_KEYS[value]),
                    count: counts[value],
                  })
            }
            onPress={() => setFilter(value)}
          />
        ))}
      </ScrollView>
    ) : null;

  const filteredList = (() => {
    if (!results || !counts || filter === null) return null;
    if (filter === "all") {
      const anyMore = SEARCH_TYPE_ORDER.some((type) => results.hasMore[type]);
      return (
        <View style={styles.stack}>
          {filterChips}
          {SEARCH_TYPE_ORDER.filter((type) => counts[type] > 0).map((type) => (
            <View key={type} style={{ gap: theme.spacing.sm }}>
              <Text style={styles.sectionLabel}>
                {t(TYPE_LABEL_KEYS[type]) + DOT + counts[type]}
              </Text>
              {itemsFor(type).map((item) => renderRow(type, item))}
            </View>
          ))}
          {anyMore ? (
            <AppButton
              label={t("refinement2d.searchMore")}
              icon="chevron-down"
              busy={busy}
              onPress={() => void loadMore()}
            />
          ) : null}
        </View>
      );
    }
    const items = itemsFor(filter);
    return (
      <View style={styles.stack}>
        <View style={styles.backRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("refinement2d.searchBackToGrade")}
            testID={BACK_TEST_ID}
            onPress={() => setFilter(null)}
            style={styles.backButton}
          >
            <Icon name="arrow-left" size={20} color={theme.colors.onSurface} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.listTitle} numberOfLines={1}>
              {t(TYPE_LABEL_KEYS[filter])}
            </Text>
            <Text style={styles.caption}>
              {t("refinement2d.searchShowingOf", {
                shown: items.length,
                total: counts[filter],
              })}
            </Text>
          </View>
        </View>
        {filterChips}
        {items.length === 0 ? (
          <EmptyState
            icon={TYPE_ICONS[filter]}
            title={t("refinement2d.searchEmptyTitle", { query: query.trim() })}
            body={t("refinement2d.searchEmpty")}
          />
        ) : (
          <View style={{ gap: theme.spacing.sm }}>
            {items.map((item) => renderRow(filter, item))}
          </View>
        )}
        {results.hasMore[filter] ? (
          <AppButton
            label={t("refinement2d.searchMore")}
            icon="chevron-down"
            busy={busy}
            onPress={() => void loadMore()}
          />
        ) : null}
      </View>
    );
  })();

  return (
    <View style={styles.stack}>
      {/* Hero field: focused on open, live search, clear ×. In
          One UI 9.0 it floats at the bottom instead (registered
          above), so the list starts with the caption/results. */}
      {bottomSearch ? null : (
        <View style={styles.field}>
          <Icon name="magnify" size={22} color={theme.colors.onSurfaceMuted} />
          <TextInput
            ref={inputRef}
            testID={FIELD_TEST_ID}
            value={query}
            onChangeText={setQuery}
            placeholder={t("refinement2d.searchPlaceholder")}
            placeholderTextColor={theme.colors.onSurfaceMuted}
            accessibilityLabel={t("refinement2d.searchTitle")}
            returnKeyType="search"
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            onFocus={notifyKeyboardChromeFocus}
            onSubmitEditing={() => rememberTerm(query)}
            style={styles.input}
          />
          {busy ? <ActivityIndicator size="small" color={theme.colors.primary} /> : null}
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("refinement2d.searchClearField")}
              testID={CLEAR_TEST_ID}
              onPress={clearSearch}
              style={styles.clearButton}
            >
              <Icon name="close" size={20} color={theme.colors.onSurface} />
            </Pressable>
          ) : null}
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.xs }}>
        <Icon name="lock-outline" size={14} color={theme.colors.onSurfaceMuted} />
        <Text style={[styles.caption, { flex: 1 }]} accessibilityLiveRegion="polite">
          {results
            ? hasQuery
              ? t("refinement2d.searchResultsFor", { count: total, query: query.trim() })
              : t("refinement2d.searchAnswersHidden")
            : t("refinement2d.searchAnswersHidden")}
        </Text>
      </View>

      {failed ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={styles.caption} accessibilityLiveRegion="polite">
            {t("refinement2d.searchFailed")}
          </Text>
          <AppButton
            label={t("practice.modes.retry")}
            icon="refresh"
            variant="tonal"
            busy={busy}
            onPress={() => void fetchPage(query)}
          />
        </View>
      ) : null}

      {!results && !failed ? (
        <View style={{ alignItems: "center", paddingVertical: theme.spacing.lg }}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : filter !== null ? (
        filteredList
      ) : showEmpty ? (
        <View style={styles.stack}>
          <EmptyState
            icon="magnify"
            title={t("refinement2d.searchEmptyTitle", { query: query.trim() })}
            body={t("refinement2d.searchEmpty")}
          />
          {suggestions.length > 0 ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Text style={styles.sectionLabel}>{t("refinement2d.searchSuggestions")}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {suggestions.map((suggestion) => (
                  <Chip
                    key={suggestion}
                    label={suggestion}
                    icon="magnify"
                    onPress={() => setQuery(suggestion)}
                  />
                ))}
              </View>
            </View>
          ) : null}
          <AppButton
            label={t("refinement2d.searchClear")}
            icon="close"
            variant="tonal"
            onPress={clearSearch}
          />
        </View>
      ) : showProfileEmpty ? (
        <EmptyState
          icon="magnify"
          title={t("refinement2d.searchProfileEmptyTitle")}
          body={t("refinement2d.searchProfileEmptyBody")}
        />
      ) : (
        <>
          {hero ? (
            <HeroCard
              area={theme.areas.study}
              icon={hero.kind === "subject" ? "book-open" : "file-tree"}
              eyebrow={t("refinement2d.searchHeroEyebrow")}
              title={hero.kind === "subject" ? hero.subjectName : hero.topicName}
              subtitle={
                hero.kind === "currentModule"
                  ? `${hero.subjectName} · ${t("refinement2d.searchCurrentModule")}`
                  : hero.kind === "module"
                    ? (hero.subjectName ?? t("refinement2d.searchTypeModule"))
                    : t("refinement2d.searchTypeSubject")
              }
              ctaLabel={t("refinement2d.searchHeroOpen")}
              testID={HERO_TEST_ID}
              onPress={() =>
                openDestination(() =>
                  onOpenSubject(hero.subjectId, hero.kind === "subject" ? null : hero.topicName),
                )
              }
            />
          ) : null}

          {!hasQuery && recents.length > 0 ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Text style={styles.sectionLabel}>{t("refinement2d.searchRecents")}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {recents.map((recent) => (
                  <Chip
                    key={recent}
                    label={recent}
                    icon="history"
                    onPress={() => setQuery(recent)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {/* 2×N grade: count + best-item preview per type. */}
          <View style={{ gap: 12 }}>
            {Array.from({ length: Math.ceil(grade.cards.length / 2) }, (_, rowIndex) =>
              grade.cards.slice(rowIndex * 2, rowIndex * 2 + 2),
            ).map((row) => (
              <CardRow key={row.join("-")}>{row.map((type) => typeCard(type))}</CardRow>
            ))}
          </View>

          {grade.quiet.length > 0 ? (
            <View>
              {grade.quiet.map((type) => (
                <View key={type} style={styles.quietRow}>
                  <Icon name={TYPE_ICONS[type]} size={18} color={theme.colors.onSurfaceMuted} />
                  <Text style={styles.caption}>
                    {t("refinement2d.searchQuietEmpty", { type: t(TYPE_LABEL_KEYS[type]) })}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

function TypeCard({
  area,
  icon,
  label,
  countLabel,
  preview,
  accessibilityLabel,
  testID,
  onPress,
}: {
  area: AreaTokens;
  icon: IconName;
  label: string;
  countLabel: string;
  preview: string;
  accessibilityLabel: string;
  testID: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "light" });
  return (
    <Pressable
      {...press.handlers}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={{ flex: 1, minWidth: 0, minHeight: 148 }}
    >
      <Animated.View style={[{ flex: 1 }, press.style]}>
        <GradientSurface area={area} decorativeIcon={icon} vivid style={{ flex: 1 }}>
          <View
            style={{
              flex: 1,
              paddingHorizontal: 16,
              paddingVertical: 16,
              justifyContent: "space-between",
              gap: theme.spacing.md,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: theme.spacing.sm,
              }}
            >
              <GlassIconTile area={area} icon={icon} />
              <Text
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  color: area.onContainer,
                  fontSize: typography.title + 8,
                  fontWeight: "800",
                }}
              >
                {countLabel}
              </Text>
            </View>
            <View style={{ gap: theme.spacing.xs, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: area.onContainer,
                  fontSize: typography.label + 4,
                  lineHeight: (typography.label + 4) * 1.2,
                  fontWeight: "800",
                }}
              >
                {label}
              </Text>
              {preview ? (
                <Text
                  numberOfLines={2}
                  style={{
                    color: area.onContainerMuted,
                    fontSize: typography.caption + 1,
                    lineHeight: (typography.caption + 1) * typography.lineHeightMultiplier,
                    fontWeight: "500",
                  }}
                >
                  {preview}
                </Text>
              ) : null}
            </View>
          </View>
        </GradientSurface>
      </Animated.View>
    </Pressable>
  );
}

/**
 * One UI 9.0 bottom search field: borderless frosted pill floating
 * above the island (Screen bottom-bar host), focused on open,
 * live search, clear x. Same testIDs/labels as the hero field so
 * TalkBack and tests see one search field in every theme.
 */
function BottomSearchField({
  value,
  busy,
  placeholder,
  accessibilityLabel,
  clearLabel,
  onChangeText,
  onClear,
  onSubmit,
}: {
  value: string;
  busy: boolean;
  placeholder: string;
  accessibilityLabel: string;
  clearLabel: string;
  onChangeText: (text: string) => void;
  onClear: () => void;
  onSubmit: () => void;
}) {
  const theme = useTheme();
  const typography = useTypography();
  return (
    <GlassSurface
      material={FUNCTIONAL_GLASS}
      nativeLiquidGlass
      style={{
        minHeight: 60,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.sm,
        paddingLeft: theme.spacing.md,
        paddingRight: theme.spacing.xs,
        borderRadius: theme.shape.full,
        borderCurve: theme.effects.cornerCurve,
        borderWidth: 0,
        backgroundColor: theme.colors.islandSurface,
        overflow: "hidden",
      }}
    >
      <Icon name="magnify" size={22} color={theme.colors.onSurfaceMuted} />
      <TextInput
        testID={FIELD_TEST_ID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.onSurfaceMuted}
        accessibilityLabel={accessibilityLabel}
        returnKeyType="search"
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        onFocus={notifyKeyboardChromeFocus}
        onSubmitEditing={onSubmit}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 48,
          color: theme.colors.onSurface,
          fontFamily: typography.fontFamily,
          fontSize: typography.body + 1,
          paddingVertical: theme.spacing.sm,
        }}
      />
      {busy ? <ActivityIndicator size="small" color={theme.colors.primary} /> : null}
      {value.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          testID={CLEAR_TEST_ID}
          onPress={onClear}
          style={{
            width: 48,
            height: 48,
            borderRadius: theme.shape.full,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="close" size={20} color={theme.colors.onSurface} />
        </Pressable>
      ) : null}
    </GlassSurface>
  );
}
