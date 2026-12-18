import { parsePendingDigest } from "../../../core/contract/digest-schema.ts";
import type { ClaimedItemJob, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import type { AnchorSnapshot } from "../../item/core/highlight-publish.ts";
import type { DigestInput } from "./digest-input.ts";
import { emptyInput } from "./digest-prepare.ts";
import { publishedByCaller } from "./digest-publish.ts";

export function attemptCaller(
  ports: JobPorts,
  job: Readonly<ClaimedItemJob>,
  item: Readonly<DigestInput>,
  {
    pendingDigest,
    anchors,
  }: Readonly<{ pendingDigest: string; anchors: Readonly<AnchorSnapshot> }>,
): JobOutcome | Promise<JobOutcome> {
  if (!item.hasContent) return emptyInput(ports.db, item, "text-empty");

  return publishedByCaller(ports.db, item, parsePendingDigest(pendingDigest), {
    jobId: job.id,
    anchors,
  });
}
