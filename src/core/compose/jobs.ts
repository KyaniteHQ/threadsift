import { jobEngine } from "../jobs/job-engine.ts";
import type { ClaimedRow, JobPorts } from "../jobs/job-outcome.ts";
import { enqueueRows } from "../jobs/job-rows.ts";
import { jobIs } from "../schema/job-tables.ts";
import { jobs } from "../schema/schema.ts";
import { HANDLERS } from "./job-handlers.ts";

const queue = jobEngine(HANDLERS);

export const { dueIds, executeClaimed } = queue;

type QueuePorts = Readonly<Pick<JobPorts, "db" | "config">>;

function runsJobs({ config }: QueuePorts): boolean {
  return !config.demoMode;
}

function claimed(ports: QueuePorts, id?: number): Promise<ClaimedRow | null> {
  return runsJobs(ports) ? queue.claimDue(ports.db, id) : Promise.resolve(null);
}

export function claimNextDue(ports: QueuePorts): Promise<ClaimedRow | null> {
  return claimed(ports);
}

export async function enqueueDue(ports: JobPorts, now: number, limit: number): Promise<void> {
  await enqueueRows(ports, await dueIds(ports.db, now, limit));
}

export async function runJob(ports: JobPorts, id: number): Promise<void> {
  const job = await claimed(ports, id);

  if (job !== null) {
    await executeClaimed(ports, job);
  }
}

export async function abandonRunning(ports: QueuePorts): Promise<void> {
  if (!runsJobs(ports)) return;

  await ports.db.update(jobs).set({ claimExpires: 0 }).where(jobIs("running"));
}
