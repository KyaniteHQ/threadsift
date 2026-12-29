import { sql } from "drizzle-orm";

import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { tallyOf } from "../../../core/contract/export-contract.ts";
import { restoringTargets } from "../../../core/contract/restore-contract.ts";
import { copyRemoving, copyStored, endedExport } from "../../../core/export-runs/export-state.ts";
import type { JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { CopyRefused, storeObject } from "./copy-bucket.ts";
import { databaseIsOfThisBuild, inBucket } from "./daily-copy-rules.ts";
import type { CopyRun } from "./daily-copy-rules.ts";
import { zipStream } from "./export-download.ts";
import { storedZip } from "./export-zip.ts";

function restorable(run: Readonly<CopyRun>, size: number, entryLimit: number): boolean {
  const { entries, dirBytes } = run;

  return (
    tallyOf(run).refused.count === 0 &&
    entries <= entryLimit &&
    restoringTargets({ bytes: size, entries, directoryBytes: dirBytes }).length > 0
  );
}

async function accepted(store: () => Promise<void>): Promise<boolean> {
  try {
    await store();

    return true;
  } catch (error) {
    if (!(error instanceof CopyRefused)) throw error;

    return false;
  }
}

export async function uploadCopy(
  { db, files, sizedBody, network, config }: JobPorts,
  bucket: CopyBucket,
  run: Readonly<CopyRun>,
): Promise<JobOutcome> {
  const thisRun = sql`${exportRuns.id} = ${run.id} and ${exportRuns.updatedAt} = ${run.updatedAt}`;
  const zip = storedZip(run);

  if (zip === null || !restorable(run, zip.size, config.restoreEntryLimit)) {
    return { writes: [endedExport(db, thisRun, "copy-not-restorable")] };
  }

  const { keys, size } = zip;
  const stored = await accepted(() =>
    storeObject(network, bucket, run.copyUrl, {
      size,
      body: () => sizedBody(zipStream(files, keys), size),
    }),
  );

  if (!stored) return { writes: [endedExport(db, thisRun, "copy-refused")] };

  return {
    writes: copyStored(db, thisRun, inBucket(bucket)),
    precondition: {
      holds: sql`exists (select 1 from ${exportRuns} where ${thisRun} and ${exportRuns.state} = 'ready' and ${exportRuns.copyState} = 'open') and ${databaseIsOfThisBuild(config)}`,
      rebuild: () =>
        Promise.resolve({
          writes: [endedExport(db, thisRun, "replaced"), evenIfOvertaken(copyRemoving(db, run.id))],
        }),
    },
  };
}
