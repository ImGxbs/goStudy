import { describe, expect, it } from "vitest";

import type { Attempt, Flashcard, Lesson, Note, Question } from "@study-platform/core";

import { EMPTY_BANK_FILTERS } from "../refinement/refinement2a-logic";
import {
  applyExtraTime,
  autoPresetName,
  buildWidgetSnapshot,
  capacityPlan,
  composeDayPack,
  clozeFilledText,
  composeListenQueue,
  dedupeAnkiCards,
  exportAnkiText,
  filtersAreEmpty,
  isSchoolHoursAt,
  makeClozeFront,
  mindMapFromSummary,
  parseAnkiText,
  parseBankFilters,
  parseCloze,
  parseSlice7Settings,
  parseWidgetSnapshot,
  printableOnePageHtml,
  removeFilterPreset,
  SCHOOL_WINDOWS,
  schoolWindowKey,
  rescopeAssignments,
  silenceDuringSchoolHours,
  typedAnswerExpected,
  typedAnswerMatches,
  upsertFilterPreset,
  WIDGET_DEEP_LINKS,
  type FilterPreset,
} from "./slice7-logic";

const base = {
  createdAt: "2026-12-22T12:00:00.000Z",
  updatedAt: "2026-12-22T12:00:00.000Z",
  deletedAt: null,
  originDeviceId: "dev",
};

const card = (over: Partial<Flashcard> = {}): Flashcard =>
  ({
    ...base,
    id: "card-1",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    front: "Capital da França?",
    back: "Paris",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    state: "review",
    dueAt: "2026-12-22T00:00:00.000Z",
    intervalDays: 1,
    easeFactor: 2.5,
    repetitions: 1,
    lapses: 0,
    lastReviewedAt: null,
    stability: null,
    difficultyState: null,
    ...over,
  }) as Flashcard;

const question = (over: Partial<Question> = {}): Question =>
  ({
    ...base,
    id: "q1",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    type: "multiple_choice",
    prompt: "Quanto é 2+2?",
    explanation: "Somando: 4.",
    difficulty: "easy",
    source: "manual",
    aiProvider: null,
    aiModel: null,
    payload: { options: ["3", "4"], correctIndex: 1 },
    sortOrder: 0,
    qualityFlaggedAt: null,
    bookmarked: false,
    personalNote: null,
    editedAt: null,
    banca: null,
    examYear: null,
    orgao: null,
    cargo: null,
    area: null,
    ...over,
  }) as Question;

const attempt = (over: Partial<Attempt> = {}): Attempt =>
  ({
    ...base,
    id: "a1",
    profileId: "p1",
    questionId: "q1",
    examId: null,
    answer: { type: "multiple_choice", selectedIndex: 0 },
    isCorrect: false,
    answeredAt: "2026-12-22T12:00:00.000Z",
    score: 0,
    durationMs: 1000,
    confidence: null,
    context: "practice",
    hintLevel: 0,
    ...over,
  }) as Attempt;

const note = (over: Partial<Note> = {}): Note =>
  ({
    ...base,
    id: "n1",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    lessonId: null,
    title: "Resumo: Fotossíntese",
    body: "## Processo\n- Luz vira energia\n- Produz oxigênio\n**Clorofila**: pigmento verde",
    isFavorite: false,
    ...over,
  }) as Note;

const lesson = (over: Partial<Lesson> = {}): Lesson =>
  ({
    ...base,
    id: "l1",
    profileId: "p1",
    subjectId: "s1",
    topicId: null,
    categoryId: null,
    title: "Aula de funções",
    kind: "video",
    url: null,
    description: null,
    durationSeconds: null,
    thumbnailUrl: null,
    provider: "youtube",
    providerRef: null,
    isFavorite: false,
    lastOpenedAt: null,
    completedAt: null,
    sortOrder: 0,
    metadataRefreshedAt: null,
    videoHealth: "unknown",
    videoHealthCheckedAt: null,
    videoHealthFailures: 0,
    videoReplacedFromRef: null,
    videoReplacedAt: null,
    ...over,
  }) as Lesson;

