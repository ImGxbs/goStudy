import { describe, expect, it } from "vitest";

import type { QuestionCandidate } from "@study-platform/discovery";

import {
  FILL_ORDER,
  FIXATION_AI_CAP_MS,
  FIXATION_AI_MAX_CALLS,
  FIXATION_EXPANDED_CAP_MS,
  FIXATION_PREPARE_BUDGET_MS,
  assignExpandedCandidates,
  candidateMaterias,
  groupNoveltyReplacements,
  planExpandedQueries,
  planFixationNeeds,
  planUnofficialFill,
  selectSeedCandidates,
  selectUnofficialSeedCandidates,
  unofficialProvidersForCatalog,
  shouldSkipFixationAi,
  type FillNeed,
} from "./fill-logic";
import { seedCountKey } from "./seed-count-logic";

function need(overrides: Partial<FillNeed> = {}): FillNeed {
  return {
    subjectId: "s-mat",
    subjectName: "Matemática",
    topicId: null,
    topicName: null,
    difficulty: "any",
    count: 5,
    enemDiscipline: "matematica",
    catalogSubjectId: "matematica",
    keyword: null,
    ...overrides,
  };
}

function candidate(overrides: Partial<QuestionCandidate> = {}): QuestionCandidate {
  return {
    providerId: "expanded-bank",
    externalId: "expanded:x",
    type: "multiple_choice",
    prompt: "Considere a função quadrática e determine o vértice da parábola dada.",
    explanation: null,
    difficulty: "medium",
    payload: { options: ["1", "2"], correctIndex: 0 },
    category: "matematica",
    attribution: "FUVEST 2023",
    license: "lic",
    sourceUrl: null,
    hasImages: false,
    banca: "fuvest",
    bancaNome: "FUVEST",
    year: 2023,
    subjects: ["matematica"],
    area: null,
    ...overrides,
  };
}

describe("fill order", () => {
  it("expanded bank first, AI always last", () => {
    expect(FILL_ORDER).toEqual(["expanded", "enem", "unofficial", "opentdb", "ai"]);
    // Official before unofficial before AI (10% AI cap unchanged in service).
    expect(FILL_ORDER[FILL_ORDER.length - 1]).toBe("ai");
  });
});

describe("planExpandedQueries", () => {
  it("fixation plans one targeted mixed-difficulty batch, bank-first need+reserve only", () => {
    const plans = planExpandedQueries(
      "fixation",
      [
        need({ difficulty: "easy", count: 5 }),
        need({ difficulty: "medium", count: 4 }),
        need({ difficulty: "hard", count: 1 }),
      ],
      { seed: "s" },
    );
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ kind: "targeted", materia: "matematica", difficulty: null });
    // Bank-first (Gabriel, 2026-12-23): only the missing 10 are
    // extracted, plus a small dedup reserve — no 45 cache surplus.
    expect(plans[0]!.count).toBe(15);
    expect(plans[0]!.minCount).toBe(12);
    expect(plans[0]!.surplusCap).toBe(5);
    expect(plans[0]!.bancas).toContain("etec");
    expect(plans[0]!.bancas).toContain("ita");
  });

  it("challenge draws hard bancas with the module keyword, no surplus", () => {
    const plans = planExpandedQueries(
      "challenge",
      [need({ difficulty: "hard", count: 10, topicId: "t1", topicName: "Funções" })],
      { seed: "s" },
    );
    expect(plans[0]).toMatchObject({
      kind: "topic",
      difficulty: "hard",
      keyword: "Funções",
      surplusCap: 0,
    });
    expect(plans[0]!.bancas).toContain("ime");
    expect(plans[0]!.bancas).toContain("fuvest");
    expect(plans[0]!.bancas).not.toContain("etec");
  });

  it("simulado uses the track bancas; concursos is military-only", () => {
    const enem = planExpandedQueries("simulado", [need({ count: 40 })], {
      trackId: "enem",
      seed: "s",
    });
    expect(enem[0]!.bancas).toEqual(["enem_inep"]);
    expect(enem[0]!.count).toBe(55);
    const concursos = planExpandedQueries(
      "simulado",
      [need({ catalogSubjectId: "portugues", subjectName: "Português", count: 40 })],
      { trackId: "concursos", seed: "s" },
    );
    expect(concursos[0]!.bancas).toEqual(["espcex", "afa", "escola_naval", "efomm", "epcar"]);
    const fundamental = planExpandedQueries(
      "simulado",
      [need({ catalogSubjectId: "matematica-ef", count: 40 })],
      { trackId: "ensino-fundamental", seed: "s" },
    );
    expect(fundamental[0]!.bancas).toContain("obmep");
    expect(fundamental[0]!.bancas).toContain("etec");
  });

  it("daily draws easy+medium bancas in one bulk batch", () => {
    const plans = planExpandedQueries(
      "daily",
      [need({ difficulty: "easy", count: 4 }), need({ difficulty: "medium", count: 1 })],
      { seed: "daily:2026-12-22" },
    );
    expect(plans).toHaveLength(1);
    expect(plans[0]!.kind).toBe("bulk");
    expect(plans[0]!.bancas).toContain("encceja");
    expect(plans[0]!.bancas).toContain("enem_inep");
    expect(plans[0]!.bancas).not.toContain("ita");
    expect(plans[0]!.seed).toBe("daily:2026-12-22");
  });

  it("vestibulinho goal restricts every mode to the institution pool", () => {
    const efNeed = need({
      catalogSubjectId: "matematica-ef",
      enemDiscipline: null,
      difficulty: "hard",
      count: 10,
      topicId: "t1",
      topicName: "Razão e proporção",
    });
    for (const mode of ["fixation", "daily", "review", "simulado"] as const) {
      const plans = planExpandedQueries(mode, [efNeed], {
        trackId: "vestibulinho-etec",
        seed: "s",
      });
      expect(plans.length, mode).toBeGreaterThan(0);
      for (const plan of plans) {
        expect(plan.bancas[0], mode).toBe("etec");
        expect(plan.bancas, mode).not.toContain("enem_inep");
        expect(plan.bancas, mode).not.toContain("fuvest");
        expect(plan.preferredBancas?.[0], mode).toBe("etec");
      }
    }
    // Desafie-se hard end at fundamental level: pool + OBMEP,
    // never IME/ITA.
    const challenge = planExpandedQueries("challenge", [efNeed], {
      trackId: "vestibulinho-etec",
      seed: "s",
    });
    expect(challenge[0]!.bancas).toContain("etec");
    expect(challenge[0]!.bancas).toContain("obmep");
    expect(challenge[0]!.bancas).not.toContain("ime");
    expect(challenge[0]!.bancas).not.toContain("ita");
    // FAETEC has no own bank: similar pool only.
    const faetec = planExpandedQueries("simulado", [efNeed], {
      trackId: "vestibulinho-faetec",
      seed: "s",
    });
    expect(faetec[0]!.bancas).toContain("etec");
    expect(faetec[0]!.bancas).not.toContain("faetec");
  });

  it("subjects without official coverage plan no query (fall through)", () => {
    const plans = planExpandedQueries(
      "fixation",
      [need({ catalogSubjectId: "direito-penal", subjectName: "Direito Penal" })],
      { seed: "s" },
    );
    expect(plans).toEqual([]);
    expect(planExpandedQueries("review", [need({ count: 0 })], { seed: "s" })).toEqual([]);
  });
});

