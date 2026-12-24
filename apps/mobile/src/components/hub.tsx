import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { Text } from "./app-text";
import { Children, isValidElement, useEffect } from "react";

import { usePressMotion, useReducedMotion } from "../motion";
import { sectionTransitionDirection } from "../motion-logic";
import { BACK_PRIORITY } from "../navigation/back-registry";
import { sectionStacks, sectionSwapParams, type SectionId } from "../navigation/section-stack";
import { useBackHandler } from "../navigation/use-back-handler";
import { useUiStore } from "../store/ui-store";
import { useTranslation } from "react-i18next";

import { useTheme, useTypography } from "../theme-context";
import { Icon } from "./icon";

/**
 * Card-hub navigation (UI pass 2, Gabriel's feedback): each tab opens
 * as a grid of functionality cards — no scrolling to find things.
 * Tapping a card sets the `section` route param and the tab renders
 * only that functionality with a clear back action; Home shortcuts
 * deep-link with the same param. Clearing the param returns to hub.
 *
 * Back behavior (navigation fix): setParams has no history, so
 * useSectionParam keeps a per-pathname parent stack
 * (src/navigation/section-stack.ts): open() pushes the current
 * section, close()/Android back pops exactly one level
 * (flashcards → tools → hub), and a section param that arrives from
 * outside (deep link, cross-tab navigate) resets the chain so back
 * from a deep-linked section goes to the hub. Leaving a section
 * also clears its aux deep-link params (start/resume/questionId/
 * module ids/catalog prefill) so re-entering never replays them.
 */
// Smooth-transition pass: hub <-> section is a two-phase motion.
// Phase 1 (exit): the outgoing section dims and slides away
// (One UI depth) while still mounted. Phase 2 (enter): the section
// param swaps and the incoming section settles in overlapping where
// the old one faded. Swapping the param immediately (the old
// behavior) unmounted the outgoing section in the same commit, so
// no overlap was possible and the change read as a dry cut.
//
// The pending swap is module-level so rapid taps replace it (latest
// wins, never queues), and it only fires if the user is still on
// the same tab — switching tabs mid-exit cancels the swap instead
// of applying a section param to the wrong tab. Cancelling (tab
// switch, external param change, or an Android back press during
// the exit phase) also rolls the parent stack back to the snapshot
// taken before the swap, since the section param never changed.
interface PendingSectionSwap {
  timer: ReturnType<typeof setTimeout>;
  pathname: string;
  from: SectionId;
  to: SectionId;
  snapshot: ReturnType<typeof sectionStacks.snapshot>;
}

let pendingSectionSwap: PendingSectionSwap | null = null;
let currentPathname = "/";
/** Section value our own in-flight/last swap will land on, per path. */
const expectedSection = new Map<string, SectionId>();

function cancelPendingSectionSwap(restoreStack: boolean) {
  if (pendingSectionSwap === null) return;
  clearTimeout(pendingSectionSwap.timer);
  if (restoreStack) {
    sectionStacks.restore(pendingSectionSwap.pathname, pendingSectionSwap.snapshot);
  }
  expectedSection.delete(pendingSectionSwap.pathname);
  pendingSectionSwap = null;
  useUiStore.getState().setSectionExit(null);
}

/** Root layout reports route changes so pending swaps can guard. */
export function trackPathname(pathname: string) {
  currentPathname = pathname;
  if (pendingSectionSwap !== null && pendingSectionSwap.pathname !== pathname) {
    // A route change during the exit phase (tab switch, stack push)
    // cancels the pending section swap; the exit visual is cleared
    // by the Screen shell when it sees the exit state go away.
    cancelPendingSectionSwap(true);
  }
}

