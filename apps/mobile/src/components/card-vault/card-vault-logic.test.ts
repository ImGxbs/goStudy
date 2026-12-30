/** Cofre dos cartões C: contagens reais, maiores baralhos,
 * matéria que o app escolhe e prévia da lacuna sem o termo. */
import { describe, expect, it } from "vitest";

import {
  clozeDraft,
  vaultDefaultSubjectId,
  vaultDueInScope,
  vaultScreenKind,
  vaultSummary,
  VAULT_DECK_LIMIT,
} from "./card-vault-logic";

const NOW = "2026-12-29T23:00:00.000Z";
const PAST = "2026-12-29T10:00:00.000Z";
const FUTURE = "2027-01-05T10:00:00.000Z";

const subjects = [
  { id: "bio", name: "Biologia" },
  { id: "his", name: "História" },
  { id: "geo", name: "Geografia" },
];

function card(
  subjectId: string,
  patch: Partial<{ front: string; dueAt: string; deletedAt: string | null }> = {},
) {
  return {
    subjectId,
    front: patch.front ?? "Pergunta?",
    dueAt: patch.dueAt ?? FUTURE,
    deletedAt: patch.deletedAt ?? null,
  };
}

describe("vaultSummary", () => {
  it("counts total, due and cloze from real cards, deleted excluded", () => {
    const summary = vaultSummary(
      [
        card("bio", { dueAt: PAST }),
        card("bio", { front: "A {{c1::fotossíntese}} usa a luz", dueAt: PAST }),
        card("his", { front: "Capital?", dueAt: FUTURE }),
        card("his", { dueAt: PAST, deletedAt: PAST }),
      ],
      subjects,
      NOW,
    );
    expect(summary.total).toBe(3);
    expect(summary.due).toBe(2);
    expect(summary.cloze).toBe(1);
    expect(summary.decks).toEqual([
      { subjectId: "bio", subjectName: "Biologia", total: 2, due: 2, cloze: 1 },
      { subjectId: "his", subjectName: "História", total: 1, due: 0, cloze: 0 },
    ]);
    expect(summary.hiddenDecks).toBe(0);
  });

  it("orders decks by size, then due, then name; empty subjects get no row", () => {
    const summary = vaultSummary(
      [card("geo"), card("his", { dueAt: PAST }), card("bio"), card("bio")],
      subjects,
      NOW,
    );
    expect(summary.decks.map((deck) => deck.subjectId)).toEqual(["bio", "his", "geo"]);
  });

  it("reports decks past the limit as hidden, with their card count", () => {
    const many = Array.from({ length: VAULT_DECK_LIMIT + 2 }, (_, index) => ({
      id: `s${index}`,
      name: `Matéria ${index}`,
    }));
    const cards = many.flatMap((subject, index) =>
      Array.from({ length: VAULT_DECK_LIMIT + 2 - index }, () => card(subject.id)),
    );
    const summary = vaultSummary(cards, many, NOW);
    expect(summary.decks).toHaveLength(VAULT_DECK_LIMIT + 2);
    expect(summary.hiddenDecks).toBe(2);
    expect(summary.hiddenCards).toBe(3);
  });

  it("cards of a vanished subject count in totals but get no deck", () => {
    const summary = vaultSummary([card("ghost", { dueAt: PAST })], subjects, NOW);
    expect(summary.total).toBe(1);
    expect(summary.due).toBe(1);
    expect(summary.decks).toEqual([]);
  });

  it("empty vault is firstTime, never a wall of zeros", () => {
    expect(vaultScreenKind(0)).toBe("firstTime");
    expect(vaultScreenKind(1)).toBe("ready");
    expect(vaultSummary([], subjects, NOW).total).toBe(0);
  });
});

describe("vaultDefaultSubjectId", () => {
  it("picks the biggest deck, else the first subject, else null", () => {
    const summary = vaultSummary([card("his"), card("his"), card("bio")], subjects, NOW);
    expect(vaultDefaultSubjectId(summary, subjects)).toBe("his");
    expect(vaultDefaultSubjectId(vaultSummary([], subjects, NOW), subjects)).toBe("bio");
    expect(vaultDefaultSubjectId(vaultSummary([], [], NOW), [])).toBeNull();
  });
});

describe("vaultDueInScope", () => {
  it("scopes due to one subject or the whole vault", () => {
    const cards = [
      card("bio", { dueAt: PAST }),
      card("his", { dueAt: PAST }),
      card("his", { dueAt: FUTURE }),
      card("his", { dueAt: PAST, deletedAt: PAST }),
    ];
    expect(vaultDueInScope(cards, null, NOW)).toBe(2);
    expect(vaultDueInScope(cards, "his", NOW)).toBe(1);
    expect(vaultDueInScope(cards, "geo", NOW)).toBe(0);
  });
});

describe("clozeDraft", () => {
  it("previews the blanked sentence and never renders the term", () => {
    const draft = clozeDraft("A fotossíntese usa a luz do sol", "fotossíntese");
    expect(draft.ready).toBe(true);
    expect(draft.termMissing).toBe(false);
    expect(draft.preview).toContain("[…]");
    expect(draft.preview).not.toContain("fotossíntese");
  });

  it("flags a term outside the sentence before the create tap", () => {
    const draft = clozeDraft("A planta usa a luz", "fotossíntese");
    expect(draft.ready).toBe(false);
    expect(draft.termMissing).toBe(true);
    expect(draft.preview).toBeNull();
  });

  it("stays quiet while either field is still empty", () => {
    expect(clozeDraft("", "luz")).toEqual({ preview: null, termMissing: false, ready: false });
    expect(clozeDraft("A planta usa a luz", "")).toEqual({
      preview: null,
      termMissing: false,
      ready: false,
    });
  });
});
