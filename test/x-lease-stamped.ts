import type { CheckLease } from "../src/features/x/core/x-check-lease.ts";
import {
  checkRow,
  claimedRun,
  endedRun,
  fenceOf,
  recordedRun,
  stampedDownload,
} from "../src/features/x/core/x-check-state.ts";
import type { Instance } from "./instance.ts";
import { claimOf } from "./x-lease-evicted.ts";

const WINDOW_MS = 16 * 60_000;

type Leased = <Result>(
  at: number,
  work: (lease: Readonly<CheckLease>) => Promise<Result>,
) => Promise<Result | null>;

export const STAMPED_SEEN = {
  stamped: {
    evicted: null,
    current: [WINDOW_MS + 1, WINDOW_MS + 1],
    downloadedAt: WINDOW_MS + 1,
    cursor: null,
  },
};

export async function stampedSeen(instance: Instance, leased: Leased, now: number) {
  const { db } = instance.core;
  const at = now + 120 * WINDOW_MS;
  const claim = claimOf(at, 1);
  const fence = fenceOf(claim);
  const relative = (stamp: number | null) => (stamp === null ? null : stamp - at);

  await leased(at, async (lease) => {
    const previous = await checkRow(db, "schedule");

    if (previous !== undefined) {
      await endedRun(db, fenceOf(previous), at, { kind: "failed", reason: "job-failed" }, lease);
    }

    await claimedRun(db, claim, lease);
    await recordedRun(db, fence, { now: at, jobId: "stamped-job" }, lease);
  });

  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const evicted = leased(at + 1, async (lease) => {
    entered.resolve();
    await gate.promise;

    return relative(await stampedDownload(db, fence, at + 5, lease));
  });

  await Promise.race([entered.promise, evicted]);

  const current = await leased(at + 1 + WINDOW_MS, async (lease) => {
    const first = await stampedDownload(db, fence, at + WINDOW_MS + 1, lease);

    gate.resolve();
    await evicted;

    return [first, await stampedDownload(db, fence, at + WINDOW_MS + 2, lease)].map((stamp) =>
      relative(stamp),
    );
  }).finally(() => {
    gate.resolve();
  });
  const row = await checkRow(db, "schedule");

  return {
    stamped: {
      evicted: await evicted,
      current,
      downloadedAt: relative(row?.downloadedAt ?? null),
      cursor: row?.cursor ?? null,
    },
  };
}
