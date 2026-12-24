import { describe, expect, it } from "vitest";

import type { Lesson, Question } from "@study-platform/core";
import type { LessonCandidate, QuestionCandidate } from "@study-platform/discovery";

import {
  candidateProvenance,
  candidateProvenanceLines,
  discoveryErrorMessageKey,
  duplicateLessonIndexes,
  duplicateQuestionIndexes,
  enemDisciplineForSubject,
  existingExternalIds,
  expandedOriginLabel,
  formatDuration,
  questionOriginKey,
} from "./discovery-logic";

const lessonCandidate = (externalId: string): LessonCandidate => ({
  providerId: "youtube",
  externalId,
  title: "Aula",
  description: null,
  channelTitle: "Canal",
  url: `https://www.youtube.com/watch?v=${externalId}`,
  thumbnailUrl: null,
  durationSeconds: null,
  publishedAt: null,
  attribution: "YouTube",
});

const questionCandidate = (prompt: string): QuestionCandidate => ({
  providerId: "enem",
  externalId: prompt,
  type: "multiple_choice",
  prompt,
  explanation: null,
  difficulty: "medium",
  payload: { options: ["a", "b"], correctIndex: 0 },
  category: null,
  attribution: "ENEM",
  license: "GPL-2.0",
  sourceUrl: null,
  hasImages: false,
});

describe("discovery logic", () => {
  it("maps every error code to a localization key", () => {
    expect(discoveryErrorMessageKey("quota")).toBe("discovery.errorQuota");
    expect(discoveryErrorMessageKey("missing_key")).toBe("discovery.errorMissingKey");
  });

  it("detects duplicate lessons by video id and URL", () => {
    const existing = [
      { provider: "youtube", providerRef: "abc", url: "https://www.youtube.com/watch?v=abc" },
      { provider: "manual", providerRef: null, url: "https://www.youtube.com/watch?v=xyz" },
    ] as Lesson[];
    const duplicates = duplicateLessonIndexes(
      [lessonCandidate("abc"), lessonCandidate("xyz"), lessonCandidate("new")],
      existing,
    );
    expect([...duplicates]).toEqual([0, 1]);
  });

  it("detects duplicate questions diacritics-insensitively and within batch", () => {
    const existing = [
      { prompt: "Qual é a função?", source: "imported", aiProvider: "enem" },
    ] as Question[];
    const duplicates = duplicateQuestionIndexes(
      [
        questionCandidate("Qual e a funcao?"),
        questionCandidate("Outra pergunta?"),
        questionCandidate("Outra pergunta?"),
      ],
      existing,
    );
    expect([...duplicates]).toEqual([0, 2]);
  });

  it("maps subject names to ENEM areas", () => {
    expect(enemDisciplineForSubject("Matemática")).toBe("matematica");
    expect(enemDisciplineForSubject("Biologia celular")).toBe("ciencias-natureza");
    expect(enemDisciplineForSubject("História do Brasil")).toBe("ciencias-humanas");
    expect(enemDisciplineForSubject("Língua Portuguesa")).toBe("linguagens");
    expect(enemDisciplineForSubject("Programação")).toBeNull();
    expect(enemDisciplineForSubject("")).toBeNull();
  });

  it("formats durations", () => {
    expect(formatDuration(45)).toBe("0:45");
    expect(formatDuration(750)).toBe("12:30");
    expect(formatDuration(3723)).toBe("1:02:03");
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(0)).toBeNull();
  });
});

