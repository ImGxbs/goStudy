/** Revisão rápida A package assembly: caps, recent errors in the
 * mix, official/unseen first, AI capped, interleave, empty and
 * first-time classification. */
import { beforeEach, describe, expect, it } from "vitest";

import type { Attempt, Flashcard, Question } from "@study-platform/core";
import { QUESTION_FIELD_DEFAULTS } from "@study-platform/core";

import {
  buildQuickReviewPackage,
  quickReviewScreenKind,
  QUICK_REVIEW_MAX_CARDS,
  QUICK_REVIEW_MAX_QUESTIONS,
  type QuickReviewInput,
} from "./quick-review-logic";

const NOW = Date.parse("2026-12-29T12:00:00.000Z");
const base = {
  profileId: "p1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "test",
};

function card(id: string, patch: Partial<Flashcard> = {}): Flashcard {
  return {
    ...base,
    id,
    subjectId: "s-math",
    topicId: "t-funcoes",
    front: `Frente ${id}`,
    back: `Verso ${id}`,
    source: "manual",
    aiProvider: null,
    aiModel: null,
    state: "review",
    dueAt: "2026-12-28T12:00:00.000Z",
    intervalDays: 3,
    easeFactor: 2.5,
    repetitions: 2,
    lapses: 0,
    lastReviewedAt: "2026-12-25T12:00:00.000Z",
    stability: null,
    difficultyState: null,
    ...patch,
  } as Flashcard;
}

// Genuinely distinct stems: the pool dedup is similarity-based, so
// near-identical fixture prompts would collapse into one question.
const STEMS = [
  "Uma função afim passa pelos pontos A e B do plano cartesiano. Qual é o coeficiente angular dessa reta?",
  "O gráfico de uma parábola tem vértice no ponto mais baixo da curva. Como se chama esse ponto extremo?",
  "Uma loja vende camisetas com desconto progressivo por quantidade comprada. Qual expressão modela o preço final?",
  "A altura de uma bola lançada para cima varia com o tempo segundo uma lei quadrática. Em que instante ela atinge o topo?",
  "Um reservatório enche a uma taxa constante de litros por minuto. Depois de quanto tempo ele estará cheio?",
  "A função exponencial descreve o crescimento de uma colônia de bactérias. Qual é a taxa de crescimento horário?",
  "Um táxi cobra bandeirada fixa mais um valor por quilômetro rodado. Quanto custa uma corrida de doze quilômetros?",
  "O domínio de uma função racional exclui valores que anulam o denominador. Qual valor deve ser excluído aqui?",
  "Uma sequência numérica cresce sempre somando o mesmo valor ao termo anterior. Qual é o décimo termo dessa progressão?",
  "O lucro de uma empresa depende da quantidade de unidades vendidas no mês. Para qual quantidade o lucro é máximo?",
  "Uma função logarítmica é a inversa de qual outra função elementar estudada no ensino médio brasileiro?",
  "A temperatura de um forno sobe de forma linear durante o aquecimento inicial. Qual será a temperatura após vinte minutos?",
  "Um plano de telefonia cobra mensalidade fixa e franquia de dados móveis. A partir de qual consumo o outro plano compensa?",
  "A área de um retângulo de perímetro fixo varia com a medida da base. Qual base produz a maior área possível?",
  "Uma torneira despeja água em um tanque cilíndrico inicialmente vazio. Como varia o nível da água com o tempo?",
  "O gráfico de uma função modular forma um V sobre o eixo horizontal. Em qual ponto fica o vértice desse V?",
  "Uma dívida cresce com juros compostos mensais sobre o saldo devedor. Qual é o montante após um ano de atraso?",
  "A posição de um ciclista em uma estrada reta é dada por uma função do tempo. Qual é a velocidade média no trecho?",
  "Um feixe de luz atravessa uma lente e forma imagem invertida na parede. Onde a imagem fica nítida para o observador?",
  "A receita de uma padaria depende do preço do pão francês vendido pela manhã. Qual preço maximiza a receita diária?",
  "Uma função trigonométrica repete seus valores em intervalos regulares do domínio. Como se chama esse intervalo de repetição?",
  "O custo de produção de uma fábrica tem parcela fixa e parcela variável. Qual é o custo para produzir cem peças?",
  "Uma escada apoiada na parede forma um triângulo retângulo com o chão. Qual é a altura alcançada pela escada?",
  "A população de uma cidade cresce a uma porcentagem fixa ao ano. Em quantos anos ela dobrará de tamanho?",
];
const OPTION_WORDS = [
  "rio",
  "montanha",
  "janela",
  "caderno",
  "bicicleta",
  "laranja",
  "ponte",
  "violão",
  "nuvem",
  "estrada",
  "jardim",
  "relógio",
  "barco",
  "floresta",
  "espelho",
  "trem",
  "praia",
  "livro",
  "cadeira",
  "vento",
  "pedra",
  "lua",
  "sol",
  "maré",
  "campo",
  "cidade",
  "ponteiro",
  "chave",
  "porta",
  "telhado",
  "riozinho",
  "vale",
];
let stemCursor = 0;

