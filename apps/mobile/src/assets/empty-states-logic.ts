/**
 * Useful empty-state illustrations (Piloto C B, frente 2,
 * integrated 2026-12-27): original goStudy artwork, no text in
 * the art, no board/year/seal — never an official exam figure
 * and never revealing a question answer.
 *
 * Usage rule: each illustration belongs to exactly one honest
 * empty state (title without guilt + one honest sentence + one
 * 1-tap action to a named destination). In the app the art is
 * decorative for screen readers whenever title/body/CTA sit
 * beside it; the full alt text below is the standalone record.
 *
 * This module is pure metadata (no image requires) so it is
 * unit-testable on vitest; the bundled WebP requires live in
 * ./empty-states.ts. Provenance/license records live in
 * apps/mobile/assets/empty-states/assets.json (validated
 * against tools/assets.schema.json by empty-states.test.ts)
 * and the SVG sources in assets/empty-states-src/ (repo root,
 * not bundled). Pipeline/budgets: docs/ASSET-PIPELINE.md.
 */

export type EmptyStateArtId =
  | "flashcards-em-dia"
  | "primeira-prova-anterior"
  | "sem-evidencia-ponto-fraco"
  | "semana-comecando"
  | "offline-em-dia";

export interface EmptyStateArtMeta {
  id: EmptyStateArtId;
  /** Bundled file name under apps/mobile/assets/empty-states/. */
  file: string;
  /** Intrinsic size of the bundled WebP (aspect for layout). */
  width: number;
  height: number;
  /** Full standalone alt text (decorative in-app beside copy). */
  altText: { "pt-BR": string; "en-US": string };
  origin: string;
  license: string;
  attribution: string;
  /** The one honest state this art may illustrate. */
  usage: string;
}

const ORIGIN =
  "Arte original do goStudy (Piloto C B, 2026-12-27), desenhada por " +
  "código local (SVG em assets/empty-states-src/) e otimizada com " +
  "tools/optimize-asset.py. Nenhum material de terceiros.";
const LICENSE =
  "produção própria — ilustração decorativa de estado vazio, não é figura oficial de prova";
const ATTRIBUTION = "Ilustração original goStudy";

