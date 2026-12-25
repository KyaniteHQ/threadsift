import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { MERGE_KINDS } from "../../../core/contract/proposal-contract.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { pins } from "../../../core/schema/schema.ts";
import { MERGE } from "./merge-kinds.ts";
import { reopenedMerges, resumedMerge } from "./proposal-lifecycle.ts";
import { restoredOverviews } from "./topic-departure.ts";

function mergePinned(kind: MergeKind): SQL {
  const { table, from, into, pin } = MERGE[kind];

  return sql`exists (select 1 from ${pins} join ${table} on ${table.key} = ${pins.fromKey} where ${pins.kind} = ${kind} and ${table.id} = ${from} and ${pin.column} = ${into})`;
}

export function restoredWiki(db: Database) {
  return [
    ...MERGE_KINDS.map((kind) => resumedMerge(db, kind, mergePinned(kind))),
    reopenedMerges(db),
    restoredOverviews(db),
  ];
}
