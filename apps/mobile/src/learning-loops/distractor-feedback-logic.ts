/**
 * Distractor-specific elaborated feedback + one repair retry
 * (front 2, "Fechar os loops de aprendizagem", 2026-12-23).
 *
 * Pure, deterministic, offline logic — no React/Expo/SQLite/network.
 * Keyless AI is only an optional enhancement (see
 * `buildDistractorFeedbackPrompt`); nothing here needs it.
 *
 * Answer-hiding invariants (standing rules, non-negotiable):
 * - Feedback for a wrong choice explains why the CHOSEN option fails
 *   and never names, quotes, or identifies the correct option: no
 *   `correctIndex`, no correct option text, no correct letter, and
 *   no `explanation` (the explanation is answer-key material and is
 *   only exposed by `buildRepairReveal`, after the session ends).
 * - Trap classification may compare the chosen option against the
 *   correct one internally (e.g. same magnitude, flipped sign), but
 *   only the trap TYPE and evidence taken from the chosen option /
 *   the prompt ever leave this module — never the correct value.
 * - `buildDistractorFeedback` self-checks with the leak guard and
 *   degrades to generic feedback rather than emit a leaking payload.
 * - The caller gates context: simulado stays feedback-free until the
 *   end and the spoiler opt-in is respected by not starting a repair
 *   session at all. This module assumes it is only invoked where
 *   post-attempt feedback is allowed (practice-like flows).
 *
 * Copy is returned as i18n message keys + params, never hardcoded
 * strings, so the integrator adds the pt-BR/en-US locales. The full
 * key list is exported as `DISTRACTOR_FEEDBACK_I18N_KEYS`.
 */
import { normalizeAnswerText, type Question } from "@study-platform/core";

import { richTextPlain } from "../services/rich-text-logic";

/* ------------------------------------------------------------------ */
/* Choices and messages                                                */
/* ------------------------------------------------------------------ */

/** A student's pick on a multiple-choice or true/false question. */
export type RepairChoice =
  { type: "multiple_choice"; selectedIndex: number } | { type: "true_false"; value: boolean };

export type RepairQuestion = Extract<Question, { type: "multiple_choice" | "true_false" }>;

/** One localizable line: integrator renders `t(key, params)`. */
export interface FeedbackMessage {
  key: string;
  params: Record<string, string | number>;
}

const KEY_PREFIX = "learningLoops";

/* ------------------------------------------------------------------ */
/* Trap classification                                                 */
/* ------------------------------------------------------------------ */

/**
 * Why a distractor is tempting, as far as deterministic heuristics
 * can honestly tell. `generic` is the honest fallback — most
 * conceptual distractors cannot be classified from text alone, and
 * pretending otherwise would teach the student a wrong diagnosis.
 */
export type DistractorTrapType =
  | "sign_error"
  | "unit_mismatch"
  | "magnitude_error"
  | "absolute_term"
  | "negation_missed"
  | "partial_truth"
  | "keyword_echo"
  // Declared at AI generation time (distractorNotes, 2026-12-23):
  // the named student error the alternative was designed around.
  | "concept_confusion"
  | "incomplete_step"
  | "inverse_operation"
  | "formula_misuse"
  | "generic";

export type TrapConfidence = "high" | "medium" | "low";

export interface DistractorTrap {
  type: DistractorTrapType;
  confidence: TrapConfidence;
  /**
   * Evidence params for the trap message, taken ONLY from the chosen
   * option or the prompt (the absolute word the student picked, the
   * unit they picked, the echoed keyword...). Never correct values.
   */
  evidence: Record<string, string | number>;
}

const ABSOLUTE_TERMS = [
  // pt-BR
  "sempre",
  "nunca",
  "jamais",
  "todos",
  "todas",
  "todo",
  "toda",
  "nenhum",
  "nenhuma",
  "qualquer",
  "somente",
  "apenas",
  "exclusivamente",
  "obrigatoriamente",
  "totalmente",
  // en-US
  "always",
  "never",
  "all",
  "every",
  "none",
  "any",
  "only",
  "exclusively",
  "entirely",
] as const;

