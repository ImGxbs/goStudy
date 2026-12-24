/**
 * Typed AI errors (Stage 6). Providers map every failure onto one of
 * these codes; the UI localizes by code and never shows raw provider
 * text (which could echo request details). API keys are never part of
 * an error message.
 */
export type AIErrorCode =
  | "auth"
  | "rate_limit"
  | "network"
  | "invalid_response"
  | "unavailable"
  | "timeout"
  | "cancelled"
  | "missing_key"
  | "invalid_request";

export class AIError extends Error {
  readonly code: AIErrorCode;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: AIErrorCode,
    message: string,
    options: { status?: number | null; retryAfterSeconds?: number | null } = {},
  ) {
    super(message);
    this.name = "AIError";
    this.code = code;
    this.status = options.status ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

export function isAIError(value: unknown): value is AIError {
  return value instanceof AIError;
}

/** Map an HTTP status from a provider onto a typed error code. */
export function errorCodeForStatus(status: number): AIErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status === 400 || status === 404 || status === 422) return "unavailable";
  if (status >= 500) return "unavailable";
  return "unavailable";
}
