import assert from "node:assert/strict";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";

import { afterEach, beforeEach, it, vi } from "vitest";

import { guardedFetch } from "../src/core/kernel/fetch-guard.ts";
import { NetworkFailure } from "../src/core/kernel/network.ts";
import { nodeNetwork } from "../src/targets/node/network.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

const TEXT = "What the site says, in more than a few words.";

const ENCODERS: Readonly<Record<string, (page: string) => Uint8Array<ArrayBuffer>>> = {
  gzip: (page) => new Uint8Array(gzipSync(page)),
  deflate: (page) => new Uint8Array(deflateSync(page)),
  br: (page) => new Uint8Array(brotliCompressSync(page)),
};

const asSent = (page: string) => new TextEncoder().encode(page);

const ODD_LABELS: typeof ENCODERS = {
  "x-gzip": (page) => new Uint8Array(gzipSync(page)),
  none: asSent,
  // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- a site writes this label with the dash.
  "utf-8": asSent,
  "": asSent,
};

let site: Listening;
let offered: string | null;

beforeEach(async () => {
  offered = null;
  site = await listening((request) => {
    const encoding = new URL(request.url).pathname.slice(1);

    offered = request.headers.get("accept-encoding");

    if (encoding === "moved") {
      return new Response(null, {
        status: 301,
        headers: { location: Buffer.from("/yazı/東京").toString("latin1") },
      });
    }

    if (encoding === "nothing") {
      return new Response(null, {
        status: 302,
        headers: { "content-encoding": "gzip", location: "/gzip" },
      });
    }

    const encode = ENCODERS[encoding] ?? ODD_LABELS[encoding];

    return new Response(encode?.(TEXT), { headers: { "content-encoding": encoding } });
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

it("does not ask the public address of its own machine, also when a link names it as a number", async () => {
  const own = "93.184.216.34";
  vi.spyOn(os, "networkInterfaces").mockReturnValue({
    eth0: [
      {
        address: own,
        netmask: "255.255.255.0",
        family: "IPv4",
        mac: "00:00:00:00:00:00",
        internal: false,
        cidr: `${own}/24`,
      },
    ],
  });

  syncBuiltinESMExports();

  await assert.rejects(
    nodeNetwork.get(`http://${own}/`, AbortSignal.abort(), {}),
    (cause) => cause instanceof NetworkFailure && cause.reason === "refused",
  );
});

const pagesIn = (encodings: ReadonlyArray<string>) =>
  Promise.all(
    encodings.map(async (encoding) => {
      const { body } = await nodeNetwork.get(
        `http://encodings.invalid/${encoding}`,
        AbortSignal.timeout(5000),
        {},
      );

      return text(Readable.from(body));
    }),
  );

it("reads a page in every encoding that it offers to a site", async () => {
  assert.deepEqual(await pagesIn(Object.keys(ENCODERS)), [TEXT, TEXT, TEXT]);
  assert.deepEqual(offered?.split(", ").toSorted(), Object.keys(ENCODERS).toSorted());
});

it("reads a page under an old or a wrong label for its encoding", async () => {
  assert.deepEqual(await pagesIn(Object.keys(ODD_LABELS)), [TEXT, TEXT, TEXT, TEXT]);
});

it("follows a redirect that says its body is compressed and sends none", async () => {
  const page = await guardedFetch(
    nodeNetwork,
    "http://encodings.invalid/nothing",
    { stopAt: () => false },
    AbortSignal.timeout(5000),
  );

  assert.equal(page.kind === "page" ? page.text : page.kind, TEXT);
});

it("reads the letters in the address of a redirect as the site sent them", async () => {
  assert.deepEqual(
    await guardedFetch(
      nodeNetwork,
      "http://encodings.invalid/moved",
      { stopAt: () => true },
      AbortSignal.timeout(5000),
    ),
    { kind: "stopped", url: new URL("http://encodings.invalid/yazı/東京").href },
  );
});
