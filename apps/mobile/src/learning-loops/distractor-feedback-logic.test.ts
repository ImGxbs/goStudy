import { describe, expect, it } from "vitest";

import { QUESTION_FIELD_DEFAULTS, type Question } from "@study-platform/core";

import {
  assertNoAnswerLeak,
  beginRepairRetry,
  buildDistractorFeedback,
  buildDistractorFeedbackPrompt,
  buildRepairReveal,
  classifyDistractorTrap,
  createRepairSession,
  disabledRepairChoices,
  firstWrongChoice,
  DISTRACTOR_FEEDBACK_I18N_KEYS,
  findAnswerLeaks,
  giveUpRepair,
  isRepairChoiceDisabled,
  REPAIR_PARTIAL_CREDIT,
  repairPhaseMessage,
  submitRepairChoice,
  type RepairChoice,
  type RepairQuestion,
} from "./distractor-feedback-logic";

const base = {
  id: "q1",
  createdAt: "2026-12-23T00:00:00.000Z",
  updatedAt: "2026-12-23T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device-1",
  profileId: "profile-1",
  subjectId: "fis",
  topicId: null,
  difficulty: "medium" as const,
  source: "imported" as const,
  aiProvider: null,
  aiModel: null,
  sortOrder: 0,
  ...QUESTION_FIELD_DEFAULTS,
};

function mc(
  prompt: string,
  options: string[],
  correctIndex: number,
  explanation: string | null = "Explicação do gabarito secreto.",
): RepairQuestion {
  return {
    ...base,
    type: "multiple_choice",
    prompt,
    explanation,
    payload: { options, correctIndex },
  };
}

function tf(prompt: string, correct: boolean, explanation: string | null = null): RepairQuestion {
  return { ...base, type: "true_false", prompt, explanation, payload: { correct } };
}

const pick = (selectedIndex: number): RepairChoice => ({
  type: "multiple_choice",
  selectedIndex,
});

/* Trap classification -------------------------------------------------- */

