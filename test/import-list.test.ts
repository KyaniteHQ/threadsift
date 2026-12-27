import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { BatchRequestSchema } from "../src/core/contract/batch-wire.ts";
import { BATCH_LINKS_MAX } from "../src/core/contract/import-contract.ts";
import { nextBatch, parseImportList, resumeOf } from "../src/core/contract/import-list.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { IMPORT_BATCH_RESOLVED } from "../web/src/base/write-deadlines.ts";
import { runImport } from "../web/src/import/import-run.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";

const LIST = "list-0123456789abcdef";
const FRESH = {
  seen: { kind: "fresh" },
  counts: { added: 0, known: 0, refused: 0 },
  uncounted: 0,
} as const;
const run = { report: () => {}, waiting: () => {}, signal: new AbortController().signal };

function heldLinks(length: number): ReadonlyArray<string> {
  return Array.from({ length }, (_, index) => `https://held.test/${String(index)}`);
}

const line = (at: number) => ({ first: at, last: at });

describe("an Import that the web app runs against the Instance", () => {
  it("saves every link when the list needs more than one batch", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    fetchStandIn((path, init) => instance.request(path, init));

    const many = heldLinks(BATCH_LINKS_MAX + 1);
    const outcome = await runImport(many, LIST, FRESH, run);

    assert.equal(outcome.ending.kind, "finished");
    assert.equal(outcome.counts.added, many.length);
    assert.equal(instance.database.rowCount("items"), many.length);
  });

  it("goes on after a saved batch whose answer was lost, and sends no link twice", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();

    let batches = 0;

    fetchStandIn(async (path, init) => {
      const answer = await instance.request(path, init);

      if (path !== "/api/items/batch") return answer;

      batches += 1;

      if (batches === 1) throw new DOMException("the answer was lost", "TimeoutError");

      return answer;
    });

    const many = heldLinks(BATCH_LINKS_MAX + 1);
    const outcome = await runImport(many, LIST, FRESH, run);

    assert.equal(outcome.ending.kind, "finished");
    assert.equal(batches, 2);
    assert.deepEqual(outcome.counts, { added: 1, known: 0, refused: 0 });
    assert.equal(outcome.uncounted, BATCH_LINKS_MAX);
    assert.equal(instance.database.rowCount("items"), many.length);
  });

  it("tells of the links of a batch that landed before a lost connection, after Resume", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();

    let connected = true;

    fetchStandIn(async (path, init) => {
      if (!connected) throw new TypeError("no connection");

      const answer = await instance.request(path, init);

      if (path === "/api/items/batch") {
        connected = false;
        throw new TypeError("the connection was lost");
      }

      return answer;
    });

    const many = heldLinks(BATCH_LINKS_MAX + 1);
    const lost = await runImport(many, LIST, FRESH, run);

    assert.equal(lost.ending.kind, "network");
    fetchStandIn((path, init) => instance.request(path, init));

    const resumed = await runImport(many, LIST, lost, run);

    assert.equal(resumed.ending.kind, "finished");
    assert.deepEqual([resumed.counts.added, resumed.uncounted], [1, BATCH_LINKS_MAX]);
  });
});

describe("the batches of an Import that the web app runs", () => {
  it("hold no more links to resolve than fit in the wait for one batch", async (t) => {
    const outside = await outsideServer((url) =>
      url.startsWith("https://t.co/")
        ? Response.redirect(url.replace("t.co", "resolved.test"))
        : new Response(null, { status: 404 }),
    );

    t.onTestFinished(outside.stop);

    const instance = await Instance.start({ network: outside.network });

    t.onTestFinished(() => instance.close());
    await instance.setUp();

    const sent: Array<number> = [];

    fetchStandIn((path, init) => {
      if (path === "/api/items/batch") {
        assert.ok(typeof init.body === "string");
        sent.push(BatchRequestSchema.parse(JSON.parse(init.body)).links.length);
      }

      return instance.request(path, init);
    });

    const short = Array.from(
      { length: IMPORT_BATCH_RESOLVED + 1 },
      (_, index) => `https://t.co/${String(index)}`,
    );
    const outcome = await runImport(short, LIST, FRESH, run);

    assert.equal(outcome.ending.kind, "finished");
    assert.deepEqual(sent, [IMPORT_BATCH_RESOLVED, 1]);
  });
});

