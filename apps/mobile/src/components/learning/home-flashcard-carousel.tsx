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
 *
 * Front C1 (animation package C, pilot-approved): the row gains
 * depth without changing snap or content — the snapped card
 * stays present, neighbors recede continuously with scroll
 * distance (one native-driver scrollX, per-card interpolation,
 * no re-render), the tap gets the house press motion, and the
 * tapped card's measured rect is handed to ExpandedFlashcard so
 * opening flies from that card and closing returns to it.
 * Low-end recedes by opacity only; reduced motion keeps the
 * row flat (see carousel-motion-logic).
 */
import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  Pressable,
  StyleSheet,
  View,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useTranslation } from "react-i18next";

import type { Flashcard, FlashcardGrade } from "@study-platform/core";

import { usePressMotion, useReducedMotion } from "../../motion";
import { parseCloze } from "../../product/slice7-logic";
import { gradeFlashcard } from "../../services/learning-service";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { Text } from "../app-text";
import { EMPTY_STATE_ART, EmptyStateIllustration } from "../empty-state";
import { GradientSurface } from "../gradient-surface";
import { Icon } from "../icon";
import { RichText } from "../rich-text";
import { GradualBlur, RIGHT_EDGE } from "../quick-motion";
import {
  carouselCardAccessibilityLabel,
  carouselDepthOutputs,
  carouselSnapRange,
  resolveCarouselDepth,
  resolveCarouselPress,
  snapAdjustedOriginRect,
  type CarouselDepth,
  type CarouselOriginRect,
} from "./carousel-motion-logic";
import { ExpandedFlashcard } from "./expanded-flashcard";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

export const HOME_CAROUSEL_LIMIT = 12;
const CARD_HEIGHT = 148;
const CARD_GAP = 12;
const SNAP_DECELERATION = 0.99;
/** A press-in measurement older than this no longer anchors a flight. */
const ORIGIN_MEASURE_FRESH_MS = 1000;
/** Close re-measurement budget; past it the close fades at center. */
const ORIGIN_REMEASURE_TIMEOUT_MS = 120;
/** Scroll activity this recent means the row may still be sliding. */
const SCROLL_SLIDING_WINDOW_MS = 120;

type MeasurableNode = {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

/** Measure a card in window coordinates; null on any failure. */
function measureCardRect(node: MeasurableNode | null): Promise<CarouselOriginRect | null> {
  return new Promise((resolve) => {
    if (!node || typeof node.measureInWindow !== "function") {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (rect: CarouselOriginRect | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(rect);
    };
    const timer = setTimeout(() => finish(null), ORIGIN_REMEASURE_TIMEOUT_MS);
    try {
      node.measureInWindow((x, y, width, height) => finish({ x, y, width, height }));
    } catch {
      finish(null);
    }
  });
}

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
  const reducedMotion = useReducedMotion();
  const lowEnd = useLowEndMode();
  const [containerWidth, setContainerWidth] = useState(0);
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [originRect, setOriginRect] = useState<CarouselOriginRect | null>(null);
  const [busy, setBusy] = useState(false);
  const gradedIds = useRef<Set<string>>(new Set());
  // One scroll value for the whole row (native driver): each card
  // interpolates its recede from it, so scrolling re-renders
  // nothing. The JS listener only remembers the last offset/time
  // so a tap mid-slide can anchor to the snap resting position.
  const scrollX = useRef(new Animated.Value(0)).current;
  const lastScroll = useRef({ x: 0, at: 0 });
  const cardNodes = useRef(new Map<string, MeasurableNode | null>());
  const originIndex = useRef<number | null>(null);

  const cardWidth = containerWidth > 0 ? Math.round(containerWidth * 0.82) : 300;
  const snapStep = cardWidth + CARD_GAP;
  const depth = useMemo(
    () => resolveCarouselDepth(theme.id, { reducedMotion, lowEnd }),
    [theme.id, reducedMotion, lowEnd],
  );

  const registerCardNode = useCallback((cardId: string, node: MeasurableNode | null) => {
    if (node) cardNodes.current.set(cardId, node);
    else cardNodes.current.delete(cardId);
  }, []);

  /** TalkBack focus back to the card the expanded view came from. */
  const focusOriginCard = useCallback(() => {
    const index = originIndex.current;
    if (index === null) return;
    const card = cards[index];
    const node = card ? cardNodes.current.get(card.id) : null;
    if (!node) return;
    // Delayed so the Modal unmount has settled first (figure
    // viewer precedent); focus is an enhancement, never a crash.
    setTimeout(() => {
      try {
        const handle = findNodeHandle(node as unknown as Parameters<typeof findNodeHandle>[0]);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      } catch {
        // Best effort only.
      }
    }, 60);
  }, [cards]);

  const closeExpanded = useCallback(() => {
    setExpandedIndex(null);
    setOriginRect(null);
    const graded = gradedIds.current.size;
    gradedIds.current = new Set();
    if (graded > 0) onReviewed(graded);
    // After a grade the origin card leaves the row; only return
    // focus when it is still there to receive it.
    else focusOriginCard();
  }, [focusOriginCard, onReviewed]);

  /** Re-measure the origin card where the row rests now (close). */
  const measureOriginForClose = useCallback(async (): Promise<CarouselOriginRect | null> => {
    const index = originIndex.current;
    if (index === null) return null;
    const card = cards[index];
    if (!card) return null;
    return measureCardRect(cardNodes.current.get(card.id) ?? null);
  }, [cards]);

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

  const openCard = useCallback(
    (index: number, rect: CarouselOriginRect | null) => {
      originIndex.current = index;
      // Tapped while the row still slides: anchor the flight to
      // the snap position the card settles into under the modal,
      // not the mid-slide measurement.
      const sliding = Date.now() - lastScroll.current.at < SCROLL_SLIDING_WINDOW_MS;
      setOriginRect(
        rect && sliding ? snapAdjustedOriginRect(rect, lastScroll.current.x, snapStep) : rect,
      );
      setExpandedIndex(index);
    },
    [snapStep],
  );

  const handleScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
        useNativeDriver: true,
        listener: (event: { nativeEvent: { contentOffset: { x: number } } }) => {
          lastScroll.current = { x: event.nativeEvent.contentOffset.x, at: Date.now() };
        },
      }),
    [scrollX],
  );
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
      <Animated.ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={snapStep}
        decelerationRate={SNAP_DECELERATION}
        onScroll={handleScroll}
        scrollEventThrottle={16}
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
            scrollX={scrollX}
            snapStep={snapStep}
            depth={depth}
            onOpen={openCard}
            onRegisterNode={registerCardNode}
          />
        ))}
      </Animated.ScrollView>
      <GradualBlur edge={RIGHT_EDGE} size={34} />
      <ExpandedFlashcard
        visible={expandedIndex !== null}
        cards={cards}
        initialIndex={expandedIndex ?? 0}
        subjectName={subjectName}
        onClose={closeExpanded}
        onGrade={handleGrade}
        busy={busy}
        originRect={originRect}
        onMeasureOriginRect={measureOriginForClose}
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
  /** Row scroll offset (native driver); drives the recede. */
  scrollX: Animated.Value;
  snapStep: number;
  depth: CarouselDepth;
  onOpen: (index: number, rect: CarouselOriginRect | null) => void;
  onRegisterNode: (cardId: string, node: MeasurableNode | null) => void;
}

