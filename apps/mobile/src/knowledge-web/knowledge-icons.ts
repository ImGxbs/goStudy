import { normalizeSearchText } from "@study-platform/core";

import { catalogSubjectForProfileSubject } from "../catalog/auto-track-logic";
import { CATALOG_SUBJECTS, type CatalogTrack } from "../catalog/catalog-data";
import type { ConceptNode } from "../catalog/concept-graph";
import type { IconName } from "../components/icon";

/**
 * Knowledge Web icon system (Gabriel, 2026-12-24): every subject
 * has its own icon so the 30 overview nodes are distinguishable
 * by shape, not only by color and label; every module
 * (disciplina) then has its own icon too, distinct from its
 * sibling modules in the same subject ring. Subtopics inherit
 * their module icon at a smaller size — the module is the
 * discipline the subtopic belongs to, and inventing 386 more
 * glyphs would make the web noisier, not clearer.
 *
 * Subject icons live in the catalog (`CatalogSubject.icon`, all
 * 30 distinct — pinned by knowledge-icons.test.ts). Module icons
 * live here, keyed by stable catalog module id, so the catalog
 * data itself stays structure-only. An unmapped module (future
 * catalog addition) falls back to its subject icon, never to a
 * generic glyph shared by everything.
 */
export const MODULE_ICONS: Readonly<Record<string, IconName>> = {
  // Matemática
  "mat-basica": "sigma",
  "mat-razao": "percent-outline",
  "mat-funcoes": "function-variant",
  "mat-sequencias": "stairs-up",
  "mat-geometria-plana": "triangle-outline",
  "mat-trigonometria": "angle-acute",
  "mat-geometria-espacial": "cube-outline",
  "mat-analitica": "axis-arrow",
  "mat-matrizes": "grid",
  "mat-combinatoria": "dice-multiple-outline",
  "mat-estatistica": "chart-bar",
  // Física
  "fis-cinematica": "speedometer",
  "fis-dinamica": "dumbbell",
  "fis-estatica": "scale",
  "fis-gravitacao": "orbit",
  "fis-hidrostatica": "water-outline",
  "fis-termologia": "thermometer",
  "fis-ondulatoria": "sine-wave",
  "fis-optica": "eye-outline",
  "fis-eletricidade": "lightning-bolt-outline",
  "fis-moderna": "atom-variant",
  // Química
  "qui-geral": "test-tube",
  "qui-ligacoes": "molecule",
  "qui-funcoes": "beaker-outline",
  "qui-estequiometria": "flask-round-bottom-outline",
  "qui-termoquimica": "fire",
  "qui-cinetica": "gauge",
  "qui-eletroquimica": "battery-charging-outline",
  "qui-organica": "hexagon-outline",
  "qui-ambiental": "recycle",
  // Biologia
  "bio-bioquimica": "molecule-co2",
  "bio-citologia": "bacteria-outline",
  "bio-genetica": "dna",
  "bio-evolucao": "butterfly-outline",
  "bio-ecologia": "forest-outline",
  "bio-fisiologia": "heart-pulse",
  "bio-micro": "virus-outline",
  "bio-zoologia": "paw-outline",
  // Português
  "por-interpretacao": "text-box-search-outline",
  "por-morfologia": "format-letter-case",
  "por-sintaxe": "graph-outline",
  "por-semantica": "comment-quote-outline",
  "por-ortografia": "spellcheck",
  // Literatura
  "lit-generos": "bookshelf",
  "lit-colonial": "candle",
  "lit-romantismo": "heart-outline",
  "lit-realismo": "magnify-scan",
  "lit-modernismo": "shape-outline",
  "lit-obras": "account-star-outline",
  // Redação
  "red-dissertativo": "file-document-outline",
  "red-argumentacao": "message-draw",
  "red-temas": "lightbulb-outline",
  "red-pratica": "clipboard-check-outline",
  // História
  "his-antiga": "pillar",
  "his-medieval": "sword-cross",
  "his-moderna": "sail-boat",
  "his-revolucoes": "factory",
  "his-brasil-colonia": "pine-tree",
  "his-brasil-imperio": "crown-outline",
  "his-republica": "flag-outline",
  "his-contemporanea": "history",
  // Geografia
  "geo-cartografia": "map-marker-path",
  "geo-fisica": "terrain",
  "geo-populacao": "account-multiple-outline",
  "geo-economia": "finance",
  "geo-brasil": "map-marker-outline",
  "geo-politica": "globe-model",
  // Filosofia
  "fil-antiga": "head-question-outline",
  "fil-medieval-moderna": "book-clock-outline",
  "fil-etica-politica": "hand-heart-outline",
  "fil-conhecimento": "lightbulb-on-outline",
  "fil-contemporanea": "head-cog-outline",
  // Sociologia
  "soc-classicos": "book-account-outline",
  "soc-cultura": "drama-masks",
  "soc-trabalho": "scale-unbalanced",
  "soc-politica": "vote-outline",
  // Inglês / Espanhol
  "ing-leitura": "book-open-outline",
  "ing-gramatica": "format-list-checks",
  "esp-leitura": "comment-bookmark-outline",
  "esp-gramatica": "format-letter-matches",
  // Artes
  "art-historia": "image-frame",
  "art-linguagens": "music-note-outline",
  // Direito Constitucional
  "dc-principios": "shield-check-outline",
  "dc-organizacao": "sitemap-outline",
  "dc-poderes": "bank-check",
  "dc-controle": "shield-search",
  // Direito Administrativo
  "da-principios": "clipboard-list-outline",
  "da-atos": "file-sign",
  "da-licitacoes": "hammer",
  "da-servidores": "account-tie-outline",
  // Direito Penal
  "dp-teoria": "alert-octagon-outline",
  "dp-penas": "handcuffs",
  "dp-crimes": "police-badge-outline",
  // Direito Civil
  "dciv-pessoas": "account-outline",
  "dciv-obrigacoes": "handshake-outline",
  "dciv-responsabilidade": "shield-alert-outline",
  // Raciocínio Lógico
  "rl-proposicoes": "gate-and",
  "rl-argumentos": "graph",
  "rl-sequencias": "dots-grid",
  "rl-matematica": "math-integral",
  // Informática
  "inf-fundamentos": "chip",
  "inf-office": "table-large",
  "inf-internet": "web",
  "inf-seguranca": "shield-lock-outline",
  // Atualidades
  "atu-brasil": "map-marker-star-outline",
  "atu-mundo": "earth-plus",
  // Administração
  "adm-fundamentos": "briefcase-search-outline",
  "adm-pessoas": "account-multiple-check-outline",
  "adm-processos": "cog-transfer-outline",
  // Contabilidade
  "con-fundamentos": "cash-register",
  "con-demonstracoes": "file-chart-outline",
  // Português (EF)
  "pef-leitura": "book-search-outline",
  "pef-gramatica": "format-text",
  "pef-producao": "pencil-box-outline",
  "pef-leitura-avancada": "book-check-outline",
  // Matemática (EF)
  "mef-numeros": "numeric",
  "mef-algebra": "variable",
  "mef-geometria": "triangle",
  "mef-dados": "chart-donut",
  "mef-razao": "percent-box-outline",
  "mef-geometria-avancada": "math-compass",
  // Ciências (EF)
  "cef-vida": "sprout-outline",
  "cef-materia": "cube-scan",
  "cef-terra": "earth-box",
  "cef-fisica-inicial": "magnet",
  "cef-quimica-inicial": "test-tube-empty",
  // História (EF)
  "hef-antiga-medieval": "shield-sword-outline",
  "hef-brasil": "flag-variant-outline",
  "hef-contemporanea": "newspaper-check",
  // Geografia (EF)
  "gef-cartografia": "compass-rose",
  "gef-natureza": "tree-outline",
  "gef-sociedade": "home-city-outline",
  // Inglês (EF)
  "ief-basico": "alpha-a-box-outline",
  "ief-leitura": "book-open-blank-variant-outline",
  "ief-gramatica": "format-annotation-plus",
  // Redação (EF)
  "ref-argumentativo": "message-text-lock-outline",
  "ref-producao": "typewriter",
  "ref-revisao": "text-box-check-outline",
};

