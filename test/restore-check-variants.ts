import assert from "node:assert/strict";

import type { RestoreRefusal } from "../src/core/contract/restore-contract.ts";
import { backupTable } from "../src/features/backup/core/backup-tables.ts";
import type { TableLayout } from "../src/features/backup/core/export-format.ts";
import type { ZipDirectory } from "../src/features/backup/core/zip-read.ts";
import {
  centralRecordOf,
  dataStartOf,
  directoryOf,
  entryMatching,
  nameEndingWith,
  rootOf,
  withEntry,
  withManifest,
  withRecordLines,
  withoutEntry,
  zipOf,
  TEXT,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const CENTRAL_METHOD_AT = 10;

type Variant = (entries: Entries, zip: Uint8Array) => Uint8Array | Promise<Uint8Array>;

const changedFirstLine = (entries: Entries, table: string, change: (row: string) => string) =>
  withRecordLines(entries, table, ([first = "", ...rest]) => [change(first), ...rest]);

async function patched(
  zip: Uint8Array,
  change: (copy: Uint8Array, directory: Readonly<ZipDirectory>) => void,
): Promise<Uint8Array> {
  const directory = await directoryOf(zip);
  const copy = zip.slice();

  change(copy, directory);

  return copy;
}

function withTableLayout(
  entries: Entries,
  table: string,
  layout: Readonly<Partial<TableLayout>>,
): Entries {
  return withManifest(entries, (manifest) => {
    const held = manifest.tables[table];

    assert.ok(held !== undefined, `the manifest lists ${table}`);

    return { ...manifest, tables: { ...manifest.tables, [table]: { ...held, ...layout } } };
  });
}

export const VARIANTS: ReadonlyArray<readonly [RestoreRefusal, string, Variant]> = [
  ["not-a-zip", "bytes that are not a zip", () => TEXT.encode("this is plain text, not a zip")],
  ["not-a-zip", "a zip with its end record cut off", (_, zip) => zip.subarray(0, zip.length - 10)],
  [
    "unsupported-compression",
    "an entry that is not stored",
    (_, zip) =>
      patched(zip, (copy, directory) => {
        const [first] = directory.entries;

        assert.ok(first !== undefined);
        new DataView(copy.buffer).setUint16(
          centralRecordOf(copy, directory, first) + CENTRAL_METHOD_AT,
          8,
          true,
        );
      }),
  ],
  [
    "bad-entry-name",
    "an entry whose name climbs to a parent folder",
    (entries) =>
      zipOf(withEntry(entries, `${rootOf(entries)}items/../escape.md`, TEXT.encode("x"))),
  ],
  [
    "no-manifest",
    "a zip with no manifest",
    (entries) => zipOf(withoutEntry(entries, nameEndingWith(entries, "/threadsift.json"))),
  ],
  [
    "format",
    "a manifest that is not JSON",
    (entries) =>
      zipOf(withEntry(entries, nameEndingWith(entries, "/threadsift.json"), TEXT.encode("{"))),
  ],
  [
    "format",
    "a manifest that counts more rows than the record files hold",
    (entries) =>
      zipOf(
        withManifest(entries, (manifest) => ({
          ...manifest,
          tables: {
            ...manifest.tables,
            items: {
              ...manifest.tables["items"],
              files: manifest.tables["items"]?.files ?? [],
              rows: 99,
            },
          },
        })),
      ),
  ],
  [
    "crc",
    "a note whose bytes changed after the checksum was written",
    (_, zip) =>
      patched(zip, (copy, directory) => {
        const at = dataStartOf(entryMatching(directory, "/items/1/note-"));

        copy[at] = (copy[at] ?? 0) ^ 0xff;
      }),
  ],
  [
    "other-release",
    "a manifest of the release before this one",
    (entries) =>
      zipOf(
        withManifest(entries, (manifest) => ({
          ...manifest,
          format: 3,
          migration: "0001_daily_copy.sql",
        })),
      ),
  ],
  [
    "unknown-column",
    "a record with a column the table lacks",
    (entries) =>
      zipOf(changedFirstLine(entries, "topics", (row) => row.replace(/\}$/u, ',"bogus":1}'))),
  ],
  [
    "other-build",
    "a manifest whose table lists a column this build does not write",
    (entries) =>
      zipOf(
        withTableLayout(entries, "topics", {
          columns: [...backupTable("topics").columns, "bogus"],
        }),
      ),
  ],
];
