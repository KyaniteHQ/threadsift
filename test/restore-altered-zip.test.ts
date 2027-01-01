import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, onTestFinished, vi } from "vitest";
import type { z } from "zod";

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
  withManifest,
  withoutEntry,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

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

describe("a Restore of a zip that no Export wrote", () => {
  let source: Instance;
  let stopSite: () => Promise<void> | void = NOTHING;
  let whole: Uint8Array;
  let entries: Entries;

  beforeAll(async () => {
    const site = await outsideServer(answered);

    stopSite = site.stop;
    source = await Instance.start();
    vi.spyOn(source.core.network, "get").mockImplementation(site.network.get);
    await source.setUp();
    await savedLibrary(source, { inlineText: 1, fileText: 1 });
    await source.send("POST", "/api/v1/items", { url: "https://example.com/pictured" });
    await source.settledItem(3);
    whole = await exportedZip(source);
    entries = new Map(
      Array.from(await entriesOf(whole), ([name, bytes]) => [
        name,
        bytes.length > LONG_BYTES ? bytes.slice(0, LONG_BYTES) : bytes,
      ]),
    );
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

  it("takes the newest listed file even when its pass has no records", async (t) => {
    const target = await Instance.start();
    t.onTestFinished(() => target.close());
    await target.setUp();
    const altered = new Map(
      withManifest(entries, (manifest) => ({ ...manifest, filePasses: [1, 3] })),
    );
    const root = rootOf(entries);
    const file = [...entries.keys()].find((name) => name.includes("/post-"));
    assert.ok(file !== undefined);
    const key = file.slice(root.length);
    altered.set(`${root}changes/3/${key}`, TEXT.encode("Latest text."));
    altered.set(`${root}changes/1/${key}`, TEXT.encode("Earlier text."));
    await restored(target, zipOf(altered));
    const id = Number(key.split("/")[1]);
    assert.equal((await target.detail(id)).postText, "Latest text.");
  });

  it.each([
    { folder: "2", passes: [1] },
    { folder: "01", passes: [1] },
    { folder: "0", passes: [1] },
    { folder: "51", passes: [1] },
    { folder: "1", passes: [1, 51] },
    { folder: "bad", passes: [1] },
    { folder: "1", passes: [1, 2] },
    { folder: "1", passes: [1, 1] },
    { folder: "1", passes: [2, 1] },
  ])(
    "refuses file pass $folder against $passes before writing rows",
    async ({ folder, passes }) => {
      const target = await Instance.start();
      onTestFinished(() => target.close());
      await target.setUp();
      const altered = new Map(
        withManifest(entries, (manifest) => ({ ...manifest, filePasses: passes })),
      );
      const root = rootOf(entries);
      const file = [...entries.keys()].find((name) => name.includes("/post-"));
      assert.ok(file !== undefined);
      const key = file.slice(root.length);
      altered.set(`${root}changes/1/${key}`, entryOf(entries, file));
      altered.set(`${root}changes/${folder}/${key}`, TEXT.encode("forged"));
      const status = await ended(target, zipOf(altered));
      assert.equal(status.state, "failed");
      assert.equal(status.failure, "format");
      assert.equal(target.database.rowCount("items"), 0);
    },
  );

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