describe("expanded-bank provenance", () => {
  const expandedCandidate = (): QuestionCandidate => ({
    providerId: "expanded-bank",
    externalId: "expanded:fuvest-2023-q42",
    type: "multiple_choice",
    prompt: "Quanto é dois mais dois?",
    explanation: null,
    difficulty: "hard",
    payload: { options: ["3", "4"], correctIndex: 1 },
    category: "matematica",
    attribution: "FUVEST 2023",
    license: "Banco de Questões (bsvaz) · prova oficial, direitos da banca · não comercial",
    sourceUrl: "https://example.org/fuvest-2023.pdf",
    hasImages: false,
    banca: "fuvest",
    bancaNome: "FUVEST",
    year: 2023,
    subjects: ["matematica"],
  });

  const savedQuestion = (): Question =>
    ({
      prompt: "Quanto é dois mais dois?",
      explanation: candidateProvenanceLines(expandedCandidate()),
      source: "imported",
      aiProvider: "expanded-bank",
    }) as Question;

  it("provenance lines carry banca+year, official PDF and dedup ref", () => {
    const lines = candidateProvenanceLines(expandedCandidate());
    expect(lines).toContain("FUVEST 2023 · Banco de Questões (bsvaz)");
    expect(lines).toContain("Fonte: https://example.org/fuvest-2023.pdf");
    expect(lines).toContain("ref:expanded:fuvest-2023-q42");
  });

  it("origin chip label is banca + year; other sources use i18n keys", () => {
    expect(expandedOriginLabel(savedQuestion())).toBe("FUVEST 2023");
    expect(questionOriginKey(savedQuestion())).toBe("practice.modes.originExpanded");
    expect(expandedOriginLabel({ aiProvider: "enem", explanation: "ENEM" } as Question)).toBeNull();
  });

  it("candidate provenance: expanded official, opentdb unofficial with source name", () => {
    expect(candidateProvenance(expandedCandidate())).toEqual({
      provenanceTier: "official",
      sourceName: "FUVEST",
    });
    const unofficial = {
      ...questionCandidate("What is the capital of France?"),
      providerId: "opentdb",
      provenanceTier: "unofficial" as const,
      sourceName: "Open Trivia DB",
    };
    expect(candidateProvenance(unofficial)).toEqual({
      provenanceTier: "unofficial",
      sourceName: "Open Trivia DB",
    });
    // Undeclared providers are unofficial until declared otherwise.
    expect(
      candidateProvenance({ ...questionCandidate("Q?"), providerId: "banco-x" }).provenanceTier,
    ).toBe("unofficial");
  });

  it("official candidate duplicating an unofficial banked copy is not blocked", () => {
    const prompt =
      "Um trem percorre uma distância de 240 quilômetros em 3 horas mantendo velocidade constante. Qual é a velocidade média?";
    const bankedUnofficial = {
      prompt,
      type: "multiple_choice",
      payload: { options: ["60 km/h", "80 km/h"], correctIndex: 1 },
      source: "imported",
      aiProvider: "opentdb",
      provenanceTier: "unofficial",
      sourceName: "Open Trivia DB",
      explanation: null,
    } as unknown as Question;
    const officialCandidate: QuestionCandidate = {
      ...expandedCandidate(),
      prompt,
      payload: { options: ["60 km/h", "80 km/h"], correctIndex: 1 },
    };
    // Saving it replaces the unofficial copy (official wins).
    expect([...duplicateQuestionIndexes([officialCandidate], [bankedUnofficial])]).toEqual([]);
    // The reverse direction is blocked.
    const bankedOfficial = {
      ...bankedUnofficial,
      aiProvider: "expanded-bank",
      provenanceTier: "official",
      sourceName: "FUVEST",
    } as unknown as Question;
    const unofficialCandidate: QuestionCandidate = {
      ...questionCandidate(prompt),
      providerId: "opentdb",
      provenanceTier: "unofficial",
      sourceName: "Open Trivia DB",
      payload: { options: ["60 km/h", "80 km/h"], correctIndex: 1 },
    };
    expect([...duplicateQuestionIndexes([unofficialCandidate], [bankedOfficial])]).toEqual([0]);
  });

  it("dedup by external id even when the prompt was edited", () => {
    const existing = [savedQuestion()];
    expect(existingExternalIds(existing)).toEqual(new Set(["expanded:fuvest-2023-q42"]));
    const edited = { ...expandedCandidate(), prompt: "Enunciado editado pelo usuário?" };
    expect([...duplicateQuestionIndexes([edited], existing)]).toEqual([0]);
  });
});
