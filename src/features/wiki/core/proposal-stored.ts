import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { JobWrites } from "../../../core/kernel/job-outcome.ts";
import { MERGE } from "./merge-kinds.ts";
import { insertedProposals } from "./proposal-lifecycle.ts";
import type { Sent } from "./proposal-sent.ts";
import { keptMerges } from "./proposal-task.ts";
import type { ProposalsResult } from "./proposal-task.ts";
import { storedField } from "./weekly-kind.ts";

function stillNamed(kind: MergeKind, id: Readonly<SQLWrapper>, name: Readonly<SQLWrapper>): SQL {
  const { table } = MERGE[kind];

  return sql`exists (select 1 from ${table} where ${table.id} = ${id} and ${table.name} = ${name})`;
}

function proposedPair(kind: MergeKind, first: Readonly<SQLWrapper>, second: Readonly<SQLWrapper>) {
  const { subject, from, into } = MERGE[kind];

  return sql`exists (select 1 from ${subject} where min(${from}, ${into}) = min(${first}, ${second}) and max(${from}, ${into}) = max(${first}, ${second}))`;
}

export function storedMerges(
  db: Database,
  kind: MergeKind,
  { names }: Sent,
  merges: ProposalsResult["merges"],
): JobWrites {
  if (merges.length === 0) return [];

  const sentName = new Map(names.map(({ id, name }) => [id, name]));
  const rows = keptMerges(merges).map(({ from, into, reason }) => ({
    from,
    into,
    reason,
    fromName: sentName.get(from),
    intoName: sentName.get(into),
  }));
  const from = storedField("from");
  const into = storedField("into");

  return insertedProposals(db, kind, Date.now(), {
    reason: storedField("reason"),
    subjects: MERGE[kind].subjects(from, into),
    from: sql`json_each(${JSON.stringify(rows)}) as stored`,
    where: sql`${stillNamed(kind, from, storedField("fromName"))} and ${stillNamed(kind, into, storedField("intoName"))} and not ${proposedPair(kind, from, into)}`,
    order: sql`stored.key`,
  });
}
