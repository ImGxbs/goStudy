import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import type { Question, Subject } from "@study-platform/core";

import {
  buildSeedBank,
  decodeQuestionSeedPart,
  isSeedQuestionId,
  loadQuestionSeedCandidates,
  loadSeedChunkWithRetry,
  mergeBankPool,
  QUESTION_SEED_COUNT,
  QUESTION_SEED_OFFICIAL_COUNT,
  QUESTION_SEED_UNOFFICIAL_COUNT,
  seedBancaCode,
  seedCandidateToCandidate,
  SEED_SUBJECT_NAMES,
  type SeedCandidate,
} from "./question-seed-logic";

const seedCandidate = (overrides: Partial<SeedCandidate> = {}): SeedCandidate => ({
  providerId: "expanded-bank",
  externalId: "expanded:etec-2024-1",
  type: "multiple_choice",
  prompt: "Quanto é 2 + 2?",
  difficulty: "easy",
  payload: { options: ["3", "4"], correctIndex: 1 },
  attribution: "ETEC 2024",
  license: "Banco de Questões (bsvaz) · prova oficial",
  sourceUrl: "https://example.org/prova.pdf",
  bancaNome: "ETEC",
  year: 2024,
  subjects: ["matematica"],
  area: null,
  provenanceTier: "official",
  sourceName: "ETEC",
  catalogSubjectId: null,
  provenanceNote: null,
  ...overrides,
});

const subject = (id: string, name: string): Subject => ({
  id,
  profileId: "profile-1",
  categoryId: null,
  name,
  colorToken: null,
  icon: null,
  sortOrder: 0,
  archivedAt: null,
  isFavorite: false,
  createdAt: "2026-12-24T00:00:00.000Z",
  updatedAt: "2026-12-24T00:00:00.000Z",
  deletedAt: null,
  originDeviceId: "device-1",
});

describe("decodeQuestionSeedPart", () => {
  it("round-trips a gzip+base64 tuple part", () => {
    const tuple = [
      0,
      "expanded:etec-2024-1",
      0,
      "Quanto é 2 + 2?",
      0,
      ["3", "4", 1],
      "ETEC 2024",
      2,
      "https://example.org/prova.pdf",
      "ETEC",
      2024,
      "matematica",
      null,
      0,
      "ETEC",
      null,
      null,
    ];
    const gz = gzipSync(Buffer.from(JSON.stringify(tuple)));
    const decoded = decodeQuestionSeedPart(gz.toString("base64"));
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.externalId).toBe("expanded:etec-2024-1");
    expect(decoded[0]?.payload).toEqual({ options: ["3", "4"], correctIndex: 1 });
    expect(decoded[0]?.provenanceTier).toBe("official");
  });

  it("decodes license index 12 (CEFET-MG didactic reproduction) and quarantines 13", () => {
    const tupleWithLicense = (license: number) => [
      0,
      "expanded:cefetmg-2025-q001",
      0,
      "Questão oficial do CEFET-MG 2025?",
      0,
      ["A", "B", "C", "D", 0],
      "CEFET-MG 2025",
      license,
      "https://example.org/cefetmg-2025.pdf",
      "CEFET-MG",
      2025,
      "portugues",
      null,
      0,
      "CEFET-MG",
      null,
      null,
    ];
    const decoded = decodeQuestionSeedPart(
      gzipSync(Buffer.from(JSON.stringify(tupleWithLicense(12)))).toString("base64"),
    );
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.license).toContain("CEFET-MG");
    expect(decoded[0]?.license).toContain("fins didáticos");
    // Unknown future indices quarantine, never decode with a
    // guessed license — this is also why installed 0.4 (which
    // stops at index 11) rejects a pack carrying index 12.
    expect(
      decodeQuestionSeedPart(
        gzipSync(Buffer.from(JSON.stringify(tupleWithLicense(13)))).toString("base64"),
      ),
    ).toHaveLength(0);
  });

  it("decodes tuple field 19 area-only as restrictedSurface", () => {
    const tuple = [
      0,
      "expanded:enem-inep-2019-d1-azul-q061",
      0,
      "Texto da questão de humanas?",
      1,
      ["A", "B", 0],
      "ENEM 2019",
      2,
      null,
      "ENEM",
      2019,
      "area-ciencias-humanas",
      "ciencias_humanas",
      0,
      "ENEM",
      null,
      "disciplina não provada",
      null,
      "area-only",
    ];
    const gz = gzipSync(Buffer.from(JSON.stringify(tuple)));
    const decoded = decodeQuestionSeedPart(gz.toString("base64"));
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.restrictedSurface).toBe(true);
    expect(seedCandidateToCandidate(decoded[0]!).restrictedSurface).toBe(true);
  });
});

