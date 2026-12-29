import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { it, vi } from "vitest";

import { DIGEST_TAGS_MAX } from "../src/core/contract/digest-text.ts";
import { RESTORE_ROW_BYTES } from "../src/core/contract/restore-contract.ts";
import { restoreChanges } from "../src/core/schema/schema.ts";
import { heldTable, tablesOverItemLimit } from "../src/features/backup/core/restore-changes.ts";
import { RowSchema } from "../src/features/backup/core/restore-lines.ts";
import { watchedStatements } from "./database-connection.ts";
import { exportedZip, readyExport, downloadedZip } from "./export-restore-fixtures.ts";
import { instanceDatabase } from "./instance-database.ts";
import { paste } from "./library-fixtures.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import { fresh, restoredVersion, savedText } from "./restore-generation-fixtures.ts";
import { entriesOf, withChangeLines, withRecordLines, zipOf } from "./zip-fixtures.ts";

const LATE_JOB = 900;

it("takes an Item with the most Tags allowed and refuses one with one more", async () => {
  using stored = instanceDatabase();
  const { db } = stored;
  const tag = (id: number) =>
    db
      .insert(restoreChanges)
      .values({ tableName: heldTable("item_tags"), rowKey: JSON.stringify([1, id]), pass: 1 });

  for (let id = 1; id <= DIGEST_TAGS_MAX; id += 1) await tag(id);
  assert.equal(await tablesOverItemLimit(db), undefined);

  await tag(DIGEST_TAGS_MAX + 1);
  assert.equal(await tablesOverItemLimit(db), "item_tags");
});

it("gives no later job a number that a restored file already has in its name", async (t) => {
  const source = await fresh(t);
  const { id, key } = await savedText(source);
  const late = `items/${String(id)}/post-${String(LATE_JOB)}-0.md`;
  const { files } = source.core;
  const text = await files.get(key);

  assert.ok(text !== null);
  await files.put(late, new Uint8Array(await new Response(text).arrayBuffer()));
  source.database.exec("update items set post_text_key = ? where id = ?", late, id);

  const target = await fresh(t);

  await restoredVersion(target, await exportedZip(source));

  const last = target.database.count("select seq as n from sqlite_sequence where name = 'jobs'");

  assert.ok(last >= LATE_JOB, `the last job number is ${String(last)}`);
});

it("refuses a record larger than a D1 row before restoring any Item", async (t) => {
  const source = await fresh(t);
  await paste(source, "first", { title: "First" });
  await paste(source, "second", { title: "Second" });
  const entries = await entriesOf(await exportedZip(source));
  const target = await fresh(t);
  Object.assign(target.core.config, { restoreRowLimit: RESTORE_ROW_BYTES.cloudflare });
  using logs = vi.spyOn(console, "error");
  for (const fields of [
    { title: "a".repeat(2_000_099) },
    { title: "a".repeat(999_999), author: "b".repeat(999_999) },
    { title: "界".repeat(666_667) },
  ]) {
    const changed = withRecordLines(entries, "items", (lines) =>
      lines.map((line, at) =>
        at === 1 ? JSON.stringify({ ...RowSchema.parse(JSON.parse(line)), ...fields }) : line,
      ),
    );
    await startedRestore(target, zipOf(changed));
    const status = await settledRestore(target, ["failed", "paused", "done"]);
    assert.partialDeepStrictEqual(status, {
      state: "failed",
      failure: "format",
      libraryEmpty: true,
    });
    assert.equal(await target.itemTotal(), 0);
    assert.match(JSON.stringify(logs.mock.calls), /line 2 .*items\.1\.jsonl/u);
    logs.mockClear();
  }
});

it("counts the SQLite header at the D1 boundary and keeps larger rows on the container", async (t) => {
  const container = await fresh(t);
  const source = await fresh(t);
  {
    using _ = watchedStatements(({ database }) => {
      database.limits.length = 10_000_000;
    });
    await source.core.db.all(sql`select 1`);
    await container.core.db.all(sql`select 1`);
  }
  const worker = await fresh(t);
  Object.assign(worker.core.config, { restoreRowLimit: RESTORE_ROW_BYTES.cloudflare });
  const cursor = "x".repeat(1_999_992);
  source.database.exec("insert into imports (name, cursor, updated_at) values ('a', ?, 1)", cursor);
  Object.assign(source.core.config, { restoreRowLimit: RESTORE_ROW_BYTES.cloudflare });
  const fitting = await readyExport(source);
  assert.equal(fitting.status.refusedRecords, 0);
  const zip = await downloadedZip(source, fitting.id);
  const changes = withChangeLines(await entriesOf(zip), 1, "imports", [
    JSON.stringify(['"'.repeat(510_000)]),
  ]);
  using logs = vi.spyOn(console, "error");
  await startedRestore(worker, zipOf(changes));
  assert.partialDeepStrictEqual(await settledRestore(worker, ["failed", "paused", "done"]), {
    state: "failed",
    failure: "format",
    libraryEmpty: true,
  });
  assert.match(JSON.stringify(logs.mock.calls), /line 1 .*imports\.1\.jsonl/u);
  await restoredVersion(worker, zip);
  assert.equal(worker.database.count("select length(cursor) as n from imports"), cursor.length);
  source.database.exec("update imports set cursor = ?", cursor + "x");
  const over = await readyExport(source);
  assert.equal(over.status.refusedRecords, 1);
  Object.assign(source.core.config, { restoreRowLimit: RESTORE_ROW_BYTES.container });
  const larger = await readyExport(source);
  assert.equal(larger.status.refusedRecords, 0);
  await restoredVersion(container, await downloadedZip(source, larger.id));
  assert.equal(
    container.database.count("select length(cursor) as n from imports"),
    cursor.length + 1,
  );
});
