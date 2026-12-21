import assert from "node:assert/strict";

import { complianceJobName } from "../src/core/contract/x-compliance-contract.ts";
import { startedBatch } from "../src/features/x/core/x-check-batch.ts";
import { reservationOf, reservedBatch } from "../src/features/x/core/x-check-charge.ts";
import type { CheckLease } from "../src/features/x/core/x-check-lease.ts";
import {
  batchNeedMicros,
  checkRow,
  claimedRun,
  endedRun,
  fenceOf,
  progressedRun,
  recordedRun,
} from "../src/features/x/core/x-check-state.ts";
import type { Claim } from "../src/features/x/core/x-check-state.ts";
import { checkView, checkedUnderLease } from "../src/features/x/core/x-check.ts";
import type { Instance } from "./instance.ts";

const WINDOW_MS = 16 * 60_000;
const LIMIT_MICROS = 100_000_000;

type Leased = <Result>(
  at: number,
  work: (lease: Readonly<CheckLease>) => Promise<Result>,
) => Promise<Result | null>;

const STOPPED_TICK = { manual: ["running", 0], scheduled: "never", spent: 0 };

export const EVICTED_SEEN = {
  evictedTick: {
    request: { evicted: null, current: STOPPED_TICK },
    handoff: { evicted: null, current: STOPPED_TICK },
    send: { evicted: undefined, current: STOPPED_TICK },
  },
  evictedRun: {
    evicted: { recorded: false, progressed: false, ended: null },
    current: { recorded: true, progressed: true, row: ["running", 2, "2", 1], ended: "done" },
  },
  reserved: {
    claimed: true,
    evicted: "superseded",
    current: { answer: "reserved", reservations: 1 },
  },
};

export const claimOf = (at: number, ids: number): Claim & { readonly trigger: "schedule" } => ({
  trigger: "schedule",
  jobName: complianceJobName(crypto.randomUUID()),
  run: crypto.randomUUID(),
  now: at,
  ids,
  slice: "all",
  bound: null,
  cursor: null,
  reservedMicros: 0,
  reservedDay: null,
});

const progress = (looked: number, cursor: string, at: number) => ({
  now: at,
  looked,
  cursor,
});

export async function evictedSeen(instance: Instance, leased: Leased, now: number) {
  const { core } = instance;
  const { db } = core;
  const spent = () =>
    instance.database.count("select coalesce(sum(check_micros), 0) as n from x_api_spend");
  const evictedBy = async <Evicted, Current>(
    at: number,
    evictedWork: (lease: Readonly<CheckLease>) => Promise<Evicted>,
    currentWork: (
      lease: Readonly<CheckLease>,
      letEvictedRun: () => Promise<Evicted | null>,
    ) => Promise<Current>,
  ) => {
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const evicted = leased(at, async (lease) => {
      entered.resolve();
      await gate.promise;

      return evictedWork(lease);
    });

    await Promise.race([entered.promise, evicted]);

    const current = await leased(at + WINDOW_MS, (lease) =>
      currentWork(lease, () => {
        gate.resolve();

        return evicted;
      }),
    ).finally(() => {
      gate.resolve();
    });

    return { evicted: await evicted, current };
  };
  const afterEviction = async <Evicted>(letEvictedRun: () => Promise<Evicted | null>) => {
    await letEvictedRun();

    const view = await checkView(db, Date.now());

    return {
      manual: [view.manual.state, view.manual.looked],
      scheduled: view.scheduled.state,
      spent: spent(),
    };
  };
  const ticking = (at: number, touching: boolean) =>
    evictedBy(
      at,
      (lease) => checkedUnderLease(core, at, lease),
      async (lease, letEvictedRun) => {
        const row = await checkRow(db, "manual");

        assert.ok(row);
        assert.ok(!touching || (await recordedRun(db, fenceOf(row), { now: at }, lease)));

        return afterEviction(letEvictedRun);
      },
    );
  const sending = now + 70 * WINDOW_MS;
  const evictedTick = {
    request: await ticking(sending, false),
    handoff: await ticking(sending + 1000, true),
    send: await evictedBy(
      now + 80 * WINDOW_MS,
      (lease) => startedBatch(core, now + 80 * WINDOW_MS, lease),
      (_lease, letEvictedRun) => afterEviction(letEvictedRun),
    ),
  };
  const manualRow = await checkRow(db, "manual");

  assert.ok(manualRow);
  const fence = fenceOf(manualRow);
  const recording = now + 90 * WINDOW_MS;
  const evictedRun = await evictedBy(
    recording,
    async (lease) => ({
      recorded: await recordedRun(db, fence, { now: recording - 1 }, lease),
      progressed: await progressedRun(db, fence, progress(1, "1", recording), lease),
      ended: (await endedRun(db, fence, recording, { kind: "done" }, lease))?.state ?? null,
    }),
    async (lease, letEvictedRun) => {
      const progressed = await progressedRun(db, fence, progress(2, "2", recording), lease);
      const recorded = await recordedRun(db, fence, { now: recording + 1 }, lease);

      await letEvictedRun();

      const row = await checkRow(db, "manual");

      return {
        recorded,
        progressed,
        row: [row?.state, row?.looked, row?.cursor, (row?.touchedAt ?? 0) - recording],
        ended: (await endedRun(db, fence, recording, { kind: "done" }, lease))?.state ?? null,
      };
    },
  );

  const reserving = now + 100 * WINDOW_MS;
  const reserved = claimOf(reserving, 2);
  const request = {
    reservation: reservationOf(2, reserving),
    limitMicros: LIMIT_MICROS,
    now: reserving,
  };
  const claimed = await leased(reserving, (lease) => claimedRun(db, reserved, lease));
  const reservedBy = await evictedBy(
    reserving,
    (lease) => reservedBatch(db, reserved, request, lease),
    async (lease, letEvictedRun) => {
      const answer = await reservedBatch(db, reserved, request, lease);

      await letEvictedRun();

      return { answer, reservations: spent() / batchNeedMicros(2) };
    },
  );

  return {
    evictedTick,
    evictedRun,
    reserved: { claimed: claimed === "claimed", ...reservedBy },
  };
}