export function useSectionParam<T extends string>(valid: readonly T[]) {
  const router = useRouter();
  const pathname = usePathname();
  const theme = useTheme();
  const reduced = useReducedMotion();
  const params = useLocalSearchParams<{ section?: string }>();
  const raw = typeof params.section === "string" ? params.section : undefined;
  const section =
    raw !== undefined && (valid as readonly string[]).includes(raw) ? (raw as T) : null;

  // Distinguish our own swap landing from an external section
  // change (Home shortcut, cross-tab deep link): external changes
  // reset the parent chain for this pathname.
  useEffect(() => {
    const pending = pendingSectionSwap;
    if (pending !== null && pending.pathname === pathname && section === pending.from) {
      return; // Our exit phase is still showing the outgoing section.
    }
    if (section === sectionStacks.current(pathname)) {
      if (expectedSection.get(pathname) === section) expectedSection.delete(pathname);
      return;
    }
    if (expectedSection.get(pathname) === section) {
      expectedSection.delete(pathname);
      return;
    }
    if (pending !== null && pending.pathname === pathname) {
      cancelPendingSectionSwap(false);
    }
    sectionStacks.syncExternal(pathname, section);
  }, [pathname, section]);

  const transition = (
    next: SectionId,
    extra: Record<string, string | undefined> | undefined,
    snapshot: ReturnType<typeof sectionStacks.snapshot>,
  ) => {
    const fromKey = section ?? "hub";
    const toKey = next ?? "hub";
    if (pendingSectionSwap !== null) {
      // Rapid taps: latest wins, never queues. The superseded
      // swap's stack mutation stands (its target is the level the
      // user is leaving from now).
      clearTimeout(pendingSectionSwap.timer);
      pendingSectionSwap = null;
    }
    expectedSection.set(pathname, next);
    const swapParams = sectionSwapParams(next, extra);
    if (reduced) {
      // Reduced motion: immediate swap; the Screen shell still
      // crossfades briefly from its opacity floor (no dry flash).
      useUiStore.getState().setSectionExit(null);
      router.setParams(swapParams);
      return;
    }
    const direction = sectionTransitionDirection(fromKey, toKey);
    useUiStore.getState().setSectionExit({ pathname, direction, nonce: Date.now() });
    const exitMs = theme.motion.transition.sectionExitMs;
    const timer = setTimeout(() => {
      if (pendingSectionSwap?.timer === timer) pendingSectionSwap = null;
      if (currentPathname !== pathname) {
        sectionStacks.restore(pathname, snapshot);
        expectedSection.delete(pathname);
        useUiStore.getState().setSectionExit(null);
        return;
      }
      // Clear the exit and swap in the same batch: the incoming
      // section mounts already settling from its floor/offset.
      useUiStore.getState().setSectionExit(null);
      router.setParams(swapParams);
    }, exitMs);
    pendingSectionSwap = { timer, pathname, from: section, to: next, snapshot };
  };

  // While an exit phase is in flight the param still shows the
  // outgoing section; the level being left is the pending target.
  const effectiveCurrent = (): SectionId =>
    pendingSectionSwap !== null && pendingSectionSwap.pathname === pathname
      ? pendingSectionSwap.to
      : section;

  const open = (next: T, extra?: Record<string, string | undefined>) => {
    if (effectiveCurrent() === next) {
      // Already there: only (re)apply the deep-link payload. (If a
      // swap into it is still in flight, its own payload stands.)
      if (extra && section === next) router.setParams(extra);
      return;
    }
    const snapshot = sectionStacks.snapshot(pathname);
    sectionStacks.open(pathname, effectiveCurrent(), next);
    transition(next, extra, snapshot);
  };

  const close = () => {
    const current = effectiveCurrent();
    if (current === null) return;
    const snapshot = sectionStacks.snapshot(pathname);
    const parent = sectionStacks.close(pathname, current);
    transition(parent, undefined, snapshot);
  };

  // Android back inside a section pops one level (same as the
  // on-screen SectionBack). A back press during the exit phase
  // cancels the pending swap and stays. At the hub nothing is
  // registered, so tab history / stack / exit applies.
  useBackHandler(
    BACK_PRIORITY.section,
    () => {
      if (pendingSectionSwap !== null && pendingSectionSwap.pathname === pathname) {
        const { snapshot } = pendingSectionSwap;
        cancelPendingSectionSwap(true);
        if (sectionStacks.current(pathname) !== section) {
          // Rapid taps chained swaps before this cancel; the param
          // never moved, so re-anchor the chain on what is shown.
          sectionStacks.restore(pathname, {
            current: section,
            parents: snapshot.parents.filter((parent) => parent !== section),
          });
        }
        return true;
      }
      if (section === null) return false;
      close();
      return true;
    },
    { enabled: section !== null },
  );

  return { section, open, close };
}

/** Back-to-hub bar shown at the top of a functionality section view. */
export function SectionBack({ onBack, label }: { onBack: () => void; label?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const press = usePressMotion({ haptic: "selection" });
  const styles = StyleSheet.create({
    bar: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      maxWidth: "100%",
      minHeight: 48,
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.shape.full,
      backgroundColor: theme.colors.islandSurface,
      borderWidth: 1,
      borderColor: theme.colors.islandBorder,
    },
    text: {
      color: theme.colors.onSurface,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
      fontWeight: "800",
      flexShrink: 1,
      minWidth: 0,
    },
  });
  const text = label ?? t("hub.backToHub");
  return (
    <Pressable
      {...press.handlers}
      onPress={onBack}
      accessibilityRole="button"
      accessibilityLabel={text}
    >
      <Animated.View style={[styles.bar, press.style]}>
        <Icon name="arrow-left" size={22} color={theme.colors.onSurface} />
        <Text style={styles.text}>{text}</Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Two-column row for hub/shortcut FeatureCards. An odd last item
 * spans the full row width (flex: 1 with no spacer sibling) —
 * the old empty flex spacer left a half card beside a giant empty
 * half, and callers had started working around it by hand.
 */
export function CardRow({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[{ flexDirection: "row", gap: 13, minWidth: 0 }, style]}>
      {items.map((child) => (
        // No entrance stagger per card: grids of animated wrappers
        // replaying on every hub mount were a named lag source;
        // the Screen surface transition carries the motion.
        <View key={child.key} style={{ flex: 1, flexShrink: 1, minWidth: 0 }}>
          {child}
        </View>
      ))}
    </View>
  );
}
