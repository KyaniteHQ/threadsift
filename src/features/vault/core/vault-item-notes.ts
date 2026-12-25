import { sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import { vaultSettings } from "../../../core/schema/vault-tables.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { ITEM_NOTE_FORMAT } from "../../item-note/core/item-note.ts";
import { activeVault, vaultHolding } from "./vault-state.ts";
import type { VaultLease } from "./vault-state.ts";

export async function requeueItemNotes(db: Database, lease: Readonly<VaultLease>): Promise<void> {
  if (lease.itemNoteFormat >= ITEM_NOTE_FORMAT) return;

  await guardedBatch(db, activeVault(db, lease), [
    ...STALE.itemChanged(db, sql`1`),
    db.update(vaultSettings).set({ itemNoteFormat: ITEM_NOTE_FORMAT }).where(vaultHolding(lease)),
  ]);
}
