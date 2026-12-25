import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Judged } from "../contract/x-verdict.ts";
import type { XThreadValue } from "../contract/x-wire.ts";
import type { Database } from "../kernel/database.ts";
import { xVerifications } from "../schema/schema.ts";

interface Progress {
  readonly thread: Readonly<XThreadValue>;
  readonly judged: Judged;
}

export function verificationStarted(
  db: Database,
  itemId: number,
  { thread, judged, digest }: Readonly<Progress & { digest: string | null }>,
) {
  const fresh = { thread: JSON.stringify(thread), digest, judged };

  return db
    .insert(xVerifications)
    .values({ itemId, revision: 0, ...fresh })
    .onConflictDoUpdate({
      target: xVerifications.itemId,
      set: { revision: sql`${xVerifications.revision} + 1`, ...fresh },
    });
}

export function verificationAdvanced(
  db: Database,
  { itemId, revision }: Readonly<{ itemId: number; revision: number }>,
  { thread, judged }: Readonly<Progress>,
) {
  return db
    .update(xVerifications)
    .set({ judged, thread: JSON.stringify(thread) })
    .where(and(eq(xVerifications.itemId, itemId), eq(xVerifications.revision, revision)));
}

export function verificationEnded(
  db: Database,
  { itemId, revision }: Readonly<{ itemId: number; revision: number | null }>,
) {
  return db
    .delete(xVerifications)
    .where(and(eq(xVerifications.itemId, itemId), sql`${xVerifications.revision} is ${revision}`));
}

export function verificationDropped(db: Database, itemId: Readonly<SQLWrapper>) {
  return db.delete(xVerifications).where(eq(xVerifications.itemId, sql`${itemId}`));
}
