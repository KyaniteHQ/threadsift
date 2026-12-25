import { ItemsCursorSchema, entering } from "../../../core/contract/restore-contract.ts";
import type { JobPorts, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { searchRebuiltAfter } from "../../item/core/search-rebuilt-after.ts";
import { snapshotted, steppedUnit } from "./restore-unit.ts";

export async function searchUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
): Promise<SettledOutcome> {
  const { db } = ports;
  const { after } = ItemsCursorSchema.parse(JSON.parse(run.cursor));
  const rebuilt = await searchRebuiltAfter(ports, after);

  if (rebuilt === null) return steppedUnit(db, run, entering("highlights"));

  const { last, writes, holds } = rebuilt;

  return snapshotted(
    ports,
    run,
    steppedUnit(db, run, { cursor: JSON.stringify({ after: last }) }, writes),
    holds,
    (current) => searchUnit(ports, current),
  );
}