export const EMPTY_STATE_ART_META: readonly EmptyStateArtMeta[] = [
  {
    id: "flashcards-em-dia",
    file: "flashcards-em-dia.webp",
    width: 800,
    height: 600,
    altText: {
      "pt-BR":
        "Ilustração original goStudy sobre fundo azul-noite: pilha de três flashcards arredondados; o cartão da frente tem uma faixa em gradiente rosa e violeta no topo, duas linhas abstratas de texto e um círculo em gradiente com um sinal de visto branco no centro. Uma lua crescente clara e pequenas faíscas brancas, laranja e rosa decoram o fundo.",
      "en-US":
        "Original goStudy illustration on a deep night-blue background: a stack of three rounded flashcards; the front card has a pink-to-violet gradient strip on top, two abstract text lines and a gradient circle with a white check mark in the center. A pale crescent moon and small white, orange and pink sparkles decorate the background.",
    },
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    usage:
      "Estado vazio 'nenhum flashcard vencido' (existem cards, nenhum vencido) dentro do goStudy. Nunca no primeiro uso sem nenhum flashcard.",
  },
  {
    id: "primeira-prova-anterior",
    file: "primeira-prova-anterior.webp",
    width: 800,
    height: 600,
    altText: {
      "pt-BR":
        "Ilustração original goStudy sobre fundo azul-noite: um caderno de prova em branco e genérico, com lombada em gradiente laranja e rosa, marcador de página em gradiente rosa e violeta e linhas abstratas no lugar de texto, sem nome de banca, ano ou selo. Um botão circular em gradiente rosa e violeta com triângulo branco de play se sobrepõe ao canto inferior direito do caderno. Pequenas faíscas decoram o fundo.",
      "en-US":
        "Original goStudy illustration on a deep night-blue background: a blank, generic exam booklet with an orange-to-pink gradient spine, a pink-to-violet page marker and abstract lines instead of text, with no board name, year or seal. A round pink-to-violet button with a white play triangle overlaps the booklet's lower right corner. Small sparkles decorate the background.",
    },
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    usage:
      "Estado vazio 'nenhuma prova anterior feita' (sem histórico e sem sessão para continuar) dentro do goStudy. Nunca como figura de uma prova real.",
  },
  {
    id: "sem-evidencia-ponto-fraco",
    file: "sem-evidencia-ponto-fraco.webp",
    width: 800,
    height: 600,
    altText: {
      "pt-BR":
        "Ilustração original goStudy sobre fundo azul-noite: pontos coloridos de mesmo tamanho espalhados, em azul, verde, laranja, rosa e violeta, observados por uma grande lupa com aro em gradiente rosa e violeta e cabo em gradiente laranja e rosa. Nenhum ponto está destacado ou marcado como problema. Pequenas faíscas decoram o fundo.",
      "en-US":
        "Original goStudy illustration on a deep night-blue background: same-sized colored dots scattered around, in blue, green, orange, pink and violet, viewed through a large magnifying glass with a pink-to-violet gradient rim and an orange-to-pink gradient handle. No dot is highlighted or marked as a problem. Small sparkles decorate the background.",
    },
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    usage:
      "Estado vazio 'ainda sem evidência de ponto fraco' dentro do goStudy. Nenhum ponto destacado: a arte não inventa um ponto fraco.",
  },
  {
    id: "semana-comecando",
    file: "semana-comecando.webp",
    width: 800,
    height: 600,
    altText: {
      "pt-BR":
        "Ilustração original goStudy sobre fundo azul-noite: um sol nascente semicircular em gradiente laranja e rosa sobre uma linha de horizonte, com raios curtos ao redor. Abaixo, sete marcadores verticais arredondados em fila representam os dias da semana; apenas o primeiro está preenchido em gradiente rosa e violeta com um ponto branco, os demais estão vazios com contorno cinza. Pequenas faíscas decoram o fundo.",
      "en-US":
        "Original goStudy illustration on a deep night-blue background: a semicircular rising sun in an orange-to-pink gradient above a horizon line, with short rays around it. Below, seven rounded vertical markers in a row stand for the days of the week; only the first is filled with a pink-to-violet gradient and a white dot, the rest are empty with gray outlines. Small sparkles decorate the background.",
    },
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    usage:
      "Estado vazio 'semana ainda sem estudos' dentro do goStudy. Sem letras de dia da semana: a arte não afirma qual dia é hoje.",
  },
  {
    id: "offline-em-dia",
    file: "offline-em-dia.webp",
    width: 800,
    height: 600,
    altText: {
      "pt-BR":
        "Ilustração original goStudy sobre fundo azul-noite: um celular de contorno cinza com uma nuvem em gradiente rosa e violeta e um sinal de visto branco na tela, linhas abstratas abaixo e três pontinhos verdes. No canto inferior direito do celular, um selo circular escuro mostra o símbolo de Wi-Fi cortado por uma linha rosa, indicando que não é preciso internet. Pequenas faíscas decoram o fundo.",
      "en-US":
        "Original goStudy illustration on a deep night-blue background: a gray-outlined phone showing a pink-to-violet gradient cloud with a white check mark on its screen, abstract lines below and three green dots. At the phone's lower right corner, a dark circular badge shows a Wi-Fi symbol crossed out by a pink line, meaning no internet is needed. Small sparkles decorate the background.",
    },
    origin: ORIGIN,
    license: LICENSE,
    attribution: ATTRIBUTION,
    usage:
      "Estado 'banco de questões offline atualizado' (meta atingida) dentro do goStudy. Nunca nos estados sem questões novas ou limite de armazenamento. Sem números na arte.",
  },
];

/** Named ids for JSX call sites (no string literals in JSX). */
export const EMPTY_STATE_ART = {
  flashcards: "flashcards-em-dia",
  firstExam: "primeira-prova-anterior",
  weakEvidence: "sem-evidencia-ponto-fraco",
  week: "semana-comecando",
  offline: "offline-em-dia",
} as const satisfies Record<string, EmptyStateArtId>;

export function emptyStateArtMeta(id: EmptyStateArtId): EmptyStateArtMeta {
  return EMPTY_STATE_ART_META.find((meta) => meta.id === id)!;
}
