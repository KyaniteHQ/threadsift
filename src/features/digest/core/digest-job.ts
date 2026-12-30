import { AI_DEADLINE_MS } from "../../../core/contract/ai-contract.ts";
import { INTAKE_JOB_KINDS } from "../../../core/contract/job-contract.ts";
import { keptNotUpdated, markAttemptsSpent } from "../../../core/digest-state/digest-marker.ts";
import { owedDigest } from "../../../core/digest-state/digest-opening.ts";
import type { ClaimedItemJob, JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { defineItemJob } from "../../../core/jobs/job-spec.ts";
import { DIGEST_INPUT, readForPublishing } from "./digest-input.ts";
import { digestKind } from "./digest-kind.ts";
import { emptyInput } from "./digest-prepare.ts";
import { publishedByCaller } from "./digest-publish.ts";
import { storedPostSize } from "./fitted-digest.ts";

async function attemptDigest(ports: JobPorts, job: Readonly<ClaimedItemJob>): Promise<JobOutcome> {
  const { item, supplied, anchors } = await readForPublishing(ports.db, job.itemId);

  if (item === undefined) return { writes: keptNotUpdated(ports.db, job.itemId, "text-empty") };

  if (supplied === null) return digestKind.attempt(ports, job);

  if (!item.hasContent) return emptyInput(ports.db, item);

  return publishedByCaller(ports.db, item, supplied.digest, {
    jobId: job.id,
    post: storedPostSize(item),
    anchors,
  });
}

export const digestHandler = defineItemJob("digest", {
  deadlineMs: AI_DEADLINE_MS,
  blockedBy: INTAKE_JOB_KINDS,
  input: DIGEST_INPUT,
  attempt: attemptDigest,
  exhausted: (db, job) => [markAttemptsSpent(db, job)],
  closing: (db, job, how) => (how.kind === "closed" ? [owedDigest(db, job)] : []),
});
