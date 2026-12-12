import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { JobKind } from "../contract/job-contract.ts";
import { OPEN_WORK_FIELD } from "../contract/open-work.ts";

export type Extract = (column: string) => SQL;

export type Rewrite = (get: Extract) => SQL;

function unlessAccepting(column: string): Rewrite {
  return (get) => sql`case when ${get("state")} = 'accepting' then null else ${get(column)} end`;
}

function interrupted(get: Extract, kinds: ReadonlyArray<JobKind>): SQL {
  const held = sql`',' || coalesce(${get(OPEN_WORK_FIELD)}, '') || ','`;

  return sql.join(
    kinds.map((kind) => sql`instr(${held}, ${`,${kind},`}) > 0`),
    sql` or `,
  );
}

function failedWhen(column: string, kinds: ReadonlyArray<JobKind>): Rewrite {
  return (get) =>
    sql`case when ${get(column)} is null and (${interrupted(get, kinds)}) then 'gave-up' else ${get(column)} end`;
}

export const ITEM_REWRITES = {
  reason: failedWhen("reason", ["fetch", "x_verify"]),
  digest_failure: failedWhen("digest_failure", ["digest"]),
  read_to_end: (get) =>
    sql`coalesce(${get("read_to_end")}, coalesce(${get("reading_progress")} = 100, 0))`,
} satisfies Readonly<Record<string, Rewrite>>;

export const PROPOSAL_REWRITES = {
  state: (get) => sql`case ${get("state")} when 'accepting' then 'open' else ${get("state")} end`,
  cursor: unlessAccepting("cursor"),
  moved: unlessAccepting("moved"),
  unit_revision: unlessAccepting("unit_revision"),
  failed_runs: unlessAccepting("failed_runs"),
} satisfies Readonly<Record<string, Rewrite>>;
