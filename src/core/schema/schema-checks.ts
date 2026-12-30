import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

export function literal(text: string) {
  return sql.raw(`'${text}'`);
}

export function listed(values: ReadonlyArray<string>) {
  return sql.raw(values.map((value) => `'${value}'`).join(", "));
}

export function jsonArray(column: Readonly<SQLWrapper>) {
  return sql`case when json_valid(${column}) then json_type(${column}) = 'array' else 0 end`;
}

export function caseOf(subject: Readonly<SQLWrapper>, results: Readonly<Record<string, string>>) {
  const branches = Object.entries(results).map(([value, result]) =>
    sql.raw(`when '${value}' then '${result}'`),
  );

  return sql`case ${subject} ${sql.join(branches, sql` `)} end`;
}

export class UninitializedDatabase extends Error {
  constructor(table: string) {
    super(`Database was not initialized by the migration: ${table} seed row is missing`);
    this.name = "UninitializedDatabase";
  }
}
