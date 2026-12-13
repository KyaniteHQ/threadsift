import {
  CATALOG_TABLES,
  REPLACED_PAGE_IDS,
  REPLACED_TASK_IDS,
} from "../../../core/contract/export-contract.ts";
import {
  RESTORE_ID_LIMIT,
  RESTORE_MANIFEST_BYTES,
} from "../../../core/contract/restore-contract.ts";
import {
  ManifestSchema,
  attemptFileOf,
  isAgainName,
  manifestName,
  namesReplacedFile,
  recordPath,
  recordTableOf,
  replacedFileCount,
} from "../../export/core/export-format.ts";
import type { Manifest, Replaced } from "../../export/core/export-format.ts";
import { entryBytes, entryKey } from "../../export/core/zip-read.ts";
import type { ZipDirectory, ZipSource } from "../../export/core/zip-read.ts";
import { parsedJsonBytes } from "./restore-lines.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import { RESTORE_TABLES, tableSpec } from "./restore-registry.ts";

function manifestOf(bytes: Uint8Array): Manifest {
  const manifest = parsedJsonBytes(ManifestSchema, bytes);

  if (manifest === null) {
    throw new RestoreRefused("format", "The manifest is not in the export format");
  }

  return manifest;
}

export async function readManifest(
  source: Readonly<ZipSource>,
  directory: Readonly<ZipDirectory>,
): Promise<Manifest> {
  const entry = directory.entries.find(({ name }) => name === manifestName(directory.root));

  if (entry === undefined) throw new RestoreRefused("no-manifest", "The zip has no manifest");

  if (entry.size > RESTORE_MANIFEST_BYTES) {
    throw new RestoreRefused("format", "The manifest is too large");
  }

  return manifestOf(await entryBytes(source, entry));
}

function known(name: string): boolean {
  return tableSpec(name) !== undefined;
}

function checkedManifest(manifest: Readonly<Manifest>): void {
  if (RESTORE_TABLES.some((name) => manifest.tables[name] === undefined)) {
    throw new RestoreRefused("format", "The manifest leaves out a table of the export format");
  }

  if (!Object.keys(manifest.tables).every((name) => known(name))) {
    throw new RestoreRefused(
      "unknown-table",
      "The manifest names a table this release does not restore",
    );
  }

  if (manifest.recordsOpenWork === true && manifest.openItems === undefined) {
    throw new RestoreRefused("format", "The manifest records open work with no count of items");
  }

  if (Object.values(manifest.sequences).some((sequence) => sequence > RESTORE_ID_LIMIT)) {
    throw new RestoreRefused("format", "The manifest holds an id counter that is too large");
  }

  for (const [table, { files }] of Object.entries(manifest.tables)) {
    if (files.some((file, at) => file !== recordPath(table, at + 1))) {
      throw new RestoreRefused(
        "format",
        "The manifest lists record files the format does not name",
      );
    }
  }
}

function refusedUnless(holds: boolean, message: string): void {
  if (!holds) throw new RestoreRefused("format", message);
}

function checkedPages(
  pages: ReadonlyArray<Readonly<{ first: number; last: number; count: number }>>,
  full: (at: number) => boolean,
): boolean {
  return pages.every(
    ({ first, last, count }, at) =>
      last - first + 1 >= count &&
      full(at) &&
      (at === 0 || first > (pages[at - 1]?.last ?? Number.POSITIVE_INFINITY)),
  );
}

const TASKS_PER_ITEM = 2;

function tasksFit({ items, tasks }: Readonly<Replaced>): boolean {
  return (
    checkedPages(tasks, (at) => {
      const page = tasks[at];

      return page !== undefined && page.kept <= page.count && page.count <= REPLACED_TASK_IDS;
    }) && tasks.reduce((total, { count }) => total + count, 0) <= items * TASKS_PER_ITEM
  );
}

function checkedReplaced(replaced: Readonly<Replaced>, directory: Readonly<ZipDirectory>) {
  const { items, digests, openItems, records, index } = replaced;

  refusedUnless(
    replacedFileCount(replaced) <= directory.entries.length,
    "The manifest names more files of the replaced Items than the zip holds",
  );

  const pairs = new Set(records.map(({ folder, table }) => `${String(folder)}/${table}`));
  const catalog = new Set<string>(CATALOG_TABLES);

  refusedUnless(
    pairs.size === records.length &&
      records.every(({ folder, table }) => (folder === 0) === catalog.has(table)),
    "The manifest names a record file of the replaced Items in another folder",
  );
  refusedUnless(
    index.length === Math.ceil(items / REPLACED_PAGE_IDS) &&
      checkedPages(
        index,
        (at) =>
          index[at]?.count ===
          (at === index.length - 1 ? items - at * REPLACED_PAGE_IDS : REPLACED_PAGE_IDS),
      ) &&
      tasksFit(replaced) &&
      digests <= items &&
      openItems <= items,
    "The manifest counts the replaced Items in pages the format does not allow",
  );
}

const OTHER_FILES = "The zip holds other files of the replaced Items than the manifest names";

function checkedAgain(manifest: Readonly<Manifest>, directory: Readonly<ZipDirectory>): void {
  if (manifest.format === 1) return;

  const { replaced } = manifest;
  const records = directory.entries.findLastIndex(
    ({ name }) => recordTableOf(directory, name) !== null,
  );
  let named = 0;

  for (const [at, entry] of directory.entries.entries()) {
    if (isAgainName(directory, entry.name)) {
      const key = entryKey(directory, entry);
      const listed = namesReplacedFile(replaced, key);

      refusedUnless(at > records && (listed || attemptFileOf(key) !== null), OTHER_FILES);
      named += listed ? 1 : 0;
    }
  }

  refusedUnless(named === replacedFileCount(replaced), OTHER_FILES);
}

function checkedEntries(manifest: Readonly<Manifest>, directory: Readonly<ZipDirectory>): void {
  const listed = new Set(
    Object.values(manifest.tables).flatMap(({ files }) =>
      files.map((file) => `${directory.root}/${file}`),
    ),
  );

  for (const { name } of directory.entries) {
    const table = recordTableOf(directory, name);

    if (table !== null && !name.endsWith("/")) {
      if (!known(table)) {
        throw new RestoreRefused(
          "unknown-table",
          "The zip holds a record file of a table this release does not restore",
        );
      }

      if (!listed.has(name)) {
        throw new RestoreRefused(
          "format",
          "The zip holds a record file the manifest does not list",
        );
      }
    }
  }

  const held = new Set(directory.entries.map(({ name }) => name));

  for (const name of listed) {
    if (!held.has(name)) {
      throw new RestoreRefused("format", "The manifest lists a record file the zip does not hold");
    }
  }
}

export function checkedTables(
  manifest: Readonly<Manifest>,
  directory: Readonly<ZipDirectory>,
): void {
  checkedManifest(manifest);
  if (manifest.format === 2) checkedReplaced(manifest.replaced, directory);
  checkedEntries(manifest, directory);
  checkedAgain(manifest, directory);
}
