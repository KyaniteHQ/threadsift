import { sql } from "drizzle-orm";

import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { incompleteFilesOf, tallyOf } from "../../../core/contract/export-contract.ts";
import { fitsRestore } from "../../../core/contract/restore-contract.ts";
import { copyStored, endedExport } from "../../../core/export-runs/export-state.ts";
import type { JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { CopyRefused, storeObject } from "./copy-bucket.ts";
import { DATABASE_IS_OF_THIS_BUILD, inBucket } from "./daily-copy-rules.ts";
import type { CopyRun } from "./daily-copy-rules.ts";
import { zipStream } from "./export-download.ts";
import { storedZip } from "./export-zip.ts";

export async function uploadCopy(
  { db, files, sizedBody, network, config }: JobPorts,
  bucket: CopyBucket,
  run: Readonly<CopyRun>,
): Promise<JobOutcome> {
  const thisRun = sql`${exportRuns.id} = ${run.id} and ${exportRuns.updatedAt} = ${run.updatedAt}`;
  const zip = storedZip(run);
  const { entries, dirBytes: directoryBytes } = run;
  const { refused, stored } = tallyOf(run);

  if (
    zip === null ||
    refused.count > 0 ||
    incompleteFilesOf(stored) > 0 ||
    !fitsRestore({ bytes: zip.size, entries, directoryBytes }, config.restoreEntryLimit)
  ) {
    return { writes: [endedExport(db, thisRun, "copy-not-restorable")] };
  }

  const { keys, size } = zip;
  const sending = new AbortController();

  try {
    await storeObject(network, bucket, run.copyUrl, {
      size,
      body: () => sizedBody(zipStream(files, keys, sending.signal), size),
    });
  } catch (error) {
    if (!(error instanceof CopyRefused)) throw error;

    return { writes: [endedExport(db, thisRun, "copy-refused")] };
  } finally {
    sending.abort();
  }

  return {
    writes: copyStored(db, thisRun, inBucket(bucket)),
    precondition: {
      holds: sql`exists (select 1 from ${exportRuns} where ${thisRun} and ${exportRuns.state} = 'ready' and ${exportRuns.copyState} = 'open') and ${DATABASE_IS_OF_THIS_BUILD}`,
      rebuild: () => Promise.resolve({ writes: [endedExport(db, thisRun, "replaced")] }),
    },
  };
}
