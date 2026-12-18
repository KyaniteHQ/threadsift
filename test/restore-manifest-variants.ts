import assert from "node:assert/strict";

import { z } from "zod";

import type { RestoreRefusal } from "../src/core/contract/restore-contract.ts";
import { backupTable } from "../src/core/kernel/backup-tables.ts";
import type { Variant } from "./restore-check-variants.ts";
import { TEXT, entryOf, nameEndingWith, withEntry, withManifest, zipOf } from "./zip-fixtures.ts";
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

function withoutOpenItems(entries: Entries): Entries {
  const name = nameEndingWith(entries, "/threadsift.json");
  const { openItems: _count, ...rest } = ManifestRecord.parse(
    JSON.parse(new TextDecoder().decode(entryOf(entries, name))),
  );

  return withEntry(entries, name, TEXT.encode(JSON.stringify(rest, null, 2)));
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
    "format",
    "a manifest without the count of items with open work",
    (entries) => zipOf(withoutOpenItems(entries)),
  ],
];