describe("annulled seed rows (past exams 2026-12-26)", () => {
  const annulledTuple = (correctIndex: unknown, flag: unknown) => [
    4,
    "official:etec-2020-2020/1-q23-abc",
    0,
    "Questão anulada pela banca no gabarito retificado?",
    0,
    ["A", "B", "C", "D", "E", correctIndex],
    "ETEC 2020/1",
    4,
    "https://example.org/prova.pdf",
    "ETEC",
    2020,
    "matematica",
    "matematica",
    0,
    "ETEC",
    null,
    "questão anulada oficialmente, sem gabarito",
    null,
    null,
    flag,
  ];

  it("decodes field 20 annulled with a null correctIndex, never a fake key", () => {
    const gz = gzipSync(Buffer.from(JSON.stringify(annulledTuple(null, "annulled"))));
    const decoded = decodeQuestionSeedPart(gz.toString("base64"));
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.annulled).toBe(true);
    expect(decoded[0]?.payload).toEqual({
      options: ["A", "B", "C", "D", "E"],
      correctIndex: null,
    });
    expect(seedCandidateToCandidate(decoded[0]!).annulled).toBe(true);
  });

  it("rejects flag/key mismatches instead of inventing a gabarito", () => {
    for (const tuple of [annulledTuple(2, "annulled"), annulledTuple(null, null)]) {
      const gz = gzipSync(Buffer.from(JSON.stringify(tuple)));
      expect(decodeQuestionSeedPart(gz.toString("base64"))).toHaveLength(0);
    }
  });

  it("quarantines an option past the schema limit instead of killing materialization", () => {
    // Regression (2026-12-26): ENEM Q45 options swallowed the
    // redação instructions (2.8k-4.2k chars > optionText max
    // 2000), createQuestion threw, and the whole booklet failed
    // to open. Decode must reject such a row up front.
    const tuple = [
      4,
      "official:enem-inep-2022-d1-azul-q045-test",
      0,
      "Questão de artes?",
      0,
      ["A", "B", "C", "D", "E".repeat(2_001), 4],
      "ENEM 2022",
      5,
      "https://example.org/prova.pdf",
      "ENEM",
      2022,
      "artes",
      null,
      0,
      "ENEM",
      null,
      null,
    ];
    const gz = gzipSync(Buffer.from(JSON.stringify(tuple)));
    expect(decodeQuestionSeedPart(gz.toString("base64"))).toHaveLength(0);
  });

  it("keeps annulled slots out of the virtual bank and merged pool", () => {
    const bank = buildSeedBank({
      candidates: [
        seedCandidate(),
        seedCandidate({
          externalId: "official:etec-2020-2020/1-q23-abc",
          prompt: "Questão anulada pela banca no gabarito retificado?",
          payload: { options: ["A", "B", "C", "D", "E"], correctIndex: null },
          annulled: true,
        }),
      ],
      subjects: [subject("s-mat", "Matemática")],
      localQuestions: [],
      profileId: "profile-1",
    });
    expect(bank.questions).toHaveLength(1);
    const localAnnulled = {
      id: "local-annulled",
      type: "multiple_choice",
      payload: { options: ["A", "B"], correctIndex: null },
    } as unknown as Question;
    expect(mergeBankPool([localAnnulled], bank.questions)).toHaveLength(1);
  });
});

