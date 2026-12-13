import { HOUR_MS } from "../../../core/contract/time-units.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { ownPathOf } from "../../../core/contract/x-compliance-contract.ts";
import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import { loadXApi } from "./x-api-token.ts";
import { plannedResults, refreshedEdits, withdrawnPlan } from "./x-check-apply.ts";
import type { Budget } from "./x-check-budget.ts";
import { endedBatch, failedBatchJob, uploadedBatch } from "./x-check-end.ts";
import type { Batch } from "./x-check-end.ts";
import { storedPostIds } from "./x-check-ids.ts";
import { wireOf } from "./x-check-ports.ts";
import { ledgerOf, ownedRun, progressedRun, recordedRun } from "./x-check-state.ts";
import type { CheckRow } from "./x-check-state.ts";
import { downloadedResults, readJob } from "./x-check-wire.ts";
import type { Opened } from "./x-check-wire.ts";
import type { Revision } from "./x-reply-withdraw.ts";

const JOB_DEADLINE_MS = 40 * HOUR_MS;

const MAX_DOWNLOAD_ATTEMPTS = 6;

const TRANSIENT = new Set<XCheckFailure>(["api-unreachable", "api-rate-limited"]);

type Bounded = Batch & { readonly budget: Budget; readonly row: CheckRow };

const STEP_QUERIES = 5;

const COMPLETION_WRITE = 1;

const SMALLEST_STEP = 12;

type Stepping = Bounded & { readonly token: string };

function passed(at: string | undefined, now: number): boolean {
  const ms = at === undefined ? Number.NaN : Date.parse(at);

  return ms < now;
}

function completed(row: Readonly<CheckRow>): boolean {
  return (
    (row.completedJob !== null && row.completedJob === row.jobId) ||
    row.looked > 0 ||
    row.cursor !== null
  );
}

async function retriedDownload(batch: Readonly<Stepping>, reason: XCheckFailure): Promise<void> {
  const { attempts } = batch.row;

  if (!TRANSIENT.has(reason) || attempts + 1 >= MAX_DOWNLOAD_ATTEMPTS) {
    return endedBatch(batch, { kind: "failed", reason });
  }

  await recordedRun(batch.ports.db, batch.fence, { attempts: attempts + 1 });
}

async function refreshedFirst(
  batch: Readonly<Bounded>,
  edited: ReadonlyArray<Revision>,
  now: number,
): Promise<boolean> {
  const { ports, fence, budget, row } = batch;
  const after = row.cursor === null ? 0 : Number(row.cursor);

  if (!budget.spend(1)) return false;

  const refreshed = await refreshedEdits(
    ports,
    ledgerOf(ports.db, fence),
    edited.filter(({ itemId }) => itemId > after),
    now,
    budget,
  );

  return (
    refreshed.kind === "stepped" &&
    refreshed.rest === 0 &&
    progressedRun(ports.db, fence, { looked: row.ids, cursor: null })
  );
}

export async function appliedDownload(
  batch: Readonly<Bounded>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
): Promise<void> {
  const { ports, fence, budget, row } = batch;
  const plan = await plannedResults(ports.db, results, budget);

  if (plan === null) return;

  if (row.looked === 0 && !(await refreshedFirst(batch, plan.edited, now))) return;

  const stepped = await withdrawnPlan(ports, ledgerOf(ports.db, fence), plan, now, budget, 0);

  if (stepped.kind === "stepped" && stepped.rest === 0) await endedBatch(batch, { kind: "done" });
}

async function downloadedBatch(
  batch: Readonly<Stepping>,
  opened: Readonly<Opened>,
  now: number,
): Promise<void> {
  const { ports, token } = batch;

  if (batch.budget.queries() < SMALLEST_STEP) return;

  const path = ownPathOf(opened.job.download_url, ports.config.xApiOrigin);

  if (passed(opened.job.download_expires_at, now)) {
    return endedBatch(batch, { kind: "failed", reason: "download-expired" });
  }

  if (path === null) return endedBatch(batch, { kind: "failed", reason: "download-failed" });

  const downloaded = await downloadedResults(wireOf(ports, token), path);

  if (downloaded.kind === "expired") {
    return endedBatch(batch, { kind: "failed", reason: "download-expired" });
  }

  if (downloaded.kind === "unreadable") {
    return endedBatch(batch, { kind: "failed", reason: "result-unreadable" });
  }

  if (downloaded.kind === "failed") return retriedDownload(batch, downloaded.reason);

  await appliedDownload(batch, downloaded.results, now);
}

async function completedJob(
  batch: Readonly<Stepping>,
  opened: Readonly<Opened>,
  now: number,
): Promise<void> {
  const { ports, fence, budget, row } = batch;

  if (!completed(row)) {
    if (!budget.spend(COMPLETION_WRITE)) return;

    if (!(await recordedRun(ports.db, fence, { completedJob: opened.job.id }))) return;
  }

  await downloadedBatch(batch, opened, now);
}

async function uploadedAgain(
  batch: Readonly<Stepping>,
  opened: Readonly<Opened>,
  now: number,
): Promise<void> {
  const { row } = batch;

  if (passed(opened.job.upload_expires_at, now)) {
    return failedBatchJob(batch, opened.job.id, "upload-expired");
  }

  const ids = await storedPostIds(batch.ports.db, { slice: row.slice, bound: row.bound });

  await uploadedBatch(batch, opened, ids.slice(0, row.ids));
}

async function steppedJob(
  batch: Readonly<Stepping>,
  opened: Readonly<Opened>,
  now: number,
  late: boolean,
): Promise<void> {
  const { status } = opened.job;

  if (status === "complete") return completedJob(batch, opened, now);

  if (status !== "created" && status !== "in_progress") {
    return endedBatch(batch, { kind: "failed", reason: "job-failed" });
  }

  if (late) return failedBatchJob(batch, opened.job.id, "timed-out");

  if (status === "created") await uploadedAgain(batch, opened, now);
}

function unanswered(batch: Readonly<Bounded>, jobId: string, late: boolean): Promise<void> {
  return late ? failedBatchJob(batch, jobId, "timed-out") : Promise.resolve();
}

export async function steppedBatch(
  ports: Batch["ports"],
  read: Readonly<CheckRow>,
  now: number,
  budget: Budget,
): Promise<void> {
  if (read.jobId === null || !budget.spend(STEP_QUERIES)) return;

  const { auth } = await loadXApi(ports);
  const owned = await ownedRun(ports.db, read, now);

  if (owned === null || owned.row.jobId === null) return;

  const { jobId, startedAt } = owned.row;
  const token = auth.kind === "token" ? auth.token : null;
  const batch = { ports, token, budget, ...owned };
  const late = now - startedAt > JOB_DEADLINE_MS && !completed(owned.row);

  if (token === null) return unanswered(batch, jobId, late);

  const job = await readJob(wireOf(ports, token), jobId);

  if (job.kind === "gone") return endedBatch(batch, { kind: "failed", reason: "job-failed" });

  if (job.kind === "failed") {
    return TRANSIENT.has(job.reason) ? unanswered(batch, jobId, late) : endedBatch(batch, job);
  }

  await steppedJob({ ...batch, token }, job.opened, now, late);
}
