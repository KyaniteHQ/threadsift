import { z } from "zod";

import { appliedResults } from "../src/features/x/core/x-check-apply.ts";
import type { Applied } from "../src/features/x/core/x-check-apply.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import type { CheckLease } from "../src/features/x/core/x-check-lease.ts";
import type { Fence } from "../src/features/x/core/x-check-state.ts";
import type { Instance } from "./instance.ts";

export const LEASE_CALLS = 2;

export interface Counts {
  readonly removed: number;
  readonly refreshed: number;
}

export interface CountedRun {
  readonly fence: Fence;
  counts(): Counts;
  end(): void;
}

function runOf(instance: Instance, run: string): CountedRun {
  const { database } = instance;

  return {
    fence: { trigger: "manual", run },
    counts: () => ({
      removed: database.count("select removed as n from x_checks where run = ?", run),
      refreshed: database.count("select refreshed as n from x_checks where run = ?", run),
    }),
    end: () => {
      database.exec("update x_checks set state = 'done', ended_at = 1 where run = ?", run);
    },
  };
}

export function startedRun(instance: Instance): CountedRun {
  const run = crypto.randomUUID();

  instance.database.exec(
    "insert or replace into x_checks (id, trigger, run, state, started_at, touched_at) values (2, 'manual', ?, 'running', 1, 1)",
    run,
  );

  return runOf(instance, run);
}

export function manualRun(instance: Instance): CountedRun {
  const [row] = instance.database.rows(
    z.object({ run: z.string() }),
    "select run from x_checks where id = 2",
  );

  if (row === undefined) throw new Error("no manual run of the Daily check is stored");

  return runOf(instance, row.run);
}

export const UNRECORDED_RUN: Fence = { trigger: "manual", run: "no run is stored under this id" };

export function appliedBy(
  instance: Instance,
  results: Parameters<typeof appliedResults>[1],
  now: number,
  fence: Readonly<Fence>,
) {
  return (lease: Readonly<CheckLease>) =>
    appliedResults(
      instance.core,
      results,
      now,
      { fence, lease, deadline: Date.now() + 20_000 },
      null,
    );
}

export async function appliedUnderLease(
  instance: Instance,
  results: Parameters<typeof appliedResults>[1],
  now: number,
  downloadedAt: number | null = null,
  existing: CountedRun | null = null,
  deadline = Date.now() + 20_000,
): Promise<Applied | (Applied & Counts)> {
  const run = existing ?? startedRun(instance);
  const applied = await underCheckLease(instance.core.db, now, (lease) =>
    appliedResults(
      instance.core,
      results,
      now,
      { fence: run.fence, lease, deadline },
      downloadedAt,
    ),
  );

  if (applied === null) throw new Error("the lease of the Daily check was held");

  const counts = applied.kind === "applied" ? run.counts() : null;

  if (existing === null) run.end();

  return applied.kind === "applied" ? { ...applied, ...counts } : applied;
}
