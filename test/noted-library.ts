import assert from "node:assert/strict";

import { z } from "zod";

import { LOG_ACTIONS } from "../src/core/contract/log-actions.ts";
import type { VaultTarget } from "../src/core/kernel/vault-target.ts";
import { logMonthAt } from "../src/core/schema/vault-log-month.ts";
import type { VaultSubject } from "../src/core/schema/vault-subject.ts";
import { vaultFiles } from "../src/features/vault/core/vault-files.ts";
import { Instance } from "./instance.ts";
import { TABLE_ROWS } from "./table-rows.ts";
import type { Row } from "./table-rows.ts";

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

const ROWS: Readonly<Record<string, ReadonlyArray<Row>>> = {
  ...Object.fromEntries(Object.entries(TABLE_ROWS).map(([table, row]) => [table, [row]])),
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

const NameSchema = z.object({ name: z.string() });

const REFUSED = /constraint failed/u;

function holding(cell: Row[string] | undefined, text: string): string {
  return typeof cell === "string" && cell.startsWith("[") ? JSON.stringify([text]) : text;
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

  const fill = (table: string, changed: (row: Row) => Row): void => {
    database.exec("begin");
    database.exec(`delete from ${table}`);

    for (const row of ROWS[table] ?? []) insertOr(table, changed(row), row);

    database.exec("commit");
  };

  database.exec("pragma foreign_keys = off");

  for (const { name } of database.rows(
    NameSchema,
    "select name from sqlite_master where type = 'trigger'",
  )) {
    database.exec(`drop trigger ${name}`);
  }

  for (const table of Object.keys(ROWS)) fill(table, (row) => row);

  const textColumns = Object.keys(ROWS).flatMap((table) =>
    database
      .rows(NameSchema, `select name from pragma_table_info('${table}') where lower(type) = 'text'`)
      .map(({ name }) => `${table}.${name}`),
  );

  const resources = cleanup.move();

  return {
    textColumns,

    write(textColumn: string, nextText: () => string): void {
      const [table = "", column = ""] = textColumn.split(".");

      fill(table, (row) => ({ ...row, [column]: holding(row[column], nextText()) }));
    },

    restore(textColumn: string): void {
      const [table = ""] = textColumn.split(".");

      fill(table, (row) => row);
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