const NEGATION_TERMS = [
  // pt-BR command negations ("assinale a incorreta", "exceto"...)
  "incorreta",
  "incorreto",
  "exceto",
  "falsa",
  "falso",
  "nao e verdade",
  "nao corresponde",
  "nao apresenta",
  "nao ocorre",
  "nao pode",
  "nao deve",
  // en-US
  "incorrect",
  "except",
  "false",
  "not true",
  "does not",
  "is not",
  "cannot",
] as const;

const UNITS = [
  "km/h",
  "m/s",
  "cm/s",
  "mol/l",
  "g/ml",
  "kg/m3",
  "km",
  "cm",
  "mm",
  "nm",
  "kg",
  "mg",
  "ml",
  "min",
  "hz",
  "khz",
  "mhz",
  "pa",
  "kpa",
  "atm",
  "cal",
  "kcal",
  "kj",
  "kw",
  "mw",
  "°c",
  "°f",
  "m2",
  "m3",
  "cm2",
  "cm3",
  "l",
  "m",
  "g",
  "s",
  "h",
  "j",
  "w",
  "v",
  "a",
  "n",
  "%",
] as const;

const STOPWORDS = new Set([
  "a",
  "o",
  "e",
  "de",
  "do",
  "da",
  "dos",
  "das",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "um",
  "uma",
  "que",
  "se",
  "por",
  "para",
  "com",
  "ao",
  "aos",
  "as",
  "os",
  "é",
  "sao",
  "foi",
  "ser",
  "the",
  "of",
  "in",
  "on",
  "is",
  "are",
  "to",
  "and",
  "or",
  "an",
  "by",
  "for",
  "with",
]);

function tokens(text: string): string[] {
  return normalizeAnswerText(text)
    .split(/[^a-z0-9°%/]+/u)
    .filter((token) => token.length > 0);
}

function contentTokens(text: string): string[] {
  return tokens(text).filter((token) => token.length >= 4 && !STOPWORDS.has(token));
}

interface ParsedNumericOption {
  value: number;
  unit: string | null;
}

/**
 * Parse a leading number (pt-BR decimal comma or dot, optional sign,
 * thousands separators) plus an optional trailing unit. Returns null
 * when the option does not start with a number.
 */
function parseNumericOption(text: string): ParsedNumericOption | null {
  const plain = richTextPlain(text).trim().toLowerCase();
  const match = /^([+-]?)\s*(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:[.,](\d+))?\s*(.*)$/u.exec(plain);
  if (!match) return null;
  const [, sign, intPart, fracPart, rest] = match;
  if (intPart === undefined) return null;
  const magnitude = Number(`${intPart.replace(/[.\s]/g, "")}${fracPart ? `.${fracPart}` : ""}`);
  if (!Number.isFinite(magnitude)) return null;
  const value = sign === "-" ? -magnitude : magnitude;
  const restTokens = (rest ?? "").trim();
  const unit =
    UNITS.find(
      (candidate) =>
        restTokens === candidate ||
        restTokens.startsWith(`${candidate} `) ||
        restTokens.startsWith(`${candidate}.`),
    ) ?? null;
  return { value, unit };
}

function firstTermIn(text: string, terms: readonly string[]): string | null {
  const normalized = ` ${normalizeAnswerText(text)} `;
  for (const term of terms) {
    if (normalized.includes(` ${term} `) || normalized.includes(` ${term}.`)) return term;
  }
  return null;
}

/**
 * Classify why the chosen (wrong) option is a trap. Deterministic
 * and honest: strong structural signals (sign/unit/magnitude) first,
 * then wording traps, then overlap heuristics, then `generic`.
 *
 * Internal comparison against the correct option is used only to
 * decide the trap type; the returned evidence never contains the
 * correct option's value, unit, or text.
 */
