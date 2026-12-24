/**
 * Slice 6 content logic (pre-APK improvements, content wave):
 * official calendar + bureaucracy alerts, lei-seca Direito pack,
 * essay theme bank/repertório/pre-checks, grouped base-text draws,
 * layered commented questions. Pure: no Expo/SQLite/React/network.
 *
 * Honesty rules:
 * - Calendar dates are either CONFIRMED (verified against an
 *   official source, cited per entry) or RECURRING WINDOWS derived
 *   from the last verified edition and labeled "confirme no edital".
 *   Exact future dates are never invented.
 * - Lei seca excerpts are short quotations of official legal texts
 *   (excluded from copyright, Lei 9.610/1998 art. 8º, IV), each with
 *   Planalto attribution. Coverage is a starter pack, not a code.
 * - Essay themes: factual past ENEM themes (title only, motivator
 *   texts are link-only via INEP) plus original training themes
 *   labeled as such. Repertório cards are original summaries.
 * - Commentary origin is never upgraded; answers stay hidden
 *   pre-attempt (coverage = presence + origin only).
 */
import {
  addDaysToDateKey,
  normalizeSearchText,
  zonedTimeToUtc,
  type Question,
} from "@study-platform/core";

/* ------------------------------------------------------------------ */
/* 1. Official calendar + bureaucracy alerts                           */
/* ------------------------------------------------------------------ */

export const CALENDAR_DATA_VERSION = 2;
export const CALENDAR_VERIFIED_AT = "2026-12-22";

export type CalendarExam =
  | "enem"
  | "sisu"
  | "prouni"
  | "fies"
  | "fuvest"
  | "unicamp"
  | "unesp"
  | "uerj"
  | "upe"
  /* Slice 8 vestibulinhos (fundamental -> médio/técnico). */
  | "etec"
  | "cotuca"
  | "cotil"
  | "ifsp"
  | "pedro-ii"
  | "colegio-militar"
  | "faetec"
  | "epcar";

export type CalendarKind =
  | "isencao"
  | "inscricao"
  | "pagamento"
  | "local"
  | "prova"
  | "gabarito"
  | "resultado"
  | "matricula";

export interface CalendarEntry {
  id: string;
  exam: CalendarExam;
  kind: CalendarKind;
  /** pt-BR title shown to the student. */
  title: string;
  /** What to do / watch, pt-BR, guilt-free. */
  action: string;
  /**
   * confirmed: exact dates verified in the cited official source.
   * window: recurring month window from the last verified edition;
   * the exact dates only exist in the next edital.
   */
  status: "confirmed" | "window";
  /** Exact dates, only when status === "confirmed". */
  startKey?: string;
  endKey?: string;
  /** Human window label, only when status === "window". */
  windowLabel?: string;
  /** Sort anchor (month/day) for windows, "MM-DD" of window start. */
  windowStart?: string;
  sourceName: string;
  sourceUrl: string;
  /** Edition the evidence comes from, e.g. "ENEM 2026". */
  evidenceEdition: string;
}

const INEP_ENEM_2026 =
  "https://www.gov.br/inep/pt-br/centrais-de-conteudo/noticias/enem/enem-faltam-60-dias-para-a-aplicacao-da-prova?src=vitrine";
const INEP_ENEM_LOCAL =
  "https://www.gov.br/inep/pt-br/centrais-de-conteudo/noticias/enem/enem-2026-confira-o-passo-a-passo-para-visualizar-o-local-de-prova";
const MEC_SISU_PROUNI_2026 =
  "https://www.gov.br/secom/pt-br/acompanhe-a-secom/noticias/2026/01/resultados-do-enem-2025-serao-divulgados-nesta-sexta-feira-16";
const MEC_FIES_2026 =
  "https://www.gov.br/mec/pt-br/assuntos/noticias/2026/janeiro/enem-2025-declaracao-permitira-matricula-na-educacao-superior";
const UPE_SSA_MANUAL =
  "https://processodeingresso.upe.pe.gov.br/arquivos/ssa2_2027/MANUAL_SSA2_libras.html";

/**
 * Embedded, versioned calendar. Confirmed entries are the tail of
 * the 2026 cycle still ahead on 2026-12-22 (verified 2026-12-22);
 * everything for the next cycle is a recurring window because no
 * 2027 edital had been published at verification time. Windows are
 * anchored on the last verified edition cited in each entry.
 */
