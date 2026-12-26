/**
 * Worked-example fading ladder (Front 2 — "Fechar os loops de
 * aprendizagem", docs/NEXT-FRONT-PROPOSALS.md). Pure logic: no
 * Expo/React/SQLite imports; services feed plain records, the UI
 * renders `publicView`s and reports outcomes back.
 *
 * Ladder per skill/topic: fully worked (resolved) example →
 * completion problem → independent question, faded by demonstrated
 * mastery (expertise reversal: worked examples help novices,
 * g≈0.48, and hinder advanced students, d≈−0.43 — strong students
 * skip straight to independent).
 *
 * Standing rules honored here:
 * - Automation-first: the app decides the ladder from attempt
 *   history; the student never marks, reviews or confirms anything.
 * - Answers hidden pre-attempt: completion/independent public views
 *   structurally carry no correctIndex/explanation/hidden step. The
 *   resolved example is the one intentional exception — it IS the
 *   teaching, fully solved. Reveal after an attempt goes through
 *   `gradeLadderAttempt`, an explicit post-attempt call.
 * - Honest content: a resolved/completion step is only derived from
 *   a real stored explanation. Missing/single-sentence explanation
 *   → that scaffold is marked unavailable, never fabricated.
 * - Offline/deterministic: same pool + facts → same plan, always.
 * - Guilt-free progression: failure demotes/repeats a scaffold, it
 *   never locks, punishes or ends the ladder in failure.
 */
import type { Difficulty, MultipleChoiceQuestion, Question } from "@study-platform/core";

import { isLikelyGuess, isScoredFact, type AttemptFact4 } from "../learning-science/slice4-logic";

/* Mastery ------------------------------------------------------------ */

export type LadderMasteryLevel = "novice" | "intermediate" | "advanced";

/**
 * Plain mastery facts for one skill/topic. `correctAttempts` should
 * count only unassisted evidence (see `masteryFactsFromAttemptFacts`,
 * which excludes pretest, hint-assisted and likely-guess corrects).
 */
export interface LadderMasteryFacts {
  scoredAttempts: number;
  correctAttempts: number;
  /** Distinct questions answered correctly (variant evidence). */
  distinctCorrectQuestions: number;
  /** Successive-relearning consolidation (slice4), when known. */
  consolidated?: boolean;
}

export const LADDER_ADVANCED_MIN_ATTEMPTS = 8;
export const LADDER_ADVANCED_MIN_ACCURACY = 0.85;
export const LADDER_ADVANCED_MIN_DISTINCT_CORRECT = 4;
export const LADDER_INTERMEDIATE_MIN_ATTEMPTS = 2;
export const LADDER_INTERMEDIATE_MIN_ACCURACY = 0.6;

/**
 * Fading level from evidence. Advanced (skip all scaffolding) needs
 * real proof — consolidation, or broad + accurate history — never a
 * lucky streak on two items. Many attempts with low accuracy stay
 * novice: that student needs the worked example most.
 */
export function deriveLadderMasteryLevel(facts: LadderMasteryFacts): LadderMasteryLevel {
  const attempts = Math.max(0, facts.scoredAttempts);
  const accuracy = attempts === 0 ? 0 : facts.correctAttempts / attempts;
  if (
    facts.consolidated === true ||
    (attempts >= LADDER_ADVANCED_MIN_ATTEMPTS &&
      accuracy >= LADDER_ADVANCED_MIN_ACCURACY &&
      facts.distinctCorrectQuestions >= LADDER_ADVANCED_MIN_DISTINCT_CORRECT)
  ) {
    return "advanced";
  }
  if (
    attempts >= LADDER_INTERMEDIATE_MIN_ATTEMPTS &&
    accuracy >= LADDER_INTERMEDIATE_MIN_ACCURACY &&
    facts.correctAttempts >= 2
  ) {
    return "intermediate";
  }
  return "novice";
}

/**
 * Mastery facts from slice4 attempt facts for one skill. Scoped to
 * `topicId` when given, else to the whole subject. Pretest attempts
 * are unscored (excluded); a correct answer only counts as evidence
 * when unassisted (hint level < 2) and not a likely guess — the
 * same evidence bar as successive-relearning consolidation.
 */