describe("assignExpandedCandidates", () => {
  it("targeted assignment fills difficulty quotas and caches surplus", () => {
    const needs = [
      need({ difficulty: "easy", count: 1 }),
      need({ difficulty: "medium", count: 1 }),
      need({ difficulty: "hard", count: 1 }),
    ];
    const plan = planExpandedQueries("fixation", needs, { seed: "s" })[0]!;
    const candidates = [
      candidate({ externalId: "expanded:e1", difficulty: "easy" }),
      candidate({ externalId: "expanded:m1", difficulty: "medium" }),
      candidate({ externalId: "expanded:h1", difficulty: "hard" }),
      candidate({ externalId: "expanded:e2", difficulty: "easy" }),
    ];
    const result = assignExpandedCandidates(candidates, needs, plan);
    expect(result.perNeed.get(0)?.map((c) => c.externalId)).toEqual(["expanded:e1"]);
    expect(result.perNeed.get(1)?.map((c) => c.externalId)).toEqual(["expanded:m1"]);
    expect(result.perNeed.get(2)?.map((c) => c.externalId)).toEqual(["expanded:h1"]);
    expect(result.surplus[0]?.candidates.map((c) => c.externalId)).toEqual(["expanded:e2"]);
  });

  it("bulk assignment places candidates in the right subject by materia", () => {
    const needs = [
      need({ count: 2 }),
      need({
        subjectId: "s-his",
        subjectName: "História",
        catalogSubjectId: "historia",
        enemDiscipline: "ciencias-humanas",
        count: 2,
      }),
    ];
    const plan = planExpandedQueries("simulado", needs, { trackId: "vestibulares", seed: "s" })[0]!;
    const candidates = [
      candidate({ externalId: "expanded:mat", subjects: ["matematica"] }),
      candidate({
        externalId: "expanded:his",
        subjects: ["historia"],
        prompt: "Durante o império, a escravidão foi abolida em qual ano do século XIX?",
      }),
      candidate({
        externalId: "expanded:geo",
        subjects: ["geografia"],
        prompt: "O clima equatorial apresenta chuvas abundantes durante todo o ano.",
      }),
    ];
    const result = assignExpandedCandidates(candidates, needs, plan);
    expect(result.perNeed.get(0)?.map((c) => c.externalId)).toEqual(["expanded:mat"]);
    expect(result.perNeed.get(1)?.map((c) => c.externalId)).toEqual(["expanded:his"]);
    expect(result.unassigned).toBe(1);
  });

  it("bulk assignment uses ENEM area plus keyword support", () => {
    const needs = [
      need({
        subjectId: "s-fis",
        subjectName: "Física",
        catalogSubjectId: "fisica",
        enemDiscipline: "ciencias-natureza",
        count: 1,
      }),
      need({
        subjectId: "s-qui",
        subjectName: "Química",
        catalogSubjectId: "quimica",
        enemDiscipline: "ciencias-natureza",
        count: 1,
      }),
    ];
    const plan = planExpandedQueries("simulado", needs, { trackId: "enem", seed: "s" })[0]!;
    const candidates = [
      candidate({
        externalId: "expanded:fis",
        subjects: [],
        area: "ciencias_natureza",
        prompt: "Um circuito com tensão elétrica e velocidade de carga no condutor metálico.",
      }),
      candidate({
        externalId: "expanded:qui",
        subjects: [],
        area: "ciencias_natureza",
        prompt: "Na reação química, o ácido reage e a oxidação do átomo libera elétron.",
      }),
    ];
    const result = assignExpandedCandidates(candidates, needs, plan);
    expect(result.perNeed.get(0)?.map((c) => c.externalId)).toEqual(["expanded:fis"]);
    expect(result.perNeed.get(1)?.map((c) => c.externalId)).toEqual(["expanded:qui"]);
  });

  it("topic plans drop surplus instead of polluting the module", () => {
    const needs = [need({ difficulty: "hard", count: 1, topicId: "t1", topicName: "Funções" })];
    const plan = planExpandedQueries("challenge", needs, { seed: "s" })[0]!;
    const candidates = [
      candidate({ externalId: "expanded:h1", difficulty: "hard" }),
      candidate({ externalId: "expanded:h2", difficulty: "hard" }),
    ];
    const result = assignExpandedCandidates(candidates, needs, plan);
    expect(result.perNeed.get(0)).toHaveLength(1);
    expect(result.surplus).toEqual([]);
    expect(result.unassigned).toBe(1);
  });
});

