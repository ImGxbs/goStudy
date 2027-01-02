/**
 * Expanded flashcard: tapping a card (Home carousel preview or a
 * review surface) expands it to the center of the screen like a
 * real card (Gabriel, 2026-12-22), as the top of a physical pile
 * ("como se fosse realmente uma pilha de cartas"): the next cards
 * peek behind it scaled/offset/rotated with depth shadow, dragging
 * the top card rotates it with the finger while the card underneath
 * rises, releasing past the threshold throws it off the pile and
 * the next card settles on top with a spring; Anterior flies the
 * previous card back onto the pile; grade buttons toss the card
 * left (again/hard) or right (good/easy). Front OR back only, flip
 * animation preserved, full text scrollable inside the card.
 * Closing (backdrop, close button, Android back) returns to the
 * exact position underneath — nothing underneath unmounts.
 *
 * Front C1 (animation package C): when the caller passes the
 * tapped card's measured rect (`originRect`, Home carousel), one
 * progress value flies the pile from that rect to its centered
 * rect (backdrop coupled, peeks/controls fading with it) and
 * closing returns to the origin card re-measured where the row
 * rests — unless a grade was recorded or the pile navigated to
 * another card, which fade at center instead of chasing a card
 * that left the row. Without an origin (review contexts) the
 * centered entrance stays, now with a real exit. Per-theme
 * voices and degradations live in carousel-motion-logic:
 * low-end short timing flights, reduced motion an 80ms fade
 * (never the old instant swap).
 *
 * Pilot P5 (reviewMotion, flashcards review only — the Home
 * carousel keeps the exact C1 behavior above): expand ~450ms
 * under a focus veil with the island dematerializing (sheet
 * presence, one glass), attempt pause with the answer hidden,
 * an intentional full-width "Virar cartão" (tapping the card no
 * longer flips), true perspective flip ~450ms with light edge
 * + darkening at profile and no bounce/dip, grade buttons
 * cascading in with intervals, graded exit capped at a slight
 * rotation while the next card is born from the pile front-only.
 * Reduced motion is a pure crossfade in all of it, including
 * next/previous/grade swaps. Decisions in
 * flashcard-p5-motion-logic; voices per theme, times shared.
 *
 * Motion: native-driver transform/opacity only, sampled by the UI
 * thread at the display refresh rate (60/90/120/144Hz identical
 * feel). Interruptible: grabbing the card mid-throw cancels the
 * throw and hands control back to the finger; tapping/dragging
 * during opening/closing retargets the progress from where it
 * is. Reduced motion: short fades, no drag travel.
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  findNodeHandle,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "../app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import type { Flashcard, FlashcardGrade } from "@study-platform/core";

import { useHaptics, useReducedMotion } from "../../motion";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { clozeFilledText, parseCloze } from "../../product/slice7-logic";
import { useLowEndMode, useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { EmphasisBudgetProvider, GradientSurface } from "../gradient-surface";
import { bezierTimeForProgress, resolveFlipMotion, resolveMotion } from "../../motion-logic";
import { Icon } from "../icon";
import { IconButton } from "../icon-button";
import { RichText } from "../rich-text";
import {
  gradeThrowDirection,
  stackDragRotation,
  stackLayer,
  stackPeekCount,
  stackReleaseAction,
  stackRiseProgress,
  stackThrowDistance,
  STACK_VERTICAL_FOLLOW,
} from "./card-stack-logic";
import {
  CENTERED_ENTRANCE_SCALE_FROM,
  isUsableCarouselOriginRect,
  originFlightTransform,
  proportionalDurationMs,
  resolveExpandedCloseMode,
  resolveExpandedFlightMotion,
  resolveExpandedOpenMode,
  type CarouselOriginRect,
  type ExpandedCloseMode,
  type ExpandedOpenMode,
  type OriginFlightTransform,
} from "./carousel-motion-logic";
import { FLASHCARD_NAV_FLEX } from "./expanded-flashcard-controls-logic";
import { resolveFlashcardP5Motion } from "./flashcard-p5-motion-logic";
import { P5GradeCascadeItem } from "./flashcard-p5-motion";
import { acquireSheetPresence } from "../sheet-presence";
import { SupportDiagramView } from "./support-diagram";
import { flashcardSupportDiagramId } from "./support-diagram-surfaces-logic";
import { SubjectBadge } from "../subject-badge";

const GRADES: FlashcardGrade[] = ["again", "hard", "good", "easy"];
const GRADE_KEYS: Record<FlashcardGrade, string> = {
  again: "practice.gradeAgain",
  hard: "practice.gradeHard",
  good: "practice.gradeGood",
  easy: "practice.gradeEasy",
};

export interface ExpandedFlashcardProps {
  visible: boolean;
  cards: Flashcard[];
  /** Index of the card to open at; internal navigation from there. */
  initialIndex: number;
  initialRevealed?: boolean;
  subjectName: (card: Flashcard) => string;
  onClose: () => void;
  /** Fired when the visible card/revealed state changes. */
  onPositionChange?: (index: number, revealed: boolean) => void;
  /** Review context: grade buttons once revealed. */
  onGrade?: (card: Flashcard, grade: FlashcardGrade) => void | Promise<void>;
  gradeLabel?: (card: Flashcard, grade: FlashcardGrade) => string;
  busy?: boolean;
  /** Home context: primary action under the card (open full review). */
  primaryAction?: { label: string; onPress: () => void } | undefined;
  /**
   * Front C1: window rect of the tapped card (Home carousel).
   * Optional — without it the entrance/exit stay centered, as in
   * the review contexts. An unusable rect also falls back.
   */
  originRect?: CarouselOriginRect | null | undefined;
  /**
   * Re-measure the origin card at close time (the row may have
   * settled since the tap). Null/unusable fades at center.
   */
  onMeasureOriginRect?: (() => Promise<CarouselOriginRect | null>) | undefined;
  /**
   * Pilot P5 review motion (flashcards review surface only).
   * Off (Home carousel, runners) keeps the previous behavior
   * exactly; on applies the approved P5 gesture described above.
   */
  reviewMotion?: boolean | undefined;
}

type ExpandedPhase = "closed" | "opening" | "open" | "closing";

interface FlightState {
  mode: ExpandedOpenMode | ExpandedCloseMode;
  /** Start transform for flight/return; null for center/fade. */
  transform: OriginFlightTransform | null;
  /** False for the one transparent frame before layout is known. */
  started: boolean;
}

/**
 * Memoized: parents (flashcards section / Home carousel) re-render
 * for state behind the modal; with stable callbacks the pile
 * (3 large gradient surfaces + RichText + shadow) no longer
 * re-renders with them. Internal index/revealed/transitioning
 * state still drives the card itself.
 */
