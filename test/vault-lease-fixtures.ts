import assert from "node:assert/strict";

import type { Database } from "../src/core/kernel/database.ts";
import { vaultSettings } from "../src/core/schema/vault-tables.ts";
import { claimVaultLease, currentVaultLease } from "../src/features/vault/core/vault-state.ts";
import type { VaultLease } from "../src/features/vault/core/vault-state.ts";
import { instanceDatabase } from "./instance-database.ts";

export const LEASE_MS = 60_000;

export async function claimedLease(db: Database): Promise<VaultLease> {
  const lease = await claimVaultLease(db, { started: Date.now(), deadlineMs: LEASE_MS });

  assert.ok(lease !== null, "the Vault lease is claimed");

  return lease;
}

export async function heldFolderLease(folder: string) {
  using cleanup = new DisposableStack();
  const stored = cleanup.use(instanceDatabase());

  await stored.db.insert(vaultSettings).values({ id: 1, mode: "folder", folder, leaseUntil: 0 });

  const lease = await claimedLease(stored.db);
  const held = cleanup.move();

  return {
    current: () => currentVaultLease(stored.db, lease),
    [Symbol.dispose]: () => {
      held.dispose();
    },
  };
}
