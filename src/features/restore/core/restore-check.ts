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
import { textCandidate } from "./restore-post-text.ts";
import { isFolderEntry, recordLayout } from "./restore-record-entries.ts";
import type { RecordLayout } from "./restore-record-entries.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import { RESTORE_TABLES, tableSpec } from "./restore-registry.ts";
import type { Release } from "./restore-source.ts";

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
    (entry) => !isFolderEntry(entry) && recordTableOf(directory, entry.name) !== null,
  );
  let named = 0;

  for (const [at, entry] of directory.entries.entries()) {
    if (isAgainName(directory, entry.name) && !isFolderEntry(entry)) {
      const key = entryKey(directory, entry);
      const listed = namesReplacedFile(replaced, key);

      refusedUnless(at > records && (listed || attemptFileOf(key) !== null), OTHER_FILES);
      named += listed ? 1 : 0;
    }
  }

  refusedUnless(named === replacedFileCount(replaced), OTHER_FILES);
}

function checkedEntries({ manifest, directory }: Readonly<Release>, layout: RecordLayout): void {
  const listed = new Set(
    Object.values(manifest.tables).flatMap(({ files }) =>
      files.map((file) => `${directory.root}/${file}`),
    ),
  );

  for (const entry of directory.entries) {
    const table = recordTableOf(directory, entry.name);

    if (table !== null && !isFolderEntry(entry)) {
      if (!known(table)) {
        throw new RestoreRefused(
          "unknown-table",
          "The zip holds a record file of a table this release does not restore",
        );
      }

      refusedUnless(
        listed.has(entry.name) && (entry.size === 0 || layout(entry) !== null),
        "The zip holds a record file the manifest does not list",
      );
    }
  }

  const held = new Set(directory.entries.map(({ name }) => name));

  for (const name of listed) {
    if (!held.has(name)) {
      throw new RestoreRefused("format", "The manifest lists a record file the zip does not hold");
    }
  }
}

function checkedTexts({ manifest, directory }: Readonly<Release>): void {
  if (manifest.format === 1) return;

  refusedUnless(
    directory.entries.every((entry) => textCandidate(directory, entry)?.storable !== false),
    "The zip holds a post text file whose name the Instance cannot store",
  );
}

export function checkedTables(release: Readonly<Release>): RecordLayout {
  const { manifest, directory } = release;

  checkedManifest(manifest);
  if (manifest.format === 2) checkedReplaced(manifest.replaced, directory);

  const layout = recordLayout(release);

  checkedEntries(release, layout);
  checkedAgain(manifest, directory);
  checkedTexts(release);

  return layout;
}