describe("assignExpandedCandidates vestibulinho preference", () => {
  it("own-banca candidates fill quotas before similar-pool ones", () => {
    const needs = [need({ catalogSubjectId: "matematica-ef", enemDiscipline: null, count: 1 })];
    const plan = planExpandedQueries("simulado", needs, {
      trackId: "vestibulinho-etec",
      seed: "s",
    })[0]!;
    const similar = candidate({
      externalId: "expanded:cotuca",
      banca: "cotuca",
      bancaNome: "COTUCA",
    });
    const own = candidate({ externalId: "expanded:etec", banca: "etec", bancaNome: "ETEC" });
    const result = assignExpandedCandidates([similar, own], needs, plan);
    expect(result.perNeed.get(0)?.map((c) => c.externalId)).toEqual(["expanded:etec"]);
  });
});

describe("Fixação loading-loop regression (ETEC thin pool)", () => {
  const efNeed = (overrides: Partial<FillNeed> = {}) =>
    need({ catalogSubjectId: "matematica-ef", enemDiscipline: null, ...overrides });

  it("vestibulinho fixation plan stops fetching at need+buffer, not surplus", () => {
    const plans = planExpandedQueries(
      "fixation",
      [efNeed({ difficulty: "easy", count: 5 }), efNeed({ difficulty: "medium", count: 5 })],
      { trackId: "vestibulinho-etec", seed: "s" },
    );
    expect(plans).toHaveLength(1);
    expect(plans[0]!.bancas[0]).toBe("etec");
    // Bank-first: need 10 + dedup reserve 5; fetching stops at 12.
    expect(plans[0]!.count).toBe(15);
    expect(plans[0]!.minCount).toBe(12);
    expect(plans[0]!.surplusCap).toBe(5);
  });

  it("needs are capped at open slots after easy substitution", () => {
    const drawn = Array.from({ length: 8 }, () => ({ difficulty: "easy" as const }));
    // Quota deficit would be medium 4 + hard 1; only 2 slots open.
    expect(planFixationNeeds(drawn)).toEqual([{ difficulty: "medium", count: 2 }]);
    expect(
      planFixationNeeds(Array.from({ length: 10 }, () => ({ difficulty: "easy" as const }))),
    ).toEqual([]);
  });

  it("empty draw keeps the ladder; vestibulinho relaxes hard to medium", () => {
    expect(planFixationNeeds([])).toEqual([
      { difficulty: "easy", count: 5 },
      { difficulty: "medium", count: 4 },
      { difficulty: "hard", count: 1 },
    ]);
    expect(planFixationNeeds([], { relaxHard: true })).toEqual([
      { difficulty: "easy", count: 5 },
      { difficulty: "medium", count: 5 },
    ]);
  });

  it("all-easy similar-pool candidates fill every relaxed need", () => {
    const needs = [
      efNeed({ difficulty: "easy", count: 5 }),
      efNeed({ difficulty: "medium", count: 5 }),
    ];
    const plan = planExpandedQueries("fixation", needs, {
      trackId: "vestibulinho-etec",
      seed: "s",
    })[0]!;
    const candidates = Array.from({ length: 10 }, (_, i) =>
      candidate({
        externalId: `expanded:sim${i}`,
        difficulty: "easy",
        banca: i < 2 ? "etec" : "cotuca",
        bancaNome: i < 2 ? "ETEC" : "COTUCA",
        subjects: ["matematica"],
        prompt: `Questão semelhante número ${i} sobre frações e porcentagens do cotidiano.`,
      }),
    );
    const result = assignExpandedCandidates(candidates, needs, plan);
    const assigned = [...result.perNeed.values()].reduce((sum, list) => sum + list.length, 0);
    expect(assigned).toBe(10);
    // Own banca fills first.
    expect(result.perNeed.get(0)?.[0]?.banca).toBe("etec");
  });

  it("AI leg is bounded and skipped once a usable partial exists", () => {
    expect(FIXATION_PREPARE_BUDGET_MS).toBeLessThan(150_000);
    expect(FIXATION_EXPANDED_CAP_MS + FIXATION_AI_CAP_MS).toBeLessThanOrEqual(
      FIXATION_PREPARE_BUDGET_MS,
    );
    expect(FIXATION_AI_MAX_CALLS).toBe(1);
    expect(shouldSkipFixationAi(0)).toBe(false);
    expect(shouldSkipFixationAi(4)).toBe(false);
    expect(shouldSkipFixationAi(5)).toBe(true);
    expect(shouldSkipFixationAi(8)).toBe(true);
    // At 9 the single capped AI question completes the session:
    // skipping there produced 9-question Fixação sessions.
    expect(shouldSkipFixationAi(9)).toBe(false);
    expect(shouldSkipFixationAi(9, 0)).toBe(true);
    // Short corrective session (target 5): same logic scaled.
    expect(planFixationNeeds([], { count: 5 })).toEqual([
      { difficulty: "easy", count: 3 },
      { difficulty: "medium", count: 1 },
      { difficulty: "hard", count: 1 },
    ]);
    expect(shouldSkipFixationAi(3, 1, 5)).toBe(true);
    expect(shouldSkipFixationAi(4, 1, 5)).toBe(false);
  });
});

