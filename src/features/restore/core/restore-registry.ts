import { getTableName, is } from "drizzle-orm";
import { SQLiteBaseInteger, SQLiteTable, getTableConfig } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { isImageRouteOf, isItemFile } from "../../../core/contract/file-keys.ts";
import { ARTICLE_KIND, KINDS, SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import {
  ArticleWordsSchema,
  DigestFailureSchema,
  ReadingProgressSchema,
} from "../../../core/contract/item-wire.ts";
import { XAttributionSchema } from "../../../core/contract/x-attribution.ts";
import { BACKUP_TABLES, type Singleton, backupTable } from "../../../core/kernel/backup-tables.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Rewrite } from "../../../core/kernel/restore-rewrites.ts";
import * as schema from "../../../core/kernel/schema.ts";
import type { Row } from "./restore-lines.ts";

type LeftOutColumnDefault = string | number | null;

interface ColumnSpec {
  readonly name: string;
  readonly cell: z.ZodType;
}

export interface TableSpec {
  readonly name: string;
  readonly table: SQLiteTable;
  readonly columns: readonly ColumnSpec[];
  readonly defaults: Readonly<Record<string, LeftOutColumnDefault>>;
  readonly rewrites: Readonly<Record<string, Rewrite>>;
  readonly parents: readonly Readonly<{
    table: string;
    columns: readonly string[];
    parentColumns: readonly string[];
  }>[];
  readonly optionalTopic: string | null;
  readonly autoIncrement: boolean;
  readonly singleton: Singleton | null;
  readonly rebuiltInto: readonly SQLiteTable[];
}

type TablesByName = Readonly<ReadonlyMap<string, SQLiteTable>>;

const Literal = z.union([z.number(), z.string(), z.boolean().transform((flag) => (flag ? 1 : 0))]);

function isJson(text: string): boolean {
  try {
    JSON.parse(text);

    return true;
  } catch {
    return false;
  }
}

const Names = z.array(z.string()).optional();

function valueOf(name: string, columnType: string, values: readonly string[]): z.ZodType {
  switch (columnType) {
    case "SQLiteInteger":
      return z.number().int();
    case "SQLiteBoolean":
      return z.union([z.literal(0), z.literal(1)]);
    case "SQLiteTextJson":
      return z.string().refine((text) => isJson(text));
    case "SQLiteText":
      return values.length === 0 ? z.string() : z.string().refine((text) => values.includes(text));
    default:
      throw new Error(`Column ${name} has the type ${columnType}, which a restore does not read`);
  }
}

const CELL_OVERRIDES: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  [`items.${schema.items.articleWords.name}`, ArticleWordsSchema],
  [`items.${schema.items.digestFailure.name}`, DigestFailureSchema],
  [`items.${schema.items.readingProgress.name}`, ReadingProgressSchema],
]);

function cellOf(
  table: string,
  column: Readonly<{ name: string; columnType: string; notNull: boolean; enumValues: unknown }>,
) {
  const cell =
    CELL_OVERRIDES.get(`${table}.${column.name}`) ??
    valueOf(column.name, column.columnType, Names.parse(column.enumValues) ?? []);

  return column.notNull ? cell : cell.nullable();
}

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
  columns: readonly Readonly<{ name: string; notNull: boolean; default: unknown }>[],
  exported: readonly string[],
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

function rebuiltIntoOf(schemaTables: TablesByName, name: string, names: readonly string[]) {
  return names.map((target) => {
    const found = schemaTables.get(target);

    if (found === undefined)
      throw new Error(`${name} is rebuilt into ${target}, which the schema lacks`);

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

function ordered(parents: Readonly<Record<string, readonly string[]>>): readonly string[] {
  const order: string[] = [];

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

export const RESTORE_ORDER: readonly string[] = REGISTRY.order;

export const RESTORE_TABLES: readonly string[] = Array.from(REGISTRY.specs.keys());

export function tableSpec(name: string): TableSpec | undefined {
  return REGISTRY.specs.get(name);
}

type LineVerdict = "valid" | "unknown-column" | "missing-column" | "format";

const LEFT_OUT_BY_EARLIER_BUILD = `items.${schema.items.readingProgress.name}`;

function columnsVerdict(spec: Readonly<TableSpec>, row: Readonly<Row>): LineVerdict {
  const held = new Set(spec.columns.map(({ name }) => name));

  if (Object.keys(row).some((column) => !held.has(column))) return "unknown-column";

  const missing = spec.columns.filter(({ name }) => !Object.hasOwn(row, name));

  return missing.every(({ name }) => `${spec.name}.${name}` === LEFT_OUT_BY_EARLIER_BUILD)
    ? "valid"
    : "missing-column";
}

const FILE_REFERENCES = {
  items: { key: "post_text_key", owner: "id", kind: "post-text" },
  media: { key: "file_key", owner: "item_id", kind: "image" },
} as const;

function validFileReference(table: string, row: Readonly<Row>): boolean {
  const attribution = row["x_attribution"];
  if (table === "threads" && attribution !== undefined && attribution !== null) {
    const raw = z.string().safeParse(attribution);
    const profiles = raw.success ? parsedJson(XAttributionSchema, raw.data) : null;
    return (
      row["source"] === "x" &&
      profiles !== null &&
      Object.values(profiles).every(
        ({ picture }) => picture === null || isImageRouteOf(picture, Number(row["item_id"])),
      )
    );
  }
  if (table !== "items" && table !== "media") return true;
  const { key, owner, kind } = FILE_REFERENCES[table];
  const value = row[key];
  if (value === null) return true;
  const parsed = z.string().safeParse(value);
  return parsed.success && isItemFile(parsed.data, kind, String(row[owner]));
}

const ItemKind = z.enum(KINDS);

function validItem(row: Readonly<Row>): boolean {
  const kind = ItemKind.safeParse(row["kind"]);
  return (
    kind.success &&
    SOURCE_OF_KIND[kind.data] === row["source"] &&
    (row["article_words"] === null || kind.data === ARTICLE_KIND) &&
    (row["post_text"] === null || row["post_text_key"] === null)
  );
}

export function lineVerdict(spec: Readonly<TableSpec>, row: Readonly<Row>): LineVerdict {
  const verdict = columnsVerdict(spec, row);

  if (verdict !== "valid") return verdict;

  return spec.columns.every(({ name, cell }) => cell.safeParse(row[name] ?? null).success) &&
    (spec.name !== "items" || validItem(row)) &&
    validFileReference(spec.name, row)
    ? "valid"
    : "format";
}
