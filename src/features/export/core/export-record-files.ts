import type { ExportTally } from "../../../core/contract/export-contract.ts";
import { recordPath } from "./export-format.ts";
import { recordEntries } from "./export-records.ts";
import type { RecordRow } from "./export-records.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

export interface Taken {
  readonly table: string;
  readonly lines: ReadonlyArray<Uint8Array>;
}

export function takenFrom(table: string, rows: ReadonlyArray<RecordRow>): Taken {
  return { table, lines: rows.map((row) => TEXT.encode(`${JSON.stringify(row)}\n`)) };
}

export function takenBytes({ lines }: Readonly<Taken>): number {
  return lines.reduce((sum, line) => sum + line.length, 0);
}

export function recordFiles(
  root: string,
  tally: Readonly<ExportTally>,
  { taken, finished }: Readonly<{ taken: ReadonlyArray<Taken>; finished: ReadonlyArray<string> }>,
) {
  const tables = [...new Set([...taken.map(({ table }) => table), ...finished])];
  const counted = { ...tally.tables };
  const files: Array<ZipFile> = [];

  for (const table of tables) {
    const lines = taken.filter((one) => one.table === table).flatMap((one) => one.lines);
    const before = counted[table] ?? { files: 0, rows: 0 };
    const entries = recordEntries(lines);

    const written =
      entries.length === 0 && before.files === 0 && finished.includes(table)
        ? [new Uint8Array(0)]
        : entries;

    written.forEach((bytes, at) => {
      files.push({ name: `${root}/${recordPath(table, before.files + at + 1)}`, bytes });
    });
    counted[table] = { files: before.files + written.length, rows: before.rows + lines.length };
  }

  return { files, tally: { ...tally, tables: counted } };
}
