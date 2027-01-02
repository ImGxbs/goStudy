/**
 * One UI signature shared scroll-collapse progress (0 = large
 * title at rest, 1 = collapsed into the frosted bar). The focused
 * Screen publishes it from its scroll handler; the island consumes
 * it for the elevation gain (lift + shadow halo). Module-level
 * like sheetPresenceAnim / islandHeightAnim: it survives the
 * island unmounting (keyboard/focus mode) and tab switches — the
 * newly focused Screen republishes its own offset on focus, so a
 * collapsed tab never leaves the island elevated over a hub at
 * the top. Only the One UI pair publishes or renders from it;
 * other themes never write it and resolve a neutral spec.
 */
import { Animated } from "react-native";

import { oneUiCollapseProgress } from "./oneui-signature-logic";

/** 0 = viewing area at rest, 1 = title fully collapsed. */
export const oneUiCollapseAnim = new Animated.Value(0);

/** Publish the focused screen's scroll offset as collapse progress. */
export function publishOneUiCollapse(scrollY: number): void {
  oneUiCollapseAnim.setValue(oneUiCollapseProgress(scrollY));
}
