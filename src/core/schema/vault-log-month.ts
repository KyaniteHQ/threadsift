import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

export type LogMonth = number & { readonly __brand: "LogMonth" };

const LAST_LOG_MONTH = 999_912;
const LOG_MONTH_FILE = /^(\d{4})-(0[1-9]|1[0-2])\.md$/u;

export function isLogMonth(value: number): value is LogMonth {
  const month = value % 100;

  return (
    Number.isInteger(value) && value >= 1 && value <= LAST_LOG_MONTH && month >= 1 && month <= 12
  );
}

export function isLogMonthColumn(column: Readonly<SQLWrapper>) {
  return sql`${column} between 1 and ${sql.raw(String(LAST_LOG_MONTH))} and ${column} % 100 between 1 and 12`;
}

export function logMonthAt(at: number): LogMonth {
  const date = new Date(at);
  const month = date.getUTCFullYear() * 100 + date.getUTCMonth() + 1;

  if (!isLogMonth(month)) throw new RangeError("The time is outside the years a log month names");

  return month;
}

export function logMonthColumn(at: Readonly<SQLWrapper>) {
  return sql<number>`cast(strftime('%Y%m', ${at} / 1000.0, 'unixepoch') as integer)`;
}

export function logMonthName(month: LogMonth): string {
  const digits = String(month).padStart(6, "0");
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

export function logMonthFile(month: LogMonth): string {
  return `${logMonthName(month)}.md`;
}

export function logMonthOfFile(name: string): LogMonth | null {
  const match = LOG_MONTH_FILE.exec(name);
  if (match === null) return null;
  const month = Number(`${match[1]}${match[2]}`);

  return isLogMonth(month) ? month : null;
}

export function logMonthRange(month: LogMonth) {
  const start = Date.parse(`${logMonthName(month)}-01T00:00:00.000Z`);
  const next = new Date(start);
  const end = next.setUTCMonth(next.getUTCMonth() + 1);
  return { start, end };
}