export function classifyDistractorTrap(
  question: RepairQuestion,
  choice: RepairChoice,
): DistractorTrap {
  const generic: DistractorTrap = { type: "generic", confidence: "low", evidence: {} };
  const prompt = richTextPlain(question.prompt);

  if (question.type === "true_false") {
    // The statement itself is the distractor: only prompt-side traps
    // are classifiable without stating the correct verdict.
    const absolute = firstTermIn(prompt, ABSOLUTE_TERMS);
    if (absolute) {
      return { type: "absolute_term", confidence: "medium", evidence: { term: absolute } };
    }
    const negation = firstTermIn(prompt, NEGATION_TERMS);
    if (negation) {
      return { type: "negation_missed", confidence: "medium", evidence: { term: negation } };
    }
    return generic;
  }

  if (choice.type !== "multiple_choice") return generic;
  const chosenText = richTextPlain(question.payload.options[choice.selectedIndex] ?? "");
  const correctText =
    question.payload.correctIndex === null
      ? ""
      : richTextPlain(question.payload.options[question.payload.correctIndex] ?? "");

  // Named-error design wins over heuristics: AI questions declare
  // the student error each distractor models. Only the TYPE is
  // used pre-reveal; the rationale stays in the gabarito
  // explanation, so nothing here can leak the correct option.
  const namedNote = question.payload.distractorNotes?.find(
    (note) => note.optionIndex === choice.selectedIndex,
  );
  if (namedNote) {
    return { type: namedNote.errorType, confidence: "high", evidence: {} };
  }

  // Numeric traps: same computation, one structural slip.
  const chosenNum = parseNumericOption(chosenText);
  const correctNum = parseNumericOption(correctText);
  if (chosenNum && correctNum && chosenNum.value !== 0) {
    if (chosenNum.value === -correctNum.value) {
      return { type: "sign_error", confidence: "high", evidence: {} };
    }
    if (chosenNum.value === correctNum.value && chosenNum.unit !== correctNum.unit) {
      return {
        type: "unit_mismatch",
        confidence: "high",
        evidence: chosenNum.unit ? { unit: chosenNum.unit } : {},
      };
    }
    const ratio = Math.abs(chosenNum.value / correctNum.value);
    const logRatio = Math.log10(ratio);
    if (
      correctNum.value !== 0 &&
      Math.sign(chosenNum.value) === Math.sign(correctNum.value) &&
      Math.abs(logRatio - Math.round(logRatio)) < 1e-9 &&
      Math.round(logRatio) !== 0
    ) {
      return { type: "magnitude_error", confidence: "medium", evidence: {} };
    }
  }

  // Absolute wording the correct option does not share.
  const absolute = firstTermIn(chosenText, ABSOLUTE_TERMS);
  if (absolute && !firstTermIn(correctText, [absolute])) {
    return { type: "absolute_term", confidence: "high", evidence: { term: absolute } };
  }

  // The command asked for the exception/negation.
  const negation = firstTermIn(prompt, NEGATION_TERMS);
  if (negation) {
    return { type: "negation_missed", confidence: "medium", evidence: { term: negation } };
  }

  // Partial truth: most of the chosen wording overlaps the correct
  // option, so one differing detail is what makes it fail. Evidence
  // stays empty — quoting the overlap would quote the gabarito.
  const chosenTokens = new Set(contentTokens(chosenText));
  const correctTokens = new Set(contentTokens(correctText));
  if (chosenTokens.size >= 3 && correctTokens.size >= 3) {
    const shared = [...chosenTokens].filter((token) => correctTokens.has(token)).length;
    if (shared / chosenTokens.size >= 0.6 && shared < chosenTokens.size) {
      return { type: "partial_truth", confidence: "medium", evidence: {} };
    }
  }

  // Keyword echo: the distractor repeats a distinctive prompt word
  // (the classic "sounds familiar, therefore right" trap).
  const promptTokens = new Set(contentTokens(prompt));
  const echoed = [...chosenTokens].find(
    (token) => token.length >= 6 && promptTokens.has(token) && !correctTokens.has(token),
  );
  if (echoed) {
    return { type: "keyword_echo", confidence: "low", evidence: { keyword: echoed } };
  }

  return generic;
}

