import { desc, eq } from "drizzle-orm";

import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { ShownLibrary } from "../../../core/kernel/library-identity.ts";
import { proposals } from "../../../core/kernel/schema.ts";
import { acceptMerge } from "./merge-accept.ts";
import { MERGE, mergeSide } from "./merge-kinds.ts";
import type { MergeKindSpec } from "./merge-unit.ts";
import { HEAD_COLUMNS, PAGE_ROWS, listedAfter } from "./proposal-rows.ts";
import { modelCheck } from "./weekly-check.ts";

function mergePage(kind: MergeKind, db: Database, cursor: number | null) {
  const spec: MergeKindSpec = MERGE[kind];
  const from = mergeSide(spec, "from");
  const into = mergeSide(spec, "into");

  return db
    .select({
      ...HEAD_COLUMNS,
      fromId: from.id,
      fromName: from.name,
      fromItems: from.items,
      intoId: into.id,
      intoName: into.name,
      intoItems: into.items,
    })
    .from(proposals)
    .innerJoin(spec.subject, eq(spec.subject.proposalId, proposals.id))
    .where(listedAfter(kind, cursor))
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
      reason: row.reason ?? "",
      failedRuns: row.failedRuns,
      from: { id: row.fromId, name: row.fromName, items: row.fromItems },
      into: { id: row.intoId, name: row.intoName, items: row.intoItems },
    }),
    weekly: modelCheck(kind),
  };
}