describe("classifyDistractorTrap", () => {
  it("detects a sign error without exposing the correct value", () => {
    const q = mc("Qual é o resultado de 3 - 8?", ["5", "-5", "11", "-11"], 1);
    const trap = classifyDistractorTrap(q, pick(0));
    expect(trap.type).toBe("sign_error");
    expect(trap.confidence).toBe("high");
    expect(trap.evidence).toEqual({});
  });

  it("detects a unit mismatch and only echoes the chosen unit", () => {
    const q = mc("Qual é a velocidade?", ["36 km/h", "36 m/s", "10 km/h", "10 m/s"], 3);
    // Chosen 10 km/h vs correct 10 m/s: same number, wrong unit.
    const trap = classifyDistractorTrap(q, pick(2));
    expect(trap.type).toBe("unit_mismatch");
    expect(trap.evidence).toEqual({ unit: "km/h" });
  });

  it("detects a magnitude (power-of-ten) error", () => {
    const q = mc("Quantos metros há em 2,5 km?", ["25 m", "250 m", "2500 m", "25000 m"], 2);
    expect(classifyDistractorTrap(q, pick(1)).type).toBe("magnitude_error");
    expect(classifyDistractorTrap(q, pick(3)).type).toBe("magnitude_error");
  });

  it("detects absolute terms in pt-BR and en-US", () => {
    const q = mc(
      "Sobre a fotossíntese, é correto afirmar:",
      [
        "Ela sempre ocorre em qualquer célula vegetal",
        "Ela ocorre nos cloroplastos",
        "Ela consome glicose",
        "Ela libera gás carbônico",
      ],
      1,
    );
    const trap = classifyDistractorTrap(q, pick(0));
    expect(trap.type).toBe("absolute_term");
    expect(trap.evidence.term).toBe("sempre");

    const en = mc(
      "Which statement is true?",
      [
        "Water never expands when heated",
        "Water expands when heated",
        "Water is a metal",
        "Water has no mass",
      ],
      1,
    );
    expect(classifyDistractorTrap(en, pick(0)).type).toBe("absolute_term");
  });

  it("does not flag an absolute term the correct option also uses", () => {
    const q = mc(
      "Assinale:",
      ["Sempre chove no verão", "Sempre há exceções ao padrão", "Nunca chove", "Chove só de noite"],
      1,
    );
    expect(classifyDistractorTrap(q, pick(0)).type).not.toBe("absolute_term");
  });

  it("detects a missed negation in the command", () => {
    const q = mc(
      "Assinale a alternativa incorreta sobre mitose:",
      [
        "Gera duas células-filhas",
        "Mantém o número de cromossomos",
        "Ocorre em células somáticas",
        "Reduz o número de cromossomos à metade",
      ],
      3,
    );
    const trap = classifyDistractorTrap(q, pick(0));
    expect(trap.type).toBe("negation_missed");
    expect(trap.evidence.term).toBe("incorreta");
  });

  it("detects partial truth via overlap, with no quoted evidence", () => {
    const q = mc(
      "O que a mitocôndria produz?",
      [
        "Energia na forma de ATP para a célula inteira",
        "Energia na forma de ATP para a célula",
        "Proteínas para o núcleo",
        "Lipídios para a membrana",
      ],
      1,
    );
    const trap = classifyDistractorTrap(q, pick(0));
    expect(trap.type).toBe("partial_truth");
    expect(trap.evidence).toEqual({});
  });

  it("detects keyword echo of a distinctive prompt word", () => {
    const q = mc(
      "Na fotossíntese, qual gás é liberado?",
      [
        "Fotossíntese consome oxigênio sempre", // absolute wins over echo
        "Gás carbônico",
        "Oxigênio",
        "Fotossíntese libera nitrogênio",
      ],
      2,
    );
    const trap = classifyDistractorTrap(q, pick(3));
    expect(trap.type).toBe("keyword_echo");
    expect(trap.evidence.keyword).toBe("fotossintese");
  });

  it("falls back to honest generic for conceptual distractors", () => {
    const q = mc("Qual é a capital da França?", ["Londres", "Paris", "Roma", "Berlim"], 1);
    const trap = classifyDistractorTrap(q, pick(0));
    expect(trap).toEqual({ type: "generic", confidence: "low", evidence: {} });
  });

  it("classifies true/false from the statement wording only", () => {
    const q = tf("Todos os metais são atraídos por ímãs.", false);
    const trap = classifyDistractorTrap(q, { type: "true_false", value: true });
    expect(trap.type).toBe("absolute_term");
    expect(trap.evidence.term).toBe("todos");

    const plain = tf("A água ferve a 100 °C ao nível do mar.", true);
    expect(classifyDistractorTrap(plain, { type: "true_false", value: false }).type).toBe(
      "generic",
    );
  });
});

/* Feedback builder ----------------------------------------------------- */

describe("buildDistractorFeedback", () => {
  const q = mc("Qual é o resultado de 3 - 8?", ["5", "-5", "11", "-11"], 1);

  it("returns keys + params, never hardcoded copy or the gabarito", () => {
    const feedback = buildDistractorFeedback(q, pick(0));
    expect(feedback).not.toBeNull();
    expect(feedback?.chosen).toEqual({ selectedIndex: 0, letter: "A" });
    expect(feedback?.messages.map((m) => m.key)).toEqual([
      "learningLoops.distractorFeedback.headline",
      "learningLoops.distractorFeedback.trap.sign_error",
      "learningLoops.distractorFeedback.hint.sign_error",
    ]);
    expect(feedback?.messages[0]?.params).toEqual({ letter: "A" });
    const serialized = JSON.stringify(feedback);
    expect(serialized).not.toContain("correctIndex");
    expect(serialized).not.toContain("Explicação do gabarito secreto");
  });

  it("returns null for a correct choice and for non-MC/TF questions", () => {
    expect(buildDistractorFeedback(q, pick(1))).toBeNull();
    const essay: Question = {
      ...base,
      type: "essay",
      prompt: "Disserte.",
      explanation: null,
      payload: { expectedAnswer: "Resposta esperada secreta.", rubric: null },
    };
    expect(buildDistractorFeedback(essay, pick(0))).toBeNull();
  });

  it("throws on out-of-range or mismatched choices", () => {
    expect(() => buildDistractorFeedback(q, pick(9))).toThrow(/out of range/);
    expect(() => buildDistractorFeedback(q, { type: "true_false", value: true })).toThrow(
      /does not match/,
    );
  });

  it("handles true/false without stating the correct verdict", () => {
    const question = tf("Todos os metais são atraídos por ímãs.", false);
    const feedback = buildDistractorFeedback(question, { type: "true_false", value: true });
    expect(feedback?.chosen).toEqual({ value: true });
    expect(feedback?.messages[0]?.key).toBe("learningLoops.distractorFeedback.headlineTrueFalse");
    expect(feedback?.messages[0]?.params).toEqual({});
    expect(findAnswerLeaks(feedback, question)).toEqual([]);
  });
});

