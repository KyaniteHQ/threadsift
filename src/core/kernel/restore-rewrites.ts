import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

export type Extract = (column: string) => SQL;

export type Rewrite = (get: Extract) => SQL;

function unlessAccepting(column: string): Rewrite {
  return (get) => sql`case when ${get("state")} = 'accepting' then null else ${get(column)} end`;
}

export const ITEM_REWRITES = {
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
