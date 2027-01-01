import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../kernel/database.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { xVerifications } from "../schema/schema.ts";
import type { Verification } from "./x-verification-read.ts";

type Progress = Pick<Verification, "thread" | "judged">;

export type VerificationAt = Readonly<
  Pick<typeof xVerifications.$inferSelect, "itemId" | "revision">
>;

function threadText({ highlighted: _now, ...thread }: Progress["thread"]): string {
  return JSON.stringify(thread);
}

export function verificationStarted(
  db: Database,
  itemId: number,
  { thread, judged, digest }: Readonly<Progress & { digest: string | null }>,
) {
  const fresh = { thread: threadText(thread), digest, judged };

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
  { itemId, revision }: VerificationAt,
  { thread, judged }: Readonly<Progress>,
) {
  return db
    .update(xVerifications)
    .set({
      judged: evenIfOvertaken(judged),
      thread: evenIfOvertaken(threadText(thread)),
    })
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
