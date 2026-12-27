import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { DAY_MS } from "../contract/time-units.ts";

export const DATABASE_NOW = sql<number>`cast(round((julianday('now') - 2440587.5) * 86400000) as integer)`;

const DAY = sql.raw(String(DAY_MS));

export const DATABASE_DAY = sql<number>`(${DATABASE_NOW} / ${DAY} * ${DAY})`;

export function longAgo(time: Readonly<SQLWrapper>, spanMs: number, now: number) {
  return sql`(${time} <= ${now - spanMs} or ${time} > ${now + spanMs})`;
}

export function keptLongEnough(time: Readonly<SQLWrapper>, spanMs: number, now: number) {
  return sql`${time} < ${now - spanMs}`;
}

export function amongJson(column: Readonly<SQLWrapper>, json: string) {
  return sql`${column} in (select value from json_each(${json}))`;
}

export function listText(values: ReadonlyArray<number | string>): string {
  return JSON.stringify(values);
}

export function among(column: Readonly<SQLWrapper>, values: ReadonlyArray<number | string>) {
  return amongJson(column, listText(values));
}

export function columnAs<Column extends SQLiteColumn>(column: Column, name: string) {
  return sql`${column}`.mapWith(column).as(name);
}

export function onlyWhen(own: Readonly<SQLWrapper>, onlyIf: Readonly<SQLWrapper>): SQL {
  return sql`(${own}) and (${onlyIf})`;
}
