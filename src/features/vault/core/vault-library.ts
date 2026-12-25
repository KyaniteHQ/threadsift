import type { Database } from "../../../core/kernel/database.ts";
import { vaultSettings } from "../../../core/schema/vault-tables.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";

export function wholeLibraryStale(db: Database) {
  return [...STALE.library(db), db.update(vaultSettings).set({ scanPending: true })] as const;
}
