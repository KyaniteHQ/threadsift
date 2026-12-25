import { ClassifiedError } from "../contract/classified-error.ts";
import type { GuardFailure } from "../contract/fetch-results.ts";

export type Fetch = typeof globalThis.fetch;

export interface RateLimitHeaders {
  readonly retryAfter: string | null;
  readonly remaining: string | null;
  readonly reset: string | null;
}

function rateLimitHeadersOf(header: (name: string) => string | null): RateLimitHeaders {
  return {
    retryAfter: header("retry-after"),
    remaining: header("x-ratelimit-remaining"),
    reset: header("x-ratelimit-reset"),
  };
}

export interface NetworkResponse {
  readonly status: number;
  readonly location: string | null;
  readonly contentType: string | null;
  readonly rateLimit: RateLimitHeaders;
  readonly body: AsyncIterable<Uint8Array>;
}

export interface WireResponse {
  readonly status: number;
  readonly header: (name: string) => string | null;
  readonly body: AsyncIterable<Uint8Array>;
}

export function networkResponseOf({
  status,
  header,
  body,
}: Readonly<WireResponse>): NetworkResponse {
  return {
    status,
    location: header("location"),
    contentType: header("content-type"),
    rateLimit: rateLimitHeadersOf(header),
    body,
  };
}

async function* chunksOf(body: ReadableStream<Uint8Array> | null): AsyncGenerator<Uint8Array> {
  if (body !== null) {
    yield* body;
  }
}

export function wireResponseOf(response: Response): WireResponse {
  return {
    status: response.status,
    header: (name) => response.headers.get(name),
    body: chunksOf(response.bodyUsed ? null : response.body),
  };
}

export type RequestHeaders = Readonly<Record<string, string>>;

export type SendRequest = (url: string, init: Readonly<RequestInit>) => Promise<Response>;

export interface Network {
  readonly request: SendRequest;
  readonly get: (
    url: string,
    signal: AbortSignal,
    headers: RequestHeaders,
  ) => Promise<NetworkResponse>;
  readonly post: (
    url: string,
    body: string,
    signal: AbortSignal,
    headers: RequestHeaders,
  ) => Promise<NetworkResponse>;
}

export type NetworkFailureReason = Extract<GuardFailure, "refused" | "timeout">;

export class NetworkFailure extends ClassifiedError<NetworkFailureReason> {
  get reason(): NetworkFailureReason {
    return this.detail;
  }
}

export const REQUEST_HEADERS = {
  "user-agent": "Threadsift/1 (+https://github.com/KyaniteHQ/threadsift)",
  accept: "text/html,application/json;q=0.9,*/*;q=0.8",
} as const;

export const NO_COMPRESSION = { "accept-encoding": "identity" } as const;

export function withCallerHeaders(defaults: RequestHeaders, caller: RequestHeaders) {
  const merged = new Headers(defaults);

  for (const [name, value] of Object.entries(caller)) merged.set(name, value);

  return Object.fromEntries(merged);
}
