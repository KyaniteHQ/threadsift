import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { CHANGES_STREAM, ITEM_FILES_STREAM } from "../../../core/contract/export-contract.ts";
import {
  OPEN_WORK_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import { capturedAddressOf, capturedPageOf } from "../../../core/kernel/captured-page.ts";
import { openItemJobKinds } from "../../../core/kernel/job-rows.ts";

export type RecordRow = Readonly<Record<string, string | number | null>>;

const FIRST_TABLES = ["topics", "tags"] as const;

export const CARRIED_TABLES = Object.entries(BACKUP_TABLES).flatMap(([table, spec]) =>
  spec.scope !== "per-item" && spec.scope !== "whole-table"
    ? [{ table, parent: spec.scope.carriedBy, column: spec.scope.column, columns: spec.columns }]
    : [],
);

export function carriedBy(table: string) {
  return CARRIED_TABLES.find(({ parent }) => parent === table);
}

export function optionalOf(table: string): ReadonlyArray<string> {
  return backupTable(table).optional ?? [];
}

const READ_FOR_THE_ITEM = {
  [OPEN_WORK_FIELD]: openItemJobKinds,
  [PENDING_PAGE_FIELD]: capturedPageOf,
  [PENDING_PAGE_ADDRESS_FIELD]: capturedAddressOf,
};

export function readOf(name: string) {
  return Object.entries(READ_FOR_THE_ITEM).find(([field]) => field === name)?.[1];
}

export function itemIdOf(table: string): SQL {
  return sql`${sql.identifier(table)}.${sql.identifier("id")}`;
}

export function optionalSelect(table: string): SQL {
  return sql.join(
    optionalOf(table).map((name) => {
      const read = readOf(name);

      return read === undefined
        ? sql`, ${sql.identifier(name)}`
        : sql`, ${read(itemIdOf(table))} as ${sql.identifier(name)}`;
    }),
    sql``,
  );
}

export const STREAMS: ReadonlyArray<string> = [
  ...FIRST_TABLES,
  ...Object.keys(BACKUP_TABLES).filter(
    (name) =>
      !CARRIED_TABLES.some(({ table }) => table === name) &&
      !FIRST_TABLES.some((first) => first === name),
  ),
  ITEM_FILES_STREAM,
  CHANGES_STREAM,
];

export function columnsOf(table: string): ReadonlyArray<string> {
  return backupTable(table).columns;
}

const recordStreams = STREAMS.flatMap((name) => {
  const carried = carriedBy(name);
  return carried === undefined ? [name] : [name, carried.table];
});

export const STREAM_LIST = recordStreams
  .map((name) => {
    if (name === ITEM_FILES_STREAM) return name;

    return name === CHANGES_STREAM
      ? `${name}@1`
      : `${name}(${[...columnsOf(name), ...optionalOf(name)].join(" ")})`;
  })
  .join(",");
