/**
 * Curated pt-BR education channel quality map (original curation,
 * researched 2026-12-22; see docs/MODULE-ASSEMBLY-NOTES.md).
 * Tier S = sequenced specialist series, safe path anchor (+2);
 * A = strong coverage (+1.2); B = supplement/revision (+0.4).
 * Never a hard filter: unlisted channels score neutral, so keyless
 * discovery keeps working for long-tail topics. Matching is on the
 * normalized display name with year/suffix noise stripped, because
 * channel names change ("Proenem - Enem 2027", "Professor Ferretto
 * | ENEM e Vestibulares").
 */
import { normalizeSearchText } from "@study-platform/core";

export type ChannelTier = "S" | "A" | "B";

const TIER_S = [
  "ferretto matematica",
  "professor ferretto",
  "dicasdemat sandro curio",
  "professor boaro",
  "davi oliveira fisica 2 0",
  "quimica simples",
  "ciencia em acao",
  "biologia total",
  "biologia com samuel cunha",
  "professor noslen",
  "debora aladim",
  "se liga nessa historia",
  "geografia irada",
  "estrategia concursos",
  "gran cursos online",
];

const TIER_A = [
  "matematica rio",
  "gis com giz",
  "equaciona",
  "matematica pra passar",
  "universo narrado",
  "fisicatotal",
  "fisiquei",
  "marcelão da quimica",
  "marcelo da quimica",
  "cafe com quimica",
  "kennedy ramos",
  "bio explica",
  "guilherme goulart",
  "portugues com leticia",
  "professora pamba",
  "redacao e gramatica zica",
  "rafaela motta",
  "parabolica",
  "historia online",
  "geografia com jeangrafia",
  "terra negra",
  "english in brazil",
  "curso enem gratuito",
  "descomplica",
  "focus concursos",
];

const TIER_B = [
  "marcos aba",
  "professora angela",
  "pedro assaad",
  "ciencia todo dia",
  "chama o fisico",
  "quimica do monstro",
  "gabriel cabral",
  "canal do pirula",
  "va ler um livro",
  "proenem",
  "leitura obrigahistoria",
  "buenas ideias",
  "geobrasil",
  "casa do saber",
  "smalladvantages",
  "professor Kenny",
  "me salva",
  "kuadro",
  "stoodi",
  "brasil escola",
  "mundoedu",
  "nova concursos",
  "tecconcursos",
];

function normalizeChannel(channelTitle: string): string {
  return normalizeSearchText(channelTitle)
    .replace(/\b(enem|vestibular|vestibulares|concurso|concursos)\b/g, " ")
    .replace(/\b20\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function channelTier(channelTitle: string | null): ChannelTier | null {
  if (!channelTitle) return null;
  const normalized = normalizeChannel(channelTitle);
  const matches = (list: string[]) =>
    list.some((entry) => normalized.includes(normalizeSearchText(entry)));
  if (matches(TIER_S)) return "S";
  if (matches(TIER_A)) return "A";
  if (matches(TIER_B)) return "B";
  return null;
}

export function channelTierBonus(channelTitle: string | null): number {
  const tier = channelTier(channelTitle);
  return tier === "S" ? 2 : tier === "A" ? 1.2 : tier === "B" ? 0.4 : 0;
}