function question(id: string, patch: Partial<Question> = {}): Question {
  // Known official provider so the reconciled tier really is official.
  const prompt = STEMS[stemCursor % STEMS.length] as string;
  const optionSeed = stemCursor;
  stemCursor += 1;
  return {
    ...base,
    ...QUESTION_FIELD_DEFAULTS,
    id,
    subjectId: "s-math",
    topicId: "t-funcoes",
    type: "multiple_choice",
    prompt,
    explanation: null,
    difficulty: "easy",
    source: "imported",
    aiProvider: "expanded-bank",
    aiModel: null,
    sortOrder: 0,
    payload: {
      options: [0, 1, 2, 3].map(
        (offset) =>
          `${OPTION_WORDS[(optionSeed * 4 + offset) % OPTION_WORDS.length]} ${OPTION_WORDS[(optionSeed + offset * 7) % OPTION_WORDS.length]}`,
      ),
      correctIndex: 1,
    },
    provenanceTier: "official",
    ...patch,
  } as Question;
}

function attempt(questionId: string, isCorrect: boolean, answeredAt: string): Attempt {
  return {
    ...base,
    id: `a-${questionId}-${answeredAt}`,
    questionId,
    examId: null,
    answer: { type: "multiple_choice", selectedIndex: 0 },
    isCorrect,
    score: isCorrect ? 1 : 0,
    answeredAt,
    durationMs: 1000,
    confidence: null,
    context: "practice",
    hintLevel: 0,
  } as Attempt;
}

function input(patch: Partial<QuickReviewInput> = {}): QuickReviewInput {
  return {
    subjectId: "s-math",
    moduleTopicIds: new Set(["t-funcoes", "t-funcoes-sub"]),
    flashcards: [],
    questions: [],
    attempts: [],
    nowMs: NOW,
    seed: "test-seed",
    ...patch,
  };
}

const questionIds = (pkg: ReturnType<typeof buildQuickReviewPackage>) =>
  pkg.items.flatMap((item) => (item.kind === "question" ? [item.question.id] : []));