/* Leak guard ----------------------------------------------------------- */

describe("leak guard", () => {
  const fixtures: { question: RepairQuestion; wrong: RepairChoice }[] = [
    { question: mc("3 - 8 = ?", ["5", "-5", "11", "-11"], 1), wrong: pick(0) },
    {
      question: mc("Velocidade?", ["36 km/h", "36 m/s", "10 km/h", "10 m/s"], 3),
      wrong: pick(2),
    },
    {
      question: mc("Capital da França?", ["Londres", "Paris", "Roma", "Berlim"], 1),
      wrong: pick(2),
    },
    {
      question: mc(
        "Assinale a incorreta:",
        [
          "Mitose gera duas células-filhas idênticas",
          "Mitose reduz cromossomos",
          "Meiose gera gametas",
          "Meiose tem duas divisões",
        ],
        1,
      ),
      wrong: pick(0),
    },
    {
      question: tf("Todos os metais são magnéticos.", false),
      wrong: { type: "true_false", value: true },
    },
    {
      question: tf("A Terra gira em torno do Sol.", true),
      wrong: { type: "true_false", value: false },
    },
  ];

  it("no feedback fixture leaks across trap types", () => {
    for (const { question, wrong } of fixtures) {
      const feedback = buildDistractorFeedback(question, wrong);
      expect(feedback).not.toBeNull();
      expect(findAnswerLeaks(feedback, question)).toEqual([]);
      expect(() => assertNoAnswerLeak(feedback, question)).not.toThrow();
    }
  });

  it("catches forbidden keys, quoted correct text, and correct letter", () => {
    const q = mc("Capital da França?", ["Londres", "Paris", "Roma", "Berlim"], 1);
    expect(findAnswerLeaks({ correctIndex: 1 }, q).length).toBeGreaterThan(0);
    expect(findAnswerLeaks({ explanation: "porque sim" }, q).length).toBeGreaterThan(0);
    expect(
      findAnswerLeaks({ messages: [{ params: { hint: "pense em Paris" } }] }, q).length,
    ).toBeGreaterThan(0);
    expect(findAnswerLeaks({ params: { letter: "B" } }, q).length).toBeGreaterThan(0);
    expect(() => assertNoAnswerLeak({ correctIndex: 1 }, q)).toThrow(/Answer leak/);
  });

  it("exempts the student's own chosen pick", () => {
    const q = mc("Capital da França?", ["Londres", "Paris", "Roma", "Berlim"], 1);
    expect(findAnswerLeaks({ chosen: { selectedIndex: 0, letter: "A" } }, q)).toEqual([]);
  });
});

/* Repair-retry state machine ------------------------------------------- */

