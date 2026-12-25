import { and, gt, lte } from "drizzle-orm";

import { EXPORT_SLICE_BYTES } from "../../../core/contract/export-contract.ts";
import type { ChangeRecords, ChangesTally } from "../../../core/contract/export-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { libraryChanges } from "../../../core/schema/schema.ts";
import { changeRecordPath } from "../../archive/core/export-format.ts";
import type { ZipFile } from "../../archive/core/zip.ts";
import { recordEntries } from "./export-record-files.ts";

const SLICE_STATEMENTS = 900;

type Stream = Pick<ChangeRecords, "pass" | "table">;

interface StreamLines {
  readonly stream: Stream;
  readonly lines: ReadonlyArray<Uint8Array>;
}

interface ChangeWriter {
  readonly used: () => number;
  readonly untouched: () => boolean;
  readonly statementsLeft: () => number;
  readonly spend: (statements: number) => void;
  readonly line: (stream: Readonly<Stream>, bytes: Uint8Array) => void;
  readonly file: (name: string, bytes: Uint8Array) => boolean;
  readonly take: (file: Readonly<ZipFile>) => boolean;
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

export function within({ from, upto }: Readonly<Pick<Pass, "from" | "upto">>) {
  return and(gt(libraryChanges.seq, from), lte(libraryChanges.seq, upto));
}

export function hasRoom({ writer }: Readonly<ChangeSlice>, statements: number): boolean {
  return writer.used() < EXPORT_SLICE_BYTES && writer.statementsLeft() >= statements;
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

export function changeWriter(
  root: string,
  start: Readonly<{ used: number; statements: number }>,
  before: ReadonlyArray<ChangeRecords>,
): ChangeWriter {
  let used = start.used;
  let statements = start.statements;
  let counted = before;
  const written: Array<ZipFile> = [];
  const pending: Array<{ stream: Stream; lines: Array<Uint8Array> }> = [];

  const take = (file: Readonly<ZipFile>): boolean => {
    if (used !== 0 && used + file.bytes.length > EXPORT_SLICE_BYTES) return false;

    written.push(file);
    used += file.bytes.length;

    return true;
  };

  return {
    used: () => used,
    untouched: () => used === 0 && statements === 0,
    statementsLeft: () => SLICE_STATEMENTS - statements,
    spend: (spent) => {
      statements += spent;
    },
    line: (stream, bytes) => {
      const held = pending.find((each) => sameStream(each.stream, stream));

      if (held === undefined) pending.push({ stream, lines: [bytes] });
      else held.lines.push(bytes);

      used += bytes.length;
    },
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
