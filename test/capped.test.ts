import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { readPrefix } from "../src/core/kernel/capped.ts";
import { parsedJson } from "../src/core/kernel/parsed-json.ts";

const encoder = new TextEncoder();

function chunksOf(...texts: ReadonlyArray<string>): AsyncIterable<Uint8Array> {
  return {
    [Symbol.asyncIterator]: () => {
      const chunks = texts.map((text) => encoder.encode(text)).values();

      return { next: () => Promise.resolve(chunks.next()) };
    },
  };
}

async function prefixOf(limit: number): Promise<string> {
  return new TextDecoder().decode(await readPrefix(chunksOf("error code:", " 1016"), limit));
}

describe("readPrefix", () => {
  it("joins the chunks of a body and stops at the byte limit, inside a chunk when the limit falls there", async () => {
    assert.deepEqual(await Promise.all([prefixOf(64), prefixOf(14)]), [
      "error code: 1016",
      "error code: 10",
    ]);
  });
});

describe("parsedJson", () => {
  it("rethrows an exception that a schema transform throws and reads the other bad text as null", () => {
    const Throwing = z.unknown().transform(() => {
      throw new TypeError("transform failed");
    });

    assert.equal(parsedJson(z.object({ name: z.string() }), "{"), null);
    assert.throws(() => parsedJson(Throwing, "1"), { message: "transform failed" });
  });
});
