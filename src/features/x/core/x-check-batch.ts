import { report } from "../../../core/kernel/failure-log.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { loadXApi } from "./x-api-token.ts";
import {
  balanceMicros,
  releasedReservation,
  reservationOf,
  reservedBatch,
} from "./x-check-charge.ts";
import type { Reservation } from "./x-check-charge.ts";
import { endedBatch, cancelledQuietly, uploadedBatch } from "./x-check-end.ts";
import type { Batch } from "./x-check-end.ts";
import { storedPostIds } from "./x-check-ids.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { wireOf } from "./x-check-ports.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { scopeAfter } from "./x-check-slice.ts";
import { checkRow, claimedRun, jobNameOf, recordedRun } from "./x-check-state.ts";
import type { Claim } from "./x-check-state.ts";
import { activeOwnJob, createdJob, openedOf } from "./x-check-wire.ts";
import type { Created } from "./x-check-wire.ts";

type Adopted = Exclude<Created, { readonly kind: "conflict" }>;

async function adoptedJob(
  batch: Readonly<Batch> & { readonly token: string },
  name: string,
): Promise<Adopted> {
  const wire = wireOf(batch.ports, batch.token, batch.lease);
  const listed = await activeOwnJob(wire, name);

  if (listed.kind === "failed") return listed;

  return listed.job === null
    ? { kind: "failed", reason: "job-conflict" }
    : { kind: "created", opened: openedOf(wire, listed.job) };
}

async function openedBatch(
  batch: Readonly<Batch> & { readonly token: string },
  ids: ReadonlyArray<string>,
  name: string,
  reservation: Readonly<Reservation>,
): Promise<void> {
  const { ports, token, fence, lease } = batch;
  const { db } = ports;
  const balance = await balanceMicros(wireOf(ports, token, lease));
  const balanced = { now: Date.now(), balanceMicros: balance ?? undefined };

  if (!(await recordedRun(db, fence, balanced, lease))) return releasedReservation(db, reservation);

  const created = await createdJob(wireOf(ports, token, lease), name);
  const job = created.kind === "conflict" ? await adoptedJob(batch, name) : created;

  if (job.kind !== "created") return endedBatch(batch, { kind: "failed", reason: job.reason });

  const { opened } = job;

  if (!(await recordedRun(db, fence, { now: Date.now(), jobId: opened.job.id }, lease))) {
    await cancelledQuietly(batch, opened.job.id);

    return releasedReservation(db, reservation);
  }

  if (opened.job.status === "created") await uploadedBatch(batch, opened, ids);
}

export async function startedBatch(
  ports: Readonly<CheckPorts>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<void> {
  const { db } = ports;
  const { auth, limits } = await loadXApi(ports);

  if (auth.kind !== "token" || (await restoreHoldsLibrary(db))) return;

  const previous = await checkRow(db, "schedule");
  const scope = scopeAfter(previous, now);
  const jobName = jobNameOf(previous);
  const ids = await storedPostIds(db, scope);
  const claim: Claim = {
    trigger: "schedule",
    jobName,
    run: crypto.randomUUID(),
    now,
    ids: ids.length,
    ...scope,
    cursor: null,
    reservedMicros: 0,
    reservedDay: null,
  };
  const batch = { ports, token: auth.token, fence: claim, lease };

  if (!(await claimedRun(db, claim, lease))) return;

  if (ids.length === 0) return endedBatch(batch, { kind: "done" });

  const reservation = reservationOf(ids.length, now);
  const reserved = await reservedBatch(
    db,
    claim,
    { reservation, limitMicros: limits.checkLimitMicros, now },
    lease,
  );

  if (reserved === "over-limit") return endedBatch(batch, { kind: "failed", reason: "over-limit" });

  if (reserved === "superseded") return;

  report("x-check", { phase: "started", trigger: "schedule", slice: claim.slice, ids: ids.length });
  await openedBatch(batch, ids, jobName, reservation);
}