/** One compact carousel card; memoized so busy/expanded flips in
 * the carousel and Home re-renders skip the other 11 cards. The
 * recede interpolations are created once per card/step/theme —
 * scrolling itself never re-renders. */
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
  scrollX,
  snapStep,
  depth,
  onOpen,
  onRegisterNode,
}: CarouselCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  // House press motion with the tap haptic, like the other
  // tappable cards; scale/drop voiced per theme (pilot table:
  // Material 0.99 without drop via its token, Minimalist
  // opacity only). Spring release, timing on low-end,
  // opacity-only when reduced — all inside the hook.
  const pressVoice = resolveCarouselPress(theme.id, theme.motion.press.scale);
  const press = usePressMotion({ haptic: "tap", scale: pressVoice.scale });
  const frontText = useMemo(() => parseCloze(card.front)?.blankedText ?? card.front, [card.front]);
  const subjectIcon = useMemo(() => profileSubjectIcon({ name: subjectLabel }), [subjectLabel]);
  const nodeRef = useRef<MeasurableNode | null>(null);
  const measuredRect = useRef<{ rect: CarouselOriginRect; at: number } | null>(null);

  // Depth: continuous recede by distance to this card's snap
  // point, transform/opacity only. Created once per geometry.
  const recede = useMemo(() => {
    const inputRange = carouselSnapRange(index, snapStep);
    const outputs = carouselDepthOutputs(depth);
    return {
      scale: scrollX.interpolate({
        inputRange,
        outputRange: outputs.scale,
        extrapolate: "clamp",
      }),
      opacity: scrollX.interpolate({
        inputRange,
        outputRange: outputs.opacity,
        extrapolate: "clamp",
      }),
      translateY: scrollX.interpolate({
        inputRange,
        outputRange: outputs.translateY,
        extrapolate: "clamp",
      }),
    };
  }, [depth, index, scrollX, snapStep]);

  return (
    <Pressable
      ref={(node) => {
        const measurable = node as unknown as MeasurableNode | null;
        nodeRef.current = measurable;
        onRegisterNode(card.id, measurable);
      }}
      style={cardStyle}
      onPressIn={(event) => {
        press.handlers.onPressIn(event);
        // Measure at press-in (pilot mitigation): by release the
        // rect is ready and the flight can start from this card.
        // A tap too fast for the callback — or an activation with
        // no press-in — opens centered instead of waiting.
        measuredRect.current = null;
        void measureCardRect(nodeRef.current).then((rect) => {
          if (rect) measuredRect.current = { rect, at: Date.now() };
        });
      }}
      onPressOut={press.handlers.onPressOut}
      onPress={() => {
        const measured = measuredRect.current;
        const fresh = measured && Date.now() - measured.at < ORIGIN_MEASURE_FRESH_MS;
        onOpen(index, fresh ? measured.rect : null);
      }}
      accessibilityRole="button"
      accessibilityLabel={carouselCardAccessibilityLabel(
        subjectLabel,
        t("practice.modes.progressShort", { current: index + 1, total }),
        t("declutter.flashcardExpand"),
      )}
    >
      {/* Press composes with the scroll recede on the same view:
          scales multiply, drops add, opacities multiply. */}
      <Animated.View
        style={{
          flex: 1,
          opacity: Animated.multiply(recede.opacity, press.style.opacity),
          transform: [
            { scale: recede.scale },
            { translateY: recede.translateY },
            // [scale, translateY]; Minimalist keeps only the
            // (identity) scale — its press is opacity alone.
            ...(pressVoice.drop ? press.style.transform : press.style.transform.slice(0, 1)),
          ],
        }}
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
      </Animated.View>
    </Pressable>
  );
});
