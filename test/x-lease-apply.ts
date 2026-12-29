import { appliedResults } from "../src/features/x/core/x-check-apply.ts";
import type { Applied } from "../src/features/x/core/x-check-apply.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import type { CheckRow, Fence } from "../src/features/x/core/x-check-state.ts";
import type { Instance } from "./instance.ts";

type Counts = Readonly<Pick<CheckRow, "removed" | "refreshed">>;

interface CountedRun {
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
    "insert or replace into x_checks (id, trigger, run, state, started_at, touched_at, slice, ids, looked, removed, refreshed, attempts, reserved_micros) values (2, 'manual', ?, 'running', 1, 1, 'all', 0, 0, 0, 0, 0, 0)",
    run,
  );

  return runOf(instance, run);
}

export async function appliedUnderLease(
  instance: Instance,
  results: Parameters<typeof appliedResults>[1],
  now: number,
  downloadedAt = now,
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

export function reportedGone(instance: Instance, id: string) {
  return appliedUnderLease(instance, [{ id, action: "delete" }], Date.now());
}
