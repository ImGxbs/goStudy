/**
 * Past exams (0.3.1): reconstruct real previous exam booklets from
 * official question provenance. The seed/local bank does not store
 * edition + original number as columns, but official external ids
 * carry both (`expanded:etec-2024-1s-q008`,
 * `official:etec-2027-2027/1-q48-...`). This module is the honest
 * audit layer: it groups only official rows, keeps the original
 * order, and never calls a booklet complete unless a known format
 * proves every slot is present. Partial reconstructions stay
 * labeled partial with the exact missing numbers — holes are
 * never filled with questions from another exam, AI, or an
 * unofficial bank.
 */

export interface PastExamRef {
  /** Normalized edition key, e.g. `etec-2024-1`, `enem-inep-2019-d2-azul`. */
  groupKey: string;
  /** Original question number in the booklet. */
  number: number;
  /** Sub-item letter when the booklet splits a number (`q002b`). */
  subItem: string | null;
}

export interface PastExamSlot<T> {
  number: number;
  subItem: string | null;
  /** Display label: `8`, or `2b` for a sub-item. */
  label: string;
  /** Officially annulled slot: present, labeled, no gabarito. */
  annulled: boolean;
  item: T;
}

export interface PastExamEntry<T> {
  id: string;
  bancaNome: string;
  year: number | null;
  /** Human edition detail parsed from the key, e.g. `2024/1`, `Dia 2 · Azul`. */
  editionLabel: string;
  title: string;
  slots: PastExamSlot<T>[];
  available: number;
  /** Official objective-question count when the format is known. */
  expected: number | null;
  /** First original number of the booklet (ENEM day 2 starts at 91). */
  firstNumber: number;
  missingNumbers: number[];
  /** Original numbers the board officially annulled (in `slots`). */
  annulledNumbers: number[];
  /** True only when a known format proves every slot is present. */
  complete: boolean;
  /** available / expected when known, else available / observed span. */
  coverage: number;
  /** Official booklet duration when known. */
  durationMinutes: number | null;
  sourceUrl: string | null;
  /** License attribution carried by pack board metadata. */
  licenseAttribution: string | null;
  /** Complete-board display order from pack metadata, if any. */
  boardOrder: number | null;
  /** Exam level/group within the board (OBMEP Nível 1/2/3), if any. */
  level: string | null;
}

/**
 * Board format metadata carried inside a content pack
 * (Gabriel, 2026-12-30): a new board must arrive whole —
 * expected slots, official duration, completeness seal and
 * board order — without an APK carrying a code branch for it.
 * Matching specificity: exact groupKey > year range > board
 * default. Completeness is still proven from slots present;
 * metadata only declares what "complete" means.
 */
export interface PastExamBoardFormat {
  bancaNome: string;
  /** Exact edition group key, e.g. `cefetmg-2025`. */
  groupKey?: string | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  expected: number;
  durationMinutes: number | null;
  firstNumber: number;
  boardOrder?: number | null;
  licenseAttribution?: string | null;
  /** Level/group label, e.g. `1` for OBMEP Nível 1. */
  level?: string | null;
}

/**
 * Level/group of a booklet (Gabriel, 2026-12-31): pack
 * metadata wins; otherwise derive from the group key token
 * (`obmep-2025-n1`, `…-nivel2`, `…-level-3`). Boards without
 * levels return null and never grow a level filter.
 */
export function pastExamLevel(groupKey: string, metadataLevel?: string | null): string | null {
  const fromMetadata = metadataLevel?.trim();
  if (fromMetadata) return fromMetadata;
  const match = groupKey.toLowerCase().match(/(?:^|-)(?:n|nivel|level)-?(\d{1,2})(?:-|$)/);
  return match ? match[1]! : null;
}

/** Distinct levels present, numeric order; empty when none. */
export function pastExamLevels<T>(entries: readonly PastExamEntry<T>[]): string[] {
  return [...new Set(entries.map((entry) => entry.level).filter((l): l is string => !!l))].sort(
    (a, b) => a.localeCompare(b, undefined, { numeric: true }),
  );
}

/** Level filter: null (Todos) keeps every booklet. */
export function filterPastExamsByLevel<T>(
  entries: readonly PastExamEntry<T>[],
  level: string | null,
): PastExamEntry<T>[] {
  return level === null ? [...entries] : entries.filter((entry) => entry.level === level);
}