describe("repair-retry state machine", () => {
  const q = mc("Qual é o resultado de 3 - 8?", ["5", "-5", "11", "-11"], 1);

  it("firstWrongChoice exposes the error to record before a repaired correct", () => {
    // Spaced return depends on this: recording only the hinted
    // correct would erase the error from attempt history.
    expect(firstWrongChoice(createRepairSession(q))).toBeNull();
    expect(firstWrongChoice(submitRepairChoice(createRepairSession(q), q, pick(1)))).toBeNull();
    let session = submitRepairChoice(createRepairSession(q), q, pick(0));
    expect(firstWrongChoice(session)).toEqual(pick(0));
    session = submitRepairChoice(beginRepairRetry(session), q, pick(1));
    expect(session.outcome).toBe("repaired");
    expect(firstWrongChoice(session)).toEqual(pick(0));
  });

  it("correct first try ends done with full credit and no feedback", () => {
    const session = submitRepairChoice(createRepairSession(q), q, pick(1));
    expect(session.phase).toBe("done_correct");
    expect(session.outcome).toBe("correct_first");
    expect(session.scoreSignal).toBe(1);
    expect(session.feedback).toBeNull();
    expect(session.attempts).toHaveLength(1);
    expect(repairPhaseMessage(session)?.key).toBe("learningLoops.repairRetry.correctFirst");
  });

  it("wrong → feedback → retry correct counts as repaired (partial credit)", () => {
    let session = submitRepairChoice(createRepairSession(q), q, pick(0));
    expect(session.phase).toBe("repair_feedback");
    expect(session.feedback?.trap.type).toBe("sign_error");
    expect(session.scoreSignal).toBeNull();
    expect(disabledRepairChoices(session)).toEqual([pick(0)]);
    expect(isRepairChoiceDisabled(session, pick(0))).toBe(true);
    expect(isRepairChoiceDisabled(session, pick(1))).toBe(false);
    expect(repairPhaseMessage(session)?.key).toBe("learningLoops.repairRetry.offer");

    session = beginRepairRetry(session);
    expect(session.phase).toBe("repair_attempt");
    expect(disabledRepairChoices(session)).toEqual([pick(0)]);

    session = submitRepairChoice(session, q, pick(1));
    expect(session.phase).toBe("done_repaired");
    expect(session.outcome).toBe("repaired");
    expect(session.scoreSignal).toBe(REPAIR_PARTIAL_CREDIT);
    expect(session.attempts).toEqual([
      { choice: pick(0), correct: false },
      { choice: pick(1), correct: true },
    ]);
    expect(session.retryWasForcedChoice).toBe(false);
    expect(disabledRepairChoices(session)).toEqual([]);
  });

  it("second wrong reveals; no third attempt is possible", () => {
    let session = submitRepairChoice(createRepairSession(q), q, pick(0));
    session = beginRepairRetry(session);
    session = submitRepairChoice(session, q, pick(2));
    expect(session.phase).toBe("done_revealed");
    expect(session.outcome).toBe("revealed");
    expect(session.scoreSignal).toBe(0);
    expect(session.attempts).toHaveLength(2);
    expect(() => submitRepairChoice(session, q, pick(1))).toThrow(/Cannot submit/);
    expect(() => beginRepairRetry(session)).toThrow(/Cannot begin/);
  });

  it("the disabled wrong option cannot be resubmitted on retry", () => {
    let session = submitRepairChoice(createRepairSession(q), q, pick(0));
    session = beginRepairRetry(session);
    expect(() => submitRepairChoice(session, q, pick(0))).toThrow(/disabled/);
  });

  it("cannot submit during feedback, and giving up reveals", () => {
    const session = submitRepairChoice(createRepairSession(q), q, pick(2));
    expect(() => submitRepairChoice(session, q, pick(1))).toThrow(/Cannot submit/);
    const givenUp = giveUpRepair(session);
    expect(givenUp.phase).toBe("done_revealed");
    expect(givenUp.attempts).toHaveLength(1);
    expect(() => giveUpRepair(createRepairSession(q))).toThrow(/Cannot give up/);
  });

  it("true/false retry is flagged as a forced choice", () => {
    const question = tf("Todos os metais são magnéticos.", false);
    let session = submitRepairChoice(createRepairSession(question), question, {
      type: "true_false",
      value: true,
    });
    expect(session.phase).toBe("repair_feedback");
    expect(session.retryWasForcedChoice).toBe(true);
    expect(disabledRepairChoices(session)).toEqual([{ type: "true_false", value: true }]);
    session = beginRepairRetry(session);
    session = submitRepairChoice(session, question, { type: "true_false", value: false });
    expect(session.outcome).toBe("repaired");
    expect(session.scoreSignal).toBe(REPAIR_PARTIAL_CREDIT);
  });

  it("rejects a session used with a different question", () => {
    const other = mc("Outra?", ["a", "b"], 0);
    other.id = "q2";
    expect(() => submitRepairChoice(createRepairSession(q), other, pick(0))).toThrow(
      /does not belong/,
    );
  });
});

/* Reveal --------------------------------------------------------------- */

