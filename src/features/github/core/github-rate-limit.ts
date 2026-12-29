import { z } from "zod";

import type { RateLimitHeaders } from "../../../core/kernel/network.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { rateLimitResetAt, retryAfterMs } from "../../../core/kernel/retry-after.ts";

type RateLimitKind = "primary" | "secondary";

export interface RateLimit {
  readonly kind: RateLimitKind;
  readonly until: number | null;
}

interface LimitedAnswer {
  readonly headers: Readonly<RateLimitHeaders>;
  readonly body: string;
}

export const MAX_COOLDOWN_MS = 3_600_000;

const RATE_LIMIT_BASE_MS = 60_000;
const FALLBACK_DOUBLINGS = 1;

const LIMIT_STATUSES: ReadonlySet<number> = new Set([403, 429]);
const SECONDARY_MESSAGE = /secondary rate limit/iu;

const ErrorBodySchema = z.object({ message: z.string() });

export function isLimitStatus(status: number): boolean {
  return LIMIT_STATUSES.has(status);
}

function retryAfterAt(value: string | null, now: number): number | null {
  const delay = retryAfterMs(value, now);

  return delay === null || delay === 0 ? null : now + delay;
}

export function rateLimitOf(answer: Readonly<LimitedAnswer>, now: number): RateLimit | null {
  const primary = answer.headers.remaining?.trim() === "0";
  const secondary = SECONDARY_MESSAGE.test(parsedJson(ErrorBodySchema, answer.body)?.message ?? "");

  if (!primary && !secondary) return null;

  const times = [
    primary ? rateLimitResetAt(answer.headers.reset, now) : null,
    retryAfterAt(answer.headers.retryAfter, now),
  ].filter((time) => time !== null);

  return {
    kind: primary ? "primary" : "secondary",
    until: times.length === 0 ? null : Math.min(Math.max(...times), now + MAX_COOLDOWN_MS),
  };
}

export function limitedUntil(limit: Readonly<RateLimit>, now: number, attempts: number): number {
  return limit.until ?? now + RATE_LIMIT_BASE_MS * 2 ** Math.min(attempts, FALLBACK_DOUBLINGS);
}
