import { parseLink } from "../src/core/contract/links.ts";
import type { ClaimedIntakeJob } from "../src/core/jobs/job-outcome.ts";
import type { Instance } from "./instance.ts";

export function fetchJob(instance: Instance, itemId: number, address: string): ClaimedIntakeJob {
  const job = instance.database.count("select coalesce(max(id), 0) as n from jobs") + 1;

  return {
    id: job,
    kind: "fetch",
    itemId,
    address,
    link: { source: parseLink(address).source, originalUrl: address },
    attemptKey: `items/${String(itemId)}/post-${String(job)}-0.md`,
    imagePrefix: `items/${String(itemId)}/img-${String(job)}-0-`,
    state: "running",
    attempts: 0,
    staleRequeues: 0,
    attemptGeneration: null,
    attemptSupplied: null,
    nextAttemptAt: 0,
    claimExpires: null,
    waitReason: null,
    claims: 3,
  };
}
