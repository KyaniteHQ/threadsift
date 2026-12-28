import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

import { afterAll, beforeAll, describe, it } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { postTextKey } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import {
  restoreStatus,
  settledRestore,
  startedRestore,
  uploadedRestore,
} from "./restore-fixtures.ts";

const NameSchema = z.object({ name: z.string() });

const RowSchema = z.record(z.string(), z.unknown());

const TABLES_WRITTEN = "state = 'running' and phase not like '%check' and phase not like '%tables'";

const WORK_OF_THE_RUN = ["restores", "jobs", "sqlite_sequence"];

const NOT_A_ZIP = new TextEncoder().encode("this is not a zip");

const ONLY_COUNT_UP = new Set(["catalog_version.version"]);

const SHOWN_TABLES = String.raw`select name from sqlite_schema where type = 'table' and name not in (select value from json_each(?)) and not exists (select 1 from sqlite_schema as held where held.sql like 'create virtual table%' and sqlite_schema.name like held.name || '\_%' escape '\') order by name`;

type Tables = ReadonlyMap<string, ReadonlyArray<z.infer<typeof RowSchema>>>;

const tablesOf = ({ database }: Instance): Tables =>
  new Map(
    database
      .rows(NameSchema, SHOWN_TABLES, JSON.stringify(WORK_OF_THE_RUN))
      .map(({ name }) => [name, database.rows(RowSchema, `select * from "${name}"`)]),
  );

function tracesOf(source: Tables, before: Tables, after: Tables): ReadonlyArray<string> {
  return Array.from(after, ([table, rows]) => {
    const own = before.get(table) ?? [];
    const zipped = source.get(table) ?? [];

    if (rows.length !== own.length) {
      return [`${table}: ${String(own.length)} rows before, ${String(rows.length)} after`];
    }

    return rows.flatMap((row, at) =>
      Object.entries(row).flatMap(([column, cell]) =>
        cell !== own[at]?.[column] &&
        cell === zipped[at]?.[column] &&
        !ONLY_COUNT_UP.has(`${table}.${column}`)
          ? [
              `${table}.${column}: ${String(own[at]?.[column])} before, the zip's ${String(cell)} after`,
            ]
          : [],
      ),
    );
  }).flat();
}

async function cancelledAfterItsTables(t: TestContext, zip: Uint8Array) {
  const target = await Instance.start();
  t.onTestFinished(() => target.close());
  await target.setUp();
  assert.equal(
    (await target.send("PUT", "/api/settings/reddit", { archiveFill: false })).status,
    200,
  );

  const before = tablesOf(target);
  const path = `/api/restore/${String(await uploadedRestore(target, zip))}`;
  const { db } = target.core;
  const batch = db.batch.bind(db);

  db.batch = async (statements) => {
    const answer = await batch(statements);

    if (target.database.rowCount("restores", TABLES_WRITTEN) > 0) {
      assert.equal((await target.send("DELETE", path)).status, 202);
    }

    return answer;
  };

  assert.equal((await target.send("POST", `${path}/start`)).status, 202);

  const settled = await until(
    "the cancelled Restore has ended",
    () => restoreStatus(target),
    ({ state }) => state !== "running" && state !== "cancelling",
  );

  assert.equal(settled.state, "cancelled", JSON.stringify(settled));

  return { before, after: tablesOf(target) };
}

describe("a Restore that the owner cancels", () => {
  let source: Instance;
  let zip: Uint8Array;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    await savedLibrary(source, { inlineText: 1, fileText: 1 });
    source.database.exec("update log_start set started_at = 1");
    assert.equal(
      (await source.send("PUT", "/api/settings/reddit", { archiveFill: true })).status,
      200,
    );
    zip = await exportedZip(source);
  });

  afterAll(() => source.close());

  it("leaves nothing of the zip behind once its tables were written", async (t) => {
    const { before, after } = await cancelledAfterItsTables(t, zip);

    const zipped = tablesOf(source);
    const alike = Object.entries(BACKUP_TABLES).flatMap(([table, spec]) =>
      "singleton" in spec && isDeepStrictEqual(zipped.get(table), before.get(table)) ? [table] : [],
    );

    assert.deepEqual(alike, []);
    assert.deepEqual(tracesOf(zipped, before, after), []);
  });

  it("leaves every row and file that the owner saved after the zip was refused", async (t) => {
    const target = await Instance.start();
    t.onTestFinished(() => target.close());
    await target.setUp();

    const path = `/api/restore/${String(await startedRestore(target, NOT_A_ZIP))}`;

    await settledRestore(target, ["failed"]);

    const { highlightedId } = await savedLibrary(target, { inlineText: 1, fileText: 0 });

    await target.core.files.put(postTextKey(highlightedId), NOT_A_ZIP);

    const before = tablesOf(target);
    const files = await listedKeys(target.core.files, "items/");

    assert.ok(files.length > 0);
    assert.equal((await target.send("DELETE", path)).status, 204);
    await settledRestore(target, ["cancelled"]);
    assert.deepEqual(tablesOf(target), before);
    assert.deepEqual(await listedKeys(target.core.files, "items/"), files);
  });
});
