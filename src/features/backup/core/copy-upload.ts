import { eq, sql } from "drizzle-orm";

import { COPY_PART_BYTES } from "../../../core/contract/daily-copy-contract.ts";
import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { incompleteFilesOf, tallyOf } from "../../../core/contract/export-contract.ts";
import type { CopyUpload } from "../../../core/contract/export-contract.ts";
import { fitsRestore } from "../../../core/contract/restore-contract.ts";
import { MINUTE_MS } from "../../../core/contract/time-units.ts";
import { copyStored, copyUploading, endedExport } from "../../../core/export-runs/export-state.ts";
import type { ClaimOf, JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { isLastAttempt } from "../../../core/jobs/job-retry.ts";
import { openingRunJob, timesGivenUp } from "../../../core/jobs/job-rows.ts";
import { logFailure, report } from "../../../core/kernel/failure-log.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import {
  CopyRefused,
  UPLOAD_DEADLINE_MS,
  partStored,
  partsJoined,
  requireLength,
  storeObject,
  storedLength,
  uploadAborted,
  uploadOpened,
} from "./copy-bucket.ts";
import type { SizedUpload } from "./copy-bucket.ts";
import { DATABASE_IS_OF_THIS_BUILD } from "./daily-copy-rules.ts";
import type { CopyRun } from "./daily-copy-rules.ts";
import { zipStream } from "./export-download.ts";
import { rangesOf, storedZip } from "./export-zip.ts";
import type { StoredRange, StoredZip } from "./export-zip.ts";

const SEND_PARTS_FOR_MS = 2 * MINUTE_MS;

const PARTS_A_JOB = 40;

interface Copy {
  readonly ports: JobPorts;
  readonly bucket: CopyBucket;
  readonly run: Readonly<CopyRun>;
  readonly zip: StoredZip;
}

type PartsUpload = Extract<CopyUpload, { kind: "parts" }>;

function thisRun({ id, updatedAt }: Readonly<CopyRun>) {
  return sql`${exportRuns.id} = ${id} and ${exportRuns.updatedAt} = ${updatedAt}`;
}

function whileCurrent({ ports: { db }, run }: Copy, write: ReturnType<typeof copyStored>) {
  return {
    writes: [write],
    precondition: {
      holds: sql`exists (select 1 from ${exportRuns} where ${thisRun(run)} and ${exportRuns.state} = 'ready' and ${exportRuns.copyState} = 'open') and ${DATABASE_IS_OF_THIS_BUILD}`,
      rebuild: () => Promise.resolve({ writes: [endedExport(db, thisRun(run), "replaced")] }),
    },
  };
}

function good(copy: Copy): JobOutcome {
  return whileCurrent(copy, copyStored(copy.ports.db, thisRun(copy.run)));
}

function goesOn(copy: Copy, upload: CopyUpload): JobOutcome {
  const { ports, run } = copy;

  return {
    ...whileCurrent(copy, copyUploading(ports.db, thisRun(run), upload)),
    continuation: [openingRunJob(ports.db, "export", eq(exportRuns.id, run.id))],
  };
}

async function sending<Answer>(
  { ports: { files, sizedBody } }: Copy,
  ranges: ReadonlyArray<StoredRange>,
  size: number,
  send: (upload: SizedUpload) => Promise<Answer>,
): Promise<Answer> {
  const sent = new AbortController();

  try {
    return await send({
      size,
      body: () => sizedBody(zipStream(files, ranges, sent.signal), size),
    });
  } finally {
    sent.abort();
  }
}

async function opened({ ports: { network }, bucket, run }: Copy): Promise<PartsUpload> {
  const trial = await uploadOpened(network, bucket, run.copyUrl);

  await uploadAborted(network, bucket, trial, { mayBeMissing: false });

  const { id } = await uploadOpened(network, bucket, run.copyUrl);

  return { kind: "parts", id, etags: [] };
}

