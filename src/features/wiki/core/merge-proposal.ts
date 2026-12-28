import { desc, eq, isNotNull, or, sql } from "drizzle-orm";

import type { ListedState, MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { mergeRuns, proposals } from "../../../core/schema/schema.ts";
import { acceptMerge } from "./merge-accept.ts";
import { MERGE, mergeSide } from "./merge-kinds.ts";
import type { MergeKindSpec } from "./merge-unit.ts";
import { PAGE_ROWS, REASONED_COLUMNS, pageAfter } from "./proposal-rows.ts";
import { modelCheck } from "./weekly-check.ts";

function mergePage(kind: MergeKind, db: Database, cursor: number | null) {
  const spec: MergeKindSpec = MERGE[kind];
  const from = mergeSide(spec, "from");
  const into = mergeSide(spec, "into");

  return db
    .select({
      ...REASONED_COLUMNS,
      state:
        sql<ListedState>`case when ${mergeRuns.proposalId} is null then 'open' else 'applying' end`.as(
          "state",
        ),
      failedRuns: sql<number>`coalesce(${mergeRuns.failedRuns}, 0)`.as("failed_runs"),
      fromId: from.id,
      fromName: from.name,
      fromItems: from.items,
      intoId: into.id,
      intoName: into.name,
      intoItems: into.items,
    })
    .from(proposals)
    .innerJoin(spec.subject, eq(spec.subject.proposalId, proposals.id))
    .leftJoin(mergeRuns, eq(mergeRuns.proposalId, proposals.id))
    .where(
      pageAfter(kind, cursor, or(eq(proposals.state, "open"), isNotNull(mergeRuns.proposalId))),
    )
    .orderBy(desc(proposals.id))
    .limit(PAGE_ROWS);
}

type MergePageRow = Awaited<ReturnType<typeof mergePage>>[number];

export function mergeProposal<Kind extends MergeKind>(kind: Kind) {
  return {
    stage: MERGE[kind].stage,
    accept: (ports: Parameters<typeof acceptMerge>[0], id: number, shown: ShownLibrary) =>
      acceptMerge(ports, id, kind, shown),
    page: (db: Database, cursor: number | null) => mergePage(kind, db, cursor),
    pageEntry: (row: Readonly<MergePageRow>) => ({
      id: row.id,
      kind,
      state: row.state,
      reason: row.reason,
      failedRuns: row.failedRuns,
      from: { id: row.fromId, name: row.fromName, items: row.fromItems },
      into: { id: row.intoId, name: row.intoName, items: row.intoItems },
    }),
    weekly: modelCheck(kind),
  };
}
