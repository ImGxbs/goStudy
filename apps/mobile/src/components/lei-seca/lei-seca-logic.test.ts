import { describe, expect, it } from "vitest";

import { LEI_SECA_ARTICLES } from "../../content/slice6-logic";
import {
  EMPTY_LEI_SECA_READING,
  LEI_SECA_FIRST_ARTICLE_ID,
  leiSecaArticleShort,
  leiSecaExcludedTodayIds,
  leiSecaExcerptTeaser,
  leiSecaIsFirstUse,
  leiSecaNextUnread,
  leiSecaProgressByLaw,
  leiSecaSessionSize,
  leiSecaTrainableToday,
  leiSecaTrainingSession,
  markLeiSecaRead,
  parseLeiSecaReading,
  resolveLeiSecaArticleOfDay,
  type LeiSecaReadingState,
} from "./lei-seca-logic";

const TODAY = "2026-12-29";
const YESTERDAY = "2026-12-28";
const TOMORROW = "2026-12-30";

const state = (read: Record<string, string>, hero: LeiSecaReadingState["hero"] = null) => ({
  read,
  hero,
});

describe("lei seca B+ law groups + progress", () => {
  it("groups the 16 official articles by law: CF 6, CP 4, CC 4, Leis 2", () => {
    const progress = leiSecaProgressByLaw(EMPTY_LEI_SECA_READING);
    expect(progress.map((law) => [law.id, law.total, law.read])).toEqual([
      ["constituicao", 6, 0],
      ["penal", 4, 0],
      ["civil", 4, 0],
      ["leis", 2, 0],
    ]);
    expect(progress.reduce((sum, law) => sum + law.total, 0)).toBe(16);
  });

  it("derives read progress per law from the record only", () => {
    const progress = leiSecaProgressByLaw(
      state({ "cf-art5-caput": YESTERDAY, "cf-art37-caput": TODAY, "cc-art186": TODAY }),
    );
    expect(progress.map((law) => law.read)).toEqual([2, 0, 1, 0]);
  });
});

describe("lei seca B+ article of the day", () => {
  it("first use starts at CF art. 5º and pins it for the day", () => {
    expect(leiSecaIsFirstUse(EMPTY_LEI_SECA_READING)).toBe(true);
    const { article, pinnedState } = resolveLeiSecaArticleOfDay(EMPTY_LEI_SECA_READING, TODAY);
    expect(article.id).toBe(LEI_SECA_FIRST_ARTICLE_ID);
    expect(pinnedState?.hero).toEqual({ dateKey: TODAY, articleId: LEI_SECA_FIRST_ARTICLE_ID });
  });

  it("rotates deterministically by date among unread articles", () => {
    const read = { "cf-art5-caput": YESTERDAY, "cf-art1": YESTERDAY };
    const a = resolveLeiSecaArticleOfDay(state(read), TODAY).article;
    const b = resolveLeiSecaArticleOfDay(state(read), TODAY).article;
    expect(a.id).toBe(b.id);
    expect(read).not.toHaveProperty(a.id);
  });

  it("a pinned hero stays all day even after being read", () => {
    const pinned = state(
      { "cf-art37-caput": TODAY },
      { dateKey: TODAY, articleId: "cf-art37-caput" },
    );
    const { article, pinnedState } = resolveLeiSecaArticleOfDay(pinned, TODAY);
    expect(article.id).toBe("cf-art37-caput");
    expect(pinnedState).toBeNull();
  });

  it("with everything read, the hero still resolves (rereading)", () => {
    const all = Object.fromEntries(LEI_SECA_ARTICLES.map((a) => [a.id, YESTERDAY]));
    const { article } = resolveLeiSecaArticleOfDay(state(all), TODAY);
    expect(LEI_SECA_ARTICLES.map((a) => a.id)).toContain(article.id);
    expect(leiSecaNextUnread(state(all))).toBeNull();
  });
});

describe("lei seca B+ next unread", () => {
  it("picks the first unread in pack order, skipping the hero", () => {
    const s = state({ "cf-art1": YESTERDAY });
    expect(leiSecaNextUnread(s)?.id).toBe("cf-art5-caput");
    expect(leiSecaNextUnread(s, "cf-art5-caput")?.id).toBe("cf-art5-ii");
  });
});

