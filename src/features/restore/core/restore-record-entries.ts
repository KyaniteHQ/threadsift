import { recordFileOf } from "../../archive/core/export-format.ts";
import type { Manifest, NumberedRecordFile } from "../../archive/core/export-format.ts";
import { entryKey } from "../../archive/core/zip-read.ts";
import type { ZipEntry } from "../../archive/core/zip-read.ts";
import { RESTORE_ORDER } from "./restore-registry.ts";
import type { Release } from "./restore-source.ts";

export interface RecordFile {
  readonly table: string;
  readonly pass: number | null;
  readonly position: number;
  readonly entry: ZipEntry;
}

export function isFolderEntry({ name, size }: Readonly<ZipEntry>): boolean {
  return name.endsWith("/") && size === 0;
}

export type RecordLayout = (entry: Readonly<ZipEntry>) => RecordFile | null;

export const streamKey = ({ table, pass }: Readonly<Pick<RecordFile, "table" | "pass">>) =>
  `${String(pass)}/${table}`;

const holdsRows = ({ tables }: Readonly<Manifest>, table: string) => (tables[table]?.rows ?? 0) > 0;

function placed(manifest: Readonly<Manifest>, key: string): NumberedRecordFile | null {
  const file = recordFileOf(manifest, key);

  return file === null || file.pass !== null || holdsRows(manifest, file.table) ? file : null;
}

interface Segment {
  readonly table: string;
  readonly pass: number | null;
  readonly files: number;
}

function starts(manifest: Readonly<Manifest>): ReadonlyMap<string, number> {
  const first = new Map<string, number>();
  let next = 0;

  for (const table of RESTORE_ORDER) {
    const ordinary: Segment = {
      table,
      pass: null,
      files: holdsRows(manifest, table) ? (manifest.tables[table]?.files.length ?? 0) : 0,
    };
    const changed: ReadonlyArray<Segment> = manifest.changes
      .filter((records) => records.table === table)
      .toSorted((left, right) => left.pass - right.pass);

    for (const segment of [...changed, ordinary]) {
      first.set(streamKey(segment), next);
      next += segment.files;
    }
  }

  return first;
}

export function recordLayout({ directory, manifest }: Readonly<Release>): RecordLayout {
  const first = starts(manifest);

  return (entry) => {
    const file = placed(manifest, entryKey(directory, entry));
    const start = file === null ? undefined : first.get(streamKey(file));

    return file === null || start === undefined
      ? null
      : { table: file.table, pass: file.pass, position: start + file.number - 1, entry };
  };
}

export function firstRecordFile(
  release: Readonly<Release>,
  test: (file: Readonly<RecordFile>) => boolean,
): RecordFile | null {
  const layout = recordLayout(release);
  let found: RecordFile | null = null;

  for (const entry of release.directory.entries) {
    const file = layout(entry);

    if (file !== null && test(file) && (found === null || file.position < found.position)) {
      found = file;
    }
  }

  return found;
}