describe("seed chunk gzip integrity", () => {
  // Regression (2026-12-25): chunk-0 shipped truncated — its gzip
  // trailer (CRC32 + ISIZE) and the deflate stream tail were cut,
  // so a strict gunzip failed with "unexpected end of file" while
  // the runtime inflateRaw (trailer-blind) masked it. Every chunk
  // must survive a full gunzip, trailer included.
  it("every chunk gunzips whole, trailer included", { timeout: 30_000 }, async () => {
    const { gunzipSync } = await import("node:zlib");
    const loaders = [
      () => import("./question-seed/chunk-0"),
      () => import("./question-seed/chunk-1"),
      () => import("./question-seed/chunk-2"),
      () => import("./question-seed/chunk-3"),
      () => import("./question-seed/chunk-4"),
      () => import("./question-seed/chunk-5"),
      () => import("./question-seed/chunk-6"),
      () => import("./question-seed/chunk-7"),
      () => import("./question-seed/chunk-8"),
      () => import("./question-seed/chunk-9"),
      () => import("./question-seed/chunk-10"),
      () => import("./question-seed/chunk-11"),
      () => import("./question-seed/chunk-12"),
      () => import("./question-seed/chunk-13"),
      () => import("./question-seed/chunk-14"),
      () => import("./question-seed/chunk-15"),
      () => import("./question-seed/chunk-16"),
      () => import("./question-seed/chunk-17"),
    ];
    let totalRows = 0;
    for (const load of loaders) {
      const chunk = Object.values(await load())[0] as string;
      const raw = gunzipSync(Buffer.from(chunk, "base64")).toString("utf8");
      const rows = raw.split("\n").filter(Boolean);
      for (const row of rows) JSON.parse(row);
      totalRows += rows.length;
    }
    expect(totalRows).toBe(QUESTION_SEED_COUNT);
  });
});

