/**
 * Pure TalkBack/VoiceOver semantics for single-choice alternatives
 * and boolean toggles (slice 4). Zero visual change: these helpers
 * only build the accessibility role/state/label parts components
 * spread onto their existing Pressables.
 *
 * - Alternatives are radios: TalkBack announces the role plus
 *   checked/not-checked from `checked` (mirrored in `selected` for
 *   VoiceOver), and the spoken label carries the position inside
 *   the group ("2 de 5" / "2 of 5") so the student always knows
 *   where they are in the alternative list.
 * - Boolean setting rows are switches: TalkBack announces on/off
 *   from `checked`; the visible Ativado/Desativado value stays.
 */

export interface RadioPosition {
  /** 0-based index inside the single-choice group. */
  index: number;
  /** Total options in the group. */
  total: number;
}

export function radioAccessibilityState(selected: boolean, disabled = false) {
  return { selected, checked: selected, disabled } as const;
}

export function switchAccessibilityState(on: boolean, disabled = false) {
  return { checked: on, disabled } as const;
}

/**
 * Valid position only: an out-of-range or single-option group
 * announces nothing extra instead of a wrong "1 de 1".
 */
export function validRadioPosition(
  position: RadioPosition | undefined,
): { position: number; total: number } | null {
  if (!position) return null;
  const { index, total } = position;
  if (!Number.isInteger(index) || !Number.isInteger(total)) return null;
  if (total < 2 || index < 0 || index >= total) return null;
  return { position: index + 1, total };
}

/** Join spoken-label parts, dropping empties, sentence-separated. */
export function spokenLabel(parts: readonly (string | null | undefined)[]): string {
  return parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(". ");
}