describe("certo/errado capped fill + last-resort relaxation (audit 2026-12-23)", () => {
  it("cap is 20% of the session target", async () => {
    const { certoErradoCap } = await import("./fill-logic");
    expect(certoErradoCap(5)).toBe(1);
    expect(certoErradoCap(10)).toBe(2);
    expect(certoErradoCap(20)).toBe(4);
    expect(certoErradoCap(40)).toBe(8);
    expect(certoErradoCap(60)).toBe(12);
    expect(certoErradoCap(0)).toBe(0);
  });

  it("vestibulares simulado plans UnB+PAS certo/errado capped, no surplus", async () => {
    const { planCertoErradoQuery } = await import("./fill-logic");
    const plan = planCertoErradoQuery("simulado", [need({ count: 20 })], {
      trackId: "vestibulares",
      seed: "s",
      targetCount: 40,
    });
    expect(plan).toMatchObject({
      formato: "certo_errado",
      bancas: ["unb", "pas_unb"],
      surplusCap: 0,
      maxAssigned: 8,
    });
    expect(plan!.minCount).toBe(10);
    // Already-drawn certo/errado counts against the cap.
    expect(
      planCertoErradoQuery("simulado", [need({ count: 20 })], {
        trackId: "vestibulares",
        seed: "s",
        targetCount: 40,
        alreadyDrawnCertoErrado: 8,
      }),
    ).toBeNull();
    // Allowance never exceeds open needs.
    expect(
      planCertoErradoQuery("simulado", [need({ count: 3 })], {
        trackId: "vestibulares",
        seed: "s",
        targetCount: 40,
      })!.maxAssigned,
    ).toBe(3);
  });

  it("ensino-medio is PAS-only; concursos/vestibulinho/ENEM/challenge never plan certo", async () => {
    const { planCertoErradoQuery } = await import("./fill-logic");
    expect(
      planCertoErradoQuery("fixation", [need({ count: 5 })], {
        trackId: "ensino-medio",
        seed: "s",
        targetCount: 10,
      }),
    ).toMatchObject({
      bancas: ["pas_unb"],
      kind: "targeted",
      materia: "matematica",
      maxAssigned: 2,
    });
    for (const trackId of ["concursos", "enem", "vestibulinho-etec", "ensino-fundamental", null]) {
      expect(
        planCertoErradoQuery("simulado", [need({ count: 20 })], {
          trackId,
          seed: "s",
          targetCount: 40,
        }),
        String(trackId),
      ).toBeNull();
    }
    expect(
      planCertoErradoQuery("challenge", [need({ count: 5, difficulty: "hard" })], {
        trackId: "vestibulares",
        seed: "s",
        targetCount: 10,
      }),
    ).toBeNull();
    expect(
      planCertoErradoQuery("simulado", [need({ count: 0 })], {
        trackId: "vestibulares",
        seed: "s",
        targetCount: 40,
      }),
    ).toBeNull();
  });

  it("assignment hard-caps certo/errado at maxAssigned however many arrive", async () => {
    const { planCertoErradoQuery } = await import("./fill-logic");
    const needs = [need({ count: 20 })];
    const plan = planCertoErradoQuery("simulado", needs, {
      trackId: "vestibulares",
      seed: "s",
      targetCount: 40,
    })!;
    const candidates = Array.from({ length: 15 }, (_, i) =>
      candidate({
        externalId: `expanded:ce${i}`,
        type: "true_false",
        payload: { correct: i % 2 === 0 },
        banca: "pas_unb",
        bancaNome: "PAS UnB",
        prompt: `Julgue o item ${i} sobre funções e equações do segundo grau apresentadas.`,
      }),
    );
    const result = assignExpandedCandidates(candidates, needs, plan);
    const assigned = [...result.perNeed.values()].reduce((sum, list) => sum + list.length, 0);
    expect(assigned).toBe(8);
    expect(result.surplus).toEqual([]);
  });

  it("last-resort legs relax one gate at a time, MC only, no surplus", async () => {
    const { planLastResortExpandedQueries } = await import("./fill-logic");
    const plans = planLastResortExpandedQueries("simulado", [need({ count: 6 })], {
      trackId: "concursos",
      seed: "s",
    });
    expect(plans).toHaveLength(2);
    expect(plans[0]).toMatchObject({
      formato: "multipla_escolha",
      minYear: 2000,
      surplusCap: 0,
      maxAssigned: 6,
      minCount: 6,
    });
    expect(plans[0]!.minConfidence).toBeUndefined();
    expect(plans[0]!.bancas).toEqual(["espcex", "afa", "escola_naval", "efomm", "epcar"]);
    expect(plans[1]).toMatchObject({ formato: "multipla_escolha", minConfidence: 70 });
    expect(plans[1]!.minYear).toBeUndefined();
    // Strict plans never carry a relaxation.
    for (const plan of planExpandedQueries("simulado", [need({ count: 6 })], {
      trackId: "concursos",
      seed: "s",
    })) {
      expect(plan.minYear).toBeUndefined();
      expect(plan.minConfidence).toBeUndefined();
      expect(plan.formato).toBe("multipla_escolha");
    }
    // ENEM simulado core and Desafie-se get no relaxed leg.
    expect(
      planLastResortExpandedQueries("simulado", [need({ count: 6 })], {
        trackId: "enem",
        seed: "s",
      }),
    ).toEqual([]);
    expect(
      planLastResortExpandedQueries("challenge", [need({ count: 5, difficulty: "hard" })], {
        trackId: "vestibulares",
        seed: "s",
      }),
    ).toEqual([]);
    // Vestibulinho relaxed legs stay inside the level pool.
    const ef = planLastResortExpandedQueries(
      "fixation",
      [need({ catalogSubjectId: "matematica-ef", enemDiscipline: null, count: 3 })],
      { trackId: "vestibulinho-etec", seed: "s" },
    );
    expect(ef[0]!.bancas[0]).toBe("etec");
    expect(ef[0]!.bancas).not.toContain("fuvest");
  });
});

