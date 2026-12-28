/**
 * Accordion motion (Pilot D1): one rotating chevron + measured
 * height reveal, replacing the dry `{expanded ? <content/> : null}`
 * + chevron-up/down swap at every accordion surface. Voice comes
 * from the theme `motion.accordion` token via
 * `resolveAccordionMotion` — components never branch by theme id,
 * and no glass is added (accordion content is neutral content
 * material in Liquid Glass; the island is untouched).
 *
 * Rules (report §2/§3):
 * - Content mounts only after the expand touch, inside a clipped
 *   height-0 frame, measures its natural height via onLayout and
 *   animates to it (JS driver — height is a layout property;
 *   opacity/slide/chevron stay on the native driver). Siblings are
 *   pushed by layout, never teleported. Nothing is pre-mounted
 *   hidden, so answers/gabaritos do not exist on screen or in the
 *   accessibility tree before the touch. The one exception is
 *   `keepMounted` (Offline pack), whose mount already existed for
 *   the Wi-Fi check and which renders no answers.
 * - Interruptible: toggling mid-flight retargets from the current
 *   height/rotation; the expanded state (and TalkBack announcement)
 *   changes at the touch, focus never moves into the content.
 * - Closing leaves the accessibility tree and touch immediately,
 *   fades/clips out, and unmounts at the end.
 * - Only direct touches animate: arrival/restoration mounts
 *   settled (initial state), and callers pass `animate={false}`
 *   for programmatic changes (module advance auto-collapse).
 * - One accordion animates at a time: starting one settles any
 *   other in flight instantly, except reveals sharing a `groupId`
 *   (one logical accordion split into two blocks, e.g. module
 *   pretest + learning path around always-visible notices).
 * - Reduced motion: instant height + 80ms fade, chevron swaps
 *   orientation in place. Low-end is separate: chevron still
 *   rotates, content fades 160ms with instant height — only the
 *   per-frame sibling relayout is dropped.
 */
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  Animated,
  Easing,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import type { CubicBezier } from "@study-platform/theme";

import { useReducedMotion } from "../motion";
import { accordionDurationMs, resolveAccordionMotion } from "../motion-logic";
import { useLowEndMode, useTheme } from "../theme-context";
import { Icon } from "./icon";

function bezier(curve: CubicBezier) {
  return Easing.bezier(curve[0], curve[1], curve[2], curve[3]);
}

/* One animating accordion at a time (per screen in practice; the
 * registry is app-wide, which only ever settles an off-screen
 * reveal early). Reveals sharing a groupId are one logical
 * accordion and never settle each other. */
interface AccordionRegistration {
  groupId: string | undefined;
  settle: () => void;
}
const animatingAccordions = new Map<object, AccordionRegistration>();

function claimAccordionAnimation(
  key: object,
  groupId: string | undefined,
  settle: () => void,
): void {
  for (const [otherKey, other] of animatingAccordions) {
    if (otherKey !== key && (groupId === undefined || other.groupId !== groupId)) {
      other.settle();
    }
  }
  animatingAccordions.set(key, { groupId, settle });
}

function releaseAccordionAnimation(key: object): void {
  animatingAccordions.delete(key);
}

interface AccordionChevronProps {
  expanded: boolean;
  size?: number | undefined;
  color?: ComponentProps<typeof Icon>["color"] | undefined;
  /** False snaps (programmatic change, not a direct touch). */
  animate?: boolean | undefined;
}

/**
 * The single accordion chevron: chevron-down rotating 0->180deg
 * (closed points down, open points up), native driver.
 * Decorative — the header's expanded state carries the meaning.
 * Mounts settled at the initial state (arrival/restoration).
 */
export function AccordionChevron({
  expanded,
  size = 20,
  color,
  animate = true,
}: AccordionChevronProps) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const resolved = resolveAccordionMotion(theme.motion, { reducedMotion: reduced, lowEnd });
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;
  const progress = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  const previous = useRef(expanded);
  useEffect(() => {
    if (previous.current === expanded) return undefined;
    previous.current = expanded;
    const current = resolvedRef.current;
    if (!animate || current.chevronMs === 0) {
      progress.setValue(expanded ? 1 : 0);
      return undefined;
    }
    const animation = Animated.timing(progress, {
      toValue: expanded ? 1 : 0,
      duration: current.chevronMs,
      easing: bezier(current.chevronCurve),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [expanded, animate, progress]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        transform: [
          {
            rotate: progress.interpolate({
              inputRange: [0, 1],
              outputRange: ["0deg", "180deg"],
            }),
          },
        ],
      }}
    >
      <Icon name="chevron-down" size={size} {...(color !== undefined ? { color } : null)} />
    </Animated.View>
  );
}

