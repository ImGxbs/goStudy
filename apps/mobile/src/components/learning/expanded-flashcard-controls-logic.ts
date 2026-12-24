/**
 * Bottom-control layout for the expanded flashcard (Gabriel's
 * screenshot, 2026-12-22: Anterior/Virar cartão/Próxima wrapped
 * syllable by syllable in narrow oval buttons). The nav row gives
 * the longer previous/next labels more flex than the short flip
 * label, and compact buttons keep padding/icon small enough that
 * every label fits on one line — never a mid-word wrap.
 */
export const FLASHCARD_NAV_FLEX = { previous: 1.1, flip: 0.9, next: 1.1 } as const;

/** Horizontal chrome inside a compact button: padding + icon + gap. */
export const COMPACT_BUTTON_CHROME = 8 + 16 + 4;

/** Widths of the three nav buttons for a given card width. */
export function flashcardNavWidths(cardWidth: number, gap: number): [number, number, number] {
  const available = cardWidth - gap * 2;
  const total = FLASHCARD_NAV_FLEX.previous + FLASHCARD_NAV_FLEX.flip + FLASHCARD_NAV_FLEX.next;
  return [
    (available * FLASHCARD_NAV_FLEX.previous) / total,
    (available * FLASHCARD_NAV_FLEX.flip) / total,
    (available * FLASHCARD_NAV_FLEX.next) / total,
  ];
}

/**
 * Rough bold-label width estimate (average glyph ~0.55em) used to
 * guard the one-line fit across locales and font scales.
 */
export function estimatedLabelWidth(label: string, fontSize: number): number {
  return label.length * fontSize * 0.55;
}

export function navLabelsFit(
  cardWidth: number,
  gap: number,
  labels: [string, string, string],
  fontSize: number,
): boolean {
  const widths = flashcardNavWidths(cardWidth, gap);
  return labels.every(
    (label, index) =>
      estimatedLabelWidth(label, fontSize) + COMPACT_BUTTON_CHROME <= widths[index]!,
  );
}
