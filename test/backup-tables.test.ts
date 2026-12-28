import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import {
  OPEN_WORK_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../src/core/contract/open-work.ts";
import type { BackupTable } from "../src/features/backup/core/backup-table-types.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { openMigrated } from "./instance-database.ts";

type ExclusionReason =
  | "login-data"
  | "destination-owns"
  | "secret"
  | "provider-choice"
  | "work-in-flight"
  | "spend-counter"
  | "derived"
  | "bot-state"
  | "carried-in-manifest"
  | "carried-in-item-record"
  | "names-the-database";

const EXCLUDED_TABLES = {
  instance_look: "destination-owns",
  vault_settings: "secret",
  mirror_notes: "derived",
  mirror_files: "derived",
  owner: "login-data",
  sessions: "login-data",
  agent_tokens: "login-data",
  spent_reset_codes: "login-data",
  pending_owner_keys: "login-data",
  settings: "secret",
  github_settings: "secret",
  x_api_settings: "secret",
  grok_bot_settings: "secret",
  openrouter_connect_transactions: "secret",
  reddit_account: "secret",
  ai_settings_revision: "provider-choice",
  x_settings: "provider-choice",
  threadsift_bot: "bot-state",
  jobs: "work-in-flight",
  ai_tasks: "work-in-flight",
  merge_runs: "work-in-flight",
  exports: "work-in-flight",
  restores: "work-in-flight",
  item_file_objects: "destination-owns",
  library_changes: "work-in-flight",
  restore_changes: "work-in-flight",
  guards: "work-in-flight",
  scheduled_runs: "work-in-flight",
  file_cleaning: "work-in-flight",
  github_cooldown: "work-in-flight",
  x_verifications: "work-in-flight",
  x_checks: "work-in-flight",
  x_api_spend: "spend-counter",
  x_api_item_spend: "spend-counter",
  item_revisions: "derived",
  search_parts: "derived",
  search_index: "derived",
  search_index_config: "derived",
  search_index_data: "derived",
  search_index_docsize: "derived",
  search_index_idx: "derived",
  search_words: "derived",
  search_words_config: "derived",
  search_words_data: "derived",
  search_words_docsize: "derived",
  search_words_idx: "derived",
  d1_migrations: "carried-in-manifest",
  sqlite_sequence: "carried-in-manifest",
  database_identity: "names-the-database",
  pending_pages: "carried-in-item-record",
} as const satisfies Readonly<Record<string, ExclusionReason>>;

const NamesSchema = z.array(z.object({ name: z.string() }));

const twice = (names: ReadonlyArray<string>): Array<string> =>
  names.filter((name, index) => names.indexOf(name) !== index);

const absentFrom = (
  names: ReadonlyArray<string>,
  others: ReadonlyArray<string>,
  say: (name: string) => string,
): Array<string> => names.flatMap((name) => (others.includes(name) ? [] : [say(name)]));

function columnProblems(
  table: string,
  held: ReadonlyArray<string>,
  { columns, leftOut, optional = [] }: BackupTable,
): Array<string> {
  const named = columns.concat(leftOut, optional);
  const listed = columns.concat(
    leftOut,
    optional.filter(
      (name) =>
        table !== "items" ||
        (name !== OPEN_WORK_FIELD &&
          name !== PENDING_PAGE_FIELD &&
          name !== PENDING_PAGE_ADDRESS_FIELD),
    ),
  );

  return [
    ...absentFrom(
      held,
      listed,
      (name) => `${table}.${name} is in none of the exported, optional and left-out sets`,
    ),
    ...twice(named).map((name) => `${table}.${name} is in two sets or twice in one`),
    ...absentFrom(
      listed,
      held,
      (name) => `${table}.${name} is listed but the table has no such column`,
    ),
  ];
}

describe("a database migrated from scratch has no table and no column of an included table that the backup lists leave unplaced", () => {
  const cleanup = new DisposableStack();
  let database: DatabaseSync;

  const namesOf = (sql: string): Array<string> =>
    NamesSchema.parse(database.prepare(sql).all()).map((row) => row.name);

  beforeAll(() => {
    const folder = cleanup.use(mkdtempDisposableSync(join(tmpdir(), "threadsift-backup-tables-")));
    const file = join(folder.path, "threadsift.db");

    openMigrated(file).close();
    database = cleanup.use(new DatabaseSync(file, { readOnly: true }));
  });

  afterAll(() => {
    cleanup.dispose();
  });

  it("places every table in exactly one list", () => {
    const held = namesOf("select name from sqlite_master where type = 'table'");
    const listed = [...Object.keys(BACKUP_TABLES), ...Object.keys(EXCLUDED_TABLES)];

    assert.deepEqual(
      [
        ...absentFrom(held, listed, (name) => `${name} is in neither list`),
        ...twice(listed).map((name) => `${name} is in both lists`),
        ...absentFrom(listed, held, (name) => `${name} is listed but no migration creates it`),
      ],
      [],
    );
  });

  it("exports or leaves out every column of an included table", () => {
    assert.deepEqual(
      Object.entries(BACKUP_TABLES).flatMap(([table, listing]) =>
        columnProblems(table, namesOf(`select name from pragma_table_xinfo('${table}')`), listing),
      ),
      [],
    );
  });
});