function packFormat(
  formats: readonly PastExamBoardFormat[],
  bancaNome: string,
  groupKey: string,
  year: number | null,
): PastExamBoardFormat | null {
  let best: { format: PastExamBoardFormat; score: number } | null = null;
  for (const format of formats) {
    if (format.bancaNome !== bancaNome) continue;
    let score = 0;
    if (format.groupKey) {
      if (format.groupKey !== groupKey) continue;
      score = 3;
    } else if (format.yearFrom != null || format.yearTo != null) {
      if (year === null) continue;
      if (format.yearFrom != null && year < format.yearFrom) continue;
      if (format.yearTo != null && year > format.yearTo) continue;
      score = 2;
    } else score = 1;
    if (!best || score > best.score) best = { format, score };
  }
  return best?.format ?? null;
}

const KNOWN_FORMATS: Record<
  string,
  { expected: number; durationMinutes: number | null; firstNumber?: number }
> = {
  ETEC: { expected: 50, durationMinutes: 240 },
  COTUCA: { expected: 36, durationMinutes: 210 },
  COTIL: { expected: 48, durationMinutes: 210 },
  IFSC: { expected: 28, durationMinutes: null },
  IFSP: { expected: 30, durationMinutes: 180 },
  FAETEC: { expected: 40, durationMinutes: 210 },
  FUVEST: { expected: 90, durationMinutes: 300 },
};