/* ------------------------------------------------------------------ */
/* Feedback builder                                                    */
/* ------------------------------------------------------------------ */

export interface DistractorFeedback {
  kind: "distractor_feedback";
  questionId: string;
  questionType: "multiple_choice" | "true_false";
  /**
   * The student's own pick (safe to echo: they chose it). The chosen
   * option TEXT is deliberately not copied in — the UI already has
   * the options, and keeping text out makes the leak guard strict.
   */
  chosen: { selectedIndex: number; letter: string } | { value: boolean };
  trap: DistractorTrap;
  /** Ordered lines: headline, trap explanation, hint for the retry. */
  messages: FeedbackMessage[];
  /** True when a repair retry still makes sense (always, here). */
  retryOffered: true;
}

export function optionLetter(index: number): string {
  return String.fromCharCode("A".charCodeAt(0) + index);
}

function isCorrectChoice(question: RepairQuestion, choice: RepairChoice): boolean {
  if (question.type === "multiple_choice" && choice.type === "multiple_choice") {
    return choice.selectedIndex === question.payload.correctIndex;
  }
  if (question.type === "true_false" && choice.type === "true_false") {
    return choice.value === question.payload.correct;
  }
  throw new Error(`Choice type ${choice.type} does not match question type ${question.type}`);
}

function assertChoiceInRange(question: RepairQuestion, choice: RepairChoice): void {
  if (question.type === "multiple_choice" && choice.type === "multiple_choice") {
    if (
      !Number.isInteger(choice.selectedIndex) ||
      choice.selectedIndex < 0 ||
      choice.selectedIndex >= question.payload.options.length
    ) {
      throw new Error("selectedIndex is out of range for this question");
    }
  }
}

function buildFeedback(
  question: RepairQuestion,
  choice: RepairChoice,
  trap: DistractorTrap,
): DistractorFeedback {
  const trapKey = `${KEY_PREFIX}.distractorFeedback.trap.${trap.type}`;
  const hintKey = `${KEY_PREFIX}.distractorFeedback.hint.${trap.type}`;
  if (question.type === "multiple_choice" && choice.type === "multiple_choice") {
    const letter = optionLetter(choice.selectedIndex);
    return {
      kind: "distractor_feedback",
      questionId: question.id,
      questionType: "multiple_choice",
      chosen: { selectedIndex: choice.selectedIndex, letter },
      trap,
      messages: [
        {
          key: `${KEY_PREFIX}.distractorFeedback.headline`,
          params: { letter },
        },
        { key: trapKey, params: { ...trap.evidence } },
        { key: hintKey, params: {} },
      ],
      retryOffered: true,
    };
  }
  if (question.type === "true_false" && choice.type === "true_false") {
    return {
      kind: "distractor_feedback",
      questionId: question.id,
      questionType: "true_false",
      chosen: { value: choice.value },
      trap,
      messages: [
        // Integrator interpolates {{choice}} with its localized
        // true/false label; the correct verdict is never a param.
        {
          key: `${KEY_PREFIX}.distractorFeedback.headlineTrueFalse`,
          params: {},
        },
        { key: trapKey, params: { ...trap.evidence } },
        { key: hintKey, params: {} },
      ],
      retryOffered: true,
    };
  }
  throw new Error(`Choice type ${choice.type} does not match question type ${question.type}`);
}

/**
 * Elaborated feedback for a WRONG multiple-choice/true-false choice,
 * or null when the choice is correct (nothing to repair) or the
 * question type is not MC/TF. Never reads `question.explanation`.
 *
 * The payload is leak-checked before returning; on any leak it
 * degrades to generic feedback (which carries no evidence params).
 */
