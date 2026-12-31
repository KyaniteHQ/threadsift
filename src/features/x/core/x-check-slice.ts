import { DAY_MS, isLongAgo, startOfUtcDay } from "../../../core/contract/time-units.ts";
import { X_CHECK_RETRY_MS } from "../../../core/contract/x-api-contract.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { EVERY_ID, snowflakeBefore } from "./x-check-ids.ts";
import type { IdScope } from "./x-check-ids.ts";
import { CLAIM_STALE_MS } from "./x-check-state.ts";
import type { CheckRow } from "./x-check-state.ts";

const OLD_POST_AGE_MS = 365 * DAY_MS;

const SPLITTING_FAILURES = new Set<XCheckFailure>(["job-failed", "timed-out"]);

export function scopeAfter(previous: Readonly<CheckRow> | undefined, now: number): IdScope {
  if (previous === undefined) return EVERY_ID;

  if (previous.state === "failed") {
    return previous.slice === "all" &&
      previous.reason !== null &&
      SPLITTING_FAILURES.has(previous.reason)
      ? { slice: "old", bound: snowflakeBefore(now - OLD_POST_AGE_MS) }
      : { slice: previous.slice, bound: previous.bound };
  }

  return previous.state === "done" && previous.slice === "old"
    ? { slice: "recent", bound: previous.bound }
    : EVERY_ID;
}

export function due(row: Readonly<CheckRow> | undefined, now: number): boolean {
  if (row === undefined) return true;

  if (row.state === "running") return false;

  if (row.state === "claimed") return isLongAgo(row.touchedAt, CLAIM_STALE_MS, now);

  if (row.state === "failed") return isLongAgo(row.endedAt ?? 0, X_CHECK_RETRY_MS, now);

  return row.slice === "old" || row.startedAt < startOfUtcDay(now) || row.startedAt > now + DAY_MS;
}
