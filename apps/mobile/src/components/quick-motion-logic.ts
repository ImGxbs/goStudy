export type AsyncStatus = "idle" | "loading" | "success" | "error";

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function sliderFraction(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return clamp01((value - min) / (max - min));
}

export function sliderValueAt(fraction: number, min: number, max: number, step: number): number {
  const raw = min + clamp01(fraction) * (max - min);
  if (step <= 0) return raw;
  const snapped = min + Math.round((raw - min) / step) * step;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
}

export function elasticStretch(fraction: number, dragging: boolean, reduced: boolean): number {
  if (!dragging || reduced) return 1;
  const edge = Math.max(0, Math.abs(clamp01(fraction) - 0.5) * 2 - 0.72) / 0.28;
  return 1 + edge * 0.08;
}

export function stepperState(index: number, current: number): "done" | "current" | "upcoming" {
  return index < current ? "done" : index === current ? "current" : "upcoming";
}

export function statusProgress(status: AsyncStatus, progress?: number): number {
  if (status === "success") return 1;
  if (status === "idle") return 0;
  return clamp01(progress ?? (status === "loading" ? 0.35 : 1));
}