export function buildDistractorFeedback(
  question: Question,
  choice: RepairChoice,
): DistractorFeedback | null {
  if (question.type !== "multiple_choice" && question.type !== "true_false") return null;
  assertChoiceInRange(question, choice);
  if (isCorrectChoice(question, choice)) return null;
  const trap = classifyDistractorTrap(question, choice);
  const feedback = buildFeedback(question, choice, trap);
  if (findAnswerLeaks(feedback, question).length === 0) return feedback;
  return buildFeedback(question, choice, {
    type: "generic",
    confidence: "low",
    evidence: {},
  });
}

/* ------------------------------------------------------------------ */
/* Leak guard                                                          */
/* ------------------------------------------------------------------ */

const FORBIDDEN_KEYS = new Set([
  "correctindex",
  "correct",
  "correctanswer",
  "correctoption",
  "correctletter",
  "correcttext",
  "correctvalue",
  "explanation",
  "gabarito",
  "answerkey",
]);

function correctOptionText(question: RepairQuestion): string | null {
  if (question.type !== "multiple_choice") return null;
  if (question.payload.correctIndex === null) return null; // annulled: no gabarito
  return richTextPlain(question.payload.options[question.payload.correctIndex] ?? "");
}

/**
 * Find answer leaks in a feedback-shaped payload: forbidden keys
 * anywhere, the correct option's text quoted in any string value,
 * or the correct letter presented as an answer param. The `chosen`
 * subtree is exempt — it is the student's own pick, which they
 * already know (for true/false, knowing your pick was wrong is the
 * feedback itself; the payload still never states the verdict).
 *
 * Returns human-readable leak reasons; empty means safe to show
 * before/during the repair retry.
 */
