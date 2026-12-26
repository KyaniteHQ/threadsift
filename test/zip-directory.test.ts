import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { joinedBytes } from "../src/core/contract/encoding.ts";
import {
  RESTORE_DIRECTORY_ENTRIES,
  restoreDirectoryLimits,
} from "../src/core/contract/restore-contract.ts";
import { readDirectory } from "../src/features/backup/core/zip-directory.ts";
import { ZipRefused, entryBytes } from "../src/features/backup/core/zip-read.ts";
import type { ZipSource } from "../src/features/backup/core/zip-read.ts";
import { endOfArchive, packFiles } from "../src/features/backup/core/zip.ts";
import { listedByPython } from "./python-zip.ts";
import { ZIP_DOS, TEXT, directoryOf, zipOfFiles } from "./zip-fixtures.ts";

const LIMITS = restoreDirectoryLimits(RESTORE_DIRECTORY_ENTRIES.container);

const FAR_OFFSET = 2 ** 32 + 100;

const ZIP64_END_RECORD = [0x50, 0x4b, 0x06, 0x06];

const END_RECORDS_BYTES = 22 + 56 + 20;

const fileOf = (name: string, text = "") => ({ name, bytes: TEXT.encode(text) });

const bytesAt = (zip: Uint8Array, from: number) => [...zip.subarray(from, from + 4)];

describe("the zip the Export writes is a store-mode zip, with ZIP64 records once a count passes 16 bits or an offset passes 32 bits", () => {
  it("writes ZIP64 end records for 65,536 entries that an independent zip reader and the Restore reader both list", async () => {
    const files = Array.from({ length: 65_536 }, (_, at) => fileOf(`root/${String(at)}`));
    const zip = zipOfFiles(files);
    const directory = await directoryOf(zip);

    assert.deepEqual(bytesAt(zip, zip.length - END_RECORDS_BYTES), ZIP64_END_RECORD);
    assert.equal(directory.entries.length, 65_536);
    assert.equal(directory.entries.at(-1)?.name, "root/65535");
    assert.equal(listedByPython(zip), "65536 root/65535 2026-11-24");
  });

  it("writes a 64-bit offset for an entry that starts past 4 GiB and reads its bytes there, without a zip that large", async () => {
    const packed = packFiles([fileOf("root/far.txt", "far away")], {
      offset: FAR_OFFSET,
      dos: ZIP_DOS,
    });
    const directoryOffset = FAR_OFFSET + packed.data.length;
    const end = endOfArchive({
      entries: 1,
      directoryOffset,
      directorySize: packed.directory.length,
    });

    assert.equal(end.length, END_RECORDS_BYTES);

    const source: ZipSource = {
      size: directoryOffset + packed.directory.length + end.length,
      read: async function* read(offset, length) {
        const region = new Uint8Array(length);
        const place = (bytes: Uint8Array, at: number) => {
          const from = Math.max(offset, at);
          const to = Math.min(offset + length, at + bytes.length);

          if (to > from) region.set(bytes.subarray(from - at, to - at), from - offset);
        };

        place(packed.data, FAR_OFFSET);
        place(packed.directory, directoryOffset);
        place(end, directoryOffset + packed.directory.length);

        yield await Promise.resolve(region);
      },
    };

    const directory = await readDirectory(source, LIMITS);
    const [entry] = directory.entries;

    assert.ok(entry !== undefined);
    assert.equal(entry.headerOffset, FAR_OFFSET);
    assert.equal(new TextDecoder().decode(await entryBytes(source, entry)), "far away");
  });
});

const refusalOf = async (zip: Uint8Array) => {
  try {
    await directoryOf(zip);
  } catch (error) {
    assert.ok(error instanceof ZipRefused);

    return error.message;
  }

  return null;
};

describe("the directory of an uploaded zip", () => {
  const MANIFEST = fileOf("root/threadsift.json");

  it("is refused when it lists fewer entries than the zip says", async () => {
    const { data, directory } = packFiles([MANIFEST], { offset: 0, dos: ZIP_DOS });
    const end = endOfArchive({
      entries: 2,
      directoryOffset: data.length,
      directorySize: directory.length,
    });

    assert.equal(
      await refusalOf(joinedBytes([data, directory, end])),
      "The central directory does not match the end record",
    );
  });

  it("is refused when two entries have one name, or stand in two folders", async () => {
    assert.equal(await refusalOf(zipOfFiles([MANIFEST])), null);
    assert.equal(
      await refusalOf(zipOfFiles([MANIFEST, MANIFEST])),
      "The zip holds two entries of one name",
    );
    assert.equal(
      await refusalOf(zipOfFiles([MANIFEST, fileOf("other/items.jsonl")])),
      "The entries of the zip do not share one root folder",
    );
  });
});
