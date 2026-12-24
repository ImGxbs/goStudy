/**
 * First-occurrence dedupe for selectable option lists.
 *
 * ChipRow/Segmented key options by `value`; a caller that resolves
 * two entries to the same value (duplicate subject/topic ids, merged
 * banca names, repeated model presets) produced React's duplicate-key
 * console error on device (2026-12-24). Rendering the duplicate also
 * showed two identical selected chips, so the list itself is deduped
 * rather than only namespacing the key.
 */
export function dedupeOptionsByValue<T extends { value: string }>(options: readonly T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const option of options) {
    if (seen.has(option.value)) continue;
    seen.add(option.value);
    unique.push(option);
  }
  return unique;
}
