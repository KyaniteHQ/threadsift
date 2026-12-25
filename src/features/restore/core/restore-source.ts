import type { InstallTarget } from "../../../core/contract/access-contract.ts";
import { partLength, restoreDirectoryLimits } from "../../../core/contract/restore-contract.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { Manifest } from "../../archive/core/export-format.ts";
import { checkedPlacement, readDirectory } from "../../archive/core/zip-directory.ts";
import type { ZipDirectory, ZipSource } from "../../archive/core/zip-read.ts";
import { selectedParts } from "./restore-manifest.ts";
import { RestoreRefused, restoreRefusalOf } from "./restore-refusal.ts";

export interface Release {
  readonly directory: ZipDirectory;
  readonly manifest: Manifest;
}

interface UploadedZip {
  readonly id: number;
  readonly partManifest: string | null;
  readonly parts: number;
  readonly bytes: number;
  readonly partBytes: number;
}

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
  if (at >= end) return;

  const part = Math.floor(at / zip.partBytes) + 1;
  const offset = at - (part - 1) * zip.partBytes;
  const length = Math.min(end - at, partLength(zip, part) - offset);
  const key = selected.get(part);
  const body = key === undefined ? null : await files.get(key, { offset, length });

  if (body === null) throw new RestoreRefused("incomplete-upload", "An uploaded part is missing");

  yield* complete(body, length);
  yield* readFrom(files, zip, selected, { at: at + length, end });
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
  target: InstallTarget,
): Promise<ZipDirectory> {
  return readDirectory(source, restoreDirectoryLimits(target));
}

export async function listsTooManyEntries(
  source: Readonly<ZipSource>,
  target: InstallTarget,
): Promise<boolean> {
  try {
    await checkedPlacement(source, restoreDirectoryLimits(target));

    return false;
  } catch (error) {
    const refusal = restoreRefusalOf(error);

    if (refusal === null) throw error;

    return refusal.code === "too-many-entries";
  }
}
