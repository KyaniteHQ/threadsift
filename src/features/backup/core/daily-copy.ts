import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { COPY_EVERY_MS, COPY_RETRY_MS } from "../../../core/contract/daily-copy-contract.ts";
import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { randomSecret } from "../../../core/contract/encoding.ts";
import { HOUR_MS } from "../../../core/contract/time-units.ts";
import {
  DAILY_COPY,
  EXPORT_ENDED,
  NEWEST_EXPORT,
  UPLOAD_ID,
  copiesReplaced,
  copyRemoved,
  openedCopy,
  uploadForgotten,
} from "../../../core/export-runs/export-state.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import { claimingRun } from "../../../core/jobs/scheduled-run.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken, guardHolds } from "../../../core/kernel/guards.ts";
import { longAgo } from "../../../core/kernel/sql-expressions.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { deleteObject, uploadAborted } from "./copy-bucket.ts";
import { checkNewestCopy } from "./daily-copy-check.ts";
import {
  COPY_HOLDS_SOMETHING,
  DATABASE_IS_OF_THIS_BUILD,
  currentLayout,
  inBucket,
  isReplaced,
} from "./daily-copy-rules.ts";
import { exportRootName } from "./export-format.ts";
import { openingExportJob } from "./export-job.ts";
import { EMPTY_LIBRARY } from "./restore-state.ts";

const DELETION_TASK = "daily-copy-deletion";

const DELETIONS_TOGETHER = 10;

const NAME_BYTES = 12;

async function abortLeftUploads(
  { db, network }: JobPorts,
  bucket: CopyBucket,
  { left, now }: Readonly<{ left: SQL; now: number }>,
): Promise<void> {
  const uploads = await db
    .select({ id: exportRuns.id, url: exportRuns.copyUrl, uploadId: UPLOAD_ID })
    .from(exportRuns)
    .where(left)
    .orderBy(sql`random()`)
    .limit(DELETIONS_TOGETHER);

  await Promise.all(
    uploads.map(({ id, url, uploadId }) =>
      bestEffort({ event: "daily-copy-upload-not-aborted", fields: { exportId: id } }, async () => {
        if (url === null || uploadId === null) return;

        await uploadAborted(network, bucket, { url, id: uploadId }, { mayBeMissing: true });
        await uploadForgotten(db, { id, uploadId }, now);
      }),
    ),
  );
}

async function deleteOwedCopies(ports: JobPorts, bucket: CopyBucket, now: number): Promise<void> {
  const { db, network } = ports;
  const { copyState } = exportRuns;
  const replaced = isReplaced(bucket, now);
  const owed = sql`${inBucket(bucket)} and ((${copyState} = 'removing' and ${replaced}) or (${copyState} = 'open' and ${EXPORT_ENDED}))`;
  const left = sql`${inBucket(bucket)} and ${EXPORT_ENDED} and ${UPLOAD_ID} is not null`;
  const [, claimed] = await db.batch([
    evenIfOvertaken(copiesReplaced(db, replaced, now)),
    claimingRun(
      db,
      DELETION_TASK,
      now,
      HOUR_MS,
      sql`exists (select 1 from ${exportRuns} where (${owed}) or (${left}))`,
    ),
  ]);

  if (claimed.length === 0) return;

  await bestEffort({ event: "daily-copy-uploads-not-read", fields: {} }, () =>
    abortLeftUploads(ports, bucket, { left, now }),
  );

  const copies = await db
    .select({ id: exportRuns.id, url: exportRuns.copyUrl })
    .from(exportRuns)
    .where(owed)
    .orderBy(sql`${copyState} = 'open'`, sql`random()`)
    .limit(DELETIONS_TOGETHER);

  await Promise.all(
    copies.map(({ id, url }) =>
      bestEffort({ event: "daily-copy-not-deleted", fields: { exportId: id } }, async () => {
        if (url !== null) await deleteObject(network, bucket, url);

        await copyRemoved(db, id, now);
      }),
    ),
  );
}

function dueCondition(bucket: CopyBucket, layout: string, now: number): SQL {
  const good = sql`${exportRuns.copyState} = 'good' and ${COPY_HOLDS_SOMETHING} and not ${longAgo(exportRuns.createdAt, COPY_EVERY_MS, now)}`;
  const failed = sql`${exportRuns.failure} <> 'replaced' and not ${longAgo(exportRuns.finishedAt, COPY_RETRY_MS, now)}`;

  return sql`${DATABASE_IS_OF_THIS_BUILD}
    and not (${EMPTY_LIBRARY})
    and not exists (select 1 from ${exportRuns} where ${DAILY_COPY} and not (${EXPORT_ENDED}))
    and not exists (select 1 from ${exportRuns} where ${inBucket(bucket)} and ${exportRuns.copyLayout} = ${layout} and ((${good}) or (${failed})))`;
}

async function startDueCopy(ports: JobPorts, bucket: CopyBucket, now: number): Promise<void> {
  const { db } = ports;
  const layout = currentLayout(ports);
  const due = dueCondition(bucket, layout, now);

  if (!(await guardHolds(db, due))) return;

  const url = `${bucket.place}${exportRootName(now)}-${randomSecret(NAME_BYTES)}.zip`;
  const started = await whileOpen(() =>
    heldBatch(
      db,
      [openedCopy(db, now, { url, layout }), openingExportJob(db, NEWEST_EXPORT)] as const,
      due,
    ),
  );

  if (isClosed(started) || started === null) return;

  await enqueueRows(ports, started[1]);
}

export async function runDailyCopy(ports: JobPorts, now: number): Promise<void> {
  const { dailyCopy } = ports.config;

  if (dailyCopy.kind === "none") return;

  await bestEffort({ event: "daily-copy-deletion-failed", fields: {} }, () =>
    deleteOwedCopies(ports, dailyCopy, now),
  );
  await bestEffort({ event: "daily-copy-check-failed", fields: {} }, () =>
    checkNewestCopy(ports, dailyCopy, now),
  );
  await startDueCopy(ports, dailyCopy, now);
}