describe("the Import list parser turns literal text into the links the batch call takes", () => {
  it("reads a Reddit saved_posts.csv with relative and absolute permalinks", () => {
    const list = parseImportList(
      [
        "id,permalink",
        "abc,/r/selfhosted/comments/abc/backing_up_sqlite/",
        "def,https://www.reddit.com/r/homelab/comments/def/rack/",
        "ghi,/r/selfhosted/comments/jkl/note/mno/",
      ].join("\n"),
    );

    assert.deepEqual(list.links, [
      "https://www.reddit.com/r/selfhosted/comments/abc/backing_up_sqlite/",
      "https://www.reddit.com/r/homelab/comments/def/rack/",
      "https://www.reddit.com/r/selfhosted/comments/jkl/note/mno/",
    ]);
    assert.deepEqual(list.skipped.noLink, []);
  });

  it("reads a url column by its header without case, quoted commas, CRLF line ends and a byte order mark", () => {
    const list = parseImportList(
      '\uFEFFTitle,URL,Note\r\n"Hello, world","https://example.com/a?x=1,2","said ""hi"""\r\n"two\nlines",https://example.com/b,\r\n',
    );

    assert.deepEqual(list.links, ["https://example.com/a?x=1,2", "https://example.com/b"]);
    assert.deepEqual(list.skipped.noLink, []);
  });

  it("reads the first http or https address of each line of a list with no header", () => {
    const list = parseImportList(
      [
        "https://example.com/one",
        "",
        "  see (https://example.com/two), it is good  ",
        "ftp://example.com/three",
        "/r/selfhosted/comments/abc/x/",
        "no link here",
        "http://example.com/four",
      ].join("\r\n"),
    );

    assert.deepEqual(list.links, [
      "https://example.com/one",
      "https://example.com/two",
      "http://example.com/four",
    ]);
    assert.deepEqual(list.skipped.noLink, [
      { lines: { first: 4, last: 4 }, text: "ftp://example.com/three" },
      { lines: { first: 5, last: 5 }, text: "/r/selfhosted/comments/abc/x/" },
      { lines: { first: 6, last: 6 }, text: "no link here" },
    ]);
  });

  it("keeps every line of a link that the list holds more than once", () => {
    const list = parseImportList(
      ["https://example.com/a", "https://example.com/b", "https://example.com/a"].join("\n"),
    );

    assert.deepEqual(list.links, ["https://example.com/a", "https://example.com/b"]);
    assert.deepEqual(list.rows, [[line(1), line(3)], [line(2)]]);
  });

  it("goes on from the saved place, and is complete when that place is the end of the list", () => {
    assert.deepEqual(
      [null, "0", "2", "3", "4", "x"].map((cursor) => resumeOf(cursor, 3)),
      [
        { kind: "fresh" },
        { kind: "fresh" },
        { kind: "partial", done: 2 },
        { kind: "complete" },
        { kind: "complete" },
        { kind: "fresh" },
      ],
    );
  });

  it("cuts a batch before one more link than its limits must be resolved first", () => {
    const limit = { links: 10, resolved: 2 };
    const plain = heldLinks(12);
    const short = Array.from({ length: 5 }, (_, index) => `https://t.co/${String(index)}`);
    const share = "https://www.reddit.com/r/selfhosted/s/AbC123";
    const sizeOf = (links: ReadonlyArray<string>, from = 0) =>
      nextBatch(links, from, LIST, null, limit).links.length;

    assert.equal(sizeOf(plain), 10);
    assert.equal(sizeOf(plain, 10), 2);
    assert.equal(sizeOf(short), 2);
    assert.equal(sizeOf([...plain.slice(0, 3), ...short]), 5);
    assert.equal(sizeOf([share, ...short.slice(0, 1), ...plain.slice(0, 4), share]), 6);
    assert.equal(nextBatch(short, 0, LIST, null, { links: 10, resolved: 0 }).links.length, 1);
  });

  it("cuts the links so that the serialized request, escapes and envelope included, fits the body limit", () => {
    const name = LIST;
    const escaped = `?x=${"\\".repeat(1900)}a`;

    const wide = Array.from(
      { length: 100 },
      (_, index) => `https://example.com/${index}${escaped}`,
    );

    const list = parseImportList(wide.join("\n"));

    assert.equal(list.links.length, 100);

    const sizes: Array<number> = [];

    for (let from = 0; from < list.links.length;) {
      const request = nextBatch(list.links, from, name, null, {
        links: BATCH_LINKS_MAX,
        resolved: BATCH_LINKS_MAX,
      });
      const bytes = new TextEncoder().encode(JSON.stringify(request)).length;
      const next = list.links[from + request.links.length];

      assert.ok(bytes <= BODY_LIMIT_BYTES);
      assert.deepEqual(BatchRequestSchema.parse(request).import, {
        name,
        cursor: String(from + request.links.length),
        previous: null,
      });

      if (next !== undefined) {
        const longer = { links: [...request.links, { url: next }], import: request.import };

        assert.ok(new TextEncoder().encode(JSON.stringify(longer)).length > BODY_LIMIT_BYTES);
      }

      sizes.push(request.links.length);
      from += request.links.length;
    }

    assert.ok(sizes.length > 1);
    assert.equal(
      sizes.reduce((sum, size) => sum + size, 0),
      100,
    );
  });
});
