import { RESTORE_PART_BYTES } from "../../../core/contract/limits.ts";
import { partLength, restoreDirectoryLimits } from "../../../core/contract/restore-contract.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import type { Manifest } from "./export-format.ts";
import { selectedParts } from "./restore-manifest.ts";
import type { Upload } from "./restore-manifest.ts";
import { RestoreRefused, restoreRefusalOf } from "./restore-refusal.ts";
import { checkedPlacement, readDirectory } from "./zip-directory.ts";
import type { ZipDirectory, ZipSource } from "./zip-read.ts";

export interface Release {
  readonly directory: ZipDirectory;
  readonly manifest: Manifest;
}

type UploadedZip = Upload & Readonly<Pick<RestoreRow, "bytes">>;

async function* complete(
  body: ReadableStream<Uint8Array>,
  length: number,
): AsyncGenerator<Uint8Array> {
  let given = 0;

  for await (const chunk of body) {
    given += chunk.length;
    yield chunk;
  }

  if (given !== length) {
    throw new RestoreRefused(
      "incomplete-upload",
      "An uploaded part is shorter than it was announced",
    );
  }
}

async function* readFrom(
  files: Pick<FileStore, "get">,
  zip: Readonly<UploadedZip>,
  selected: Readonly<ReadonlyMap<number, string>>,
  { at, end }: Readonly<{ at: number; end: number }>,
): AsyncGenerator<Uint8Array> {
  let next = at;

  while (next < end) {
    const part = Math.floor(next / RESTORE_PART_BYTES) + 1;
    const offset = next - (part - 1) * RESTORE_PART_BYTES;
    const length = Math.min(end - next, partLength(zip, part) - offset);
    const key = selected.get(part);
    // oxlint-disable-next-line eslint/no-await-in-loop -- The parts are read in order, one at a time.
    const body = key === undefined ? null : await files.get(key, { offset, length });

    if (body === null) {
      throw new RestoreRefused("incomplete-upload", "An uploaded part is missing");
    }

    yield* complete(body, length);
    next += length;
  }
}

export function partSource(files: Pick<FileStore, "get">, zip: Readonly<UploadedZip>): ZipSource {
  const selected = selectedParts(zip);

  return {
    size: zip.bytes,
    read: (offset, length) => readFrom(files, zip, selected, { at: offset, end: offset + length }),
  };
}

export function readRestoreDirectory(
  source: Readonly<ZipSource>,
  entryLimit: number,
): Promise<ZipDirectory> {
  return readDirectory(source, restoreDirectoryLimits(entryLimit));
}

export async function listsTooManyEntries(
  source: Readonly<ZipSource>,
  entryLimit: number,
): Promise<boolean> {
  try {
    await checkedPlacement(source, restoreDirectoryLimits(entryLimit));

    return false;
  } catch (error) {
    const refusal = restoreRefusalOf(error);

    if (refusal === null) throw error;

    return refusal.code === "too-many-entries";
  }
}