const SUBJECT_ICON_MAP = new Map<string, IconName>(
  CATALOG_SUBJECTS.map((subject) => [subject.id, subject.icon]),
);

/** The subject's own catalog icon (all 30 distinct). */
export function subjectIcon(subjectId: string | null | undefined): IconName {
  return (subjectId ? SUBJECT_ICON_MAP.get(subjectId) : undefined) ?? "book-open-outline";
}

/** The module's own icon, falling back to its subject icon. */
export function moduleIcon(
  moduleId: string | null | undefined,
  subjectId?: string | null,
): IconName {
  return (moduleId ? MODULE_ICONS[moduleId] : undefined) ?? subjectIcon(subjectId);
}

/**
 * Icon for any Knowledge Web node: subject nodes carry the
 * subject icon, module nodes their discipline icon, subtopics
 * their module's icon (smaller in the renderer).
 */
export function nodeIcon(
  node: Pick<ConceptNode, "id" | "kind" | "subjectId" | "moduleId">,
): IconName {
  if (node.kind === "subject") return subjectIcon(node.id);
  if (node.kind === "module") return moduleIcon(node.id, node.subjectId);
  return moduleIcon(node.moduleId, node.subjectId);
}

/**
 * Whole-app differentiation (Gabriel, 2026-12-24): the same
 * subject/module glyphs created for the Knowledge Web identify a
 * subject everywhere else. Profile subjects carry no catalog id,
 * so resolution reuses the existing catalog matcher (name in either
 * locale, track + root-module names disambiguating EF/EM twins).
 * The stored profile icon is only a fallback for custom subjects —
 * catalog subjects always show the current distinct glyph, even if
 * the profile row was materialized before the icons were split.
 */
