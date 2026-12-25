/**
 * Open learning resources (Gabriel, 2026-12-24): clean-room
 * inspiration from platforms listed on FMHY — no copied code, no
 * mirroring, no scraping. Only (a) PhET regular HTML simulation
 * files, downloaded on demand from PhET itself and cached on the
 * device for offline use under CC BY-NC 4.0 with attribution, and
 * (b) links to open theory (OpenStax/LibreTexts/Wikiversidade),
 * opened at the source. Nothing is embedded in the APK and no
 * third-party content is redistributed by the app binary.
 */
import { normalizeSearchText } from "@study-platform/core";

import { catalogSubjectForProfileSubject } from "./auto-track-logic";
import type { LocalizedName } from "./catalog-data";

export type OpenResourceKind = "simulation" | "theory";
export type OpenResourceSource = "phet" | "openstax" | "libretexts" | "wikiversidade";

export interface OpenResource {
  id: string;
  moduleIds: readonly string[];
  kind: OpenResourceKind;
  source: OpenResourceSource;
  title: LocalizedName;
  description: LocalizedName;
  /** Canonical page at the source (attribution / fallback). */
  sourceUrl: string;
  /** PhET simulation id; the single-file HTML is fetched on demand. */
  phetSimId?: string;
  license: string;
  attribution: string;
}

const PHET_ATTRIBUTION =
  "PhET Interactive Simulations, University of Colorado Boulder, https://phet.colorado.edu";
const PHET_LICENSE = "CC BY-NC 4.0";
const OPENSTAX_LICENSE = "CC BY-NC-SA 4.0";
const OPENSTAX_ATTRIBUTION = "OpenStax, Rice University";

const n = (pt: string, en: string): LocalizedName => ({ "pt-BR": pt, "en-US": en });

function phet(
  simId: string,
  moduleIds: readonly string[],
  titlePt: string,
  titleEn: string,
  descPt: string,
  descEn: string,
): OpenResource {
  return {
    id: `phet-${simId}`,
    moduleIds,
    kind: "simulation",
    source: "phet",
    title: n(titlePt, titleEn),
    description: n(descPt, descEn),
    sourceUrl: `https://phet.colorado.edu/pt_BR/simulations/${simId}`,
    phetSimId: simId,
    license: PHET_LICENSE,
    attribution: PHET_ATTRIBUTION,
  };
}

function theory(
  id: string,
  source: OpenResourceSource,
  moduleIds: readonly string[],
  titlePt: string,
  titleEn: string,
  descPt: string,
  descEn: string,
  sourceUrl: string,
  license: string,
  attribution: string,
): OpenResource {
  return {
    id,
    moduleIds,
    kind: "theory",
    source,
    title: n(titlePt, titleEn),
    description: n(descPt, descEn),
    sourceUrl,
    license,
    attribution,
  };
}

