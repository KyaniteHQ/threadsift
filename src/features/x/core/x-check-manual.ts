import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { settledInOrder } from "../../../core/kernel/in-order.ts";
import { libraryRead, libraryChanged } from "../../../core/library-hold/library-identity.ts";
import { libraryHoldRead } from "../../../core/library-hold/restore-hold.ts";
import { UninitializedDatabase } from "../../../core/schema/schema.ts";
import { loadXApi } from "./x-api-token.ts";
import { appliedResults } from "./x-check-apply.ts";
import { LOOKUP_RESERVE_MS, lookedChunk } from "./x-check-chunk.ts";
import { reportedEnd } from "./x-check-end.ts";
import { storedIdRead, storedPostIds } from "./x-check-ids.ts";
import { sameLibraryOpen, underCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import {
  TAKEOVER_BUDGET_MS,
  claimedRun,
  endedRun,
  fenceOf,
  progressedRun,
  recordedRun,
  checkRead,
} from "./x-check-state.ts";
import type { CheckRow, Fence } from "./x-check-state.ts";

async function manualInputs(db: Database) {
  const [[identity], hold, [previous], rows] = await db.batch([
    libraryRead(db),
    libraryHoldRead(db),
    checkRead(db, "manual"),
    storedIdRead(db),
  ] as const);

  if (hold.length > 0) return "restoring" as const;
  if (identity === undefined) throw new UninitializedDatabase("database_identity");

  const cursor =
    previous?.state === "failed" && previous.reason === "over-limit" ? previous.cursor : null;

  const previousRun =
    previous?.state === "done" || previous?.state === "failed" ? previous.run : null;

  return { library: identity.value, previousRun, cursor, ids: rows.map(({ id }) => id) };
}

function afterCursor(ids: ReadonlyArray<string>, cursor: string | null): ReadonlyArray<string> {
  if (cursor === null) return ids;

  return ids.filter(
    (id) => id.length > cursor.length || (id.length === cursor.length && id > cursor),
  );
}

async function refusedManual(db: Database, library: string) {
  const [[identity], hold] = await db.batch([libraryRead(db), libraryHoldRead(db)] as const);
  if (identity === undefined) throw new UninitializedDatabase("database_identity");
  return hold.length === 0 && identity.value !== library
    ? ("library-changed" as const)
    : ("restoring" as const);
}

async function manualResult(db: Database, library: string) {
  return (await libraryChanged(db, library)) ? ("library-changed" as const) : undefined;
}

async function resumedIds(db: Database, cursor: string | null) {
  return afterCursor(await storedPostIds(db), cursor);
}

const MANUAL_BUDGET_MS = 20_000;

const MANUAL_STALE_MS = 60_000;

interface Looking {
  readonly ports: Readonly<CheckPorts>;
  readonly fence: Fence;
  readonly deadline: number;
  readonly lease: Readonly<CheckLease>;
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

  if (!(await sameLibraryOpen(ports.db, lease))) return;

  if (rest.length === 0) return endedManual(looking, { kind: "done" });

  if (Date.now() + LOOKUP_RESERVE_MS > looking.deadline) return;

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

  if (!kept) return;

  return lookedThrough(looking, rest.slice(looked.chunk.length));
}

export async function startedManual(
  ports: Readonly<CheckPorts>,
  now: number,
): Promise<"restoring" | "library-changed" | undefined> {
  const { db } = ports;
  const [{ auth }, inputs] = await settledInOrder([loadXApi(ports), manualInputs(db)]);

  if (inputs === "restoring") return inputs;

  const { ids, library, cursor } = inputs;
  const claim = {
    trigger: "manual",
    jobName: null,
    run: crypto.randomUUID(),
    now,
    ids: ids.length,
    slice: "all",
    bound: null,
    cursor,
    reservedMicros: 0,
    reservedDay: null,
  } as const;

  const failure =
    auth.kind === "token" ? null : auth.kind === "none" ? "not-configured" : "secret-missing";
  const result = await claimedRun(db, claim, { library, previousRun: inputs.previousRun, failure });
  if (result === "busy") return undefined;
  if (result === "refused") return refusedManual(db, library);

  if (failure !== null) return manualResult(db, library);

  report("x-check", { phase: "started", trigger: "manual", ids: ids.length });
  await underCheckLease(db, now, async (lease) => {
    if (lease.library !== library) return;

    await lookedThrough(
      { ports, fence: claim, deadline: now + MANUAL_BUDGET_MS, lease },
      afterCursor(ids, claim.cursor),
    );
  });
  return manualResult(db, library);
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

  if (!(await sameLibraryOpen(ports.db, lease))) return;

  const rest = await resumedIds(ports.db, row.cursor);
  await lookedThrough({ ports, fence, deadline: now + TAKEOVER_BUDGET_MS, lease }, rest);
}
