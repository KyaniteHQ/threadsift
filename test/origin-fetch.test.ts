import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Hono } from "hono";

import { originFetch } from "../src/core/kernel/origin-fetch.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

const PAGE_TEXT = "error code: 1016";

const QUOTING_BODIES = {
  "/own-530": `${PAGE_TEXT} was reported by the upstream service`,
  "/padded-530": `${PAGE_TEXT.padEnd(64, " ")}and the origin's own page after it`,
} as const;

const TEXT = new TextEncoder();

const HEAD_CHUNKS = {
  "one-chunk": ["a".repeat(64)],
  "two-chunks": ["b".repeat(40), "c".repeat(40)],
} as const;

const TAIL = "tail of the body";

const PAGE_CHUNKS = {
  "one-chunk": [PAGE_TEXT],
  "trailing-newline": [`${PAGE_TEXT}\n`],
} as const;

const CHUNK_GAP_MS = 30;

function chunkedBody(
  chunks: ReadonlyArray<string>,
  whenSent: (controller: ReadableStreamDefaultController<Uint8Array>) => void,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const [index, chunk] of chunks.entries()) {
        setTimeout(() => {
          controller.enqueue(TEXT.encode(chunk));

          if (index === chunks.length - 1) whenSent(controller);
        }, index * CHUNK_GAP_MS);
      }
    },
  });
}

describe("the origin fetch returns an origin's answer as it was sent, except a 530 whose whole body is an error code, and follows no redirect", () => {
  let server: Listening;

  const finishers = new Map<string, () => void>();

  before(async () => {
    const app = new Hono();

    for (const [name, chunks] of Object.entries(HEAD_CHUNKS)) {
      app.get(`/open-530/${name}`, () => {
        const body = chunkedBody(chunks, (controller) => {
          finishers.set(name, () => {
            controller.enqueue(TEXT.encode(TAIL));
            controller.close();
          });
        });

        return new Response(body, { status: 530 });
      });
    }

    for (const [name, chunks] of Object.entries(PAGE_CHUNKS)) {
      app.get(`/page-530/${name}`, () => {
        const body = chunkedBody(chunks, (controller) => {
          controller.close();
        });

        return new Response(body, { status: 530 });
      });
    }

    for (const [path, body] of Object.entries(QUOTING_BODIES)) {
      app.get(path, () => new Response(body, { status: 530 }));
    }
    app.get("/unavailable", (context) => context.text(PAGE_TEXT, 503));
    app.get("/ok-with-page-text", (context) => context.text(PAGE_TEXT, 200));
    app.get("/moved", (context) => context.redirect("/ok-with-page-text", 302));
    server = await listening(app.fetch);
  });

  after(async () => {
    await server.stop();
  });

  it("returns a redirect answer without following it", async () => {
    const answer = await originFetch(`${server.url}/moved`);

    assert.equal(answer.status, 302);
    assert.equal(answer.headers.get("location"), "/ok-with-page-text");
  });
});