describe("embedded seed", () => {
  it("ships the full gated bank in-app", { timeout: 30_000 }, async () => {
    const candidates = await loadQuestionSeedCandidates();
    expect(candidates).toHaveLength(QUESTION_SEED_COUNT);
    expect(candidates.filter((c) => c.provenanceTier === "official")).toHaveLength(
      QUESTION_SEED_OFFICIAL_COUNT,
    );
    expect(candidates.filter((c) => c.provenanceTier === "unofficial")).toHaveLength(
      QUESTION_SEED_UNOFFICIAL_COUNT,
    );
    expect(QUESTION_SEED_OFFICIAL_COUNT + QUESTION_SEED_UNOFFICIAL_COUNT).toBe(QUESTION_SEED_COUNT);
    // Final audit 2026-12-24: no stem-less "Valor: 0,x" IME rows,
    // no literal texto-base markers, no "?" bullet alternatives.
    expect(candidates.filter((c) => /^\s*Valor:\s*[\d.,]+\s*$/i.test(c.prompt))).toHaveLength(0);
    expect(candidates.filter((c) => c.prompt.includes("\\t/"))).toHaveLength(0);
    expect(
      candidates.filter(
        (c) =>
          c.type === "multiple_choice" &&
          (c.payload as { options: string[] }).options.some((o) => /^\?[A-Za-zÀ-ÿ0-9]/.test(o)),
      ),
    ).toHaveLength(0);
    // Figure rescue: every image ref is a root-hosted https WebP
    // with declared dimensions, deduped within its row (shared
    // texto-base figures across rows are the only repeats).
    const imageRefs = candidates.flatMap((c) => {
      const urls = [...c.prompt.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)].map((m) => ({
        alt: m[1] ?? "",
        url: m[2] ?? "",
      }));
      expect(new Set(urls.map((u) => u.url)).size).toBe(urls.length);
      return urls;
    });
    expect(imageRefs).toHaveLength(7843);
    expect(new Set(imageRefs.map((u) => u.url)).size).toBe(7098);
    expect(
      imageRefs.every(
        (u) =>
          /^figura\|\d+x\d+$/.test(u.alt) &&
          /^https:\/\/raw\.githubusercontent\.com\/ImGxbs\/goStudy\/main\/[0-9a-f]{64}\.webp$/.test(
            u.url,
          ),
      ),
    ).toBe(true);
    expect(candidates.filter((c) => c.prompt.includes("![")).length).toBe(6192);
    expect(
      candidates
        .filter((c) => c.provenanceTier === "unofficial")
        .every((c) => c.sourceName !== null),
    ).toBe(true);
    // No figure-dependent questions in the seed: zero preinstalled
    // images (within the <=100 budget), figures stay on demand.
    expect(candidates.every((c) => !c.prompt.includes("![ "))).toBe(true);
    // Formatting audit 2026-12-24: no merged/contaminated rows ship.
    expect(candidates.filter((c) => c.merged)).toHaveLength(0);
    expect(
      candidates.filter((c) => {
        if (c.type !== "multiple_choice") return false;
        const options = (c.payload as { options: string[] }).options;
        const seen = new Set(options.map((o) => o.trim().toLowerCase().replace(/\s+/g, " ")));
        return seen.size !== options.length;
      }),
    ).toHaveLength(0);
    expect(
      candidates.filter(
        (c) =>
          c.type === "multiple_choice" &&
          (c.payload as { options: string[] }).options.some((o) =>
            // Legitimate cross-reference ("maior que o da
            // questão 22", UPE 2013 SSA3 dia2 Q23) is not a
            // swallowed neighbour heading.
            /\bquest[aã]o\s*0*\d{1,3}\b/i.test(
              o.replace(/\b(?:na|da|a)\s+\*{0,2}quest[aã]o\s*\(?\s*0*\d{1,3}\s*\)?\*{0,2}/gi, ""),
            ),
          ),
      ),
    ).toHaveLength(0);
  });

  it(
    "ships no unclassified (geral) questions; vestibulinho pool is subject-classified",
    { timeout: 30_000 },
    async () => {
      const candidates = await loadQuestionSeedCandidates();
      expect(candidates.filter((c) => c.subjects[0] === "geral")).toHaveLength(0);
      const vestibulinhoBancas = new Set([
        "ETEC",
        "COTUCA",
        "COTIL",
        "Colégio Pedro II",
        "CEFET-MG",
        "IFES",
        "IFSC",
        "IFFar",
        "IFPA",
        "IFG",
        "IFPE",
      ]);
      const pool = candidates.filter(
        (c) => c.bancaNome !== null && vestibulinhoBancas.has(c.bancaNome),
      );
      // 2,096 before the 2026-12-24 formatting audit quarantine;
      // +4 figure-rescue reinstatements (COTUCA 3, COTIL 1) same day;
      // -19 support-text quarantine (112 seed-wide), then -61 more
      // from the full-seed classifier audit (900 seed-wide);
      // -64 figure-dependency quarantine 2026-12-25 (459 seed-wide),
      // then +63 rescued back the same evening (IFES annulled stays out).
      // +125 priority past exams 2026-12-26: ETEC 2025/1-2027/1
      // completed 50/50 (75 partial rows replaced by 200).
      // +735 remaining ETEC editions same day: 21 booklets
      // completed (305 partial rows replaced by 1,040 slots).
      // +375 COTUCA booklets completed 2026-12-26: 17 editions
      // (225 partial rows replaced by 600 slots).
      // +274 COTIL booklets completed 2026-12-26: 8 editions
      // (110 partial rows replaced by 384 slots).
      expect(pool).toHaveLength(2843);
      // ETEC-own: 380 after subject audit, +125 priority
      // booklets, +735 remaining editions (2026-12-26).
      expect(pool.filter((c) => c.bancaNome === "ETEC")).toHaveLength(1240);
      expect(pool.every((c) => c.provenanceTier === "official")).toBe(true);
      const bySubject = new Map<string, number>();
      for (const entry of pool) {
        const key =
          entry.subjects[0] === "literatura"
            ? "portugues"
            : ["fisica", "quimica", "biologia"].includes(entry.subjects[0]!)
              ? "ciencias"
              : entry.subjects[0]!;
        bySubject.set(key, (bySubject.get(key) ?? 0) + 1);
      }
      // Subject audit 2026-12-24 gates: every shipped subject is a
      // known label, and MMMLU economics never files under
      // Administração again (618 rows moved to Economia).
      const known = new Set(Object.keys(SEED_SUBJECT_NAMES));
      const all = await loadQuestionSeedCandidates();
      expect(all.every((c) => known.has(c.subjects[0]!))).toBe(true);
      expect(all.filter((c) => c.subjects[0] === "economia")).toHaveLength(618);
      expect(
        all.filter(
          (c) =>
            c.subjects[0] === "administracao" && /macroeconomics|microeconomics/.test(c.externalId),
        ),
      ).toHaveLength(0);
      // Every simulado/Fixação subject has a real pool now (História
      // and Geografia were 22/23 classified before classification).
      expect(bySubject.get("portugues") ?? 0).toBeGreaterThan(200);
      expect(bySubject.get("matematica") ?? 0).toBeGreaterThan(350);
      expect(bySubject.get("ciencias") ?? 0).toBeGreaterThan(400);
      expect(bySubject.get("historia") ?? 0).toBeGreaterThan(40);
      expect(bySubject.get("geografia") ?? 0).toBeGreaterThan(40);
    },
  );

  it(
    "idea 8 recovery: exact grouped OAB, restricted area-only, ENCCEJA EF",
    { timeout: 30_000 },
    async () => {
      const candidates = await loadQuestionSeedCandidates();
      const bySubject = new Map<string, number>();
      for (const candidate of candidates) {
        bySubject.set(candidate.subjects[0]!, (bySubject.get(candidate.subjects[0]!) ?? 0) + 1);
      }
      // 8 grouped OAB seed-only subjects (397; 2 low-confidence stay out).
      expect(bySubject.get("etica-profissional")).toBe(54);
      expect(bySubject.get("direito-processual-civil")).toBe(43);
      expect(bySubject.get("direito-processual-penal")).toBe(72);
      expect(bySubject.get("direito-do-trabalho")).toBe(39);
      expect(bySubject.get("direito-empresarial")).toBe(36);
      expect(bySubject.get("direito-tributario-financeiro")).toBe(42);
      expect(bySubject.get("direitos-especiais")).toBe(102);
      expect(bySubject.get("filosofia-do-direito")).toBe(9);
      const oab = candidates.filter((c) => c.bancaNome === "OAB/FGV");
      expect(oab).toHaveLength(783 + 397);
      expect(
        oab
          .filter((c) => c.provenanceNote?.includes("Recuperação ideia 8"))
          .every((c) => /disciplina OAB [a-z-]+ provada/.test(c.provenanceNote ?? "")),
      ).toBe(true);
      expect(candidates.some((c) => c.externalId === "oab:2011-04_14")).toBe(false);
      expect(candidates.some((c) => c.externalId === "oab:2021-02-78")).toBe(false);
      // Restricted area-only: 274 (ENCCEJA EM 8 + UnB 266; the 35
      // ENEM area-only rows were replaced by complete ENEM
      // booklets 2026-12-26), grouped by proven area.
      const restricted = candidates.filter((c) => c.restrictedSurface);
      expect(restricted).toHaveLength(274);
      expect(restricted.filter((c) => c.bancaNome === "ENEM")).toHaveLength(0);
      expect(restricted.filter((c) => c.bancaNome === "ENCCEJA")).toHaveLength(8);
      expect(restricted.filter((c) => c.bancaNome === "UnB")).toHaveLength(266);
      expect(bySubject.get("area-linguagens") ?? 0).toBe(0);
      expect(bySubject.get("area-ciencias-humanas") ?? 0).toBe(0);
      expect(bySubject.get("area-ciencias-natureza")).toBe(8);
      expect(bySubject.get("area-unb-humanidades")).toBe(151);
      expect(bySubject.get("area-unb-natureza-matematica")).toBe(115);
      expect(restricted.every((c) => c.subjects[0]!.startsWith("area-"))).toBe(true);
      expect(restricted.every((c) => c.catalogSubjectId === null)).toBe(true);
      // ENCCEJA EF Ciências unconditional: 313 + 5; +30 priority
      // ETEC booklets and +232 remaining ETEC editions (EF
      // ciencias primary) 2026-12-26; +183 COTUCA ciencias-range
      // slots net of the partial rows they replaced, same day;
      // +89 COTIL ciencias-primary slots net of partials, same day.
      expect(bySubject.get("ciencias")).toBe(852);
    },
  );
});

