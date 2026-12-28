/**
 * Home flashcard carousel, restored at Gabriel's request
 * (2026-12-24: "sinto falta daquele carrossel... excelente
 * funcionalidade") after the below-fold cut removed it.
 *
 * Compact by design so the print fold survives: one horizontal
 * snap row (~148dp) inside "Para hoje", front only (the answer
 * is never visible before attempting), tap expands the real
 * card to screen center (ExpandedFlashcard: flip, stack drag,
 * grades). Featured never empty: with nothing due it shows the
 * all-done / first-flashcards invite card instead of vanishing.
 * At most 12 due cards are loaded, rendered in a plain
 * ScrollView — no list virtualization cost, no blur per card.
 */
import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useTranslation } from "react-i18next";

import type { Flashcard, FlashcardGrade } from "@study-platform/core";

import { parseCloze } from "../../product/slice7-logic";
import { gradeFlashcard } from "../../services/learning-service";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { EMPTY_STATE_ART, EmptyStateIllustration } from "../empty-state";
import { GradientSurface } from "../gradient-surface";
import { Icon } from "../icon";
import { RichText } from "../rich-text";
import { GradualBlur, RIGHT_EDGE } from "../quick-motion";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

export const HOME_CAROUSEL_LIMIT = 12;
const CARD_HEIGHT = 148;
const CARD_GAP = 12;
const SNAP_DECELERATION = 0.99;

export interface HomeFlashcardCarouselProps {
  cards: Flashcard[];
  /** Total live flashcards (0 = first-use invite). */
  totalFlashcards: number;
  subjectName: (card: Flashcard) => string;
  /** Opens the full flashcards section (first-use invite card). */
  onOpenSection: () => void;
  /**
   * Cards exist, none due: the all-done card's 1 tap goes to
   * Questões do dia (named destination), not the empty due
   * list. Falls back to onOpenSection when not wired.
   */
  onPracticeDaily?: (() => void) | undefined;
  /** Fired after graded cards leave the carousel on close. */
  onReviewed: (gradedCount: number) => void;
}

/**
 * Memoized (with memoized card items below): Home re-renders for
 * unrelated loads/scroll chrome and previously re-rendered all 12
 * gradient cards + RichText parses each time; grading busy flips
 * did the same. Parents must pass stable cards/subjectName/
 * callbacks (Home now memoizes them).
 */
