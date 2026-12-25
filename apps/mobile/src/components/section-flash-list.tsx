/**
 * Virtualized section list (FlashList v2, Shopify, MIT) for the
 * long-list sections: question-bank results and the flashcard
 * deck. Those rows are heavy (RichText, chips, actions) and the
 * manual "show more" window let hundreds mount inside the shell
 * ScrollView — the lag Gabriel reported. A same-direction list
 * nested in that ScrollView would still render every row, so the
 * section owns scrolling instead: Screen `scrollMode="child"`
 * hands over its title block + content padding via
 * useScreenListChrome, this component renders them as the list
 * header/content container, and only the visible window of rows
 * mounts, recycled as the student scrolls. No manual pagination:
 * the full result set is scrollable (automation-first).
 *
 * Recycling safety: row state must be keyed by item id in the
 * parent (expandedId, revealedBacks, …) — never local to a cell —
 * and stateful row subtrees (RichText images) get key={item.id}
 * at the call site so a recycled cell can never show another
 * item's image/answer state. Accessibility order is header →
 * rows in data order → footer, identical to the old ScrollView;
 * off-screen rows join the TalkBack tree as they scroll in
 * (standard virtualization).
 *
 * Without chrome (tests, or a section rendered outside the
 * shell) it falls back to a plain stacked render of header,
 * rows and footer — same content, no virtualization.
 */
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useCallback, useEffect, useRef, type ReactElement, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useScreenListChrome } from "./screen";

interface SectionFlashListProps<TItem> {
  data: readonly TItem[];
  keyExtractor: (item: TItem) => string;
  renderItem: (item: TItem, index: number) => ReactElement;
  /** Section content above the rows (hero, search, presets…). */
  header: ReactNode;
  /** Section content below the rows (disclosures, settings…). */
  footer?: ReactNode;
  /**
   * Anything outside `data` the rows read (expanded/revealed ids,
   * caches): changing it re-renders the visible recycled cells.
   */
  extraData?: unknown;
  /** Vertical rhythm between header, rows and footer (dp). */
  gap?: number;
}

export function SectionFlashList<TItem>({
  data,
  keyExtractor,
  renderItem,
  header,
  footer = null,
  extraData,
  gap = 16,
}: SectionFlashListProps<TItem>) {
  const chrome = useScreenListChrome();
  const listRef = useRef<FlashListRef<TItem>>(null);
  const registerScroller = chrome?.registerScroller;
  // Stable identities: an inline renderItem/separator component is
  // a NEW type/closure on every parent render, so FlashList
  // re-rendered (separators: remounted) every visible cell whenever
  // unrelated section state changed (typing, busy, grading).
  const flashRenderItem = useCallback(
    ({ item, index }: { item: TItem; index: number }) => renderItem(item, index),
    [renderItem],
  );
  const separator = useCallback(() => <View style={{ height: gap }} />, [gap]);

  useEffect(() => {
    if (!registerScroller) return;
    registerScroller((y, animated) => {
      // skipFirstItemOffset: y is the absolute content offset,
      // the same coordinate the shell ScrollView used.
      listRef.current?.scrollToOffset({ offset: y, animated, skipFirstItemOffset: true });
    });
    return () => registerScroller(null);
  }, [registerScroller]);

  if (!chrome) {
    return (
      <View style={{ gap }}>
        {header}
        {data.map((item, index) => (
          <View key={keyExtractor(item)}>{renderItem(item, index)}</View>
        ))}
        {footer}
      </View>
    );
  }

  return (
    <FlashList
      ref={listRef}
      data={data}
      keyExtractor={keyExtractor}
      renderItem={flashRenderItem}
      extraData={extraData}
      style={styles.list}
      contentContainerStyle={chrome.contentContainerStyle}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={64}
      onLayout={chrome.onLayout}
      onScroll={chrome.onScroll}
      onContentSizeChange={chrome.onContentSizeChange}
      // Header height changes (solving panel, forms, notices) must
      // behave like the old ScrollView: content below shifts, the
      // scroll offset does not chase it.
      maintainVisibleContentPosition={{ disabled: true }}
      ListHeaderComponent={
        <View style={[styles.header, data.length > 0 ? { marginBottom: gap } : null]}>
          {chrome.header}
          {header}
        </View>
      }
      ListFooterComponent={footer ? <View style={{ marginTop: gap }}>{footer}</View> : undefined}
      ItemSeparatorComponent={separator}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  // Shell surface rhythm: title block, then section content.
  header: { gap: 12 },
});