export function masteryFactsFromAttemptFacts(
  facts: readonly AttemptFact4[],
  skill: { subjectId: string; topicId?: string | null },
  options: { consolidated?: boolean } = {},
): LadderMasteryFacts {
  let scoredAttempts = 0;
  let correctAttempts = 0;
  const distinctCorrect = new Set<string>();
  for (const fact of facts) {
    if (!isScoredFact(fact)) continue;
    const inSkill = skill.topicId
      ? fact.topicId === skill.topicId
      : fact.subjectId === skill.subjectId;
    if (!inSkill) continue;
    scoredAttempts += 1;
    if (fact.isCorrect === true && fact.hintLevel < 2 && !isLikelyGuess(fact)) {
      correctAttempts += 1;
      distinctCorrect.add(fact.questionId);
    }
  }
  return {
    scoredAttempts,
    correctAttempts,
    distinctCorrectQuestions: distinctCorrect.size,
    ...(options.consolidated !== undefined ? { consolidated: options.consolidated } : {}),
  };
}

/* Step public views ---------------------------------------------------- */

export type LadderStepKind = "resolved-example" | "completion" | "independent";

/** Fully solved teaching step — answer + explanation shown on purpose. */
export interface ResolvedExampleView {
  prompt: string;
  options: string[];
  correctIndex: number;
  correctOption: string;
  /** Explanation split into worked steps, in order. */
  workedSteps: string[];
  explanation: string;
}

/**
 * Completion problem: the worked steps up to (not including) the
 * final one; the student completes the last step by choosing an
 * option. Structurally answer-free: no correctIndex, no explanation,
 * no hidden step text. Shown steps that would name the correct
 * option/letter are scrubbed out at derivation time.
 */
export interface CompletionView {
  prompt: string;
  options: string[];
  shownSteps: string[];
  /** How many final steps are hidden (always >= 1). */
  hiddenStepCount: number;
}

/** Independent question: prompt + options only, nothing else. */
export interface IndependentView {
  prompt: string;
  options: string[];
}

export type LadderStep =
  | {
      kind: "resolved-example";
      questionId: string;
      difficulty: Difficulty;
      publicView: ResolvedExampleView;
    }
  | { kind: "completion"; questionId: string; difficulty: Difficulty; publicView: CompletionView }
  | {
      kind: "independent";
      questionId: string;
      difficulty: Difficulty;
      publicView: IndependentView;
    };

export type LadderUnavailableReason =
  | "skipped-by-mastery"
  | "no-explanation"
  | "no-completion-derivable"
  | "insufficient-pool"
  | "no-eligible-questions";

export interface WorkedExampleLadderPlan {
  version: 1;
  skill: { subjectId: string | null; topicId: string | null };
  masteryLevel: LadderMasteryLevel;
  /** Ordered steps to present; each uses a distinct question. */
  steps: LadderStep[];
  /** Scaffolds not in `steps`, with the honest reason why. */
  unavailable: { kind: LadderStepKind; reason: LadderUnavailableReason }[];
}

/* Explanation steps + leak scrubbing ----------------------------------- */

const normalizeForLeakCheck = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Split an explanation into worked steps: line breaks first
 * (numbered/bulleted resolutions), then sentences. Deterministic;
 * abbreviations with periods may over-split, which only ever hides
 * more of the tail, never leaks the final step.
 */
export function splitExplanationSteps(explanation: string): string[] {
  const steps: string[] = [];
  for (const line of explanation.split(/\r?\n+/)) {
    const cleaned = line.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, "").trim();
    if (!cleaned) continue;
    for (const sentence of cleaned.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú0-9(])/u)) {
      const step = sentence.trim();
      if (step) steps.push(step);
    }
  }
  return steps;
}

const OPTION_LETTERS = "abcdefghij";

/**
 * True when a shown step would give the answer away: it names the
 * correct option's text, or points at its letter ("alternativa B",
 * "letra b", "(B)", "resposta: B"). Short options (e.g. "5") match
 * on word boundaries so intermediate values still scrub — leaking
 * the final numeric answer inside a "shown" step is exactly what
 * completion must not do.
 */
function stepLeaksAnswer(step: string, question: MultipleChoiceQuestion): boolean {
  if (question.payload.correctIndex === null) return false; // annulled: nothing to leak
  const normalizedStep = normalizeForLeakCheck(step);
  const correctOption = question.payload.options[question.payload.correctIndex] ?? "";
  const normalizedOption = normalizeForLeakCheck(correctOption).replace(/[.!?;:,]+$/u, "");
  if (normalizedOption.length >= 4 && normalizedStep.includes(normalizedOption)) return true;
  if (normalizedOption.length > 0 && normalizedOption.length < 4) {
    const escaped = normalizedOption.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(normalizedStep)) {
      return true;
    }
  }
  const letter = OPTION_LETTERS[question.payload.correctIndex];
  if (letter) {
    const letterPattern = new RegExp(
      `(?:alternativa|letra|opcao|resposta(?:\\s+correta)?)\\s*[:\\-]?\\s*\\(?${letter}\\)?(?![\\p{L}\\p{N}])|\\(${letter}\\)`,
      "u",
    );
    if (letterPattern.test(normalizedStep)) return true;
  }
  return false;
}

