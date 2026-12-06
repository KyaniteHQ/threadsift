import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { bestEffort, report } from "../../../core/kernel/failure-log.ts";
import { settledReservation } from "./x-check-charge.ts";
import { type CheckPorts, wireOf } from "./x-check-ports.ts";
import { type CheckRow, type Fence, type Outcome, endedRun } from "./x-check-state.ts";
import { type Opened, cancelledJob, uploadedIds } from "./x-check-wire.ts";

export interface Batch {
  readonly ports: Readonly<CheckPorts>;
  readonly token: string | null;
  readonly fence: Fence;
}

export async function cancelledQuietly(batch: Readonly<Batch>, jobId: string): Promise<void> {
  const { ports, token } = batch;

  if (token === null) return;

  await bestEffort({ event: "x-check-job-not-cancelled", fields: {} }, async () => {
    const refused = await cancelledJob(wireOf(ports, token), jobId);

    if (refused !== null) report("x-check", { phase: "cancel", reason: refused.reason });
  });
}

export function reportedEnd(ended: Readonly<CheckRow>): void {
  report("x-check", {
    phase: "ended",
    trigger: ended.trigger,
    slice: ended.slice,
    ids: ended.ids,
    looked: ended.looked,
    removed: ended.removed,
    refreshed: ended.refreshed,
    reason: ended.reason,
  });
}

export async function endedBatch(
  batch: Readonly<Batch>,
  outcome: Readonly<Outcome>,
): Promise<void> {
  const { ports, token, fence } = batch;
  const ended = await endedRun(ports.db, fence, Date.now(), outcome);

  if (ended === null) return;

  await settledReservation(ports.db, ended, token === null ? null : wireOf(ports, token));
  reportedEnd(ended);
}

export async function failedBatchJob(
  batch: Readonly<Batch>,
  jobId: string,
  reason: XCheckFailure,
): Promise<void> {
  await cancelledQuietly(batch, jobId);
  await endedBatch(batch, { kind: "failed", reason });
}

export async function uploadedBatch(
  batch: Readonly<Batch>,
  opened: Readonly<Opened>,
  ids: readonly string[],
): Promise<void> {
  const { ports, token } = batch;

  if (token === null) return;

  if (opened.uploadPath === null) return failedBatchJob(batch, opened.job.id, "upload-refused");

  const refused = await uploadedIds(wireOf(ports, token), opened.uploadPath, ids);

  if (refused === null) return;

  await failedBatchJob(
    batch,
    opened.job.id,
    refused.kind === "expired" ? "upload-expired" : refused.reason,
  );
}
