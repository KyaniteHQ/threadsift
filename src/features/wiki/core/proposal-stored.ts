import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { JobWrites } from "../../../core/kernel/job-outcome.ts";
import { MERGE } from "./merge-kinds.ts";
import { pairKey } from "./proposal-candidates.ts";
import { insertedProposals } from "./proposal-lifecycle.ts";
import type { Sent } from "./proposal-sent.ts";
import type { ProposalsResult } from "./proposal-task.ts";
import { storedField } from "./weekly-kind.ts";

type Merges = ProposalsResult["merges"];

interface Pair {
  readonly low: number;
  readonly high: number;
}

function declinedOf(sent: Sent, merges: Merges): ReadonlyArray<Pair> {
  const merged = new Set(merges.map(({ from, into }) => pairKey(from, into)));

  return sent.flatMap(({ low, high }) =>
    merged.has(pairKey(low.id, high.id)) ? [] : [{ low: low.id, high: high.id }],
  );
}

export function sentExist(kind: MergeKind, sent: Sent): SQL {
  const ids = JSON.stringify(sent.flatMap(({ low, high }) => [low.id, high.id]));
  const { table } = MERGE[kind];

  return sql`not exists (select 1 from json_each(${ids}) as wanted where not exists (select 1 from ${table} where ${table.id} = wanted.value))`;
}

function proposedPair(kind: MergeKind, first: Readonly<SQLWrapper>, second: Readonly<SQLWrapper>) {
  const { subject, from, into } = MERGE[kind];

  return sql`exists (select 1 from ${subject} where min(${from}, ${into}) = min(${first}, ${second}) and max(${from}, ${into}) = max(${first}, ${second}))`;
}

function declinedPair(kind: MergeKind, first: Readonly<SQLWrapper>, second: Readonly<SQLWrapper>) {
  const { declined } = MERGE[kind];

  return sql`exists (select 1 from ${declined} where ${declined.lowId} = min(${first}, ${second}) and ${declined.highId} = max(${first}, ${second}))`;
}

function proposedMerges(db: Database, kind: MergeKind, merges: Merges): JobWrites {
  if (merges.length === 0) return [];

  const from = storedField("from");
  const into = storedField("into");

  return insertedProposals(db, kind, Date.now(), {
    reason: storedField("reason"),
    subjects: MERGE[kind].subjects(from, into),
    from: sql`json_each(${JSON.stringify(merges)}) as stored`,
    where: sql`not ${proposedPair(kind, from, into)} and not ${declinedPair(kind, from, into)}`,
    order: sql`stored.key`,
  });
}

function declinedPairs(db: Database, kind: MergeKind, pairs: ReadonlyArray<Pair>): JobWrites {
  if (pairs.length === 0) return [];

  const { declined } = MERGE[kind];
  const low = storedField<number>("low");
  const high = storedField<number>("high");

  return [
    db
      .insert(declined)
      .select(
        db
          .select({ lowId: low.as("low_id"), highId: high.as("high_id") })
          .from(sql`json_each(${JSON.stringify(pairs)}) as stored`)
          .where(sql`not ${proposedPair(kind, low, high)}`),
      )
      .onConflictDoNothing(),
  ];
}

export function storedMerges(db: Database, kind: MergeKind, sent: Sent, merges: Merges): JobWrites {
  return [
    ...proposedMerges(db, kind, merges),
    ...declinedPairs(db, kind, declinedOf(sent, merges)),
  ];
}
