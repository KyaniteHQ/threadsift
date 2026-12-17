import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { settledInOrder } from "../../../core/kernel/in-order.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { loadXApi } from "./x-api-token.ts";
import { appliedResults } from "./x-check-apply.ts";
import { LOOKUP_RESERVE_MS, lookedChunk } from "./x-check-chunk.ts";
import { reportedEnd } from "./x-check-end.ts";
import { storedPostIds } from "./x-check-ids.ts";
import { underCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import {
  claimedRun,
  checkRow,
  endedRun,
  failedRun,
  fenceOf,
  progressedRun,
  recordedRun,
} from "./x-check-state.ts";
import type { CheckRow, Fence } from "./x-check-state.ts";

const MANUAL_BUDGET_MS = 20_000;

const TAKEOVER_BUDGET_MS = 45_000;

export const MANUAL_STALE_MS = 60_000;

interface Looking {
  readonly ports: Readonly<CheckPorts>;
  readonly fence: Fence;
  readonly deadline: number;
  readonly lease: Readonly<CheckLease>;
}

function afterCursor(ids: ReadonlyArray<string>, cursor: string | null): ReadonlyArray<string> {
  if (cursor === null) return ids;

  return ids.filter(
    (id) => id.length > cursor.length || (id.length === cursor.length && id > cursor),
  );
}

async function endedManual(
  { ports, fence, lease }: Readonly<Looking>,
  outcome: { readonly kind: "done" } | { readonly kind: "failed"; readonly reason: XCheckFailure },
): Promise<void> {
  const ended = await endedRun(ports.db, fence, Date.now(), outcome, lease);

  if (ended === null) return;

  reportedEnd(ended);
}

async function lookedThrough(
  looking: Readonly<Looking>,
  rest: ReadonlyArray<string>,
): Promise<void> {
  const { ports, fence, lease } = looking;

  if (rest.length === 0) return endedManual(looking, { kind: "done" });

  if (Date.now() + LOOKUP_RESERVE_MS > looking.deadline) return;

  if (await restoreHoldsLibrary(ports.db)) return;

  const looked = await lookedChunk(ports, rest, lease);

  if (looked.kind === "failed") return endedManual(looking, looked);

  const applied = await appliedResults(
    ports,
    looked.absent.map((id) => ({ id, action: "delete" })),
    Date.now(),
    looking,
    null,
  );

  if (applied.kind === "held") return;

  const kept = await progressedRun(
    ports.db,
    fence,
    {
      now: Date.now(),
      looked: looked.chunk.length,
      cursor: looked.chunk.at(-1) ?? null,
    },
    lease,
  );

  if (kept) await lookedThrough(looking, rest.slice(looked.chunk.length));
}

export async function startedManual(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  const { db } = ports;
  const [{ auth }, previous, ids] = await settledInOrder([
    loadXApi(ports),
    checkRow(db, "manual"),
    storedPostIds(db),
  ]);
  const resumed = previous?.state === "failed" && previous.reason === "over-limit";
  const claim = {
    trigger: "manual",
    jobName: null,
    run: crypto.randomUUID(),
    now,
    ids: ids.length,
    slice: "all",
    bound: null,
    cursor: resumed ? previous.cursor : null,
    reservedMicros: 0,
    reservedDay: null,
  } as const;

  if (auth.kind !== "token") {
    await failedRun(db, claim, auth.kind === "none" ? "not-configured" : "secret-missing");

    return;
  }

  if (!(await claimedRun(db, claim, null))) return;

  report("x-check", { phase: "started", trigger: "manual", ids: ids.length });
  await underCheckLease(db, now, (lease) =>
    lookedThrough(
      { ports, fence: claim, deadline: now + MANUAL_BUDGET_MS, lease },
      afterCursor(ids, claim.cursor),
    ),
  );
}

export async function continuedManual(
  ports: Readonly<CheckPorts>,
  row: Readonly<CheckRow>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<void> {
  if (now - row.touchedAt < MANUAL_STALE_MS) return;

  const fence = fenceOf(row);

  if (!(await recordedRun(ports.db, fence, { now }, lease))) return;

  await lookedThrough(
    { ports, fence, deadline: now + TAKEOVER_BUDGET_MS, lease },
    afterCursor(await storedPostIds(ports.db), row.cursor),
  );
}
