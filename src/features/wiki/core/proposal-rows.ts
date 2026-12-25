import { and, eq, lt, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import type { ListedState, ProposalKind } from "../../../core/contract/proposal-contract.ts";
import { proposals } from "../../../core/schema/schema.ts";

export const PAGE_ROWS = PAGE_SIZE + 1;

export const HEAD_COLUMNS = {
  id: proposals.id,
  state: sql<ListedState>`'open'`.as("state"),
  reason: proposals.reason,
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
