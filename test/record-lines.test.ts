import { randomBytes } from "node:crypto";
import { crc32 as zlibCrc32 } from "node:zlib";

import { describe, expect, it } from "vitest";

import { OPEN_WORK_FIELD } from "../src/core/contract/open-work.ts";
import { crc32 } from "../src/features/backup/core/crc32.ts";
import { parsedRow } from "../src/features/backup/core/restore-lines.ts";
import { lineVerdict } from "../src/features/backup/core/restore-registry.ts";
import { knownTable } from "../src/features/backup/core/restore-rows.ts";

const lineOf = (text: string) => new TextEncoder().encode(text);

describe("a line of a record file", () => {
  it("is a record only when it holds one JSON object", () => {
    expect(parsedRow(lineOf('{"id":1,"title":null}'))).toStrictEqual({ id: 1, title: null });

    for (const text of ["[1]", "null", "1", '"id"', "", '{"id":1']) {
      expect([text, parsedRow(lineOf(text))]).toStrictEqual([text, null]);
    }

    expect(parsedRow(Uint8Array.of(0x7b, 0xff, 0x7d))).toBeNull();
  });

  it("drops a cell named __proto__, which is no column", () => {
    const row = parsedRow(lineOf('{"id":1,"__proto__":{"title":"x"}}'));

    expect(Object.keys(row ?? {})).toStrictEqual(["id"]);
    expect(row?.["title"]).toBeUndefined();
  });
});

describe("the columns of a record", () => {
  it("may leave out an optional one, and no other, and may hold no unknown one", () => {
    const spec = knownTable("items");
    const columns = Object.fromEntries(spec.columns.map(({ name }) => [name, null]));

    expect(lineVerdict(spec, columns)).toBe("format");
    expect(lineVerdict(spec, { ...columns, [OPEN_WORK_FIELD]: null })).toBe("format");
    expect(lineVerdict(spec, { ...columns, surplus: null })).toBe("unknown-column");
    expect(lineVerdict(spec, { [OPEN_WORK_FIELD]: null })).toBe("missing-column");
  });
});

describe("the checksum of a zip", () => {
  it("is the one of zlib for each length and start, whole or in two parts", () => {
    const bytes = randomBytes(64);

    for (let from = 0; from < 9; from += 1) {
      for (let to = from; to <= bytes.length; to += 1) {
        const part = bytes.subarray(from, to);
        const cut = part.length >> 1;

        expect(crc32(part)).toBe(zlibCrc32(part));
        expect(crc32(part.subarray(cut), crc32(part.subarray(0, cut)))).toBe(zlibCrc32(part));
      }
    }
  });
});