describe("planUnofficialFill", () => {
  it("maps gap subjects to unofficial providers in pt-BR-first order", () => {
    expect(unofficialProvidersForCatalog("informatica")).toEqual(["mmmlu", "poscomp"]);
    expect(unofficialProvidersForCatalog("direito-civil")).toEqual(["oab"]);
    expect(unofficialProvidersForCatalog("contabilidade")).toEqual(["mmmlu"]);
    expect(unofficialProvidersForCatalog("raciocinio-logico")).toEqual(["mmmlu"]);
    expect(unofficialProvidersForCatalog("atualidades")).toEqual(["trivia-api"]);
    expect(unofficialProvidersForCatalog("ingles")).toEqual(["trivia-api"]);
    expect(unofficialProvidersForCatalog("portugues")).toEqual([]);
    expect(unofficialProvidersForCatalog("redacao")).toEqual([]);
  });

  it("groups needs per provider+subject after official", () => {
    const plans = planUnofficialFill(
      "fixation",
      [
        need({
          catalogSubjectId: "informatica",
          enemDiscipline: null,
          count: 3,
          difficulty: "medium",
        }),
        need({ catalogSubjectId: "direito-penal", enemDiscipline: null, count: 2 }),
        need({ catalogSubjectId: "atualidades", enemDiscipline: null, count: 1 }),
      ],
      { trackId: "concursos" },
    );
    expect(plans.map((plan) => plan.providerId)).toEqual(["mmmlu", "oab", "poscomp", "trivia-api"]);
    expect(plans[0]).toMatchObject({
      catalogSubjectId: "informatica",
      count: 3,
      difficulty: "medium",
    });
  });

  it("never fills vestibulinho or ENEM-simulado core", () => {
    const needs = [need({ catalogSubjectId: "matematica", count: 5 })];
    expect(planUnofficialFill("fixation", needs, { trackId: "vestibulinho-etec" })).toEqual([]);
    expect(planUnofficialFill("simulado", needs, { trackId: "vestibulinho-cotil" })).toEqual([]);
    expect(planUnofficialFill("simulado", needs, { trackId: "enem" })).toEqual([]);
    // Supplement outside ENEM simulado core is allowed.
    expect(planUnofficialFill("fixation", needs, { trackId: "enem" }).length).toBeGreaterThan(0);
    expect(planUnofficialFill("simulado", needs, { trackId: "concursos" }).length).toBeGreaterThan(
      0,
    );
  });
});

