import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import type { Database } from "../src/core/kernel/database.ts";
import { vaultSettings } from "../src/core/kernel/vault-tables.ts";
import {
  claimVaultLease,
  currentVaultLease,
  fenceVault,
  finishVaultLease,
} from "../src/features/vault/core/vault-state.ts";
import { instanceDatabase } from "./instance-database.ts";

const LEASE_MS = 60_000;

const ParkedLineSchema = z.object({
  event: z.literal("vault-note-parked"),
  kind: z.string(),
  subjectKey: z.number().optional(),
  reason: z.string(),
});

export function parkedNotes(t: TestContext) {
  const logged = t.mock.method(console, "warn", () => {});

  return () =>
    logged.mock.calls.flatMap(({ arguments: [line] }) => {
      const parked = ParkedLineSchema.safeParse(JSON.parse(String(line)));

      return parked.success ? [parked.data] : [];
    });
}

export async function claimedLease(db: Database) {
  const lease = await claimVaultLease(db, { started: Date.now(), deadlineMs: LEASE_MS });

  assert.ok(lease !== null, "the Vault lease is claimed");

  return {
    current: () => currentVaultLease(db, lease),
    fence: async () => {
      await fenceVault(db);
    },
    finish: (backoff: Parameters<typeof finishVaultLease>[2]) =>
      finishVaultLease(db, lease, backoff),
  };
}

export async function heldFolderLease(folder: string) {
  using cleanup = new DisposableStack();
  const stored = cleanup.use(instanceDatabase());

  await stored.db
    .insert(vaultSettings)
    .values({ id: 1, mode: "folder", folder, generation: 0, leaseUntil: 0 });

  const lease = await claimedLease(stored.db);
  const held = cleanup.move();

  return {
    ...lease,
    [Symbol.dispose]: () => {
      held.dispose();
    },
  };
}
