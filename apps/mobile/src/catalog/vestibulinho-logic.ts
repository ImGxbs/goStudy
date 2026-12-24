/**
 * Slice 8 — vestibulinhos as first-class goals (Gabriel,
 * 2026-12-22: "Quero incluir também estudos para vestibulinhos
 * como etec e afins").
 *
 * One registry entry per institution track: the exam format from
 * the last verified edition (questions, per-subject distribution,
 * essay, duration), honest question-bank coverage, and the source
 * the format came from. Formats change per edital — every surface
 * that shows them also says "confira no edital"; nothing here
 * invents a cutoff score or a future exact date.
 *
 * Question-bank honesty: the expanded official bank carries
 * ETEC/COTUCA/COTIL/Colégio Pedro II/EPCAR (and IFES) questions.
 * FAETEC, Colégio Militar and IFSP have NO bank of their own
 * upstream, so their draws use similar vestibulinho questions and
 * are labeled as such — never relabeled as the institution's own.
 * EsPCEx is deliberately absent: it is admission after ensino
 * médio, not a vestibulinho (it stays in the concursos bancas).
 */
import type { LocalizedName } from "./catalog-data";

export type VestibulinhoEssay = "none" | "scored" | "eliminatory";

export interface VestibulinhoFormat {
  /** Objective questions in the simulado (the real exam count). */
  questions: number;
  /** Total exam minutes, essay included when there is one. */
  minutes: number;
  essay: VestibulinhoEssay;
  /** Alternatives per question in the real exam. */
  alternatives: number;
  /**
   * Objective questions per catalog subject id. Sums to
   * `questions`; subjects absent here (redação) have no objective
   * questions. `distributionEstimated` marks the ETEC case, whose
   * edital fixes areas, not a per-subject split.
   */
  distribution: Readonly<Record<string, number>>;
  distributionEstimated?: boolean;
}

export interface VestibulinhoInstitution {
  trackId: string;
  /** Short institution name for chips/goal preset. */
  shortName: string;
  format: VestibulinhoFormat;
  /** Expanded-bank banca code of its own questions, or null. */
  ownBanca: string | null;
  /** Banca display name as stored on saved questions. */
  ownBancaNome: string | null;
  /** Approx gated own-bank pool observed live 2026-12-22. */
  ownApproxGated: number | null;
  /**
   * Banca codes a draw may use, own first: the vestibulinho pool.
   * ENEM/vestibular bancas are never in here — wrong school level.
   */
  poolBancas: readonly string[];
  /** Age/entry note (fundamental -> médio), localized. */
  entryNote: LocalizedName;
  /** Documented format variants (other modalities/IFs). */
  variantNote: LocalizedName | null;
  sourceName: string;
  sourceUrl: string;
  sourceKind: "official" | "secondary";
  evidenceEdition: string;
  /** Calendar exam key in content/slice6-logic. */
  calendarExam: string;
}

const n = (pt: string, en: string): LocalizedName => ({ "pt-BR": pt, "en-US": en });

/**
 * Similar-vestibulinho pool (ingresso técnico bancas in the bank).
 * 2026-12-23: CEFET-MG (991 gated live) + other IFs (181 gated)
 * joined — the similar pool went from ~1,229 to 2,401 gated
 * official questions, which is what keeps ETEC sessions (own pool
 * capped at 100 upstream) from falling back to AI.
 */
export const VESTIBULINHO_POOL_BANCAS: readonly string[] = [
  "etec",
  "cotuca",
  "cotil",
  "cp2",
  "ifes",
  "cefetmg",
  "ifsul",
  "ifpe",
  "ifg",
  "ifpa",
  "iffar",
  "ifsc",
];

const poolWithOwnFirst = (own: string | null): readonly string[] =>
  own
    ? [own, ...VESTIBULINHO_POOL_BANCAS.filter((code) => code !== own)]
    : VESTIBULINHO_POOL_BANCAS;

