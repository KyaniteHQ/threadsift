import { sql } from "drizzle-orm";
import { check, integer, sqliteTable } from "drizzle-orm/sqlite-core";

export const REFUSALS = ["write", "restore", "outcome", "budget"] as const;

export type Refusal = (typeof REFUSALS)[number];

export const REFUSED_AS: Readonly<Record<Refusal, number>> = {
  write: 0,
  restore: 2,
  outcome: 3,
  budget: 4,
};

export const refusedAs = (refusal: Refusal) => sql.raw(String(REFUSED_AS[refusal]));

export const guards = sqliteTable(
  "guards",
  {
    ok: integer("ok").notNull(),
  },
  (table) =>
    REFUSALS.map((refusal) =>
      check(`guards_${refusal}`, sql`${table.ok} <> ${refusedAs(refusal)}`),
    ),
);
