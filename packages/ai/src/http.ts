/**
 * Shared HTTP plumbing for online adapters: timeout + caller
 * cancellation via AbortController, typed error mapping, no retries.
 * Error messages never include headers, bodies, or the API key.
 *
 * BYOK adapters (Gemini, OpenRouter) require a non-empty API key by
 * default. The keyless adapter (Pollinations Classic) opts out via
 * `requireApiKey: false` and may override the status-to-error-code
 * mapping for provider-specific statuses (e.g. HTTP 402); neither
 * opt-out changes BYOK behavior.
 */
import { createDeadline, type Deadline } from "@study-platform/core";

import { AIError, errorCodeForStatus, type AIErrorCode } from "./errors";
import {
  DEFAULT_TIMEOUT_MS,
  type FetchLike,
  type FetchResponseLike,
  type ProviderCallOptions,
} from "./port";

function parseRetryAfter(headers: { get(name: string): string | null } | undefined): number | null {
  const raw = headers?.get("retry-after");
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

/**
 * M4: one total budget for a multi-attempt operation (chain,
 * alias walk, connection test). Caller totalTimeoutMs wins.
 */
export function operationDeadline(options: ProviderCallOptions, defaultTotalMs: number): Deadline {
  return createDeadline(options.totalTimeoutMs ?? defaultTotalMs, options.signal);
}

/** Options for one attempt inside an operation deadline. */
export function attemptOptions(
  options: ProviderCallOptions,
  deadline: Deadline,
  capMs: number,
): ProviderCallOptions {
  return {
    ...options,
    signal: deadline.signal,
    deadline,
    timeoutMs: Math.min(capMs, options.timeoutMs ?? capMs),
    totalTimeoutMs: undefined,
  };
}

/** Typed error for an aborted operation deadline. */
export function deadlineError(deadline: Deadline): AIError {
  return deadline.reason() === "parent"
    ? new AIError("cancelled", "Generation cancelled by the user.")
    : new AIError("timeout", "The provider did not answer in time.");
}

export interface HttpResult {
  status: number;
  json: unknown;
}

/** Per-adapter HTTP options; defaults preserve the BYOK behavior. */
export interface HttpCallOptions {
  /**
   * When true (default), an empty API key throws `missing_key`
   * before any request. Keyless providers pass false.
   */
  requireApiKey?: boolean;
  /**
   * Provider-specific status mapping, consulted before the shared
   * mapping. Return undefined to fall back to the shared mapping.
   */
  errorCodeForStatus?: (status: number) => AIErrorCode | undefined;
}

/**
 * Run one request with timeout/cancellation and status mapping.
 * Throws AIError: auth / rate_limit / unavailable / ... (HTTP
 * status), network (fetch rejected), timeout (our deadline),
 * cancelled (caller signal). The deadline stays armed until the
 * caller reads the body via `readJson` (or `dispose`s): a provider
 * that sends headers then stalls the body must still time out
 * instead of hanging the generation forever.
 */
interface PendingResponse {
  response: FetchResponseLike;
  readJson: () => Promise<unknown>;
  dispose: () => void;
}

async function request(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  options: ProviderCallOptions,
  httpOptions: HttpCallOptions,
): Promise<PendingResponse> {
  const fetchFn: FetchLike =
    options.fetchFn ?? ((u, i) => fetch(u, i as RequestInit) as ReturnType<FetchLike>);
  // M4 shared wrapper: one request never outlives its own cap or
  // the operation's remaining total budget.
  const budgetMs = Math.min(
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    options.totalTimeoutMs ?? Number.POSITIVE_INFINITY,
    options.deadline?.remainingMs() ?? Number.POSITIVE_INFINITY,
  );
  if (!(budgetMs > 0)) {
    throw options.signal?.aborted
      ? new AIError("cancelled", "Generation cancelled by the user.")
      : new AIError("timeout", "The provider did not answer in time.");
  }
  const deadline = createDeadline(budgetMs, options.signal);
  const abortError = (): AIError =>
    deadline.reason() === "deadline" || options.deadline?.reason() === "deadline"
      ? new AIError("timeout", "The provider did not answer in time.")
      : new AIError("cancelled", "Generation cancelled by the user.");

  let response: FetchResponseLike;
  try {
    if (deadline.signal.aborted) throw abortError();
    response = await fetchFn(url, { ...init, signal: deadline.signal });
  } catch (error) {
    deadline.dispose();
    if (error instanceof AIError) throw error;
    if (deadline.signal.aborted) throw abortError();
    throw new AIError("network", "Network error while contacting the provider.");
  }

  const dispose = () => deadline.dispose();
  if (!response.ok) {
    dispose();
    // Drain nothing and echo nothing: status alone drives the message.
    throw new AIError(
      httpOptions.errorCodeForStatus?.(response.status) ?? errorCodeForStatus(response.status),
      `Provider answered HTTP ${response.status}.`,
      {
        status: response.status,
        retryAfterSeconds: parseRetryAfter(response.headers),
      },
    );
  }
  const readJson = async (): Promise<unknown> => {
    try {
      // Race the body read against the same deadline/cancellation:
      // response.json() alone ignores the abort signal on some
      // runtimes once headers have arrived.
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
    } catch {
      if (deadline.signal.aborted) throw abortError();
      throw new AIError("invalid_response", "Provider response was not valid JSON.", {
        status: response.status,
      });
    } finally {
      dispose();
    }
  };
  return { response, readJson, dispose };
}

/**
 * POST JSON and return the parsed body. Throws AIError:
 * missing_key (empty key, unless requireApiKey is false),
 * invalid_request (empty model), plus everything `request` throws,
 * and invalid_response when a 2xx body is not JSON.
 */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: ProviderCallOptions,
  httpOptions: HttpCallOptions = {},
): Promise<HttpResult> {
  if ((httpOptions.requireApiKey ?? true) && !options.apiKey.trim()) {
    throw new AIError("missing_key", "No API key configured for this provider.");
  }
  if (!options.model.trim()) {
    throw new AIError("invalid_request", "No model configured for this provider.");
  }
  const { response, readJson } = await request(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
    options,
    httpOptions,
  );
  return { status: response.status, json: await readJson() };
}

/**
 * GET with no body and no key/model checks; resolves with the HTTP
 * status on any 2xx (the body is not read), throws the same typed
 * errors as `request` otherwise. Used for cheap reachability checks
 * that must not burn a generation slot.
 */
export async function getOk(
  url: string,
  options: ProviderCallOptions,
  httpOptions: HttpCallOptions = {},
): Promise<{ status: number }> {
  const { response, dispose } = await request(
    url,
    { method: "GET", headers: {} },
    options,
    httpOptions,
  );
  dispose();
  return { status: response.status };
}

/**
 * GET JSON with no key/model checks (e.g. the keyless model
 * catalog). Same typed errors as `request`; invalid JSON on a 2xx
 * is invalid_response.
 */
export async function getJson(
  url: string,
  options: ProviderCallOptions,
  httpOptions: HttpCallOptions = {},
): Promise<HttpResult> {
  const { response, readJson } = await request(
    url,
    { method: "GET", headers: {} },
    options,
    httpOptions,
  );
  return { status: response.status, json: await readJson() };
}