export const CALENDAR_ENTRIES: readonly CalendarEntry[] = [
  /* Confirmed, still ahead at verification (2026-12-22) */
  {
    id: "upe-ssa-gabarito-definitivo-2026",
    exam: "upe",
    kind: "gabarito",
    title: "UPE SSA 1/2 — gabarito definitivo",
    action:
      "Confira o gabarito definitivo e o resultado dos recursos no site do Processo de Ingresso.",
    status: "confirmed",
    startKey: "2027-01-04",
    endKey: "2027-01-04",
    sourceName: "UPE — Manual do Candidato SSA 2 (Edital DPSA/CPCA nº 05/2026)",
    sourceUrl: UPE_SSA_MANUAL,
    evidenceEdition: "SSA triênio 2025/2027",
  },
  {
    id: "enem-resultado-2026",
    exam: "enem",
    kind: "resultado",
    title: "ENEM 2026 — resultado individual",
    action: "Veja suas notas na Página do Participante; elas alimentam Sisu, Prouni e Fies.",
    status: "confirmed",
    startKey: "2027-01-18",
    endKey: "2027-01-18",
    sourceName: "Inep (divulgação oficial do cronograma)",
    sourceUrl: INEP_ENEM_2026,
    evidenceEdition: "ENEM 2026",
  },
  {
    id: "upe-ssa-desempenho-2026",
    exam: "upe",
    kind: "resultado",
    title: "UPE SSA 1/2 — desempenho individual",
    action: "Desempenho divulgado no sistema de inscrição (prazo final do manual).",
    status: "confirmed",
    startKey: "2027-03-05",
    endKey: "2027-03-05",
    sourceName: "UPE — Manual do Candidato SSA 2 (Edital DPSA/CPCA nº 05/2026)",
    sourceUrl: UPE_SSA_MANUAL,
    evidenceEdition: "SSA triênio 2025/2027",
  },
  /* ENEM next cycle — recurring windows (2025/2026 evidence) */
  {
    id: "enem-isencao-window",
    exam: "enem",
    kind: "isencao",
    title: "ENEM — pedido de isenção da taxa",
    action:
      "Quem tem direito pede isenção (e justifica ausência anterior, se for o caso) na Página do Participante, antes das inscrições. Isenção aprovada não inscreve você: a inscrição é outra etapa.",
    status: "window",
    windowLabel: "costuma abrir em abril (2025: 14–25/04)",
    windowStart: "04-01",
    sourceName: "Inep/MEC — edital de isenção ENEM 2025 (Edital nº 18/2025)",
    sourceUrl:
      "https://www.gov.br/secom/pt-br/acompanhe-a-secom/noticias/2025/04/enem-2025-isencao-da-taxa-inscricao-partir-segunda",
    evidenceEdition: "ENEM 2025",
  },
  {
    id: "enem-inscricao-window",
    exam: "enem",
    kind: "inscricao",
    title: "ENEM — inscrições",
    action:
      "Inscrição só na Página do Participante, inclusive para isentos. Escolha a língua estrangeira (inglês ou espanhol) e peça atendimento especializado/nome social no mesmo prazo, se precisar.",
    status: "window",
    windowLabel: "costuma ser do fim de maio ao início de junho (2026: 25/05–05/06)",
    windowStart: "05-20",
    sourceName: "Inep — edital ENEM 2026",
    sourceUrl: "https://educacao.rs.gov.br/estao-abertas-as-inscricoes-para-o-enem-2026",
    evidenceEdition: "ENEM 2026",
  },
  {
    id: "enem-pagamento-window",
    exam: "enem",
    kind: "pagamento",
    title: "ENEM — pagamento da taxa",
    action:
      "Sem pagamento confirmado a inscrição não vale. O prazo costuma fechar poucos dias depois do fim das inscrições (2025: até 18/06, após prorrogação).",
    status: "window",
    windowLabel: "logo após as inscrições, em junho",
    windowStart: "06-05",
    sourceName: "Inep — cronograma atualizado ENEM 2025",
    sourceUrl:
      "https://www.gov.br/inep/pt-br/centrais-de-conteudo/noticias/enem/enem-2025-pernambuco-ja-registrou-298-mil-inscritos",
    evidenceEdition: "ENEM 2025",
  },
  {
    id: "enem-local-window",
    exam: "enem",
    kind: "local",
    title: "ENEM — local de prova (Cartão de Confirmação)",
    action:
      "Confira endereço, sala, língua estrangeira e atendimento no Cartão de Confirmação, na Página do Participante, e planeje o deslocamento com antecedência.",
    status: "window",
    windowLabel: "costuma sair em outubro (2026: disponível em 28/10)",
    windowStart: "10-15",
    sourceName: "Inep — Cartão de Confirmação ENEM 2026",
    sourceUrl: INEP_ENEM_LOCAL,
    evidenceEdition: "ENEM 2026",
  },
  {
    id: "enem-provas-window",
    exam: "enem",
    kind: "prova",
    title: "ENEM — dias de prova",
    action:
      "Dois domingos seguidos, horário de Brasília: portões 12h–13h, prova 13h30. Leve documento oficial com foto.",
    status: "window",
    windowLabel: "dois domingos de novembro (2026: 08 e 15/11)",
    windowStart: "11-01",
    sourceName: "Inep — ENEM 2026",
    sourceUrl: INEP_ENEM_2026,
    evidenceEdition: "ENEM 2026",
  },
  {
    id: "enem-gabarito-window",
    exam: "enem",
    kind: "gabarito",
    title: "ENEM — gabaritos oficiais",
    action: "Gabaritos no portal do Inep até o 10º dia útil após o segundo dia de prova.",
    status: "window",
    windowLabel: "dias após o segundo domingo de prova",
    windowStart: "11-16",
    sourceName: "Inep — ENEM 2026",
    sourceUrl: INEP_ENEM_2026,
    evidenceEdition: "ENEM 2026",
  },
  {
    id: "enem-resultado-window",
    exam: "enem",
    kind: "resultado",
    title: "ENEM — resultado",
    action: "Notas na Página do Participante, em meados de janeiro, antes do Sisu.",
    status: "window",
    windowLabel: "meados de janeiro",
    windowStart: "01-10",
    sourceName: "Inep — ENEM 2026",
    sourceUrl: INEP_ENEM_2026,
    evidenceEdition: "ENEM 2026",
  },
  /* Sisu / Prouni / Fies — short January/February windows */
  {
    id: "sisu-inscricao-window",
    exam: "sisu",
    kind: "inscricao",
    title: "Sisu — inscrições",
    action:
      "Janela curta (cerca de 5 dias) logo após o resultado do ENEM. Dá para trocar as opções durante o prazo; a nota de corte parcial é só referência.",
    status: "window",
    windowLabel: "janeiro, logo após o resultado do ENEM (2026: 19–23/01)",
    windowStart: "01-15",
    sourceName: "MEC — Sisu 2026",
    sourceUrl: MEC_SISU_PROUNI_2026,
    evidenceEdition: "Sisu 2026",
  },
  {
    id: "prouni-inscricao-window",
    exam: "prouni",
    kind: "inscricao",
    title: "Prouni — inscrições",
    action:
      "Bolsas integrais e parciais em instituições privadas; janela de poucos dias no fim de janeiro. Confira os critérios de renda no edital.",
    status: "window",
    windowLabel: "fim de janeiro (2026: 26–29/01)",
    windowStart: "01-24",
    sourceName: "MEC — Prouni 2026",
    sourceUrl: MEC_SISU_PROUNI_2026,
    evidenceEdition: "Prouni 2026/1",
  },
  {
    id: "fies-inscricao-window",
    exam: "fies",
    kind: "inscricao",
    title: "Fies — inscrições",
    action:
      "Financiamento estudantil; janela curta no início de fevereiro. Leia as condições do financiamento no edital antes de se inscrever.",
    status: "window",
    windowLabel: "início de fevereiro (2026: 03–06/02)",
    windowStart: "02-01",
    sourceName: "MEC — Fies 2026",
    sourceUrl: MEC_FIES_2026,
    evidenceEdition: "Fies 2026/1",
  },
  /* Fuvest / Unicamp / Unesp / UERJ / UPE — recurring windows */
  {
    id: "fuvest-inscricao-window",
    exam: "fuvest",
    kind: "inscricao",
    title: "Fuvest (USP) — inscrições e isenção",
    action:
      "Isenção/redução costuma abrir bem antes (maio–julho); inscrições de agosto a outubro no site da Fuvest.",
    status: "window",
    windowLabel: "inscrições ago–out (2026: 18/08–07/10); isenção antes",
    windowStart: "08-15",
    sourceName: "Fuvest — calendário Vestibular 2026 (via Biblioteca Jurídica/SP)",
    sourceUrl:
      "https://www.bibliotecajuridica.sp.gov.br/fuvest-abre-inscricoes-para-o-vestibular-2026-da-usp/",
    evidenceEdition: "Fuvest 2026",
  },
  {
    id: "fuvest-provas-window",
    exam: "fuvest",
    kind: "prova",
    title: "Fuvest (USP) — 1ª e 2ª fases",
    action:
      "1ª fase em novembro; 2ª fase em dezembro. Locais divulgados semanas antes de cada fase.",
    status: "window",
    windowLabel: "1ª fase nov (2026: 23/11); 2ª fase dez (2026: 14–15/12)",
    windowStart: "11-15",
    sourceName: "Fuvest — calendário Vestibular 2026",
    sourceUrl:
      "https://www.bibliotecajuridica.sp.gov.br/fuvest-abre-inscricoes-para-o-vestibular-2026-da-usp/",
    evidenceEdition: "Fuvest 2026",
  },
  {
    id: "unicamp-inscricao-window",
    exam: "unicamp",
    kind: "inscricao",
    title: "Unicamp — isenção e inscrições",
    action:
      "Isenção costuma ser maio–junho; inscrições em agosto no site da Comvest, pagamento dias depois.",
    status: "window",
    windowLabel: "isenção mai–jun; inscrições ago (2026: 01/08–01/09)",
    windowStart: "05-10",
    sourceName: "Comvest/Unicamp — Vestibular 2026",
    sourceUrl: "https://www.bibliotecajuridica.sp.gov.br/unicamp-divulga-datas-do-vestibular-2026/",
    evidenceEdition: "Unicamp 2026",
  },
  {
    id: "unicamp-provas-window",
    exam: "unicamp",
    kind: "prova",
    title: "Unicamp — 1ª e 2ª fases",
    action: "1ª fase no fim de outubro; 2ª fase no fim de novembro/início de dezembro, pela manhã.",
    status: "window",
    windowLabel: "1ª fase fim de out (2026: 26/10); 2ª fase fim de nov (2026: 30/11–01/12)",
    windowStart: "10-20",
    sourceName: "Comvest/Unicamp — Vestibular 2026",
    sourceUrl: "https://www.bibliotecajuridica.sp.gov.br/unicamp-divulga-datas-do-vestibular-2026/",
    evidenceEdition: "Unicamp 2026",
  },
  {
    id: "unesp-inscricao-window",
    exam: "unesp",
    kind: "inscricao",
    title: "Unesp — isenção/redução e inscrições",
    action: "Isenção/redução no fim de agosto; inscrições de setembro a outubro no site da Vunesp.",
    status: "window",
    windowLabel: "isenção fim de ago; inscrições set–out (2026: 04/09–08/10)",
    windowStart: "08-25",
    sourceName: "Unesp/Vunesp — Vestibular 2026",
    sourceUrl:
      "https://www.bibliotecajuridica.sp.gov.br/vestibular-unesp-2026-vai-oferecer-vagas-em-136-cursos-de-graduacao-em-24-cidades-paulistas/",
    evidenceEdition: "Unesp 2026",
  },
  {
    id: "unesp-provas-window",
    exam: "unesp",
    kind: "prova",
    title: "Unesp — 1ª e 2ª fases",
    action: "1ª fase no início de novembro; 2ª fase em dezembro (discursivas + redação).",
    status: "window",
    windowLabel: "1ª fase início de nov (2026: 02/11); 2ª fase dez (2026: 07–08/12)",
    windowStart: "11-01",
    sourceName: "Unesp/Vunesp — Vestibular 2026",
    sourceUrl:
      "https://www.bibliotecajuridica.sp.gov.br/vestibular-unesp-2026-vai-oferecer-vagas-em-136-cursos-de-graduacao-em-24-cidades-paulistas/",
    evidenceEdition: "Unesp 2026",
  },
  {
    id: "uerj-qualificacao-window",
    exam: "uerj",
    kind: "inscricao",
    title: "UERJ — Exames de Qualificação (1º e 2º)",
    action:
      "Dois exames de qualificação no ano (inscrições abr–mai e jul–ago); basta aprovar em um para o Exame Discursivo. Isenção tem janela própria, curta, antes de cada inscrição.",
    status: "window",
    windowLabel: "1º EQ: inscrição abr–mai, prova jun; 2º EQ: inscrição jul–ago, prova set",
    windowStart: "04-10",
    sourceName: "UERJ/DSEA — Vestibular Estadual 2027",
    sourceUrl: "https://www.uerj.br/uerj_tags/dsea/",
    evidenceEdition: "UERJ 2027",
  },
  {
    id: "uerj-discursivo-window",
    exam: "uerj",
    kind: "prova",
    title: "UERJ — Exame Discursivo",
    action:
      "Nova inscrição obrigatória (set–out) para aprovados na qualificação; prova no fim de novembro, com redação e específicas. Confira a obra literária do edital.",
    status: "window",
    windowLabel: "inscrição set–out; prova fim de nov (2027: 29/11/2026)",
    windowStart: "09-10",
    sourceName: "UERJ/DSEA — Vestibular Estadual 2027",
    sourceUrl: "https://www.uerj.br/uerj_tags/dsea/",
    evidenceEdition: "UERJ 2027",
  },
  {
    id: "upe-ssa-inscricao-window",
    exam: "upe",
    kind: "inscricao",
    title: "UPE SSA — inscrições",
    action:
      "Inscrições do Sistema Seriado costumam ser junho–julho no site do Processo de Ingresso; cartão informativo (local/horário) a partir de novembro.",
    status: "window",
    windowLabel: "inscrições jun–jul (SSA2 2026: 11/06–10/07); cartão a partir de novembro",
    windowStart: "06-10",
    sourceName: "UPE — Manual do Candidato SSA 2 (Edital DPSA/CPCA nº 05/2026)",
    sourceUrl: UPE_SSA_MANUAL,
    evidenceEdition: "SSA triênio 2025/2027",
  },
  {
    id: "upe-ssa-provas-window",
    exam: "upe",
    kind: "prova",
    title: "UPE SSA — provas",
    action:
      "SSA 3 costuma ser no início de novembro; SSA 1/2 em dois domingos de dezembro (manhã/tarde). Gabarito preliminar no último dia, após as 19h.",
    status: "window",
    windowLabel: "SSA3 início de nov; SSA1/2 dez (2026: 06 e 13/12)",
    windowStart: "11-01",
    sourceName: "UPE — SSA 2026",
    sourceUrl:
      "https://upe.br/primeiro-dia-de-provas-do-ssa-1-e-ssa-2-acontece-neste-domingo-06-12/",
    evidenceEdition: "SSA 2026",
  },
  /* Slice 8 vestibulinhos — confirmed tail + recurring windows.
     Exact dates only where an official source verified them
     (ETEC classification/enrollment, IFSP result); everything
     else is a labeled window from the last verified edition. */
  {
    id: "etec-classificacao-2027-1",
    exam: "etec",
    kind: "resultado",
    title: "ETEC — classificação geral (1º semestre 2027)",
    action:
      "Lista de classificação geral no site do Vestibulinho, a partir das 15h. Classificado não é convocado: acompanhe as listas da sua Etec.",
    status: "confirmed",
    startKey: "2027-01-11",
    endKey: "2027-01-11",
    sourceName: "Centro Paula Souza — calendário oficial do Vestibulinho Etec",
    sourceUrl: "https://vestibulinho.etec.sp.gov.br/calendario/",
    evidenceEdition: "Vestibulinho 1º semestre 2027",
  },
  {
    id: "etec-matricula-2027-1",
    exam: "etec",
    kind: "matricula",
    title: "ETEC — 1ª convocação e matrícula (1º semestre 2027)",
    action:
      "1ª convocação em 13/01/2027; matrícula nos dias 14 e 15/01/2027 na Etec, com os documentos do manual do candidato.",
    status: "confirmed",
    startKey: "2027-01-13",
    endKey: "2027-01-15",
    sourceName: "Centro Paula Souza — dúvidas frequentes oficiais do Vestibulinho",
    sourceUrl: "https://vestibulinho.etec.sp.gov.br/duvidas-frequentes/?c=6",
    evidenceEdition: "Vestibulinho 1º semestre 2027",
  },
  {
    id: "ifsp-resultado-2027-1",
    exam: "ifsp",
    kind: "resultado",
    title: "IFSP — resultado final e 1ª convocação (2027/1)",
    action:
      "Resultado final dos técnicos integrados e primeira convocação para matrícula no portal de processos seletivos do IFSP.",
    status: "confirmed",
    startKey: "2027-01-07",
    endKey: "2027-01-07",
    sourceName: "IFSP — Edital nº 166/2026 (técnicos integrados)",
    sourceUrl:
      "https://www.ifsp.edu.br/ultimas-noticias/6110-ifsp-publica-edital-com-4-504-vagas-em-cursos-tecnicos-integrados-ao-ensino-medio",
    evidenceEdition: "IFSP 2027/1",
  },
  {
    id: "etec-inscricao-window",
    exam: "etec",
    kind: "inscricao",
    title: "ETEC — inscrições do vestibulinho",
    action:
      "Inscrição só pelo site do Vestibulinho, com escolha de curso/unidade. Há isenção/redução da taxa para quem se enquadra: peça dentro do prazo do edital. O processo acontece duas vezes por ano.",
    status: "window",
    windowLabel: "1º semestre: set–nov (2026: 02/09–10/11); 2º semestre no 1º semestre do ano",
    windowStart: "09-01",
    sourceName: "Centro Paula Souza — Vestibulinho Etec",
    sourceUrl: "https://vestibulinho.etec.sp.gov.br/calendario/",
    evidenceEdition: "Vestibulinho 1º semestre 2027",
  },
  {
    id: "etec-prova-window",
    exam: "etec",
    kind: "prova",
    title: "ETEC — prova do vestibulinho",
    action:
      "50 questões-teste das 4 áreas, 4 horas, à tarde. Confira o local de exame no site dias antes e leve documento com foto, caneta preta ou azul, lápis, borracha e régua.",
    status: "window",
    windowLabel: "dezembro para o 1º semestre (2026: 06/12); junho para o 2º semestre",
    windowStart: "12-01",
    sourceName: "Centro Paula Souza — Vestibulinho Etec",
    sourceUrl: "https://vestibulinho.etec.sp.gov.br/calendario/",
    evidenceEdition: "Vestibulinho 1º semestre 2027",
  },
  {
    id: "cotuca-inscricao-window",
    exam: "cotuca",
    kind: "inscricao",
    title: "COTUCA — inscrições e isenção",
    action:
      "Isenção/redução costuma abrir no início de julho; inscrições de julho a agosto no site do exame do COTUCA.",
    status: "window",
    windowLabel: "isenção início de jul; inscrições jul–ago (2026: 16/07–20/08)",
    windowStart: "07-01",
    sourceName: "Edital do Exame de Seleção COTUCA-2027 (resumo público)",
    sourceUrl: "https://www.aprovatec.com.br/cotuca/",
    evidenceEdition: "COTUCA 2027",
  },
  {
    id: "cotuca-prova-window",
    exam: "cotuca",
    kind: "prova",
    title: "COTUCA — prova e redação",
    action:
      "36 questões (Português, Matemática e Ciências) + redação dissertativo-argumentativa, em 3h30. A redação é eliminatória.",
    status: "window",
    windowLabel: "fim de setembro (2026: 27/09, pela manhã)",
    windowStart: "09-20",
    sourceName: "Edital do Exame de Seleção COTUCA-2027 (resumo público)",
    sourceUrl: "https://www.aprovatec.com.br/cotuca/",
    evidenceEdition: "COTUCA 2027",
  },
  {
    id: "cotil-inscricao-window",
    exam: "cotil",
    kind: "inscricao",
    title: "COTIL — inscrições e isenção",
    action:
      "Inscrições de agosto ao início de outubro no site do processo seletivo do COTIL, com redução/isenção da taxa pelas regras do edital.",
    status: "window",
    windowLabel: "ago–início de out (2025: 12/08–06/10)",
    windowStart: "08-10",
    sourceName: "COTIL/Unicamp — processo seletivo (programa de estudos)",
    sourceUrl: "https://www.cotil.unicamp.br/processo_seletivo/programa-de-estudos/",
    evidenceEdition: "COTIL 2026",
  },
  {
    id: "cotil-prova-window",
    exam: "cotil",
    kind: "prova",
    title: "COTIL — prova e redação curta",
    action:
      "48 questões (Português, Matemática, Ciências, História e Geografia) + redação de 8 a 12 linhas, em 3h30, num domingo à tarde.",
    status: "window",
    windowLabel: "outubro (2025: 19/10)",
    windowStart: "10-10",
    sourceName: "COTIL/Unicamp — processo seletivo (programa de estudos)",
    sourceUrl: "https://www.cotil.unicamp.br/processo_seletivo/programa-de-estudos/",
    evidenceEdition: "COTIL 2026",
  },
  {
    id: "ifsp-inscricao-window",
    exam: "ifsp",
    kind: "inscricao",
    title: "IFSP — inscrições dos técnicos integrados",
    action:
      "Inscrição pelo portal de processos seletivos do IFSP, com isenção para quem se enquadra. Outros Institutos Federais têm editais e prazos próprios.",
    status: "window",
    windowLabel: "set–início de out (2026: 08/09–05/10)",
    windowStart: "09-05",
    sourceName: "IFSP — Edital nº 166/2026 (técnicos integrados)",
    sourceUrl:
      "https://www.ifsp.edu.br/ultimas-noticias/6110-ifsp-publica-edital-com-4-504-vagas-em-cursos-tecnicos-integrados-ao-ensino-medio",
    evidenceEdition: "IFSP 2027/1",
  },
  {
    id: "ifsp-prova-window",
    exam: "ifsp",
    kind: "prova",
    title: "IFSP — prova dos técnicos integrados",
    action:
      "30 questões: 15 de Língua Portuguesa e 15 de Matemática do 6º ao 9º ano, em 3 horas, no município do campus escolhido.",
    status: "window",
    windowLabel: "novembro (2026: 22/11)",
    windowStart: "11-15",
    sourceName: "IFSP — Edital nº 166/2026 (técnicos integrados)",
    sourceUrl:
      "https://www.ifsp.edu.br/ultimas-noticias/6110-ifsp-publica-edital-com-4-504-vagas-em-cursos-tecnicos-integrados-ao-ensino-medio",
    evidenceEdition: "IFSP 2027/1",
  },
  {
    id: "pedro-ii-inscricao-window",
    exam: "pedro-ii",
    kind: "inscricao",
    title: "Colégio Pedro II — inscrições",
    action:
      "Inscrições pela plataforma de concursos e seleções do CPII; confira o edital do ano para vagas por campus e isenção.",
    status: "window",
    windowLabel: "até agosto (2026: encerradas em 19/08)",
    windowStart: "07-15",
    sourceName: "Colégio Pedro II — Editais 2026 (resumo público)",
    sourceUrl:
      "https://cursomaciel.com.br/2026/12/22/colegio-pedro-ii-2027-vagas-resultado-matricula-provas/",
    evidenceEdition: "CPII 2027",
  },
  {
    id: "pedro-ii-prova-window",
    exam: "pedro-ii",
    kind: "prova",
    title: "Colégio Pedro II — prova e redação",
    action:
      "Ensino médio: 10 questões de Português + 10 de Matemática + redação argumentativa, em 3 horas. Zero em qualquer prova elimina.",
    status: "window",
    windowLabel: "outubro (2026: 18/10 para o ensino médio)",
    windowStart: "10-10",
    sourceName: "Colégio Pedro II — Edital nº 33/2026 (resumo público)",
    sourceUrl:
      "https://cursomaciel.com.br/2026/12/22/colegio-pedro-ii-2027-vagas-resultado-matricula-provas/",
    evidenceEdition: "CPII 2027",
  },
  {
    id: "militar-inscricao-window",
    exam: "colegio-militar",
    kind: "inscricao",
    title: "Colégio Militar — inscrições",
    action:
      "Inscrições de agosto a setembro; confira os limites de idade e as vagas (6º ano e, em poucos colégios, 1º ano do ensino médio) no edital do ano.",
    status: "window",
    windowLabel: "ago–set (2026: 17/08–17/09)",
    windowStart: "08-15",
    sourceName: "Edital nº 1/2026 DECEx/DEPA (resumo público)",
    sourceUrl:
      "https://militares.estrategia.com/portal/escolas-militares/exercito/colegios-militares/concurso-colegio-militar/",
    evidenceEdition: "Colégio Militar 2026/2027",
  },
  {
    id: "militar-prova-window",
    exam: "colegio-militar",
    kind: "prova",
    title: "Colégio Militar — exame intelectual",
    action:
      "Matemática e Língua Portuguesa + produção textual eliminatória (apto/inapto), em até 4h30. Mínimo de 5 em cada prova objetiva.",
    status: "window",
    windowLabel: "outubro (2026: 18/10)",
    windowStart: "10-10",
    sourceName: "Edital nº 1/2026 DECEx/DEPA (resumo público)",
    sourceUrl:
      "https://militares.estrategia.com/portal/escolas-militares/exercito/colegios-militares/concurso-colegio-militar/",
    evidenceEdition: "Colégio Militar 2026/2027",
  },
  {
    id: "faetec-inscricao-window",
    exam: "faetec",
    kind: "inscricao",
    title: "FAETEC — inscrições do técnico integrado",
    action:
      "Inscrições no fim do ano pelo site do processo seletivo da FAETEC; isenção e cotas têm prazo próprio, antes do fim das inscrições.",
    status: "window",
    windowLabel: "nov–dez (2026: isenção/cotas 23–30/11, inscrições até 20/12)",
    windowStart: "11-20",
    sourceName: "FAETEC Edital 2027.1 – 04 (resumo público)",
    sourceUrl:
      "https://cursomaciel.com.br/2026/12/04/faetec-2027-inscricao-prova-vagas-tecnico-integrado/",
    evidenceEdition: "FAETEC 2027.1",
  },
  {
    id: "faetec-prova-window",
    exam: "faetec",
    kind: "prova",
    title: "FAETEC — prova do técnico integrado",
    action:
      "40 questões: 20 de Língua Portuguesa e 20 de Matemática, sem redação, em 3h30 à tarde.",
    status: "window",
    windowLabel: "início de janeiro (2027: prova divulgada para 10/01)",
    windowStart: "01-05",
    sourceName: "FAETEC Edital 2027.1 – 04 (resumo público)",
    sourceUrl:
      "https://cursomaciel.com.br/2026/12/04/faetec-2027-inscricao-prova-vagas-tecnico-integrado/",
    evidenceEdition: "FAETEC 2027.1",
  },
  {
    id: "epcar-inscricao-window",
    exam: "epcar",
    kind: "inscricao",
    title: "EPCAR — inscrições",
    action:
      "Inscrições em março pelo site do Comando da Aeronáutica; confira idade (14 a 18 anos) e escolaridade nas instruções específicas do ano.",
    status: "window",
    windowLabel: "março (2026: 02–23/03)",
    windowStart: "03-01",
    sourceName: "Instruções Específicas EA CPCAR 2027 (resumo público)",
    sourceUrl:
      "https://militares.estrategia.com/portal/escolas-militares/fab/epcar/concurso-epcar/",
    evidenceEdition: "EPCAR 2027",
  },
  {
    id: "epcar-prova-window",
    exam: "epcar",
    kind: "prova",
    title: "EPCAR — provas escritas e redação",
    action:
      "48 questões (16 de Inglês, 16 de Matemática, 16 de Português) + redação, em 5h20 num único dia. Mínimo de 5 em cada prova.",
    status: "window",
    windowLabel: "junho (2026: 21/06)",
    windowStart: "06-15",
    sourceName: "Instruções Específicas EA CPCAR 2027 (resumo público)",
    sourceUrl:
      "https://militares.estrategia.com/portal/escolas-militares/fab/epcar/concurso-epcar/",
    evidenceEdition: "EPCAR 2027",
  },
];

