import { eq, sql } from "drizzle-orm";

import type { DigestId } from "../../../core/contract/digest-schema.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { currentDisagreementPin } from "../../../core/kernel/disagreement-sql.ts";
import { showsLibrary } from "../../../core/kernel/library-identity.ts";
import type { ShownLibrary } from "../../../core/kernel/library-identity.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import {
  disagreementPins,
  itemsDisagreeProposals,
  proposals,
} from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { DISAGREEMENT } from "./disagreement-rows.ts";
import { removedOpen } from "./proposal-lifecycle.ts";

type DisagreementAcceptance = "done" | "unknown" | "not-open" | "not-current" | "restoring";

interface Side {
  readonly item: number;
  readonly digest: DigestId;
}

function stillCurrent(id: number) {
  return sql`exists (select 1 from ${proposals} join ${itemsDisagreeProposals} on ${itemsDisagreeProposals.proposalId} = ${proposals.id} where ${proposals.id} = ${id} and ${proposals.state} = 'open' and ${DISAGREEMENT.accepts})`;
}

function keptPair(db: Database, reason: string, [low, high]: readonly [Side, Side]) {
  return db
    .insert(disagreementPins)
    .values({
      lowItemId: low.item,
      highItemId: high.item,
      lowDigest: low.digest,
      highDigest: high.digest,
      reason,
      createdAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: [disagreementPins.lowItemId, disagreementPins.highItemId],
      set: {
        lowDigest: sql`excluded.low_digest`,
        highDigest: sql`excluded.high_digest`,
        reason: sql`excluded.reason`,
        createdAt: sql`excluded.created_at`,
      },
      setWhere: sql`not (${currentDisagreementPin()})`,
    });
}

interface JudgedPair {
  readonly fromItemId: number;
  readonly intoItemId: number;
  readonly fromDigest: DigestId;
  readonly intoDigest: DigestId;
}

function sidesOf(row: JudgedPair): readonly [Side, Side] {
  const first = { item: row.fromItemId, digest: row.fromDigest };
  const second = { item: row.intoItemId, digest: row.intoDigest };

  return first.item < second.item ? [first, second] : [second, first];
}

export async function acceptDisagreement(
  db: Database,
  id: number,
  shown: ShownLibrary,
): Promise<DisagreementAcceptance> {
  const [row] = await db
    .select({
      state: proposals.state,
      reason: proposals.reason,
      subject: itemsDisagreeProposals,
      current: sql<number>`${DISAGREEMENT.accepts}`,
    })
    .from(proposals)
    .innerJoin(itemsDisagreeProposals, eq(itemsDisagreeProposals.proposalId, proposals.id))
    .where(eq(proposals.id, id));

  if (row === undefined) return "unknown";

  if (row.state !== "open") return "not-open";

  const sides = sidesOf(row.subject);
  const { reason } = row;

  if (row.current === 0 || reason === null) return "not-current";

  const accepted = await whileOpen(() =>
    heldBatch(
      db,
      [
        keptPair(db, reason, sides),
        ...STALE.disagreementAccepted(db, sides[0].item),
        removedOpen(db, "items-disagree", eq(proposals.id, id)),
      ],
      sql`${showsLibrary(shown)} and ${stillCurrent(id)}`,
    ),
  );

  if (isClosed(accepted)) return "restoring";

  return accepted === null ? "not-current" : "done";
}
