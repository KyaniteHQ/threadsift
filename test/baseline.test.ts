import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { it } from "vitest";
import { z } from "zod";

import { COPY_STATES } from "../src/core/contract/daily-copy-contract.ts";
import { DIGEST_FAILURES } from "../src/core/contract/digest-failure.ts";
import { SOURCE_OF_KIND } from "../src/core/contract/item-contract.ts";
import { ProviderSchema } from "../src/core/contract/provider-families.ts";
import { openDatabase } from "../src/targets/node/database.ts";
import { instanceDatabase } from "./instance-database.ts";
import { TABLE_ROWS } from "./table-rows.ts";
import type { Cell, Row } from "./table-rows.ts";

function identity() {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-fresh-"));
  const file = join(folder.path, "library.db");
  openDatabase(file, join(import.meta.dirname, "../migrations")).close();
  using db = new DatabaseSync(file);
  return z
    .object({ value: z.string().regex(/^[a-f0-9]{32}$/u) })
    .parse(db.prepare("select value from database_identity where id=1").get()).value;
}

it("gives two fresh Instances distinct identities", () => {
  assert.notEqual(identity(), identity());
});

const ROWS: Readonly<Record<string, Row>> = {
  ...TABLE_ROWS,
  ai_tasks: {
    kind: "digest",
    inputs: "{}",
    input_revision: 1,
    executor: "codex",
    deadline: 1,
    state: "running",
    purpose: "work",
  },
  exports: { state: "running", created_at: 1, tally: "{}", updated_at: 1, changes_from: 0 },
  instance_look: { key: "style", value: "desk" },
  item_file_objects: {
    id: "a".repeat(32),
    restore_id: 1,
    key: "items/1/file",
    published: 0,
    absent: 0,
  },
  jobs: {
    kind: "digest",
    item_id: 1,
    state: "queued",
    attempts: 0,
    stale_requeues: 0,
    next_attempt_at: 1,
  },
  passkeys: {
    credential_id: "key",
    public_key: "key",
    counter: 0,
    origin: "https://example.test",
    name: "test",
    created_at: 1,
  },
  pending_owner_keys: { flow: "reset", key_digest: "key", proof_digest: "proof", revoke_tokens: 0 },
  restore_changes: { table_name: "items", row_key: "[1]", pass: 1 },
  restores: {
    state: "uploading",
    part_manifest: "{}",
    bytes: 1,
    parts: 1,
    created_at: 1,
    updated_at: 1,
  },
  scheduled_runs: { task: "tick", last_run_at: 1 },
  sessions: { digest: "key", expires_at: 1 },
  settings: { id: 1, provider: "codex", cli_choice: "recommended" },
  spent_passkey_challenges: { digest: "key", ends_at: 1 },
  spent_reset_codes: { digest: "key" },
  threadsift_bot: { id: 1 },
  tidied_items: { tidying_id: 1, item_id: 1, tag_ids: "[]" },
  tidyings: { at: 1, steps: "{}" },
  x_api_item_spend: { item_id: 1, day: "2026-12-01", micros: 0 },
  x_api_spend: { day: "2026-12-01" },
  x_checks: {
    id: 1,
    trigger: "schedule",
    job_name: "job",
    run: "run",
    state: "done",
    started_at: 1,
    touched_at: 1,
    ended_at: 1,
    slice: "all",
    ids: 0,
    looked: 0,
    removed: 0,
    refreshed: 0,
    attempts: 0,
    reserved_micros: 0,
  },
  x_settings: { id: 1, reader: "auto" },
  x_verifications: { revision: 1, thread: "{}", judged: "{}" },
};