export const VESTIBULINHO_INSTITUTIONS: readonly VestibulinhoInstitution[] = [
  {
    trackId: "vestibulinho-etec",
    shortName: "ETEC",
    format: {
      questions: 50,
      minutes: 240,
      essay: "none",
      alternatives: 5,
      // The edital fixes 4 BNCC areas, not a per-subject split;
      // this split is the app's simulado estimate, labeled as such.
      distribution: {
        "portugues-ef": 13,
        "matematica-ef": 13,
        "ciencias-ef": 12,
        "historia-ef": 6,
        "geografia-ef": 6,
      },
      distributionEstimated: true,
    },
    ownBanca: "etec",
    ownBancaNome: "ETEC",
    ownApproxGated: 100,
    poolBancas: poolWithOwnFirst("etec"),
    entryNote: n(
      "Para quem concluiu ou está concluindo o 9º ano (ensino médio/técnico integrado) ou já está no ensino médio (técnico). Prova duas vezes por ano.",
      "For students finishing 9th grade (integrated high school/technical) or already in high school (technical). Exam twice a year.",
    ),
    variantNote: n(
      "Cursos de Canto, Dança, Regência e Teatro têm prova de aptidão específica depois da prova-teste.",
      "Singing, Dance, Conducting and Theatre courses add a specific aptitude test after the written exam.",
    ),
    sourceName: "Centro Paula Souza — Vestibulinho Etec (calendário e prova)",
    sourceUrl: "https://vestibulinho.etec.sp.gov.br/calendario/",
    sourceKind: "official",
    evidenceEdition: "Vestibulinho 1º semestre 2027",
    calendarExam: "etec",
  },
  {
    trackId: "vestibulinho-cotuca",
    shortName: "COTUCA",
    format: {
      questions: 36,
      minutes: 210,
      essay: "scored",
      // Verified in the official cadernos (2025/2027): 4 alternatives.
      alternatives: 4,
      distribution: { "portugues-ef": 12, "matematica-ef": 12, "ciencias-ef": 12 },
    },
    ownBanca: "cotuca",
    ownBancaNome: "COTUCA",
    ownApproxGated: 518,
    poolBancas: poolWithOwnFirst("cotuca"),
    entryNote: n(
      "Ensino médio integrado ao técnico em Campinas (Unicamp), para quem conclui o 9º ano. A redação é eliminatória.",
      "Integrated high school + technical in Campinas (Unicamp), for students finishing 9th grade. The essay is eliminatory.",
    ),
    variantNote: n(
      "Ciências mistura Biologia (6), Física (3) e Química (3). Cursos técnicos concomitantes têm processo próprio.",
      "Science mixes Biology (6), Physics (3) and Chemistry (3). Concomitant technical courses have their own process.",
    ),
    sourceName: "Edital do Exame de Seleção COTUCA-2027 (resumo público do edital)",
    sourceUrl: "https://www.aprovatec.com.br/cotuca/",
    sourceKind: "secondary",
    evidenceEdition: "COTUCA 2027",
    calendarExam: "cotuca",
  },
  {
    trackId: "vestibulinho-cotil",
    shortName: "COTIL",
    format: {
      questions: 48,
      minutes: 210,
      essay: "scored",
      alternatives: 4,
      distribution: {
        "portugues-ef": 12,
        "matematica-ef": 12,
        "ciencias-ef": 8,
        "historia-ef": 8,
        "geografia-ef": 8,
      },
    },
    ownBanca: "cotil",
    ownBancaNome: "COTIL",
    ownApproxGated: 316,
    poolBancas: poolWithOwnFirst("cotil"),
    entryNote: n(
      "Ensino médio integrado ao técnico em Limeira (Unicamp), para quem conclui o 9º ano. Redação curta, de 8 a 12 linhas; zero elimina.",
      "Integrated high school + technical in Limeira (Unicamp), for students finishing 9th grade. Short essay, 8–12 lines; zero eliminates.",
    ),
    variantNote: null,
    sourceName: "COTIL/Unicamp — Programa de Estudos do Vestibulinho",
    sourceUrl: "https://www.cotil.unicamp.br/processo_seletivo/programa-de-estudos/",
    sourceKind: "official",
    evidenceEdition: "COTIL 2027",
    calendarExam: "cotil",
  },
  {
    trackId: "vestibulinho-ifs",
    shortName: "IFSP / IFs",
    format: {
      // IFSP format (the named reference). Other IFs vary — see
      // variantNote; the track subjects cover both shapes.
      questions: 30,
      minutes: 180,
      essay: "none",
      // IFSP 2027/1 caderno: 5 alternatives (a)-(e), verified in the
      // official PDF. The 2025/1 edition had 4 — see variantNote.
      alternatives: 5,
      distribution: { "portugues-ef": 15, "matematica-ef": 15 },
    },
    ownBanca: null,
    ownBancaNome: null,
    ownApproxGated: null,
    poolBancas: poolWithOwnFirst(null),
    entryNote: n(
      "Cursos técnicos integrados ao ensino médio dos Institutos Federais, para quem conclui o 9º ano. O simulado segue o formato do IFSP.",
      "Federal Institutes' integrated technical high-school courses, for students finishing 9th grade. The mock follows the IFSP format.",
    ),
    variantNote: n(
      "Cada IF tem edital próprio: vários aplicam 40 questões (Português, Matemática, Ciências, História e Geografia). O IFSP 2027/1 tem 5 alternativas por questão (eram 4 em 2025/1). Confira o formato do seu IF no edital.",
      "Each IF has its own notice: many apply 40 questions (Portuguese, Mathematics, Science, History and Geography). IFSP 2027/1 has 5 alternatives per question (it was 4 in 2025/1). Check your IF's format in its notice.",
    ),
    sourceName: "IFSP — Edital nº 166/2026 (técnicos integrados 2027/1)",
    sourceUrl:
      "https://www.ifsp.edu.br/ultimas-noticias/6110-ifsp-publica-edital-com-4-504-vagas-em-cursos-tecnicos-integrados-ao-ensino-medio",
    sourceKind: "official",
    evidenceEdition: "IFSP 2027/1",
    calendarExam: "ifsp",
  },
  {
    trackId: "vestibulinho-pedro-ii",
    shortName: "Colégio Pedro II",
    format: {
      questions: 20,
      minutes: 180,
      essay: "scored",
      alternatives: 4,
      distribution: { "portugues-ef": 10, "matematica-ef": 10 },
    },
    ownBanca: "cp2",
    ownBancaNome: "Colégio Pedro II",
    ownApproxGated: 255,
    poolBancas: poolWithOwnFirst("cp2"),
    entryNote: n(
      "1ª série do ensino médio (regular ou integrado ao técnico) no Rio, para quem conclui o 9º ano. Zero em qualquer prova elimina.",
      "First year of high school (regular or integrated technical) in Rio, for students finishing 9th grade. Zero in any part eliminates.",
    ),
    variantNote: n(
      "No médio integrado ao técnico são 7 de Português, 7 de Matemática e 6 da matéria do curso (ex.: raciocínio lógico, informática), mais a redação.",
      "In integrated technical high school it is 7 Portuguese, 7 Mathematics and 6 course-specific questions (e.g. logical reasoning, computing), plus the essay.",
    ),
    sourceName: "Colégio Pedro II — Edital nº 33/2026 (1ª série do ensino médio)",
    sourceUrl:
      "https://www.escolademestres.com/images/stories/artigos/pdf/Pedro_II_EDITAL_1ANO_EM_2027.pdf",
    sourceKind: "secondary",
    evidenceEdition: "CPII 2027",
    calendarExam: "pedro-ii",
  },
  {
    trackId: "vestibulinho-militar",
    shortName: "Colégio Militar",
    format: {
      questions: 40,
      minutes: 270,
      essay: "eliminatory",
      alternatives: 5,
      distribution: { "matematica-ef": 20, "portugues-ef": 20 },
    },
    ownBanca: null,
    ownBancaNome: null,
    ownApproxGated: null,
    poolBancas: poolWithOwnFirst(null),
    entryNote: n(
      "Colégios Militares do Exército: ingresso principalmente no 6º ano; poucas vagas no 1º ano do ensino médio, com limites de idade no edital. Produção textual é só apto/inapto.",
      "Army Military Schools: entry mainly in 6th grade; few first-year high-school places, with age limits in the notice. The writing task is pass/fail only.",
    ),
    variantNote: n(
      "Cada colégio aplica sua prova no mesmo dia; o número de questões pode variar por colégio/ano.",
      "Each school applies its own exam on the same day; question counts can vary by school/year.",
    ),
    sourceName: "Edital nº 1/2026 DECEx/DEPA (resumo público do edital)",
    sourceUrl:
      "https://militares.estrategia.com/portal/escolas-militares/exercito/colegios-militares/concurso-colegio-militar/",
    sourceKind: "secondary",
    evidenceEdition: "Colégio Militar 2026/2027",
    calendarExam: "colegio-militar",
  },
  {
    trackId: "vestibulinho-faetec",
    shortName: "FAETEC",
    format: {
      questions: 40,
      minutes: 210,
      essay: "none",
      alternatives: 4,
      distribution: { "portugues-ef": 20, "matematica-ef": 20 },
    },
    ownBanca: null,
    ownBancaNome: null,
    ownApproxGated: null,
    poolBancas: poolWithOwnFirst(null),
    entryNote: n(
      "Cursos técnicos integrados ao ensino médio das escolas técnicas estaduais do Rio (FAETEC), para quem conclui o 9º ano. Sem redação.",
      "Integrated technical high-school courses at Rio's state technical schools (FAETEC), for students finishing 9th grade. No essay.",
    ),
    variantNote: n(
      "Técnico concomitante e subsequente têm editais próprios.",
      "Concomitant and subsequent technical courses have their own notices.",
    ),
    sourceName: "FAETEC Edital 2027.1 – 04 (resumo público do edital)",
    sourceUrl:
      "https://cursomaciel.com.br/2026/12/04/faetec-2027-inscricao-prova-vagas-tecnico-integrado/",
    sourceKind: "secondary",
    evidenceEdition: "FAETEC 2027.1",
    calendarExam: "faetec",
  },
  {
    trackId: "vestibulinho-epcar",
    shortName: "EPCAR",
    format: {
      questions: 48,
      minutes: 320,
      essay: "scored",
      alternatives: 4,
      distribution: { "ingles-ef": 16, "matematica-ef": 16, "portugues-ef": 16 },
    },
    ownBanca: "epcar",
    ownBancaNome: "EPCAR",
    ownApproxGated: 416,
    poolBancas: ["epcar", ...VESTIBULINHO_POOL_BANCAS],
    entryNote: n(
      "Curso Preparatório de Cadetes do Ar (ensino médio em Barbacena/MG): ensino fundamental concluído e idade de 14 a 18 anos, conforme o edital. Mínimo de 5 em cada prova.",
      "Air Cadets Preparatory Course (high school in Barbacena/MG): middle school completed and age 14–18, per the notice. Minimum 5 in each part.",
    ),
    variantNote: n(
      "Depois da prova escrita há inspeção de saúde, exame psicológico e teste físico.",
      "After the written exam there are health, psychological and physical fitness stages.",
    ),
    sourceName: "Instruções Específicas EA CPCAR 2027 (resumo público do edital)",
    sourceUrl:
      "https://militares.estrategia.com/portal/escolas-militares/fab/epcar/concurso-epcar/",
    sourceKind: "secondary",
    evidenceEdition: "EPCAR 2027",
    calendarExam: "epcar",
  },
];