describe("buildRepairReveal", () => {
  const q = mc("Qual é o resultado de 3 - 8?", ["5", "-5", "11", "-11"], 1);

  it("throws while feedback/retry is pending (no early reveal)", () => {
    const feedbackPhase = submitRepairChoice(createRepairSession(q), q, pick(0));
    expect(() => buildRepairReveal(feedbackPhase, q)).toThrow(/before the repair session/);
    const retryPhase = beginRepairRetry(feedbackPhase);
    expect(() => buildRepairReveal(retryPhase, q)).toThrow(/before the repair session/);
    expect(() => buildRepairReveal(createRepairSession(q), q)).toThrow(/before the repair session/);
  });

  it("exposes gabarito + explanation only after the session ends", () => {
    let session = submitRepairChoice(createRepairSession(q), q, pick(0));
    session = beginRepairRetry(session);
    session = submitRepairChoice(session, q, pick(2));
    const reveal = buildRepairReveal(session, q);
    expect(reveal.correctIndex).toBe(1);
    expect(reveal.correctLetter).toBe("B");
    expect(reveal.correctText).toBe("-5");
    expect(reveal.explanation).toBe("Explicação do gabarito secreto.");
    expect(reveal.missingExplanationMessage).toBeNull();
    expect(reveal.attempts).toBe(2);
    expect(reveal.scoreSignal).toBe(0);
  });

  it("missing explanation yields a localizable fallback, not a crash", () => {
    const noExplanation = mc("Capital da França?", ["Londres", "Paris"], 1, null);
    let session = submitRepairChoice(createRepairSession(noExplanation), noExplanation, pick(0));
    session = giveUpRepair(session);
    const reveal = buildRepairReveal(session, noExplanation);
    expect(reveal.explanation).toBeNull();
    expect(reveal.missingExplanationMessage?.key).toBe("learningLoops.repairRetry.noExplanation");
    expect(reveal.correctText).toBe("Paris");
  });

  it("true/false reveal carries the verdict, not an index", () => {
    const question = tf("A Terra gira em torno do Sol.", true, "Heliocentrismo.");
    const session = submitRepairChoice(createRepairSession(question), question, {
      type: "true_false",
      value: false,
    });
    const reveal = buildRepairReveal(giveUpRepair(session), question);
    expect(reveal.correctValue).toBe(true);
    expect(reveal.correctIndex).toBeNull();
    expect(reveal.explanation).toBe("Heliocentrismo.");
  });
});

/* Optional AI prompt + i18n keys --------------------------------------- */

describe("buildDistractorFeedbackPrompt", () => {
  it("is structurally gabarito-free: no index, no explanation, no labeling", () => {
    const q = mc("Qual é o resultado de 3 - 8?", ["5", "-5", "11", "-11"], 1);
    const prompt = buildDistractorFeedbackPrompt(q, pick(0), "pt-BR");
    expect(prompt).toContain("Student chose: option A (incorrect)");
    expect(prompt).toContain("sign_error");
    expect(prompt).not.toContain("correctIndex");
    expect(prompt).not.toContain("Explicação do gabarito secreto");
    expect(prompt).not.toMatch(/correct (answer|option) is/i);
    expect(() => buildDistractorFeedbackPrompt(q, pick(1), "en-US")).toThrow(/wrong choice/);
  });
});

describe("DISTRACTOR_FEEDBACK_I18N_KEYS", () => {
  it("covers every key the builders can emit", () => {
    const emitted = new Set<string>();
    const samples: { question: RepairQuestion; wrong: RepairChoice }[] = [
      { question: mc("3 - 8?", ["5", "-5"], 1), wrong: pick(0) },
      { question: tf("Todos sempre.", false), wrong: { type: "true_false", value: true } },
    ];
    for (const { question, wrong } of samples) {
      buildDistractorFeedback(question, wrong)?.messages.forEach((m) => emitted.add(m.key));
    }
    for (const key of emitted) expect(DISTRACTOR_FEEDBACK_I18N_KEYS).toContain(key);
    expect(new Set(DISTRACTOR_FEEDBACK_I18N_KEYS).size).toBe(DISTRACTOR_FEEDBACK_I18N_KEYS.length);
    // 2 headlines + 12 trap + 12 hint + 6 repairRetry
    expect(DISTRACTOR_FEEDBACK_I18N_KEYS).toHaveLength(32);
  });
});
