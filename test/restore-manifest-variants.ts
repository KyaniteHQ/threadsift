import assert from "node:assert/strict";

import { z } from "zod";

import type { RestoreRefusal } from "../src/core/contract/restore-contract.ts";
import { backupTable } from "../src/core/kernel/backup-tables.ts";
import type { Variant } from "./restore-check-variants.ts";
import {
  TEXT,
  entryOf,
  nameEndingWith,
  recordLines,
  rootOf,
  withChangeLines,
  withEntry,
  withManifest,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const ManifestRecord = z.record(z.string(), z.unknown());

function withTableLayout(
  entries: Entries,
  table: string,
  layout: Readonly<{ columns?: ReadonlyArray<string>; optional?: ReadonlyArray<string> }>,
): Entries {
  return withManifest(entries, (manifest) => {
    const held = manifest.tables[table];

    assert.ok(held !== undefined, `the manifest lists ${table}`);

    return { ...manifest, tables: { ...manifest.tables, [table]: { ...held, ...layout } } };
  });
}

function withManifestFields(
  entries: Entries,
  change: (manifest: z.infer<typeof ManifestRecord>) => z.infer<typeof ManifestRecord>,
): Entries {
  const name = nameEndingWith(entries, "/threadsift.json");
  const manifest = ManifestRecord.parse(
    JSON.parse(new TextDecoder().decode(entryOf(entries, name))),
  );

  return withEntry(entries, name, TEXT.encode(JSON.stringify(change(manifest), null, 2)));
}

function withoutOpenItems(entries: Entries): Entries {
  return withManifestFields(entries, ({ openItems: _count, ...rest }) => rest);
}

function ofEarlierRelease(entries: Entries): Entries {
  return withManifestFields(entries, ({ changes: _changes, ...rest }) => ({
    ...rest,
    format: 2,
    migration: "0000_baseline.sql",
  }));
}

export const MANIFEST_VARIANTS: ReadonlyArray<readonly [RestoreRefusal, string, Variant]> = [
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
  [
    "other-build",
    "a manifest whose table leaves out a column this build writes",
    (entries) =>
      zipOf(
        withTableLayout(entries, "topics", { columns: backupTable("topics").columns.slice(1) }),
      ),
  ],
  [
    "other-build",
    "a manifest whose Item table lists no optional fields",
    (entries) => zipOf(withTableLayout(entries, "items", { optional: [] })),
  ],
  [
    "other-release",
    "a manifest of an earlier format from an earlier migration",
    (entries) => zipOf(ofEarlierRelease(entries)),
  ],
  [
    "unknown-table",
    "changed records of a table this release does not restore",
    (entries) => zipOf(withChangeLines(entries, 1, "ghosts", ["[1]"])),
  ],
  [
    "unknown-column",
    "a changed record with a column the table lacks",
    (entries) =>
      zipOf(
        withChangeLines(entries, 1, "topics", [
          (recordLines(entries, "topics")[0] ?? "").replace(/\}$/u, ',"bogus":1}'),
        ]),
      ),
  ],
  [
    "format",
    "the key of a deleted row that its key column cannot hold",
    (entries) => zipOf(withChangeLines(entries, 1, "topics", ['["1"]'])),
  ],
  [
    "format",
    "the key of a deleted Reddit setting that is not 1",
    (entries) => zipOf(withChangeLines(entries, 1, "reddit_settings", ["[7]"])),
  ],
  [
    "format",
    "a manifest without the count of items with open work",
    (entries) => zipOf(withoutOpenItems(entries)),
  ],
];

const LISTED_CHANGE = { pass: 1, table: "topics", files: 1, rows: 1 };

const changedPath = (entries: Entries) => `${rootOf(entries)}changes/1/records/topics.1.jsonl`;

export const CHANGE_REFUSALS: ReadonlyArray<(entries: Entries) => Uint8Array> = [
  (entries) =>
    zipOf(withManifest(entries, (manifest) => ({ ...manifest, changes: [LISTED_CHANGE] }))),
  (entries) => zipOf(withEntry(entries, changedPath(entries), TEXT.encode(""))),
  (entries) => zipOf(withChangeLines(entries, 1, "topics", ["[1,2]"])),
  (entries) =>
    zipOf(
      withManifest(withChangeLines(entries, 1, "topics", ["[1]"]), (manifest) => ({
        ...manifest,
        changes: [...manifest.changes, ...manifest.changes],
      })),
    ),
  (entries) =>
    zipOf(
      withManifest(withChangeLines(entries, 1, "topics", ["[1]"]), (manifest) => ({
        ...manifest,
        changes: [{ ...LISTED_CHANGE, rows: 2 }],
      })),
    ),
];