/**
 * Derive the resolved (fully worked) view. Null when the question
 * has no stored explanation — the ladder then skips this scaffold
 * instead of inventing a resolution.
 */
export function deriveResolvedExample(question: Question): ResolvedExampleView | null {
  if (question.type !== "multiple_choice" || question.payload.correctIndex === null) return null;
  const explanation = question.explanation?.trim();
  if (!explanation) return null;
  const correctOption = question.payload.options[question.payload.correctIndex];
  if (correctOption === undefined) return null;
  return {
    prompt: question.prompt,
    options: [...question.payload.options],
    correctIndex: question.payload.correctIndex,
    correctOption,
    workedSteps: splitExplanationSteps(explanation),
    explanation,
  };
}

/**
 * Derive the completion view: every worked step except the final
 * one(s), minus any step that leaks the answer. Null when there is
 * no explanation, when it is a single step (hiding it would leave
 * nothing to complete from), or when scrubbing leaves no usable
 * shown step. The hidden tail is never included in the result.
 */
export function deriveCompletionView(question: Question): CompletionView | null {
  if (question.type !== "multiple_choice") return null;
  const explanation = question.explanation?.trim();
  if (!explanation) return null;
  const steps = splitExplanationSteps(explanation);
  if (steps.length < 2) return null;
  const shownSteps = steps.slice(0, -1).filter((step) => !stepLeaksAnswer(step, question));
  if (shownSteps.length === 0) return null;
  if (!shownSteps.some((step) => step.trim().length >= 8)) return null;
  return {
    prompt: question.prompt,
    options: [...question.payload.options],
    shownSteps,
    hiddenStepCount: 1,
  };
}

export function deriveIndependentView(question: Question): IndependentView | null {
  if (question.type !== "multiple_choice") return null;
  return { prompt: question.prompt, options: [...question.payload.options] };
}

/**
 * Post-attempt grading + reveal for a completion/independent step.
 * This is the only sanctioned reveal path: call it after the
 * student answered, never to render the pre-attempt view.
 */
export function gradeLadderAttempt(
  question: Question,
  selectedIndex: number,
): {
  isCorrect: boolean;
  correctIndex: number;
  correctOption: string;
  explanation: string | null;
} | null {
  if (question.type !== "multiple_choice" || question.payload.correctIndex === null) return null;
  const correctOption = question.payload.options[question.payload.correctIndex];
  if (correctOption === undefined) return null;
  return {
    isCorrect: selectedIndex === question.payload.correctIndex,
    correctIndex: question.payload.correctIndex,
    correctOption,
    explanation: question.explanation,
  };
}

/* Ladder plan builder ---------------------------------------------------- */

export interface BuildWorkedExampleLadderInput {
  /** Candidate pool for the skill/topic (any question types). */
  questions: readonly Question[];
  mastery: LadderMasteryFacts;
  /** Restrict the pool to this skill; omit to trust the pool as-is. */
  skill?: { subjectId: string; topicId?: string | null };
  /** Already-attempted ids: deprioritized, never reused across steps. */
  attemptedQuestionIds?: ReadonlySet<string> | readonly string[];
}

const DIFFICULTY_RANK: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };

/**
 * Build the faded ladder for one skill. Deterministic: eligibility,
 * then role preference (scaffolds easy-first, independent at the
 * level's target difficulty), unseen before attempted, then
 * sortOrder, then id — input order never matters.
 *
 * Allocation reserves the independent question first (graduation
 * must always be reachable when any eligible question exists), then
 * fills scaffolds from what remains, each step a distinct question
 * (reusing the resolved question later would test memory of the
 * shown answer, not the skill). Thin pools degrade honestly:
 * novice with 2 usable questions gets resolved → independent;
 * with 1, independent only, scaffolds marked insufficient-pool.
 */
