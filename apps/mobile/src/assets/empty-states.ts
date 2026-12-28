/**
 * Bundled empty-state illustrations (Piloto C B, frente 2). The
 * 5 WebP files (800x600, 5-12 KB each, ~39 KB total) ship inside
 * the APK on purpose: they are tiny, must work offline from
 * first open, and a content pack (docs/CONTENT-PACKS.md) would
 * add download/hash machinery for a few KB. Larger/future asset
 * sets go through packs.
 * Metadata and usage rule: ./empty-states-logic.ts.
 * Provenance record: apps/mobile/assets/empty-states/assets.json.
 */
import type { EmptyStateArtId } from "./empty-states-logic";

/* eslint-disable @typescript-eslint/no-require-imports -- Metro
 * bundled assets, same pattern as ./diagrams.ts. */
const IMAGES: Record<EmptyStateArtId, number> = {
  "flashcards-em-dia": require("../../assets/empty-states/flashcards-em-dia.webp"),
  "primeira-prova-anterior": require("../../assets/empty-states/primeira-prova-anterior.webp"),
  "sem-evidencia-ponto-fraco": require("../../assets/empty-states/sem-evidencia-ponto-fraco.webp"),
  "semana-comecando": require("../../assets/empty-states/semana-comecando.webp"),
  "offline-em-dia": require("../../assets/empty-states/offline-em-dia.webp"),
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** Metro asset id for the bundled WebP (decode on demand). */
export function emptyStateArtImage(id: EmptyStateArtId): number {
  return IMAGES[id];
}

export {
  EMPTY_STATE_ART,
  EMPTY_STATE_ART_META,
  emptyStateArtMeta,
  type EmptyStateArtId,
} from "./empty-states-logic";