export const ExpandedFlashcard = memo(function ExpandedFlashcard({
  visible,
  cards,
  initialIndex,
  initialRevealed = false,
  subjectName,
  onClose,
  onPositionChange,
  onGrade,
  gradeLabel,
  busy = false,
  primaryAction,
  originRect,
  onMeasureOriginRect,
  reviewMotion = false,
}: ExpandedFlashcardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const haptics = useHaptics();
  // Motion tokens by intent (theory item 10): card throw/return,
  // flip (reduced = crossfade), entrance settle.
  const cardMotion = resolveMotion(theme.motion, "card", { reducedMotion: reduced, lowEnd });
  // Pilot P5 decisions (review only); null keeps C1/B behavior.
  const p5 = useMemo(
    () =>
      reviewMotion ? resolveFlashcardP5Motion(theme.id, { reducedMotion: reduced, lowEnd }) : null,
    [lowEnd, reduced, reviewMotion, theme.id],
  );
  // Pilot B: one continuous flip on the theme's own flip curve.
  // P5 stretches it to ~450ms, drops the scale dip (no bounce)
  // and crossfades purely under reduced motion.
  const baseFlipMotion = resolveFlipMotion(theme.motion, { reducedMotion: reduced, lowEnd });
  const flipMotion = p5
    ? {
        durationMs: p5.flipMs,
        curve: theme.motion.curve[p5.flipCurve],
        dipScale: 1,
        crossfade: p5.flipCrossfade,
      }
    : baseFlipMotion;
  // Front C1: open/close voice per theme (spring or timing),
  // degraded for low-end / reduced motion in the logic module.
  // P5 expansion is a ~450ms timing on the theme voice curve
  // (never a spring overshoot on the review card).
  const baseFlightMotion = resolveExpandedFlightMotion(theme.id, {
    reducedMotion: reduced,
    lowEnd,
  });
  const flightMotion = p5
    ? {
        ...baseFlightMotion,
        open: {
          kind: "timing" as const,
          durationMs: p5.expandMs,
          curve: p5.expandCurve,
          nominalMs: p5.expandMs,
        },
        close: {
          kind: "timing" as const,
          durationMs: p5.closeMs,
          curve: p5.closeCurve,
          nominalMs: p5.closeMs,
        },
      }
    : baseFlightMotion;
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [index, setIndex] = useState(initialIndex);
  const [revealed, setRevealed] = useState(initialRevealed);
  // One stack transition at a time for buttons/flip: rapid taps
  // used to restart throws from stale indexes, making counters
  // jump back and forth (Gabriel's 2026-12-25 video). Grabbing
  // the card itself still interrupts, via the pan handler.
  const [transitioning, setTransitioning] = useState(false);
  // Front C1 phase machine: closing keeps the modal mounted
  // until the return/fade lands, only then onClose unmounts it.
  const [phase, setPhase] = useState<ExpandedPhase>("closed");
  const [flightState, setFlightState] = useState<FlightState>({
    mode: "center-scale",
    transform: null,
    started: false,
  });
  const phaseRef = useRef<ExpandedPhase>("closed");
  const flip = useRef(new Animated.Value(0)).current;
  /** 0 = at the origin/closed, 1 = fully expanded at center. */
  const progress = useRef(new Animated.Value(0)).current;
  const dragX = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  /** 0 = pile at rest, 1 = card underneath fully risen to the top. */
  const lift = useRef(new Animated.Value(0)).current;
  /** P5 reduced-motion swap crossfade (next/previous/grade). */
  const swapFade = useRef(new Animated.Value(1)).current;
  const flipping = useRef(false);
  /** Flip destination: 0 = front, 1 = back (progress value rests there). */
  const flipTarget = useRef<0 | 1>(initialRevealed ? 1 : 0);
  const flipSwapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revealedRef = useRef(initialRevealed);
  /** Bumped to cancel a running throw/return (interruptible). */
  const generation = useRef(0);
  /** A grade is being recorded: the throw must land, no grabbing. */
  const grading = useRef(false);
  const dragBase = useRef({ x: 0, y: 0 });
  const dragCurrent = useRef({ x: 0, y: 0 });
  /** A grade was recorded this opening: close fades at center. */
  const gradedRef = useRef(false);
  const initialIndexRef = useRef(initialIndex);
  const indexRef = useRef(initialIndex);
  /** Layout rect of the pile (content coordinates) + scroll offset. */
  const stackLayoutRef = useRef<CarouselOriginRect | null>(null);
  const modalScrollOffsetY = useRef(0);
  const openingStartedRef = useRef(false);
  const openingFallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Bumped to invalidate a pending close re-measurement. */
  const closeTokenRef = useRef(0);
  /** Bumped per progress retarget so stale completions no-op. */
  const progressGenerationRef = useRef(0);
  /** Last reported progress, for proportional retarget durations. */
  const progressValueRef = useRef(0);
  const deckLabelRef = useRef<unknown>(null);

  const stopStackAnimations = () => {
    generation.current += 1;
    dragX.stopAnimation();
    dragY.stopAnimation();
    lift.stopAnimation();
    swapFade.stopAnimation();
  };

  const resetStack = () => {
    dragX.setValue(0);
    dragY.setValue(0);
    lift.setValue(0);
    dragBase.current = { x: 0, y: 0 };
    dragCurrent.current = { x: 0, y: 0 };
  };

  /** Stop a running flip and rest it on `face` (stack moves win). */
  const cancelFlip = (face: 0 | 1) => {
    if (flipSwapTimer.current) clearTimeout(flipSwapTimer.current);
    flipSwapTimer.current = null;
    flipping.current = false;
    flipTarget.current = face;
    revealedRef.current = face === 1;
    setRevealed(face === 1);
    flip.stopAnimation();
    flip.setValue(face);
  };

  // Never leave timers behind on unmount.
  useEffect(
    () => () => {
      if (flipSwapTimer.current) clearTimeout(flipSwapTimer.current);
      if (openingFallbackTimer.current) clearTimeout(openingFallbackTimer.current);
    },
    [],
  );

  // Track the flight progress so an interrupt can retarget with a
  // duration proportional to the remaining travel, synchronously
  // (stopAnimation's native value report is async). The listener
  // only writes a ref — no re-render per frame.
  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      progressValueRef.current = value;
    });
    return () => progress.removeListener(id);
  }, [progress]);

  // Pilot P5: while the review card is expanded the island
  // dematerializes under the focus veil (sheet presence — the
  // expanded card is the only live glass, no glass-on-glass).
  // Released on close/unmount so it rematerializes during the
  // return. Timing rides a ref so theme/reduced changes while
  // open never churn the presence count.
  const p5PresenceRef = useRef({
    enterMs: 450,
    exitMs: 320,
    enterCurve: theme.motion.curve.decelerate,
    exitCurve: theme.motion.curve.accelerate,
  });
  if (p5) {
    p5PresenceRef.current = {
      enterMs: p5.expandMs,
      exitMs: p5.closeMs,
      enterCurve: theme.motion.curve[p5.expandCurve],
      exitCurve: theme.motion.curve[p5.closeCurve],
    };
  }
  const p5PresenceReleaseRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!reviewMotion || !visible) return undefined;
    const release = acquireSheetPresence(p5PresenceRef.current);
    p5PresenceReleaseRef.current = release;
    return () => {
      release();
      // A close interrupted by resumeOpen re-acquired presence
      // into the ref; that second acquire must also leave on
      // forced close/unmount, or the island stays dematerialized
      // for the rest of the session. Release is idempotent.
      p5PresenceReleaseRef.current?.();
      p5PresenceReleaseRef.current = null;
    };
  }, [reviewMotion, visible]);

  const cardWidth = Math.min(windowWidth - theme.spacing.md * 2, 520);
  // Height budget: card + controls + safe-area padding must fit the
  // window. Reserve the control height up front (stable across
  // flip: grade space is reserved whenever grading exists, not
  // only once revealed). The pile peeks ~26dp below the top card;
  // that overhang rides inside the scroll padding, not the budget.
  const controlsReserve =
    (onGrade ? 56 * 2 + theme.spacing.sm : primaryAction ? 72 : 0) + theme.spacing.sm + 56;
  const availableHeight =
    windowHeight -
    insets.top -
    insets.bottom -
    theme.spacing.lg * 2 -
    theme.spacing.md -
    controlsReserve;
  const cardHeight = Math.max(220, Math.min(cardWidth * 1.35, availableHeight, 640));
  const throwDistance = stackThrowDistance(windowWidth, cardWidth);

  const setPhaseBoth = (next: ExpandedPhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  /** Final centered rect in window coordinates, once laid out. */
  const finalRectNow = (): CarouselOriginRect | null => {
    const layout = stackLayoutRef.current;
    if (!layout) return null;
    return { ...layout, y: layout.y - modalScrollOffsetY.current };
  };

  /**
   * Drive the one open/close progress to `to`, retargeting from
   * wherever it currently is (interruptible, never queued):
   * springs keep their physics, timings scale with the remaining
   * travel. `onDone` runs only if this run actually lands.
   */
  const animateProgress = (to: 0 | 1, direction: "open" | "close", onDone?: () => void) => {
    const spec = direction === "open" ? flightMotion.open : flightMotion.close;
    const generation = ++progressGenerationRef.current;
    const done = ({ finished }: { finished: boolean }) => {
      // A newer retarget superseded this run: never complete stale.
      if (finished && progressGenerationRef.current === generation) onDone?.();
    };
    if (spec.kind === "spring") {
      const spring =
        spec.spring === "spatialDefault"
          ? theme.motion.scheme.spatialDefault
          : spec.spring === "spatialFast"
            ? theme.motion.scheme.spatialFast
            : theme.motion.spring.gentle;
      Animated.spring(progress, { toValue: to, ...spring, useNativeDriver: true }).start(done);
      return;
    }
    const durationMs = proportionalDurationMs(spec.durationMs, progressValueRef.current, to);
    if (durationMs <= 0) {
      progress.setValue(to);
      progressValueRef.current = to;
      onDone?.();
      return;
    }
    const curve = theme.motion.curve[spec.curve];
    Animated.timing(progress, {
      toValue: to,
      duration: durationMs,
      easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]),
      useNativeDriver: true,
    }).start(done);
  };

  /** TalkBack focus into the expanded card (deck label) on open. */
  const focusDeckLabel = () => {
    setTimeout(() => {
      try {
        const node = deckLabelRef.current;
        const handle = node
          ? findNodeHandle(node as unknown as Parameters<typeof findNodeHandle>[0])
          : null;
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      } catch {
        // Focus is an enhancement; never break opening for it.
      }
    }, 60);
  };

  /**
   * Start the opening once the final rect is known (first layout,
   * or the fallback estimate if layout never reports). Until then
   * the modal is transparent over the row, so the first visible
   * frame is already exactly over the tapped card.
   */
  const startOpening = (finalRect: CarouselOriginRect) => {
    if (openingStartedRef.current || phaseRef.current !== "opening") return;
    openingStartedRef.current = true;
    if (openingFallbackTimer.current) clearTimeout(openingFallbackTimer.current);
    openingFallbackTimer.current = null;
    const hasOrigin = isUsableCarouselOriginRect(originRect, windowWidth, windowHeight);
    let mode = resolveExpandedOpenMode({ hasOrigin, reducedMotion: reduced });
    let transform: OriginFlightTransform | null = null;
    if (mode === "flight" && originRect) {
      transform = originFlightTransform(originRect, finalRect);
      // Degenerate geometry degrades to the centered entrance.
      if (!transform) mode = "center-scale";
    }
    setFlightState({ mode, transform, started: true });
    focusDeckLabel();
    animateProgress(1, "open", () => {
      if (phaseRef.current === "opening") setPhaseBoth("open");
    });
  };

  const finishClose = () => {
    setPhaseBoth("closed");
    onClose();
  };

  const beginClose = (mode: ExpandedCloseMode, transform: OriginFlightTransform | null) => {
    setFlightState({ mode, transform, started: true });
    animateProgress(0, "close", () => {
      if (phaseRef.current === "closing") finishClose();
    });
  };

  /**
   * Close request from backdrop, close button, Android back or
   * the end of the deck after a grade. The modal stays mounted
   * through the return/fade; onClose fires only once it lands.
   * Returning re-measures the origin card where the row rests
   * now; a failed measurement fades at center instead.
   */
  const requestClose = () => {
    if (phaseRef.current === "closing" || phaseRef.current === "closed") return;
    // Island rematerializes during the return, not after it.
    p5PresenceReleaseRef.current?.();
    p5PresenceReleaseRef.current = null;
    // A close wins over a running flip/stack move: rest flat.
    cancelFlip(flipTarget.current);
    stopStackAnimations();
    setTransitioning(false);
    const mode = resolveExpandedCloseMode({
      hasOrigin: Boolean(originRect && onMeasureOriginRect),
      graded: gradedRef.current,
      navigatedAway: indexRef.current !== initialIndexRef.current,
      reducedMotion: reduced,
    });
    setPhaseBoth("closing");
    if (mode !== "return" || !onMeasureOriginRect) {
      beginClose(mode, null);
      return;
    }
    const token = ++closeTokenRef.current;
    void onMeasureOriginRect()
      .catch(() => null)
      .then((rect) => {
        if (closeTokenRef.current !== token || phaseRef.current !== "closing") return;
        const finalRect = finalRectNow();
        const transform =
          rect && finalRect && isUsableCarouselOriginRect(rect, windowWidth, windowHeight)
            ? originFlightTransform(rect, finalRect)
            : null;
        if (transform) beginClose("return", transform);
        else beginClose("fade-center", null);
      });
  };

  /** Tap/drag during closing (or opening) retargets back to open. */
  const resumeOpen = () => {
    if (phaseRef.current === "closing") {
      closeTokenRef.current += 1;
      setPhaseBoth("opening");
      if (reviewMotion && !p5PresenceReleaseRef.current) {
        p5PresenceReleaseRef.current = acquireSheetPresence(p5PresenceRef.current);
      }
    }
    if (phaseRef.current !== "opening") return;
    // Opening has not started yet (waiting for first layout):
    // it will fly on its own; do not run progress ahead of it.
    if (!openingStartedRef.current) return;
    animateProgress(1, "open", () => {
      if (phaseRef.current === "opening") setPhaseBoth("open");
    });
  };

  // (Re)open at the requested card. The flight itself starts on
  // first layout (startOpening) so its target rect is measured,
  // not estimated; the fallback covers a layout that never fires.
  useEffect(() => {
    if (!visible) {
      // Parent forced it gone (not our animated close, which sets
      // phase closed before calling onClose): respect it at once.
      if (phaseRef.current !== "closed") {
        closeTokenRef.current += 1;
        progressGenerationRef.current += 1;
        if (openingFallbackTimer.current) clearTimeout(openingFallbackTimer.current);
        progress.stopAnimation();
        setPhaseBoth("closed");
      }
      return;
    }
    if (phaseRef.current !== "closed") return;
    stopStackAnimations();
    resetStack();
    swapFade.setValue(1);
    // A grade interrupted by closing must not poison this
    // opening: its completion is generation-guarded, and the
    // new opening starts ungraded and interactive.
    grading.current = false;
    setTransitioning(false);
    const startIndex = Math.min(Math.max(initialIndex, 0), Math.max(cards.length - 1, 0));
    initialIndexRef.current = startIndex;
    indexRef.current = startIndex;
    gradedRef.current = false;
    setIndex(startIndex);
    setRevealed(initialRevealed);
    cancelFlip(initialRevealed ? 1 : 0);
    openingStartedRef.current = false;
    progressGenerationRef.current += 1;
    progress.setValue(0);
    progressValueRef.current = 0;
    setFlightState({ mode: "center-scale", transform: null, started: false });
    setPhaseBoth("opening");
    openingFallbackTimer.current = setTimeout(() => {
      startOpening({
        x: (windowWidth - cardWidth) / 2,
        y: (windowHeight - cardHeight) / 2,
        width: cardWidth,
        height: cardHeight,
      });
    }, 150);
  }, [visible]);

  // Android back closes the expanded card first, back to position
  // (same return/fade as backdrop and the close button).
  useBackHandler(
    BACK_PRIORITY.overlay,
    () => {
      requestClose();
      return true;
    },
    { enabled: visible },
  );

  const settleOn = (nextIndex: number) => {
    setTransitioning(false);
    indexRef.current = nextIndex;
    setIndex(nextIndex);
    setRevealed(false);
    cancelFlip(0);
    resetStack();
    onPositionChange?.(nextIndex, false);
  };

  /**
   * Throw the top card off the pile in `direction` while the card
   * underneath rises; `after` runs once it has left (swap to the
   * next card, or close at the end of the deck). `beforeSwap`
   * (recording a grade) runs in parallel with the throw and the
   * swap waits for both.
   */
  const throwOff = (direction: -1 | 1, after: () => void, beforeSwap?: () => Promise<void>) => {
    if (reduced) {
      // One swap at a time, exactly like the throw path:
      // without transitioning, rapid Next/Previous taps and a
      // flip could all race the same 80ms crossfade. The
      // generation guard keeps a close (or a reopened card)
      // from being hijacked by this swap landing late; whoever
      // invalidated it owns grading/transitioning from there.
      cancelFlip(flipTarget.current);
      stopStackAnimations();
      setTransitioning(true);
      const gen = generation.current;
      void (async () => {
        if (!p5) {
          try {
            await beforeSwap?.();
          } catch {
            if (generation.current === gen) {
              grading.current = false;
              setTransitioning(false);
            }
            return;
          }
          if (generation.current !== gen) return;
          after();
          return;
        }
        // Pilot P5 reduced: pure crossfade — fade the graded
        // card out while the grade records, swap front-only,
        // fade the next card in. No travel, rotation or scale.
        const fadeOut = new Promise<void>((resolve) => {
          Animated.timing(swapFade, {
            toValue: 0,
            duration: p5.exitMs,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }).start(() => resolve());
        });
        try {
          await Promise.all([fadeOut, beforeSwap?.() ?? Promise.resolve()]);
        } catch {
          if (generation.current !== gen) return;
          grading.current = false;
          setTransitioning(false);
          Animated.timing(swapFade, {
            toValue: 1,
            duration: p5.exitMs,
            useNativeDriver: true,
          }).start();
          return;
        }
        if (generation.current !== gen) return;
        after();
        Animated.timing(swapFade, {
          toValue: 1,
          duration: p5.nextBornMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start();
      })();
      return;
    }
    // A throw wins over a running flip: rest on the destination
    // face so the card leaves flat, not edge-on.
    cancelFlip(flipTarget.current);
    stopStackAnimations();
    setTransitioning(true);
    const gen = generation.current;
    haptics("selection");
    // P5 graded exit: ~420ms decelerate with the rotation
    // capped slight (dragRotate below); the card underneath
    // rises from the pile in the same gesture, front only.
    const exitMs = p5 ? p5.exitMs : cardMotion.durationMs;
    const thrown = new Promise<void>((resolve) => {
      Animated.parallel([
        Animated.timing(dragX, {
          toValue: direction * throwDistance,
          duration: exitMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(dragY, {
          toValue: 44,
          duration: exitMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(lift, {
          toValue: 1,
          ...cardMotion.spring,
          useNativeDriver: true,
        }),
      ]).start(() => resolve());
    });
    void (async () => {
      try {
        await Promise.all([thrown, beforeSwap?.() ?? Promise.resolve()]);
      } catch {
        // Recording failed: the card comes back onto the pile
        // instead of vanishing ungraded.
        if (generation.current === gen) {
          grading.current = false;
          setTransitioning(false);
          springBack();
        }
        return;
      }
      if (generation.current !== gen) return;
      after();
    })();
  };

  const goNext = (direction: -1 | 1 = -1) => {
    if (grading.current || transitioning || index >= cards.length - 1) return;
    const target = index + 1;
    throwOff(direction, () => settleOn(target));
  };

  /**
   * Bring the previous card back onto the pile: it flies in from
   * the right (or from wherever the finger released it) while the
   * card it covers sinks back into the stack.
   */
  const goPrevious = (fromX?: number) => {
    if (grading.current || transitioning || index <= 0) return;
    const target = index - 1;
    if (reduced) {
      if (!p5) {
        settleOn(target);
        return;
      }
      // P5 reduced: crossfade to the previous card, front only.
      // Transitioning + generation guard, as in throwOff: rapid
      // taps cannot race the fade and a close cannot be undone
      // by this swap landing after it.
      cancelFlip(flipTarget.current);
      stopStackAnimations();
      setTransitioning(true);
      const gen = generation.current;
      Animated.timing(swapFade, {
        toValue: 0,
        duration: p5.exitMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished || generation.current !== gen) return;
        settleOn(target);
        Animated.timing(swapFade, {
          toValue: 1,
          duration: p5.nextBornMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start();
      });
      return;
    }
    stopStackAnimations();
    setTransitioning(true);
    const gen = generation.current;
    haptics("selection");
    indexRef.current = target;
    setIndex(target);
    cancelFlip(0);
    onPositionChange?.(target, false);
    dragX.setValue(fromX ?? throwDistance);
    dragY.setValue(36);
    lift.setValue(1);
    dragCurrent.current = { x: fromX ?? throwDistance, y: 36 };
    Animated.parallel([
      Animated.spring(dragX, {
        toValue: 0,
        ...cardMotion.spring,
        useNativeDriver: true,
      }),
      Animated.spring(dragY, {
        toValue: 0,
        ...cardMotion.spring,
        useNativeDriver: true,
      }),
      Animated.timing(lift, {
        toValue: 0,
        duration: cardMotion.durationMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(() => {
      if (generation.current === gen) {
        resetStack();
        setTransitioning(false);
      }
    });
  };

  const springBack = () => {
    if (reduced) {
      resetStack();
      return;
    }
    stopStackAnimations();
    setTransitioning(true);
    const gen = generation.current;
    Animated.parallel([
      Animated.spring(dragX, { toValue: 0, ...cardMotion.spring, useNativeDriver: true }),
      Animated.spring(dragY, { toValue: 0, ...cardMotion.spring, useNativeDriver: true }),
      Animated.spring(lift, { toValue: 0, ...cardMotion.spring, useNativeDriver: true }),
    ]).start(() => {
      if (generation.current === gen) {
        resetStack();
        setTransitioning(false);
      }
    });
  };

  /**
   * Pilot B flip: ONE continuous 0->180deg turn (progress 0..1)
   * on the theme's flip curve, face swapping as it crosses
   * profile (0.5) — angular velocity never zeroes edge-on, unlike
   * the old two easeInOut halves. Interruptible: tapping mid-turn
   * reverses from the current angle toward the other face, with
   * duration proportional to the remaining travel. Reduced motion
   * rides the same progress as an 80ms crossfade (opacity dip,
   * rotation zeroed below); low-end keeps the turn at 240ms.
   */
  const startFlip = (from: number, to: 0 | 1) => {
    flipTarget.current = to;
    flipping.current = true;
    if (flipSwapTimer.current) clearTimeout(flipSwapTimer.current);
    flipSwapTimer.current = null;
    const distance = Math.abs(to - from);
    const durationMs = Math.max(1, flipMotion.durationMs * distance);
    const crossesProfile = (from - 0.5) * (to - 0.5) < 0;
    if (crossesProfile && distance > 0) {
      const easedFraction = (0.5 - from) / (to - from);
      const swapMs = durationMs * bezierTimeForProgress(flipMotion.curve, easedFraction);
      flipSwapTimer.current = setTimeout(() => {
        flipSwapTimer.current = null;
        revealedRef.current = to === 1;
        setRevealed(to === 1);
        onPositionChange?.(index, to === 1);
      }, swapMs);
    }
    Animated.timing(flip, {
      toValue: to,
      duration: durationMs,
      easing: Easing.bezier(
        flipMotion.curve[0],
        flipMotion.curve[1],
        flipMotion.curve[2],
        flipMotion.curve[3],
      ),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished) return;
      flipping.current = false;
      // Safety net if the swap timer was starved: the resting
      // face always matches the destination.
      if (revealedRef.current !== (to === 1)) {
        revealedRef.current = to === 1;
        setRevealed(to === 1);
        onPositionChange?.(index, to === 1);
      }
    });
  };

  const toggleFlip = () => {
    // Tapping the card while it is leaving cancels the close and
    // retargets the flight back open instead of flipping mid-exit.
    if (phaseRef.current === "closing") {
      resumeOpen();
      return;
    }
    if (grading.current || transitioning) return;
    if (Math.abs(dragCurrent.current.x) > 24) return;
    const to: 0 | 1 = flipTarget.current === 1 ? 0 : 1;
    if (flipping.current) {
      // Reverse from exactly where the card is; stopAnimation
      // reports the native-driven value.
      flip.stopAnimation((current) => startFlip(current, to));
      return;
    }
    startFlip(flipTarget.current, to);
  };

  // Perf + crash guard: ONE PanResponder for the modal's life,
  // latest handlers ride a ref instead of recreating per render.
  // Every hook in this component MUST stay above the early return
  // below: hooks after it crashed the app on open (Gabriel,
  // 2026-12-22, hooks-order regression test guards this).
  const handlersRef = useRef<{
    onGrant: () => void;
    onMove: (dx: number, dy: number) => void;
    onRelease: (dx: number, vx: number) => void;
    canDrag: () => boolean;
  }>({
    onGrant: () => {},
    onMove: () => {},
    onRelease: () => {},
    canDrag: () => false,
  });
  handlersRef.current = {
    // Grabbing mid-throw interrupts it (full motion), but a
    // reduced crossfade has no travel to hand to the finger:
    // grabbing it would strand the card at partial opacity.
    canDrag: () => !grading.current && !(reduced && transitioning),
    onGrant: () => {
      // Grabbing during opening/closing retargets the flight
      // back to open; the drag then wins as usual.
      if (phaseRef.current === "closing" || phaseRef.current === "opening") resumeOpen();
      // Grabbing mid-throw/return interrupts it: the finger takes
      // over from exactly where the card is.
      stopStackAnimations();
      setTransitioning(false);
      dragX.stopAnimation((value) => {
        dragBase.current.x = value;
      });
      dragY.stopAnimation((value) => {
        dragBase.current.y = value;
      });
    },
    onMove: (dx, dy) => {
      if (reduced) return;
      const x = dragBase.current.x + dx;
      const y = dragBase.current.y + dy * STACK_VERTICAL_FOLLOW;
      dragCurrent.current = { x, y };
      dragX.setValue(x);
      dragY.setValue(y);
      lift.setValue(stackRiseProgress(x));
    },
    onRelease: (dx, vx) => {
      const totalX = dragBase.current.x + dx;
      const action = stackReleaseAction(totalX, vx, index < cards.length - 1, index > 0);
      dragBase.current = { x: 0, y: 0 };
      if (action === "next") goNext(-1);
      else if (action === "previous") goPrevious(Math.max(totalX, 0));
      else springBack();
    },
  };
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        handlersRef.current.canDrag() &&
        Math.abs(gesture.dx) > 24 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onMoveShouldSetPanResponderCapture: (_event, gesture) =>
        handlersRef.current.canDrag() &&
        Math.abs(gesture.dx) > 24 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderGrant: () => handlersRef.current.onGrant(),
      onPanResponderMove: (_event, gesture) => handlersRef.current.onMove(gesture.dx, gesture.dy),
      onPanResponderRelease: (_event, gesture) =>
        handlersRef.current.onRelease(gesture.dx, gesture.vx),
      onPanResponderTerminate: (_event, gesture) =>
        handlersRef.current.onRelease(gesture.dx, gesture.vx),
    }),
  ).current;

  const card = cards[index];
  const area = theme.areas.practice;
  // Grade labels computed once per card/reveal: gradeLabel runs
  // previewSchedule (4 schedule computations) per call and was
  // invoked for all 4 buttons on every render.
  const gradeLabels = useMemo(
    () => (card && revealed && gradeLabel ? GRADES.map((grade) => gradeLabel(card, grade)) : null),
    [card, gradeLabel, revealed],
  );
  const styles = useMemo(
    () =>
      StyleSheet.create({
        // Container stays transparent; the darkening is its own
        // layer so its opacity can ride the open/close progress
        // (0 → 0.9) without fading the card with it.
        backdrop: { flex: 1 },
        backdropDim: {
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          // P5 focus veil: alpha by theme voice (Liquid Glass
          // lighter so the ambient stays alive behind it).
          backgroundColor: p5 ? `rgba(0,0,0,${p5.veilAlpha})` : "rgba(0,0,0,0.9)",
        },
        backdropPress: {
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
        },
        // Scrollable centering as the last resort on very short
        // windows: controls stay reachable instead of clipped.
        scrollContent: {
          flexGrow: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: theme.spacing.md,
          paddingTop: theme.spacing.lg + insets.top,
          paddingBottom: theme.spacing.lg + insets.bottom,
          gap: theme.spacing.md,
        },
        stackWrap: { width: cardWidth, height: cardHeight },
        stackLayer: {
          position: "absolute",
          top: 0,
          left: 0,
          width: cardWidth,
          height: cardHeight,
        },
        topCard: {
          width: cardWidth,
          height: cardHeight,
          borderRadius: theme.shape.card,
          // Depth shadow so the top card reads as lifted off the pile.
          shadowColor: "#000000",
          shadowOpacity: 0.38,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 14 },
          elevation: 14,
        },
        surface: { width: cardWidth, height: cardHeight },
        content: { flex: 1, padding: theme.spacing.lg, gap: theme.spacing.md },
        topRow: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: theme.spacing.md,
        },
        deckLabelWrap: { flex: 1, minWidth: 0 },
        deckLabel: {
          flex: 1,
          minWidth: 0,
          color: area.onContainerMuted,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "700",
        },
        badge: {
          flexShrink: 0,
          minHeight: 36,
          justifyContent: "center",
          paddingHorizontal: theme.spacing.md,
          borderRadius: theme.shape.full,
          backgroundColor: theme.colors.badgeSurface,
          borderWidth: theme.effects.glassBorderWidth,
          borderColor: area.glassBorder,
        },
        badgeText: {
          color: theme.colors.onBadgeSurface,
          fontSize: typography.label,
          fontWeight: "800",
        },
        closeSpacer: { width: 48, height: 48 },
        textScroll: { flex: 1 },
        textContent: { flexGrow: 1, justifyContent: "center", paddingVertical: theme.spacing.md },
        // Back with a support diagram: answer first, diagram below
        // at full card width; the face scrolls internally instead
        // of shrinking the diagram (Piloto D spec).
        textContentWithDiagram: {
          flexGrow: 1,
          justifyContent: "flex-start",
          paddingVertical: theme.spacing.md,
          gap: theme.spacing.md,
        },
        front: {
          textAlign: "center",
          color: area.onContainer,
          fontSize: typography.questionStem + 3,
          lineHeight: (typography.questionStem + 3) * typography.readingLineHeightMultiplier,
          fontWeight: "600",
        },
        back: {
          textAlign: "center",
          color: area.onContainer,
          fontSize: typography.questionAlternative + 2,
          lineHeight: (typography.questionAlternative + 2) * typography.readingLineHeightMultiplier,
          fontWeight: "600",
        },
        hintRow: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: theme.spacing.xs,
        },
        hint: {
          flexShrink: 1,
          textAlign: "center",
          color: area.onContainerMuted,
          fontSize: typography.label,
          lineHeight: typography.label * typography.lineHeightMultiplier,
          fontWeight: "700",
        },
        controls: { width: cardWidth, gap: theme.spacing.sm },
        navRow: { flexDirection: "row", gap: theme.spacing.sm, width: cardWidth },
        navPrevious: { flex: FLASHCARD_NAV_FLEX.previous, minWidth: 0 },
        navFlip: { flex: FLASHCARD_NAV_FLEX.flip, minWidth: 0 },
        navNext: { flex: FLASHCARD_NAV_FLEX.next, minWidth: 0 },
        gradeGrid: {
          flexDirection: "row",
          flexWrap: "wrap",
          gap: theme.spacing.sm,
          width: cardWidth,
        },
        gradeItem: { flexBasis: "48%", flexGrow: 1, minWidth: 0 },
      }),
    [area, cardHeight, cardWidth, insets.bottom, insets.top, p5, theme, typography],
  );
  // Rendered through the closing flight/fade even though the
  // parent still holds visible=true; phase closed is the only
  // unmount (finishClose fires onClose right after setting it).
  if (phase === "closed" || !card) return null;
  // Low-end tier: one peeking card instead of two (frame budget).
  const peekCount = Math.min(stackPeekCount(cards.length - 1 - index), lowEnd ? 1 : 2);

  const frontDisplay = revealed
    ? clozeFilledText(card.front)
    : (parseCloze(card.front)?.blankedText ?? card.front);
  // Piloto D: support diagram on the BACK only. The match prompt
  // is the front as shown pre-reveal (cloze blanked, so the hidden
  // answer cannot trigger it); the back text never enters the
  // match. `revealed` false always yields null — the front face,
  // pile peeks and Home carousel previews never carry a diagram.
  const backDiagramId = flashcardSupportDiagramId({
    front: parseCloze(card.front)?.blankedText ?? card.front,
    subjectName: subjectName(card),
    revealed,
  });
  // Progress 0..1 = 0..180deg. The single surface swaps face at
  // profile, so the displayed angle jumps +90 -> -90 edge-on
  // (invisible) and keeps rising: angular velocity is continuous
  // through the turn instead of zeroing at the side.
  const rotateY = flip.interpolate({
    inputRange: [0, 0.499, 0.501, 1],
    outputRange: flipMotion.crossfade
      ? ["0deg", "0deg", "0deg", "0deg"]
      : ["0deg", "89.8deg", "-89.8deg", "0deg"],
  });
  const flipOpacity = flip.interpolate({
    inputRange: [0, 0.5, 1],
    // P5 reduced is a pure crossfade (through zero at profile,
    // where the face swaps); legacy keeps its 0.25 floor.
    outputRange: flipMotion.crossfade ? [1, p5 ? 0 : 0.25, 1] : [1, 1, 1],
  });
  // P5 turn shading: darkening + light edge peak edge-on and
  // are zero on both faces (resting text never dimmed).
  const flipDarken = flip.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, p5?.darkenPeak ?? 0, 0],
  });
  const flipLightEdge = flip.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, p5?.lightEdgePeak ?? 0, 0],
  });
  const flipScale = flip.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [1, flipMotion.dipScale, 1],
  });
  // Front C1 progress wiring: backdrop/peeks/controls fade with
  // the same progress (clamped against spring overshoot); the
  // pile itself flies (origin transform), scales from center, or
  // stays put for a fade, per the resolved mode. In flight the
  // top card is opaque from the first frame — it starts exactly
  // over the tapped card, same front, no answer shown.
  const progressClamped = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const controlsOpacity = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, 0, 1],
    extrapolate: "clamp",
  });
  const flight = flightState.transform;
  const stackTransform = flight
    ? [
        {
          translateX: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [flight.translateX, 0],
          }),
        },
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [flight.translateY, 0],
          }),
        },
        {
          scaleX: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.scaleX, 1] }),
        },
        {
          scaleY: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.scaleY, 1] }),
        },
      ]
    : flightState.mode === "center-scale"
      ? [
          {
            scale: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [CENTERED_ENTRANCE_SCALE_FROM, 1],
            }),
          },
        ]
      : [];
  const topCardOpacity = !flightState.started
    ? 0
    : Animated.multiply(
        flight ? flipOpacity : Animated.multiply(progressClamped, flipOpacity),
        swapFade,
      );
  const dragRotate = dragX.interpolate({
    inputRange: [-260, 0, 260],
    // P5: slight rotation only, drag and graded exit alike.
    outputRange: p5
      ? [`${-p5.exitRotationDeg}deg`, "0deg", `${p5.exitRotationDeg}deg`]
      : [`${stackDragRotation(-260)}deg`, "0deg", `${stackDragRotation(260)}deg`],
    extrapolate: "clamp",
  });

  /**
   * A card peeking from the pile. Front only (cloze blanked) —
   * never an answer — and hidden from TalkBack: it is the next
   * card's preview, announced when it becomes the top card.
   * As `lift` goes 0→1 each layer rises one step toward the top.
   */
  const renderStackLayer = (depth: number) => {
    const layerCard = cards[index + depth];
    if (!layerCard) return null;
    const from = stackLayer(depth);
    const to = depth === 1 ? { scale: 1, translateY: 0, rotateDeg: 0, opacity: 1 } : stackLayer(1);
    const layerFront = parseCloze(layerCard.front)?.blankedText ?? layerCard.front;
    const layerSubject = subjectName(layerCard);
    return (
      <Animated.View
        key={["stack", depth, layerCard.id].join("-")}
        style={[
          styles.stackLayer,
          {
            // Peeks enter/leave with the same open/close progress,
            // no animation of their own (front C1 spec).
            opacity: Animated.multiply(
              progressClamped,
              lift.interpolate({ inputRange: [0, 1], outputRange: [from.opacity, to.opacity] }),
            ),
            transform: [
              {
                translateY: lift.interpolate({
                  inputRange: [0, 1],
                  outputRange: [from.translateY, to.translateY],
                }),
              },
              {
                scale: lift.interpolate({
                  inputRange: [0, 1],
                  outputRange: [from.scale, to.scale],
                }),
              },
              {
                rotate: lift.interpolate({
                  inputRange: [0, 1],
                  outputRange: [`${from.rotateDeg}deg`, `${to.rotateDeg}deg`],
                }),
              },
            ],
          },
        ]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <GradientSurface
          area={area}
          decorativeIcon="cards-outline"
          style={styles.surface}
          // The card directly underneath must already carry the
          // top card's vivid surface: as a neutral "supporting"
          // surface it showed gray during the throw and popped
          // to the subject color on settle (video, 2026-12-25).
          // Depth still reads from scale/rotation/opacity.
          emphasis={depth === 1 ? undefined : "supporting"}
          vivid={depth === 1 ? true : undefined}
        >
          {/* Content fades in only as this card becomes the top
              one (lift -> 1): rendering subject/counter/front at
              full opacity underneath duplicated the top card's
              text and counter throughout the transition. For
              Anterior the same curve fades the covered card out. */}
          <Animated.View
            style={[
              styles.content,
              {
                opacity:
                  depth === 1
                    ? lift.interpolate({
                        inputRange: [0, 0.82, 1],
                        outputRange: [0, 0, 1],
                      })
                    : 0,
              },
            ]}
          >
            <View style={styles.topRow}>
              <SubjectBadge subjectName={layerSubject} size={28} />
              <Text style={styles.deckLabel} numberOfLines={2}>
                {layerSubject}
              </Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {[index + depth + 1, cards.length].join(" / ")}
                </Text>
              </View>
              <View style={styles.closeSpacer} />
            </View>
            <View style={[styles.textScroll, styles.textContent]}>
              <RichText text={layerFront} style={styles.front} />
            </View>
            <View style={styles.hintRow}>
              <Icon name="gesture-tap" size={20} color={area.onContainerMuted} />
              <Text style={styles.hint}>{t("declutter.flashcardTapHint")}</Text>
            </View>
          </Animated.View>
        </GradientSurface>
      </Animated.View>
    );
  };

  return (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={requestClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {/* Backdrop is a sibling behind the content, never an ancestor
          button: nesting every control inside one Pressable made
          TalkBack treat the whole modal as a single "close" button
          and hid the card text. The visible close button is the
          accessible affordance; backdrop tap still closes. */}
      {/* Fresh emphasis budget: the expanded card is its own
          screen — top card is the one vivid surface, pile peeks
          stay neutral + tint. */}
      <EmphasisBudgetProvider>
        <View style={styles.backdrop}>
          <Animated.View
            style={[styles.backdropDim, { opacity: progressClamped }]}
            pointerEvents="none"
          />
          <Pressable style={styles.backdropPress} onPress={requestClose} accessible={false} />
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            scrollEventThrottle={16}
            onScroll={(event) => {
              modalScrollOffsetY.current = event.nativeEvent.contentOffset.y;
            }}
          >
            <Animated.View
              style={[styles.stackWrap, { transform: stackTransform }]}
              onLayout={(event) => {
                const { x, y, width, height } = event.nativeEvent.layout;
                stackLayoutRef.current = { x, y, width, height };
                // First layout of an opening: the flight target is
                // now measured, start from the origin rect.
                if (phaseRef.current === "opening" && !openingStartedRef.current) {
                  startOpening({ x, y: y - modalScrollOffsetY.current, width, height });
                }
              }}
            >
              {/* Deepest first so the nearer card paints above it. */}
              {peekCount >= 2 ? renderStackLayer(2) : null}
              {peekCount >= 1 ? renderStackLayer(1) : null}
              <Animated.View
                style={[
                  styles.topCard,
                  {
                    opacity: topCardOpacity,
                    transform: [
                      { perspective: p5 ? p5.perspective : 900 },
                      { translateX: dragX },
                      { translateY: dragY },
                      { rotate: dragRotate },
                      { scale: flipScale },
                      { rotateY },
                    ],
                  },
                ]}
                {...pan.panHandlers}
              >
                {/* Tap-to-flip for sighted users; not an accessibility
                element itself, so deck label, card text, hint and the
                close button stay individually reachable. Flipping is
                also on the labeled nav button below. */}
                <Pressable
                  testID="flashcard-expanded-card"
                  // P5: flipping is intentional — only the labeled
                  // "Virar cartão" button turns the card, never a
                  // stray tap during the attempt pause.
                  onPress={reviewMotion ? undefined : toggleFlip}
                  accessible={false}
                >
                  <GradientSurface
                    area={area}
                    decorativeIcon="cards-outline"
                    style={styles.surface}
                  >
                    <View style={styles.content}>
                      <View style={styles.topRow}>
                        <SubjectBadge subjectName={subjectName(card)} size={28} />
                        {/* 2-line visual cap; TalkBack gets the full
                          deck label, never the ellipsized text. The
                          wrapper is the focus target on open (front
                          C1: focus goes to the expanded card). */}
                        <View
                          ref={(node) => {
                            deckLabelRef.current = node;
                          }}
                          accessible
                          accessibilityLabel={subjectName(card)}
                          style={styles.deckLabelWrap}
                        >
                          <Text
                            style={styles.deckLabel}
                            numberOfLines={2}
                            accessibilityElementsHidden
                            importantForAccessibility="no-hide-descendants"
                          >
                            {subjectName(card)}
                          </Text>
                        </View>
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>
                            {[index + 1, cards.length].join(" / ")}
                          </Text>
                        </View>
                        <IconButton
                          testID="flashcard-close"
                          icon="close"
                          label={t("practice.close")}
                          glass
                          onPress={requestClose}
                        />
                      </View>
                      <ScrollView
                        style={styles.textScroll}
                        contentContainerStyle={
                          backDiagramId ? styles.textContentWithDiagram : styles.textContent
                        }
                        showsVerticalScrollIndicator={false}
                      >
                        <RichText
                          text={revealed ? card.back : frontDisplay}
                          style={revealed ? styles.back : styles.front}
                        />
                        {/* Back only (backDiagramId is null on the
                            front): labeled simplified/not-official,
                            alt text, tap to enlarge. Its own
                            Pressable inside the card's tap-to-flip
                            Pressable — the inner press wins, so
                            enlarging never flips the card back
                            (same nesting as the close button). */}
                        {backDiagramId ? <SupportDiagramView diagramId={backDiagramId} /> : null}
                      </ScrollView>
                      <View style={styles.hintRow}>
                        <Icon
                          name={reviewMotion && !revealed ? "lightbulb-outline" : "gesture-tap"}
                          size={20}
                          color={area.onContainerMuted}
                        />
                        <Text style={styles.hint}>
                          {t(
                            reviewMotion
                              ? revealed
                                ? "declutter.flashcardGradeHint"
                                : "declutter.flashcardAttemptHint"
                              : "declutter.flashcardTapHint",
                          )}
                        </Text>
                      </View>
                    </View>
                    {p5 ? (
                      <>
                        {/* Turn shading + Liquid rim: decorative,
                            opacity-only, zero at rest. The card
                            stays an opaque neutral surface — rim
                            light, never glass-on-glass. */}
                        <Animated.View
                          pointerEvents="none"
                          accessibilityElementsHidden
                          importantForAccessibility="no-hide-descendants"
                          style={[
                            StyleSheet.absoluteFill,
                            { backgroundColor: "#000000", opacity: flipDarken },
                          ]}
                        />
                        <Animated.View
                          pointerEvents="none"
                          accessibilityElementsHidden
                          importantForAccessibility="no-hide-descendants"
                          style={{
                            position: "absolute",
                            top: 0,
                            bottom: 0,
                            left: "50%",
                            width: 3,
                            marginLeft: -1.5,
                            backgroundColor: "#FFFFFF",
                            opacity: flipLightEdge,
                          }}
                        />
                        {p5.family === "liquidGlass" ? (
                          <View
                            pointerEvents="none"
                            accessibilityElementsHidden
                            importantForAccessibility="no-hide-descendants"
                            style={[
                              StyleSheet.absoluteFill,
                              {
                                borderRadius: theme.shape.card,
                                borderWidth: theme.effects.glassBorderWidth,
                                borderColor: area.glassBorder,
                              },
                            ]}
                          />
                        ) : null}
                      </>
                    ) : null}
                  </GradientSurface>
                </Pressable>
              </Animated.View>
            </Animated.View>

            {/* P5: controls fade with the flight; while they are
                invisible (opening/closing) they must be inert
                for touch and TalkBack alike — a grade or flip
                landing mid-flight races the expansion/return.
                Legacy (Home carousel) keeps its exact behavior. */}
            <Animated.View
              style={[styles.controls, { opacity: controlsOpacity }]}
              pointerEvents={!reviewMotion || phase === "open" ? "auto" : "none"}
              accessibilityElementsHidden={reviewMotion && phase !== "open"}
              importantForAccessibility={
                !reviewMotion || phase === "open" ? "auto" : "no-hide-descendants"
              }
            >
              {reviewMotion && onGrade && !revealed ? (
                /* P5 attempt pause: one intentional, full-width
                   "Virar cartão" where the grades will cascade —
                   same reserved height, so revealing never shifts
                   the card. Answer stays hidden until this tap. */
                <View
                  style={{
                    minHeight: 56 * 2 + theme.spacing.sm,
                    justifyContent: "center",
                  }}
                >
                  <AppButton
                    testID="flashcard-flip"
                    label={t("declutter.flashcardFlip")}
                    icon="swap-horizontal"
                    variant="primary"
                    disabled={transitioning}
                    onPress={toggleFlip}
                  />
                </View>
              ) : onGrade && revealed ? (
                <View style={styles.gradeGrid}>
                  {GRADES.map((grade, gradeIndex) => {
                    const button = (
                      <AppButton
                        testID={"flashcard-grade-" + grade}
                        label={gradeLabels?.[gradeIndex] ?? t(GRADE_KEYS[grade])}
                        variant={
                          grade === "easy" ? "primary" : grade === "again" ? "danger" : "tonal"
                        }
                        compact
                        busy={busy}
                        onPress={() => {
                          if (grading.current) return;
                          grading.current = true;
                          // The graded card leaves the row on
                          // close: closing fades at center rather
                          // than returning to its old slot (C1).
                          gradedRef.current = true;
                          const gradedCard = card;
                          const target = index + 1;
                          throwOff(
                            gradeThrowDirection(grade),
                            () => {
                              grading.current = false;
                              if (target < cards.length) settleOn(target);
                              else requestClose();
                            },
                            async () => {
                              await onGrade(gradedCard, grade);
                            },
                          );
                        }}
                      />
                    );
                    // P5: grades cascade in (keyed by card so the
                    // next card's grades cascade again after its
                    // flip); legacy renders them settled at once.
                    return p5 ? (
                      <P5GradeCascadeItem
                        key={[index, card.id, grade].join("-")}
                        index={gradeIndex}
                        motion={p5}
                        baseDelayMs={p5.flipCrossfade ? 0 : 160}
                        style={styles.gradeItem}
                      >
                        {button}
                      </P5GradeCascadeItem>
                    ) : (
                      <View key={grade} style={styles.gradeItem}>
                        {button}
                      </View>
                    );
                  })}
                </View>
              ) : primaryAction ? (
                <View>
                  <AppButton
                    label={primaryAction.label}
                    variant="cta"
                    onPress={primaryAction.onPress}
                  />
                </View>
              ) : null}
              <View style={styles.navRow}>
                <View style={styles.navPrevious}>
                  <AppButton
                    testID="flashcard-previous"
                    label={t("practice.previous")}
                    icon="chevron-left"
                    variant="secondary"
                    compact
                    disabled={index === 0 || transitioning}
                    onPress={() => goPrevious()}
                  />
                </View>
                <View style={styles.navFlip}>
                  <AppButton
                    testID={reviewMotion ? "flashcard-flip-back" : "flashcard-flip"}
                    label={t("declutter.flashcardFlipShort")}
                    accessibilityLabel={t("declutter.flashcardFlip")}
                    icon="swap-horizontal"
                    variant="tonal"
                    compact
                    disabled={transitioning}
                    onPress={toggleFlip}
                  />
                </View>
                <View style={styles.navNext}>
                  <AppButton
                    testID="flashcard-next"
                    label={t("practice.next")}
                    icon="chevron-right"
                    variant="secondary"
                    compact
                    disabled={index >= cards.length - 1 || transitioning}
                    onPress={() => goNext(-1)}
                  />
                </View>
              </View>
            </Animated.View>
          </ScrollView>
        </View>
      </EmphasisBudgetProvider>
    </Modal>
  );
});
