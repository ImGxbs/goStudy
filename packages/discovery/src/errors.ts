/**
 * Typed discovery errors. Adapters map every failure onto one of
 * these codes; the UI localizes by code and never shows raw provider
 * text. API keys and request URLs (which may carry a key) are never
 * part of an error message.
 */
export type DiscoveryErrorCode =
  | "auth"
  | "quota"
  | "rate_limit"
  | "network"
  | "invalid_response"
  | "unavailable"
  | "timeout"
  | "cancelled"
  | "missing_key"
  | "invalid_request"
  | "no_results";

export class DiscoveryError extends Error {
  readonly code: DiscoveryErrorCode;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: DiscoveryErrorCode,
    message: string,
    options: { status?: number | null; retryAfterSeconds?: number | null } = {},
  ) {
    super(message);
    this.name = "DiscoveryError";
    this.code = code;
    this.status = options.status ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

export function isDiscoveryError(value: unknown): value is DiscoveryError {
  return value instanceof DiscoveryError;
}

/** Map an HTTP status from a provider onto a typed error code. */
export function errorCodeForStatus(status: number): DiscoveryErrorCode {
  if (status === 401) return "auth";
  if (status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status === 400 || status === 422) return "invalid_request";
  return "unavailable";
}
