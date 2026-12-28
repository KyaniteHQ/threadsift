import { CopyPhaseSchema } from "../../../core/contract/restore-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { checkUnit, verifiedRelease } from "./restore-check-unit.ts";
import type { UnitInput } from "./restore-check-unit.ts";
import { filesUnit } from "./restore-files.ts";
import { finishUnit } from "./restore-finish.ts";
import { highlightsUnit } from "./restore-highlights.ts";
import { tablesUnit } from "./restore-records.ts";
import { searchUnit } from "./restore-search.ts";
import { finishedSingletons } from "./restore-singletons.ts";
import type { Release } from "./restore-source.ts";
import { undoUnit } from "./restore-undo.ts";

async function afterRelease(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  input: Readonly<UnitInput>,
  unit: (release: Readonly<Release>) => JobOutcome | Promise<JobOutcome>,
): Promise<JobOutcome> {
  const checked = await verifiedRelease(ports.db, run, input);

  return checked.kind === "refused" ? checked.outcome : unit(checked.release);
}

export function phaseUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  input: Readonly<UnitInput>,
): Promise<JobOutcome> {
  const { fence } = input;
  const { source } = input.zip;
  const phase = run.phase === "undoing" ? "undoing" : CopyPhaseSchema.parse(run.phase);

  switch (phase) {
    case "check":
      return checkUnit(ports.db, run, input);
    case "tables":
      return afterRelease(ports, run, input, (release) => tablesUnit(ports, run, source, release));
    case "files":
      return afterRelease(ports, run, input, (release) =>
        filesUnit(ports, run, source, release, fence),
      );
    case "search":
      return afterRelease(ports, run, input, () => searchUnit(ports, run));
    case "highlights":
      return afterRelease(ports, run, input, () => highlightsUnit(ports, run));
    case "finish":
      return afterRelease(ports, run, input, async (release) =>
        finishUnit(ports, run, release, await finishedSingletons(ports.db, run, source, release)),
      );
    case "undoing":
      return undoUnit(ports, run, fence);
    default:
      return phase satisfies never;
  }
}