export function buildWorkedExampleLadder(
  input: BuildWorkedExampleLadderInput,
): WorkedExampleLadderPlan {
  const masteryLevel = deriveLadderMasteryLevel(input.mastery);
  const skill = {
    subjectId: input.skill?.subjectId ?? null,
    topicId: input.skill?.topicId ?? null,
  };
  const attempted = new Set(input.attemptedQuestionIds ?? []);
  const eligible = input.questions.filter(
    (question): question is MultipleChoiceQuestion =>
      question.type === "multiple_choice" &&
      question.deletedAt === null &&
      !question.qualityFlaggedAt &&
      (skill.subjectId === null || question.subjectId === skill.subjectId) &&
      (skill.topicId === null || question.topicId === skill.topicId),
  );

  const unavailable: WorkedExampleLadderPlan["unavailable"] = [];
  if (eligible.length === 0) {
    return {
      version: 1,
      skill,
      masteryLevel,
      steps: [],
      unavailable: [
        { kind: "resolved-example", reason: "no-eligible-questions" },
        { kind: "completion", reason: "no-eligible-questions" },
        { kind: "independent", reason: "no-eligible-questions" },
      ],
    };
  }

  const rankFor = (role: LadderStepKind) => (question: MultipleChoiceQuestion) => {
    const difficulty = DIFFICULTY_RANK[question.difficulty];
    // Scaffolds teach: easiest first. Independent targets the zone
    // just past the scaffold (advanced: medium/hard, not a gimme).
    const difficultyCost =
      role === "independent"
        ? masteryLevel === "advanced"
          ? Math.abs(difficulty - 1) + (difficulty === 0 ? 1 : 0)
          : Math.abs(difficulty - 1)
        : difficulty;
    return [
      attempted.has(question.id) ? 1 : 0,
      difficultyCost,
      question.sortOrder,
      question.id,
    ] as const;
  };
  const pick = (
    role: LadderStepKind,
    used: ReadonlySet<string>,
    usable: (question: MultipleChoiceQuestion) => boolean,
  ): MultipleChoiceQuestion | null => {
    const candidates = eligible.filter((q) => !used.has(q.id) && usable(q));
    candidates.sort((a, b) => {
      const rankA = rankFor(role)(a);
      const rankB = rankFor(role)(b);
      for (let i = 0; i < rankA.length; i++) {
        const diff =
          typeof rankA[i] === "number" && typeof rankB[i] === "number"
            ? (rankA[i] as number) - (rankB[i] as number)
            : String(rankA[i]).localeCompare(String(rankB[i]));
        if (diff !== 0) return diff;
      }
      return 0;
    });
    return candidates[0] ?? null;
  };

  const used = new Set<string>();
  const independentQuestion = pick("independent", used, () => true);
  // eligible.length > 0 guarantees a pick.
  used.add(independentQuestion!.id);

  let resolvedStep: LadderStep | null = null;
  let completionStep: LadderStep | null = null;

  const wantResolved = masteryLevel === "novice";
  const wantCompletion = masteryLevel !== "advanced";
  if (!wantResolved) unavailable.push({ kind: "resolved-example", reason: "skipped-by-mastery" });
  if (!wantCompletion) unavailable.push({ kind: "completion", reason: "skipped-by-mastery" });

  if (wantResolved) {
    const question = pick("resolved-example", used, (q) => deriveResolvedExample(q) !== null);
    if (question) {
      used.add(question.id);
      resolvedStep = {
        kind: "resolved-example",
        questionId: question.id,
        difficulty: question.difficulty,
        publicView: deriveResolvedExample(question)!,
      };
    } else {
      const anyLeft = eligible.some((q) => !used.has(q.id));
      unavailable.push({
        kind: "resolved-example",
        reason: anyLeft ? "no-explanation" : "insufficient-pool",
      });
    }
  }
  if (wantCompletion) {
    const question = pick("completion", used, (q) => deriveCompletionView(q) !== null);
    if (question) {
      used.add(question.id);
      completionStep = {
        kind: "completion",
        questionId: question.id,
        difficulty: question.difficulty,
        publicView: deriveCompletionView(question)!,
      };
    } else {
      const anyLeft = eligible.some((q) => !used.has(q.id));
      const anyExplained = eligible.some((q) => !used.has(q.id) && q.explanation?.trim());
      unavailable.push({
        kind: "completion",
        reason: !anyLeft
          ? "insufficient-pool"
          : anyExplained
            ? "no-completion-derivable"
            : "no-explanation",
      });
    }
  }

  const steps: LadderStep[] = [
    ...(resolvedStep ? [resolvedStep] : []),
    ...(completionStep ? [completionStep] : []),
    {
      kind: "independent",
      questionId: independentQuestion!.id,
      difficulty: independentQuestion!.difficulty,
      publicView: deriveIndependentView(independentQuestion!)!,
    },
  ];
  return { version: 1, skill, masteryLevel, steps, unavailable };
}