/** Normalize provider-specific edition keys to one identity. */
export function normalizePastExamGroupKey(raw: string): string {
  let key = raw
    .replace(/^(expanded|official):/, "")
    .replace(/\//g, "-")
    .toLowerCase();
  // official:etec-2027-2027-1 -> etec-2027-1
  key = key.replace(/^etec-(\d{4})-\1-([12])$/, "etec-$1-$2");
  // expanded:etec-2024-1s -> etec-2024-1
  key = key.replace(/^etec-(\d{4})-([12])s$/, "etec-$1-$2");
  return key;
}

/**
 * Parse edition + original number from an official external id.
 * Unofficial providers (MMMLU/OAB/POSCOMP) return null: a real
 * previous exam is official-only in v1.
 */
export function parsePastExamRef(externalId: string): PastExamRef | null {
  if (!/^(expanded|official):/.test(externalId)) return null;
  const match = externalId.match(/^(.*)-q0*(\d+)([a-z])?(?:-|$)/i);
  if (!match) return null;
  const number = Number(match[2]);
  if (!Number.isInteger(number) || number < 1 || number > 300) return null;
  return {
    groupKey: normalizePastExamGroupKey(match[1]!),
    number,
    subItem: match[3]?.toLowerCase() ?? null,
  };
}

/** External id persisted in a saved question's provenance block. */
export function pastExamRefFromExplanation(
  explanation: string | null | undefined,
): PastExamRef | null {
  const match = explanation?.match(/(?:^|\n)ref:([^\n]+)/);
  return match ? parsePastExamRef(match[1]!.trim()) : null;
}

function humanizeEdition(groupKey: string, bancaNome: string, year: number | null): string {
  const tokens = groupKey.split("-").filter(Boolean);
  const yearToken = year ? String(year) : null;
  const rest = tokens.filter((token, index) => {
    if (index === 0) return false; // banca slug
    if (token === yearToken) return false;
    if (token === "inep") return false;
    return true;
  });
  const parts = rest.map((token) => {
    const day = token.match(/^(?:d(?:ia)?([12])|([12])dia)$/);
    if (day) return `Dia ${day[1] ?? day[2]}`;
    const phase = token.match(/^([12])fase$/);
    if (phase) return `${phase[1]}ª fase`;
    if (token === "primeira") return "1ª";
    if (token === "segunda") return "2ª";
    if (token === "fase") return "fase";
    const nivel = token.match(/^(?:n|nivel|level)(\d{1,2})$/);
    if (nivel) return `Nível ${nivel[1]}`;
    const ssa = token.match(/^ssa([123])$/);
    if (ssa) return `SSA ${ssa[1]}`;
    const etapa = token.match(/^etapa([123])$/);
    if (etapa) return `Etapa ${etapa[1]}`;
    const sem = token.match(/^([12])s$/);
    if (sem) return `${sem[1]}º sem.`;
    if (token === "ingles") return "Inglês";
    if (token === "portugues") return "Português";
    if (token === "matematica") return "Matemática";
    if (token === "fisica") return "Física";
    if (token === "quimica") return "Química";
    if (token === "historia") return "História";
    if (token === "geografia") return "Geografia";
    if (token === "redacao") return "Redação";
    if (token === "idioma") return "Idioma";
    if (token === "espanhol") return "Espanhol";
    if (/^[12]$/.test(token) && bancaNome === "ETEC") return `/${token}`;
    return token.charAt(0).toUpperCase() + token.slice(1);
  });
  const edition = parts.join(" ").replace(" /", "/").trim();
  return [yearToken, edition].filter(Boolean).join(" · ");
}

function knownFormat(
  bancaNome: string,
  groupKey: string,
): { expected: number; durationMinutes: number | null; firstNumber: number } | null {
  if (bancaNome === "ENEM") {
    const day2 = /(?:^|-)d2(?:-|$)/.test(groupKey);
    const year = Number(groupKey.match(/(?:^|-)(\d{4})(?:-|$)/)?.[1] ?? NaN);
    // Cover-verified durations (2026-12-26): 2009-2016 ran
    // 4h30/5h30, 2017 swapped to 5h30/4h30, 2018+ is 5h30/5h.
    // Foreign-language variants are separate booklets
    // (…-azul-ingles / …-azul-espanhol), each 90 slots.
    const durationMinutes =
      year <= 2016 ? (day2 ? 330 : 270) : year === 2017 ? (day2 ? 270 : 330) : day2 ? 300 : 330;
    return { expected: 90, durationMinutes, firstNumber: day2 ? 91 : 1 };
  }
  // ETEC 2023/1 is the one format exception (cover-verified
  // 2026-12-26): 40 questions in 3 hours; 2023/2 restored
  // 50/240, so this keys on the edition, never the year.
  if (bancaNome === "ETEC" && groupKey === "etec-2023-1") {
    return { expected: 40, durationMinutes: 180, firstNumber: 1 };
  }
  const year = Number(groupKey.match(/(?:^|-)(\d{4})(?:-|$)/)?.[1] ?? NaN);
  // Year-dependent formats (audit 2026-12-26): applying today's
  // format to old booklets overstates coverage.
  if (bancaNome === "FUVEST" && year <= 2006) {
    // 1ª fase had 100 questions in 2005-2006, 90 from 2007.
    return { expected: 100, durationMinutes: 300, firstNumber: 1 };
  }
  if (bancaNome === "FUVEST" && year >= 2027) {
    // 2027 1ª fase: 80 questions, up to 5 hours (official
    // booklet cover, verified 2026-12-26).
    return { expected: 80, durationMinutes: 300, firstNumber: 1 };
  }
  if (bancaNome === "COTUCA" && year === 2022) {
    // 2022 ran a reduced booklet (cover-verified 2026-12-26):
    // 24 questions in 150 minutes; other objective editions
    // are 36/210 (2009-2020 with 5 alternatives, 2023+ with 4).
    return { expected: 24, durationMinutes: 150, firstNumber: 1 };
  }
  if (bancaNome === "COTIL") {
    // Cover-verified (2026-12-26): 50 questions/180 min in
    // 2016-2019, 40/180 in 2023, 48/210 in 2024-2026.
    if (year <= 2019) return { expected: 50, durationMinutes: 180, firstNumber: 1 };
    if (year === 2023) return { expected: 40, durationMinutes: 180, firstNumber: 1 };
  }
  if (bancaNome === "UNICAMP") {
    // Vestibular indígena: 50 (cover durations conflict with
    // the resolução in some editions, so duration stays null).
    // Regular 1ª fase: 48 (2011-2014), 90 (2015-2020), 72
    // (2021+, both 2021 days in 240 minutes, else 300).
    if (/indigena|vi\d{4}/.test(groupKey)) {
      return { expected: 50, durationMinutes: null, firstNumber: 1 };
    }
    if (year <= 2014) return { expected: 48, durationMinutes: 300, firstNumber: 1 };
    if (year <= 2020) return { expected: 90, durationMinutes: 300, firstNumber: 1 };
    if (year === 2021) return { expected: 72, durationMinutes: 240, firstNumber: 1 };
    return { expected: 72, durationMinutes: 300, firstNumber: 1 };
  }
  if (bancaNome === "EsPCEx") {
    // Cover-verified formats (2026-12-26): modern two-day
    // booklets 44/56 (2012 ran 330 min/day, else 270); older
    // subject booklets by suffix. 2005 Física/Química/Idioma is
    // one 42-slot booklet per language variant (common 1-28
    // stored once in the base group, variants carry 29-42).
    if (/-1dia$/.test(groupKey))
      return { expected: 44, durationMinutes: year === 2012 ? 330 : 270, firstNumber: 1 };
    if (/-2dia$/.test(groupKey))
      return { expected: 56, durationMinutes: year === 2012 ? 330 : 270, firstNumber: 1 };
    if (/-fisica-quimica-(ingles|espanhol)$/.test(groupKey))
      return { expected: 42, durationMinutes: 240, firstNumber: 1 };
    if (/-portugues$/.test(groupKey))
      return {
        expected: year === 2005 ? 18 : year <= 2007 ? 16 : 30,
        durationMinutes: year <= 2007 ? 240 : 270,
        firstNumber: 1,
      };
    if (/-matematica-geografia-historia$/.test(groupKey))
      return { expected: year === 2005 ? 42 : 48, durationMinutes: 240, firstNumber: 1 };
    if (/-matematica-portugues-redacao$/.test(groupKey))
      return { expected: 28, durationMinutes: 270, firstNumber: 1 };
    if (/-fisica-quimica-geografia-historia$/.test(groupKey))
      return { expected: 48, durationMinutes: 270, firstNumber: 1 };
    if (/-matematica$/.test(groupKey))
      return { expected: 30, durationMinutes: 270, firstNumber: 1 };
    if (/-fisica-quimica$/.test(groupKey))
      return { expected: 40, durationMinutes: 270, firstNumber: 1 };
    if (/-geografia-historia-ingles$/.test(groupKey))
      return { expected: 45, durationMinutes: 270, firstNumber: 1 };
    return null;
  }
  if (bancaNome === "UPE") {
    // Cover/gabarito-verified formats (2026-12-26), by processo
    // year: old per-discipline SSA1/2 44/46 (240 min) and SSA3
    // 42+redação/58 (270 min) until SSA1 integrated in 2023,
    // SSA2 in 2024 and SSA3 in 2025 (45/45, SSA3 45/50).
    // Dia1 foreign-language variants are separate groups
    // (…-dia1-ingles / …-dia1-espanhol) joining the base group.
    const ssa = Number(groupKey.match(/ssa([123])/)?.[1] ?? NaN);
    const day2 = /-dia2(?:-|$)/.test(groupKey);
    const integrated =
      (ssa === 1 && year >= 2023) || (ssa === 2 && year >= 2024) || (ssa === 3 && year >= 2025);
    if (integrated) {
      return {
        expected: ssa === 3 && day2 ? 50 : 45,
        durationMinutes: ssa === 3 ? 270 : 240,
        firstNumber: 1,
      };
    }
    if (ssa === 3) {
      return { expected: day2 ? 58 : 42, durationMinutes: 270, firstNumber: 1 };
    }
    return { expected: day2 ? 46 : 44, durationMinutes: 240, firstNumber: 1 };
  }
  const format = KNOWN_FORMATS[bancaNome];
  if (!format) return null;
  return { ...format, firstNumber: format.firstNumber ?? 1 };
}

export interface PastExamCandidate<T> {
  item: T;
  externalId: string;
  bancaNome: string | null;
  year: number | null;
  sourceUrl: string | null;
  /** Local saved rows win over seed copies of the same slot. */
  local?: boolean;
  /** Officially annulled slot (no gabarito; still occupies it). */
  annulled?: boolean;
}

/**
 * Build the audited catalog. Groups below `minQuestions` are not
 * exams worth reconstructing and stay in the question bank only.
 * Sorted by coverage, then recency, then size — the most complete
 * real booklets first.
 */
export function buildPastExamCatalog<T>(
  candidates: readonly PastExamCandidate<T>[],
  options: { minQuestions?: number; boardFormats?: readonly PastExamBoardFormat[] } = {},
): PastExamEntry<T>[] {
  const minQuestions = options.minQuestions ?? 10;
  type Group = {
    bancaNome: string;
    year: number | null;
    sourceUrl: string | null;
    bySlot: Map<string, { ref: PastExamRef; candidate: PastExamCandidate<T> }>;
  };
  const groups = new Map<string, Group>();
  const parsed = candidates.flatMap((candidate) => {
    if (!candidate.bancaNome) return [];
    const ref = parsePastExamRef(candidate.externalId);
    return ref ? [{ candidate, ref }] : [];
  });
  // Foreign-language variants (ENEM inglês/espanhol, EsPCEx
  // 2005 idioma, UPE SSA dia1): common slots live once in the base group;
  // each variant carries only its own slots. A real booklet is
  // base+one variant, so common candidates join every variant
  // booklet and the base alone is not listed. ENEM 2009 has no
  // variant groups and stays base-only.
  const variantsByBase = new Map<string, string[]>();
  for (const { candidate, ref } of parsed) {
    if (
      candidate.bancaNome !== "ENEM" &&
      candidate.bancaNome !== "EsPCEx" &&
      candidate.bancaNome !== "UPE"
    )
      continue;
    const m = ref.groupKey.match(/^(.*)-(ingles|espanhol)$/);
    if (m) variantsByBase.set(m[1]!, [...(variantsByBase.get(m[1]!) ?? []), ref.groupKey]);
  }
  const addToGroup = (groupKey: string, candidate: PastExamCandidate<T>, ref: PastExamRef) => {
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        bancaNome: candidate.bancaNome!,
        year: candidate.year,
        sourceUrl: candidate.sourceUrl,
        bySlot: new Map(),
      };
      groups.set(groupKey, group);
    }
    if (group.year === null) group.year = candidate.year;
    if (!group.sourceUrl) group.sourceUrl = candidate.sourceUrl;
    const slotKey = `${ref.number}${ref.subItem ?? ""}`;
    const existing = group.bySlot.get(slotKey);
    if (!existing || (candidate.local && !existing.candidate.local))
      group.bySlot.set(slotKey, { ref, candidate });
  };
  for (const { candidate, ref } of parsed) {
    const variants =
      candidate.bancaNome === "ENEM" ||
      candidate.bancaNome === "EsPCEx" ||
      candidate.bancaNome === "UPE"
        ? variantsByBase.get(ref.groupKey)
        : undefined;
    if (variants?.length) for (const v of [...new Set(variants)]) addToGroup(v, candidate, ref);
    else addToGroup(ref.groupKey, candidate, ref);
  }

  const entries: PastExamEntry<T>[] = [];
  for (const [groupKey, group] of groups) {
    const slots = [...group.bySlot.values()]
      .map(({ ref, candidate }) => ({
        number: ref.number,
        subItem: ref.subItem,
        label: `${ref.number}${ref.subItem ?? ""}`,
        annulled: candidate.annulled === true,
        item: candidate.item,
      }))
      .sort((a, b) => a.number - b.number || (a.subItem ?? "").localeCompare(b.subItem ?? ""));
    if (slots.length < minQuestions) continue;
    const fromPack = packFormat(options.boardFormats ?? [], group.bancaNome, groupKey, group.year);
    const format = fromPack ?? knownFormat(group.bancaNome, groupKey);
    const firstNumber = format?.firstNumber ?? slots[0]!.number;
    const lastNumber = format ? firstNumber + format.expected - 1 : slots[slots.length - 1]!.number;
    const present = new Set(slots.map((slot) => slot.number));
    const missingNumbers: number[] = [];
    for (let n = firstNumber; n <= lastNumber; n += 1) {
      if (!present.has(n)) missingNumbers.push(n);
    }
    const expected = format?.expected ?? null;
    const complete = expected !== null && missingNumbers.length === 0 && slots.length === expected;
    const span = lastNumber - firstNumber + 1;
    const editionLabel = humanizeEdition(groupKey, group.bancaNome, group.year);
    entries.push({
      id: groupKey,
      bancaNome: group.bancaNome,
      year: group.year,
      editionLabel,
      title: editionLabel ? `${group.bancaNome} ${editionLabel}` : group.bancaNome,
      slots,
      available: slots.length,
      expected,
      firstNumber,
      missingNumbers,
      annulledNumbers: slots.filter((slot) => slot.annulled).map((slot) => slot.number),
      complete,
      coverage: Math.min(1, expected ? slots.length / expected : slots.length / span),
      durationMinutes: format?.durationMinutes ?? null,
      sourceUrl: group.sourceUrl,
      licenseAttribution: fromPack?.licenseAttribution ?? null,
      boardOrder: fromPack?.boardOrder ?? null,
      level: pastExamLevel(groupKey, fromPack?.level),
    });
  }
  return entries.sort(
    (a, b) =>
      b.coverage - a.coverage ||
      (b.year ?? 0) - (a.year ?? 0) ||
      b.available - a.available ||
      a.title.localeCompare(b.title),
  );
}

