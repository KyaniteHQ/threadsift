import { z } from "zod";

import {
  RESTORE_ID_LIMIT,
  RESTORE_MANIFEST_BYTES,
} from "../../../core/contract/restore-contract.ts";
import {
  ManifestSchema,
  CHANGES_FOLDER,
  changeRecordPaths,
  manifestName,
  recordPath,
  recordTableOf,
  storedFileOf,
} from "./export-format.ts";
import type { Manifest } from "./export-format.ts";
import { parsedJsonBytes } from "./restore-lines.ts";
import { isFolderEntry, recordLayout, streamKey } from "./restore-record-entries.ts";
import type { RecordLayout } from "./restore-record-entries.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import { RESTORE_TABLES, tableSpec } from "./restore-registry.ts";
import type { Release } from "./restore-source.ts";
import { entryBytes, entryKey } from "./zip-read.ts";
import type { ZipDirectory, ZipSource } from "./zip-read.ts";

const ReleaseSchema = z.object({ migration: z.string().nullable() }).readonly();

function manifestOf<Schema extends z.ZodType>(schema: Schema, bytes: Uint8Array): z.output<Schema> {
  const manifest = parsedJsonBytes(schema, bytes);

  if (manifest === null) {
    throw new RestoreRefused("format", "The manifest is not in the export format");
  }

  return manifest;
}

export async function readManifest(
  source: Readonly<ZipSource>,
  directory: Readonly<ZipDirectory>,
  running: string | null,
): Promise<Manifest> {
  const entry = directory.entries.find(({ name }) => name === manifestName(directory.root));

  if (entry === undefined) throw new RestoreRefused("no-manifest", "The zip has no manifest");

  if (entry.size > RESTORE_MANIFEST_BYTES) {
    throw new RestoreRefused("format", "The manifest is too large");
  }

  const bytes = await entryBytes(source, entry);
  const { migration } = manifestOf(ReleaseSchema, bytes);

  if (migration === null || migration !== running) {
    throw new RestoreRefused(
      "other-release",
      "The export migration does not match the running migration",
    );
  }

  return manifestOf(ManifestSchema, bytes);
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

function checkedChanges({ changes }: Readonly<Manifest>, directory: Readonly<ZipDirectory>): void {
  if (!changes.every(({ table }) => known(table))) {
    throw new RestoreRefused(
      "unknown-table",
      "The manifest names changed records of a table this release does not restore",
    );
  }

  const streams = new Set(changes.map((records) => streamKey(records)));

  refusedUnless(
    streams.size === changes.length,
    "The manifest lists the changed records of a table twice for one pass",
  );
  refusedUnless(
    changes.reduce((total, { files }) => total + files, 0) <= directory.entries.length,
    "The manifest names more files of changed records than the zip holds",
  );
}

function checkedEntries({ manifest, directory }: Readonly<Release>, layout: RecordLayout): void {
  const listed = new Set(
    [
      ...Object.values(manifest.tables).flatMap(({ files }) => files),
      ...changeRecordPaths(manifest),
    ].map((file) => `${directory.root}/${file}`),
  );

  const passes = new Set<number>();
  for (const entry of directory.entries) {
    if (isFolderEntry(entry)) continue;
    const table = recordTableOf(directory, entry.name);

    if (table !== null) {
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
      continue;
    }

    const key = entryKey(directory, entry);
    if (key.startsWith(CHANGES_FOLDER)) {
      const { pass } = storedFileOf(key);
      refusedUnless(
        pass !== 0 && manifest.filePasses.includes(pass),
        "The zip holds an unlisted or invalid file pass",
      );
      passes.add(pass);
    }
  }

  refusedUnless(
    passes.size === manifest.filePasses.length,
    "The manifest lists a file pass the zip does not hold",
  );
  const held = new Set(directory.entries.map(({ name }) => name));

  for (const name of listed) {
    if (!held.has(name)) {
      throw new RestoreRefused("format", "The manifest lists a record file the zip does not hold");
    }
  }
}

export function checkedTables(release: Readonly<Release>): RecordLayout {
  const { manifest, directory } = release;

  checkedManifest(manifest);
  checkedChanges(manifest, directory);

  const layout = recordLayout(release);

  checkedEntries(release, layout);

  return layout;
}