describe("lei seca B+ anti-spoiler", () => {
  it("excludes today's reads and the hero today; both return another day", () => {
    const s = state({ "cf-art37-caput": TODAY, "cp-art1": YESTERDAY });
    expect(leiSecaExcludedTodayIds(s, TODAY, "cf-art5-caput")).toEqual([
      "cf-art5-caput",
      "cf-art37-caput",
    ]);
    // Tomorrow the same record excludes only tomorrow's hero.
    expect(leiSecaExcludedTodayIds(s, TOMORROW, "cc-art1")).toEqual(["cc-art1"]);
    expect(leiSecaTrainableToday(s, TOMORROW, "cc-art1").map((a) => a.id)).toContain(
      "cf-art37-caput",
    );
  });

  it("session of 10 never contains a read-today or hero article", () => {
    const s = state({ "cf-art37-caput": TODAY, "lei9784-art2": TODAY });
    const exercises = leiSecaTrainingSession({
      seed: "seed-1",
      state: s,
      dateKey: TODAY,
      heroArticleId: "cf-art5-caput",
    });
    expect(exercises).toHaveLength(10);
    const ids = exercises.map((exercise) => exercise.articleId);
    expect(ids).not.toContain("cf-art37-caput");
    expect(ids).not.toContain("lei9784-art2");
    expect(ids).not.toContain("cf-art5-caput");
    // The 3 deterministic kinds keep rotating.
    expect(new Set(exercises.map((exercise) => exercise.kind))).toEqual(
      new Set(["cloze", "true_false", "matching"]),
    );
  });

  it("session size is honest when today's reading shrinks the pool", () => {
    const readToday = Object.fromEntries(LEI_SECA_ARTICLES.slice(0, 9).map((a) => [a.id, TODAY]));
    const s = state(readToday);
    // 16 - 9 read today - hero (unread) = 6 trainable.
    expect(leiSecaSessionSize(s, TODAY, "cc-art927")).toBe(6);
    expect(
      leiSecaTrainingSession({ seed: "s", state: s, dateKey: TODAY, heroArticleId: "cc-art927" }),
    ).toHaveLength(6);
  });

  it("law session trains the law minus today's reads, count said honestly", () => {
    const s = state({ "cp-art1": TODAY });
    expect(leiSecaSessionSize(s, TODAY, "cf-art5-caput", "penal")).toBe(3);
    const exercises = leiSecaTrainingSession({
      seed: "s",
      state: s,
      dateKey: TODAY,
      heroArticleId: "cf-art5-caput",
      lawId: "penal",
    });
    expect(exercises.map((e) => e.articleId).sort()).toEqual(["cp-art13", "cp-art18", "cp-art23"]);
    // Constituição law session can reach 6, Leis at most 2.
    expect(leiSecaSessionSize(EMPTY_LEI_SECA_READING, TODAY, "cp-art1", "constituicao")).toBe(6);
    expect(leiSecaSessionSize(EMPTY_LEI_SECA_READING, TODAY, "cp-art1", "leis")).toBe(2);
  });
});

describe("lei seca B+ reading record", () => {
  it("marks read with the date; rereading another day moves it", () => {
    const once = markLeiSecaRead(EMPTY_LEI_SECA_READING, "cf-art37-caput", TODAY);
    expect(once.read).toEqual({ "cf-art37-caput": TODAY });
    const again = markLeiSecaRead(once, "cf-art37-caput", TOMORROW);
    expect(again.read).toEqual({ "cf-art37-caput": TOMORROW });
    expect(markLeiSecaRead(once, "unknown-id", TODAY)).toBe(once);
  });

  it("parses tolerantly: unknown ids and bad dates drop", () => {
    expect(parseLeiSecaReading(null)).toEqual(EMPTY_LEI_SECA_READING);
    expect(parseLeiSecaReading("not json")).toEqual(EMPTY_LEI_SECA_READING);
    expect(
      parseLeiSecaReading(
        JSON.stringify({
          read: { "cf-art1": TODAY, nope: TODAY, "cp-art1": "29/12/2026" },
          hero: { dateKey: TODAY, articleId: "cf-art37-caput" },
        }),
      ),
    ).toEqual({
      read: { "cf-art1": TODAY },
      hero: { dateKey: TODAY, articleId: "cf-art37-caput" },
    });
  });
});

describe("lei seca B+ labels", () => {
  it("shortens article labels and teases the excerpt on a word boundary", () => {
    const art37 = LEI_SECA_ARTICLES.find((a) => a.id === "cf-art37-caput")!;
    expect(leiSecaArticleShort(art37)).toBe("Art. 37");
    const teaser = leiSecaExcerptTeaser(art37);
    expect(teaser.endsWith("…")).toBe(true);
    expect(teaser.length).toBeLessThanOrEqual(97);
    const short = LEI_SECA_ARTICLES.find((a) => a.id === "cc-art1")!;
    expect(leiSecaExcerptTeaser(short)).toBe(short.excerpt);
  });
});
