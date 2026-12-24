/**
 * Shared HTTP plumbing for discovery adapters: GET/POST JSON with
 * timeout + caller cancellation, typed error mapping, no retries.
 * Error messages never include the URL, headers, bodies, or any API
 * key. The parsed error body is returned to the adapter (never shown
 * raw) so provider reason codes (e.g. YouTube quotaExceeded) can be
 * mapped.
 *
 * Pre-APK M4: every request runs under the shared total-deadline
 * wrapper (@study-platform/core `createDeadline`). `timeoutMs` caps
 * one request; `totalTimeoutMs` caps the whole multi-request
 * operation — adapters create one operation deadline via
 * `operationDeadline` and hand each attempt `attemptOptions`, so a
 * fallback chain can never outlive its budget. Deadline expiry is
 * a typed `timeout`; parent-signal abort is `cancelled`.
 */
import { createDeadline, type Deadline } from "@study-platform/core";

import { DiscoveryError, errorCodeForStatus } from "./errors";
import { DEFAULT_TIMEOUT_MS, type DiscoveryCallOptions, type FetchLike } from "./port";

function parseRetryAfter(headers: { get(name: string): string | null } | undefined): number | null {
  const raw = headers?.get("retry-after");
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

/**
 * One total budget for a multi-request operation. The caller's
 * `totalTimeoutMs` wins; `defaultTotalMs` is the provider default.
 * The parent signal (user cancel / exit / profile switch) aborts
 * the deadline with reason "parent".
 */
export function operationDeadline(options: DiscoveryCallOptions, defaultTotalMs: number): Deadline {
  return createDeadline(options.totalTimeoutMs ?? defaultTotalMs, options.signal);
}

/**
 * Options for one attempt inside an operation deadline: the
 * attempt inherits the deadline signal and at most the remaining
 * budget (further capped by `capMs` / the caller's timeoutMs).
 */
export function attemptOptions(
  options: DiscoveryCallOptions,
  deadline: Deadline,
  capMs: number,
): DiscoveryCallOptions {
  return {
    ...options,
    signal: deadline.signal,
    deadline,
    timeoutMs: Math.min(capMs, options.timeoutMs ?? capMs),
    totalTimeoutMs: undefined,
  };
}

/** Typed error for an aborted operation deadline. */
export function deadlineError(deadline: Deadline): DiscoveryError {
  return deadline.reason() === "parent"
    ? new DiscoveryError("cancelled", "Search cancelled by the user.")
    : new DiscoveryError("timeout", "The provider did not answer in time.");
}

export interface HttpErrorInfo {
  status: number;
  /** Parsed JSON error body when present; for reason mapping only. */
  body: unknown;
  retryAfterSeconds: number | null;
}

/** Adapter hook: map a provider error body to a more specific code. */
export type ErrorReasonMapper = (info: HttpErrorInfo) => DiscoveryError | null;

export async function getJson(
  url: string,
  options: DiscoveryCallOptions,
  mapError?: ErrorReasonMapper,
): Promise<unknown> {
  return requestJson("GET", url, undefined, undefined, options, mapError);
}

/** POST a JSON body; extra headers merge over the JSON defaults. */
export async function postJson(
  url: string,
  body: unknown,
  options: DiscoveryCallOptions,
  headers?: Record<string, string>,
  mapError?: ErrorReasonMapper,
): Promise<unknown> {
  return requestJson("POST", url, JSON.stringify(body), headers, options, mapError);
}

async function requestJson(
  method: string,
  url: string,
  body: string | undefined,
  extraHeaders: Record<string, string> | undefined,
  options: DiscoveryCallOptions,
  mapError?: ErrorReasonMapper,
): Promise<unknown> {
  const fetchFn: FetchLike =
    options.fetchFn ?? ((u, init) => fetch(u, init as RequestInit) as ReturnType<FetchLike>);
  // One request can never outlive either its own cap or the
  // operation's remaining total budget.
  const budgetMs = Math.min(
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    options.totalTimeoutMs ?? Number.POSITIVE_INFINITY,
    options.deadline?.remainingMs() ?? Number.POSITIVE_INFINITY,
  );
  if (!(budgetMs > 0)) {
    throw options.signal?.aborted
      ? new DiscoveryError("cancelled", "Search cancelled by the user.")
      : new DiscoveryError("timeout", "The provider did not answer in time.");
  }
  const deadline = createDeadline(budgetMs, options.signal);
  const abortError = (): DiscoveryError =>
    // Operation-budget expiry must read as timeout even though it
    // reaches this request as a parent-signal abort.
    deadline.reason() === "deadline" || options.deadline?.reason() === "deadline"
      ? new DiscoveryError("timeout", "The provider did not answer in time.")
      : new DiscoveryError("cancelled", "Search cancelled by the user.");

  let response;
  try {
    if (deadline.signal.aborted) throw abortError();
    response = await fetchFn(url, {
      method,
      headers: {
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...extraHeaders,
      },
      ...(body !== undefined ? { body } : {}),
      signal: deadline.signal,
    });
  } catch (error) {
    deadline.dispose();
    if (error instanceof DiscoveryError) throw error;
    if (deadline.signal.aborted) throw abortError();
    throw new DiscoveryError("network", "Network error while contacting the provider.");
  }

  // The deadline stays armed across the body read: headers followed
  // by a stalled body must time out, not hang the search forever.
  const readBody = async (): Promise<unknown> => {
    try {
      return await Promise.race([
        response.json(),
        new Promise<never>((_resolve, reject) => {
          if (deadline.signal.aborted) reject(new Error("aborted"));
          else
            deadline.signal.addEventListener("abort", () => reject(new Error("aborted")), {
              once: true,
            });
        }),
      ]);
    } finally {
      deadline.dispose();
    }
  };

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await readBody();
    } catch {
      if (deadline.signal.aborted) throw abortError();
      body = null;
    }
    const info: HttpErrorInfo = {
      status: response.status,
      body,
      retryAfterSeconds: parseRetryAfter(response.headers),
    };
    const mapped = mapError?.(info);
    if (mapped) throw mapped;
    throw new DiscoveryError(
      errorCodeForStatus(response.status),
      `Provider answered HTTP ${response.status}.`,
      { status: response.status, retryAfterSeconds: info.retryAfterSeconds },
    );
  }
  try {
    return await readBody();
  } catch {
    if (deadline.signal.aborted) throw abortError();
    throw new DiscoveryError("invalid_response", "Provider response was not valid JSON.", {
      status: response.status,
    });
  }
}

/** Small typed-access helpers for untrusted provider JSON. */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
