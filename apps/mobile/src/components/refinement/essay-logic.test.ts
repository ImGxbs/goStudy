/**
 * Redação A+B logic: contextual hero priority, C1–C5 leverage,
 * evolution, theme draw, suggested repertório, attempt-first
 * rewrite and pinned-bar states (no dead ends).
 */
import { describe, expect, it } from "vitest";

import type { EssaySubmission } from "@study-platform/core";

import { ESSAY_THEMES, REPERTORIO_CARDS } from "../../content/slice6-logic";
import {
  ESSAY_REWRITE_MIN_CHARS,
  drawEssayTheme,
  essayBarKind,
  essayEvolution,
  essayHeroKind,
  essayLeverage,
  essayParagraphAt,
  essayRewriteAttemptReady,
  essayRewriteModelVisible,
  latestCorrectedEssay,
  suggestedRepertorio,
} from "./essay-logic";

const LONG = "palavra ".repeat(60).trim();

function essay(
  id: string,
  total: number | null,
  createdAt: string,
  scores: number[] = [160, 160, 120, 160, 120],
): EssaySubmission {
  return {
    id,
    profileId: "p1",
    theme: "Tema",
    text: "Parágrafo um.\n\nParágrafo dois fraco.\n\nParágrafo três.",
    correction:
      total === null
        ? null
        : {
            competencies: (["C1", "C2", "C3", "C4", "C5"] as const).map((cid, index) => ({
              id: cid,
              score: scores[index] as number,
              comment: `comentário ${cid}`,
            })),
            total,
            strengths: ["tese clara"],
            fixes: ["aprofundar C3"],
            weakestParagraph: { index: 2, rewrite: "modelo", why: "porque sim" },
            overallComment: "geral",
          },
    aiProvider: total === null ? null : "pollinations",
    aiModel: total === null ? null : "modelo",
    correctedAt: total === null ? null : createdAt,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    originDeviceId: "dev",
  } as EssaySubmission;
}

const latest = essay("e2", 720, "2026-12-29T10:00:00.000Z");
const earlier = essay("e1", 640, "2026-12-20T10:00:00.000Z", [120, 120, 120, 160, 120]);

describe("hero contextual (rascunho > última correção > primeira vez)", () => {
  it("rascunho aberto manda, mesmo com correção anterior", () => {
    expect(essayHeroKind({ draftText: "comecei…", latestCorrected: latest })).toBe("draft");
  });
  it("sem rascunho, última correção vira hero", () => {
    expect(essayHeroKind({ draftText: "  ", latestCorrected: latest })).toBe("correction");
  });
  it("sem rascunho nem correção, primeira vez (sem parede de zeros)", () => {
    expect(essayHeroKind({ draftText: "", latestCorrected: null })).toBe("first");
  });
  it("latestCorrected ignora sem correção, apagadas e ordem da lista", () => {
    const uncorrected = essay("e3", null, "2026-12-29T12:00:00.000Z");
    const deleted = {
      ...essay("e4", 1000, "2026-12-29T13:00:00.000Z"),
      deletedAt: "2026-12-29T14:00:00.000Z",
    };
    expect(latestCorrectedEssay([earlier, uncorrected, deleted, latest])?.id).toBe("e2");
    expect(latestCorrectedEssay([uncorrected])).toBeNull();
    expect(latestCorrectedEssay([])).toBeNull();
  });
});

describe("alavanca C1–C5", () => {
  it("menor competência é a alavanca; empate fica com a primeira (C3 antes de C5)", () => {
    expect(essayLeverage(latest)).toEqual({ id: "C3", score: 120, target: 160, maxed: false });
  });
  it("tudo 200 reporta maxed, sem inventar lacuna", () => {
    const perfect = essay("e9", 1000, "2026-12-29T10:00:00.000Z", [200, 200, 200, 200, 200]);
    expect(essayLeverage(perfect)).toEqual({ id: "C1", score: 200, target: 200, maxed: true });
  });
  it("sem correção, sem alavanca", () => {
    expect(essayLeverage(essay("e0", null, "2026-12-29T10:00:00.000Z"))).toBeNull();
    expect(essayLeverage(null)).toBeNull();
  });
});

describe("evolução", () => {
  it("primeira → última correção com contagem", () => {
    expect(essayEvolution([latest, earlier])).toEqual({
      count: 2,
      firstTotal: 640,
      latestTotal: 720,
    });
  });
  it("uma correção só e nenhuma correção", () => {
    expect(essayEvolution([latest])?.count).toBe(1);
    expect(essayEvolution([essay("e0", null, "2026-12-29T10:00:00.000Z")])).toBeNull();
  });
});

describe("tema sorteado e repertório sugerido", () => {
  it("sorteio nunca repete o tema atual quando há alternativa", () => {
    for (const random of [0, 0.25, 0.5, 0.99]) {
      const drawn = drawEssayTheme(ESSAY_THEMES, ESSAY_THEMES[0]?.title ?? null, random);
      expect(drawn?.title).not.toBe(ESSAY_THEMES[0]?.title);
    }
    expect(drawEssayTheme([], null, 0.5)).toBeNull();
  });
  it("repertório: 2 cartões do eixo do tema; tema desconhecido nunca vazio", () => {
    const tecnologia = ESSAY_THEMES.find((theme) => theme.axis === "tecnologia") ?? null;
    const suggested = suggestedRepertorio(REPERTORIO_CARDS, tecnologia);
    expect(suggested).toHaveLength(2);
    expect(suggested[0]?.axes.join(" ")).toContain("tecnologia");
    expect(suggestedRepertorio(REPERTORIO_CARDS, null)).toHaveLength(2);
  });
});

describe("reescrita tentativa-primeiro", () => {
  it("modelo só depois de tentativa real + toque de revelar", () => {
    const attempt = "x".repeat(ESSAY_REWRITE_MIN_CHARS);
    expect(essayRewriteAttemptReady(attempt)).toBe(true);
    expect(essayRewriteAttemptReady("curto")).toBe(false);
    expect(essayRewriteModelVisible({ attempt, revealed: false })).toBe(false);
    expect(essayRewriteModelVisible({ attempt: "curto", revealed: true })).toBe(false);
    expect(essayRewriteModelVisible({ attempt, revealed: true })).toBe(true);
  });
  it("parágrafo fraco sai das palavras do aluno; índice inválido cai p/ texto todo", () => {
    expect(essayParagraphAt(latest.text, 2)).toBe("Parágrafo dois fraco.");
    expect(essayParagraphAt(latest.text, 9)).toContain("Parágrafo um.");
  });
});

describe("barra fixa sem beco", () => {
  const base = {
    busy: false,
    hasError: false,
    freshResult: false,
    draftText: "",
    hero: "first" as const,
  };
  it("primeira vez escreve; correção sem rascunho começa nova", () => {
    expect(essayBarKind(base)).toBe("first");
    expect(essayBarKind({ ...base, hero: "correction" })).toBe("new");
  });
  it("rascunho curto continua; pronto corrige; erro tenta de novo", () => {
    expect(essayBarKind({ ...base, draftText: "comecei", hero: "draft" })).toBe("short");
    expect(essayBarKind({ ...base, draftText: LONG, hero: "draft" })).toBe("ready");
    expect(essayBarKind({ ...base, draftText: LONG, hero: "draft", hasError: true })).toBe("error");
  });
  it("resultado fresco abre a correção; ocupado mostra progresso", () => {
    expect(essayBarKind({ ...base, hero: "correction", freshResult: true })).toBe("result");
    expect(essayBarKind({ ...base, draftText: LONG, hero: "draft", busy: true })).toBe("busy");
  });
});
