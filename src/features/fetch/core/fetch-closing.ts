import type { Database } from "../../../core/kernel/database.ts";
import type {
  ClaimedIntakeJob,
  Closing,
  JobPorts,
  JobWrites,
} from "../../../core/kernel/job-outcome.ts";
import { readerOf } from "./source-readers.ts";

export function fetchClosing(
  db: Database,
  job: Readonly<ClaimedIntakeJob>,
  how: Closing,
): JobWrites {
  return readerOf(job.address).closing?.(db, job, how) ?? [];
}

export async function fetchClosed(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  closed: boolean,
): Promise<void> {
  await readerOf(job.address).closed?.(ports, job, closed);
}