const BY_TRACK = new Map(VESTIBULINHO_INSTITUTIONS.map((entry) => [entry.trackId, entry]));

export function institutionForTrack(
  trackId: string | null | undefined,
): VestibulinhoInstitution | null {
  if (!trackId) return null;
  return BY_TRACK.get(trackId) ?? null;
}

export function isVestibulinhoTrack(trackId: string | null | undefined): boolean {
  return institutionForTrack(trackId) !== null;
}

/**
 * Draw priority for a saved question's banca display name:
 * 0 = the institution's own questions, 1 = similar vestibulinho
 * questions, 2 = anything else (AI/manual/other bancas). Draws
 * prefer lower first and only fall through when the pool is short,
 * so a simulado is never silently padded with ENEM-level items
 * while vestibulinho questions exist.
 */
export function bancaPriority(
  institution: VestibulinhoInstitution,
  bancaNome: string | null | undefined,
): 0 | 1 | 2 {
  if (!bancaNome) return 2;
  /* Saved banca may be the short display name ("ETEC") or, for
     questions banked before 2026-12-23, the dataset's long
     banca_nome ("Vestibulinho ETEC (Centro Paula Souza)",
     "CEFET-MG — Ensino Técnico Integrado"). Match both shapes:
     exact, or the short name as a delimited token. */
  const matches = (short: string): boolean =>
    bancaNome === short ||
    bancaNome.startsWith(`${short} `) ||
    bancaNome.startsWith(`${short} —`) ||
    bancaNome.includes(` ${short} `) ||
    bancaNome.includes(` ${short} (`);
  if (institution.ownBancaNome && matches(institution.ownBancaNome)) return 0;
  if (institution.ownBanca === "epcar" && matches("EPCAR")) return 0;
  // Slice 3: FAETEC/IFSP have no upstream banca, but official
  // extraction banks their own cadernos on-device — those are the
  // institution's own questions and rank first for their track.
  if (institution.trackId === "vestibulinho-faetec" && matches("FAETEC")) return 0;
  if (institution.trackId === "vestibulinho-ifs" && (matches("IFSP") || matches("IFSC"))) {
    return 0;
  }
  const similarNames = [
    "ETEC",
    "COTUCA",
    "COTIL",
    "Colégio Pedro II",
    "IFES",
    "CEFET-MG",
    "IFSul",
    "IFPE",
    "IFG",
    "IFPA",
    "IFFar",
    "IFSC",
    "FAETEC",
    "IFSP",
  ];
  if (similarNames.some(matches)) return 1;
  return 2;
}

/**
 * Goal preset for the exam-goal card: fills target/exam/max score
 * from the format. The cutoff is NEVER preset — it varies by
 * course/unit/year and inventing one would mislead; the student
 * types the cutoff of the course they want (or a personal target).
 */
export function goalPresetForTrack(trackId: string | null | undefined): {
  targetName: string;
  examName: string;
  maxScore: number;
} | null {
  const institution = institutionForTrack(trackId);
  if (!institution) return null;
  return {
    targetName: institution.shortName,
    examName: institution.shortName,
    maxScore: institution.format.questions,
  };
}