describe("buildQuickReviewPackage (Sessão relâmpago)", () => {
  beforeEach(() => {
    stemCursor = 0;
  });
  it("caps at 5 due cards + 5 questions, interleaved, ~6 min", () => {
    const pkg = buildQuickReviewPackage(
      input({
        flashcards: Array.from({ length: 12 }, (_, i) =>
          card(`c${i}`, { dueAt: `2026-12-${String(10 + i).padStart(2, "0")}T12:00:00.000Z` }),
        ),
        questions: Array.from({ length: 9 }, (_, i) => question(`q${i}`)),
      }),
    );
    expect(pkg.cardCount).toBe(QUICK_REVIEW_MAX_CARDS);
    expect(pkg.questionCount).toBe(QUICK_REVIEW_MAX_QUESTIONS);
    expect(pkg.dueCardTotal).toBe(12);
    expect(pkg.cardTotal).toBe(12);
    expect(pkg.estimatedMinutes).toBe(6);
    expect(pkg.items.map((item) => item.kind)).toEqual([
      "card",
      "question",
      "card",
      "question",
      "card",
      "question",
      "card",
      "question",
      "card",
      "question",
    ]);
    // Oldest due first.
    expect(pkg.items[0]).toMatchObject({ kind: "card", card: { id: "c0" } });
  });

  it("only due cards from the module enter; other modules/subjects stay out", () => {
    const pkg = buildQuickReviewPackage(
      input({
        flashcards: [
          card("due"),
          card("future", { dueAt: "2027-01-05T12:00:00.000Z" }),
          card("other-module", { topicId: "t-geometria" }),
          card("other-subject", { subjectId: "s-pt" }),
          card("subtopic", { topicId: "t-funcoes-sub" }),
        ],
        questions: [
          question("q-module"),
          question("q-other", { topicId: "t-geometria" }),
          question("q-subject-level", { topicId: null }),
        ],
      }),
    );
    expect(pkg.cardCount).toBe(2);
    expect(pkg.dueCardTotal).toBe(2);
    expect(pkg.cardTotal).toBe(3);
    expect(questionIds(pkg)).toEqual(["q-module"]);
  });

  it("recent errors lead the question slots, capped at 2 of 5", () => {
    const questions = Array.from({ length: 8 }, (_, i) => question(`q${i}`));
    const pkg = buildQuickReviewPackage(
      input({
        questions,
        attempts: [
          attempt("q5", false, "2026-12-28T10:00:00.000Z"),
          attempt("q6", false, "2026-12-27T10:00:00.000Z"),
          attempt("q7", false, "2026-12-26T10:00:00.000Z"),
          // Corrected since: last attempt right, not an error anymore.
          attempt("q4", false, "2026-12-20T10:00:00.000Z"),
          attempt("q4", true, "2026-12-28T11:00:00.000Z"),
          // Too old to be "recent".
          attempt("q3", false, "2026-11-01T10:00:00.000Z"),
        ],
        lastSeenAtById: new Map([
          ["q3", Date.parse("2026-11-01T10:00:00.000Z")],
          ["q4", Date.parse("2026-12-28T11:00:00.000Z")],
          ["q5", Date.parse("2026-12-28T10:00:00.000Z")],
          ["q6", Date.parse("2026-12-27T10:00:00.000Z")],
          ["q7", Date.parse("2026-12-26T10:00:00.000Z")],
        ]),
      }),
    );
    expect(pkg.recentErrorTotal).toBe(3);
    expect(pkg.errorQuestionCount).toBe(2);
    expect(questionIds(pkg).slice(0, 2)).toEqual(["q5", "q6"]);
    expect(pkg.questionCount).toBe(5);
  });

  it("official unseen first; unofficial and AI only after, AI capped at 1", () => {
    const pkg = buildQuickReviewPackage(
      input({
        questions: [
          question("ai-1", { provenanceTier: "ai", source: "ai", aiProvider: "x" }),
          question("ai-2", { provenanceTier: "ai", source: "ai", aiProvider: "x" }),
          question("unofficial-1", {
            provenanceTier: "unofficial",
            sourceName: "Banco X",
          }),
          question("official-seen"),
          question("official-fresh-1"),
          question("official-fresh-2"),
        ],
        lastSeenAtById: new Map([["official-seen", NOW - 86_400_000]]),
      }),
    );
    const ids = questionIds(pkg);
    expect(ids.slice(0, 2).sort()).toEqual(["official-fresh-1", "official-fresh-2"]);
    expect(ids).toContain("unofficial-1");
    expect(ids.filter((id) => id.startsWith("ai-"))).toHaveLength(1);
    // Seen official refills before AI pads the package.
    expect(ids.indexOf("official-seen")).toBeLessThan(ids.findIndex((id) => id.startsWith("ai-")));
  });

  it("shown-but-unanswered counts as seen (exposure history)", () => {
    const pkg = buildQuickReviewPackage(
      input({
        questions: [question("shown"), question("fresh-1"), question("fresh-2")],
        lastSeenAtById: new Map([["shown", NOW - 3_600_000]]),
      }),
    );
    expect(questionIds(pkg).at(-1)).toBe("shown");
  });

  it("duplicates filtered, official copy wins; flagged/annulled never draw", () => {
    const stem = "Questão duplicada: quanto é 2 + 2 neste contexto de funções?";
    const payload = { options: ["três", "quatro", "cinco", "seis"], correctIndex: 1 };
    const pkg = buildQuickReviewPackage(
      input({
        questions: [
          question("unofficial-copy", {
            prompt: stem,
            payload,
            provenanceTier: "unofficial",
            sourceName: "Banco X",
          } as Partial<Question>),
          question("official-copy", { prompt: stem, payload } as Partial<Question>),
          question("flagged", { qualityFlaggedAt: "2026-12-28T00:00:00.000Z" }),
          question("annulled", {
            payload: { options: ["3", "4"], correctIndex: null },
          } as Partial<Question>),
        ],
      }),
    );
    expect(questionIds(pkg)).toEqual(["official-copy"]);
  });

  it("empty package is honest zeros; cards-only and questions-only both work", () => {
    const empty = buildQuickReviewPackage(input());
    expect(empty.items).toEqual([]);
    expect(empty.estimatedMinutes).toBe(0);

    const cardsOnly = buildQuickReviewPackage(input({ flashcards: [card("c1"), card("c2")] }));
    expect(cardsOnly.items.map((item) => item.kind)).toEqual(["card", "card"]);
    expect(cardsOnly.estimatedMinutes).toBe(1);

    const questionsOnly = buildQuickReviewPackage(
      input({ questions: [question("q1"), question("q2"), question("q3")] }),
    );
    expect(questionsOnly.questionCount).toBe(3);
    expect(questionsOnly.cardCount).toBe(0);
  });

  it("no module yet: whole-subject scope", () => {
    const pkg = buildQuickReviewPackage(
      input({
        moduleTopicIds: null,
        flashcards: [card("c1", { topicId: null }), card("c2", { topicId: "t-outro" })],
        questions: [question("q1", { topicId: null })],
      }),
    );
    expect(pkg.cardCount).toBe(2);
    expect(questionIds(pkg)).toEqual(["q1"]);
  });
});

describe("quickReviewScreenKind", () => {
  it("ready / firstTime / inDay / preparing", () => {
    expect(
      quickReviewScreenKind({
        packageItemCount: 3,
        moduleLessonCount: 7,
        hasModuleActivity: false,
      }),
    ).toBe("ready");
    expect(
      quickReviewScreenKind({
        packageItemCount: 0,
        moduleLessonCount: 7,
        hasModuleActivity: false,
      }),
    ).toBe("firstTime");
    expect(
      quickReviewScreenKind({ packageItemCount: 0, moduleLessonCount: 7, hasModuleActivity: true }),
    ).toBe("inDay");
    expect(
      quickReviewScreenKind({
        packageItemCount: 0,
        moduleLessonCount: 0,
        hasModuleActivity: false,
      }),
    ).toBe("preparing");
  });
});
