const LEADING_GUARD_FAILURES = ["timeout", "refused", "unsupported", "redirect-limit"] as const;

const TRAILING_GUARD_FAILURES = ["status", "network"] as const;

const GUARD_FAILURES = [...LEADING_GUARD_FAILURES, ...TRAILING_GUARD_FAILURES] as const;

const FETCH_FAILURES = [
  ...LEADING_GUARD_FAILURES,
  "redirect-stopped",
  ...TRAILING_GUARD_FAILURES,
  "no-title",
  "unreadable",
  "github-token",
] as const;

export const REPLACING_TEXT = "replacing";

const TEXT_DOUBTS = ["no-text", "too-large", "wall", "cut", "shorter", "sent-shorter"] as const;

export const GIVEN_UP_READS = ["gave-up", "rate-limited"] as const;

export const FETCH_RESULTS = [
  "ok",
  "not-requested",
  ...FETCH_FAILURES,
  ...TEXT_DOUBTS,
  REPLACING_TEXT,
  ...GIVEN_UP_READS,
] as const;

export type GivenUpRead = (typeof GIVEN_UP_READS)[number];

export type GuardFailure = (typeof GUARD_FAILURES)[number];

export type FetchFailure = (typeof FETCH_FAILURES)[number];

export type TextDoubt = (typeof TEXT_DOUBTS)[number];

export type FetchResult = (typeof FETCH_RESULTS)[number];

export function isTextDoubt(result: FetchResult | null): result is TextDoubt {
  return TEXT_DOUBTS.some((doubt) => doubt === result);
}

export function refreshedOf(known: boolean, result: FetchResult | null): boolean {
  return known && result !== null;
}