function companions(key: string, value: Cell): Row {
  switch (key) {
    case "items.source":
      return {
        kind:
          Object.entries(SOURCE_OF_KIND).find(([, source]) => source === value)?.[0] ?? "article",
      };
    case "items.kind":
      return {
        source: Object.entries(SOURCE_OF_KIND).find(([kind]) => kind === value)?.[1] ?? "article",
      };
    case "ai_tasks.purpose":
      return { release: value === "release-wake" ? 1 : null };
    case "exports.copy_state":
      return value === null ? {} : { copy_url: "url", copy_layout: "layout" };
    case "highlights.status":
      return { start: value === "attached" ? 0 : null };
    case "media.outcome":
      return value === "stored" ? { file_key: "image", content_type: "image/png", size: 1 } : {};
    case "settings.provider":
      return { cli_choice: value === "grok-bot" ? null : "recommended" };
    case "settings.cli_choice":
      return {
        provider: value === null ? "grok-bot" : "codex",
        model: value === "custom" ? "model" : null,
      };
    case "jobs.kind":
      return {
        item_id: value === "export" || value === "restore" ? null : 1,
        export_id: value === "export" ? 1 : null,
        restore_id: value === "restore" ? 1 : null,
        address: value === "fetch" || value === "x_verify" ? "url" : null,
      };
    case "x_checks.trigger":
      return value === "manual" ? { id: 2, job_name: null } : {};
    case "x_checks.state":
      return {
        ended_at: value === "done" || value === "failed" ? 1 : null,
        reason: value === "failed" ? "over-limit" : null,
        job_id: value === "running" ? "job" : null,
      };
    case "x_checks.reason":
      return { state: value === null ? "done" : "failed" };
    case "x_checks.slice":
      return { bound: value === "all" ? null : 1 };
    default:
      return {};
  }
}

function insert(db: DatabaseSync, table: string, row: Row) {
  const names = Object.keys(row);
  db.prepare(
    `insert into "${table}" (${names.map((name) => `"${name}"`).join(",")}) values (${names.map(() => "?").join(",")})`,
  ).run(...Object.values(row));
}

function restoreUpdate(db: DatabaseSync, column: string, value: Cell) {
  db.exec("update restores set state='running', phase='check'");
  if (column === "parts_released") db.exec("update restores set state='done'");
  if (value === "cancel-failed" || value === "cancelling" || value === "undoing") {
    db.exec("update restores set state='cancelling', phase='undoing'");
    if (value !== "cancel-failed") return;
  }
  if (column === "state" && value === "failed") {
    db.exec("update restores set state='failed',failure='format'");
    return;
  }
  db.prepare(`update restores set "${column}"=?`).run(value);
}

function probe(db: DatabaseSync, table: string, column: string, value: Cell, update = false) {
  const row = ROWS[table];
  assert.ok(row, table);
  db.exec("begin");
  try {
    if (update) {
      insert(db, table, row);
      restoreUpdate(db, column, value);
    } else {
      insert(db, table, { ...row, ...companions(`${table}.${column}`, value), [column]: value });
    }
  } finally {
    db.exec("rollback");
  }
}

it("uses STRICT for every ordinary table and refuses NULL in each text primary key", () => {
  using instance = instanceDatabase();
  using db = new DatabaseSync(instance.file, { enableForeignKeyConstraints: false });
  const tables = z
    .array(z.object({ name: z.string(), strict: z.number() }))
    .parse(
      db
        .prepare(
          "select name, strict from pragma_table_list where schema='main' and type='table' and name not like 'sqlite_%' and name <> 'd1_migrations'",
        )
        .all(),
    );
  assert.deepEqual(
    tables.filter((t) => t.strict !== 1),
    [],
  );
  const keys = tables.flatMap(({ name }) =>
    z
      .array(z.object({ name: z.string() }))
      .parse(
        db.prepare("select name from pragma_table_info(?) where pk>0 and type='TEXT'").all(name),
      )
      .map((column) => ({ table: name, column: column.name })),
  );
  assert.ok(keys.length >= 17);
  for (const { table, column } of keys) {
    const valid = ROWS[table]?.[column];
    assert.ok(typeof valid === "string", table);
    probe(db, table, column, valid);
    assert.throws(
      () => {
        probe(db, table, column, null);
      },
      {
        message: `NOT NULL constraint failed: ${table}.${column}`,
      },
    );
  }
});