export function profileSubjectIcon(
  subject: { name: string; icon?: string | null | undefined },
  track?: CatalogTrack | null,
  rootTopicNames: readonly string[] = [],
): IconName {
  const catalog = catalogSubjectForProfileSubject(subject.name, track, rootTopicNames);
  if (catalog) return catalog.icon;
  return (subject.icon as IconName | null) ?? "book-open-outline";
}

/** Catalog subject id for a profile subject, when it resolves. */
export function profileSubjectCatalogId(
  subject: { name: string },
  track?: CatalogTrack | null,
  rootTopicNames: readonly string[] = [],
): string | null {
  return catalogSubjectForProfileSubject(subject.name, track, rootTopicNames)?.id ?? null;
}

/**
 * Module (disciplina) icon from profile names: resolve the subject,
 * then the module inside it by normalized name in either locale.
 * Falls back to the subject icon, never a generic glyph.
 */
export function profileModuleIcon(
  subjectName: string,
  moduleName: string,
  track?: CatalogTrack | null,
): IconName {
  const catalog = catalogSubjectForProfileSubject(subjectName, track, [moduleName]);
  if (!catalog) return "book-open-outline";
  const normalized = normalizeSearchText(moduleName);
  const mod = catalog.modules.find(
    (entry) =>
      normalizeSearchText(entry.name["pt-BR"]) === normalized ||
      normalizeSearchText(entry.name["en-US"]) === normalized,
  );
  return mod ? moduleIcon(mod.id, catalog.id) : catalog.icon;
}

/** ENEM area glyph: representative subject icon per area. */
export function enemAreaIcon(area: string | null | undefined): IconName {
  switch (area) {
    case "linguagens":
      return subjectIcon("portugues");
    case "ciencias-humanas":
      return subjectIcon("historia");
    case "ciencias-natureza":
      return subjectIcon("biologia");
    case "matematica":
      return subjectIcon("matematica");
    default:
      return "bookshelf";
  }
}
