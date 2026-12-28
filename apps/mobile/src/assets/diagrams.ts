/**
 * Bundled support-diagram registry (Pilotos A+B+D). The 11 WebP
 * files (≤120 KB each, 1080px wide) ship inside the APK on
 * purpose: they are tiny, must work offline from first open, and
 * a content pack (docs/CONTENT-PACKS.md) would add download/hash
 * machinery for ~608 KB total. Larger/future asset sets go
 * through packs.
 * Metadata, matcher and usage rule: ./diagrams-logic.ts.
 * Provenance record: apps/mobile/assets/diagrams/assets.json.
 */
import {
  SUPPORT_DIAGRAM_META,
  type SupportDiagramId,
  type SupportDiagramMeta,
} from "./diagrams-logic";

export interface SupportDiagram extends SupportDiagramMeta {
  /** Metro asset id for the bundled WebP (decode on demand). */
  image: number;
}

/* eslint-disable @typescript-eslint/no-require-imports -- Metro
 * bundled assets, same pattern as app-brand-icon. */
const IMAGES: Record<SupportDiagramId, number> = {
  "celula-eucarionte": require("../../assets/diagrams/celula-eucarionte.webp"),
  "circuito-eletrico": require("../../assets/diagrams/circuito-eletrico.webp"),
  "funcao-quadratica": require("../../assets/diagrams/funcao-quadratica.webp"),
  "celula-vegetal": require("../../assets/diagrams/celula-vegetal.webp"),
  vetores: require("../../assets/diagrams/vetores.webp"),
  "escala-ph": require("../../assets/diagrams/escala-ph.webp"),
  "ciclo-trigonometrico": require("../../assets/diagrams/ciclo-trigonometrico.webp"),
  probabilidade: require("../../assets/diagrams/probabilidade.webp"),
  "solidos-geometricos": require("../../assets/diagrams/solidos-geometricos.webp"),
  "calor-temperatura": require("../../assets/diagrams/calor-temperatura.webp"),
  "media-mediana-moda": require("../../assets/diagrams/media-mediana-moda.webp"),
};
/* eslint-enable @typescript-eslint/no-require-imports */

export const SUPPORT_DIAGRAMS: readonly SupportDiagram[] = SUPPORT_DIAGRAM_META.map((meta) => ({
  ...meta,
  image: IMAGES[meta.id],
}));

export function supportDiagramById(id: SupportDiagramId): SupportDiagram {
  return SUPPORT_DIAGRAMS.find((diagram) => diagram.id === id)!;
}

export { matchSupportDiagram, type SupportDiagramId } from "./diagrams-logic";