describe("priority past exams completed 2026-12-26", () => {
  it("ships ETEC 2025/1-2027/1 as complete 50/50 booklets", async () => {
    const candidates = await loadQuestionSeedCandidates();
    for (const edition of ["2027/1", "2026/2", "2026/1", "2025/1"]) {
      const rows = candidates.filter((c) =>
        c.externalId.startsWith(`official:etec-${edition.slice(0, 4)}-${edition}-q`),
      );
      const numbers = rows
        .map((c) => Number(c.externalId.match(/-q(\d+)-/)?.[1]))
        .sort((a, b) => a - b);
      expect(numbers).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
      expect(rows.every((c) => c.provenanceTier === "official")).toBe(true);
      expect(
        rows.every(
          (c) =>
            c.type === "multiple_choice" &&
            (c.payload as { options: string[] }).options.length === 5,
        ),
      ).toBe(true);
    }
  }, 60_000);
});

describe("remaining ETEC exams completed 2026-12-26", () => {
  it("ships all 25 ETEC editions complete (24x50 + 2023/1 40)", async () => {
    const candidates = await loadQuestionSeedCandidates();
    const etec = candidates.filter((c) => c.bancaNome === "ETEC");
    expect(etec).toHaveLength(1240);
    const byEdition = new Map<string, number[]>();
    for (const candidate of etec) {
      const match = candidate.externalId.match(/etec-(\d{4})-(\d{4})\/([12])-q(\d+)-/);
      expect(match).not.toBeNull();
      const edition = `${match![2]}/${match![3]}`;
      byEdition.set(edition, [...(byEdition.get(edition) ?? []), Number(match![4])]);
    }
    expect(byEdition.size).toBe(25);
    for (const [edition, numbers] of byEdition) {
      const expected = edition === "2023/1" ? 40 : 50;
      expect(
        numbers.sort((a, b) => a - b),
        edition,
      ).toEqual(Array.from({ length: expected }, (_, i) => i + 1));
    }
    // Exactly three annulled slots, with no gabarito.
    const annulled = etec.filter((c) => c.annulled);
    expect(annulled.map((c) => c.externalId.replace(/-[a-z0-9]+$/, "")).sort()).toEqual([
      "official:etec-2017-2017/2-q30",
      "official:etec-2017-2017/2-q31",
      "official:etec-2020-2020/1-q23",
    ]);
    expect(
      annulled.every(
        (c) =>
          c.type === "multiple_choice" &&
          (c.payload as { correctIndex: number | null }).correctIndex === null,
      ),
    ).toBe(true);
  }, 60_000);
});

