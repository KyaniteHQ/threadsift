import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { NOTHING } from "../src/core/contract/nothing.ts";
import { resolvedFile } from "../src/core/stored-files/item-file-objects.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { NAMED_FILES } from "../src/features/backup/core/named-files.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { RECORDS, RowSchema, differencesIn, exportedRows, rowsNow } from "./exported-rows.ts";
import { bytesOfKey } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import {
  TEXT,
  entriesOf,
  entryOf,
  linesOf,
  nameEndingWith,
  rootOf,
  withoutEntry,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const ColumnSchema = z.object({ table: z.string(), name: z.string() });

const IDS =
  "select kept.name as \"table\", held.name, kept.name as numbered from sqlite_schema as kept, pragma_table_info(kept.name) as held where kept.type = 'table' and held.pk = 1 and held.name = 'id' and lower(held.type) = 'integer' union select kept.name, link.\"from\", link.\"table\" from sqlite_schema as kept, pragma_foreign_key_list(kept.name) as link where kept.type = 'table' and link.\"to\" = 'id'";

const IdSchema = ColumnSchema.extend({ numbered: z.string() });

const ITEM_FILE = /(?<root>^|[/"(])items\/(?<id>\d+)\//gu;

const PICTURE = Uint8Array.fromBase64(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
);

const ARTICLE = `<!doctype html><title>Pictured</title><article><p>Look: <img src="https://example.com/p.png" alt="A plan"></p>${"<p>What the site says about its own subject.</p>".repeat(20)}</article>`;

const answered = (url: string) =>
  url.endsWith(".png")
    ? new Response(PICTURE, { headers: { "content-type": "image/png" } })
    : new Response(ARTICLE, { headers: { "content-type": "text/html" } });

function withRows(
  entries: Entries,
  change: (table: string, row: z.infer<typeof RowSchema>) => z.infer<typeof RowSchema>,
): Entries {
  return new Map(
    Array.from(entries, ([name, bytes]) => {
      const table = RECORDS.exec(name)?.groups?.["table"];

      if (table === undefined) return [name, bytes];

      const lines = linesOf(bytes).map(
        (line) => `${JSON.stringify(change(table, RowSchema.parse(JSON.parse(line))))}\n`,
      );

      return [name, TEXT.encode(lines.join(""))];
    }),
  );
}

const oneLower = (text: string) =>
  text.replaceAll(
    ITEM_FILE,
    (_, root: string, id: string) => `${root}items/${String(Number(id) - 1)}/`,
  );

const overlong = (text: string) =>
  text.replaceAll(/post-\d+-\d+\.md/gu, `post-1-${"0".repeat(300)}.md`);

const NO_BYTES = new Uint8Array(0);

const LONG_BYTES = 100_000;

async function ended(target: Instance, zip: Uint8Array) {
  await startedRestore(target, zip);

  return settledRestore(target, ["done", "failed", "paused"]);
}

async function restored(target: Instance, zip: Uint8Array) {
  const status = await ended(target, zip);

  assert.ok(status.state === "done", JSON.stringify(status));

  return status;
}

const rowFaults = (target: Instance, zipped: Entries) =>
  Object.entries(BACKUP_TABLES).flatMap(([table, { leftOut }]) =>
    differencesIn(table, {
      inZip: exportedRows(target, zipped, table),
      stored: rowsNow(target, table),
      leftOut,
    }),
  );

async function lostFiles(target: Instance, zipped: Entries): Promise<ReadonlyArray<string>> {
  const named = await target.core.db
    .select({ key: sql<string>`named.key`, place: resolvedFile(sql`named.key`) })
    .from(sql`${NAMED_FILES} as named`);
  const lost: Array<string> = [];

  for (const { key, place } of named) {
    const bytes = place === null ? NO_BYTES : await bytesOfKey(target, place);

    if (Buffer.compare(bytes, entryOf(zipped, nameEndingWith(zipped, `/${key}`))) !== 0) {
      lost.push(key);
    }
  }

  return lost.map((key) => `the file of ${key} is not the one in the zip`);
}

const itemFilesIn = (zipped: Entries) =>
  Array.from(zipped.keys(), (name) => name.slice(rootOf(zipped).length)).filter((name) =>
    name.startsWith("items/"),
  );

async function exportFaults(target: Instance, zipped: Entries): Promise<ReadonlyArray<string>> {
  const again = await entriesOf(await exportedZip(target));
  const named = new Set(itemFilesIn(again));

  return [
    ...rowFaults(target, again),
    ...itemFilesIn(zipped).flatMap((name) =>
      named.has(name) ? [] : [`the next Export lacks ${name}`],
    ),
  ];
}

async function faultsWhenTaken(zipped: Entries): Promise<ReadonlyArray<string>> {
  const target = await Instance.start();

  try {
    await target.setUp();

    const { state } = await ended(target, zipOf(zipped));

    if (state === "failed") return [];

    return state === "done"
      ? [
          ...rowFaults(target, zipped),
          ...(await lostFiles(target, zipped)),
          ...(await exportFaults(target, zipped)),
        ]
      : ["the Restore paused"];
  } finally {
    await target.close();
  }
}

describe("a Restore of a zip that no Export wrote", () => {
  let source: Instance;
  let stopSite: () => Promise<void> | void = NOTHING;
  let whole: Uint8Array;
  let entries: Entries;
  let ids: ReadonlyArray<z.infer<typeof IdSchema>>;

  beforeAll(async () => {
    const site = await outsideServer(answered);

    stopSite = site.stop;
    source = await Instance.start();
    vi.spyOn(source.core.network, "get").mockImplementation(site.network.get);
    await source.setUp();
    await savedLibrary(source, { inlineText: 1, fileText: 1 });
    await source.send("POST", "/api/items", { url: "https://example.com/pictured" });
    await source.settledItem(3);
    whole = await exportedZip(source);
    entries = new Map(
      Array.from(await entriesOf(whole), ([name, bytes]) => [
        name,
        bytes.length > LONG_BYTES ? bytes.slice(0, LONG_BYTES) : bytes,
      ]),
    );
    ids = source.database.rows(IdSchema, IDS);
  });

  afterAll(async () => {
    await stopSite();
    await source.close();
  });

  it("keeps every row and file of an unchanged zip, also through the next Export", async (t) => {
    const first = await Instance.start();
    const second = await Instance.start();

    t.onTestFinished(async () => {
      await first.close();
      await second.close();
    });

    let zip = whole;

    for (const target of [first, second]) {
      const files = await entriesOf(zip);

      await target.setUp();

      const { dropped, missingFiles } = await restored(target, zip);

      assert.deepEqual(
        [missingFiles, Object.values(dropped).filter((count) => count > 0)],
        [0, []],
      );
      assert.deepEqual(rowFaults(target, files), []);
      assert.deepEqual(await lostFiles(target, files), []);
      zip = await exportedZip(target);
    }
  });

  it("refuses ids that start at 0, or keeps them", async () => {
    const faults: Array<string> = [];
    const changed: Array<string> = [];

    for (const numbered of new Set(ids.map((id) => id.numbered))) {
      const columns = new Set(
        ids.filter((id) => id.numbered === numbered).map(({ table, name }) => `${table}.${name}`),
      );
      const moved = (text: string) => (numbered === "items" ? oneLower(text) : text);
      let lowest = Number.POSITIVE_INFINITY;

      const lowered = withRows(entries, (table, row) => {
        const cells = Object.entries(row).map(([name, cell]) => {
          if (typeof cell !== "number" || !columns.has(`${table}.${name}`)) return [name, cell];

          lowest = Math.min(lowest, cell);

          return [name, cell - 1];
        });

        return RowSchema.parse(JSON.parse(moved(JSON.stringify(Object.fromEntries(cells)))));
      });

      if (lowest !== 1) continue;

      changed.push(numbered);

      const renamed = new Map(Array.from(lowered, ([name, bytes]) => [moved(name), bytes]));

      for (const fault of await faultsWhenTaken(renamed)) {
        faults.push(`${numbered}: ${fault}`);
      }
    }

    assert.ok(changed.includes("items") && changed.includes("media"), changed.join());
    assert.deepEqual(faults, []);
  });

  it("counts a text file as missing when the file store refuses its name", async (t) => {
    const target = await Instance.start();

    t.onTestFinished(() => target.close());
    await target.setUp();

    const { missingFiles } = await restored(
      target,
      zipOf(
        new Map(
          Array.from(
            withRows(entries, (_, row) =>
              RowSchema.parse(JSON.parse(overlong(JSON.stringify(row)))),
            ),
            ([name, bytes]) => [overlong(name), bytes],
          ),
        ),
      ),
    );

    assert.equal(missingFiles, 1);
  });

  it("ends with one file missing when the zip lacks one, and keeps every other", async () => {
    const files = [...entries.keys()].filter((name) => /\/items\/\d+\/(?:img|post)-/u.test(name));
    const faults: Array<string> = [];

    for (const name of files) {
      const target = await Instance.start();

      try {
        await target.setUp();

        const zipped = withoutEntry(entries, name);
        const { missingFiles } = await restored(target, zipOf(zipped));

        if (missingFiles !== 1) faults.push(`${name}: ${String(missingFiles)} files are missing`);

        faults.push(...(await lostFiles(target, zipped)), ...(await exportFaults(target, zipped)));
      } finally {
        await target.close();
      }
    }

    assert.ok(files.some((name) => name.includes("/img-")));
    assert.ok(files.some((name) => name.includes("/post-")));
    assert.deepEqual(faults, []);
  });
});
