import assert from "node:assert/strict";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";

import { afterEach, beforeEach, it, vi } from "vitest";

import { nodeNetwork } from "../src/targets/node/network.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

const TEXT = "What the site says, in more than a few words.";

const ENCODERS: Readonly<Record<string, (page: string) => Uint8Array<ArrayBuffer>>> = {
  gzip: (page) => new Uint8Array(gzipSync(page)),
  deflate: (page) => new Uint8Array(deflateSync(page)),
  br: (page) => new Uint8Array(brotliCompressSync(page)),
};

let site: Listening;
let offered: string | null;

beforeEach(async () => {
  offered = null;
  site = await listening((request) => {
    const encoding = new URL(request.url).pathname.slice(1);

    offered = request.headers.get("accept-encoding");

    return new Response(ENCODERS[encoding]?.(TEXT), { headers: { "content-encoding": encoding } });
  });

  const { request } = http;
  const { port } = new URL(site.url);

  vi.spyOn(http, "request").mockImplementation((url, options, answered) =>
    request(url, { ...options, hostname: "127.0.0.1", port, lookup: undefined }, answered),
  );
  syncBuiltinESMExports();
});

afterEach(async () => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  await site.stop();
});

it("reads a page in every encoding that it offers to a site", async () => {
  const pages = await Promise.all(
    Object.keys(ENCODERS).map(async (encoding) => {
      const { body } = await nodeNetwork.get(
        `http://encodings.invalid/${encoding}`,
        AbortSignal.timeout(5000),
        {},
      );

      return text(Readable.from(body));
    }),
  );

  assert.deepEqual(pages, [TEXT, TEXT, TEXT]);
  assert.deepEqual(offered?.split(", ").toSorted(), Object.keys(ENCODERS).toSorted());
});