describe("Fixação fill guarantee (Slice 2, 2026-12-23)", () => {
  it("Ciências EF plans every classification-adjacent materia, primary first", async () => {
    const { adjacentCatalogSubjects } = await import("./fill-logic");
    const plans = planExpandedQueries(
      "fixation",
      [
        need({
          catalogSubjectId: "ciencias-ef",
          enemDiscipline: null,
          difficulty: "easy",
          count: 5,
        }),
        need({
          catalogSubjectId: "ciencias-ef",
          enemDiscipline: null,
          difficulty: "medium",
          count: 5,
        }),
      ],
      { trackId: "vestibulinho-etec", seed: "s" },
    );
    // A ciencias-only query missed every question classified
    // biologia/fisica/quimica upstream — the thin-subject cause.
    expect(plans.map((plan) => plan.materia)).toEqual([
      "ciencias",
      "biologia",
      "fisica",
      "quimica",
    ]);
    for (const plan of plans) {
      expect(plan.bancas[0]).toBe("etec");
      expect(plan.bancas).not.toContain("enem_inep");
      // Bank-first: only the missing 10 + dedup reserve.
      expect(plan.count).toBe(15);
      expect(plan.surplusCap).toBe(5);
    }
    expect(new Set(plans.map((plan) => plan.seed)).size).toBe(4);
    // Subject adjacency for the final local top-up, same level.
    expect(adjacentCatalogSubjects("historia-ef")).toEqual(["geografia-ef"]);
    expect(adjacentCatalogSubjects("redacao-ef")).toEqual(["portugues-ef"]);
    expect(adjacentCatalogSubjects("matematica-ef")).toEqual([]);
    expect(adjacentCatalogSubjects(null)).toEqual([]);
  });

  it("bank-first report counts checked/present/missing/new per institution", async () => {
    const { bankFirstReport } = await import("./fill-logic");
    const report = bankFirstReport({
      target: 10,
      checked: 14,
      present: [{ banca: "ETEC" }, { banca: "ETEC" }, { banca: "COTUCA" }, { banca: null }],
      added: [{ banca: "COTUCA" }, { banca: "CEFET-MG" }, { banca: "CEFET-MG" }],
      missing: 6,
    });
    expect(report).toMatchObject({ target: 10, checked: 14, present: 4, missing: 6, newCount: 3 });
    expect(report.byInstitution).toContainEqual({ institution: "ETEC", present: 2, newCount: 0 });
    expect(report.byInstitution).toContainEqual({
      institution: "COTUCA",
      present: 1,
      newCount: 1,
    });
    expect(report.byInstitution).toContainEqual({
      institution: "CEFET-MG",
      present: 0,
      newCount: 2,
    });
    expect(report.byInstitution).toContainEqual({ institution: null, present: 1, newCount: 0 });
  });

  it("reserve candidates beyond needs are capped, never a cache flood", () => {
    const needs = [need({ catalogSubjectId: "matematica-ef", enemDiscipline: null, count: 2 })];
    const plan = planExpandedQueries("fixation", needs, {
      trackId: "vestibulinho-etec",
      seed: "s",
    })[0]!;
    const candidates = Array.from({ length: 12 }, (_, i) =>
      candidate({
        externalId: `expanded:r${i}`,
        difficulty: "easy",
        banca: "cotuca",
        bancaNome: "COTUCA",
        prompt: `Questão reserva número ${i} sobre frações equivalentes do cotidiano escolar.`,
      }),
    );
    const result = assignExpandedCandidates(candidates, needs, plan);
    const assigned = [...result.perNeed.values()].reduce((sum, list) => sum + list.length, 0);
    const reserve = result.surplus.reduce((sum, entry) => sum + entry.candidates.length, 0);
    expect(assigned).toBe(2);
    expect(reserve).toBeLessThanOrEqual(plan.surplusCap);
    expect(plan.count).toBe(2 + plan.surplusCap);
  });
});