/**
 * Session timer. Complete booklet + known duration = the real
 * exam time. Partial reconstruction = proportional time, labeled
 * as such by the UI. Unknown format = 3 min/question training
 * pace, never presented as the official duration.
 */
export function pastExamTimeLimitSeconds(entry: {
  available: number;
  expected: number | null;
  durationMinutes: number | null;
  complete: boolean;
}): { seconds: number; kind: "official" | "proportional" | "training" } {
  if (entry.durationMinutes && entry.expected) {
    if (entry.complete) return { seconds: entry.durationMinutes * 60, kind: "official" };
    return {
      seconds: Math.ceil((entry.durationMinutes * 60 * entry.available) / entry.expected),
      kind: "proportional",
    };
  }
  return { seconds: entry.available * 3 * 60, kind: "training" };
}

/**
 * Materialize one subject group with per-question failure
 * isolation (Gabriel, 2026-12-26: "algumas provas simplesmente
 * não abrem"). Saving is batched for speed, but a single bad
 * slot — e.g. an option that swallowed the redação pages and
 * violates the question schema — used to throw out of the batch
 * and kill the whole booklet opening. On batch failure, retry
 * item by item: good slots save, the bad one is reported as a
 * dropped slot, and the exam still opens. `onBatchFailure` lets
 * the caller refresh its bank snapshot, because the failed batch
 * may have saved a prefix before throwing.
 */
