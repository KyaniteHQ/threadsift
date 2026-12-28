import { getTableConfig } from "drizzle-orm/sqlite-core";

import type { ChangeTrigger, RowAlias, RowEvent } from "../../../core/schema/change-trigger.ts";
import { CHANGE_SOURCES, changeLoggingTable } from "./library-changes.ts";
import type { ChangeSource, Logged } from "./library-changes.ts";

const EXPORTING = "EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running')";

function cells(row: RowAlias, columns: ReadonlyArray<string>): ReadonlyArray<string> {
  return columns.map((column) => `${row}.\`${column}\``);
}

function nullableOf(table: string, columns: ReadonlyArray<string>): ReadonlyArray<string> {
  const held = new Map(
    getTableConfig(changeLoggingTable(table)).columns.map((column) => [column.name, column]),
  );

  return columns.filter((name) => {
    const column = held.get(name);

    if (column === undefined) throw new Error(`${table} has no column ${name}`);

    return !column.notNull && !column.primary;
  });
}

const LOG = "INSERT INTO `library_changes` (`table_name`, `row_key`)";

function logged(
  table: string,
  { subject, columns, sharing }: Readonly<Logged>,
  row: RowAlias,
  conditions: ReadonlyArray<string>,
): string {
  if (sharing !== undefined) {
    const sharers = [`\`${sharing}\` = ${row}.\`${sharing}\``, ...conditions];

    return `${LOG} SELECT '${subject}', json_array(${columns.map((column) => `\`${column}\``).join(", ")}) FROM \`${table}\` WHERE ${sharers.join(" AND ")} ORDER BY rowid;`;
  }

  const present = nullableOf(table, columns).map((column) => `${row}.\`${column}\` IS NOT NULL`);
  const where = [...present, ...conditions];

  return `${LOG} SELECT '${subject}', json_array(${cells(row, columns).join(", ")})${where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`};`;
}

function moved(columns: ReadonlyArray<string>): string {
  const differs = columns.map((column) => `OLD.\`${column}\` IS NOT NEW.\`${column}\``);

  return differs.length === 1 ? (differs[0] ?? "") : `(${differs.join(" OR ")})`;
}

function updateStatements(table: string, log: Readonly<Logged>): ReadonlyArray<string> {
  if (log.addedOnly) return [logged(table, log, "NEW", [moved(log.columns)])];

  const left = log.sharing === undefined ? log.columns : [log.sharing];

  return [logged(table, log, "NEW", []), logged(table, log, "OLD", [moved(left)])];
}

function trigger(
  { table, updates }: Readonly<ChangeSource>,
  event: RowEvent,
  statements: ReadonlyArray<string>,
): ChangeTrigger {
  const name = `library_changes_${table}_${event}`;
  const fired =
    event === "update" && updates !== undefined
      ? `UPDATE OF \`${updates.of}\``
      : event.toUpperCase();
  const when = event === "update" && updates !== undefined ? ` AND ${updates.when}` : "";

  return {
    name,
    table,
    sql: `CREATE TRIGGER \`${name}\` AFTER ${fired} ON \`${table}\` WHEN ${EXPORTING}${when} BEGIN\n${statements.map((statement) => `\t${statement}`).join("\n")}\nEND`,
  };
}

function triggersOf(source: Readonly<ChangeSource>): ReadonlyArray<ChangeTrigger> {
  const { table, logs } = source;
  const kept = logs.filter(({ addedOnly }) => !addedOnly);

  return [
    trigger(
      source,
      "insert",
      logs.map((log) => logged(table, log, "NEW", [])),
    ),
    trigger(
      source,
      "update",
      source.updates === undefined
        ? logs.flatMap((log) => updateStatements(table, log))
        : logs.map((log) => logged(table, log, "NEW", [])),
    ),
    trigger(
      source,
      "delete",
      kept.map((log) => logged(table, log, "OLD", [])),
    ),
  ];
}

export function libraryChangeTriggers(
  tables: ReadonlyArray<string> = CHANGE_SOURCES.map(({ table }) => table),
): ReadonlyArray<ChangeTrigger> {
  return tables.flatMap((table) => {
    const source = CHANGE_SOURCES.find((held) => held.table === table);

    if (source === undefined) throw new Error(`${table} logs no library change`);

    return triggersOf(source);
  });
}
