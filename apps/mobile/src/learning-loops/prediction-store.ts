/**
 * Device-local persistence for calibration score predictions
 * (learning loops, 2026-12-23): per profile in schema_meta, never
 * exported — predictions are a monitoring aid, not study content;
 * attempts themselves travel in .studyprofile as entities.
 * Corrupt/foreign JSON degrades to an empty history, never throws
 * into the practice flow.
 */
import { MetaRepository, META_KEYS } from "@study-platform/db";

import { logBestEffortFailure } from "../services/diagnostics-service";
import {
  captureProfileToken,
  resolveProfileContext,
  type ProfileToken,
} from "../services/profile-guard";
import { getAppDatabase } from "../services/profile-service";
import type { CompletedPrediction } from "./calibration-logic";
import { parsePredictions, PREDICTION_STORE_CAP } from "./prediction-store-logic";

export { parsePredictions, PREDICTION_STORE_CAP } from "./prediction-store-logic";

async function predictionKey(token?: ProfileToken) {
  const ctx = await resolveProfileContext(getAppDatabase, token);
  if (!ctx) return null;
  return {
    meta: new MetaRepository(ctx.driver),
    key: `${META_KEYS.calibrationPredictionsPrefix}${ctx.profileId}`,
  };
}

export async function loadPredictions(token?: ProfileToken): Promise<CompletedPrediction[]> {
  try {
    const ctx = await predictionKey(token);
    if (!ctx) return [];
    return parsePredictions(await ctx.meta.get(ctx.key));
  } catch (error) {
    logBestEffortFailure("calibration_predictions_read_failed", error);
    return [];
  }
}

/** Append one completed prediction; returns the updated history. */
export async function appendPrediction(
  prediction: CompletedPrediction,
  token: ProfileToken = captureProfileToken(),
): Promise<CompletedPrediction[]> {
  try {
    const ctx = await predictionKey(token);
    if (!ctx) return [];
    const history = parsePredictions(await ctx.meta.get(ctx.key));
    const next = [...history.filter((entry) => entry.id !== prediction.id), prediction].slice(
      -PREDICTION_STORE_CAP,
    );
    await ctx.meta.set(ctx.key, JSON.stringify(next));
    return next;
  } catch (error) {
    logBestEffortFailure("calibration_predictions_write_failed", error);
    return [];
  }
}
