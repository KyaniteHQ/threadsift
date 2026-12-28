import { and, eq, lt, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import type {
  ListedState,
  ProposalKind,
  ProposalState,
} from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { proposalExists, proposals } from "../../../core/schema/schema.ts";

export const PAGE_ROWS = PAGE_SIZE + 1;

export const HEAD_COLUMNS = {
  id: proposals.id,
  state: sql<ListedState>`'open'`.as("state"),
  reason: proposals.reason,
};

export const REASONED_COLUMNS = {
  ...HEAD_COLUMNS,
  reason: sql<string>`${proposals.reason}`.as("reason"),
};

export function pageAfter(
  kind: ProposalKind,
  cursor: number | null,
  ...conditions: ReadonlyArray<SQL | undefined>
) {
  return and(
    eq(proposals.kind, kind),
    cursor === null ? undefined : lt(proposals.id, cursor),
    ...conditions,
  );
}

export function listedAfter(
  kind: ProposalKind,
  cursor: number | null,
  ...conditions: ReadonlyArray<SQL | undefined>
) {
  return pageAfter(kind, cursor, eq(proposals.state, "open"), ...conditions);
}

export async function readProposalState(
  db: Database,
  id: number,
): Promise<ProposalState | undefined> {
  const [row] = await db
    .select({ state: proposals.state })
    .from(proposals)
    .where(and(eq(proposals.id, id), proposalExists()));

  return row?.state;
}

interface PairSubject {
  readonly subject: SQLiteTable;
  readonly from: SQLWrapper;
  readonly into: SQLWrapper;
}

export function pairProposed(
  { subject, from, into }: Readonly<PairSubject>,
  first: Readonly<SQLWrapper>,
  second: Readonly<SQLWrapper>,
): SQL {
  return sql`exists (select 1 from ${subject} where min(${from}, ${into}) = min(${first}, ${second}) and max(${from}, ${into}) = max(${first}, ${second}))`;
}
