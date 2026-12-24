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
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Flashcard, FlashcardGrade } from "@study-platform/core";

import { parseCloze } from "../../product/slice7-logic";
import { gradeFlashcard } from "../../services/learning-service";
import { useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { GradientSurface } from "../gradient-surface";
import { Icon } from "../icon";
import { RichText } from "../rich-text";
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
  /** Opens the full flashcards section (invite / all-done card). */
  onOpenSection: () => void;
  /** Fired after graded cards leave the carousel on close. */
  onReviewed: (gradedCount: number) => void;
}

export function HomeFlashcardCarousel({
  cards,
  totalFlashcards,
  subjectName,
  onOpenSection,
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

  const closeExpanded = () => {
    setExpandedIndex(null);
    const graded = gradedIds.current.size;
    gradedIds.current = new Set();
    if (graded > 0) onReviewed(graded);
  };

  const handleGrade = async (card: Flashcard, grade: FlashcardGrade) => {
    setBusy(true);
    try {
      await gradeFlashcard(card.id, grade);
      gradedIds.current.add(card.id);
    } catch {
      // Grading failure keeps the card due; the pile still moves.
    } finally {
      setBusy(false);
    }
  };

  const styles = StyleSheet.create({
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
  });

  if (cards.length === 0) {
    const firstUse = totalFlashcards === 0;
    return (
      <Pressable
        onPress={onOpenSection}
        accessibilityRole="button"
        accessibilityLabel={t(
          firstUse ? "declutter.flashcardsFirst" : "declutter.flashcardsAllDone",
        )}
      >
        <GradientSurface
          area={theme.areas.ai}
          emphasis="supporting"
          style={{ height: CARD_HEIGHT }}
        >
          <View style={styles.surface}>
            <View style={styles.headerRow}>
              <Icon name="cards" size={20} color={theme.areas.ai.onContainer} />
              <Text style={styles.subject} numberOfLines={1}>
                {t("declutter.flashcardsDueTitle")}
              </Text>
            </View>
            <View>
              <Text style={styles.inviteTitle}>
                {t(firstUse ? "declutter.flashcardsFirst" : "declutter.flashcardsAllDone")}
              </Text>
              <Text style={styles.inviteBody} numberOfLines={2}>
                {t("declutter.flashcardsAllDoneBody")}
              </Text>
            </View>
          </View>
        </GradientSurface>
      </Pressable>
    );
  }

  return (
    <View onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={cardWidth + CARD_GAP}
        decelerationRate={SNAP_DECELERATION}
        contentContainerStyle={{ gap: CARD_GAP, paddingRight: CARD_GAP }}
        accessibilityLabel={t("declutter.flashcardsDueTitle")}
      >
        {cards.map((card, index) => (
          <Pressable
            key={card.id}
            style={styles.card}
            onPress={() => setExpandedIndex(index)}
            accessibilityRole="button"
            accessibilityLabel={[subjectName(card), t("declutter.flashcardExpand")].join(". ")}
          >
            <GradientSurface area={theme.areas.ai} emphasis="supporting" style={{ flex: 1 }}>
              <View style={styles.surface}>
                <View style={styles.headerRow}>
                  <Icon
                    name={profileSubjectIcon({ name: subjectName(card) })}
                    size={20}
                    color={theme.areas.ai.onContainer}
                  />
                  <Text style={styles.subject} numberOfLines={1}>
                    {subjectName(card)}
                  </Text>
                  <Text style={styles.hint}>{[index + 1, cards.length].join("/")}</Text>
                </View>
                <RichText
                  text={parseCloze(card.front)?.blankedText ?? card.front}
                  style={styles.front}
                  numberOfLines={3}
                  maxImageHeight={64}
                />
                <Text style={styles.hint}>{t("declutter.flashcardTapHint")}</Text>
              </View>
            </GradientSurface>
          </Pressable>
        ))}
      </ScrollView>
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
}