export function findAnswerLeaks(payload: unknown, question: RepairQuestion): string[] {
  const leaks: string[] = [];
  const correctText = correctOptionText(question);
  const normalizedCorrect = correctText ? normalizeAnswerText(correctText) : "";
  const correctLetter =
    question.type === "multiple_choice" && question.payload.correctIndex !== null
      ? optionLetter(question.payload.correctIndex)
      : null;

  const visit = (node: unknown, path: string, inChosen: boolean): void => {
    if (typeof node === "string") {
      if (inChosen) return;
      const normalized = ` ${normalizeAnswerText(node)} `;
      if (normalizedCorrect.length >= 2 && normalized.includes(` ${normalizedCorrect} `)) {
        leaks.push(`${path} quotes the correct option text`);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${path}[${index}]`, inChosen));
      return;
    }
    if (node !== null && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        const childPath = path ? `${path}.${key}` : key;
        const childInChosen = inChosen || key === "chosen";
        if (!childInChosen && FORBIDDEN_KEYS.has(key.toLowerCase())) {
          leaks.push(`${childPath} is a forbidden answer key`);
        }
        if (
          !childInChosen &&
          correctLetter !== null &&
          /letter|option|choice/i.test(key) &&
          typeof value === "string" &&
          value.toUpperCase() === correctLetter
        ) {
          leaks.push(`${childPath} names the correct letter`);
        }
        visit(value, childPath, childInChosen);
      }
    }
  };
  visit(payload, "", false);
  return leaks;
}

/** Throwing form of `findAnswerLeaks`, for integrator assertions. */
export function assertNoAnswerLeak(payload: unknown, question: RepairQuestion): void {
  const leaks = findAnswerLeaks(payload, question);
  if (leaks.length > 0) {
    throw new Error(`Answer leak in feedback payload: ${leaks.join("; ")}`);
  }
}

/* ------------------------------------------------------------------ */
/* Repair-retry state machine                                          */
/* ------------------------------------------------------------------ */

/**
 * Phases: first_attempt → (wrong) repair_feedback → repair_attempt
 * → done_repaired | done_revealed. Correct first try ends at
 * done_correct; giving up from repair_feedback ends at
 * done_revealed. Exactly one retry is ever offered.
 */
export type RepairPhase =
  | "first_attempt"
  | "repair_feedback"
  | "repair_attempt"
  | "done_correct"
  | "done_repaired"
  | "done_revealed";

export type RepairOutcome = "correct_first" | "repaired" | "revealed" | null;

/** Partial-credit signal for a repaired answer (vs 1 first-try, 0 revealed). */
export const REPAIR_PARTIAL_CREDIT = 0.5;

export interface RepairAttemptRecord {
  choice: RepairChoice;
  correct: boolean;
}

export interface RepairSession {
  questionId: string;
  questionType: "multiple_choice" | "true_false";
  phase: RepairPhase;
  attempts: RepairAttemptRecord[];
  /** Feedback for the first wrong pick; null until it happens. */
  feedback: DistractorFeedback | null;
  outcome: RepairOutcome;
  /** 1 correct first try, REPAIR_PARTIAL_CREDIT repaired, 0 revealed, null in progress. */
  scoreSignal: number | null;
  /**
   * True when the retry had only one option left (true/false or
   * 2-option MC), so "repaired" was a forced choice — integrators
   * may weigh it less in mastery/estimates.
   */
  retryWasForcedChoice: boolean;
}

export function createRepairSession(question: RepairQuestion): RepairSession {
  return {
    questionId: question.id,
    questionType: question.type,
    phase: "first_attempt",
    attempts: [],
    feedback: null,
    outcome: null,
    scoreSignal: null,
    retryWasForcedChoice: false,
  };
}

function assertSessionQuestion(session: RepairSession, question: RepairQuestion): void {
  if (session.questionId !== question.id || session.questionType !== question.type) {
    throw new Error("Repair session does not belong to this question");
  }
}

function sameChoice(a: RepairChoice, b: RepairChoice): boolean {
  if (a.type === "multiple_choice" && b.type === "multiple_choice") {
    return a.selectedIndex === b.selectedIndex;
  }
  if (a.type === "true_false" && b.type === "true_false") return a.value === b.value;
  return false;
}

/**
 * Choices the UI must disable/mark: the wrong first pick, once
 * feedback is showing and during the retry. Empty otherwise.
 */
export function disabledRepairChoices(session: RepairSession): RepairChoice[] {
  if (session.phase !== "repair_feedback" && session.phase !== "repair_attempt") return [];
  const first = session.attempts[0];
  return first && !first.correct ? [first.choice] : [];
}

export function isRepairChoiceDisabled(session: RepairSession, choice: RepairChoice): boolean {
  return disabledRepairChoices(session).some((disabled) => sameChoice(disabled, choice));
}

/**
 * Submit a pick. Valid in first_attempt and repair_attempt only.
 * A wrong first pick moves to repair_feedback with elaborated
 * feedback attached; the retry decides repaired vs revealed.
 */
export function submitRepairChoice(
  session: RepairSession,
  question: RepairQuestion,
  choice: RepairChoice,
): RepairSession {
  assertSessionQuestion(session, question);
  assertChoiceInRange(question, choice);
  if (session.phase !== "first_attempt" && session.phase !== "repair_attempt") {
    throw new Error(`Cannot submit a choice while repair phase is ${session.phase}`);
  }
  if (isRepairChoiceDisabled(session, choice)) {
    throw new Error("That option was already tried and is disabled for the repair retry");
  }
  const correct = isCorrectChoice(question, choice);
  const attempts = [...session.attempts, { choice, correct }];

  if (session.phase === "first_attempt") {
    if (correct) {
      return {
        ...session,
        phase: "done_correct",
        attempts,
        outcome: "correct_first",
        scoreSignal: 1,
      };
    }
    const feedback = buildDistractorFeedback(question, choice);
    return {
      ...session,
      phase: "repair_feedback",
      attempts,
      feedback,
      retryWasForcedChoice: question.type === "true_false" || question.payload.options.length <= 2,
    };
  }

  // repair_attempt: second pick settles it either way.
  return correct
    ? {
        ...session,
        phase: "done_repaired",
        attempts,
        outcome: "repaired",
        scoreSignal: REPAIR_PARTIAL_CREDIT,
      }
    : {
        ...session,
        phase: "done_revealed",
        attempts,
        outcome: "revealed",
        scoreSignal: 0,
      };
}

/** Move from feedback to the one hinted retry. */
export function beginRepairRetry(session: RepairSession): RepairSession {
  if (session.phase !== "repair_feedback") {
    throw new Error(`Cannot begin repair retry while phase is ${session.phase}`);
  }
  return { ...session, phase: "repair_attempt" };
}

/** Skip the retry and go straight to reveal (student's choice). */
export function giveUpRepair(session: RepairSession): RepairSession {
  if (session.phase !== "repair_feedback" && session.phase !== "repair_attempt") {
    throw new Error(`Cannot give up repair while phase is ${session.phase}`);
  }
  return { ...session, phase: "done_revealed", outcome: "revealed", scoreSignal: 0 };
}

/**
 * The first (wrong) pick of a repair session, or null when the
 * first pick was correct/absent. Integrators MUST record this
 * wrong attempt in history when the retry repairs the question:
 * recording only the hinted correct would erase the error, and the
 * question would never enter spaced return (it returns spaced
 * until answered correctly without a hint — the immediate repair
 * retry alone is not relearning evidence).
 */
export function firstWrongChoice(session: RepairSession): RepairChoice | null {
  const first = session.attempts[0];
  return first && !first.correct ? first.choice : null;
}

export function isRepairDone(session: RepairSession): boolean {
  return session.outcome !== null;
}

/** Localizable status line for the current phase, when one applies. */
export function repairPhaseMessage(session: RepairSession): FeedbackMessage | null {
  switch (session.phase) {
    case "repair_feedback":
      return { key: `${KEY_PREFIX}.repairRetry.offer`, params: {} };
    case "repair_attempt":
      return { key: `${KEY_PREFIX}.repairRetry.retryPrompt`, params: {} };
    case "done_correct":
      return { key: `${KEY_PREFIX}.repairRetry.correctFirst`, params: {} };
    case "done_repaired":
      return { key: `${KEY_PREFIX}.repairRetry.repaired`, params: {} };
    case "done_revealed":
      return { key: `${KEY_PREFIX}.repairRetry.revealed`, params: {} };
    case "first_attempt":
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Reveal (post-session only)                                          */
/* ------------------------------------------------------------------ */

export interface RepairReveal {
  questionId: string;
  outcome: Exclude<RepairOutcome, null>;
  /** MC only; null for true/false. */
  correctIndex: number | null;
  correctLetter: string | null;
  /** Correct option text (MC) — only ever exposed here, post-reveal. */
  correctText: string | null;
  /** TF only; null for MC. */
  correctValue: boolean | null;
  /** Answer-key explanation, or null when the question has none. */
  explanation: string | null;
  /** Localizable line when there is no explanation to show. */
  missingExplanationMessage: FeedbackMessage | null;
  scoreSignal: number;
  attempts: number;
}

/**
 * The gabarito + explanation, available ONLY once the session is
 * done (correct, repaired, or revealed). Throws while a retry is
 * still pending, so the UI cannot reveal early by accident.
 */
export function buildRepairReveal(session: RepairSession, question: RepairQuestion): RepairReveal {
  assertSessionQuestion(session, question);
  if (!isRepairDone(session) || session.outcome === null || session.scoreSignal === null) {
    throw new Error("Cannot reveal the answer before the repair session is done");
  }
  const explanation = question.explanation ? richTextPlain(question.explanation) : null;
  const base = {
    questionId: question.id,
    outcome: session.outcome,
    explanation,
    missingExplanationMessage: explanation
      ? null
      : { key: `${KEY_PREFIX}.repairRetry.noExplanation`, params: {} },
    scoreSignal: session.scoreSignal,
    attempts: session.attempts.length,
  };
  if (question.type === "multiple_choice" && question.payload.correctIndex !== null) {
    return {
      ...base,
      correctIndex: question.payload.correctIndex,
      correctLetter: optionLetter(question.payload.correctIndex),
      correctText: richTextPlain(question.payload.options[question.payload.correctIndex] ?? ""),
      correctValue: null,
    };
  }
  return {
    ...base,
    correctIndex: null,
    correctLetter: null,
    correctText: null,
    // Annulled MC falls through here too: no gabarito to reveal.
    correctValue: question.type === "true_false" ? question.payload.correct : null,
  };
}

/* ------------------------------------------------------------------ */
/* Optional keyless-AI enhancement (structurally gabarito-free)        */
/* ------------------------------------------------------------------ */

/**
 * Prompt for an optional AI elaboration of the feedback. Structurally
 * gabarito-free, mirroring `hintContextFor`: it carries the prompt,
 * the options (correctness unlabeled — the student already sees
 * them), the student's wrong pick, and the deterministic trap type.
 * It never carries correctIndex, the explanation, or which option is
 * correct. Any AI reply must still pass `findAnswerLeaks` (and the
 * existing `hintLeaksAnswer`) before display; on leak, discard it
 * and show the deterministic feedback.
 */
export function buildDistractorFeedbackPrompt(
  question: RepairQuestion,
  choice: RepairChoice,
  locale: "pt-BR" | "en-US",
): string {
  assertChoiceInRange(question, choice);
  if (isCorrectChoice(question, choice)) {
    throw new Error("Distractor feedback prompt requires a wrong choice");
  }
  const trap = classifyDistractorTrap(question, choice);
  const chosenLabel =
    choice.type === "multiple_choice"
      ? `option ${optionLetter(choice.selectedIndex)}`
      : choice.value
        ? "true"
        : "false";
  const optionsBlock =
    question.type === "multiple_choice"
      ? question.payload.options
          .map((option, index) => `${optionLetter(index)}) ${richTextPlain(option)}`)
          .join("\n")
      : "true / false";
  const language = locale === "pt-BR" ? "Brazilian Portuguese" : "English";
  return [
    `You are a tutor. A student answered a question incorrectly and gets ONE retry.`,
    `Write short elaborated feedback in ${language} explaining why the student's chosen option fails and what to re-check, so they can repair their answer.`,
    `Likely trap type: ${trap.type}.`,
    `Hard rules: do NOT state or hint which option is correct, do NOT quote or paraphrase any other option as the answer, do NOT give the final answer. Talk only about the chosen option and the concept.`,
    ``,
    `Question: ${richTextPlain(question.prompt)}`,
    `Options:\n${optionsBlock}`,
    `Student chose: ${chosenLabel} (incorrect).`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* i18n keys the integrator must add (pt-BR + en-US)                   */
/* ------------------------------------------------------------------ */

const TRAP_TYPES: readonly DistractorTrapType[] = [
  "sign_error",
  "unit_mismatch",
  "magnitude_error",
  "absolute_term",
  "negation_missed",
  "partial_truth",
  "keyword_echo",
  "concept_confusion",
  "incomplete_step",
  "inverse_operation",
  "formula_misuse",
  "generic",
];

export const DISTRACTOR_FEEDBACK_I18N_KEYS: readonly string[] = [
  `${KEY_PREFIX}.distractorFeedback.headline`, // {{letter}}
  `${KEY_PREFIX}.distractorFeedback.headlineTrueFalse`, // {{choice}} from integrator label
  ...TRAP_TYPES.map((trap) => `${KEY_PREFIX}.distractorFeedback.trap.${trap}`),
  // trap params: absolute_term/negation_missed {{term}},
  // unit_mismatch {{unit}}, keyword_echo {{keyword}}, others none.
  ...TRAP_TYPES.map((trap) => `${KEY_PREFIX}.distractorFeedback.hint.${trap}`),
  `${KEY_PREFIX}.repairRetry.offer`,
  `${KEY_PREFIX}.repairRetry.retryPrompt`,
  `${KEY_PREFIX}.repairRetry.correctFirst`,
  `${KEY_PREFIX}.repairRetry.repaired`,
  `${KEY_PREFIX}.repairRetry.revealed`,
  `${KEY_PREFIX}.repairRetry.noExplanation`,
];