export interface CalendarView {
  confirmedUpcoming: CalendarEntry[];
  /** Windows ordered by next occurrence from today. */
  windows: { entry: CalendarEntry; nextWindowStartKey: string; daysUntil: number }[];
}

function daysBetweenKeys(fromKey: string, toKey: string): number {
  const from = Date.parse(`${fromKey}T00:00:00Z`);
  const to = Date.parse(`${toKey}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

/** Next occurrence (this year or next) of a recurring window start. */
export function nextWindowStartKey(entry: CalendarEntry, todayKey: string): string {
  const monthDay = entry.windowStart ?? "01-01";
  const year = Number(todayKey.slice(0, 4));
  const thisYear = `${year}-${monthDay}`;
  // A window that started up to 45 days ago may still be open.
  return daysBetweenKeys(thisYear, todayKey) > 45 ? `${year + 1}-${monthDay}` : thisYear;
}

export function calendarView(todayKey: string, exams?: readonly CalendarExam[]): CalendarView {
  const wanted = exams ? new Set(exams) : null;
  const entries = CALENDAR_ENTRIES.filter((entry) => !wanted || wanted.has(entry.exam));
  const confirmedUpcoming = entries
    .filter(
      (entry) =>
        entry.status === "confirmed" && entry.endKey !== undefined && entry.endKey >= todayKey,
    )
    .sort((a, b) => (a.startKey ?? "").localeCompare(b.startKey ?? ""));
  const windows = entries
    .filter((entry) => entry.status === "window")
    .map((entry) => {
      const nextWindowStartKeyValue = nextWindowStartKey(entry, todayKey);
      return {
        entry,
        nextWindowStartKey: nextWindowStartKeyValue,
        daysUntil: daysBetweenKeys(todayKey, nextWindowStartKeyValue),
      };
    })
    .sort((a, b) => a.daysUntil - b.daysUntil);
  return { confirmedUpcoming, windows };
}

/* Calendar alerts under the Slice 5 notification budget ------------- */

/**
 * Bureaucracy alerts share the Slice 5 budget: at most ONE
 * app-initiated notification per day across retention nudge +
 * calendar alert, never before 07:00 or at/after 21:00. A calendar
 * alert wins its day (irreversible deadlines); the retention nudge
 * is suppressed that day instead of stacking. Only CONFIRMED dates
 * get D-30/D-7/D-1 alerts; recurring windows get one gentle
 * "confirme no edital" reminder 14 days before the window start —
 * never presented as an exact deadline.
 */
export const CALENDAR_ALERT_OFFSETS_CONFIRMED = [30, 7, 1] as const;
export const CALENDAR_ALERT_OFFSET_WINDOW = 14;

export interface PlannedCalendarAlert {
  identifier: string;
  entryId: string;
  dateKey: string;
  fireAtMs: number;
  /** confirmed = exact date; window = "confirme no edital" reminder. */
  exact: boolean;
  daysBefore: number;
}

export function planCalendarAlerts(input: {
  now: Date;
  todayKey: string;
  timeZone: string;
  /** Anchor hour from Slice 5 intention/median; clamped 07:00–20:45. */
  anchor: { hour: number; minute: number };
  horizonDays?: number;
}): PlannedCalendarAlert[] {
  const horizon = input.horizonDays ?? 60;
  const hour = Math.min(20, Math.max(7, input.anchor.hour));
  const minute = hour === 20 ? Math.min(45, input.anchor.minute) : input.anchor.minute;
  const alerts: PlannedCalendarAlert[] = [];
  const usedDays = new Set<string>();
  const candidates: PlannedCalendarAlert[] = [];
  for (const entry of CALENDAR_ENTRIES) {
    if (entry.status === "confirmed" && entry.startKey) {
      for (const offset of CALENDAR_ALERT_OFFSETS_CONFIRMED) {
        candidates.push({
          identifier: "",
          entryId: entry.id,
          dateKey: addDaysToDateKey(entry.startKey, -offset),
          fireAtMs: 0,
          exact: true,
          daysBefore: offset,
        });
      }
    } else if (entry.status === "window") {
      const start = nextWindowStartKey(entry, input.todayKey);
      candidates.push({
        identifier: "",
        entryId: entry.id,
        dateKey: addDaysToDateKey(start, -CALENDAR_ALERT_OFFSET_WINDOW),
        fireAtMs: 0,
        exact: false,
        daysBefore: CALENDAR_ALERT_OFFSET_WINDOW,
      });
    }
  }
  // Exact alerts first, then nearest; one per day (budget).
  candidates.sort(
    (a, b) => Number(b.exact) - Number(a.exact) || a.dateKey.localeCompare(b.dateKey),
  );
  for (const candidate of candidates) {
    if (candidate.dateKey < input.todayKey) continue;
    if (daysBetweenKeys(input.todayKey, candidate.dateKey) > horizon) continue;
    if (usedDays.has(candidate.dateKey)) continue;
    const fireAt = zonedTimeToUtc(candidate.dateKey, hour, minute, input.timeZone);
    if (fireAt.getTime() <= input.now.getTime()) continue;
    usedDays.add(candidate.dateKey);
    alerts.push({
      ...candidate,
      identifier: `calendar-${candidate.dateKey}`,
      fireAtMs: fireAt.getTime(),
    });
  }
  return alerts.sort((a, b) => a.fireAtMs - b.fireAtMs);
}

/**
 * Merge a planned retention nudge with calendar alerts under the
 * shared max-1/day budget: if a calendar alert occupies the nudge's
 * day, the nudge is suppressed (returns null) — never two
 * app-initiated notifications on the same day.
 */
export function suppressNudgeOnCalendarDays<T extends { dateKey: string }>(
  nudge: T | null,
  alerts: readonly PlannedCalendarAlert[],
): T | null {
  if (!nudge) return null;
  return alerts.some((alert) => alert.dateKey === nudge.dateKey) ? null : nudge;
}

export function calendarEntryById(id: string): CalendarEntry | null {
  return CALENDAR_ENTRIES.find((entry) => entry.id === id) ?? null;
}

/* ------------------------------------------------------------------ */
/* 2. Lei seca Direito pack                                            */
/* ------------------------------------------------------------------ */

export type LeiSecaArea = "constitucional" | "administrativo" | "penal" | "civil";

export interface LeiSecaArticle {
  id: string;
  area: LeiSecaArea;
  /** e.g. "Constituição Federal", "Código Penal". */
  law: string;
  /** e.g. "Art. 5º, caput". */
  article: string;
  /** Short official excerpt (Lei 9.610/1998 art. 8º, IV). */
  excerpt: string;
  /** Key terms blanked by cloze / swapped by true-false. */
  keyTerms: readonly string[];
  /** Original one-line gloss (not part of the legal text). */
  gloss: string;
  sourceUrl: string;
}

const PLANALTO_CF = "https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm";
const PLANALTO_CP = "https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848compilado.htm";
const PLANALTO_CC = "https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm";
const PLANALTO_9784 = "https://www.planalto.gov.br/ccivil_03/leis/l9784.htm";
const PLANALTO_8429 = "https://www.planalto.gov.br/ccivil_03/leis/l8429.htm";

/**
 * Starter pack: short excerpts/structure only. Honest coverage:
 * 16 high-incidence articles across the four areas — a foothold for
 * lei-seca practice, not the full codes. Full texts stay one tap
 * away at Planalto (link, never a bundled scrape); runtime fetch of
 * the official page is optional and data-saver gated by callers.
 */
export const LEI_SECA_ARTICLES: readonly LeiSecaArticle[] = [
  {
    id: "cf-art1",
    area: "constitucional",
    law: "Constituição Federal",
    article: "Art. 1º, caput",
    excerpt:
      "A República Federativa do Brasil, formada pela união indissolúvel dos Estados e Municípios e do Distrito Federal, constitui-se em Estado Democrático de Direito.",
    keyTerms: ["indissolúvel", "Estado Democrático de Direito"],
    gloss:
      "Fundamentos no mesmo artigo: soberania, cidadania, dignidade da pessoa humana, valores sociais do trabalho e da livre iniciativa e pluralismo político.",
    sourceUrl: PLANALTO_CF,
  },
  {
    id: "cf-art5-caput",
    area: "constitucional",
    law: "Constituição Federal",
    article: "Art. 5º, caput",
    excerpt:
      "Todos são iguais perante a lei, sem distinção de qualquer natureza, garantindo-se aos brasileiros e aos estrangeiros residentes no País a inviolabilidade do direito à vida, à liberdade, à igualdade, à segurança e à propriedade.",
    keyTerms: ["iguais perante a lei", "inviolabilidade", "estrangeiros residentes"],
    gloss: "O rol do art. 5º protege brasileiros e estrangeiros residentes no País.",
    sourceUrl: PLANALTO_CF,
  },
  {
    id: "cf-art5-ii",
    area: "constitucional",
    law: "Constituição Federal",
    article: "Art. 5º, II",
    excerpt:
      "Ninguém será obrigado a fazer ou deixar de fazer alguma coisa senão em virtude de lei.",
    keyTerms: ["em virtude de lei"],
    gloss: "Princípio da legalidade para o particular: pode tudo que a lei não proíbe.",
    sourceUrl: PLANALTO_CF,
  },
  {
    id: "cf-art5-xxxix",
    area: "constitucional",
    law: "Constituição Federal",
    article: "Art. 5º, XXXIX",
    excerpt: "Não há crime sem lei anterior que o defina, nem pena sem prévia cominação legal.",
    keyTerms: ["lei anterior", "prévia cominação legal"],
    gloss: "Anterioridade penal: crime e pena exigem lei anterior ao fato.",
    sourceUrl: PLANALTO_CF,
  },
  {
    id: "cf-art37-caput",
    area: "administrativo",
    law: "Constituição Federal",
    article: "Art. 37, caput",
    excerpt:
      "A administração pública direta e indireta de qualquer dos Poderes da União, dos Estados, do Distrito Federal e dos Municípios obedecerá aos princípios de legalidade, impessoalidade, moralidade, publicidade e eficiência.",
    keyTerms: ["legalidade", "impessoalidade", "moralidade", "publicidade", "eficiência"],
    gloss: "Os cinco princípios expressos: LIMPE.",
    sourceUrl: PLANALTO_CF,
  },
  {
    id: "lei9784-art2",
    area: "administrativo",
    law: "Lei nº 9.784/1999 (processo administrativo)",
    article: "Art. 2º, caput",
    excerpt:
      "A Administração Pública obedecerá, dentre outros, aos princípios da legalidade, finalidade, motivação, razoabilidade, proporcionalidade, moralidade, ampla defesa, contraditório, segurança jurídica, interesse público e eficiência.",
    keyTerms: ["motivação", "razoabilidade", "proporcionalidade", "ampla defesa", "contraditório"],
    gloss: "A Lei 9.784 amplia o rol do art. 37 da CF para o processo administrativo federal.",
    sourceUrl: PLANALTO_9784,
  },
  {
    id: "cf-art37-6",
    area: "administrativo",
    law: "Constituição Federal",
    article: "Art. 37, § 6º",
    excerpt:
      "As pessoas jurídicas de direito público e as de direito privado prestadoras de serviços públicos responderão pelos danos que seus agentes, nessa qualidade, causarem a terceiros, assegurado o direito de regresso contra o responsável nos casos de dolo ou culpa.",
    keyTerms: ["prestadoras de serviços públicos", "direito de regresso", "dolo ou culpa"],
    gloss: "Responsabilidade objetiva do Estado; regresso contra o agente exige dolo ou culpa.",
    sourceUrl: PLANALTO_CF,
  },
  {
    id: "lei8429-art1",
    area: "administrativo",
    law: "Lei nº 8.429/1992 (improbidade administrativa)",
    article: "Art. 1º, caput (redação da Lei nº 14.230/2021)",
    excerpt:
      "O sistema de responsabilização por atos de improbidade administrativa tutelará a probidade na organização do Estado e no exercício de suas funções, como forma de assegurar a integridade do patrimônio público e social.",
    keyTerms: ["probidade", "patrimônio público e social"],
    gloss: "Após 2021, improbidade exige dolo; não há mais modalidade culposa.",
    sourceUrl: PLANALTO_8429,
  },
  {
    id: "cp-art1",
    area: "penal",
    law: "Código Penal (Decreto-Lei nº 2.848/1940)",
    article: "Art. 1º",
    excerpt: "Não há crime sem lei anterior que o defina. Não há pena sem prévia cominação legal.",
    keyTerms: ["lei anterior", "prévia cominação legal"],
    gloss: "Legalidade e anterioridade penais, espelhando o art. 5º, XXXIX, da CF.",
    sourceUrl: PLANALTO_CP,
  },
  {
    id: "cp-art13",
    area: "penal",
    law: "Código Penal",
    article: "Art. 13, caput",
    excerpt:
      "O resultado, de que depende a existência do crime, somente é imputável a quem lhe deu causa. Considera-se causa a ação ou omissão sem a qual o resultado não teria ocorrido.",
    keyTerms: ["imputável", "ação ou omissão", "não teria ocorrido"],
    gloss: "Teoria da equivalência dos antecedentes (conditio sine qua non).",
    sourceUrl: PLANALTO_CP,
  },
  {
    id: "cp-art18",
    area: "penal",
    law: "Código Penal",
    article: "Art. 18, I e II",
    excerpt:
      "Diz-se o crime: doloso, quando o agente quis o resultado ou assumiu o risco de produzi-lo; culposo, quando o agente deu causa ao resultado por imprudência, negligência ou imperícia.",
    keyTerms: ["quis o resultado", "assumiu o risco", "imprudência", "negligência", "imperícia"],
    gloss: "Dolo direto e eventual; culpa por imprudência, negligência ou imperícia.",
    sourceUrl: PLANALTO_CP,
  },
  {
    id: "cp-art23",
    area: "penal",
    law: "Código Penal",
    article: "Art. 23, caput",
    excerpt:
      "Não há crime quando o agente pratica o fato em estado de necessidade, em legítima defesa, em estrito cumprimento de dever legal ou no exercício regular de direito.",
    keyTerms: [
      "estado de necessidade",
      "legítima defesa",
      "estrito cumprimento de dever legal",
      "exercício regular de direito",
    ],
    gloss: "As quatro excludentes de ilicitude do art. 23.",
    sourceUrl: PLANALTO_CP,
  },
  {
    id: "cc-art1",
    area: "civil",
    law: "Código Civil (Lei nº 10.406/2002)",
    article: "Art. 1º",
    excerpt: "Toda pessoa é capaz de direitos e deveres na ordem civil.",
    keyTerms: ["capaz de direitos e deveres"],
    gloss: "Capacidade de direito (gozo) é universal; capacidade de fato varia.",
    sourceUrl: PLANALTO_CC,
  },
  {
    id: "cc-art104",
    area: "civil",
    law: "Código Civil",
    article: "Art. 104",
    excerpt:
      "A validade do negócio jurídico requer: agente capaz; objeto lícito, possível, determinado ou determinável; forma prescrita ou não defesa em lei.",
    keyTerms: ["agente capaz", "objeto lícito", "forma prescrita"],
    gloss: "Requisitos de validade do negócio jurídico.",
    sourceUrl: PLANALTO_CC,
  },
  {
    id: "cc-art186",
    area: "civil",
    law: "Código Civil",
    article: "Art. 186",
    excerpt:
      "Aquele que, por ação ou omissão voluntária, negligência ou imprudência, violar direito e causar dano a outrem, ainda que exclusivamente moral, comete ato ilícito.",
    keyTerms: [
      "ação ou omissão voluntária",
      "violar direito",
      "causar dano",
      "exclusivamente moral",
    ],
    gloss: "Ato ilícito civil: conduta, violação de direito e dano (inclusive moral).",
    sourceUrl: PLANALTO_CC,
  },
  {
    id: "cc-art927",
    area: "civil",
    law: "Código Civil",
    article: "Art. 927, caput",
    excerpt: "Aquele que, por ato ilícito, causar dano a outrem, fica obrigado a repará-lo.",
    keyTerms: ["ato ilícito", "obrigado a repará-lo"],
    gloss: "Dever de indenizar como consequência do ato ilícito dos arts. 186 e 187.",
    sourceUrl: PLANALTO_CC,
  },
];

export function leiSecaCoverage(): Record<LeiSecaArea, number> {
  const coverage: Record<LeiSecaArea, number> = {
    constitucional: 0,
    administrativo: 0,
    penal: 0,
    civil: 0,
  };
  for (const article of LEI_SECA_ARTICLES) coverage[article.area] += 1;
  return coverage;
}

export type LeiSecaExerciseKind = "cloze" | "true_false" | "matching";

export interface LeiSecaExercise {
  id: string;
  kind: LeiSecaExerciseKind;
  articleId: string;
  area: LeiSecaArea;
  /** Prompt WITHOUT the answer (safe pre-attempt). */
  prompt: string;
  options: string[];
  /** Index into options; UI reveals only after the attempt. */
  correctIndex: number;
  /** Post-attempt explanation, grounded in the article text. */
  explanation: string;
  attribution: string;
  sourceUrl: string;
}

function seededIndex(seed: string, length: number): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return length === 0 ? 0 : (hash >>> 0) % length;
}

function attributionOf(article: LeiSecaArticle): string {
  return `${article.law}, ${article.article} — texto oficial (Planalto). Textos legais não são protegidos por direitos autorais (Lei nº 9.610/1998, art. 8º, IV).`;
}

/** Deterministic cloze: blank one key term, distractors from the pack. */
export function leiSecaCloze(article: LeiSecaArticle, seed: string): LeiSecaExercise {
  const term = article.keyTerms[
    seededIndex(`${seed}:${article.id}`, article.keyTerms.length)
  ] as string;
  const blanked = article.excerpt.replace(term, "_____");
  const distractors = LEI_SECA_ARTICLES.filter((other) => other.id !== article.id)
    .flatMap((other) => other.keyTerms)
    .filter((candidate) => normalizeSearchText(candidate) !== normalizeSearchText(term));
  const picks: string[] = [];
  let cursor = seededIndex(`${seed}:distractors:${article.id}`, Math.max(1, distractors.length));
  for (let guard = 0; picks.length < 3 && guard < distractors.length * 2; guard++) {
    const candidate = distractors[cursor % distractors.length] as string;
    if (!picks.includes(candidate)) picks.push(candidate);
    cursor += 7;
  }
  const options = [...picks];
  const correctIndex = seededIndex(`${seed}:pos:${article.id}`, options.length + 1);
  options.splice(correctIndex, 0, term);
  return {
    id: `leiseca-cloze-${article.id}`,
    kind: "cloze",
    articleId: article.id,
    area: article.area,
    prompt: `Complete o texto legal (${article.law}, ${article.article}): “${blanked}”`,
    options,
    correctIndex,
    explanation: `Texto completo: “${article.excerpt}” ${article.gloss}`,
    attribution: attributionOf(article),
    sourceUrl: article.sourceUrl,
  };
}

/**
 * Deterministic true/false: half the time the excerpt is verbatim
 * (true), half the time one key term is swapped for a term from
 * another article (false). The swap is the only change, so the
 * exercise is grounded in the official text either way.
 */
export function leiSecaTrueFalse(article: LeiSecaArticle, seed: string): LeiSecaExercise {
  const makeFalse = seededIndex(`${seed}:tf:${article.id}`, 2) === 1;
  let statement = article.excerpt;
  let swapped: string | null = null;
  if (makeFalse) {
    const term = article.keyTerms[
      seededIndex(`${seed}:term:${article.id}`, article.keyTerms.length)
    ] as string;
    const foreign = LEI_SECA_ARTICLES.filter(
      (other) => other.id !== article.id && other.area !== article.area,
    ).flatMap((other) => other.keyTerms);
    swapped = foreign[seededIndex(`${seed}:swap:${article.id}`, foreign.length)] as string;
    statement = statement.replace(term, swapped);
  }
  return {
    id: `leiseca-tf-${article.id}`,
    kind: "true_false",
    articleId: article.id,
    area: article.area,
    prompt: `Segundo ${article.law}, ${article.article}, é correto afirmar: “${statement}”`,
    options: ["Verdadeiro", "Falso"],
    correctIndex: makeFalse ? 1 : 0,
    explanation: makeFalse
      ? `Falso: o termo foi trocado. Texto oficial: “${article.excerpt}” ${article.gloss}`
      : `Verdadeiro: é a letra do texto oficial. ${article.gloss}`,
    attribution: attributionOf(article),
    sourceUrl: article.sourceUrl,
  };
}

/** Deterministic matching: which article says this excerpt? */
export function leiSecaMatching(article: LeiSecaArticle, seed: string): LeiSecaExercise {
  const sameArea = LEI_SECA_ARTICLES.filter(
    (other) => other.id !== article.id && other.area === article.area,
  );
  const others = LEI_SECA_ARTICLES.filter((other) => other.id !== article.id);
  const pool = sameArea.length >= 3 ? sameArea : others;
  const picks: LeiSecaArticle[] = [];
  let cursor = seededIndex(`${seed}:match:${article.id}`, Math.max(1, pool.length));
  for (let guard = 0; picks.length < 3 && guard < pool.length * 2; guard++) {
    const candidate = pool[cursor % pool.length] as LeiSecaArticle;
    if (!picks.some((pick) => pick.id === candidate.id)) picks.push(candidate);
    cursor += 1;
  }
  const label = (item: LeiSecaArticle) => `${item.law} — ${item.article}`;
  const options = picks.map(label);
  const correctIndex = seededIndex(`${seed}:mpos:${article.id}`, options.length + 1);
  options.splice(correctIndex, 0, label(article));
  return {
    id: `leiseca-match-${article.id}`,
    kind: "matching",
    articleId: article.id,
    area: article.area,
    prompt: `O trecho a seguir é de qual dispositivo? “${article.excerpt}”`,
    options,
    correctIndex,
    explanation: `É ${label(article)}. ${article.gloss}`,
    attribution: attributionOf(article),
    sourceUrl: article.sourceUrl,
  };
}

/** One deterministic session: mixed kinds, optionally one area. */
export function leiSecaSession(seed: string, area?: LeiSecaArea, count = 10): LeiSecaExercise[] {
  const pool = LEI_SECA_ARTICLES.filter((article) => !area || article.area === area);
  const ordered = [...pool].sort(
    (a, b) =>
      seededIndex(`${seed}:order:${a.id}`, 100_000) - seededIndex(`${seed}:order:${b.id}`, 100_000),
  );
  const kinds: LeiSecaExerciseKind[] = ["cloze", "true_false", "matching"];
  return ordered.slice(0, Math.max(1, count)).map((article, index) => {
    const kind = kinds[index % kinds.length] as LeiSecaExerciseKind;
    if (kind === "cloze") return leiSecaCloze(article, seed);
    if (kind === "true_false") return leiSecaTrueFalse(article, seed);
    return leiSecaMatching(article, seed);
  });
}

/**
 * Grounded AI case prompt (optional plus, keyless chain): the model
 * must apply ONLY the quoted article and cite it; the deterministic
 * exercises above never depend on AI.
 */
export function leiSecaAiCasePrompt(article: LeiSecaArticle): string {
  return [
    "Crie um caso prático curto (situação-problema) de concurso para o dispositivo abaixo.",
    "Use SOMENTE o texto citado como fundamento; não invente outros artigos.",
    "Depois do caso, faça uma pergunta objetiva com 4 alternativas e indique o gabarito comentado citando o dispositivo.",
    `Dispositivo: ${article.law}, ${article.article}.`,
    `Texto oficial: “${article.excerpt}”`,
  ].join("\n");
}

/**
 * Extract one article's text from a fetched Planalto page (runtime,
 * keyless, caller applies deadline + data-saver gate). Tolerant
 * plain-text extraction; returns null when not found — the embedded
 * excerpt remains the offline fallback.
 */
export function extractPlanaltoArticle(html: string, articleLabel: string): string | null {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const needle = normalizeSearchText(articleLabel);
  const normalized = normalizeSearchText(text);
  const at = normalized.indexOf(needle);
  if (at < 0) return null;
  // Normalized text is index-aligned for our ASCII-folded labels in
  // practice; slice generously and cap the excerpt length.
  const slice = text.slice(at, at + 600).trim();
  return slice.length >= 20 ? slice : null;
}

/* ------------------------------------------------------------------ */
/* 3. Essay theme bank + repertório + pre-checks + simulado slot       */
/* ------------------------------------------------------------------ */

export interface EssayTheme {
  id: string;
  title: string;
  /** enem = factual past theme (title only); training = original. */
  origin: "enem" | "training";
  year?: number;
  /** INEP caderno/provas page for past themes (link-only motivators). */
  sourceUrl?: string;
  axis: string;
}

const INEP_PROVAS =
  "https://www.gov.br/inep/pt-br/areas-de-atuacao/avaliacao-e-exames-educacionais/enem/provas-e-gabaritos";

/**
 * Factual past ENEM themes (titles are facts; motivator texts are
 * NOT bundled — the INEP link carries the official caderno) plus
 * original training themes in ENEM style, labeled as training.
 */
export const ESSAY_THEMES: readonly EssayTheme[] = [
  {
    id: "enem-2025",
    origin: "enem",
    year: 2025,
    title: "Perspectivas acerca do envelhecimento na sociedade brasileira",
    axis: "sociedade",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2024",
    origin: "enem",
    year: 2024,
    title: "Desafios para a valorização da herança africana no Brasil",
    axis: "cultura",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2023",
    origin: "enem",
    year: 2023,
    title:
      "Desafios para o enfrentamento da invisibilidade do trabalho de cuidado realizado pela mulher no Brasil",
    axis: "gênero e trabalho",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2022",
    origin: "enem",
    year: 2022,
    title: "Desafios para a valorização de comunidades e povos tradicionais no Brasil",
    axis: "cultura",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2021",
    origin: "enem",
    year: 2021,
    title: "Invisibilidade e registro civil: garantia de acesso à cidadania no Brasil",
    axis: "cidadania",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2020",
    origin: "enem",
    year: 2020,
    title: "O estigma associado às doenças mentais na sociedade brasileira",
    axis: "saúde",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2019",
    origin: "enem",
    year: 2019,
    title: "Democratização do acesso ao cinema no Brasil",
    axis: "cultura",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2018",
    origin: "enem",
    year: 2018,
    title: "Manipulação do comportamento do usuário pelo controle de dados na internet",
    axis: "tecnologia",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2017",
    origin: "enem",
    year: 2017,
    title: "Desafios para a formação educacional de surdos no Brasil",
    axis: "educação e inclusão",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "enem-2016",
    origin: "enem",
    year: 2016,
    title: "Caminhos para combater a intolerância religiosa no Brasil",
    axis: "cidadania",
    sourceUrl: INEP_PROVAS,
  },
  {
    id: "treino-ia-educacao",
    origin: "training",
    title: "Desafios para o uso ético da inteligência artificial na educação brasileira",
    axis: "tecnologia e educação",
  },
  {
    id: "treino-clima-cidades",
    origin: "training",
    title: "Caminhos para tornar as cidades brasileiras mais resilientes às mudanças climáticas",
    axis: "meio ambiente",
  },
  {
    id: "treino-trabalho-plataforma",
    origin: "training",
    title: "Desafios para garantir direitos aos trabalhadores de plataformas digitais no Brasil",
    axis: "trabalho",
  },
  {
    id: "treino-saude-mental-jovens",
    origin: "training",
    title: "Desafios para promover a saúde mental de jovens na era das redes sociais",
    axis: "saúde e tecnologia",
  },
  {
    id: "treino-seguranca-alimentar",
    origin: "training",
    title: "Caminhos para combater a insegurança alimentar no Brasil",
    axis: "sociedade",
  },
  {
    id: "treino-desinformacao",
    origin: "training",
    title: "Desafios para enfrentar a desinformação em processos eleitorais no Brasil",
    axis: "cidadania e tecnologia",
  },
];

export interface RepertorioCard {
  id: string;
  /** Short original summary — never a copied text. */
  title: string;
  summary: string;
  /** Axes/themes it legitimately supports (productive use). */
  axes: readonly string[];
  /** How to connect it to an argument (not a ready-made paragraph). */
  useHint: string;
}

/** Original repertório summaries; productive use beats name-dropping. */
export const REPERTORIO_CARDS: readonly RepertorioCard[] = [
  {
    id: "cf-dignidade",
    title: "Constituição Federal de 1988 — dignidade e direitos sociais",
    summary:
      "A CF/88 funda o Estado na dignidade da pessoa humana (art. 1º, III) e lista direitos sociais como educação, saúde, trabalho e moradia (art. 6º).",
    axes: ["cidadania", "sociedade", "saúde", "educação e inclusão"],
    useHint:
      "Use para mostrar a distância entre o direito garantido e a realidade do tema — e cobre o agente responsável na proposta.",
  },
  {
    id: "bauman-modernidade",
    title: "Zygmunt Bauman — modernidade líquida",
    summary:
      "Relações e instituições se tornam fluidas e instáveis; o indivíduo é cobrado a resolver sozinho problemas estruturais.",
    axes: ["tecnologia", "saúde e tecnologia", "trabalho"],
    useHint: "Conecte à individualização do problema do tema, sem transformar o autor em enfeite.",
  },
  {
    id: "arendt-banalidade",
    title: "Hannah Arendt — banalidade do mal",
    summary:
      "Injustiças se perpetuam também pela omissão e pela normalização, não só por atos extremos.",
    axes: ["cidadania", "cultura", "gênero e trabalho"],
    useHint: "Serve para argumentar o papel do silêncio social na manutenção do problema.",
  },
  {
    id: "freire-educacao",
    title: "Paulo Freire — educação libertadora",
    summary:
      "Educação como prática de liberdade e leitura crítica do mundo, contra a mera transmissão de conteúdo.",
    axes: ["educação e inclusão", "tecnologia e educação"],
    useHint:
      "Use para defender formação crítica (midiática, digital, cidadã) como parte da solução.",
  },
  {
    id: "ods-onu",
    title: "ODS da ONU (Agenda 2030)",
    summary:
      "Objetivos globais como educação de qualidade (4), igualdade de gênero (5), redução das desigualdades (10) e ação climática (13).",
    axes: ["meio ambiente", "gênero e trabalho", "sociedade"],
    useHint: "Cite o objetivo específico do tema e ligue a meta a uma ação concreta no Brasil.",
  },
  {
    id: "ibge-dados",
    title: "Dados oficiais (IBGE/Inep) — uso responsável",
    summary:
      "Estatísticas oficiais dão concretude ao argumento, desde que você saiba o que o número mede e de quando ele é.",
    axes: ["sociedade", "trabalho", "saúde"],
    useHint:
      "Nunca invente número: se não lembra a fonte, descreva a tendência sem percentual falso.",
  },
];

/** C5 (proposta de intervenção) checklist — the five INEP elements. */
export const C5_CHECKLIST = [
  { id: "agente", label: "Agente: quem vai agir (governo, escola, mídia, sociedade…)" },
  { id: "acao", label: "Ação: o que será feito, com verbo claro" },
  { id: "meio", label: "Meio/modo: como será feito (por meio de…)" },
  { id: "finalidade", label: "Finalidade: para quê (a fim de…)" },
  {
    id: "detalhamento",
    label: "Detalhamento: um elemento aprofundado (exemplo, justificativa ou desdobramento)",
  },
] as const;

export interface EssayPrecheck {
  id: string;
  ok: boolean;
  /** pt-BR, deterministic, no AI involved. */
  message: string;
}

const C5_SIGNALS: Record<string, RegExp> = {
  agente:
    /\b(governo|minist[ée]rio|secretaria|escola|m[íi]dia|sociedade|fam[íi]lia|empresa|universidade|prefeitura|congresso|estado|ongs?|comunidade)\b/i,
  acao: /\b(deve|devem|precisa|precisam|criar|promover|investir|implementar|desenvolver|garantir|oferecer|realizar|ampliar|fiscalizar)\b/i,
  meio: /\b(por meio de|atrav[ée]s de|mediante|com a cria[çc][ãa]o|por interm[ée]dio)\b/i,
  finalidade:
    /\b(a fim de|para que|com o objetivo de|visando|de modo a|para garantir|para reduzir|para promover)\b/i,
  detalhamento: /\b(por exemplo|como|tal como|especificamente|isto [ée]|ou seja)\b/i,
};

/**
 * Deterministic pre-checks that run BEFORE any AI correction:
 * structure, length, paragraphing, C5 signals in the conclusion,
 * connective variety and theme-keyword presence. They never grade;
 * they catch the mechanical zeros/penalties first, offline.
 */
export function essayPrechecks(text: string, themeTitle?: string | null): EssayPrecheck[] {
  const trimmed = text.trim();
  const paragraphs = trimmed
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const lines = paragraphs.length;
  const conclusion = paragraphs[paragraphs.length - 1] ?? "";
  const checks: EssayPrecheck[] = [];
  checks.push({
    id: "lines",
    ok: words >= 120,
    message:
      words >= 120
        ? "Extensão mínima ok para desenvolver o tema."
        : "Texto muito curto: o ENEM espera até 30 linhas; desenvolva tese, argumentos e proposta.",
  });
  checks.push({
    id: "paragraphs",
    ok: lines >= 3 && lines <= 5,
    message:
      lines >= 3 && lines <= 5
        ? "Estrutura em parágrafos ok (introdução, desenvolvimento, conclusão)."
        : "Organize em 3–5 parágrafos: introdução, 1–2 de desenvolvimento e conclusão.",
  });
  for (const item of C5_CHECKLIST) {
    const signal = C5_SIGNALS[item.id];
    const ok = signal ? signal.test(conclusion) : false;
    checks.push({
      id: `c5-${item.id}`,
      ok,
      message: ok
        ? `C5 — ${item.label.split(":")[0]}: sinal encontrado na conclusão.`
        : `C5 — confira: ${item.label}.`,
    });
  }
  const connectives = [
    "portanto",
    "contudo",
    "entretanto",
    "além disso",
    "por outro lado",
    "dessa forma",
    "em primeiro lugar",
    "consequentemente",
    "no entanto",
    "assim",
    "logo",
    "todavia",
  ];
  const normalized = normalizeSearchText(trimmed);
  const found = connectives.filter((word) => normalized.includes(normalizeSearchText(word)));
  checks.push({
    id: "connectives",
    ok: found.length >= 3,
    message:
      found.length >= 3
        ? "Conectivos variados encontrados (C4)."
        : "Use conectivos variados entre frases e parágrafos (portanto, contudo, além disso…).",
  });
  if (themeTitle) {
    const keywords = normalizeSearchText(themeTitle)
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 5);
    const hit = keywords.some((word) => normalized.includes(word));
    checks.push({
      id: "theme",
      ok: hit,
      message: hit
        ? "O texto dialoga com palavras-chave do tema."
        : "Confira a fuga ao tema: nenhuma palavra-chave do tema apareceu no texto.",
    });
  }
  checks.push({
    id: "first-person",
    ok: !/\b(eu acho|na minha opini[ãa]o|eu acredito)\b/i.test(trimmed),
    message: /\b(eu acho|na minha opini[ãa]o|eu acredito)\b/i.test(trimmed)
      ? "Evite marcas de primeira pessoa opinativa; argumente com repertório."
      : "Sem marcas opinativas de primeira pessoa.",
  });
  return checks;
}

/** Essay slot inside a generic simulado (exam-like, optional). */
export interface SimuladoEssaySlot {
  theme: EssayTheme;
  /** Extra minutes added to the simulado timer for the essay. */
  extraMinutes: number;
  c5Checklist: typeof C5_CHECKLIST;
}

export function simuladoEssaySlot(seed: string, includeEssay: boolean): SimuladoEssaySlot | null {
  if (!includeEssay) return null;
  const theme = ESSAY_THEMES[seededIndex(`essay-slot:${seed}`, ESSAY_THEMES.length)] as EssayTheme;
  return { theme, extraMinutes: 60, c5Checklist: C5_CHECKLIST };
}

/* ------------------------------------------------------------------ */
/* 4. Grouped base-text questions                                      */
/* ------------------------------------------------------------------ */

export type ForeignLanguage = "ingles" | "espanhol";

export interface BaseTextGroup<T> {
  /** Stable key derived from the shared base text. */
  key: string;
  baseText: string;
  questions: T[];
}

const BASE_TEXT_MARKERS = [
  /texto[- ]base[:\s]/i,
  /leia o texto( a seguir)?[:\s]/i,
  /com base no texto/i,
  /considere o texto/i,
  /read the text/i,
  /lea el texto/i,
];

/**
 * Extract the shared base text from a prompt: the block before the
 * question stem when a marker exists, or a long quoted block.
 * Returns null for standalone questions — never invents a group.
 */
export function extractBaseText(prompt: string): string | null {
  const trimmed = prompt.trim();
  for (const marker of BASE_TEXT_MARKERS) {
    const match = marker.exec(trimmed);
    if (match) {
      const after = trimmed.slice(match.index + match[0].length).trim();
      // Base text runs until a blank line followed by a stem-like line.
      const splitAt = after.search(/\n\s*\n/);
      const base = (splitAt > 80 ? after.slice(0, splitAt) : after).trim();
      if (base.length >= 80) return base;
    }
  }
  const quoted = /[“"]([^”"]{120,})[”"]/.exec(trimmed);
  if (quoted?.[1]) return quoted[1].trim();
  return null;
}

export function baseTextGroupKey(baseText: string): string {
  const normalized = normalizeSearchText(baseText).replace(/\s+/g, " ").slice(0, 240);
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `base-${(hash >>> 0).toString(36)}`;
}

/** Group pool questions that share a base text (≥2 = a real group). */
export function groupBaseTextQuestions<T extends Pick<Question, "id" | "prompt">>(
  questions: readonly T[],
): { groups: BaseTextGroup<T>[]; singles: T[] } {
  const byKey = new Map<string, BaseTextGroup<T>>();
  const singles: T[] = [];
  for (const question of questions) {
    const base = extractBaseText(question.prompt);
    if (!base) {
      singles.push(question);
      continue;
    }
    const key = baseTextGroupKey(base);
    const group = byKey.get(key) ?? { key, baseText: base, questions: [] };
    group.questions.push(question);
    byKey.set(key, group);
  }
  const groups: BaseTextGroup<T>[] = [];
  for (const group of byKey.values()) {
    if (group.questions.length >= 2) groups.push(group);
    else singles.push(...group.questions);
  }
  return { groups, singles };
}

/**
 * Draw keeping groups together: whole groups are taken (never split
 * across sessions) until the quota fills; singles top up. This is
 * what língua estrangeira/interpretação needs — ENEM draws 5
 * reading questions per language, and splitting a texto-base group
 * starves/repeats the same text.
 */
export function drawGrouped<T extends Pick<Question, "id" | "prompt">>(
  questions: readonly T[],
  count: number,
  seed: string,
): T[] {
  const { groups, singles } = groupBaseTextQuestions(questions);
  const orderedGroups = [...groups].sort(
    (a, b) =>
      seededIndex(`${seed}:g:${a.key}`, 100_000) - seededIndex(`${seed}:g:${b.key}`, 100_000),
  );
  const orderedSingles = [...singles].sort(
    (a, b) => seededIndex(`${seed}:s:${a.id}`, 100_000) - seededIndex(`${seed}:s:${b.id}`, 100_000),
  );
  const drawn: T[] = [];
  for (const group of orderedGroups) {
    if (drawn.length + group.questions.length > count) continue;
    drawn.push(...group.questions);
    if (drawn.length >= count) return drawn;
  }
  for (const single of orderedSingles) {
    if (drawn.length >= count) break;
    drawn.push(single);
  }
  // Still short: allow one whole group even if it overshoots slightly
  // rather than splitting it (session size is a target, not a cap).
  if (drawn.length < count) {
    const used = new Set(drawn.map((q) => q.id));
    const next = orderedGroups.find((group) => !group.questions.some((q) => used.has(q.id)));
    if (next) drawn.push(...next.questions);
  }
  return drawn;
}

/** Detect língua estrangeira from subject/topic names (pt-BR/en). */
export function foreignLanguageOf(name: string): ForeignLanguage | null {
  const normalized = normalizeSearchText(name);
  if (/\b(ingles|english)\b/.test(normalized)) return "ingles";
  if (/\b(espanhol|spanish|espanol)\b/.test(normalized)) return "espanhol";
  return null;
}

/**
 * Language choice: keep only the chosen language's questions plus
 * everything that is not língua estrangeira. The diagnostic is one
 * tap in the UI; this filter is the enforcement.
 */
export function filterByLanguageChoice<
  T extends { subjectName?: string | null; topicName?: string | null },
>(questions: readonly T[], choice: ForeignLanguage | null): T[] {
  if (!choice) return [...questions];
  return questions.filter((question) => {
    const language =
      foreignLanguageOf(question.subjectName ?? "") ?? foreignLanguageOf(question.topicName ?? "");
    return language === null || language === choice;
  });
}

/* ------------------------------------------------------------------ */
/* 5. Layered commented questions                                      */
/* ------------------------------------------------------------------ */

export type CommentaryLayerOrigin = "official" | "lei-seca" | "ai-cached" | "user";

export interface CommentaryLayer {
  origin: CommentaryLayerOrigin;
  text: string;
  /** Attribution line (source), always shown with the layer. */
  attribution: string;
}

/**
 * Lei-seca-grounded layer: when a question's prompt/explanation
 * references a pack article (law + article), the official excerpt
 * itself is the grounded commentary — deterministic, offline, no AI.
 */
export function leiSecaCommentaryFor(
  question: Pick<Question, "prompt" | "explanation">,
): CommentaryLayer | null {
  const haystack = normalizeSearchText(`${question.prompt} ${question.explanation ?? ""}`);
  for (const article of LEI_SECA_ARTICLES) {
    const lawNeedle = normalizeSearchText(article.law.split("(")[0] ?? article.law);
    const articleNeedle = normalizeSearchText(article.article.replace(/,.*$/, ""));
    if (haystack.includes(lawNeedle) && haystack.includes(articleNeedle)) {
      return {
        origin: "lei-seca",
        text: `“${article.excerpt}” ${article.gloss}`,
        attribution: attributionOf(article),
      };
    }
  }
  return null;
}

export interface LayeredCommentaryInput {
  /** Attached explanation + its honest origin, when present. */
  attached: { origin: "official" | "ai" | "user"; text: string } | null;
  /** Cached AI tutor explanations (offline after first generation). */
  cachedAi: readonly { text: string; providerId: string | null }[];
  question: Pick<Question, "prompt" | "explanation">;
}

/**
 * Layer order: official → lei-seca-grounded → AI cached → user.
 * Origins are labeled, never upgraded; duplicate texts collapse.
 */
export function layeredCommentary(input: LayeredCommentaryInput): CommentaryLayer[] {
  const layers: CommentaryLayer[] = [];
  const seen = new Set<string>();
  const push = (layer: CommentaryLayer) => {
    const key = normalizeSearchText(layer.text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    layers.push(layer);
  };
  if (input.attached?.origin === "official") {
    push({
      origin: "official",
      text: input.attached.text,
      attribution: "Justificativa da fonte oficial da questão.",
    });
  }
  const grounded = leiSecaCommentaryFor(input.question);
  if (grounded) push(grounded);
  if (input.attached?.origin === "ai") {
    push({
      origin: "ai-cached",
      text: input.attached.text,
      attribution: "Explicação gerada por IA e salva no aparelho.",
    });
  }
  for (const cached of input.cachedAi) {
    push({
      origin: "ai-cached",
      text: cached.text,
      attribution: cached.providerId
        ? `Explicação de IA (${cached.providerId}), salva no aparelho — abre offline.`
        : "Explicação de IA salva no aparelho — abre offline.",
    });
  }
  if (input.attached?.origin === "user") {
    push({ origin: "user", text: input.attached.text, attribution: "Sua explicação registrada." });
  }
  const order: Record<CommentaryLayerOrigin, number> = {
    official: 0,
    "lei-seca": 1,
    "ai-cached": 2,
    user: 3,
  };
  return layers.sort((a, b) => order[a.origin] - order[b.origin]);
}

/**
 * Generate-on-first-error decision: AI commentary is generated only
 * after a wrong attempt and only when no layer exists yet; the
 * result caches offline forever (existing AI cache). Correct
 * answers and pre-attempt states never trigger generation, and the
 * answer is never revealed to decide this.
 */
export function shouldGenerateCommentary(input: {
  attempted: boolean;
  correct: boolean | null;
  existingLayers: number;
  online: boolean;
  dataSaverBlocksFill: boolean;
}): boolean {
  return (
    input.attempted &&
    input.correct === false &&
    input.existingLayers === 0 &&
    input.online &&
    !input.dataSaverBlocksFill
  );
}

/**
 * Post-draw group completion: if any drawn question belongs to a
 * base-text group, pull its siblings in (adjacent, same order) and
 * drop trailing singles to respect the session size. Groups are
 * never split; if a group alone exceeds the size it is kept whole
 * and singles give way.
 */
export function expandDrawToGroups<T extends Pick<Question, "id" | "prompt">>(
  drawn: readonly T[],
  pool: readonly T[],
  maxCount: number,
): T[] {
  const { groups } = groupBaseTextQuestions(pool);
  const groupByQuestion = new Map<string, BaseTextGroup<T>>();
  for (const group of groups) {
    for (const question of group.questions) groupByQuestion.set(question.id, group);
  }
  const drawnIds = new Set(drawn.map((q) => q.id));
  const touched = new Set<string>();
  for (const question of drawn) {
    const group = groupByQuestion.get(question.id);
    if (group) touched.add(group.key);
  }
  if (touched.size === 0) return [...drawn];
  const result: T[] = [];
  const emittedGroups = new Set<string>();
  for (const question of drawn) {
    const group = groupByQuestion.get(question.id);
    if (group && touched.has(group.key)) {
      if (emittedGroups.has(group.key)) continue;
      emittedGroups.add(group.key);
      result.push(...group.questions);
    } else {
      result.push(question);
    }
  }
  // Trim trailing singles (never group members) to fit maxCount.
  let excess = result.length - maxCount;
  for (let i = result.length - 1; i >= 0 && excess > 0; i--) {
    const question = result[i] as T;
    if (!groupByQuestion.has(question.id) && drawnIds.has(question.id)) {
      result.splice(i, 1);
      excess -= 1;
    }
  }
  return result;
}