export const OPEN_RESOURCES: readonly OpenResource[] = [
  // Matemática
  phet(
    "graphing-lines",
    ["mat-funcoes", "mef-algebra"],
    "Traçando retas",
    "Graphing Lines",
    "Mexa na inclinação e no intercepto e veja a reta mudar.",
    "Change slope and intercept and watch the line move.",
  ),
  phet(
    "graphing-quadratics",
    ["mat-funcoes"],
    "Gráfico de quadráticas",
    "Graphing Quadratics",
    "Explore vértice, raízes e abertura da parábola.",
    "Explore vertex, roots and parabola opening.",
  ),
  phet(
    "trig-tour",
    ["mat-trigonometria"],
    "Passeio trigonométrico",
    "Trig Tour",
    "Seno, cosseno e tangente no ciclo trigonométrico.",
    "Sine, cosine and tangent on the unit circle.",
  ),
  phet(
    "plinko-probability",
    ["mat-combinatoria"],
    "Probabilidade Plinko",
    "Plinko Probability",
    "Distribuição binomial caindo bola a bola.",
    "Binomial distribution, one ball at a time.",
  ),
  phet(
    "proportion-playground",
    ["mat-razao", "mef-razao"],
    "Parquinho das proporções",
    "Proportion Playground",
    "Razões equivalentes brincando com quantidades.",
    "Equivalent ratios by playing with quantities.",
  ),
  // Física
  phet(
    "the-moving-man",
    ["fis-cinematica", "cef-fisica-inicial"],
    "O homem em movimento",
    "The Moving Man",
    "Posição, velocidade e aceleração em gráficos vivos.",
    "Position, velocity and acceleration as live graphs.",
  ),
  phet(
    "projectile-motion",
    ["fis-cinematica"],
    "Movimento do projétil",
    "Projectile Motion",
    "Ângulo, velocidade e alcance de lançamentos.",
    "Launch angle, speed and range.",
  ),
  phet(
    "forces-and-motion-basics",
    ["fis-dinamica", "cef-fisica-inicial"],
    "Forças e movimento: básico",
    "Forces and Motion: Basics",
    "Força resultante, atrito e leis de Newton.",
    "Net force, friction and Newton's laws.",
  ),
  phet(
    "energy-skate-park-basics",
    ["fis-dinamica"],
    "Parque de skate da energia",
    "Energy Skate Park: Basics",
    "Energia cinética e potencial trocando de forma.",
    "Kinetic and potential energy trading places.",
  ),
  phet(
    "balancing-act",
    ["fis-estatica"],
    "Balançando",
    "Balancing Act",
    "Torque e equilíbrio numa gangorra.",
    "Torque and balance on a seesaw.",
  ),
  phet(
    "gravity-and-orbits",
    ["fis-gravitacao", "cef-terra"],
    "Gravidade e órbitas",
    "Gravity and Orbits",
    "Por que planetas e luas ficam em órbita.",
    "Why planets and moons stay in orbit.",
  ),
  phet(
    "under-pressure",
    ["fis-hidrostatica"],
    "Sob pressão",
    "Under Pressure",
    "Pressão hidrostática com profundidade e densidade.",
    "Hydrostatic pressure with depth and density.",
  ),
  phet(
    "gas-properties",
    ["fis-termologia"],
    "Propriedades do gás",
    "Gas Properties",
    "Pressão, volume e temperatura de um gás.",
    "Gas pressure, volume and temperature.",
  ),
  phet(
    "wave-on-a-string",
    ["fis-ondulatoria"],
    "Onda em uma corda",
    "Wave on a String",
    "Amplitude, frequência e reflexão de ondas.",
    "Wave amplitude, frequency and reflection.",
  ),
  phet(
    "bending-light",
    ["fis-optica"],
    "Desviando a luz",
    "Bending Light",
    "Refração, reflexão e ângulo crítico.",
    "Refraction, reflection and critical angle.",
  ),
  phet(
    "circuit-construction-kit-dc",
    ["fis-eletricidade"],
    "Kit de construção de circuitos: DC",
    "Circuit Construction Kit: DC",
    "Monte circuitos com pilhas, resistores e lâmpadas.",
    "Build circuits with batteries, resistors and bulbs.",
  ),
  phet(
    "ohms-law",
    ["fis-eletricidade"],
    "Lei de Ohm",
    "Ohm's Law",
    "Tensão, corrente e resistência relacionadas.",
    "Voltage, current and resistance related.",
  ),
  phet(
    "models-of-the-hydrogen-atom",
    ["fis-moderna", "qui-geral"],
    "Modelos do átomo de hidrogênio",
    "Models of the Hydrogen Atom",
    "Como os modelos atômicos evoluíram.",
    "How atomic models evolved.",
  ),
  // Química
  phet(
    "build-an-atom",
    ["qui-geral", "cef-quimica-inicial", "cef-materia"],
    "Monte um átomo",
    "Build an Atom",
    "Prótons, nêutrons e elétrons formando elementos.",
    "Protons, neutrons and electrons forming elements.",
  ),
  phet(
    "states-of-matter-basics",
    ["qui-geral", "cef-materia", "fis-termologia"],
    "Estados da matéria: básico",
    "States of Matter: Basics",
    "Sólido, líquido e gás partícula a partícula.",
    "Solid, liquid and gas particle by particle.",
  ),
  phet(
    "molecule-shapes",
    ["qui-ligacoes"],
    "Formas das moléculas",
    "Molecule Shapes",
    "Geometria molecular em 3D (VSEPR).",
    "3D molecular geometry (VSEPR).",
  ),
  phet(
    "molecule-polarity",
    ["qui-ligacoes"],
    "Polaridade das moléculas",
    "Molecule Polarity",
    "Eletronegatividade e dipolos moleculares.",
    "Electronegativity and molecular dipoles.",
  ),
  phet(
    "ph-scale-basics",
    ["qui-funcoes"],
    "Escala de pH: básico",
    "pH Scale: Basics",
    "Ácido, neutro ou básico em líquidos do dia a dia.",
    "Acidic, neutral or basic in everyday liquids.",
  ),
  phet(
    "acid-base-solutions",
    ["qui-funcoes"],
    "Soluções ácido-base",
    "Acid-Base Solutions",
    "Força de ácidos e bases e condutividade.",
    "Acid/base strength and conductivity.",
  ),
  phet(
    "molarity",
    ["qui-estequiometria"],
    "Molaridade",
    "Molarity",
    "Concentração mudando soluto e volume.",
    "Concentration by changing solute and volume.",
  ),
  phet(
    "concentration",
    ["qui-estequiometria"],
    "Concentração",
    "Concentration",
    "Diluir e evaporar soluções na prática.",
    "Dilute and evaporate solutions hands-on.",
  ),
  phet(
    "reactions-and-rates",
    ["qui-cinetica"],
    "Reações e velocidades",
    "Reactions and Rates",
    "Temperatura e concentração na velocidade da reação.",
    "Temperature and concentration in reaction rate.",
  ),
  // Biologia / Geografia
  phet(
    "gene-expression-essentials",
    ["bio-genetica"],
    "Expressão gênica: essencial",
    "Gene Expression Essentials",
    "Do DNA à proteína, passo a passo.",
    "From DNA to protein, step by step.",
  ),
  phet(
    "greenhouse-effect",
    ["bio-ecologia", "qui-ambiental", "geo-fisica"],
    "Efeito estufa",
    "The Greenhouse Effect",
    "Gases, radiação e temperatura do planeta.",
    "Gases, radiation and planetary temperature.",
  ),
  phet(
    "glaciers",
    ["geo-fisica", "gef-natureza"],
    "Geleiras",
    "Glaciers",
    "Avanço e recuo de geleiras com o clima.",
    "Glaciers advancing and retreating with climate.",
  ),
  // Teoria aberta (link na fonte, sem cópia)
  theory(
    "openstax-functions",
    "openstax",
    ["mat-funcoes"],
    "Funções e notação (OpenStax)",
    "Functions and Function Notation (OpenStax)",
    "Capítulo aberto com exemplos e exercícios, em inglês.",
    "Open chapter with examples and exercises, in English.",
    "https://openstax.org/books/precalculus/pages/1-1-functions-and-function-notation",
    OPENSTAX_LICENSE,
    OPENSTAX_ATTRIBUTION,
  ),
  theory(
    "openstax-kinematics",
    "openstax",
    ["fis-cinematica"],
    "Cinemática: resumo do capítulo (OpenStax)",
    "Kinematics: Section Summary (OpenStax)",
    "Resumo aberto de deslocamento, velocidade e aceleração.",
    "Open summary of displacement, velocity and acceleration.",
    "https://openstax.org/books/college-physics-2e/pages/2-section-summary",
    OPENSTAX_LICENSE,
    OPENSTAX_ATTRIBUTION,
  ),
  theory(
    "libretexts-kinematics",
    "libretexts",
    ["fis-cinematica"],
    "Cinemática (LibreTexts)",
    "Kinematics (LibreTexts)",
    "Texto aberto com exercícios, em inglês.",
    "Open text with exercises, in English.",
    "https://phys.libretexts.org/Bookshelves/College_Physics/College_Physics_1e_(OpenStax)/02:_Kinematics",
    OPENSTAX_LICENSE,
    "LibreTexts / OpenStax",
  ),
  theory(
    "openstax-atomic-structure",
    "openstax",
    ["qui-geral"],
    "Estrutura atômica (OpenStax)",
    "Atomic Structure and Symbolism (OpenStax)",
    "Prótons, nêutrons, elétrons e número atômico.",
    "Protons, neutrons, electrons and atomic number.",
    "https://openstax.org/books/chemistry/pages/2-3-atomic-structure-and-symbolism",
    OPENSTAX_LICENSE,
    OPENSTAX_ATTRIBUTION,
  ),
  theory(
    "openstax-periodic-table",
    "openstax",
    ["qui-geral"],
    "Tabela periódica (OpenStax)",
    "The Periodic Table (OpenStax)",
    "Organização e lei periódica dos elementos.",
    "Organization and periodic law of the elements.",
    "https://openstax.org/books/chemistry-atoms-first/pages/3-6-the-periodic-table",
    OPENSTAX_LICENSE,
    OPENSTAX_ATTRIBUTION,
  ),
  theory(
    "openstax-dna",
    "openstax",
    ["bio-genetica", "bio-bioquimica"],
    "DNA: estrutura e replicação (OpenStax)",
    "DNA Structure and Replication (OpenStax)",
    "Capítulo aberto sobre o material genético.",
    "Open chapter on genetic material.",
    "https://openstax.org/books/biology-2e/pages/14-introduction",
    OPENSTAX_LICENSE,
    OPENSTAX_ATTRIBUTION,
  ),
  theory(
    "wikiversidade-fisica",
    "wikiversidade",
    ["fis-cinematica", "fis-dinamica"],
    "Física I (Wikiversidade)",
    "Physics I (Wikiversidade)",
    "Material aberto em português, qualidade variável.",
    "Open material in Portuguese, variable quality.",
    "https://pt.wikiversity.org/wiki/F%C3%ADsica_I",
    "CC BY-SA 4.0 / GFDL",
    "Wikiversidade e autores",
  ),
];

