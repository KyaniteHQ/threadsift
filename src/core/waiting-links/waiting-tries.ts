import { HOUR_MS, MINUTE_MS } from "../contract/time-units.ts";
import { isTriedAgain } from "../contract/waiting-contract.ts";
import type { WaitingState } from "../contract/waiting-contract.ts";

const TRIES_AFTER_MS = [
  5 * MINUTE_MS,
  30 * MINUTE_MS,
  2 * HOUR_MS,
  6 * HOUR_MS,
  12 * HOUR_MS,
  24 * HOUR_MS,
] as const;

export const TRIES_END_MS = 25 * HOUR_MS;

export const TRY_LEASE_MS = 10 * MINUTE_MS;

export function nextTryOf(
  state: WaitingState,
  dayStartedAt: number | null,
  now: number,
): number | null {
  if (!isTriedAgain(state)) return null;

  if (dayStartedAt === null) return now;

  const next = TRIES_AFTER_MS.find((after) => dayStartedAt + after > now);

  return next === undefined ? null : dayStartedAt + next;
}
