import { ERROR_BODY_BYTES } from "../../../core/contract/limits.ts";
import { isRedditOrXLink } from "../../../core/contract/links.ts";
import { readCapped } from "../../../core/kernel/capped.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { guardedFetch } from "../../../core/kernel/fetch-guard.ts";
import type { FetchPolicy, GuardOutcome } from "../../../core/kernel/fetch-guard.ts";
import type { NetworkResponse, RequestHeaders } from "../../../core/kernel/network.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { cooldownUntil, startCooldown } from "./github-cooldown.ts";
import type { GithubAuth } from "./github-credential.ts";
import { isLimitStatus, limitedUntil, rateLimitOf } from "./github-rate-limit.ts";
import type { RateLimit } from "./github-rate-limit.ts";

const GITHUB_API_ORIGIN = "https://api.github.com";

const GITHUB_API_HEADERS: RequestHeaders = {
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
};

const UNAUTHORIZED = 401;
const NOT_FOUND = 404;

export interface GithubRun {
  readonly ports: Readonly<Pick<Ports, "db" | "network">>;
  readonly attempts: number;
  readonly auth: Readonly<GithubAuth>;
}

export interface Waiting {
  readonly kind: "waiting";
  readonly until: number;
  readonly limited: boolean;
}

export type ApiOutcome = GuardOutcome<RateLimit> | Waiting;

function headersFor(token: string | null): (url: string) => RequestHeaders {
  const sent =
    token === null
      ? GITHUB_API_HEADERS
      : { ...GITHUB_API_HEADERS, authorization: `Bearer ${token}` };

  return (url) => (new URL(url).origin === GITHUB_API_ORIGIN ? sent : {});
}

async function limitOf(
  response: Readonly<NetworkResponse>,
  url: string,
): Promise<RateLimit | null> {
  const { status, rateLimit } = response;

  if (!isLimitStatus(status) || new URL(url).origin !== GITHUB_API_ORIGIN) return null;

  const byHeaders = rateLimitOf({ headers: rateLimit, body: "" }, Date.now());

  if (byHeaders !== null) return byHeaders;

  const { bytes } = await readCapped(response.body, ERROR_BODY_BYTES);

  return rateLimitOf({ headers: rateLimit, body: new TextDecoder().decode(bytes) }, Date.now());
}

export function apiPolicy(token: string | null): FetchPolicy<RateLimit> {
  return { stopAt: isRedditOrXLink, headers: headersFor(token), answerStatus: limitOf };
}

function answersStatus(outcome: Readonly<ApiOutcome>, httpStatus: number): boolean {
  return (
    outcome.kind === "failed" && outcome.reason === "status" && outcome.httpStatus === httpStatus
  );
}

export function rejectsToken(outcome: Readonly<ApiOutcome>): boolean {
  return answersStatus(outcome, UNAUTHORIZED);
}

export function isNotFound(outcome: Readonly<ApiOutcome>): boolean {
  return answersStatus(outcome, NOT_FOUND);
}

export async function requestApi(
  { ports: { db, network }, attempts, auth }: Readonly<GithubRun>,
  path: string,
  policy: Readonly<FetchPolicy<RateLimit>>,
  deadline: AbortSignal,
): Promise<ApiOutcome> {
  const cooling = await cooldownUntil(db, Date.now());

  if (cooling !== null) return { kind: "waiting", until: cooling, limited: false };

  const outcome = await guardedFetch(network, `${GITHUB_API_ORIGIN}${path}`, policy, deadline);

  if (outcome.kind !== "failed" || outcome.reason !== "status" || outcome.answer === null) {
    return outcome;
  }

  const { answer: limit } = outcome;
  const until = limitedUntil(limit, Date.now(), attempts);

  await startCooldown(db, until, auth);
  report("github-rate-limited", { limit: limit.kind, until });

  return { kind: "waiting", until, limited: true };
}