interface AccordionRevealProps {
  expanded: boolean;
  /**
   * False settles instantly (programmatic expand/collapse, e.g.
   * advancing modules) — animation is for the direct touch only.
   */
  animate?: boolean | undefined;
  /**
   * Keep content mounted while closed (clipped to height 0,
   * hidden from accessibility/touch). ONLY for content whose
   * mount must persist for a side effect and which carries no
   * answers (Offline pack Wi-Fi check). Default unmounts, so
   * collapsed content does not exist before the touch.
   */
  keepMounted?: boolean | undefined;
  /** Reveals of one logical accordion animate together. */
  groupId?: string | undefined;
  /**
   * Parent container gap (dp) the reveal sits in. While closed/
   * animating the reveal compensates it with a negative margin
   * that animates to 0, so the gap itself never teleports
   * siblings by its own size at the start/end of the motion.
   */
  spacing?: number | undefined;
  /** Layout for the inner content container (e.g. its gap). */
  contentStyle?: StyleProp<ViewStyle> | undefined;
  style?: StyleProp<ViewStyle> | undefined;
  children: ReactNode;
}

export function AccordionReveal({
  expanded,
  animate = true,
  keepMounted = false,
  groupId,
  spacing = 0,
  contentStyle,
  style,
  children,
}: AccordionRevealProps) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const lowEnd = useLowEndMode();
  const resolved = resolveAccordionMotion(theme.motion, { reducedMotion: reduced, lowEnd });

  const [rendered, setRendered] = useState(expanded || keepMounted);
  const [animating, setAnimating] = useState(false);
  const [heightMode, setHeightMode] = useState<"auto" | "fixed">(expanded ? "auto" : "fixed");

  const heightValue = useRef(new Animated.Value(0)).current;
  const marginValue = useRef(new Animated.Value(expanded ? 0 : -spacing)).current;
  const opacityValue = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  const innerProgress = useRef(new Animated.Value(expanded ? 1 : 0)).current;

  const registryKey = useRef<object>({}).current;
  const generation = useRef(0);
  const measuredRef = useRef<number | null>(null);
  const currentHeightRef = useRef(0);
  const targetHeightRef = useRef<number | null>(null);
  const measuringRef = useRef(false);
  const animatingRef = useRef(false);
  const previousExpandedRef = useRef(expanded);
  const targetRef = useRef(expanded);

  // Latest props/token for callbacks that must not restart (and
  // thereby stop) an in-flight animation on unrelated re-renders.
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;
  const animateRef = useRef(animate);
  animateRef.current = animate;
  const keepMountedRef = useRef(keepMounted);
  keepMountedRef.current = keepMounted;
  const spacingRef = useRef(spacing);
  spacingRef.current = spacing;
  const groupIdRef = useRef(groupId);
  groupIdRef.current = groupId;
  const renderedRef = useRef(rendered);
  renderedRef.current = rendered;
  const heightModeRef = useRef(heightMode);
  heightModeRef.current = heightMode;

  useEffect(() => {
    const id = heightValue.addListener(({ value }) => {
      currentHeightRef.current = value;
    });
    return () => heightValue.removeListener(id);
  }, [heightValue]);

  useEffect(
    () => () => {
      releaseAccordionAnimation(registryKey);
      heightValue.stopAnimation();
      marginValue.stopAnimation();
      opacityValue.stopAnimation();
      innerProgress.stopAnimation();
    },
    [registryKey, heightValue, marginValue, opacityValue, innerProgress],
  );

  const settleInstant = (next: boolean) => {
    generation.current += 1;
    measuringRef.current = false;
    animatingRef.current = false;
    targetHeightRef.current = null;
    releaseAccordionAnimation(registryKey);
    heightValue.stopAnimation();
    marginValue.stopAnimation();
    opacityValue.stopAnimation();
    innerProgress.stopAnimation();
    setAnimating(false);
    if (next) {
      setRendered(true);
      setHeightMode("auto");
      marginValue.setValue(0);
      opacityValue.setValue(1);
      innerProgress.setValue(1);
    } else {
      setHeightMode("fixed");
      heightValue.setValue(0);
      currentHeightRef.current = 0;
      marginValue.setValue(-spacingRef.current);
      opacityValue.setValue(0);
      innerProgress.setValue(0);
      if (!keepMountedRef.current) setRendered(false);
    }
  };
  const settleRef = useRef(settleInstant);
  settleRef.current = settleInstant;

  const claim = () => {
    claimAccordionAnimation(registryKey, groupIdRef.current, () =>
      settleRef.current(targetRef.current),
    );
  };

  const beginExpand = (measured: number) => {
    const current = resolvedRef.current;
    const gen = generation.current;
    if (measured <= 0) {
      settleInstant(true);
      return;
    }
    if (heightModeRef.current === "auto") {
      // Interrupting a fade-mode close: content is at full height
      // already; pin it numerically so the clip can take over.
      heightValue.setValue(measured);
      currentHeightRef.current = measured;
    }
    setHeightMode("fixed");
    targetHeightRef.current = measured;
    const remaining = Math.min(1, Math.max(0.35, (measured - currentHeightRef.current) / measured));
    const duration = Math.round(accordionDurationMs(current, "expand", measured) * remaining);
    Animated.timing(heightValue, {
      toValue: measured,
      duration,
      easing: bezier(current.expandCurve),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && generation.current === gen) settleInstant(true);
    });
    Animated.timing(marginValue, {
      toValue: 0,
      duration,
      easing: bezier(current.expandCurve),
      useNativeDriver: false,
    }).start();
    Animated.timing(opacityValue, {
      toValue: 1,
      duration: Math.max(60, Math.round(duration * current.fadeFraction)),
      easing: bezier(current.expandCurve),
      useNativeDriver: true,
    }).start();
    Animated.timing(innerProgress, {
      toValue: 1,
      duration,
      easing: bezier(current.expandCurve),
      useNativeDriver: true,
    }).start();
  };

  const startTransition = (next: boolean) => {
    const current = resolvedRef.current;
    if (!animateRef.current) {
      settleInstant(next);
      return;
    }
    generation.current += 1;
    const gen = generation.current;
    claim();
    animatingRef.current = true;
    setAnimating(true);
    if (current.mode === "fade") {
      // Reduced / low-end: height is instant, content only fades.
      // Closing fades at full height, then unmounts (accessibility
      // and touch already left at the touch via `expanded`).
      if (next) {
        setRendered(true);
        setHeightMode("auto");
        marginValue.setValue(0);
        innerProgress.setValue(1);
        Animated.timing(opacityValue, {
          toValue: 1,
          duration: current.expandMs,
          easing: bezier(current.expandCurve),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished && generation.current === gen) settleInstant(true);
        });
      } else {
        Animated.timing(opacityValue, {
          toValue: 0,
          duration: current.collapseMs,
          easing: bezier(current.collapseCurve),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished && generation.current === gen) settleInstant(false);
        });
      }
      return;
    }
    if (next) {
      if (!renderedRef.current) {
        // Mount inside the clipped frame first; onLayout measures
        // the natural height and begins the height animation in
        // the same commit sequence — never pre-mounted hidden.
        measuringRef.current = true;
        heightValue.setValue(0);
        currentHeightRef.current = 0;
        marginValue.setValue(-spacingRef.current);
        opacityValue.setValue(0);
        innerProgress.setValue(0);
        setHeightMode("fixed");
        setRendered(true);
        return;
      }
      beginExpand(measuredRef.current ?? currentHeightRef.current);
      return;
    }
    // Closing (height mode).
    measuringRef.current = false;
    const measured = measuredRef.current;
    const start = heightModeRef.current === "auto" ? (measured ?? 0) : currentHeightRef.current;
    if (start <= 0) {
      settleInstant(false);
      return;
    }
    heightValue.setValue(start);
    currentHeightRef.current = start;
    setHeightMode("fixed");
    targetHeightRef.current = 0;
    const reference = measured && measured > 0 ? measured : start;
    const fraction = Math.min(1, Math.max(0.35, start / reference));
    const duration = Math.round(accordionDurationMs(current, "collapse", reference) * fraction);
    Animated.timing(heightValue, {
      toValue: 0,
      duration,
      easing: bezier(current.collapseCurve),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && generation.current === gen) settleInstant(false);
    });
    Animated.timing(marginValue, {
      toValue: -spacingRef.current,
      duration,
      easing: bezier(current.collapseCurve),
      useNativeDriver: false,
    }).start();
    Animated.timing(opacityValue, {
      toValue: 0,
      duration,
      easing: bezier(current.collapseCurve),
      useNativeDriver: true,
    }).start();
    Animated.timing(innerProgress, {
      toValue: 0,
      duration,
      easing: bezier(current.collapseCurve),
      useNativeDriver: true,
    }).start();
  };
  const startTransitionRef = useRef(startTransition);
  startTransitionRef.current = startTransition;

  useEffect(() => {
    if (previousExpandedRef.current === expanded) return;
    previousExpandedRef.current = expanded;
    targetRef.current = expanded;
    startTransitionRef.current(expanded);
  }, [expanded]);

  const onInnerLayout = (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    if (height > 0) measuredRef.current = height;
    if (measuringRef.current && targetRef.current) {
      measuringRef.current = false;
      beginExpand(height);
      return;
    }
    // Content grew/shrank mid-opening (figure loaded, font
    // settled): retarget to the new measured height instead of
    // clipping or jumping at settle.
    if (
      animatingRef.current &&
      targetRef.current &&
      height > 0 &&
      targetHeightRef.current !== null &&
      Math.abs(height - targetHeightRef.current) > 2
    ) {
      beginExpand(height);
    }
  };

  if (!rendered) return null;
  return (
    <Animated.View
      pointerEvents={expanded ? "auto" : "none"}
      accessibilityElementsHidden={!expanded}
      importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
      style={[
        style,
        {
          height: heightMode === "auto" ? undefined : heightValue,
          marginTop: marginValue,
          overflow: animating || heightMode === "fixed" ? "hidden" : "visible",
        },
      ]}
    >
      <Animated.View
        onLayout={onInnerLayout}
        style={[
          contentStyle,
          {
            opacity: opacityValue,
            transform: [
              {
                translateY: innerProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-resolved.slideDp, 0],
                }),
              },
            ],
          },
        ]}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}