/** Single-file HTML of a PhET simulation, pt-BR first. */
export function phetSimFileUrl(simId: string, locale: string): string {
  const suffix = locale === "en-US" ? "en" : "pt_BR";
  return `https://phet.colorado.edu/sims/html/${simId}/latest/${simId}_${suffix}.html`;
}

export function openResourcesForModule(moduleId: string | null | undefined): OpenResource[] {
  if (!moduleId) return [];
  return OPEN_RESOURCES.filter((resource) => resource.moduleIds.includes(moduleId));
}

/**
 * Catalog module id for a profile subject/module pair, using the
 * same name resolution as the icon system (EF/EM twins included).
 */
export function profileModuleCatalogId(subjectName: string, moduleName: string): string | null {
  const catalog = catalogSubjectForProfileSubject(subjectName, null, [moduleName]);
  if (!catalog) return null;
  const normalized = normalizeSearchText(moduleName);
  const mod = catalog.modules.find(
    (entry) =>
      normalizeSearchText(entry.name["pt-BR"]) === normalized ||
      normalizeSearchText(entry.name["en-US"]) === normalized,
  );
  return mod?.id ?? null;
}

export function openResourcesForProfileModule(
  subjectName: string,
  moduleName: string,
): OpenResource[] {
  return openResourcesForModule(profileModuleCatalogId(subjectName, moduleName));
}

/** Looks like a real PhET single-file simulation, not an error page. */
export function isPhetSimHtml(head: string): boolean {
  const lower = head.toLowerCase();
  return lower.includes("<!doctype html") && lower.includes("phet");
}
