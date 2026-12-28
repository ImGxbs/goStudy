/**
 * Explorar A+B+C (Gabriel, 2026-12-28): pure logic for the
 * experiment grid, lab readings and sliders. Same math as the
 * old ManipulativesSection (slice9-logic); this only formats and
 * derives what the new surfaces show. No invented values: roots
 * and vertex appear only when they exist.
 */
import type { FunctionKind, FunctionParams } from "../../bigbets/slice9-logic";

export type ExperimentId = "quadratic" | "linear" | "sine" | "fractions";

export const EXPERIMENTS: readonly ExperimentId[] = ["quadratic", "linear", "sine", "fractions"];

/** Last opened experiment, remembered for the session so coming
 * back to Explorar reopens where Gabriel left off (sketch rule:
 * the grid is discovery, never a toll). */
let lastExperiment: ExperimentId = "quadratic";
export function rememberExperiment(id: ExperimentId): void {
  lastExperiment = id;
}
export function recalledExperiment(): ExperimentId {
  return lastExperiment;
}

export interface Challenge {
  id: string;
  experiment: ExperimentId;
  params: FunctionParams;
}

/** Optional quick challenges: tapping applies the preset and
 * opens the lab already in that state. */
export const CHALLENGES: readonly Challenge[] = [
  { id: "openDown", experiment: "quadratic", params: { a: -1, b: 0, c: 4 } },
  { id: "noRoots", experiment: "quadratic", params: { a: 1, b: 0, c: 2 } },
  { id: "steepLine", experiment: "linear", params: { a: 3, b: -2, c: 0 } },
  { id: "tallWave", experiment: "sine", params: { a: 3, b: 1, c: 0 } },
];

function trimNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(".", ",");
}

function term(coefficient: number, symbol: string, first: boolean): string {
  if (coefficient === 0) return "";
  const sign = coefficient < 0 ? "−" : "+";
  const magnitude = Math.abs(coefficient);
  const body = symbol && magnitude === 1 ? symbol : `${trimNumber(magnitude)}${symbol}`;
  return first ? (coefficient < 0 ? `−${body}` : body) : ` ${sign} ${body}`;
}

/** School notation: f(x) = x² − 4, never x^2 or 1x. */
export function formatEquation(kind: FunctionKind, params: FunctionParams): string {
  const { a, b, c } = params;
  if (kind === "sine") {
    const inner = b === 1 ? "x" : `${trimNumber(b)}x`;
    const head = a === 0 ? "0" : `${a === 1 ? "" : a === -1 ? "−" : trimNumber(a)}sen(${inner})`;
    return `f(x) = ${head}${term(c, "", a === 0)}`;
  }
  if (kind === "linear") {
    const head = term(a, "x", true) || "0";
    return `f(x) = ${head}${term(b, "", a === 0)}`;
  }
  const parts = [term(a, "x²", true), term(b, "x", a === 0), term(c, "", a === 0 && b === 0)];
  return `f(x) = ${parts.join("") || "0"}`;
}

export interface GraphReadings {
  roots: number[];
  vertex: { x: number; y: number } | null;
  opening: "up" | "down" | null;
}

export function graphReadings(kind: FunctionKind, params: FunctionParams): GraphReadings {
  const { a, b, c } = params;
  if (kind === "linear") {
    return { roots: a !== 0 ? [-b / a] : [], vertex: null, opening: null };
  }
  if (kind === "sine" || a === 0) {
    return { roots: [], vertex: null, opening: null };
  }
  const discriminant = b * b - 4 * a * c;
  const roots =
    discriminant > 0
      ? [(-b - Math.sqrt(discriminant)) / (2 * a), (-b + Math.sqrt(discriminant)) / (2 * a)].sort(
          (x, y) => x - y,
        )
      : discriminant === 0
        ? [-b / (2 * a)]
        : [];
  const vx = -b / (2 * a) + 0; // +0 normalizes -0
  return {
    roots,
    vertex: { x: vx, y: a * vx * vx + b * vx + c },
    opening: a > 0 ? "up" : "down",
  };
}

export function formatReading(value: number): string {
  return trimNumber(value);
}

/** Slider: touch x within track width -> snapped value. */
export function sliderValueFromX(
  x: number,
  width: number,
  min: number,
  max: number,
  step: number,
): number {
  if (width <= 0) return min;
  const ratio = Math.min(1, Math.max(0, x / width));
  const raw = min + ratio * (max - min);
  const snapped = Math.round(raw / step) * step;
  return Math.min(max, Math.max(min, Math.round(snapped * 10) / 10));
}

export function sliderRatio(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}
