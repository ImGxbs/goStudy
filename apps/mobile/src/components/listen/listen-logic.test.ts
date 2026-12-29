/** Ouvir revisão A · Player pronto: composition/estimate, hero
 * preview without spoiler, next-up, Só erros/Embaralhar, resume
 * pointer and pinned-bar choice — pure derivations. */
import { describe, expect, it } from "vitest";

import type { ListenItem } from "../../product/slice7-logic";
import {
  errorsOnlyQueue,
  estimatedListenMinutes,
  heroPreviewText,
  itemWaitsReveal,
  listenBarKind,
  listenComposition,
  markHeard,
  nextUpItems,
  parseListenProgress,
  resumeIndex,
  serializeListenProgress,
  shuffleQueueKeepingCurrent,
} from "./listen-logic";

const item = (over: Partial<ListenItem> = {}): ListenItem => ({
  id: "card:c1",
  kind: "flashcard",
  title: "Cartão de Biologia",
  promptText: "Qual organela produz energia?",
  revealText: "Mitocôndria",
  ...over,
});

const queue: ListenItem[] = [
  item({
    id: "summary:n1",
    kind: "summary",
    title: "Fotossíntese",
    promptText: "Resumo longo",
    revealText: null,
  }),
  item({
    id: "error:q1",
    kind: "error",
    title: "Erro de Física",
    promptText: "Quanto é 2+2?",
    revealText: "Resposta certa: 4",
  }),
  item(),
  item({
    id: "error:q2",
    kind: "error",
    title: "Erro de Química",
    promptText: "Símbolo da água?",
    revealText: "H2O",
  }),
];

describe("composition + estimate", () => {
  it("counts real kinds and never invents", () => {
    expect(listenComposition(queue)).toEqual({
      total: 4,
      summaries: 1,
      errors: 2,
      flashcards: 1,
    });
    expect(listenComposition([])).toEqual({ total: 0, summaries: 0, errors: 0, flashcards: 0 });
  });

  it("estimates minutes from text length ÷ rate, at least 1", () => {
    const long = [item({ promptText: "a".repeat(8000), revealText: null })];
    expect(estimatedListenMinutes(long, 1)).toBe(10);
    expect(estimatedListenMinutes(long, 2)).toBe(5);
    expect(estimatedListenMinutes([item({ promptText: "oi", revealText: null })], 1)).toBe(1);
    expect(estimatedListenMinutes([], 1)).toBe(0);
  });
});

describe("hero preview without spoiler", () => {
  it("shows the prompt side only, never the reveal text", () => {
    const preview = heroPreviewText(queue[1] as ListenItem);
    expect(preview).toContain("2+2");
    expect(preview).not.toContain("Resposta certa");
    expect(heroPreviewText(queue[2] as ListenItem)).not.toContain("Mitocôndria");
  });

  it("truncates a long summary instead of a wall of text", () => {
    const preview = heroPreviewText(item({ promptText: "palavra ".repeat(80), revealText: null }));
    expect(preview.length).toBeLessThanOrEqual(181);
    expect(preview.endsWith("…")).toBe(true);
  });

  it("knows which items wait for the reveal", () => {
    expect(itemWaitsReveal(queue[0] as ListenItem)).toBe(false);
    expect(itemWaitsReveal(queue[1] as ListenItem)).toBe(true);
    expect(itemWaitsReveal(null)).toBe(false);
  });
});

describe("next up + queue shaping", () => {
  it("next rows carry kind + title only, with jump indexes", () => {
    const next = nextUpItems(queue, 0);
    expect(next).toEqual([
      { index: 1, id: "error:q1", kind: "error", title: "Erro de Física" },
      { index: 2, id: "card:c1", kind: "flashcard", title: "Cartão de Biologia" },
    ]);
    expect(JSON.stringify(next)).not.toContain("Resposta certa");
    expect(nextUpItems(queue, 3)).toEqual([]);
  });

  it("Só erros keeps only errors, in queue order", () => {
    expect(errorsOnlyQueue(queue).map((entry) => entry.id)).toEqual(["error:q1", "error:q2"]);
  });

  it("shuffle keeps the current item first and is deterministic per seed", () => {
    const shuffled = shuffleQueueKeepingCurrent(queue, 1, 42);
    expect(shuffled[0]?.id).toBe("error:q1");
    expect(new Set(shuffled.map((entry) => entry.id)).size).toBe(4);
    expect(shuffleQueueKeepingCurrent(queue, 1, 42)).toEqual(shuffled);
    expect(shuffleQueueKeepingCurrent(queue, 1, 7)).not.toEqual(shuffled);
  });
});

describe("continue where you left off", () => {
  it("resumes at the saved item, or 0 when it left the queue", () => {
    expect(resumeIndex(queue, { itemId: "card:c1", heardIds: [] })).toBe(2);
    expect(resumeIndex(queue, { itemId: "error:gone", heardIds: [] })).toBe(0);
    expect(resumeIndex(queue, null)).toBe(0);
  });

  it("parses defensively and round-trips", () => {
    expect(parseListenProgress(null)).toBeNull();
    expect(parseListenProgress("")).toBeNull();
    expect(parseListenProgress("{broken")).toBeNull();
    expect(parseListenProgress(JSON.stringify({ itemId: 3 }))).toBeNull();
    const progress = { itemId: "error:q1", heardIds: ["summary:n1"] };
    expect(parseListenProgress(serializeListenProgress(progress))).toEqual(progress);
    expect(serializeListenProgress(null)).toBe("");
  });

  it("marks heard once, preserving order", () => {
    const start = { itemId: "error:q1", heardIds: ["summary:n1"] };
    const next = markHeard(start, "error:q1");
    expect(next.heardIds).toEqual(["summary:n1", "error:q1"]);
    expect(markHeard(next, "error:q1")).toBe(next);
  });
});

describe("pinned bar kind", () => {
  it("reveal wins while waiting; transport while playing/paused", () => {
    expect(listenBarKind({ phase: "waitingReveal", hasQueue: true, resumedPlace: false })).toBe(
      "reveal",
    );
    expect(listenBarKind({ phase: "playing", hasQueue: true, resumedPlace: false })).toBe(
      "transport",
    );
    expect(listenBarKind({ phase: "paused", hasQueue: true, resumedPlace: true })).toBe(
      "transport",
    );
  });

  it("idle only pins when resuming a saved place; done offers again", () => {
    expect(listenBarKind({ phase: "idle", hasQueue: true, resumedPlace: true })).toBe("play");
    expect(listenBarKind({ phase: "idle", hasQueue: true, resumedPlace: false })).toBeNull();
    expect(listenBarKind({ phase: "done", hasQueue: true, resumedPlace: false })).toBe("again");
    expect(listenBarKind({ phase: "playing", hasQueue: false, resumedPlace: false })).toBeNull();
    expect(listenBarKind({ phase: "unavailable", hasQueue: true, resumedPlace: false })).toBeNull();
  });
});