describe("ETEC booklet emphasis recovered 2026-12-26", () => {
  it("carries bold/italic/underline as printed in the official cadernos", async () => {
    const candidates = await loadQuestionSeedCandidates();
    const etec = candidates.filter((c) => c.bancaNome === "ETEC");
    const textOf = (c: (typeof etec)[number]) =>
      [c.prompt, ...(c.payload as { options: string[] }).options].join("\n");
    // Recovered from the official PDFs (span fonts + drawn
    // underline lines aligned onto the editorial text; plain text
    // unchanged). Before: 54/1,240 questions carried any bold.
    const bold = etec.filter((c) => /\*\*[^*\n]+\*\*|<b>/.test(textOf(c)));
    const italic = etec.filter((c) => /(?<![\w*])\*[^*\n]+\*(?![\w*])|<i>/.test(textOf(c)));
    const underline = etec.filter((c) => textOf(c).includes("<u>"));
    expect(bold.length).toBeGreaterThan(400);
    expect(italic.length).toBeGreaterThan(200);
    expect(underline.length).toBeGreaterThan(30);
    // Known printed emphasis, checked against the cadernos:
    // 2026/1 Q8 bold lead + underlined pronoun; 2024/1 Q19-21
    // underlined sentence; 2013/1 italic source credit.
    const q = (edition: string, number: number) =>
      etec.find((c) =>
        c.externalId.startsWith(`official:etec-${edition.slice(0, 4)}-${edition}-q${number}-`),
      );
    expect(q("2026/1", 8)?.prompt).toContain("**Certa manhã**");
    expect(q("2026/1", 8)?.prompt).toContain("<u>eles</u>");
    expect(q("2024/1", 19)?.prompt).toContain("<u>Sei também que se formos");
    expect(q("2013/1", 2)?.prompt).toMatch(/\*Fundação Pró-Sangue/);
  }, 60_000);
});

