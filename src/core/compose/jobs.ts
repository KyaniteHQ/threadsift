import { runningGivenBack } from "../jobs/job-close.ts";
import { claimsAbandoned, jobEngine } from "../jobs/job-engine.ts";
import type { ClaimedRow, JobPorts } from "../jobs/job-outcome.ts";
import { enqueueRows } from "../jobs/job-rows.ts";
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

interface StartedJob {
  readonly id: number;
  readonly finished: Promise<void>;
}

export async function startNextDue(
  ports: QueuePorts,
  runPorts: () => JobPorts,
): Promise<StartedJob | null> {
  const job = await claimNextDue(ports);

  return job === null ? null : { id: job.id, finished: executeClaimed(runPorts(), job) };
}

export async function runJob(ports: JobPorts, id: number): Promise<void> {
  const job = await claimed(ports, id);

  if (job !== null) {
    await executeClaimed(ports, job);
  }
}

export async function abandonRunning(ports: QueuePorts): Promise<void> {
  if (!runsJobs(ports)) return;

  await claimsAbandoned(ports.db);
}

export async function giveBackRunning(
  ports: QueuePorts,
  which: Parameters<typeof runningGivenBack>[1] = "all",
): Promise<void> {
  if (!runsJobs(ports)) return;

  await runningGivenBack(ports.db, which);
}
