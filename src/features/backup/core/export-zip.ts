import { tallyOf } from "../../../core/contract/export-contract.ts";
import { exportPieceKey, exportTailKey } from "../../../core/contract/file-keys.ts";
import type { ExportPiece } from "../../../core/contract/file-keys.ts";
import type { ByteRange } from "../../../core/kernel/file-store.ts";
import type { ExportRow, JobRow } from "../../../core/schema/schema.ts";
import type { BuiltSlice } from "./export-slice.ts";
import { dosTimeOf, endOfArchive, packFiles } from "./zip.ts";

export interface PackedSlice extends Readonly<
  Pick<ExportRow, "entries" | "dataBytes" | "dirBytes">
> {
  readonly objects: ReadonlyArray<Readonly<{ key: string; bytes: Uint8Array }>>;
  readonly tailBytes: number | null;
}

const CLAIMS_OF_A_JOB = 1_000_000;

export function generationOf({ id, claims }: Readonly<Pick<JobRow, "id" | "claims">>): number {
  return id * CLAIMS_OF_A_JOB + claims;
}

export function packedSlice(
  run: Readonly<ExportRow>,
  slice: Readonly<Pick<BuiltSlice, "files" | "finished">>,
  generation: number,
): PackedSlice {
  const packed = packFiles(slice.files, { offset: run.dataBytes, dos: dosTimeOf(run.createdAt) });
  const part = run.parts + 1;
  const entries = run.entries + slice.files.length;
  const dataBytes = run.dataBytes + packed.data.length;
  const dirBytes = run.dirBytes + packed.directory.length;

  const tail = slice.finished
    ? endOfArchive({ entries, directoryOffset: dataBytes, directorySize: dirBytes })
    : null;

  return {
    objects: [
      { key: exportPieceKey(run.id, "part", part, generation), bytes: packed.data },
      { key: exportPieceKey(run.id, "dir", part, generation), bytes: packed.directory },
      ...(tail === null ? [] : [{ key: exportTailKey(run.id, generation), bytes: tail }]),
    ],
    entries,
    dataBytes,
    dirBytes,
    tailBytes: tail?.length ?? null,
  };
}

export function zipSize(
  run: Readonly<Pick<ExportRow, "dataBytes" | "dirBytes" | "tailBytes">>,
): number {
  return run.dataBytes + run.dirBytes + run.tailBytes;
}

export interface StoredRange {
  readonly key: string;
  readonly range?: ByteRange;
}

interface ZipObject {
  readonly key: string;
  readonly bytes: number;
}

export interface StoredZip {
  readonly ranges: ReadonlyArray<StoredRange>;
  readonly size: number;
  readonly objects: ReadonlyArray<ZipObject> | null;
}

export function rangesOf(
  objects: ReadonlyArray<ZipObject>,
  { offset, length }: ByteRange,
): ReadonlyArray<StoredRange> {
  const end = offset + length;
  let start = 0;

  return objects.flatMap(({ key, bytes }) => {
    const from = Math.max(offset - start, 0);
    const upto = Math.min(end - start, bytes);

    start += bytes;

    return upto > from ? [{ key, range: { offset: from, length: upto - from } }] : [];
  });
}

export function storedZip(
  run: Readonly<Pick<ExportRow, "id" | "tally" | "dataBytes" | "dirBytes" | "tailBytes">>,
): StoredZip | null {
  const { generations, pieces } = tallyOf(run);
  const tail = generations.at(-1);

  if (tail === undefined) return null;

  const named = (piece: ExportPiece) =>
    generations.map((generation, at) => exportPieceKey(run.id, piece, at + 1, generation));

  const keys = [...named("part"), ...named("dir"), exportTailKey(run.id, tail)];
  const lengths = [
    ...pieces.map(({ data }) => data),
    ...pieces.map(({ directory }) => directory),
    run.tailBytes,
  ];
  const objects = keys.map((key, at) => ({ key, bytes: lengths[at] ?? 0 }));

  return {
    ranges: keys.map((key) => ({ key })),
    size: zipSize(run),
    objects: pieces.length === generations.length ? objects : null,
  };
}
