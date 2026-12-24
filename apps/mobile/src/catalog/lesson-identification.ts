/**
 * Lesson identification engine: the app's own system for deciding
 * which lesson teaches which submodule, in which role, and whether
 * an assembled module actually reads as a learning line.
 *
 * Pipeline: candidate understanding (title/description/chapters/
 * channel -> structured signals with per-submodule confidence) ->
 * assignment (each lesson to exactly one submodule slot above a
 * confidence threshold, coverage-optimized, no redundant theory,
 * mega-lessons penalized, series coherence) -> self-check quality
 * score (0..100) that drives widened-query retries in module prep.
 *
 * Keyless signals only (title/channel/duration/views/chapters from
 * InnerTube/Invidious/Piped). Nothing here needs an API key, and
 * nothing exposes question answers — this is lessons only.
 */
import { normalizeSearchText } from "@study-platform/core";
import type { LessonCandidate } from "@study-platform/discovery";

import { channelTier, channelTierBonus, type ChannelTier } from "./channel-map";
import {
  BANCA_MARKERS,
  conceptsForModule,
  COURSE_MARKERS,
  GLOBAL_HOMONYM_TRAPS,
  LEVEL_MARKERS,
  phraseInText,
  significantTokens,
  stemToken,
  TOKEN_SYNONYMS,
  type ConceptNode,
  type LevelMarker,
  type ModuleConcepts,
} from "./concept-graph";

export type LessonRole = "intro" | "theory" | "examples" | "exercises" | "review";
export type StudyLevel = "fundamental" | "medio" | "concurso" | null;
export type LessonFormat = "teoria" | "resolucao" | "revisao" | "live" | "corte" | "compilacao";

export const ROLE_ORDER: Record<LessonRole, number> = {
  intro: 0,
  theory: 1,
  examples: 2,
  exercises: 3,
  review: 4,
};

/** Minimum confidence for a lesson to occupy a submodule slot. */
export const CONFIDENCE_THRESHOLD = 0.35;
/** Minimum module-level confidence for a module-wide slot. */
export const MODULE_CONFIDENCE_THRESHOLD = 0.4;
/** Assembly quality (0..100) below which prep retries with wider queries. */
export const LESSON_QUALITY_BAR = 75;

export interface IdentificationTarget {
  subjectName: string;
  moduleName: string;
  subtopics?: readonly string[];
  level?: StudyLevel;
}

/**
 * Local learning signals (device-only, computed from the user's own
 * progress). Adjust ranking with small bounded, explainable bonuses
 * — never a hard filter, never sent anywhere.
 */
export interface AdaptiveSignals {
  /** Channel title/id -> completed lesson count. */
  completedChannels?: Record<string, number>;
  /** Channel title/id -> opened-but-not-completed count. */
  skippedChannels?: Record<string, number>;
  completedRoles?: Partial<Record<LessonRole, number>>;
  skippedRoles?: Partial<Record<LessonRole, number>>;
  /** Submodule name -> question accuracy 0..1. */
  submoduleAccuracy?: Record<string, number>;
  /** Subject-level accuracy 0..1 when submodule data is unavailable. */
  subjectAccuracy?: number | null;
}

export interface ConceptMatch {
  submoduleIndex: number;
  submoduleName: string;
  confidence: number;
  matchedPhrases: string[];
}

export interface IdentifiedLesson {
  candidate: LessonCandidate;
  role: LessonRole;
  format: LessonFormat;
  /** Assigned submodule index, or -1 for module-wide. */
  submoduleIndex: number;
  submoduleName: string | null;
  /** Confidence of the assignment (submodule or module-wide). */
  confidence: number;
  moduleConfidence: number;
  /** Per-submodule matches, best first. */
  matches: ConceptMatch[];
  /** Submodules this lesson plausibly covers (>= 0.55); >1 = mega. */
  coveredSubmoduleIndices: number[];
  isMegaLesson: boolean;
  sequence: number | null;
  channel: { id: string | null; title: string | null; tier: ChannelTier | null };
  levels: LevelMarker[];
  bancas: string[];
  courses: string[];
  /** 0..1 fit of the duration for the role. */
  durationFit: number;
  /** 0..1 quality from views/verified/chapters/recency. */
  quality: number;
  /** Ranking score (confidence + quality + coherence + adaptive). */
  score: number;
  /** Human-readable reasons (pt-BR) for the assignment/bonuses. */
  reasons: string[];
  rejected: boolean;
  rejectReason: string | null;
}

/* Title primitives (re-exported by lesson-path-logic) ------------------ */

/** "Aula 2", "parte 3", "#4", "ep. 5", "capítulo 6", "2/5" -> number. */
export function parseSequenceNumber(title: string): number | null {
  const normalized = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const patterns = [
    /\b(?:aula|parte|episodio|ep|capitulo|cap|video|modulo|unidade)\s*#?\s*(\d{1,2})\b/,
    /#\s*(\d{1,2})\b/,
    /\b(\d{1,2})\s*\/\s*\d{1,2}\b/,
    /\b(?:aula|parte)\s+(i{1,3}|iv|v)\b/,
  ];
  for (const pattern of patterns) {
    // Max over every match: "Parte 1 ... Aula 06" is lesson 6 of
    // a series, not lesson 1 (mat-funcoes intro defect).
    const roman: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5 };
    let best: number | null = null;
    for (const match of normalized.matchAll(new RegExp(pattern.source, "g"))) {
      if (!match[1]) continue;
      const value = roman[match[1]] ?? Number.parseInt(match[1], 10);
      if (value >= 1 && value <= 60) best = Math.max(best ?? 0, value);
    }
    if (best !== null) return best;
  }
  return null;
}