describe("slice7 settings + filter presets", () => {
  it("parses defaults and sanitizes junk", () => {
    const parsed = parseSlice7Settings({
      hoursPerDay: 99,
      accessibility: { easyReading: true, extraTimePercent: 33 },
      schoolHours: { enabled: true, startMinutes: 600, endMinutes: 500, weekdays: [1, 9, 1] },
      filterPresets: [{ id: "x", name: " ENEM ", filters: { banca: "ENEM", difficulty: "nope" } }],
    });
    expect(parsed.hoursPerDay).toBe(12);
    expect(parsed.accessibility.easyReading).toBe(true);
    expect(parsed.accessibility.extraTimePercent).toBe(0);
    expect(parsed.schoolHours.endMinutes).toBeGreaterThan(parsed.schoolHours.startMinutes);
    expect(parsed.schoolHours.weekdays).toEqual([1]);
    expect(parsed.filterPresets[0]?.filters.banca).toBe("ENEM");
    expect(parsed.filterPresets[0]?.filters.difficulty).toBeNull();
    expect(parseSlice7Settings(null).hoursPerDay).toBeNull();
  });

  it("upserts by name, caps and removes", () => {
    const preset = (id: string, name: string): FilterPreset => ({
      id,
      name,
      filters: { ...EMPTY_BANK_FILTERS, banca: "ENEM" },
      createdAt: base.createdAt,
    });
    let presets = upsertFilterPreset([], preset("1", "ENEM"));
    presets = upsertFilterPreset(presets, preset("2", "enem"));
    expect(presets).toHaveLength(1);
    expect(presets[0]?.id).toBe("2");
    expect(removeFilterPreset(presets, "2")).toEqual([]);
    expect(filtersAreEmpty(EMPTY_BANK_FILTERS)).toBe(true);
    expect(parseBankFilters({ state: "wrong" }).state).toBe("wrong");
  });

  it("auto-names a preset without typing", () => {
    const name = autoPresetName(
      { ...EMPTY_BANK_FILTERS, banca: "FUVEST", examYear: 2024, state: "wrong" },
      {
        subjectName: "Matemática",
        wrong: "que errei",
        unanswered: "não respondidas",
        bookmarked: "marcadas",
        fallback: "Meu filtro",
      },
    );
    expect(name).toContain("Matemática");
    expect(name).toContain("FUVEST");
    expect(name).toContain("que errei");
  });
});

describe("capacity-aware plan", () => {
  it("fits, re-scopes and suggests honestly", () => {
    const tight = capacityPlan({ modulesTotal: 50, studyDays: 25, hoursPerDay: 1 });
    expect(tight.requiredMinutesPerDay).toBe(80);
    expect(tight.fits).toBe(false);
    expect(tight.modulesFit).toBe(37);
    expect(tight.modulesDeferred).toBe(13);
    expect(tight.suggestedHoursPerDay).toBe(1.5);
    const roomy = capacityPlan({ modulesTotal: 10, studyDays: 25, hoursPerDay: 1 });
    expect(roomy.fits).toBe(true);
    expect(roomy.modulesDeferred).toBe(0);
  });

  it("re-scopes assignments keeping priority and respecting capacity", () => {
    const assignments = Array.from({ length: 10 }, (_, i) => ({
      dateKey: `2027-01-${String(4 + Math.floor(i / 2)).padStart(2, "0")}`,
      slot: i % 2,
      minutes: 40,
      moduleName: `M${i}`,
    }));
    const { kept, deferred } = rescopeAssignments(assignments, 40);
    expect(kept).toHaveLength(5);
    expect(deferred.map((entry) => entry.moduleName)).toEqual(["M5", "M6", "M7", "M8", "M9"]);
    const perDay = new Map<string, number>();
    for (const entry of kept) perDay.set(entry.dateKey, (perDay.get(entry.dateKey) ?? 0) + 40);
    expect([...perDay.values()].every((minutes) => minutes <= 40)).toBe(true);
  });

  it("applies extra time only for offered percents", () => {
    expect(applyExtraTime(3600, 50)).toBe(5400);
    expect(applyExtraTime(3600, 33)).toBe(3600);
  });
});