describe("buildSeedBank", () => {
  it("maps to local subjects, aliases EF sciences, synthesizes the rest", () => {
    const bank = buildSeedBank({
      candidates: [
        seedCandidate(),
        seedCandidate({
          externalId: "expanded:fis-1",
          subjects: ["fisica"],
          prompt: "Um corpo em movimento uniforme percorre quanto em 2 horas?",
        }),
        seedCandidate({
          externalId: "expanded:his-1",
          subjects: ["historia"],
          prompt: "Em que ano ocorreu a Proclamação da República no Brasil?",
        }),
      ],
      subjects: [subject("s-mat", "Matemática"), subject("s-cie", "Ciências")],
      localQuestions: [],
      profileId: "profile-1",
    });
    expect(bank.questions).toHaveLength(3);
    expect(bank.questions[0]?.subjectId).toBe("s-mat");
    expect(bank.questions[1]?.subjectId).toBe("s-cie");
    expect(bank.subjects.map((entry) => entry.name)).toEqual(["História"]);
    expect(bank.questions.every((question) => isSeedQuestionId(question.id))).toBe(true);
  });

  it("groups restricted rows under the proven area, not the guessed subject", () => {
    const bank = buildSeedBank({
      candidates: [
        seedCandidate({
          externalId: "expanded:enem-inep-2019-d1-azul-q061",
          subjects: ["filosofia"],
          area: "ciencias_humanas",
          restrictedSurface: true,
          prompt: "Questão interdisciplinar de ciências humanas do ENEM?",
        }),
      ],
      subjects: [subject("s-fil", "Filosofia")],
      localQuestions: [],
      profileId: "profile-1",
    });
    expect(bank.questions).toHaveLength(1);
    expect(bank.questions[0]?.subjectId).not.toBe("s-fil");
    expect(bank.subjects.map((entry) => entry.name)).toEqual(["Ciências Humanas (área)"]);
  });

  it("excludes candidates already saved locally (no double count)", () => {
    const local = {
      id: "local-1",
      explanation: "ETEC 2024 · Banco\nref:expanded:etec-2024-1",
    } as Question;
    const bank = buildSeedBank({
      candidates: [seedCandidate()],
      subjects: [subject("s-mat", "Matemática")],
      localQuestions: [local],
      profileId: "profile-1",
    });
    expect(bank.questions).toHaveLength(0);
    expect(mergeBankPool([local], bank.questions)).toHaveLength(1);
  });

  it("rehydrates candidates with provenance for the save path", () => {
    const candidate = seedCandidateToCandidate(seedCandidate());
    expect(candidate.externalId).toBe("expanded:etec-2024-1");
    expect(candidate.provenanceTier).toBe("official");
    expect(candidate.hasImages).toBe(false);
    expect(candidate.banca).toBe("etec");
    expect(seedBancaCode(seedCandidate({ bancaNome: "CEFET-MG" }))).toBe("cefetmg");
    expect(seedBancaCode(seedCandidate({ bancaNome: null }))).toBeNull();
  });
});

describe("loadSeedChunkWithRetry", () => {
  it("recovers when a chunk import fails transiently (tunnel drop mid-load)", async () => {
    let attempts = 0;
    const delays: number[] = [];
    const loaded = await loadSeedChunkWithRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) throw new Error("Unable to load bundle");
        return { SEED_CHUNK: "ok" };
      },
      [10, 20, 40],
      async (ms) => {
        delays.push(ms);
      },
    );
    expect(loaded).toEqual({ SEED_CHUNK: "ok" });
    expect(attempts).toBe(3);
    expect(delays).toEqual([10, 20]);
  });

  it("rethrows the last error after exhausting retries", async () => {
    let attempts = 0;
    await expect(
      loadSeedChunkWithRetry(
        async () => {
          attempts += 1;
          throw new Error(`fail-${attempts}`);
        },
        [10, 20],
        async () => undefined,
      ),
    ).rejects.toThrow("fail-3");
    expect(attempts).toBe(3);
  });
});
