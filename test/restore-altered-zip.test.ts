import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import {
  TEXT,
  entriesOf,
  entryOf,
  linesOf,
  manifestOf,
  rootOf,
  withEntry,
  withManifest,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const RowSchema = z.record(z.string(), z.unknown());

const ColumnSchema = z.object({ table: z.string(), name: z.string() });

const IDS =
  "select kept.name as \"table\", held.name, kept.name as numbered from sqlite_schema as kept, pragma_table_info(kept.name) as held where kept.type = 'table' and held.pk = 1 and held.name = 'id' and lower(held.type) = 'integer' union select kept.name, link.\"from\", link.\"table\" from sqlite_schema as kept, pragma_foreign_key_list(kept.name) as link where kept.type = 'table' and link.\"to\" = 'id'";

const IdSchema = ColumnSchema.extend({ numbered: z.string() });

const TEXTS =
  "select kept.name as \"table\", held.name from sqlite_schema as kept, pragma_table_info(kept.name) as held where kept.name in ('highlights', 'notes', 'tags', 'topics') and lower(held.type) = 'text'";

const UNNOTICED =
  'select kept.name as "table", held.name from sqlite_schema as kept, pragma_table_info(kept.name) as held where kept.type = \'table\' and held.pk = 0 and (held."notnull" = 0 or held.dflt_value is not null)';

const FILE_KEYS =
  "select file_key as key from media where file_key is not null union all select post_text_key from items where post_text_key is not null";

const KeySchema = z.object({ key: z.string() });

const RECORDS = /\/records\/(?<table>\w+)\.\d+\.jsonl$/u;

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

const long = (key: string) => key.replace(/post-\d+-\d+\.md/u, `post-1-${"0".repeat(300)}.md`);

const LONG_BYTES = 100_000;

const REFUSED = "the Restore refused the zip";

async function faultsOf(zip: Uint8Array, restoredTwice = false): Promise<ReadonlyArray<string>> {
  const target = await Instance.start();

  try {
    await target.setUp();
    await startedRestore(target, zip);

    const first = await settledRestore(target, ["done", "failed", "paused"]);

    if (first.state === "failed") return [REFUSED];
    if (first.state === "paused") return ["the Restore paused"];

    const saysNothing = [first.missingFiles, ...Object.values(first.dropped)].every(
      (count) => count === 0,
    );
    const faults: Array<string> = [];
    const stored = new Set([
      ...(await listedKeys(target.core.files, "items/")),
      ...target.database.rows(KeySchema, "select key from item_file_objects").map(({ key }) => key),
    ]);

    for (const { key } of target.database.rows(KeySchema, FILE_KEYS)) {
      if (!stored.has(key)) faults.push(`${key} is not stored`);
    }

    const again = await entriesOf(await exportedZip(target));

    for (const [table, { rows }] of Object.entries(manifestOf(again).tables)) {
      const held = target.database.rowCount(table);

      if (table !== "ai_tasks" && held !== rows) {
        faults.push(`the next Export holds ${String(rows)} of ${String(held)} rows of ${table}`);
      }
    }

    for (const name of (await entriesOf(zip)).keys()) {
      if (saysNothing && name.includes("/items/") && !again.has(name)) {
        faults.push(`the next Export lacks ${name}`);
      }
    }

    if (!restoredTwice) return faults;

    const second = await Instance.start();

    try {
      await second.setUp();
      await startedRestore(second, zipOf(again));

      const { state } = await settledRestore(second, ["done", "failed", "paused"]);

      if (state !== "done") faults.push(`the zip of the next Export is ${state}`);
    } finally {
      await second.close();
    }

    return faults;
  } finally {
    await target.close();
  }
}

const faultsWhenTaken = async (zip: Uint8Array) =>
  (await faultsOf(zip)).filter((fault) => fault !== REFUSED);

describe("a Restore of a zip that no Export wrote", () => {
  let source: Instance;
  let entries: Entries;
  let ids: ReadonlyArray<z.infer<typeof IdSchema>>;
  let texts: ReadonlyArray<z.infer<typeof ColumnSchema>>;

  beforeAll(async () => {
    const site = await outsideServer(answered);

    source = await Instance.start();
    vi.spyOn(source.core.network, "get").mockImplementation(site.network.get);
    await source.setUp();
    await savedLibrary(source, { inlineText: 1, fileText: 1 });
    await source.send("POST", "/api/items", { url: "https://example.com/pictured" });
    await source.settledItem(3);
    entries = new Map(
      Array.from(await entriesOf(await exportedZip(source)), ([name, bytes]) => [
        name,
        bytes.length > LONG_BYTES ? bytes.slice(0, LONG_BYTES) : bytes,
      ]),
    );
    ids = source.database.rows(IdSchema, IDS);
    texts = source.database.rows(ColumnSchema, TEXTS);
    await site.stop();
  });

  afterAll(() => source.close());

  it("keeps every row and file of an unchanged zip through the next Export", async () => {
    assert.deepEqual(await faultsOf(zipOf(entries), true), []);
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

      for (const fault of await faultsWhenTaken(zipOf(renamed))) {
        faults.push(`${numbered}: ${fault}`);
      }
    }

    assert.ok(changed.includes("items") && changed.includes("media"), changed.join());
    assert.deepEqual(faults, []);
  });

  it("refuses a zip that holds less or more than it says", async () => {
    const { tables } = manifestOf(entries);
    const droppable = new Set(
      source.database.rows(ColumnSchema, UNNOTICED).map(({ table, name }) => `${table}.${name}`),
    );
    let target = await Instance.start();
    const taken: Array<string> = [];

    const tried = async (what: string, changed: Entries) => {
      await startedRestore(target, zipOf(changed));

      const { state } = await settledRestore(target, ["done", "failed", "paused"]);

      if (state === "failed") return;

      taken.push(`${what} is ${state}`);
      await target.close();
      target = await Instance.start();
      await target.setUp();
    };

    try {
      await target.setUp();

      for (const [table, { files, rows, ...layout }] of Object.entries(tables)) {
        const [first] = files;

        if (first === undefined || rows === 0) continue;

        const lines = linesOf(entryOf(entries, `${rootOf(entries)}${first}`));
        const [line = "{}"] = lines;
        const optional = z.array(z.string()).parse(layout["optional"] ?? []);
        const needed = Object.keys(RowSchema.parse(JSON.parse(line))).filter(
          (column) => droppable.has(`${table}.${column}`) && !optional.includes(column),
        );

        for (const column of needed) {
          await tried(
            `${table} without ${column}`,
            withRows(entries, (each, row) =>
              each === table
                ? Object.fromEntries(Object.entries(row).filter(([name]) => name !== column))
                : row,
            ),
          );
        }

        await tried(
          `a file of ${table} that the manifest leaves out`,
          withManifest(
            withEntry(
              entries,
              `${rootOf(entries)}records/${table}.${String(files.length + 1)}.jsonl`,
              TEXT.encode(`${line}\n`),
            ),
            (manifest) => ({
              ...manifest,
              tables: { ...manifest.tables, [table]: { ...tables[table], files, rows: rows + 1 } },
            }),
          ),
        );
      }
    } finally {
      await target.close();
    }

    assert.ok(droppable.size > 0);
    assert.deepEqual(taken, []);
  });

  it("names no file that the zip lacks", async () => {
    const without = new Map([...entries].filter(([name]) => !name.includes("/items/")));

    assert.ok(without.size < entries.size);
    assert.deepEqual(await faultsWhenTaken(zipOf(without)), []);
  });

  it("stores no file name that the file store refuses", async () => {
    const renamed = new Map(
      Array.from(
        withRows(entries, (_, row) => RowSchema.parse(JSON.parse(long(JSON.stringify(row))))),
        ([name, bytes]) => [long(name), bytes],
      ),
    );

    assert.deepEqual(await faultsWhenTaken(zipOf(renamed)), []);
  });

  it("refuses an empty text of the owner, or keeps it", async () => {
    const faults: Array<string> = [];

    for (const { table, name } of texts) {
      const emptied = withRows(entries, (each, row) =>
        each === table ? { ...row, [name]: "" } : row,
      );

      for (const fault of await faultsWhenTaken(zipOf(emptied))) {
        faults.push(`${table}.${name}: ${fault}`);
      }
    }

    assert.ok(texts.length > 0);
    assert.deepEqual(faults, []);
  });
});
