import { HOUR_MS } from "../../../core/contract/time-units.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { ownPathOf } from "../../../core/contract/x-compliance-contract.ts";
import { loadXApi } from "./x-api-token.ts";
import { appliedResults } from "./x-check-apply.ts";
import { endedBatch, failedBatchJob, uploadedBatch } from "./x-check-end.ts";
import type { Batch } from "./x-check-end.ts";
import { storedPostIds } from "./x-check-ids.ts";
import { sameLibraryOpen } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { wireOf } from "./x-check-ports.ts";
import { TAKEOVER_BUDGET_MS, fenceOf, recordedRun, stampedDownload } from "./x-check-state.ts";
import type { CheckRow } from "./x-check-state.ts";
import { downloadedResults, readJob } from "./x-check-wire.ts";
import type { Opened } from "./x-check-wire.ts";

const JOB_DEADLINE_MS = 40 * HOUR_MS;

const MAX_DOWNLOAD_ATTEMPTS = 6;

const TRANSIENT = new Set<XCheckFailure>(["api-unreachable", "api-rate-limited"]);

type Stepping = Batch & { readonly token: string };

function passed(at: string | undefined, now: number): boolean {
  const ms = at === undefined ? Number.NaN : Date.parse(at);

  return ms < now;
}

async function retriedDownload(
  batch: Readonly<Stepping>,
  row: Readonly<CheckRow>,
  reason: XCheckFailure,
): Promise<void> {
  if (TRANSIENT.has(reason) && row.attempts + 1 < MAX_DOWNLOAD_ATTEMPTS) {
    await recordedRun(
      batch.ports.db,
      batch.fence,
      { now: Date.now(), attempts: row.attempts + 1 },
      batch.lease,
    );

    return;
  }

  return endedBatch(batch, { kind: "failed", reason });
}

async function downloadedBatch(
  batch: Readonly<Stepping>,
  row: Readonly<CheckRow>,
  opened: Readonly<Opened>,
  now: number,
): Promise<void> {
  const { ports, token } = batch;
  const path = ownPathOf(opened.job.download_url, ports.config.xApiOrigin);

  if (passed(opened.job.download_expires_at, now)) {
    return endedBatch(batch, { kind: "failed", reason: "download-expired" });
  }

  if (path === null) return endedBatch(batch, { kind: "failed", reason: "download-failed" });

  const downloaded = await downloadedResults(wireOf(ports, token, batch.lease), path);

  if (downloaded.kind === "expired") {
    return endedBatch(batch, { kind: "failed", reason: "download-expired" });
  }

  if (downloaded.kind === "unreadable") {
    return endedBatch(batch, { kind: "failed", reason: "result-unreadable" });
  }

  if (downloaded.kind === "failed") return retriedDownload(batch, row, downloaded.reason);

  const downloadedAt = await stampedDownload(ports.db, batch.fence, Date.now(), batch.lease);

  if (downloadedAt === null) return;

  const applied = await appliedResults(
    ports,
    downloaded.results,
    now,
    { ...batch, deadline: Math.min(row.startedAt + JOB_DEADLINE_MS, now + TAKEOVER_BUDGET_MS) },
    downloadedAt,
  );

  if (applied.kind === "held") return;

  return endedBatch(batch, {
    kind: "done",
    counts: { looked: row.ids },
  });
}

async function uploadedAgain(
  batch: Readonly<Stepping>,
  row: Readonly<CheckRow>,
  opened: Readonly<Opened>,
  now: number,
): Promise<void> {
  if (passed(opened.job.upload_expires_at, now)) {
    return failedBatchJob(batch, opened.job.id, "upload-expired");
  }

  if (!(await sameLibraryOpen(batch.ports.db, batch.lease))) return;

  const ids = await storedPostIds(batch.ports.db, { slice: row.slice, bound: row.bound });

  return uploadedBatch(batch, opened, ids.slice(0, row.ids));
}

async function steppedJob(
  batch: Readonly<Stepping>,
  row: Readonly<CheckRow>,
  opened: Readonly<Opened>,
  now: number,
): Promise<void> {
  const { status } = opened.job;

  if (status === "created") {
    await uploadedAgain(batch, row, opened, now);
  } else if (status === "complete") {
    await downloadedBatch(batch, row, opened, now);
  } else if (status !== "in_progress") {
    await endedBatch(batch, { kind: "failed", reason: "job-failed" });
  }
}

export async function steppedBatch(
  ports: Batch["ports"],
  row: Readonly<CheckRow>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<void> {
  const { auth } = await loadXApi(ports);
  const { jobId } = row;
  const token = auth.kind === "token" ? auth.token : null;
  const batch = { ports, token, fence: fenceOf(row), lease };

  if (jobId === null) return;

  if (now - row.startedAt > JOB_DEADLINE_MS) return failedBatchJob(batch, jobId, "timed-out");

  if (token === null) return;

  const read = await readJob(wireOf(ports, token, lease), jobId);

  if (read.kind === "gone") return endedBatch(batch, { kind: "failed", reason: "job-failed" });

  if (read.kind === "failed") {
    return TRANSIENT.has(read.reason) ? undefined : endedBatch(batch, read);
  }

  return steppedJob({ ...batch, token }, row, read.opened, now);
}
