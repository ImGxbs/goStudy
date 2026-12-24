/** Package 2C: simulado navigator sheet logic (pure). */
export interface NavigatorEntry {
  index: number;
  answered: boolean;
  current: boolean;
}

export function navigatorEntries(
  total: number,
  currentIndex: number,
  answeredIndexes: ReadonlySet<number>,
  pendingOnly: boolean,
): NavigatorEntry[] {
  const entries: NavigatorEntry[] = [];
  for (let index = 0; index < total; index += 1) {
    const answered = answeredIndexes.has(index);
    if (pendingOnly && answered && index !== currentIndex) continue;
    entries.push({ index, answered, current: index === currentIndex });
  }
  return entries;
}

export function pendingCount(total: number, answeredIndexes: ReadonlySet<number>): number {
  let answered = 0;
  answeredIndexes.forEach((index) => {
    if (index >= 0 && index < total) answered += 1;
  });
  return Math.max(0, total - answered);
}
