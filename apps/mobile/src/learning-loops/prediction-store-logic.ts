/** Pure parsing for calibration prediction history (no RN imports,
 * so it is unit-testable); persistence lives in prediction-store.ts. */
import type { CompletedPrediction } from "./calibration-logic";

/** Keep the last 50 completed predictions (logic windows to 12). */
export const PREDICTION_STORE_CAP = 50;

export function parsePredictions(raw: string | null): CompletedPrediction[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isCompletedPrediction).slice(-PREDICTION_STORE_CAP);
  } catch {
    return [];
  }
}

function isCompletedPrediction(value: unknown): value is CompletedPrediction {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    (entry.context === "simulado" || entry.context === "session") &&
    typeof entry.predictedCorrect === "number" &&
    typeof entry.actualCorrect === "number" &&
    typeof entry.totalQuestions === "number" &&
    entry.totalQuestions > 0 &&
    typeof entry.predictedAt === "string" &&
    typeof entry.completedAt === "string"
  );
}
