import { appliedResults } from "../src/features/x/core/x-check-apply.ts";
import type { Applied } from "../src/features/x/core/x-check-apply.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";

export const LEASE_CALLS = 2;

export async function appliedUnderLease(
  ports: Parameters<typeof appliedResults>[0],
  results: Parameters<typeof appliedResults>[1],
  now: number,
  downloadedAt: number | null = null,
): Promise<Applied> {
  const applied = await underCheckLease(ports.db, now, (lease) =>
    appliedResults(ports, results, now, lease, downloadedAt),
  );

  if (applied === null) throw new Error("the lease of the Daily check was held");

  return applied;
}
