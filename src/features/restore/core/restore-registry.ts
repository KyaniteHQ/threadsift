import { getTableName, is } from "drizzle-orm";
import { SQLiteBaseInteger, SQLiteTable, getTableConfig } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { ARTICLE_KIND, KINDS, SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import { XAttributionSchema } from "../../../core/contract/x-attribution.ts";
import type { Singleton } from "../../../core/kernel/backup-table-types.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Rewrite } from "../../../core/kernel/restore-rewrites.ts";
import * as schema from "../../../core/kernel/schema.ts";
import { cellOf, isAbsent, optionalCellOf, validPage } from "./restore-cells.ts";
import { isRestorableFile, isRestorableImageRoute, isStorableFile } from "./restore-file-keys.ts";
import type { Row } from "./restore-lines.ts";

type LeftOutColumnDefault = string | number | null;

interface ColumnSpec {
  readonly name: string;
  readonly cell: z.ZodType;
}

export interface TableSpec {
  readonly name: string;
  readonly table: SQLiteTable;
  readonly columns: ReadonlyArray<ColumnSpec>;
  readonly optional: ReadonlyArray<ColumnSpec>;
  readonly defaults: Readonly<Record<string, LeftOutColumnDefault>>;
  readonly rewrites: Readonly<Record<string, Rewrite>>;
  readonly parents: ReadonlyArray<
    Readonly<{
      table: string;
      columns: ReadonlyArray<string>;
      parentColumns: ReadonlyArray<string>;
    }>
  >;
  readonly optionalTopic: string | null;
  readonly autoIncrement: boolean;
  readonly singleton: Singleton | null;
  readonly rebuiltInto: ReadonlyArray<SQLiteTable>;
}

type TablesByName = Readonly<ReadonlyMap<string, SQLiteTable>>;

const Literal = z.union([z.number(), z.string(), z.boolean().transform((flag) => (flag ? 1 : 0))]);

function tablesByName(): TablesByName {
  const found = new Map<string, SQLiteTable>();

  for (const value of Object.values(schema)) {
    if (is(value, SQLiteTable)) found.set(getTableName(value), value);
  }

  return found;
}

function defaultValueOf(
  column: Readonly<{ notNull: boolean; default: unknown }>,
): LeftOutColumnDefault | undefined {
  const literal = Literal.safeParse(column.default);

  if (literal.success) return literal.data;

  return column.notNull ? undefined : null;
}

function defaultsOf(
  name: string,
  columns: ReadonlyArray<Readonly<{ name: string; notNull: boolean; default: unknown }>>,
  exported: ReadonlyArray<string>,
) {
  return Object.fromEntries(
    columns.flatMap((column) => {
      if (exported.includes(column.name)) return [];

      const defaultValue = defaultValueOf(column);

      if (defaultValue !== undefined) return [[column.name, defaultValue] as const];

      throw new Error(`${name}.${column.name} is left out of a backup and has no default`);
    }),
  );
}

function rebuiltIntoOf(schemaTables: TablesByName, name: string, names: ReadonlyArray<string>) {
  return names.map((target) => {
    const found = schemaTables.get(target);

    if (found === undefined) {
      throw new Error(`${name} is rebuilt into ${target}, which the schema lacks`);
    }

    return found;
  });
}

function specOf(schemaTables: TablesByName, name: string, table: SQLiteTable): TableSpec {
  const { columns, foreignKeys } = getTableConfig(table);
  const exported = backupTable(name);

  const listed = exported.columns.map((column) => {
    const found = columns.find((held) => held.name === column);

    if (found === undefined) throw new Error(`${name} has no column ${column}`);

    return {
      name: column,
      cell: cellOf(name, found),
    };
  });

  return {
    name,
    table,
    columns: listed,
    optional: (exported.optional ?? []).map((column) => ({
      name: column,
      cell: optionalCellOf(name, column),
    })),
    defaults: defaultsOf(name, columns, exported.columns),
    rewrites: exported.rewrites ?? {},
    parents: foreignKeys.map((key) => {
      const reference = key.reference();

      return {
        table: getTableName(reference.foreignTable),
        columns: reference.columns.map((column) => column.name),
        parentColumns: reference.foreignColumns.map((column) => column.name),
      };
    }),
    optionalTopic:
      foreignKeys
        .map((key) => key.reference())
        .find(
          ({ foreignTable, columns: [column] }) =>
            foreignTable === schema.topics &&
            column?.name === schema.items.topicId.name &&
            !column.notNull,
        )?.columns[0]?.name ?? null,
    autoIncrement: columns.some(
      (column) => column.primary && is(column, SQLiteBaseInteger) && column.autoIncrement,
    ),
    singleton: exported.singleton ?? null,
    rebuiltInto: rebuiltIntoOf(schemaTables, name, exported.rebuiltInto ?? []),
  };
}

function ordered(parents: Readonly<Record<string, ReadonlyArray<string>>>): ReadonlyArray<string> {
  const order: Array<string> = [];

  const visit = (name: string): void => {
    if (order.includes(name)) return;

    for (const parent of parents[name] ?? []) {
      if (Object.hasOwn(parents, parent) && parent !== name) visit(parent);
    }

    order.push(name);
  };

  for (const name of Object.keys(parents)) visit(name);

  return order;
}

function buildRegistry() {
  const held = tablesByName();

  const specs = new Map(
    Object.keys(BACKUP_TABLES).map((name) => {
      const table = held.get(name);

      if (table === undefined) throw new Error(`The schema has no table ${name}`);

      return [name, specOf(held, name, table)] as const;
    }),
  );

  const parents = Object.fromEntries(
    Array.from(specs, ([name, spec]) => [name, spec.parents.map(({ table }) => table)]),
  );

  return { specs, order: ordered(parents) };
}

const REGISTRY = buildRegistry();

export const RESTORE_ORDER: ReadonlyArray<string> = REGISTRY.order;

export const RESTORE_TABLES: ReadonlyArray<string> = Array.from(REGISTRY.specs.keys());

export function tableSpec(name: string): TableSpec | undefined {
  return REGISTRY.specs.get(name);
}

type LineVerdict = "valid" | "unknown-column" | "missing-column" | "format";

const COLUMNS_OF_ANOTHER_BUILD = {
  missing: new Set([
    `items.${schema.items.resurfacedOn.name}`,
    `items.${schema.items.readToEnd.name}`,
  ]),
  extra: new Set(["items.read_state"]),
};

function isOfAnotherBuild(
  kind: keyof typeof COLUMNS_OF_ANOTHER_BUILD,
  table: string,
  column: string,
): boolean {
  return COLUMNS_OF_ANOTHER_BUILD[kind].has(`${table}.${column}`);
}

function columnsVerdict(spec: Readonly<TableSpec>, row: Readonly<Row>): LineVerdict {
  const held = new Set([...spec.columns, ...spec.optional].map(({ name }) => name));

  if (
    Object.keys(row).some(
      (column) => !held.has(column) && !isOfAnotherBuild("extra", spec.name, column),
    )
  ) {
    return "unknown-column";
  }

  const missing = spec.columns.filter(({ name }) => !Object.hasOwn(row, name));

  return missing.every(({ name }) => isOfAnotherBuild("missing", spec.name, name))
    ? "valid"
    : "missing-column";
}

const FILE_REFERENCES = {
  items: { key: "post_text_key", owner: "id", kind: "post-text" },
  media: { key: "file_key", owner: "item_id", kind: "image" },
} as const;

function validFileReference(table: string, row: Readonly<Row>, storable: boolean): boolean {
  const attribution = row["x_attribution"];
  if (table === "threads" && attribution !== undefined && attribution !== null) {
    const raw = z.string().safeParse(attribution);
    const profiles = raw.success ? parsedJson(XAttributionSchema, raw.data) : null;
    return (
      row["source"] === "x" &&
      profiles !== null &&
      Object.values(profiles).every(
        ({ picture }) =>
          picture === null || isRestorableImageRoute(picture, Number(row["item_id"])),
      )
    );
  }
  if (table !== "items" && table !== "media") return true;
  const { key, owner, kind } = FILE_REFERENCES[table];
  const value = row[key];
  if (value === null) return true;
  const parsed = z.string().safeParse(value);
  const valid = storable ? isStorableFile : isRestorableFile;
  return parsed.success && valid(parsed.data, kind, String(row[owner]));
}

const ItemKind = z.enum(KINDS);

function validItem(row: Readonly<Row>): boolean {
  const kind = ItemKind.safeParse(row["kind"]);
  return (
    validPage(row) &&
    kind.success &&
    SOURCE_OF_KIND[kind.data] === row["source"] &&
    (row["article_words"] === null || kind.data === ARTICLE_KIND) &&
    (row["post_text"] === null || row["post_text_key"] === null)
  );
}

export function lineVerdict(
  spec: Readonly<TableSpec>,
  row: Readonly<Row>,
  storable: boolean,
): LineVerdict {
  const verdict = columnsVerdict(spec, row);

  if (verdict !== "valid") return verdict;

  return spec.columns.every(({ name, cell }) => cell.safeParse(row[name] ?? null).success) &&
    spec.optional.every(
      ({ name, cell }) => isAbsent(row[name]) || cell.safeParse(row[name]).success,
    ) &&
    (spec.name !== "items" || validItem(row)) &&
    validFileReference(spec.name, row, storable)
    ? "valid"
    : "format";
}
