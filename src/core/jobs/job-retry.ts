import { MAX_ATTEMPTS, RETRY_AFTER_MAX_MS, RETRY_DELAYS_MS } from "../contract/job-contract.ts";

const EARLY_STALE_DELAYS_MS = [0, 0] as const;

const CAPPED_STALE_DELAY_MS = 30_000;

const LONGEST_RETRY_DELAY_MS = Math.max(...RETRY_DELAYS_MS);

export const MAX_STALE_REQUEUES = EARLY_STALE_DELAYS_MS.length + 1;

export function retryDelayMs(attempts: number): number | undefined {
  return RETRY_DELAYS_MS[attempts];
}

export function isLastAttempt(attempts: number): boolean {
  return retryDelayMs(attempts) === undefined;
}

export function retryAfterDue(
  attempts: number,
  retryAt: number | undefined,
  now: number,
): number | null {
  const normalDue = now + (retryDelayMs(attempts) ?? LONGEST_RETRY_DELAY_MS);

  return retryAt !== undefined && retryAt > normalDue
    ? Math.min(retryAt, now + RETRY_AFTER_MAX_MS)
    : null;
}

export function isSpent(attempts: number): boolean {
  return attempts >= MAX_ATTEMPTS;
}

export function staleDelayMs(staleRequeues: number): number {
  return EARLY_STALE_DELAYS_MS[staleRequeues] ?? CAPPED_STALE_DELAY_MS;
}

export function nextStaleRequeues(staleRequeues: number): number {
  return Math.min(staleRequeues + 1, MAX_STALE_REQUEUES);
}
