import { describe, expect, it } from "vitest";

import {
  clearResultBytesFreed,
  summarizeLocalBankClear,
  type LocalBankClearInput,
} from "./clear-local-bank-logic";

function input(patch: Partial<LocalBankClearInput> = {}): LocalBankClearInput {
  return {
    packVersion: 3,
    packTotalQuestions: 28_035,
    seedCount: 27_627,
    packBytes: 900_000,
    packDirectories: 3,
    figureCount: 120,
    figureBytes: 4_000_000,
    fetchedClearable: 42,
    fetchedPreserved: 7,
    fetchedClearableBytes: 64_000,
    ...patch,
  };
}

describe("summarizeLocalBankClear", () => {
  it("counts pack questions over the seed and totals removable bytes", () => {
    const summary = summarizeLocalBankClear(input());
    expect(summary.packQuestionCount).toBe(408);
    expect(summary.hasPacks).toBe(true);
    expect(summary.isFactory).toBe(false);
    expect(summary.canClear).toBe(true);
    expect(summary.removableBytes).toBe(900_000 + 4_000_000 + 64_000);
    expect(summary.lines).toEqual({
      packs: true,
      stalePackFiles: false,
      figures: true,
      fetched: true,
      preserved: true,
    });
  });

  it("is factory only with no packs, no figures and nothing clearable", () => {
    const summary = summarizeLocalBankClear(
      input({
        packVersion: 0,
        packTotalQuestions: 27_627,
        packBytes: 0,
        packDirectories: 0,
        figureCount: 0,
        figureBytes: 0,
        fetchedClearable: 0,
        fetchedClearableBytes: 0,
        // Preserved/touched questions do not block factory state:
        // they are user data now, not downloaded cache.
        fetchedPreserved: 7,
      }),
    );
    expect(summary.isFactory).toBe(true);
    expect(summary.canClear).toBe(false);
    expect(summary.packQuestionCount).toBe(0);
    expect(summary.lines.preserved).toBe(true);
  });

  it("stale pack files without an active pointer are clearable, not factory", () => {
    const summary = summarizeLocalBankClear(
      input({
        packVersion: 0,
        packTotalQuestions: 27_627,
        packBytes: 12_000,
        packDirectories: 1,
        figureCount: 0,
        figureBytes: 0,
        fetchedClearable: 0,
        fetchedClearableBytes: 0,
        fetchedPreserved: 0,
      }),
    );
    expect(summary.hasPacks).toBe(true);
    expect(summary.isFactory).toBe(false);
    expect(summary.lines.packs).toBe(false);
    expect(summary.lines.stalePackFiles).toBe(true);
  });

  it("a tombstone-shrinking pack never reports negative pack questions", () => {
    const summary = summarizeLocalBankClear(input({ packTotalQuestions: 27_000 }));
    expect(summary.packQuestionCount).toBe(0);
    expect(summary.lines.packs).toBe(true);
    expect(summary.canClear).toBe(true);
  });

  it("figures or fetched alone make it clearable without packs", () => {
    const noPacks = {
      packVersion: 0,
      packTotalQuestions: 27_627,
      packBytes: 0,
      packDirectories: 0,
    };
    expect(summarizeLocalBankClear(input({ ...noPacks, fetchedClearable: 0 })).canClear).toBe(true);
    expect(
      summarizeLocalBankClear(input({ ...noPacks, figureCount: 0, figureBytes: 0 })).canClear,
    ).toBe(true);
  });

  it("sanitizes negative and non-finite counts", () => {
    const summary = summarizeLocalBankClear(
      input({ packBytes: -5, figureCount: Number.NaN, fetchedClearable: -1 }),
    );
    expect(summary.packBytes).toBe(0);
    expect(summary.figureCount).toBe(0);
    expect(summary.fetchedClearable).toBe(0);
  });
});

describe("clearResultBytesFreed", () => {
  it("sums pack, figure and fetched bytes", () => {
    expect(
      clearResultBytesFreed({
        packVersionRemoved: 3,
        packQuestionsRemoved: 408,
        packBytesFreed: 900_000,
        figuresRemoved: 120,
        figureBytesFreed: 4_000_000,
        fetchedRemoved: 42,
        fetchedPreserved: 7,
        fetchedBytesFreed: 64_000,
        seedCount: 27_627,
        failures: [],
      }),
    ).toBe(4_964_000);
  });
});