export async function isolateBatchFailures<TItem, TResult>(
  items: readonly TItem[],
  saveBatch: (items: readonly TItem[]) => Promise<TResult>,
  onBatchFailure?: () => Promise<void>,
): Promise<{
  saved: { items: TItem[]; result: TResult }[];
  failures: { item: TItem; error: unknown }[];
}> {
  try {
    return { saved: [{ items: [...items], result: await saveBatch(items) }], failures: [] };
  } catch (batchError) {
    if (items.length <= 1) {
      return {
        saved: [],
        failures: items.map((item) => ({ item, error: batchError })),
      };
    }
    await onBatchFailure?.().catch(() => undefined);
    const saved: { items: TItem[]; result: TResult }[] = [];
    const failures: { item: TItem; error: unknown }[] = [];
    for (const item of items) {
      try {
        saved.push({ items: [item], result: await saveBatch([item]) });
      } catch (error) {
        failures.push({ item, error });
      }
    }
    return { saved, failures };
  }
}

export function formatPastExamDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}min`;
  return rest === 0 ? `${hours}h` : `${hours}h${String(rest).padStart(2, "0")}`;
}

/* Two-screen catalog (Gabriel, 2026-12-27) -------------------------
 * Screen 1 chooses a board; screen 2 chooses the booklet.
 * A board is "complete" only when every catalog booklet of that
 * board is complete — counts are always derived from the real
 * catalog, never hardcoded. Partial boards stay behind "Outras
 * bancas" with their partial booklets labeled, never disguised.
 */

export interface PastExamBoard<T> {
  name: string;
  /** Booklets, most recent first. */
  entries: PastExamEntry<T>[];
  total: number;
  completeCount: number;
  partialCount: number;
  /** Every booklet of this board is complete. */
  allComplete: boolean;
}

/** Familiar order for the fully-complete boards; learned order wins. */
const COMPLETE_BOARD_ORDER = [
  "ETEC",
  "ENEM",
  "UPE",
  "FUVEST",
  "UNICAMP",
  "EsPCEx",
  "COTUCA",
  "COTIL",
];

/** Most recent first: year desc, then edition desc (2025/2 > 2025/1). */
export function sortPastExamEntriesRecent<T>(
  entries: readonly PastExamEntry<T>[],
): PastExamEntry<T>[] {
  return [...entries].sort(
    (a, b) =>
      (b.year ?? 0) - (a.year ?? 0) ||
      b.editionLabel.localeCompare(a.editionLabel, undefined, { numeric: true }) ||
      b.title.localeCompare(a.title, undefined, { numeric: true }),
  );
}

export function groupPastExamBoards<T>(
  entries: readonly PastExamEntry<T>[],
  lastUsedAtByBoard: ReadonlyMap<string, number> = new Map(),
): { completeBoards: PastExamBoard<T>[]; otherBoards: PastExamBoard<T>[] } {
  const byBoard = new Map<string, PastExamEntry<T>[]>();
  for (const entry of entries) {
    byBoard.set(entry.bancaNome, [...(byBoard.get(entry.bancaNome) ?? []), entry]);
  }
  const boards: PastExamBoard<T>[] = [...byBoard.entries()].map(([name, boardEntries]) => {
    const completeCount = boardEntries.filter((entry) => entry.complete).length;
    return {
      name,
      entries: sortPastExamEntriesRecent(boardEntries),
      total: boardEntries.length,
      completeCount,
      partialCount: boardEntries.length - completeCount,
      allComplete: completeCount === boardEntries.length,
    };
  });
  const learned = (board: PastExamBoard<T>) => lastUsedAtByBoard.get(board.name) ?? 0;
  const completeBoards = boards
    .filter((board) => board.allComplete)
    .sort((a, b) => {
      const orderOf = (board: PastExamBoard<T>) => {
        const fromPack = board.entries
          .map((entry) => entry.boardOrder)
          .filter((order): order is number => order !== null);
        if (fromPack.length > 0) return Math.min(...fromPack);
        const known = COMPLETE_BOARD_ORDER.indexOf(board.name);
        return known >= 0 ? known : Number.MAX_SAFE_INTEGER;
      };
      return learned(b) - learned(a) || orderOf(a) - orderOf(b) || a.name.localeCompare(b.name);
    });
  const otherBoards = boards
    .filter((board) => !board.allComplete)
    .sort((a, b) => learned(b) - learned(a) || a.name.localeCompare(b.name));
  return { completeBoards, otherBoards };
}

function normalizePastExamSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Token search: every typed token must appear, so "ETEC 2024"
 * and "ENEM dia 2" jump straight to the matching booklets.
 * Empty query returns everything, most recent first.
 */
export function searchPastExams<T>(
  entries: readonly PastExamEntry<T>[],
  query: string,
): PastExamEntry<T>[] {
  const tokens = normalizePastExamSearch(query).split(" ").filter(Boolean);
  const sorted = sortPastExamEntriesRecent(entries);
  if (tokens.length === 0) return sorted;
  return sorted.filter((entry) => {
    const words = normalizePastExamSearch(
      `${entry.title} ${entry.bancaNome} ${entry.editionLabel} ${entry.year ?? ""} ${
        entry.level ? `nivel ${entry.level} n${entry.level}` : ""
      }`,
    ).split(" ");
    // Numeric tokens match a whole word ("dia 2" must not match
    // the 2 inside 2024); text tokens may be a word prefix.
    return tokens.every((token) =>
      /^\d+$/.test(token) ? words.includes(token) : words.some((word) => word.startsWith(token)),
    );
  });
}

/* Stale catalog after clear/install (Gabriel, 2026-12-31) -------- */

/** Slot item shape the stale check reads (seed slots only). */
export interface PastExamPackSlotLike {
  kind?: string;
  packVersion?: number | undefined;
}

/**
 * Pack versions an entry's slots point at that are no longer
 * installed. A catalog built before "Limpar banco local" (or
 * before a pack install replaced a delta) keeps slots whose
 * pack files are gone: decoding them yields nothing, the
 * booklet materializes under the minimum and the tap dies on
 * a generic error — "simplesmente não abre". Embedded/partial
 * slots carry no packVersion and are never stale.
 */
export function stalePastExamPackVersions<T extends PastExamPackSlotLike>(
  entry: PastExamEntry<T>,
  activePackVersions: readonly number[],
): number[] {
  const active = new Set(activePackVersions);
  const stale = new Set<number>();
  for (const slot of entry.slots) {
    const version = slot.item.packVersion;
    if (version !== undefined && !active.has(version)) stale.add(version);
  }
  return [...stale].sort((a, b) => a - b);
}

/**
 * The same booklet in a freshly built catalog (same stable id),
 * or null when it no longer exists there. After a clear this is
 * the embedded partial, labeled partial — what must open
 * instead of the stale complete entry.
 */
export function resolveFreshPastExamEntry<T>(
  entry: PastExamEntry<T>,
  freshCatalog: readonly PastExamEntry<T>[],
): PastExamEntry<T> | null {
  return freshCatalog.find((candidate) => candidate.id === entry.id) ?? null;
}
