/**
 * Bundled micro-animation images (Piloto B + Piloto D front 3):
 * poster, storyboard and final frame ship inside the APK
 * (193,354 bytes for the quadratic function, 196,842 for
 * MRU × MRUV) so the card and its reduced-motion/data-saver
 * static alternative work offline from first open. The MP4
 * itself is hosted under content/assets/manim/ and downloaded
 * on tap — see the delivery decision in
 * ./microanimations-logic.ts.
 */
import type { MicroAnimationId } from "./microanimations-logic";

export interface MicroAnimationImages {
  poster: number;
  storyboard: number;
  finalFrame: number;
}

/* eslint-disable @typescript-eslint/no-require-imports -- Metro
 * bundled assets, same pattern as ./diagrams.ts. */
const IMAGES: Record<MicroAnimationId, MicroAnimationImages> = {
  "funcao-quadratica-coeficientes": {
    poster: require("../../assets/microanimations/funcao-quadratica-coeficientes.webp"),
    storyboard: require("../../assets/microanimations/funcao-quadratica-storyboard.webp"),
    finalFrame: require("../../assets/microanimations/funcao-quadratica-frame-final.webp"),
  },
  "mru-mruv-graficos": {
    poster: require("../../assets/microanimations/mru-mruv-graficos.webp"),
    storyboard: require("../../assets/microanimations/mru-mruv-storyboard.webp"),
    finalFrame: require("../../assets/microanimations/mru-mruv-frame-final.webp"),
  },
};
/* eslint-enable @typescript-eslint/no-require-imports */

export function microAnimationImages(id: MicroAnimationId): MicroAnimationImages {
  return IMAGES[id];
}
