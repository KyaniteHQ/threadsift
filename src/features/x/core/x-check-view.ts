import { X_API_POST_MICROS } from "../../../core/contract/x-api-contract.ts";
import type { XCheckRunView, XCheckView } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { storedPostCount } from "./x-check-ids.ts";
import { checkSpentOn } from "./x-check-spend.ts";
import { batchNeedMicros, checkRow } from "./x-check-state.ts";
import type { CheckRow } from "./x-check-state.ts";

const NEVER: XCheckRunView = {
  state: "never",
  startedAt: null,
  endedAt: null,
  slice: "all",
  ids: 0,
  looked: 0,
  removed: 0,
  refreshed: 0,
  reason: null,
};

function runViewOf(row: Readonly<CheckRow> | undefined): XCheckRunView {
  if (row === undefined) return NEVER;

  return {
    state: row.state === "claimed" ? "running" : row.state,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    slice: row.slice,
    ids: row.ids,
    looked: row.looked,
    removed: row.removed,
    refreshed: row.refreshed,
    reason: row.reason,
  };
}

export async function checkView(db: Database, now: number): Promise<XCheckView> {
  const [scheduled, manual, storedPosts, spentTodayMicros] = await Promise.all([
    checkRow(db, "schedule"),
    checkRow(db, "manual"),
    storedPostCount(db),
    checkSpentOn(db, utcDayOf(now)),
  ]);

  return {
    scheduled: runViewOf(scheduled),
    manual: runViewOf(manual),
    storedPosts,
    needMicros: storedPosts * X_API_POST_MICROS,
    batchNeedMicros: batchNeedMicros(storedPosts),
    spentTodayMicros,
  };
}