async function partsSent(
  copy: Copy,
  objects: NonNullable<StoredZip["objects"]>,
  { id, etags }: PartsUpload,
): Promise<PartsUpload> {
  const { ports, bucket, run, zip } = copy;
  const began = performance.now();
  const signal = AbortSignal.timeout(UPLOAD_DEADLINE_MS);
  const sent: Array<string> = [];

  const sendOn = async (): Promise<void> => {
    const at = etags.length + sent.length;
    const offset = at * COPY_PART_BYTES;
    const late = performance.now() - began >= SEND_PARTS_FOR_MS;

    if (offset >= zip.size || sent.length === PARTS_A_JOB || (late && sent.length > 0)) return;

    const length = Math.min(COPY_PART_BYTES, zip.size - offset);
    const etag = await sending(copy, rangesOf(objects, { offset, length }), length, (upload) =>
      partStored(
        ports.network,
        bucket,
        { url: run.copyUrl, id },
        { ...upload, part: at + 1, signal },
      ),
    );

    sent.push(etag);
    await sendOn();
  };

  try {
    await sendOn();
  } catch (error) {
    if (sent.length === 0) throw error;

    logFailure("daily-copy-part-failed", { exportId: run.id }, error);
  }

  report("daily-copy-parts", {
    exportId: run.id,
    parts: etags.length + sent.length,
    of: partCount(zip),
    ms: Math.round(performance.now() - began),
  });

  return { kind: "parts", id, etags: [...etags, ...sent] };
}

function partCount({ size }: StoredZip): number {
  return Math.ceil(size / COPY_PART_BYTES);
}

async function nextOfParts(
  copy: Copy,
  objects: NonNullable<StoredZip["objects"]>,
  upload: PartsUpload | undefined,
): Promise<JobOutcome> {
  const { ports, bucket, run, zip } = copy;

  if (upload === undefined) return goesOn(copy, await opened(copy));

  if (upload.etags.length < partCount(zip)) {
    return goesOn(copy, await partsSent(copy, objects, upload));
  }

  await partsJoined(ports.network, bucket, { url: run.copyUrl, id: upload.id }, upload.etags);
  await requireLength(ports.network, bucket, run.copyUrl, zip.size);

  return good(copy);
}

async function endsParts(
  { ports: { db }, zip }: Copy,
  job: ClaimOf<"export">,
  upload: PartsUpload | undefined,
): Promise<boolean> {
  const stored = upload?.etags.length ?? 0;

  if (job.attempts > 0 && (stored === 0 || stored === partCount(zip))) return true;

  return isLastAttempt(job.attempts) && (await timesGivenUp(db, job)) > 0;
}

async function nextStep(
  copy: Copy,
  job: ClaimOf<"export">,
  upload: CopyUpload | undefined,
): Promise<JobOutcome> {
  const {
    ports: { network },
    bucket,
    run,
    zip: { ranges, size, objects },
  } = copy;

  if (upload?.kind === "whole" || objects === null || size <= COPY_PART_BYTES) {
    await sending(copy, ranges, size, (whole) => storeObject(network, bucket, run.copyUrl, whole));

    return good(copy);
  }

  if ((await storedLength(network, bucket, run.copyUrl)) === String(size)) return good(copy);

  try {
    return await nextOfParts(copy, objects, upload);
  } catch (error) {
    if (await endsParts(copy, job, upload)) {
      logFailure("daily-copy-parts-given-up", { exportId: run.id }, error);

      return goesOn(copy, { kind: "whole", id: upload?.id ?? null });
    }

    throw error instanceof CopyRefused ? new Error(error.message, { cause: error }) : error;
  }
}

export async function uploadCopy(
  ports: JobPorts,
  bucket: CopyBucket,
  { run, job }: Readonly<{ run: Readonly<CopyRun>; job: ClaimOf<"export"> }>,
): Promise<JobOutcome> {
  const { db, config } = ports;
  const zip = storedZip(run);
  const { entries, dirBytes: directoryBytes } = run;
  const { refused, stored, upload } = tallyOf(run);

  if (
    zip === null ||
    refused.count > 0 ||
    incompleteFilesOf(stored) > 0 ||
    !fitsRestore({ bytes: zip.size, entries, directoryBytes }, config.restoreEntryLimit)
  ) {
    return { writes: [endedExport(db, thisRun(run), "copy-not-restorable")] };
  }

  try {
    return await nextStep({ ports, bucket, run, zip }, job, upload);
  } catch (error) {
    if (!(error instanceof CopyRefused)) throw error;

    return { writes: [endedExport(db, thisRun(run), "copy-refused")] };
  }
}
