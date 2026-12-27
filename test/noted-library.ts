import assert from "node:assert/strict";

import { getTableConfig } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { LOG_ACTIONS } from "../src/core/contract/log-actions.ts";
import type { VaultTarget } from "../src/core/kernel/vault-target.ts";
import { logMonthAt } from "../src/core/schema/vault-log-month.ts";
import type { VaultSubject } from "../src/core/schema/vault-subject.ts";
import { SCHEMA_TABLES } from "../src/features/backup/core/schema-tables.ts";
import { vaultFiles } from "../src/features/vault/core/vault-files.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { TABLE_ROWS, TABLES } from "./table-rows.ts";
import type { Row, TableName } from "./table-rows.ts";

const MONTH = logMonthAt(1);

const SUBJECTS: ReadonlyArray<VaultSubject> = [
  { kind: "item", item: 1 },
  { kind: "item", item: 2 },
  { kind: "item", item: 3 },
  { kind: "topic", topic: 1 },
  { kind: "index" },
  { kind: "log" },
  { kind: "log-month", month: MONTH },
];

const { items, thread_comments: comment, digests, log_entries: logged } = TABLE_ROWS;

const item = (id: number, kind: string, source: string): Row => ({
  ...items,
  id,
  kind,
  source,
  normalized_url: `https://example.com/${String(id)}`,
  original_url: `https://example.com/${String(id)}`,
  topic_id: 1,
  title: "Words",
  post_text: "Words",
});

const VAULT_FILE = /^vault-file/u;

const logRow = (action: string, id: number): Row => ({
  ...logged,
  id,
  action,
  path: VAULT_FILE.test(action) ? "a.md" : null,
  title: "Words",
  topic: "Words",
  topic_id: 1,
  item_id: 1,
  tags: '["words"]',
  added: 1,
  removed: 1,
  picks: 1,
  merged_from: "Words",
  merged_into: "Words",
  moved: 1,
});

const ROWS: Readonly<Partial<Record<TableName, ReadonlyArray<Row>>>> = {
  items: [item(1, "reddit-post", "reddit"), item(2, "article", "article"), item(3, "x-post", "x")],
  thread_comments: [
    { ...comment, kept: 1, author: "someone", body: "Words" },
    { ...comment, id: "c2", position: 1, parent_id: "c1", depth: 1, kept: 1, body: "Words" },
  ],
  digests: [digests, { ...digests, id: 2, item_id: 2 }],
  topic_pages: [{ ...TABLE_ROWS.topic_pages, overview: "Words [1]. More [2]." }],
  log_entries: LOG_ACTIONS.map((action, at) => logRow(action, at + 1)),
};

const unused = (): never => assert.fail("writing the text of a note asked the vault for this");

const TARGET: VaultTarget = {
  skipAbove: null,
  verify: unused,
  prepare: unused,
  subjects: unused,
  logMonths: () => Promise.resolve([MONTH]),
  files: () => Promise.resolve([]),
  versionOf: () => Promise.resolve(""),
  write: unused,
};

interface TextColumn {
  readonly table: TableName;
  readonly name: string;
  readonly isJson: boolean;
}

const TEXT_COLUMNS: ReadonlyMap<string, TextColumn> = new Map(
  TABLES.flatMap((table) => {
    const held = SCHEMA_TABLES.get(table);

    assert.ok(held !== undefined, table);

    return getTableConfig(held).columns.flatMap((column) =>
      column.getSQLType() === "text"
        ? [
            [
              `${table}.${column.name}`,
              { table, name: column.name, isJson: column.dataType === "json" },
            ] as const,
          ]
        : [],
    );
  }),
);

function textColumn(path: string): TextColumn {
  const column = TEXT_COLUMNS.get(path);

  assert.ok(column !== undefined, path);

  return column;
}

const NameSchema = z.object({ name: z.string() });

const REFUSED = /constraint failed/u;

function holding({ isJson }: TextColumn, cell: Row[string] | undefined, text: string): string {
  if (!isJson) return text;

  const filled = JSON.stringify(JSON.parse(String(cell ?? null)), (_key, value: Json) =>
    typeof value === "string" ? text : value,
  );

  return filled === "[]" || filled === "null" ? JSON.stringify([text]) : filled;
}

export async function notedLibrary() {
  await using cleanup = new AsyncDisposableStack();
  const instance = await Instance.start();

  cleanup.defer(() => instance.close());

  const { database } = instance;

  const insert = (table: string, row: Row): void => {
    const columns = Object.keys(row);

    database.exec(
      `insert into ${table} (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`,
      ...Object.values(row),
    );
  };

  const insertOr = (table: string, changed: Row, row: Row): void => {
    try {
      insert(table, changed);
    } catch (error) {
      if (!(error instanceof Error && REFUSED.test(error.message))) throw error;

      insert(table, row);
    }
  };

  const fill = (table: TableName, changed: (row: Row) => Row): void => {
    database.exec("begin");
    database.exec(`delete from ${table}`);

    for (const row of ROWS[table] ?? [TABLE_ROWS[table]]) insertOr(table, changed(row), row);

    database.exec("commit");
  };

  database.exec("pragma foreign_keys = off");

  for (const { name } of database.rows(
    NameSchema,
    "select name from sqlite_master where type = 'trigger'",
  )) {
    database.exec(`drop trigger ${name}`);
  }

  for (const table of TABLES) fill(table, (row) => row);

  const resources = cleanup.move();

  return {
    textColumns: Array.from(TEXT_COLUMNS.keys()),

    write(path: string, nextText: () => string): void {
      const column = textColumn(path);

      fill(column.table, (row) => ({
        ...row,
        [column.name]: holding(column, row[column.name], nextText()),
      }));
    },

    restore(path: string): void {
      fill(textColumn(path).table, (row) => row);
    },

    async notes(subjects: ReadonlyArray<VaultSubject> = SUBJECTS) {
      const { files } = await vaultFiles({
        ports: instance.core,
        target: TARGET,
        signal: new AbortController().signal,
        pending: subjects.map((subject, sequence) => ({ subject, sequence })),
      });

      return files.flatMap((file) =>
        file.kind === "put"
          ? [{ subject: file.subject, text: new TextDecoder().decode(file.bytes) }]
          : [],
      );
    },

    [Symbol.asyncDispose]: () => resources.disposeAsync(),
  };
}
