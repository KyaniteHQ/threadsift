import { DAY_MS, isLongAgo, startOfUtcDay } from "../../../core/contract/time-units.ts";
import { X_CHECK_RETRY_MS, postsPaidBy } from "../../../core/contract/x-api-contract.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { EVERY_ID, snowflakeBefore } from "./x-check-ids.ts";
import type { IdScope } from "./x-check-ids.ts";
import { CLAIM_STALE_MS } from "./x-check-state.ts";
import type { CheckRow } from "./x-check-state.ts";

const OLD_POST_AGE_MS = 365 * DAY_MS;

const SPLITTING_FAILURES = new Set<XCheckFailure>(["job-failed", "timed-out"]);

export function scopeAfter(
  previous: Readonly<CheckRow> | undefined,
  next: string | null,
  now: number,
): IdScope {
  if (previous === undefined) return EVERY_ID;

  if (previous.state !== "done") {
    return previous.slice === "all" &&
      previous.reason !== null &&
      SPLITTING_FAILURES.has(previous.reason)
      ? { slice: "old", bound: snowflakeBefore(now - OLD_POST_AGE_MS) }
      : { slice: previous.slice, bound: previous.bound };
  }

  if (next !== null) return { slice: "recent", bound: next };

  return previous.slice === "old" ? { slice: "recent", bound: previous.bound } : EVERY_ID;
}

export function waitsForRoom(
  previous: Readonly<CheckRow> | undefined,
  limitMicros: number,
  roomMicros: number,
): boolean {
  return (
    previous?.state === "done" &&
    previous.slice === "old" &&
    postsPaidBy(roomMicros) === 0 &&
    postsPaidBy(limitMicros) > 0
  );
}

export function due(
  row: Readonly<CheckRow> | undefined,
  next: string | null,
  now: number,
): boolean {
  if (row === undefined) return true;

  if (row.state === "running") return false;

  if (row.state === "claimed") return isLongAgo(row.touchedAt, CLAIM_STALE_MS, now);

  if (row.state === "failed") return isLongAgo(row.endedAt ?? 0, X_CHECK_RETRY_MS, now);

  return (
    (row.slice === "old" && next === null) ||
    row.startedAt < startOfUtcDay(now) ||
    row.startedAt > now + DAY_MS
  );
}
