import { and, gt, lte } from "drizzle-orm";

import { EXPORT_SLICE_BYTES } from "../../../core/contract/export-contract.ts";
import type {
  ChangeRecords,
  ChangesTally,
  RefusedRecords,
  StoredFiles,
} from "../../../core/contract/export-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { libraryChanges } from "../../../core/schema/schema.ts";
import { changeRecordPath } from "./export-format.ts";
import type { ChangeSpan } from "./export-pages.ts";
import { recordEntries } from "./export-record-files.ts";
import type { RecordRow } from "./export-records.ts";
import { refusedRecord, withRefused } from "./export-refused-records.ts";
import { withStoredFiles } from "./export-stored-files.ts";
import type { ZipFile } from "./zip.ts";

const SLICE_CALLS = 900;

type Stream = Pick<ChangeRecords, "pass" | "table">;

interface StreamLines {
  readonly stream: Stream;
  readonly lines: ReadonlyArray<Uint8Array>;
}

interface ChangeWriter {
  readonly used: () => number;
  readonly untouched: () => boolean;
  readonly callsLeft: () => number;
  readonly spend: (calls: number) => void;
  readonly line: (
    stream: Readonly<Stream>,
    bytes: Uint8Array,
    change: Readonly<{ row: RecordRow | null; key: string }>,
  ) => void;
  readonly refused: () => RefusedRecords;
  readonly found: (files: StoredFiles) => void;
  readonly stored: () => StoredFiles;
  readonly file: (name: string, bytes: Uint8Array) => boolean;
  readonly take: (...files: ReadonlyArray<ZipFile>) => boolean;
  readonly records: () => ReadonlyArray<ChangeRecords>;
  readonly files: () => ReadonlyArray<ZipFile>;
}

export interface ChangeSlice {
  readonly ports: Readonly<Pick<Ports, "db" | "files">>;
  readonly writer: ChangeWriter;
  readonly floor: number;
}

export type Pass = ChangesTally & { readonly upto: number };

export interface Staged {
  readonly changes: ChangesTally;
  readonly paused: boolean;
}

export function within({ from, upto }: Readonly<ChangeSpan>) {
  return and(gt(libraryChanges.seq, from), lte(libraryChanges.seq, upto));
}

export function hasRoom({ writer }: Readonly<ChangeSlice>, calls: number): boolean {
  return writer.used() < EXPORT_SLICE_BYTES && writer.callsLeft() >= calls;
}

function sameStream(left: Readonly<Stream>, right: Readonly<Stream>): boolean {
  return left.pass === right.pass && left.table === right.table;
}

function recordFiles(
  root: string,
  counted: ReadonlyArray<ChangeRecords>,
  { stream, lines }: Readonly<StreamLines>,
) {
  const held = counted.find((records) => sameStream(records, stream));
  const entries = recordEntries(lines);
  const first = (held?.files ?? 0) + 1;
  const records = {
    ...stream,
    files: first + entries.length - 1,
    rows: (held?.rows ?? 0) + lines.length,
  };

  return {
    counted:
      held === undefined
        ? [...counted, records]
        : counted.map((each) => (each === held ? records : each)),
    files: entries.map((bytes, at) => ({
      name: `${root}/${changeRecordPath(stream.pass, stream.table, first + at)}`,
      bytes,
    })),
  };
}

export interface SliceSpent {
  readonly used: number;
  readonly calls: number;
}

export function changeWriter(
  root: string,
  start: SliceSpent,
  {
    records: before,
    rowLimit,
    refused: refusedBefore,
    stored: storedBefore,
  }: Readonly<{
    rowLimit: number;
    records: ReadonlyArray<ChangeRecords>;
    refused: RefusedRecords;
    stored: StoredFiles;
  }>,
): ChangeWriter {
  let used = start.used;
  let calls = start.calls;
  let counted = before;
  let refused = refusedBefore;
  let stored = storedBefore;
  const written: Array<ZipFile> = [];
  const pending: Array<{ stream: Stream; lines: Array<Uint8Array> }> = [];

  const take = (...files: ReadonlyArray<ZipFile>): boolean => {
    const bytes = files.reduce((sum, file) => sum + file.bytes.length, 0);

    if (used !== 0 && used + bytes > EXPORT_SLICE_BYTES) return false;

    written.push(...files);
    used += bytes;

    return true;
  };

  return {
    used: () => used,
    untouched: () => used === 0 && calls === 0,
    callsLeft: () => SLICE_CALLS - calls,
    spend: (spent) => {
      calls += spent;
    },
    line: (stream, bytes, { row, key }) => {
      const held = pending.find((each) => sameStream(each.stream, stream));

      if (held === undefined) pending.push({ stream, lines: [bytes] });
      else held.lines.push(bytes);

      used += bytes.length;

      refused = withRefused(refused, [refusedRecord({ ...stream, rowLimit, key }, row, bytes)]);
    },
    refused: () => refused,
    found: (files) => {
      stored = withStoredFiles(stored, files);
    },
    stored: () => stored,
    file: (name, bytes) => take({ name: `${root}/${name}`, bytes }),
    take,
    records: () => {
      for (const lines of pending.splice(0)) {
        const flushed = recordFiles(root, counted, lines);

        counted = flushed.counted;
        written.push(...flushed.files);
      }

      return counted;
    },
    files: () => [...written],
  };
}
