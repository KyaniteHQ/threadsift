import assert from "node:assert/strict";

import { it, vi } from "vitest";
import { z } from "zod";

import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { plantedRow } from "./planted-row.ts";
import { entriesOf, linesOf } from "./zip-fixtures.ts";

const EXPORT_ROOT = exportFilesPrefix(0).slice(0, -2);

const RowSchema = z.record(z.string(), z.unknown());

const LineSchema = z.union([z.array(z.unknown()), RowSchema]);

const RECORDS = /\/records\/(?<table>\w+)\.\d+\.jsonl$/u;

it("holds a row that is written to any exported table while the Export runs", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  await savedLibrary(instance, { inlineText: 1, fileText: 1 });

  const { files } = instance.core;
  const put = files.put.bind(files);
  const written = new Map<string, number>();

  vi.spyOn(files, "put").mockImplementation(async (key: string, bytes: Uint8Array) => {
    if (written.size === 0 && key.startsWith(EXPORT_ROOT)) {
      for (const table of Object.keys(BACKUP_TABLES)) {
        written.set(table, plantedRow(instance, table));
      }
    }

    await put(key, bytes);
  });

  const entries = await entriesOf(await exportedZip(instance));
  const lines = Array.from(entries, ([name, bytes]) => ({
    table: RECORDS.exec(name)?.groups?.["table"],
    bytes,
  })).flatMap(({ table, bytes }) =>
    table === undefined
      ? []
      : linesOf(bytes).map((line) => ({ table, line: LineSchema.parse(JSON.parse(line)) })),
  );
  const missing = [...written].flatMap(([table, id]) => {
    const [row = {}] = instance.database.rows(
      RowSchema,
      `select * from ${table} where rowid = ?`,
      id,
    );
    const held = lines.some(
      ({ table: of, line }) =>
        of === table &&
        (Array.isArray(line)
          ? line.includes(id)
          : Object.entries(line).every(([column, cell]) => cell === row[column])),
    );

    return held ? [] : [table];
  });

  assert.ok(written.size > 0);
  assert.deepEqual(missing, []);
});