/* Progression state machine ---------------------------------------------- */

/**
 * Serialize-friendly plain state (JSON round-trips unchanged; no
 * Set/Map/Date). Persist it wherever the integrator keeps session
 * state; rebuild from a plan with `createLadderProgress`.
 */
export interface LadderProgressState {
  version: 1;
  stepKinds: LadderStepKind[];
  currentIndex: number;
  status: "in_progress" | "graduated";
  /** Attempts reported per step kind (resolved counts views). */
  attemptsByKind: Record<LadderStepKind, number>;
  failuresByKind: Record<LadderStepKind, number>;
  demotions: number;
  /**
   * True after repeated failure at the most-supported step: the
   * integrator should route to the lesson/remediation instead of
   * looping the ladder forever. Never a lock-out — the ladder
   * stays resumable.
   */
  supportRecommended: boolean;
}

export const LADDER_SUPPORT_FAILURE_THRESHOLD = 3;

export function createLadderProgress(
  plan: Pick<WorkedExampleLadderPlan, "steps"> | readonly LadderStepKind[],
): LadderProgressState {
  const stepKinds: LadderStepKind[] =
    "steps" in plan ? plan.steps.map((step) => step.kind) : [...plan];
  return {
    version: 1,
    stepKinds,
    currentIndex: 0,
    // An empty ladder cannot graduate: nothing was demonstrated.
    status: "in_progress",
    attemptsByKind: { "resolved-example": 0, completion: 0, independent: 0 },
    failuresByKind: { "resolved-example": 0, completion: 0, independent: 0 },
    demotions: 0,
    supportRecommended: false,
  };
}

export function currentLadderStepKind(state: LadderProgressState): LadderStepKind | null {
  if (state.status === "graduated") return null;
  return state.stepKinds[state.currentIndex] ?? null;
}

export type LadderOutcome =
  | { kind: "resolved-example"; viewed: true }
  | { kind: "completion" | "independent"; correct: boolean };

/**
 * Advance on success, demote/repeat on failure, graduate only on
 * independent success:
 * - resolved viewed → next step.
 * - completion correct → next; wrong → back to resolved when the
 *   ladder has one, else repeat completion.
 * - independent correct → graduated; wrong → back to completion
 *   when present, else resolved, else repeat independent.
 * A stale outcome (kind ≠ current step, e.g. a double-tap after
 * advancing) is ignored, returning an equal state. Pure: the input
 * state is never mutated.
 */
export function advanceLadderProgress(
  state: LadderProgressState,
  outcome: LadderOutcome,
): LadderProgressState {
  const current = currentLadderStepKind(state);
  if (current === null || outcome.kind !== current) {
    return {
      ...state,
      stepKinds: [...state.stepKinds],
      attemptsByKind: { ...state.attemptsByKind },
      failuresByKind: { ...state.failuresByKind },
    };
  }
  const next: LadderProgressState = {
    ...state,
    stepKinds: [...state.stepKinds],
    attemptsByKind: { ...state.attemptsByKind },
    failuresByKind: { ...state.failuresByKind },
  };
  next.attemptsByKind[current] += 1;

  const indexOfKind = (kind: LadderStepKind) => next.stepKinds.indexOf(kind);
  const demoteTo = (kind: LadderStepKind): boolean => {
    const index = indexOfKind(kind);
    if (index < 0 || index >= next.currentIndex) return false;
    next.currentIndex = index;
    next.demotions += 1;
    return true;
  };

  if (outcome.kind === "resolved-example") {
    next.currentIndex = Math.min(next.currentIndex + 1, next.stepKinds.length - 1);
    return next;
  }
  if (outcome.correct) {
    if (current === "independent") {
      next.status = "graduated";
      next.supportRecommended = false;
    } else {
      next.currentIndex = Math.min(next.currentIndex + 1, next.stepKinds.length - 1);
    }
    return next;
  }
  next.failuresByKind[current] += 1;
  if (current === "independent") {
    if (!demoteTo("completion")) demoteTo("resolved-example");
  } else if (current === "completion") {
    demoteTo("resolved-example");
  }
  const totalFailures =
    next.failuresByKind["resolved-example"] +
    next.failuresByKind.completion +
    next.failuresByKind.independent;
  if (totalFailures >= LADDER_SUPPORT_FAILURE_THRESHOLD) next.supportRecommended = true;
  return next;
}