export const HomeFlashcardCarousel = memo(function HomeFlashcardCarousel({
  cards,
  totalFlashcards,
  subjectName,
  onOpenSection,
  onPracticeDaily,
  onReviewed,
}: HomeFlashcardCarouselProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const [containerWidth, setContainerWidth] = useState(0);
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const gradedIds = useRef<Set<string>>(new Set());

  const cardWidth = containerWidth > 0 ? Math.round(containerWidth * 0.82) : 300;

  const closeExpanded = useCallback(() => {
    setExpandedIndex(null);
    const graded = gradedIds.current.size;
    gradedIds.current = new Set();
    if (graded > 0) onReviewed(graded);
  }, [onReviewed]);

  const handleGrade = useCallback(async (card: Flashcard, grade: FlashcardGrade) => {
    setBusy(true);
    try {
      await gradeFlashcard(card.id, grade);
      gradedIds.current.add(card.id);
    } catch {
      // Grading failure keeps the card due; the pile still moves.
    } finally {
      setBusy(false);
    }
  }, []);

  const openCard = useCallback((index: number) => setExpandedIndex(index), []);
  const handleLayout = useCallback((event: { nativeEvent: { layout: { width: number } } }) => {
    const width = event.nativeEvent.layout.width;
    setContainerWidth((previous) => (Math.abs(previous - width) > 1 ? width : previous));
  }, []);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        card: { width: cardWidth, height: CARD_HEIGHT },
        surface: { flex: 1, padding: theme.spacing.md, justifyContent: "space-between" },
        headerRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
        subject: {
          flex: 1,
          minWidth: 0,
          color: theme.areas.ai.onContainerMuted,
          fontSize: typography.label,
          fontWeight: "700",
        },
        front: {
          color: theme.areas.ai.onContainer,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
          fontWeight: "600",
        },
        hint: {
          color: theme.areas.ai.onContainerMuted,
          fontSize: typography.caption,
          fontWeight: "600",
        },
        inviteTitle: {
          color: theme.areas.ai.onContainer,
          fontSize: typography.title,
          fontWeight: "800",
        },
        inviteBody: {
          color: theme.areas.ai.onContainerMuted,
          fontSize: typography.body,
          lineHeight: typography.body * typography.lineHeightMultiplier,
        },
        inviteRow: {
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
        },
        inviteTexts: { flex: 1, minWidth: 0, gap: 2 },
        inviteCta: {
          color: theme.areas.ai.onContainer,
          fontSize: typography.label,
          fontWeight: "800",
        },
      }),
    [cardWidth, theme, typography],
  );

  if (cards.length === 0) {
    // First use (no cards at all) is not "em dia": it keeps the
    // create invite with its own body. Cards exist + none due
    // gets the illustrated all-done state whose 1 tap practices
    // Questões do dia instead of opening the empty due list.
    const firstUse = totalFlashcards === 0;
    const practiceDaily = !firstUse && onPracticeDaily !== undefined;
    return (
      <Pressable
        onPress={practiceDaily ? onPracticeDaily : onOpenSection}
        accessibilityRole="button"
        accessibilityLabel={t(
          firstUse
            ? "declutter.flashcardsFirst"
            : practiceDaily
              ? "emptyStates.practiceDailyAction"
              : "emptyStates.flashcardsTitle",
        )}
      >
        <GradientSurface
          area={theme.areas.ai}
          emphasis="supporting"
          style={{ minHeight: CARD_HEIGHT }}
        >
          <View style={styles.surface}>
            <View style={styles.headerRow}>
              <Icon name="cards" size={20} color={theme.areas.ai.onContainer} />
              <Text style={styles.subject} numberOfLines={1}>
                {t("declutter.flashcardsDueTitle")}
              </Text>
            </View>
            <View style={styles.inviteRow}>
              <View style={styles.inviteTexts}>
                <Text style={styles.inviteTitle} numberOfLines={1}>
                  {t(firstUse ? "declutter.flashcardsFirst" : "emptyStates.flashcardsTitle")}
                </Text>
                <Text style={styles.inviteBody} numberOfLines={2}>
                  {t(firstUse ? "emptyStates.flashcardsFirstBody" : "emptyStates.flashcardsBody")}
                </Text>
                {practiceDaily ? (
                  <Text style={styles.inviteCta} numberOfLines={1}>
                    {[t("emptyStates.practiceDailyAction"), "›"].join(" ")}
                  </Text>
                ) : null}
              </View>
              {!firstUse ? (
                <EmptyStateIllustration id={EMPTY_STATE_ART.flashcards} height={84} />
              ) : null}
            </View>
          </View>
        </GradientSurface>
      </Pressable>
    );
  }

  return (
    <View onLayout={handleLayout}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={cardWidth + CARD_GAP}
        decelerationRate={SNAP_DECELERATION}
        contentContainerStyle={{ gap: CARD_GAP, paddingRight: CARD_GAP }}
        accessibilityLabel={t("declutter.flashcardsDueTitle")}
      >
        {cards.map((card, index) => (
          <CarouselCard
            key={card.id}
            card={card}
            index={index}
            total={cards.length}
            subjectLabel={subjectName(card)}
            cardStyle={styles.card}
            surfaceStyle={styles.surface}
            headerRowStyle={styles.headerRow}
            subjectStyle={styles.subject}
            frontStyle={styles.front}
            hintStyle={styles.hint}
            onOpen={openCard}
          />
        ))}
      </ScrollView>
      <GradualBlur edge={RIGHT_EDGE} size={34} />
      <ExpandedFlashcard
        visible={expandedIndex !== null}
        cards={cards}
        initialIndex={expandedIndex ?? 0}
        subjectName={subjectName}
        onClose={closeExpanded}
        onGrade={handleGrade}
        busy={busy}
      />
    </View>
  );
});

interface CarouselCardProps {
  card: Flashcard;
  index: number;
  total: number;
  subjectLabel: string;
  cardStyle: ViewStyle;
  surfaceStyle: ViewStyle;
  headerRowStyle: ViewStyle;
  subjectStyle: TextStyle;
  frontStyle: TextStyle;
  hintStyle: TextStyle;
  onOpen: (index: number) => void;
}

/** One compact carousel card; memoized so busy/expanded flips in
 * the carousel and Home re-renders skip the other 11 cards. */
const CarouselCard = memo(function CarouselCard({
  card,
  index,
  total,
  subjectLabel,
  cardStyle,
  surfaceStyle,
  headerRowStyle,
  subjectStyle,
  frontStyle,
  hintStyle,
  onOpen,
}: CarouselCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const frontText = useMemo(() => parseCloze(card.front)?.blankedText ?? card.front, [card.front]);
  const subjectIcon = useMemo(() => profileSubjectIcon({ name: subjectLabel }), [subjectLabel]);
  return (
    <Pressable
      style={cardStyle}
      onPress={() => onOpen(index)}
      accessibilityRole="button"
      accessibilityLabel={[subjectLabel, t("declutter.flashcardExpand")].join(". ")}
    >
      <GradientSurface area={theme.areas.ai} emphasis="supporting" style={{ flex: 1 }}>
        <View style={surfaceStyle}>
          <View style={headerRowStyle}>
            <Icon name={subjectIcon} size={20} color={theme.areas.ai.onContainer} />
            <Text style={subjectStyle} numberOfLines={1}>
              {subjectLabel}
            </Text>
            <Text style={hintStyle}>{[index + 1, total].join("/")}</Text>
          </View>
          <RichText text={frontText} style={frontStyle} numberOfLines={3} maxImageHeight={64} />
          <Text style={hintStyle}>{t("declutter.flashcardTapHint")}</Text>
        </View>
      </GradientSurface>
    </Pressable>
  );
});
