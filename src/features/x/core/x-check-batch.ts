import { postsPaidBy } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { loadXApi } from "./x-api-token.ts";
import { balanceMicros, reservationOf, reservedBatch } from "./x-check-charge.ts";
import { cancelledQuietly, endedBatch, failedBatch, uploadedBatch } from "./x-check-end.ts";
import type { OpenBatch, Part } from "./x-check-end.ts";
import { EVERY_ID, storedPostCount, storedPostIds } from "./x-check-ids.ts";
import { sameLibraryOpen } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { wireOf } from "./x-check-ports.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { scopeAfter, waitsForRoom } from "./x-check-slice.ts";
import { checkRoomOn } from "./x-check-spend.ts";
import { claimedRun, jobNameOf, recordedRun } from "./x-check-state.ts";
import type { CheckRow, Claim } from "./x-check-state.ts";
import { activeOwnJob, createdJob, openedOf } from "./x-check-wire.ts";
import type { Created } from "./x-check-wire.ts";

type Adopted = Exclude<Created, { readonly kind: "conflict" }>;

async function adoptedJob(batch: Readonly<OpenBatch>, name: string): Promise<Adopted> {
  const wire = wireOf(batch.ports, batch.token, batch.lease);
  const listed = await activeOwnJob(wire, name);

  if (listed.kind === "failed") return listed;

  return listed.job === null
    ? { kind: "failed", reason: "job-conflict" }
    : { kind: "created", opened: openedOf(wire, listed.job) };
}

async function openedBatch(
  batch: Readonly<OpenBatch>,
  part: Readonly<Part>,
  name: string,
): Promise<void> {
  const { ports, token, fence, lease } = batch;
  const { db } = ports;
  const balance = await balanceMicros(wireOf(ports, token, lease));
  const balanced = { now: Date.now(), balanceMicros: balance ?? undefined };

  if (!(await recordedRun(db, fence, balanced, lease))) return;

  const created = await createdJob(wireOf(ports, token, lease), name);
  const job = created.kind === "conflict" ? await adoptedJob(batch, name) : created;

  if (job.kind !== "created") return failedBatch(batch, job.reason);

  const { opened } = job;

  if (!(await recordedRun(db, fence, { now: Date.now(), jobId: opened.job.id }, lease))) {
    await cancelledQuietly(batch, opened.job.id);

    return;
  }

  if (opened.job.status !== "created") return;

  return uploadedBatch(batch, opened, part);
}

interface Before {
  readonly row: Readonly<CheckRow> | undefined;
  readonly next: string | null;
}

async function partAfter(db: Database, { row, next }: Readonly<Before>, now: number) {
  const scope = scopeAfter(row, next, now);
  const ids = await storedPostIds(db, scope);
  const isNewerHalf = row?.state === "done" && next === null;

  return ids.length > 0 || scope.slice !== "recent" || isNewerHalf
    ? { scope, ids }
    : { scope: EVERY_ID, ids: await storedPostIds(db) };
}

function sizeOf(db: Database, ids: number, roomMicros: number): Promise<number> {
  const paid = postsPaidBy(roomMicros);

  return ids > 0 && paid === 0 ? storedPostCount(db) : Promise.resolve(Math.min(ids, paid));
}

export async function startedBatch(
  ports: Readonly<CheckPorts>,
  before: Readonly<Before>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<void> {
  const { db } = ports;
  const { auth, limits } = await loadXApi(ports);

  if (auth.kind !== "token" || !(await sameLibraryOpen(db, lease))) return;

  const { row: previous } = before;
  const limitMicros = limits.checkLimitMicros;
  const roomMicros = await checkRoomOn(db, utcDayOf(now), limitMicros);

  if (waitsForRoom(previous, limitMicros, roomMicros)) return;

  const { scope, ids } = await partAfter(db, before, now);
  const jobName = jobNameOf(previous);
  const size = await sizeOf(db, ids.length, roomMicros);
  const claim = {
    trigger: "schedule",
    jobName,
    run: crypto.randomUUID(),
    now,
    ids: size,
    ...scope,
    cursor: null,
    reservedMicros: 0,
    reservedDay: null,
  } satisfies Claim;
  const batch = { ports, token: auth.token, fence: claim, lease };

  if ((await claimedRun(db, claim, lease)) !== "claimed") return;

  if (size === 0) return endedBatch(batch, { kind: "done" });

  const reservation = reservationOf(size, now);
  const reserved = await reservedBatch(db, claim, { reservation, limitMicros, now }, lease);

  if (reserved === "over-limit") return failedBatch(batch, "over-limit");

  if (reserved === "superseded") return;

  report("x-check", { phase: "started", trigger: "schedule", slice: claim.slice, ids: size });
  return openedBatch(batch, { ids, size }, jobName);
}