const ROLE_PATTERNS: { role: LessonRole; pattern: RegExp }[] = [
  {
    role: "review",
    // Aulão/intensivo/revisão final are exam-eve review events, not
    // first-exposure theory (audit: "Aulão de Brasil República"
    // occupied a theory slot).
    pattern:
      /\b(revisao|resumo|revisando|mapa mental|flash ?cards?|vespera|resumao|aulao|intensivo|revisao final)\b/,
  },
  {
    role: "exercises",
    pattern:
      /\b(exercicios?|questao|questoes|resolucao|resolvendo|lista de exercicios|simulado|gabarito|treino|fixacao)\b/,
  },
  {
    role: "examples",
    pattern:
      /\b(exemplos?|aplicacoes|passo a passo|como resolver|na pratica|exercicios resolvidos)\b/,
  },
  {
    role: "intro",
    pattern:
      // "do zero" is series branding ("Matemática do Zero - Aula
      // 06"), not an intro marker; "noções básicas" is.
      /\b(introducao|introduzindo|o que e|conceitos? basicos?|conceitos? iniciais|nocoes basicas|primeiros passos|visao geral)\b/,
  },
];

export function classifyRole(title: string): LessonRole {
  const normalized = normalizeSearchText(title);
  for (const { role, pattern } of ROLE_PATTERNS) {
    if (pattern.test(normalized)) return role;
  }
  return "theory";
}

