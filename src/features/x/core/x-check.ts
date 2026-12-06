import { DAY_MS, HOUR_MS } from "../../../core/contract/time-units.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { bestEffort, report } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { loadXApi } from "./x-api-token.ts";
import { appliedResults } from "./x-check-apply.ts";
import { storedPostIds } from "./x-check-ids.ts";
import { lookedUpFrom } from "./x-check-lookup.ts";
import { type Trigger, checkRow, endedRow, startedRow } from "./x-check-state.ts";
import {
  type Wire,
  cancelledJob,
  createdJob,
  downloadedResults,
  readJob,
  uploadedIds,
} from "./x-check-wire.ts";

export { checkView } from "./x-check-state.ts";

export type CheckPorts = Pick<Ports, "db" | "secrets" | "config" | "files" | "jobs">;

const JOB_DEADLINE_MS = 40 * HOUR_MS;

const RETRY_AFTER_FAILURE_MS = HOUR_MS;

const SEND_DEADLINE_MS = 60_000;

const TRANSIENT = new Set<XCheckFailure>(["api-unreachable", "api-rate-limited"]);

function wireOf(ports: Readonly<CheckPorts>, token: string): Wire {
  return {
    origin: ports.config.xApiOrigin,
    token,
    signal: AbortSignal.timeout(SEND_DEADLINE_MS),
  };
}

async function failedStart(
  ports: Readonly<CheckPorts>,
  run: Readonly<{ trigger: Trigger; now: number; ids: number }>,
  reason: XCheckFailure,
): Promise<void> {
  await endedRow(ports.db, { ...run, jobId: null }, { kind: "failed", reason });
  report("x-check", { phase: "start", trigger: run.trigger, reason, ids: run.ids });
}

type Opened =
  | { readonly kind: "opened"; readonly jobId: string }
  | { readonly kind: "failed"; readonly reason: XCheckFailure };

async function openedJob(
  ports: Readonly<CheckPorts>,
  token: string,
  ids: readonly string[],
): Promise<Opened> {
  const created = await createdJob(wireOf(ports, token));

  if (created.kind === "failed") return created;

  const refused = await uploadedIds(wireOf(ports, token), created.uploadPath, ids);

  if (refused === null) return { kind: "opened", jobId: created.id };

  await bestEffort({ event: "x-check-job-not-cancelled", fields: {} }, () =>
    cancelledJob(wireOf(ports, token), created.id),
  );

  return refused;
}

async function startedJob(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  const { db } = ports;
  const { auth } = await loadXApi(ports);

  if (auth.kind !== "token") return;

  const ids = await storedPostIds(db);
  const run = { trigger: "schedule", now, ids: ids.length } as const;

  if (ids.length === 0) {
    await endedRow(db, { ...run, jobId: null }, { kind: "done", removed: 0, refreshed: 0 });

    return;
  }

  const opened = await openedJob(ports, auth.token, ids);

  if (opened.kind === "failed") {
    await failedStart(ports, run, opened.reason);

    return;
  }

  if (await startedRow(db, { ...run, jobId: opened.jobId })) {
    report("x-check", { phase: "started", trigger: "schedule", ids: ids.length });

    return;
  }

  await bestEffort({ event: "x-check-job-not-cancelled", fields: {} }, () =>
    cancelledJob(wireOf(ports, auth.token), opened.jobId),
  );
}

async function steppedJob(
  ports: Readonly<CheckPorts>,
  row: NonNullable<Awaited<ReturnType<typeof checkRow>>>,
  now: number,
) {
  const { auth } = await loadXApi(ports);
  const { jobId } = row;

  if (auth.kind !== "token" || jobId === null) return;

  const wire = wireOf(ports, auth.token);
  const run = { trigger: row.trigger, now, ids: row.ids, jobId };

  if (now - row.startedAt > JOB_DEADLINE_MS) {
    await bestEffort({ event: "x-check-job-not-cancelled", fields: {} }, () =>
      cancelledJob(wire, jobId),
    );
    await endedRow(ports.db, run, { kind: "failed", reason: "timed-out" });
    report("x-check", { phase: "ended", trigger: "schedule", reason: "timed-out" });

    return;
  }

  const read = await readJob(wire, jobId);

  if (read.kind === "waiting" || (read.kind === "failed" && TRANSIENT.has(read.reason))) return;

  if (read.kind === "failed" || read.kind === "ended") {
    const reason = read.kind === "failed" ? read.reason : "job-failed";

    await endedRow(ports.db, run, { kind: "failed", reason });
    report("x-check", { phase: "ended", trigger: "schedule", reason });

    return;
  }

  const downloaded = await downloadedResults(wire, read.downloadPath);

  if (downloaded.kind === "failed") return;

  const applied = await appliedResults(ports, downloaded.results);

  await endedRow(ports.db, run, { kind: "done", ...applied });
  report("x-check", { phase: "ended", trigger: "schedule", ids: row.ids, ...applied });
}

function due(row: Awaited<ReturnType<typeof checkRow>>, now: number): boolean {
  if (row === undefined) return true;

  if (row.state === "running") return false;

  const today = Math.floor(now / DAY_MS) * DAY_MS;

  return (
    row.startedAt < today ||
    (row.state === "failed" && (row.endedAt ?? 0) <= now - RETRY_AFTER_FAILURE_MS)
  );
}

export async function runXCheck(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  const row = await checkRow(ports.db, "schedule");

  if (row?.state === "running") {
    await steppedJob(ports, row, now);

    return;
  }

  if (due(row, now)) await startedJob(ports, now);
}

export async function checkNow(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  const { auth, limits } = await loadXApi(ports);

  if (auth.kind !== "token") {
    const reason = auth.kind === "none" ? "not-configured" : "secret-missing";

    await failedStart(ports, { trigger: "manual", now, ids: 0 }, reason);

    return;
  }

  const ids = await storedPostIds(ports.db);
  const { token } = auth;
  const budget = {
    db: ports.db,
    wire: () => wireOf(ports, token),
    day: utcDayOf(now),
    limitMicros: limits.checkLimitMicros,
  };
  const found = await lookedUpFrom(budget, ids, []);
  const applied = await appliedResults(
    ports,
    found.absent.map((id) => ({ id, action: "delete" })),
  );
  const run = { trigger: "manual", now, ids: ids.length, jobId: null } as const;

  await endedRow(
    ports.db,
    run,
    found.failure === null
      ? { kind: "done", ...applied }
      : { kind: "failed", reason: found.failure, removed: applied.removed },
  );
  report("x-check", {
    phase: "ended",
    trigger: "manual",
    ids: ids.length,
    ...applied,
    reason: found.failure,
  });
}