describe("embedded seed leg selection", () => {
  const noExclude = {
    excludeExternalIds: new Set<string>(),
    excludePromptHashes: new Set<string>(),
    normalizePrompt: (prompt: string) => prompt.toLowerCase(),
  };

  it("vestibulinho Fixação draws only official ingresso-técnico seed, right materia", () => {
    const needs = [
      need({
        catalogSubjectId: "matematica-ef",
        enemDiscipline: null,
        difficulty: "easy",
        count: 10,
      }),
    ];
    const plan = planExpandedQueries("fixation", needs, {
      trackId: "vestibulinho-etec",
      seed: "s",
    })[0]!;
    const pool = [
      candidate({ externalId: "seed:etec", banca: "etec", provenanceTier: "official" }),
      candidate({ externalId: "seed:cefet", banca: "cefetmg", provenanceTier: "official" }),
      // Wrong level: ENEM/vestibular never enter a vestibulinho fill.
      candidate({ externalId: "seed:enem", banca: "enem_inep", provenanceTier: "official" }),
      candidate({ externalId: "seed:fuvest", banca: "fuvest", provenanceTier: "official" }),
      // Unofficial never enters the official leg / vestibulinho core.
      candidate({
        externalId: "seed:mmmlu",
        providerId: "mmmlu",
        banca: "etec",
        provenanceTier: "unofficial",
        sourceName: "MMMLU",
      }),
      // Wrong materia for the targeted plan.
      candidate({
        externalId: "seed:hist",
        banca: "etec",
        provenanceTier: "official",
        subjects: ["historia"],
      }),
      // Certo/errado rows never fill a strict multiple-choice plan.
      candidate({
        externalId: "seed:tf",
        banca: "etec",
        provenanceTier: "official",
        type: "true_false",
        payload: { correct: true },
      }),
    ];
    const selected = selectSeedCandidates(pool, needs, plan, noExclude);
    expect(selected.map((entry) => entry.externalId).sort()).toEqual(["seed:cefet", "seed:etec"]);
  });

  it("excludes banked external ids and prompts, rotates deterministically by seed", () => {
    const needs = [need({ count: 5 })];
    const plan = planExpandedQueries("fixation", needs, { seed: "session-a" })[0]!;
    const pool = Array.from({ length: 20 }, (_, i) =>
      candidate({
        externalId: `seed:${i}`,
        provenanceTier: "official",
        prompt: `Questão ${i} de função quadrática com vértice e raízes reais distintas.`,
      }),
    );
    const first = selectSeedCandidates(pool, needs, plan, {
      ...noExclude,
      excludeExternalIds: new Set(["seed:1"]),
      excludePromptHashes: new Set([seedCountKey(pool[2]!.prompt.toLowerCase())]),
    });
    expect(first.map((entry) => entry.externalId)).not.toContain("seed:1");
    expect(first.map((entry) => entry.externalId)).not.toContain("seed:2");
    const again = selectSeedCandidates(pool, needs, plan, noExclude);
    const repeat = selectSeedCandidates(pool, needs, plan, noExclude);
    expect(again.map((entry) => entry.externalId)).toEqual(repeat.map((entry) => entry.externalId));
  });

  it("bulk simulado selection matches needs by materia inside the track pool", () => {
    const needs = [
      need({
        subjectId: "s-por",
        subjectName: "Português",
        catalogSubjectId: "portugues-ef",
        enemDiscipline: null,
        count: 12,
      }),
      need({
        subjectId: "s-his",
        subjectName: "História",
        catalogSubjectId: "historia-ef",
        enemDiscipline: null,
        count: 8,
      }),
    ];
    const plan = planExpandedQueries("simulado", needs, {
      trackId: "vestibulinho-etec",
      seed: "s",
    })[0]!;
    const pool = [
      candidate({
        externalId: "seed:por",
        banca: "etec",
        provenanceTier: "official",
        subjects: ["portugues"],
      }),
      candidate({
        externalId: "seed:his",
        banca: "cotil",
        provenanceTier: "official",
        subjects: ["historia"],
      }),
      candidate({
        externalId: "seed:mat",
        banca: "etec",
        provenanceTier: "official",
        subjects: ["matematica"],
      }),
    ];
    const selected = selectSeedCandidates(pool, needs, plan, noExclude);
    expect(selected.map((entry) => entry.externalId).sort()).toEqual(["seed:his", "seed:por"]);
    const assignment = assignExpandedCandidates(selected, needs, plan);
    expect(assignment.perNeed.get(0)?.map((entry) => entry.externalId)).toEqual(["seed:por"]);
    expect(assignment.perNeed.get(1)?.map((entry) => entry.externalId)).toEqual(["seed:his"]);
  });

  it("unofficial seed selection is provider+catalog bound and labeled tier only", () => {
    const needs = [need({ catalogSubjectId: "informatica", enemDiscipline: null, count: 3 })];
    const plans = planUnofficialFill("fixation", needs, { trackId: "vestibulares" });
    const mmmluPlan = plans.find((plan) => plan.providerId === "mmmlu")!;
    const pool = [
      candidate({
        externalId: "seed:mmmlu-info",
        providerId: "mmmlu",
        banca: null,
        provenanceTier: "unofficial",
        sourceName: "MMMLU",
        catalogSubjectId: "informatica",
        subjects: ["informatica"],
      }),
      candidate({
        externalId: "seed:mmmlu-other",
        providerId: "mmmlu",
        banca: null,
        provenanceTier: "unofficial",
        sourceName: "MMMLU",
        catalogSubjectId: "historia",
        subjects: ["historia"],
      }),
      candidate({
        externalId: "seed:official-info",
        providerId: "mmmlu",
        banca: null,
        provenanceTier: "official",
        catalogSubjectId: "informatica",
        subjects: ["informatica"],
      }),
    ];
    const selected = selectUnofficialSeedCandidates(pool, mmmluPlan, { ...noExclude, seed: "s" });
    expect(selected.map((entry) => entry.externalId)).toEqual(["seed:mmmlu-info"]);
    // Track guard stays: no unofficial plan at all for vestibulinho.
    expect(planUnofficialFill("fixation", needs, { trackId: "vestibulinho-etec" })).toEqual([]);
  });

  it("restricted area-only rows never enter subject pools (idea 8)", () => {
    const restricted = candidate({
      externalId: "seed:enem-area-only",
      banca: "enem_inep",
      bancaNome: "ENEM",
      provenanceTier: "official",
      subjects: ["area-ciencias-humanas"],
      area: "ciencias_humanas",
      restrictedSurface: true,
      prompt: "Questão de história e geografia sobre o Brasil colonial e seus ciclos.",
    });
    expect(candidateMaterias(restricted)).toEqual([]);
    // Even a guessed discipline slug cannot assign it.
    expect(candidateMaterias({ ...restricted, subjects: ["historia"] })).toEqual([]);
    const needs = [
      need({
        subjectId: "s-his",
        subjectName: "História",
        catalogSubjectId: "historia",
        enemDiscipline: null,
        count: 5,
      }),
    ];
    for (const mode of ["fixation", "simulado", "daily", "review"] as const) {
      const plan = planExpandedQueries(mode, needs, { seed: "s" })[0]!;
      expect(selectSeedCandidates([restricted], needs, plan, noExclude)).toEqual([]);
      const assignment = assignExpandedCandidates([restricted], needs, plan);
      expect(assignment.unassigned).toBe(1);
      expect([...assignment.perNeed.values()].flat()).toEqual([]);
      expect(assignment.surplus).toEqual([]);
    }
  });
});

