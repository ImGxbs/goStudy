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
    expect(imageRefs).toHaveLength(653);
    expect(new Set(imageRefs.map((u) => u.url)).size).toBe(623);
    expect(
      imageRefs.every(
        (u) =>
          /^figura\|\d+x\d+$/.test(u.alt) &&
          /^https:\/\/raw\.githubusercontent\.com\/ImGxbs\/goStudy\/main\/[0-9a-f]{64}\.webp$/.test(
            u.url,
          ),
      ),
    ).toBe(true);
    expect(candidates.filter((c) => c.prompt.includes("!["))).toHaveLength(607);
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
            /\bquest[aã]o\s*0*\d{1,3}\b/i.test(o),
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
      expect(pool).toHaveLength(1334);
      // ETEC-own: 853, +16 prior-audit figure rescue = 869.
      expect(pool.filter((c) => c.bancaNome === "ETEC")).toHaveLength(380);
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
      // Restricted area-only: 309 (ENEM 35 + ENCCEJA EM 8 + UnB 266),
      // grouped by proven area, never by guessed discipline.
      const restricted = candidates.filter((c) => c.restrictedSurface);
      expect(restricted).toHaveLength(309);
      expect(restricted.filter((c) => c.bancaNome === "ENEM")).toHaveLength(35);
      expect(restricted.filter((c) => c.bancaNome === "ENCCEJA")).toHaveLength(8);
      expect(restricted.filter((c) => c.bancaNome === "UnB")).toHaveLength(266);
      expect(bySubject.get("area-linguagens")).toBe(2);
      expect(bySubject.get("area-ciencias-humanas")).toBe(24);
      expect(bySubject.get("area-ciencias-natureza")).toBe(17);
      expect(bySubject.get("area-unb-humanidades")).toBe(151);
      expect(bySubject.get("area-unb-natureza-matematica")).toBe(115);
      expect(restricted.every((c) => c.subjects[0]!.startsWith("area-"))).toBe(true);
      expect(restricted.every((c) => c.catalogSubjectId === null)).toBe(true);
      // ENCCEJA EF Ciências unconditional: 313 + 5.
      expect(bySubject.get("ciencias")).toBe(318);
    },
  );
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
