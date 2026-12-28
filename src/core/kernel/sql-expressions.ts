import { inArray as isListed, notInArray as isNotListed, sql } from "drizzle-orm";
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

type MemberOf<Left> = Left extends { _: { data: infer Data } }
  ? Data
  : Left extends { _: { type: infer Data } }
    ? Data
    : unknown;

// oxlint-disable-next-line typescript/ban-types, typescript/no-empty-object-type -- only `{}` is assignable to the record of an open key set and to none with written keys.
type NoKeys = {};

interface OpenList {
  readonly "a list of any length goes through among()": never;
}

type WrittenOut<Values extends ReadonlyArray<unknown>> = number extends Values["length"]
  ? NoKeys extends Record<Extract<Values[number], PropertyKey>, true>
    ? OpenList
    : unknown
  : unknown;

export function inArray(column: SQLWrapper, rows: SQLWrapper): SQL;
export function inArray<
  Left extends SQLWrapper,
  const Values extends ReadonlyArray<MemberOf<Left>>,
>(column: Left, values: Values & WrittenOut<Values>): SQL;
export function inArray(column: SQLWrapper, values: SQLWrapper | Array<unknown>): SQL {
  return isListed(column, values);
}

export function notInArray(column: SQLWrapper, rows: SQLWrapper): SQL;
export function notInArray<
  Left extends SQLWrapper,
  const Values extends ReadonlyArray<MemberOf<Left>>,
>(column: Left, values: Values & WrittenOut<Values>): SQL;
export function notInArray(column: SQLWrapper, values: SQLWrapper | Array<unknown>): SQL {
  return isNotListed(column, values);
}

export function columnAs<Column extends SQLiteColumn>(column: Column, name: string) {
  return sql`${column}`.mapWith(column).as(name);
}

export function onlyWhen(own: Readonly<SQLWrapper>, onlyIf: Readonly<SQLWrapper>): SQL {
  return sql`(${own}) and (${onlyIf})`;
}