describe("annulled candidates never fill drawn modes (2026-12-26)", () => {
  const noExclude = {
    excludeExternalIds: new Set<string>(),
    excludePromptHashes: new Set<string>(),
    normalizePrompt: (prompt: string) => prompt.toLowerCase(),
  };

  it("select + assign exclude annulled booklet slots", () => {
    const annulled = candidate({
      externalId: "official:etec-2020-2020/1-q23-abc",
      banca: "etec",
      bancaNome: "ETEC",
      provenanceTier: "official",
      payload: { options: ["1", "2", "3", "4", "5"], correctIndex: null },
      annulled: true,
    });
    const needs = [need({ count: 5 })];
    for (const mode of ["fixation", "simulado", "daily", "review"] as const) {
      const plan = planExpandedQueries(mode, needs, { seed: "s" })[0]!;
      expect(selectSeedCandidates([annulled], needs, plan, noExclude)).toEqual([]);
      const assignment = assignExpandedCandidates([annulled], needs, plan);
      expect(assignment.unassigned).toBe(1);
      expect([...assignment.perNeed.values()].flat()).toEqual([]);
    }
  });
});

describe("novelty replacement grouping (repetition fix, part A)", () => {
  it("groups repeats by subject+difficulty, first-seen order preserved", () => {
    expect(
      groupNoveltyReplacements([
        { subjectId: "mat", difficulty: "easy" },
        { subjectId: "fis", difficulty: "medium" },
        { subjectId: "mat", difficulty: "easy" },
        { subjectId: "mat", difficulty: "hard" },
        { subjectId: "fis", difficulty: "medium" },
      ]),
    ).toEqual([
      { subjectId: "mat", difficulty: "easy", count: 2 },
      { subjectId: "fis", difficulty: "medium", count: 2 },
      { subjectId: "mat", difficulty: "hard", count: 1 },
    ]);
    expect(groupNoveltyReplacements([])).toEqual([]);
  });

  it("novelty needs stay inside the vestibulinho pool (no level leak)", () => {
    // A vestibulinho Fixação novelty need plans exactly like a
    // shortfall need: ingresso-técnico bancas only, own first.
    const needs = [
      need({
        subjectId: "s-mat-ef",
        subjectName: "Matemática",
        catalogSubjectId: "matematica-ef",
        difficulty: "easy",
        count: 3,
      }),
    ];
    const plans = planExpandedQueries("fixation", needs, {
      trackId: "vestibulinho-etec",
      seed: "novelty",
    });
    expect(plans.length).toBeGreaterThan(0);
    for (const plan of plans) {
      expect(plan.bancas).not.toContain("enem");
      expect(plan.preferredBancas?.[0]).toBe("etec");
    }
    // Unofficial novelty fill is likewise blocked for vestibulinho.
    expect(planUnofficialFill("review", needs, { trackId: "vestibulinho-etec" })).toEqual([]);
  });
});