const UNCHECKED = new Set([
  "items.fetch_result",
  "items.x_note",
  "jobs.wait_reason",
  "exports.failure",
  "search_parts.kind",
  "restores.failure",
]);
const EXTRA: Readonly<Record<string, ReadonlyArray<string>>> = {
  "items.digest_marker": DIGEST_FAILURES,
  "settings.provider": ProviderSchema.options,
  "exports.copy_state": COPY_STATES,
  "digests.from_comments": ["[]"],
  "tidied_items.tag_ids": ["[]"],
  "tidyings.steps": ["{}"],
};
const CHECKS: Readonly<Record<string, string>> = {
  "items.kind": "items_source_kind_check",
  "items.source": "items_source_kind_check",
  "pending_owner_keys.flow": "pending_owner_key_flow",
  "pending_owner_keys.revoke_tokens": "pending_owner_key_revoke",
  "jobs.kind": "jobs_values_check",
  "jobs.state": "jobs_values_check",
  "exports.state": "exports_values_check",
  "exports.copy_state": "exports_copy_check",
  "settings.cli_choice": "settings_cli_columns",
  "x_settings.reader": "x_settings_reader",
  "x_checks.state": "x_checks_state",
  "x_checks.slice": "x_checks_slice",
  "x_checks.reason": "x_checks_reason",
  "item_file_objects.published": "item_file_objects_published",
  "item_file_objects.absent": "item_file_objects_absent",
  "supplied_digests.key_points": "supplied_digests_lists_check",
  "supplied_digests.tags": "supplied_digests_lists_check",
  "supplied_digests.kept_comments": "supplied_digests_lists_check",
};

it("enforces the declared lists, booleans and JSON columns on the migrated database", async () => {
  const schema = await import("../src/core/schema/schema.ts");
  using instance = instanceDatabase();
  using db = new DatabaseSync(instance.file, { enableForeignKeyConstraints: false });
  for (const candidate of Object.values(schema)) {
    if (!is(candidate, SQLiteTable)) continue;
    const { name: table, columns } = getTableConfig(candidate);
    for (const { name, columnType, enumValues, notNull } of columns) {
      const key = `${table}.${name}`;
      if (UNCHECKED.has(key)) continue;
      const bool = columnType === "SQLiteBoolean";
      const json = columnType === "SQLiteTextJson";
      const values =
        EXTRA[key] ??
        z.array(z.string()).optional().parse(enumValues) ??
        (bool ? [0, 1] : json ? ["[]"] : undefined);
      if (values === undefined) continue;
      const transition = table === "restores";
      const trial = (value: Cell) => () => {
        probe(db, table, name, value, transition && value !== "upload" && value !== "uploading");
      };
      for (const value of values) {
        assert.doesNotThrow(trial(value), `${key} = ${String(value)}`);
      }
      if (notNull) {
        assert.throws(trial(null), { message: `NOT NULL constraint failed: ${key}` });
      } else assert.doesNotThrow(trial(null), key);
      const invalid = bool ? 2 : "bogus";
      const message =
        transition && name !== "wrote"
          ? "A Restore cannot change this way"
          : `CHECK constraint failed: ${CHECKS[key] ?? key.replace(".", "_") + "_check"}`;
      assert.throws(trial(invalid), { message }, key);
      if (transition) {
        assert.throws(() => {
          probe(db, table, name, invalid);
        }, /A Restore starts as an empty upload/u);
      }
      if (
        (json && key !== "x_verifications.judged") ||
        key === "digests.from_comments" ||
        key === "tidied_items.tag_ids"
      ) {
        assert.throws(trial("{}"), { message }, key);
      }
      if (key === "tidyings.steps") assert.throws(trial("[]"), { message });
    }
  }
});
