import { joinedBytes } from "../../../core/contract/encoding.ts";
import { EXPORT_ENTRY_BYTES } from "../../../core/contract/export-contract.ts";
import type { ExportTally, RefusedRecords } from "../../../core/contract/export-contract.ts";
import { recordPath } from "./export-format.ts";
import type { RecordRow } from "./export-records.ts";
import { refusedRecord, withRefused } from "./export-refused-records.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

export function recordEntries(lines: ReadonlyArray<Uint8Array>): ReadonlyArray<Uint8Array> {
  const entries: Array<Uint8Array> = [];
  let current: Array<Uint8Array> = [];
  let bytes = 0;

  for (const line of lines) {
    if (bytes > 0 && bytes + line.length > EXPORT_ENTRY_BYTES) {
      entries.push(joinedBytes(current));
      current = [];
      bytes = 0;
    }

    current.push(line);
    bytes += line.length;
  }

  return bytes === 0 ? entries : [...entries, joinedBytes(current)];
}

export interface Taken {
  readonly table: string;
  readonly lines: ReadonlyArray<Uint8Array>;
  readonly refused: ReadonlyArray<RefusedRecords | null>;
}

export function takenFrom(table: string, rows: ReadonlyArray<RecordRow>, rowLimit: number): Taken {
  const lines = rows.map((row) => TEXT.encode(`${JSON.stringify(row)}\n`));

  return {
    table,
    lines,
    refused: lines.map((line, at) =>
      refusedRecord({ table, pass: null, rowLimit }, rows[at] ?? {}, line),
    ),
  };
}

export function takenBytes({ lines }: Readonly<Taken>): number {
  return lines.reduce((sum, line) => sum + line.length, 0);
}

export function recordFiles(
  root: string,
  tally: Readonly<ExportTally>,
  { taken, finished }: Readonly<{ taken: ReadonlyArray<Taken>; finished: ReadonlyArray<string> }>,
) {
  const takenByTable = Map.groupBy(taken, ({ table }) => table);
  const ended = new Set(finished);
  const tables = new Set([...takenByTable.keys(), ...ended]);
  const counted = { ...tally.tables };
  const files: Array<ZipFile> = [];

  for (const table of tables) {
    const lines = (takenByTable.get(table) ?? []).flatMap((one) => one.lines);
    const before = counted[table] ?? { files: 0, rows: 0 };
    const entries = recordEntries(lines);

    const written =
      entries.length === 0 && before.files === 0 && ended.has(table)
        ? [new Uint8Array(0)]
        : entries;

    written.forEach((bytes, at) => {
      files.push({ name: `${root}/${recordPath(table, before.files + at + 1)}`, bytes });
    });
    counted[table] = { files: before.files + written.length, rows: before.rows + lines.length };
  }

  const refused = withRefused(
    tally.refused,
    taken.flatMap((part) => part.refused),
  );

  return { files, tally: { ...tally, tables: counted, refused } };
}
