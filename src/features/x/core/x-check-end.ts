import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { readOrAssume, report } from "../../../core/kernel/failure-log.ts";
import { settledReservation } from "./x-check-charge.ts";
import { wireOf } from "./x-check-ports.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { endedRun, notedNext } from "./x-check-state.ts";
import type { CheckRow, Holding, Outcome } from "./x-check-state.ts";
import { cancelledJob, uploadedIds } from "./x-check-wire.ts";
import type { Opened } from "./x-check-wire.ts";

export interface Batch extends Holding {
  readonly ports: Readonly<CheckPorts>;
  readonly token: string | null;
}

export type OpenBatch = Batch & { readonly token: string };

export function cancelledQuietly(batch: Readonly<Batch>, jobId: string): Promise<boolean> {
  const { ports, token, lease } = batch;

  if (token === null) return Promise.resolve(false);

  return readOrAssume(false, { event: "x-check-job-not-cancelled", fields: {} }, async () => {
    const refused = await cancelledJob(wireOf(ports, token, lease), jobId);

    if (refused !== null) report("x-check", { phase: "cancel", reason: refused.reason });

    return refused === null;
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
  const { ports, token, fence, lease } = batch;
  const ended = await endedRun(ports.db, fence, Date.now(), outcome, lease);

  if (ended === null) return;

  reportedEnd(ended);
  await settledReservation(ports.db, ended, token === null ? null : wireOf(ports, token, lease));
}

export function failedBatch(batch: Readonly<Batch>, reason: XCheckFailure): Promise<void> {
  return endedBatch(batch, { kind: "failed", reason });
}

export async function failedBatchJob(
  batch: Readonly<Batch>,
  jobId: string,
  reason: XCheckFailure,
): Promise<void> {
  const jobMayRun = !(await cancelledQuietly(batch, jobId));

  await endedBatch(batch, { kind: "failed", reason, jobMayRun });
}

export interface Part {
  readonly ids: ReadonlyArray<string>;
  readonly size: number;
}

export async function uploadedBatch(
  batch: Readonly<Batch>,
  opened: Readonly<Opened>,
  { ids, size }: Readonly<Part>,
): Promise<void> {
  const { ports, token, lease } = batch;

  if (token === null) return;

  if (opened.uploadPath === null) return failedBatchJob(batch, opened.job.id, "upload-refused");

  if (!(await notedNext(ports.db, batch, opened.job.id, ids[size] ?? null, Date.now()))) return;

  const sent = ids.slice(0, size);
  const refused = await uploadedIds(wireOf(ports, token, lease), opened.uploadPath, sent);

  if (refused === null) return;

  return failedBatchJob(
    batch,
    opened.job.id,
    refused.kind === "expired" ? "upload-expired" : refused.reason,
  );
}