const FORMAT_PATTERNS: { format: LessonFormat; pattern: RegExp }[] = [
  {
    format: "compilacao",
    pattern:
      /\b(compilad[oa]|compilation|curso completo|playlist|maratona|aulao|mega ?aula|tudo sobre|conteudo completo)\b/,
  },
  { format: "live", pattern: /\b(ao vivo|aovivo|live|stream)\b/ },
  { format: "corte", pattern: /\b(corte|cortes|shorts?|trecho|clip)\b|#shorts/ },
  { format: "revisao", pattern: /\b(revisao|resumo|mapa mental|vespera|resumao)\b/ },
  {
    format: "resolucao",
    pattern: /\b(resolucao|resolvendo|exercicios?|questoes|gabarito|simulado)\b/,
  },
];

export function classifyFormat(title: string, role: LessonRole): LessonFormat {
  const normalized = normalizeSearchText(title);
  for (const { format, pattern } of FORMAT_PATTERNS) {
    if (pattern.test(normalized)) return format;
  }
  return role === "review"
    ? "revisao"
    : role === "exercises" || role === "examples"
      ? "resolucao"
      : "teoria";
}

const REJECT_PATTERNS = [
  /\bcompilad[oa]\b/,
  /\bcompilation\b/,
  /\bao vivo\b/,
  /\baovivo\b/,
  /\blive\b/,
  /\bshorts?\b/,
  /#shorts/,
  /\bmaratona\b/,
  /\bcurso completo\b/,
  /\bplaylist\b/,
  /\bpodcast\b/,
  // Wrong audience entirely: OAB 2ª fase (peça prático-profissional),
  // oral-exam training and teacher training filled student lines.
  /\boab\b.*\b2\b.*\bfase\b/,
  /\bpeca pratico/,
  /\bprova oral\b/,
  /\bformacao de professores\b/,
  /\btreinamento de professores\b/,
  /\btrailer\b/,
  /\bteaser\b/,
  /\blyrics?\b/,
  /\bletra da musica\b/,
  /\bcortes?\b.*\b(podcast|entrevista)\b/,
];

/* Confidence scoring ----------------------------------------------------- */

function tokenSet(text: string): Set<string> {
  return new Set(significantTokens(text).map(stemToken));
}

function tokenPresent(token: string, titleTokens: Set<string>, normalizedTitle: string): boolean {
  const accepted = TOKEN_SYNONYMS[token] ?? [token];
  return accepted.some((word) =>
    word.includes(" ") ? phraseInText(normalizedTitle, word) : titleTokens.has(stemToken(word)),
  );
}

/**
 * Confidence that a text (title, or chapters/description as weaker
 * evidence) teaches a concept node. Alias-phrase hits dominate;
 * otherwise distinctive-token coverage, with generic tokens (shared
 * with siblings/module, e.g. "função") counting for little.
 */
function conceptConfidence(
  node: ConceptNode,
  normalizedTitle: string,
  titleTokens: Set<string>,
  supportText: string,
): { confidence: number; matchedPhrases: string[] } {
  const matchedPhrases: string[] = [];
  let best = 0;
  for (const alias of node.aliases) {
    if (phraseInText(normalizedTitle, alias.phrase)) {
      matchedPhrases.push(alias.phrase);
      best = Math.max(best, alias.weight);
    }
  }
  // Token coverage: distinctive tokens are the identification signal.
  const distinctive = node.distinctiveTokens;
  const generic = node.tokens.filter((token) => !distinctive.includes(token));
  let tokenScore = 0;
  if (distinctive.length > 0) {
    const hits = distinctive.filter((token) =>
      tokenPresent(token, titleTokens, normalizedTitle),
    ).length;
    tokenScore = (hits / distinctive.length) * 0.85;
    if (hits === distinctive.length && distinctive.length >= 2) tokenScore = 0.9;
  }
  if (generic.length > 0) {
    const genericHits = generic.filter((token) =>
      tokenPresent(token, titleTokens, normalizedTitle),
    ).length;
    tokenScore += (genericHits / generic.length) * (distinctive.length > 0 ? 0.1 : 0.55);
  }
  best = Math.max(best, Math.min(0.95, tokenScore));
  // Chapters/description naming the concept corroborate a title hit,
  // and can identify a vaguely-titled lesson on their own (weaker).
  if (supportText) {
    const supportHit = node.aliases.some(
      (alias) => alias.weight >= 0.7 && phraseInText(supportText, alias.phrase),
    );
    if (supportHit) best = best > 0 ? Math.min(1, best + 0.08) : 0.45;
  }
  return { confidence: Math.min(1, best), matchedPhrases };
}

function durationFit(role: LessonRole, seconds: number | null): number {
  if (seconds === null) return 0.5;
  const sweet: Record<LessonRole, [number, number]> = {
    intro: [300, 1500],
    theory: [480, 2700],
    examples: [480, 2400],
    exercises: [600, 3600],
    review: [600, 3600],
  };
  const [min, max] = sweet[role];
  if (seconds >= min && seconds <= max) return 1;
  if (seconds < min) return Math.max(0, seconds / min) * 0.7;
  if (seconds > 5400) return 0.2;
  return 0.65;
}

function qualityScore(candidate: LessonCandidate, chapterConceptHits: number): number {
  let quality = 0.35;
  const views = candidate.viewCount;
  if (views !== null && views !== undefined) {
    if (views < 1000) quality -= 0.2;
    else quality += Math.min(0.3, Math.log10(views) * 0.05);
  }
  if (candidate.verifiedChannel) quality += 0.08;
  if (chapterConceptHits > 0) quality += Math.min(0.16, chapterConceptHits * 0.08);
  if (candidate.thumbnailUrl) quality += 0.03;
  if (candidate.publishedAt) {
    const ageYears = (Date.now() - Date.parse(candidate.publishedAt)) / 31_536_000_000;
    if (Number.isFinite(ageYears) && ageYears >= 0 && ageYears < 3) quality += 0.06;
    else if (Number.isFinite(ageYears) && ageYears > 10) quality -= 0.05;
  }
  const tier = channelTier(candidate.channelTitle);
  if (tier === "S") quality += 0.12;
  else if (tier === "A") quality += 0.07;
  else if (tier === "B") quality += 0.02;
  return Math.max(0, Math.min(1, quality));
}

function detectMarkers(text: string): {
  levels: LevelMarker[];
  bancas: string[];
  courses: string[];
} {
  const levels = (Object.keys(LEVEL_MARKERS) as LevelMarker[]).filter((level) =>
    LEVEL_MARKERS[level].some((marker) => phraseInText(text, marker)),
  );
  return {
    levels,
    bancas: BANCA_MARKERS.filter((banca) => phraseInText(text, banca)),
    courses: COURSE_MARKERS.filter((course) => phraseInText(text, course)),
  };
}

function levelFit(levels: LevelMarker[], level: StudyLevel): number {
  if (!level || levels.length === 0) return 0;
  const has = (marker: LevelMarker) => levels.includes(marker);
  if (level === "fundamental")
    return has("fundamental") ? 0.5 : has("medio") || has("enem") || has("concurso") ? -0.8 : 0;
  if (level === "medio")
    return has("medio") || has("enem") || has("vestibular")
      ? 0.45
      : has("fundamental")
        ? -0.7
        : has("concurso")
          ? -0.2
          : 0;
  return has("concurso") ? 0.5 : has("fundamental") ? -0.8 : has("enem") ? -0.1 : 0;
}

/** Bounded, explainable adaptive bonus for one candidate. */
export function adaptiveBonus(
  input: {
    channelId: string | null;
    channelTitle: string | null;
    role: LessonRole;
    submoduleName: string | null;
  },
  signals: AdaptiveSignals | undefined,
): { bonus: number; reasons: string[] } {
  if (!signals) return { bonus: 0, reasons: [] };
  let bonus = 0;
  const reasons: string[] = [];
  const channelKeys = [input.channelId, input.channelTitle]
    .filter((key): key is string => Boolean(key))
    .flatMap((key) => [key, normalizeSearchText(key)]);
  const count = (record: Record<string, number> | undefined) =>
    Math.max(0, ...channelKeys.map((key) => record?.[key] ?? 0));
  const completed = count(signals.completedChannels);
  if (completed > 0) {
    const value = Math.min(0.6, completed * 0.2);
    bonus += value;
    reasons.push(`canal que você já concluiu aulas (+${value.toFixed(2)})`);
  }
  const skipped = count(signals.skippedChannels);
  if (skipped > 0) {
    const value = Math.min(0.4, skipped * 0.15);
    bonus -= value;
    reasons.push(`canal que você costuma pular (-${value.toFixed(2)})`);
  }
  const roleDone = signals.completedRoles?.[input.role] ?? 0;
  if (roleDone > 0) {
    const value = Math.min(0.3, roleDone * 0.08);
    bonus += value;
    reasons.push(`formato que você conclui (+${value.toFixed(2)})`);
  }
  const roleSkipped = signals.skippedRoles?.[input.role] ?? 0;
  if (roleSkipped > 0) {
    const value = Math.min(0.25, roleSkipped * 0.08);
    bonus -= value;
    reasons.push(`formato que você pula (-${value.toFixed(2)})`);
  }
  const accuracy =
    (input.submoduleName
      ? (signals.submoduleAccuracy?.[input.submoduleName] ??
        signals.submoduleAccuracy?.[normalizeSearchText(input.submoduleName)])
      : undefined) ??
    signals.subjectAccuracy ??
    null;
  if (accuracy !== null && accuracy !== undefined) {
    if (accuracy < 0.6 && (input.role === "theory" || input.role === "examples")) {
      bonus += 0.4;
      reasons.push("reforço de teoria onde sua precisão está baixa (+0.40)");
    } else if (accuracy > 0.85 && (input.role === "exercises" || input.role === "review")) {
      bonus += 0.3;
      reasons.push("prática extra onde você já vai bem (+0.30)");
    }
  }
  return { bonus: Math.max(-0.8, Math.min(1, bonus)), reasons };
}

/* Candidate understanding -------------------------------------------------- */

export interface IdentifyOptions {
  concepts?: ModuleConcepts;
  adaptiveSignals?: AdaptiveSignals;
}

export function identifyLesson(
  candidate: LessonCandidate,
  target: IdentificationTarget,
  options: IdentifyOptions = {},
): IdentifiedLesson {
  const concepts = options.concepts ?? conceptsForModule(target);
  const normalizedTitle = normalizeSearchText(candidate.title);
  const titleTokens = tokenSet(candidate.title);
  const chapters = (candidate.chapterTitles ?? []).map(normalizeSearchText).join(" ");
  const description = normalizeSearchText((candidate.description ?? "").slice(0, 600));
  const supportText = `${chapters} ${description}`.trim();
  const role = classifyRole(candidate.title);
  const format = classifyFormat(candidate.title, role);
  const sequence = parseSequenceNumber(candidate.title);
  const markers = detectMarkers(
    `${normalizedTitle} ${normalizeSearchText(candidate.channelTitle ?? "")}`,
  );
  const reasons: string[] = [];
  let rejectReason: string | null = null;

  if (!normalizedTitle) rejectReason = "título vazio";
  else if (REJECT_PATTERNS.some((pattern) => pattern.test(normalizedTitle))) {
    rejectReason = `formato não é aula (${format})`;
  }
  const duration = candidate.durationSeconds;
  if (!rejectReason && duration !== null && (duration < 180 || duration > 7800)) {
    rejectReason = "duração fora do formato de aula";
  }

  const matches: ConceptMatch[] = concepts.submodules
    .map((node, index) => {
      const { confidence, matchedPhrases } = conceptConfidence(
        node,
        normalizedTitle,
        titleTokens,
        supportText,
      );
      return { submoduleIndex: index, submoduleName: node.name, confidence, matchedPhrases };
    })
    .sort((a, b) => b.confidence - a.confidence);
  const moduleMatch = conceptConfidence(concepts.module, normalizedTitle, titleTokens, supportText);
  const subjectTokens = significantTokens(target.subjectName);
  const subjectHit = subjectTokens.some((token) =>
    tokenPresent(token, titleTokens, normalizedTitle),
  );
  let moduleConfidence = Math.min(
    1,
    moduleMatch.confidence + (subjectHit && moduleMatch.confidence > 0 ? 0.05 : 0),
  );
  // A multi-word subject + practice role + banca ("Direito
  // Constitucional questões Cebraspe") identifies a module-wide
  // practice lesson even when the module name never appears.
  const subjectFullyNamed =
    subjectTokens.length >= 2 &&
    subjectTokens.every((token) => tokenPresent(token, titleTokens, normalizedTitle));
  if (
    moduleConfidence < MODULE_CONFIDENCE_THRESHOLD &&
    subjectFullyNamed &&
    (role === "exercises" || role === "review") &&
    markers.bancas.length > 0
  ) {
    moduleConfidence = MODULE_CONFIDENCE_THRESHOLD + 0.05;
  }

  // Homonym traps: global + the best-matching concept's negatives.
  if (!rejectReason) {
    const subjectKey = normalizeSearchText(target.subjectName);
    const globalTrap = GLOBAL_HOMONYM_TRAPS.find(
      (trap) => phraseInText(normalizedTitle, trap.phrase) && !trap.unlessSubject.test(subjectKey),
    );
    const conceptNodes = [...concepts.submodules, concepts.module];
    const conceptTrap = conceptNodes
      .flatMap((node) => node.negativeKeywords)
      .find((phrase) => phraseInText(normalizedTitle, phrase));
    if (globalTrap) rejectReason = `homônimo fora do tema (${globalTrap.phrase})`;
    else if (conceptTrap) rejectReason = `homônimo fora do tema (${conceptTrap})`;
  }

  // Foreign-language subjects must actually teach the target
  // language: generic Portuguese reading-strategy lessons filled
  // Inglês/Espanhol lines because "estratégias de leitura" matches
  // the submodule name in every language (2026-12-22 audit).
  if (!rejectReason) {
    const subjectKey = normalizeSearchText(target.subjectName);
    const languageMarker =
      subjectKey === "espanhol"
        ? /espanhol|espanol|castellano/
        : subjectKey === "ingles"
          ? /ingles|english/
          : null;
    if (languageMarker && !languageMarker.test(normalizedTitle)) {
      rejectReason = "aula genérica sem a língua-alvo da matéria";
    }
  }

  // Explicit wrong level is a hard reject, not just a penalty.
  if (!rejectReason && target.level) {
    const has = (marker: LevelMarker) => markers.levels.includes(marker);
    if (target.level === "medio" && has("fundamental") && !has("medio") && !has("enem")) {
      rejectReason = "nível fundamental para módulo de ensino médio";
    } else if (
      target.level === "fundamental" &&
      (has("medio") || has("enem") || has("vestibular")) &&
      !has("fundamental")
    ) {
      rejectReason = "nível médio/ENEM para módulo fundamental";
    } else if (target.level === "concurso" && has("fundamental") && !has("concurso")) {
      rejectReason = "nível fundamental para módulo de concurso";
    }
  }

  const best = matches[0];
  const coveredSubmoduleIndices = matches
    .filter((match) => match.confidence >= 0.55)
    .map((match) => match.submoduleIndex)
    .sort((a, b) => a - b);
  const isMegaLesson = coveredSubmoduleIndices.length >= 2;
  let submoduleIndex = -1;
  let confidence = moduleConfidence;
  if (
    best &&
    best.confidence >= CONFIDENCE_THRESHOLD &&
    best.confidence >= moduleConfidence - 0.15
  ) {
    submoduleIndex = best.submoduleIndex;
    confidence = best.confidence;
    reasons.push(`identificada como ${best.submoduleName} (${Math.round(best.confidence * 100)}%)`);
  } else if (moduleConfidence >= MODULE_CONFIDENCE_THRESHOLD) {
    reasons.push(`aula do módulo ${target.moduleName} (${Math.round(moduleConfidence * 100)}%)`);
  }
  if (
    !rejectReason &&
    submoduleIndex < 0 &&
    moduleConfidence < MODULE_CONFIDENCE_THRESHOLD &&
    (best?.confidence ?? 0) < CONFIDENCE_THRESHOLD
  ) {
    rejectReason = "confiança abaixo do limiar de identificação";
  }
  if (isMegaLesson) {
    reasons.push(`cobre ${coveredSubmoduleIndices.length} submódulos de uma vez (penalizada)`);
  }
  if (markers.bancas.length > 0) reasons.push(`banca citada: ${markers.bancas.join(", ")}`);

  const chapterHits = (candidate.chapterTitles ?? []).filter((chapter) => {
    const normalized = normalizeSearchText(chapter);
    return conceptNodesHit(concepts, normalized);
  }).length;
  const fit = durationFit(role, duration);
  const quality = qualityScore(candidate, chapterHits);
  const tierBonus = channelTierBonus(candidate.channelTitle);
  const adaptive = adaptiveBonus(
    {
      channelId: candidate.channelId ?? null,
      channelTitle: candidate.channelTitle,
      role,
      submoduleName: submoduleIndex >= 0 ? (matches[0]?.submoduleName ?? null) : null,
    },
    options.adaptiveSignals,
  );
  reasons.push(...adaptive.reasons);

  let score =
    confidence * 4 +
    quality * 1.5 +
    fit * 0.6 +
    levelFit(markers.levels, target.level ?? null) +
    adaptive.bonus +
    (channelTier(candidate.channelTitle) === "B" && role === "theory" ? tierBonus / 2 : tierBonus);
  if (sequence !== null) score += 0.3;
  if (isMegaLesson) score -= 1.1 * (coveredSubmoduleIndices.length - 1);
  if (duration !== null && duration < 300)
    score -= role === "theory" || role === "intro" ? 0.9 : 0.5;
  // Marathon lessons crowd out the line: beyond one hour the
  // penalty scales, and a giant intro front-loads the module.
  if (duration !== null && duration > 3600) {
    const penalty = Math.min(1.6, (duration - 3600) / 2700);
    score -= penalty;
    reasons.push(`aula longa (${Math.round(duration / 60)} min) penalizada`);
  }
  if (role === "intro" && duration !== null && duration > 2700) score -= 0.8;
  // A high series number as first exposure tells the student they
  // missed prerequisites ("Aula 20" as a module intro).
  if (sequence !== null && sequence >= 10 && (role === "intro" || role === "theory")) score -= 0.5;
  // An intro that is "Aula 06" of a series is not an intro
  // (mat-funcoes opened with Função Exponencial Aula 06).
  if (sequence !== null && sequence >= 3 && role === "intro") score -= 1.2;
  // "Parte 1" of a truncated series leaves the submodule half
  // taught; mild penalty, the assessment penalizes it in the line.
  if (/\bparte (1|i)\b/.test(normalizedTitle) && (duration === null || duration < 1800)) {
    score -= 0.4;
  }
  // Edital/cargo-specific or perishable content in a general
  // module: wrong audience, wrong recorte, ages immediately.
  if (
    /\b(oab|tse|tjsp|guarda municipal|banco do brasil|ibge|sedes|pmpe|pmap|pmce|pc df|pm se|escrevente)\b/.test(
      normalizedTitle,
    )
  ) {
    score -= 1.2;
    reasons.push("recorte de edital/cargo específico penalizado");
  }
  if (/\bda semana\b|\bnoticias da semana\b/.test(normalizedTitle)) score -= 1.5;
  if (/\binfantil\b|\b[45] ano\b/.test(normalizedTitle)) score -= 1.5;
  if (target.level === "fundamental" && /\b6 ano\b/.test(normalizedTitle)) score -= 0.7;
  if (/\bencceja\b/.test(normalizedTitle)) score -= target.level === "medio" ? 1.0 : 0.5;

  return {
    candidate,
    role,
    format,
    submoduleIndex,
    submoduleName: submoduleIndex >= 0 ? (concepts.submodules[submoduleIndex]?.name ?? null) : null,
    confidence,
    moduleConfidence,
    matches,
    coveredSubmoduleIndices,
    isMegaLesson,
    sequence,
    channel: {
      id: candidate.channelId ?? null,
      title: candidate.channelTitle,
      tier: channelTier(candidate.channelTitle),
    },
    levels: markers.levels,
    bancas: markers.bancas,
    courses: markers.courses,
    durationFit: fit,
    quality,
    score,
    reasons,
    rejected: rejectReason !== null,
    rejectReason,
  };
}

function conceptNodesHit(concepts: ModuleConcepts, normalizedChapter: string): boolean {
  const nodes = [concepts.module, ...concepts.submodules];
  return nodes.some((node) =>
    node.aliases.some(
      (alias) => alias.weight >= 0.7 && phraseInText(normalizedChapter, alias.phrase),
    ),
  );
}

/* Assignment --------------------------------------------------------------- */

export interface AssignmentOptions {
  cap?: number;
  existingExternalIds?: ReadonlySet<string>;
  existingTitles?: ReadonlySet<string>;
  adaptiveSignals?: AdaptiveSignals;
}

export interface AssemblyAssessment {
  /** 0..100 self-check score. */
  score: number;
  coverage: {
    coveredIndices: number[];
    uncoveredIndices: number[];
    uncoveredNames: string[];
    total: number;
    ratio: number;
  };
  rolesPresent: LessonRole[];
  missingRoles: LessonRole[];
  /** Duplicate (role, submodule) pairs + mega lessons in the path. */
  redundancyCount: number;
  anchorChannel: string | null;
  lessonCount: number;
  reasons: string[];
}

export interface AssignmentResult {
  /** Ordered learning line (intro -> theory -> examples -> exercises -> review). */
  lessons: IdentifiedLesson[];
  rejected: IdentifiedLesson[];
  assessment: AssemblyAssessment;
  concepts: ModuleConcepts;
}

const channelKeyOf = (lesson: IdentifiedLesson) => lesson.channel.id ?? lesson.channel.title ?? "";

/**
 * Assign candidates to submodule slots: coverage first, no
 * redundant theory for the same submodule (series continuations —
 * same channel, distinct numbered parts — are the exception),
 * mega-lessons penalized, anchor-channel series coherence, role
 * sequence validity by construction.
 */
export function assignLessons(
  candidates: readonly LessonCandidate[],
  target: IdentificationTarget,
  options: AssignmentOptions = {},
): AssignmentResult {
  const cap = options.cap ?? 7;
  const concepts = conceptsForModule(target);
  const seenIds = new Set(options.existingExternalIds ?? []);
  const seenTitles = new Set(options.existingTitles ?? []);
  const identified: IdentifiedLesson[] = [];
  const rejected: IdentifiedLesson[] = [];
  for (const candidate of candidates) {
    const normalizedTitle = normalizeSearchText(candidate.title);
    if (seenIds.has(candidate.externalId) || seenTitles.has(normalizedTitle)) continue;
    seenIds.add(candidate.externalId);
    seenTitles.add(normalizedTitle);
    const lesson = identifyLesson(candidate, target, {
      concepts,
      ...(options.adaptiveSignals ? { adaptiveSignals: options.adaptiveSignals } : {}),
    });
    (lesson.rejected ? rejected : identified).push(lesson);
  }

  // Series coherence: the channel with the strongest pool anchors.
  const channelStrength = new Map<string, number>();
  const channelCount = new Map<string, number>();
  for (const lesson of identified) {
    const key = channelKeyOf(lesson);
    if (!key) continue;
    channelStrength.set(key, (channelStrength.get(key) ?? 0) + lesson.score);
    channelCount.set(key, (channelCount.get(key) ?? 0) + 1);
  }
  const anchorChannel =
    [...channelStrength.entries()]
      .filter(([key]) => (channelCount.get(key) ?? 0) >= 2)
      .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const pool = identified.map((lesson) => ({
    lesson,
    adjusted: lesson.score + (anchorChannel && channelKeyOf(lesson) === anchorChannel ? 1.6 : 0),
  }));

  const picked: IdentifiedLesson[] = [];
  const used = new Set<string>();
  const slotTaken = new Set<string>();
  const slotKey = (lesson: IdentifiedLesson) => `${lesson.role}:${lesson.submoduleIndex}`;

  const seriesAdjustment = (lesson: IdentifiedLesson): number => {
    // Numbered series must advance with the submodule order.
    let adjustment = 0;
    for (const other of picked) {
      if (channelKeyOf(other) !== channelKeyOf(lesson) || !channelKeyOf(lesson)) continue;
      if (other.sequence === null || lesson.sequence === null) continue;
      if (other.sequence === lesson.sequence && other.submoduleIndex !== lesson.submoduleIndex) {
        adjustment -= 0.8;
      } else if (
        other.submoduleIndex >= 0 &&
        lesson.submoduleIndex >= 0 &&
        (other.submoduleIndex - lesson.submoduleIndex) * (other.sequence - lesson.sequence) < 0
      ) {
        adjustment -= 0.8;
      } else if (other.submoduleIndex < lesson.submoduleIndex) {
        adjustment += 0.25;
      }
    }
    return adjustment;
  };

  const isRedundant = (lesson: IdentifiedLesson): boolean => {
    if (!slotTaken.has(slotKey(lesson))) return false;
    // Series continuation: same channel, distinct numbered part of
    // the same submodule/role is a continuation, not redundancy.
    const sameSlot = picked.filter((entry) => slotKey(entry) === slotKey(lesson));
    const isContinuation =
      lesson.sequence !== null &&
      sameSlot.every(
        (entry) =>
          channelKeyOf(entry) === channelKeyOf(lesson) &&
          entry.sequence !== null &&
          entry.sequence !== lesson.sequence,
      );
    return !isContinuation;
  };

  const take = (predicate: (lesson: IdentifiedLesson) => boolean): boolean => {
    if (picked.length >= cap) return false;
    const best = pool
      .filter(
        (entry) =>
          !used.has(entry.lesson.candidate.externalId) &&
          predicate(entry.lesson) &&
          !isRedundant(entry.lesson),
      )
      .map((entry) => ({ ...entry, total: entry.adjusted + seriesAdjustment(entry.lesson) }))
      .sort((a, b) => b.total - a.total)[0];
    if (!best) return false;
    picked.push(best.lesson);
    used.add(best.lesson.candidate.externalId);
    slotTaken.add(slotKey(best.lesson));
    return true;
  };

  // Slots in learning-line order. The module-wide theory slot is
  // taken only after the practice tail: it used to consume the
  // slot examples/exercises/review needed and became a junk
  // drawer of duplicates and overviews placed after the theory
  // they overview (2026-12-22 audit: 44 such lessons, practice
  // tail missing in most modules).
  take((lesson) => lesson.role === "intro" && lesson.submoduleIndex <= 0);
  concepts.submodules.forEach((_, index) =>
    take((lesson) => lesson.role === "theory" && lesson.submoduleIndex === index),
  );
  take((lesson) => lesson.role === "examples");
  take((lesson) => lesson.role === "exercises");
  take((lesson) => lesson.role === "review");
  take((lesson) => lesson.role === "theory" && lesson.submoduleIndex < 0);
  take((lesson) => lesson.role === "intro");

  // Fill: uncovered submodules first (any role), then unused
  // (role, submodule) combinations, series continuations allowed;
  // at most 2 non-anchor lessons per channel in this pass.
  const covered = () =>
    new Set(picked.map((lesson) => lesson.submoduleIndex).filter((index) => index >= 0));
  const channelPicked = new Map<string, number>();
  for (const lesson of picked) {
    const key = channelKeyOf(lesson);
    channelPicked.set(key, (channelPicked.get(key) ?? 0) + 1);
  }
  const fillPass = (relaxChannelCap: boolean) => {
    for (;;) {
      if (picked.length >= cap) return;
      const coveredNow = covered();
      const best = pool
        .filter((entry) => {
          if (used.has(entry.lesson.candidate.externalId)) return false;
          if (isRedundant(entry.lesson)) return false;
          const key = channelKeyOf(entry.lesson);
          if (
            !relaxChannelCap &&
            key &&
            key !== anchorChannel &&
            (channelPicked.get(key) ?? 0) >= 2
          ) {
            return false;
          }
          return true;
        })
        .map((entry) => ({
          ...entry,
          total:
            entry.adjusted +
            seriesAdjustment(entry.lesson) +
            (entry.lesson.submoduleIndex >= 0 && !coveredNow.has(entry.lesson.submoduleIndex)
              ? 2
              : 0),
        }))
        .sort((a, b) => b.total - a.total)[0];
      if (!best) return;
      picked.push(best.lesson);
      used.add(best.lesson.candidate.externalId);
      slotTaken.add(slotKey(best.lesson));
      const key = channelKeyOf(best.lesson);
      channelPicked.set(key, (channelPicked.get(key) ?? 0) + 1);
    }
  };
  fillPass(false);
  fillPass(true);

  const ordered = [...picked].sort((a, b) => {
    const roleDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
    if (roleDiff !== 0) return roleDiff;
    if (a.role === "theory" && a.submoduleIndex !== b.submoduleIndex) {
      return (
        (a.submoduleIndex < 0 ? 99 : a.submoduleIndex) -
        (b.submoduleIndex < 0 ? 99 : b.submoduleIndex)
      );
    }
    if (a.sequence !== null && b.sequence !== null && channelKeyOf(a) === channelKeyOf(b)) {
      return a.sequence - b.sequence;
    }
    if (a.submoduleIndex !== b.submoduleIndex) {
      return (
        (a.submoduleIndex < 0 ? 99 : a.submoduleIndex) -
        (b.submoduleIndex < 0 ? 99 : b.submoduleIndex)
      );
    }
    return b.score - a.score;
  });

  return {
    lessons: ordered,
    rejected,
    assessment: assessAssembly(ordered, target, concepts),
    concepts,
  };
}

/* Self-check quality score ------------------------------------------------- */

export function assessAssembly(
  lessons: readonly IdentifiedLesson[],
  target: IdentificationTarget,
  concepts: ModuleConcepts = conceptsForModule(target),
): AssemblyAssessment {
  const total = concepts.submodules.length;
  // Coverage means taught, not merely touched: a submodule whose
  // only lesson is exercises/review was never taught (audit:
  // bactérias had exercises without theory while c claimed full
  // coverage). Intro/theory/examples count as teaching.
  const coveredSet = new Set(
    lessons
      .filter(
        (lesson) =>
          lesson.submoduleIndex >= 0 &&
          (lesson.role === "intro" || lesson.role === "theory" || lesson.role === "examples"),
      )
      .map((lesson) => lesson.submoduleIndex),
  );
  const coveredIndices = [...coveredSet].sort((a, b) => a - b);
  const uncoveredIndices = concepts.submodules
    .map((_, index) => index)
    .filter((index) => !coveredSet.has(index));
  const coverageRatio = total === 0 ? (lessons.length > 0 ? 1 : 0) : coveredIndices.length / total;

  const rolesPresent = [...new Set(lessons.map((lesson) => lesson.role))].sort(
    (a, b) => ROLE_ORDER[a] - ROLE_ORDER[b],
  );
  const allRoles: LessonRole[] = ["intro", "theory", "examples", "exercises", "review"];
  const missingRoles = allRoles.filter((role) => !rolesPresent.includes(role));

  const slotCounts = new Map<string, number>();
  for (const lesson of lessons) {
    const key = `${lesson.role}:${lesson.submoduleIndex}`;
    slotCounts.set(key, (slotCounts.get(key) ?? 0) + 1);
  }
  const duplicateSlots = [...slotCounts.values()].reduce(
    (sum, count) => sum + Math.max(0, count - 1),
    0,
  );
  const megaCount = lessons.filter((lesson) => lesson.isMegaLesson).length;
  const redundancyCount = duplicateSlots + megaCount;

  const channelCounts = new Map<string, number>();
  for (const lesson of lessons) {
    const key = channelKeyOf(lesson);
    if (key) channelCounts.set(key, (channelCounts.get(key) ?? 0) + 1);
  }
  const anchorEntry = [...channelCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const anchorChannel = anchorEntry && anchorEntry[1] >= 2 ? anchorEntry[0] : null;
  const anchorShare = lessons.length === 0 || !anchorEntry ? 0 : anchorEntry[1] / lessons.length;

  // Role-sequence validity: practice/review without theory is a gap.
  const hasTheory = rolesPresent.includes("theory") || rolesPresent.includes("intro");
  const sequenceValid = hasTheory || lessons.length === 0;

  const reasons: string[] = [];
  let score = 0;
  score += coverageRatio * 40;
  if (uncoveredIndices.length > 0) {
    reasons.push(
      `sem aula identificada: ${uncoveredIndices.map((i) => concepts.submodules[i]?.name).join(", ")}`,
    );
  }
  const roleWeights: Record<LessonRole, number> = {
    intro: 3,
    theory: 8,
    examples: 3,
    exercises: 4,
    review: 2,
  };
  score += rolesPresent.reduce((sum, role) => sum + roleWeights[role], 0);
  if (missingRoles.length > 0) reasons.push(`papéis ausentes: ${missingRoles.join(", ")}`);
  score += Math.min(1, anchorShare * 1.6) * 10;
  if (anchorChannel) reasons.push(`série âncora: ${anchorChannel}`);
  score += sequenceValid ? 5 : 0;
  if (!sequenceValid) reasons.push("prática/revisão sem teoria antes");
  score += Math.max(0, 15 - redundancyCount * 6);
  if (redundancyCount > 0)
    reasons.push(
      redundancyCount === 1
        ? "1 redundância/mega-aula"
        : `${redundancyCount} redundâncias/mega-aulas`,
    );
  const meanConfidence =
    lessons.length === 0
      ? 0
      : lessons.reduce((sum, lesson) => sum + lesson.confidence, 0) / lessons.length;
  score += meanConfidence * 10;
  // Line-level sanity the old score ignored (q was inflated:
  // modules with marathons, 7 channels and truncated series
  // scored 88-97 in the 2026-12-22 audit).
  const hugeCount = lessons.filter(
    (lesson) => (lesson.candidate.durationSeconds ?? 0) > 5400,
  ).length;
  if (hugeCount > 0) {
    score -= Math.min(9, hugeCount * 3);
    reasons.push(
      hugeCount === 1 ? "1 aula maratona (>90 min)" : `${hugeCount} aulas maratona (>90 min)`,
    );
  }
  if (channelCounts.size > 5) {
    score -= Math.min(6, (channelCounts.size - 5) * 2);
    reasons.push(`${channelCounts.size} canais numa linha só`);
  }
  const truncatedParts = lessons.filter((lesson) => {
    if (!/\bparte (1|i)\b/.test(normalizeSearchText(lesson.candidate.title))) return false;
    return !lessons.some(
      (other) =>
        other !== lesson &&
        channelKeyOf(other) === channelKeyOf(lesson) &&
        /\bparte (2|ii)\b/.test(normalizeSearchText(other.candidate.title)),
    );
  }).length;
  if (truncatedParts > 0) {
    score -= Math.min(6, truncatedParts * 3);
    reasons.push(
      truncatedParts === 1
        ? "1 série truncada na Parte 1"
        : `${truncatedParts} séries truncadas na Parte 1`,
    );
  }
  if (lessons.length === 0) score = 0;

  return {
    score: Math.round(Math.max(0, Math.min(100, score))),
    coverage: {
      coveredIndices,
      uncoveredIndices,
      uncoveredNames: uncoveredIndices.map((index) => concepts.submodules[index]?.name ?? ""),
      total,
      ratio: coverageRatio,
    },
    rolesPresent,
    missingRoles,
    redundancyCount,
    anchorChannel,
    lessonCount: lessons.length,
    reasons,
  };
}

/* Retry query generation ----------------------------------------------------- */

const ROLE_QUERY_WORDS: Record<LessonRole, string> = {
  intro: "introdução o que é",
  theory: "aula teoria",
  examples: "exemplos passo a passo",
  exercises: "exercícios resolvidos",
  review: "revisão resumo",
};

function levelWord(level: StudyLevel | undefined): string {
  return level === "fundamental"
    ? "ensino fundamental"
    : level === "concurso"
      ? "concurso"
      : "enem";
}

/**
 * Widened queries for a weak assembly: uncovered submodules via
 * their alias variants first (the name search may have missed the
 * way titles actually name the concept), then missing roles.
 * Never repeats a tried query.
 */
export function retryQueriesFor(
  target: IdentificationTarget,
  assessment: AssemblyAssessment,
  triedQueries: readonly string[] = [],
  limit = 3,
): string[] {
  const concepts = conceptsForModule(target);
  const tried = new Set(triedQueries.map(normalizeSearchText));
  const out: string[] = [];
  const push = (query: string) => {
    const key = normalizeSearchText(query);
    if (!key || tried.has(key) || out.some((entry) => normalizeSearchText(entry) === key)) {
      return;
    }
    out.push(query);
  };
  const level = levelWord(target.level);
  for (const index of assessment.coverage.uncoveredIndices) {
    const node = concepts.submodules[index];
    if (!node) continue;
    const aliases = node.aliases
      .filter((alias) => normalizeSearchText(alias.phrase) !== normalizeSearchText(node.name))
      .slice(0, 3);
    for (const alias of aliases) {
      push(`${target.subjectName} ${alias.phrase} aula ${level}`);
    }
    push(`${node.name} aula completa ${level}`);
    push(`${aliasPhrase(node)} ${level}`);
  }
  for (const role of assessment.missingRoles) {
    if (role === "theory" && assessment.coverage.uncoveredIndices.length > 0) continue;
    push(`${target.subjectName} ${target.moduleName} ${ROLE_QUERY_WORDS[role]} ${level}`);
    const firstSub = concepts.submodules[0];
    if (firstSub) push(`${aliasPhrase(firstSub)} ${ROLE_QUERY_WORDS[role]}`);
  }
  if (assessment.lessonCount === 0) {
    push(`${target.moduleName} aula ${level}`);
    push(`${aliasPhrase(concepts.module)} aula`);
  }
  return out.slice(0, Math.max(0, limit));
}

function aliasPhrase(node: ConceptNode): string {
  return node.aliases[0]?.phrase ?? node.name;
}
