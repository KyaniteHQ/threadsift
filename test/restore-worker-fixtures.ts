import assert from "node:assert/strict";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import type { TestContext } from "vitest";
import { getPlatformProxy } from "wrangler";
import { z } from "zod";

import type { Database } from "../src/core/kernel/database.ts";
import { workerAdapters } from "../src/targets/worker/ports.ts";
import type { Env } from "../src/targets/worker/ports.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { Instance } from "./instance.ts";

async function schema(db: Database) {
  using local = instanceDatabase();
  const source = databaseOf(local.file);
  const migration = source.latestMigration();
  assert.ok(migration !== undefined);
  const statements = source.rows(
    z.object({ sql: z.string() }),
    "select sql from sqlite_master where sql is not null and name not like 'sqlite_%' and name not glob 'search_index_*' and name not glob 'search_words_*' order by case type when 'table' then 1 when 'index' then 2 else 3 end,rowid",
  );
  await statements.reduce(async (earlier, statement) => {
    await earlier;
    await db.run(sql.raw(statement.sql));
  }, Promise.resolve());
  await db.run(sql`insert into d1_migrations(name) values (${migration})`);
  await db.run(sql`insert into catalog_version(id,version) values (1,0)`);
  await db.run(sql`insert into log_start(id,started_at) values (1,${Date.now()})`);
  await db.run(sql`insert into ai_settings_revision(id,revision) values (1,0)`);
  await db.run(sql`insert into database_identity(id,value) values (1,'first')`);
}

export async function workerRestore(t: TestContext) {
  const cleanup = new AsyncDisposableStack();
  t.onTestFinished(() => cleanup.disposeAsync());
  const folder = cleanup.use(mkdtempDisposableSync(join(tmpdir(), "threadsift-restore-")));
  const configPath = join(folder.path, "wrangler.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      name: "restore-test",
      compatibility_date: "2026-11-19",
      d1_databases: [{ binding: "DB", database_name: "restore", database_id: "local" }],
      r2_buckets: [{ binding: "FILES", bucket_name: "restore" }],
    }),
  );
  const previous = process.env["CLOUDFLARE_CF_FETCH_ENABLED"];
  process.env["CLOUDFLARE_CF_FETCH_ENABLED"] = "false";
  cleanup.defer(() => {
    if (previous === undefined) delete process.env["CLOUDFLARE_CF_FETCH_ENABLED"];
    else process.env["CLOUDFLARE_CF_FETCH_ENABLED"] = previous;
  });
  const proxy = await getPlatformProxy<Env>({ configPath, persist: false, envFiles: [] });
  const { db, files } = workerAdapters(proxy.env);
  cleanup.defer(() => proxy.dispose());
  await schema(db);
  const target = await Instance.start({ fresh: true, wrapDatabase: () => db });
  cleanup.defer(() => target.close());
  let identity = "first";
  target.database.libraryName = () => identity;
  Object.assign(target.core.files, files);
  await target.setUp();
  async function refresh() {
    const row = await db.get(sql`select value from database_identity where id=1`);
    identity = z.object({ value: z.string() }).parse(row).value;
  }
  return { target, refresh, bucket: proxy.env.FILES };
}