describe("school hours + day pack + printable", () => {
  const school = {
    enabled: true,
    startMinutes: 7 * 60,
    endMinutes: 12 * 60 + 30,
    weekdays: [1, 2, 3, 4, 5],
  };
  it("detects the window in the student's zone and silences reminders", () => {
    // 2026-12-22 is a Tuesday; 12:00Z = 09:00 in São Paulo.
    expect(isSchoolHoursAt(school, new Date("2026-12-22T12:00:00Z"), "America/Sao_Paulo")).toBe(
      true,
    );
    // 22:00Z = 19:00 local — outside.
    expect(isSchoolHoursAt(school, new Date("2026-12-22T22:00:00Z"), "America/Sao_Paulo")).toBe(
      false,
    );
    const desired = [
      { identifier: "a", fireAtMs: Date.parse("2026-12-22T12:00:00Z") },
      { identifier: "b", fireAtMs: Date.parse("2026-12-22T22:00:00Z") },
    ];
    expect(
      silenceDuringSchoolHours(desired, school, "America/Sao_Paulo").map((d) => d.identifier),
    ).toEqual(["b"]);
    expect(silenceDuringSchoolHours(desired, { ...school, enabled: false }, "UTC")).toHaveLength(2);
  });

  it("keys school windows by start+end (duplicate key 420 regression)", () => {
    // Two presets start at 07:00 = 420; keying by start alone
    // collided on device (2026-12-27).
    expect(SCHOOL_WINDOWS.filter((window) => window.start === 420)).toHaveLength(2);
    const keys = SCHOOL_WINDOWS.map(schoolWindowKey);
    expect(new Set(keys).size).toBe(SCHOOL_WINDOWS.length);
    expect(keys).toEqual(["420-750", "780-1080", "420-1020"]);
  });

  it("composes the day pack and a capped printable page without answers", () => {
    const pack = composeDayPack({
      dateKey: "2026-12-23",
      flashcards: [card()],
      questions: [question()],
      attempts: [attempt()],
      lessons: [lesson()],
      subjects: [{ id: "s1", name: "Matemática" } as never],
      nowIso: "2026-12-23T00:00:00.000Z",
      labels: {
        dueCards: (count) => `${count} flashcards`,
        errors: (count) => `${count} erros`,
        lesson: (title, subject) => `${subject}: ${title}`,
        empty: "Dia leve",
      },
    });
    expect(pack.dueCardIds).toEqual(["card-1"]);
    expect(pack.errorQuestionIds).toEqual(["q1"]);
    const html = printableOnePageHtml({
      title: "Pacote do dia <script>",
      dateLabel: "23/12",
      packLines: pack.lines,
      summaries: [{ title: note().title, body: note().body }],
      footer: "goStudy",
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("Paris");
    expect(html).toContain("@page");
  });

  it("day pack errors follow the LAST graded attempt (Modo escola A)", () => {
    const labels = {
      dueCards: (count: number) => `${count} flashcards`,
      errors: (count: number) => `${count} erros`,
      lesson: (title: string, subject: string) => `${subject}: ${title}`,
      empty: "Dia leve",
    };
    const compose = (attempts: Attempt[]) =>
      composeDayPack({
        dateKey: "2026-12-29",
        flashcards: [],
        questions: [question(), question({ id: "q2" })],
        attempts,
        lessons: [],
        subjects: [],
        nowIso: "2026-12-29T00:00:00.000Z",
        labels,
      });
    const wrongThenRight = compose([
      attempt({ id: "a1", answeredAt: "2026-12-27T10:00:00.000Z", isCorrect: false }),
      attempt({ id: "a2", answeredAt: "2026-12-28T10:00:00.000Z", isCorrect: true }),
    ]);
    expect(wrongThenRight.errorQuestionIds).toEqual([]);
    // Erring again after a right answer brings it back (the old
    // "acertou alguma vez" rule hid exactly this case).
    const rightThenWrong = compose([
      attempt({ id: "a1", answeredAt: "2026-12-27T10:00:00.000Z", isCorrect: true }),
      attempt({ id: "a2", answeredAt: "2026-12-28T10:00:00.000Z", isCorrect: false }),
      attempt({
        id: "a3",
        questionId: "q2",
        answeredAt: "2026-12-29T09:00:00.000Z",
        isCorrect: false,
      }),
    ]);
    // Most recent error first.
    expect(rightThenWrong.errorQuestionIds).toEqual(["q2", "q1"]);
    // Ungraded attempts never create or clear an error.
    const ungraded = compose([
      attempt({ id: "a1", answeredAt: "2026-12-28T10:00:00.000Z", isCorrect: null }),
    ]);
    expect(ungraded.errorQuestionIds).toEqual([]);
  });
});

describe("Ouvir revisão queue", () => {
  it("interleaves kinds and keeps card backs behind reveal", () => {
    const queue = composeListenQueue({
      notes: [note()],
      questions: [question()],
      attempts: [attempt()],
      flashcards: [card()],
      subjects: [{ id: "s1", name: "Matemática" } as never],
      nowIso: "2026-12-22T12:00:00.000Z",
      labels: {
        trueLabel: "Verdadeiro",
        falseLabel: "Falso",
        summaryTitle: (title) => `Resumo ${title}`,
        errorTitle: (subject) => `Erro de ${subject}`,
        errorIntro: "Revisando um erro.",
        correctAnswerIntro: "Resposta certa:",
        cardTitle: (subject) => `Flashcard de ${subject}`,
      },
    });
    expect(queue.map((item) => item.kind)).toEqual(["summary", "error", "flashcard"]);
    const flashcard = queue[2];
    expect(flashcard?.promptText).not.toContain("Paris");
    expect(flashcard?.revealText).toBe("Paris");
    // Ouvir A: error speaks the question first; the correction
    // waits behind the explicit reveal (recall before answer).
    expect(queue[1]?.promptText).not.toContain("B) 4");
    expect(queue[1]?.revealText).toContain("B) 4");
  });

  it("never queues unattempted questions as errors", () => {
    const queue = composeListenQueue({
      notes: [],
      questions: [question()],
      attempts: [],
      flashcards: [],
      subjects: [],
      nowIso: "2026-12-22T12:00:00.000Z",
      labels: {
        trueLabel: "Verdadeiro",
        falseLabel: "Falso",
        summaryTitle: (title) => title,
        errorTitle: () => "Erro",
        errorIntro: "",
        correctAnswerIntro: "",
        cardTitle: () => "Card",
      },
    });
    expect(queue).toEqual([]);
  });

  it("drops an error answered right later and orders by recency (Ouvir A)", () => {
    const labels = {
      trueLabel: "Verdadeiro",
      falseLabel: "Falso",
      summaryTitle: (title: string) => title,
      errorTitle: () => "Erro",
      errorIntro: "",
      correctAnswerIntro: "Resposta certa:",
      cardTitle: () => "Card",
    };
    const queue = composeListenQueue({
      notes: [],
      questions: [question(), question({ id: "q2" }), question({ id: "q3" })],
      attempts: [
        // q1: wrong, then right later — leaves the queue.
        attempt({ id: "a1", answeredAt: "2026-12-20T12:00:00.000Z" }),
        attempt({
          id: "a2",
          isCorrect: true,
          answeredAt: "2026-12-21T12:00:00.000Z",
        }),
        // q2 older error, q3 newer error — q3 first.
        attempt({
          id: "a3",
          questionId: "q2",
          answeredAt: "2026-12-19T12:00:00.000Z",
        }),
        attempt({
          id: "a4",
          questionId: "q3",
          answeredAt: "2026-12-22T12:00:00.000Z",
        }),
      ],
      flashcards: [],
      subjects: [],
      nowIso: "2026-12-22T12:00:00.000Z",
      labels,
    });
    expect(queue.map((entry) => entry.id)).toEqual(["error:q3", "error:q2"]);
  });
});

describe("cloze + typed answers", () => {
  it("parses, builds and checks without revealing", () => {
    const parsed = parseCloze("A {{c1::mitocôndria::organela}} produz energia.");
    expect(parsed?.answers).toEqual(["mitocôndria"]);
    expect(parsed?.blankedText).not.toContain("mitocôndria");
    expect(makeClozeFront("A água ferve a 100 graus", "100 graus")).toContain("{{c1::100 graus}}");
    expect(clozeFilledText("A {{c1::água}} ferve.")).toBe("A água ferve.");
    expect(makeClozeFront("sem o termo", "xyz")).toBeNull();
    expect(typedAnswerMatches("fotossintese", "Fotossíntese")).toBe(true);
    expect(typedAnswerMatches("respiração", "Fotossíntese")).toBe(false);
    expect(typedAnswerExpected(card())).toBe("Paris");
    expect(typedAnswerExpected(card({ back: "x".repeat(200) }))).toBeNull();
  });
});

describe("Anki txt/csv", () => {
  it("round-trips export -> import including cloze and tags", () => {
    const text = exportAnkiText(
      [card(), card({ id: "c2", front: "A {{c1::água}} ferve.", back: "100°C" })],
      [["geografia"], []],
    );
    expect(text).toContain("#separator:tab");
    const parsed = parseAnkiText(text);
    expect(parsed.cards).toHaveLength(2);
    expect(parsed.cards[0]).toEqual({
      front: "Capital da França?",
      back: "Paris",
      tags: ["geografia"],
    });
    expect(parsed.cards[1]?.front).toContain("{{c1::água}}");
  });

  it("parses csv/semicolon, counts malformed rows and dedupes", () => {
    const csv = 'Frente,Verso\n"a, b",c\nsó-frente\n,';
    const parsed = parseAnkiText(csv);
    expect(parsed.delimiter).toBe(",");
    expect(parsed.cards[0]?.front).toBe("a, b");
    expect(parsed.skipped).toBeGreaterThan(0);
    const semi = parseAnkiText("pergunta;resposta;tag1 tag2");
    expect(semi.cards[0]?.tags).toEqual(["tag1", "tag2"]);
    const { fresh, duplicates } = dedupeAnkiCards(parsed.cards, new Set(["a, b"]));
    expect(duplicates).toBe(1);
    expect(fresh).toHaveLength(0);
  });
});

describe("mind map + widget contract", () => {
  it("builds branches from headings/bullets/bold terms", () => {
    const map = mindMapFromSummary(note());
    expect(map.center).toContain("Fotossíntese");
    expect(map.branches[0]?.label).toBe("Processo");
    expect(map.branches[0]?.children.length).toBeGreaterThan(0);
    expect(map.branches.some((branch) => branch.label === "Clorofila")).toBe(true);
  });

  it("builds and parses the widget snapshot with deep links", () => {
    const snapshot = buildWidgetSnapshot({
      nowIso: "2026-12-22T12:00:00.000Z",
      dateKey: "2026-12-22",
      flashcards: [card(), card({ id: "c2", dueAt: "2027-01-01T00:00:00.000Z" })],
      lessons: [lesson()],
      dailyDone: false,
    });
    expect(snapshot.dueCards).toBe(1);
    expect(snapshot.nextLessonTitle).toBe("Aula de funções");
    expect(snapshot.deepLinks).toEqual(WIDGET_DEEP_LINKS);
    expect(parseWidgetSnapshot(snapshot)?.dueCards).toBe(1);
    expect(parseWidgetSnapshot({ version: 2 })).toBeNull();
  });
});
