import { SECOND_MS } from "../../../core/contract/time-units.ts";
import { startedBatch } from "./x-check-batch.ts";
import { CHECK_QUERIES, WITHDRAWALS_PER_INVOCATION, invocationBudget } from "./x-check-budget.ts";
import { LOOKUP_IDS } from "./x-check-lookup.ts";
import { MANUAL_BUDGET_MS, continuedManual, startedManual } from "./x-check-manual.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { due } from "./x-check-slice.ts";
import { checkRow } from "./x-check-state.ts";
import { steppedBatch } from "./x-check-step.ts";

export { checkView } from "./x-check-state.ts";

const START_QUERIES = 12;

export const CHECK_NOW_LIMITS = {
  ids: LOOKUP_IDS,
  seconds: MANUAL_BUDGET_MS / SECOND_MS,
  withdrawals: WITHDRAWALS_PER_INVOCATION,
  queries: CHECK_QUERIES,
} as const;

export async function runXCheck(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  const budget = invocationBudget();
  const [manual, row] = await Promise.all([
    checkRow(ports.db, "manual"),
    checkRow(ports.db, "schedule"),
  ]);

  budget.spend(2);

  if (manual?.state === "running") await continuedManual(ports, manual, now, budget);

  if (row?.state === "running") return steppedBatch(ports, row, now, budget);

  if (due(row, now) && budget.spend(START_QUERIES)) await startedBatch(ports, now);
}

export function checkNow(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  return startedManual(ports, now, invocationBudget());
}
