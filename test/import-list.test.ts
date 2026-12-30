import assert from "node:assert/strict";

import { describe, it } from "vitest";
import type { TestContext } from "vitest";

import { BatchRequestSchema } from "../src/core/contract/batch-wire.ts";
import { BATCH_LINKS_MAX } from "../src/core/contract/import-contract.ts";
import { linksOf, nextBatch } from "../src/core/contract/import-list.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { NO_COUNTS } from "../web/src/paste/batch-api.ts";
import { LINKS_AT_ONCE, runBatches } from "../web/src/paste/batch-run.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { openWeb } from "./outside-server.ts";

const LIST = "list-0123456789abcdef";
const FRESH = { done: 0, counts: NO_COUNTS, uncounted: 0 };
const run = { report: () => {}, signal: new AbortController().signal };

function heldLinks(length: number): ReadonlyArray<string> {
  return Array.from({ length }, (_, index) => `https://held.test/${String(index)}`);
}

async function openInstance(t: TestContext): Promise<Instance> {
  const web = await openWeb();
  const instance = await Instance.start({ network: web.network });

  t.onTestFinished(async () => {
    await instance.close();
    await web.stop();
  });
  await instance.setUp();

  return instance;
}

describe("many links that the web app saves in batches", () => {
  it("saves every link when the list needs more than one batch", async (t) => {
    const instance = await openInstance(t);
    fetchStandIn((path, init) => instance.request(path, init));

    const many = heldLinks(LINKS_AT_ONCE + 1);
    const outcome = await runBatches(many, LIST, FRESH, run);

    assert.equal(outcome.ending.kind, "finished");
    assert.equal(outcome.counts.added, many.length);
    assert.equal(instance.database.rowCount("items"), many.length);
  });

  it("goes on after a saved batch whose answer was lost, and sends no link twice", async (t) => {
    const instance = await openInstance(t);

    let batches = 0;

    fetchStandIn(async (path, init) => {
      const answer = await instance.request(path, init);

      if (path !== "/api/items/batch") return answer;

      batches += 1;

      if (batches === 1) throw new DOMException("the answer was lost", "TimeoutError");

      return answer;
    });

    const many = heldLinks(LINKS_AT_ONCE + 1);
    const outcome = await runBatches(many, LIST, FRESH, run);

    assert.equal(outcome.ending.kind, "finished");
    assert.equal(batches, 2);
    assert.deepEqual(outcome.counts, { ...NO_COUNTS, added: 1 });
    assert.equal(outcome.uncounted, LINKS_AT_ONCE);
    assert.equal(instance.database.rowCount("items"), many.length);
  });

  it("tells of the links of a batch that landed before a lost connection, after Try again", async (t) => {
    const instance = await openInstance(t);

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

    const many = heldLinks(LINKS_AT_ONCE + 1);
    const lost = await runBatches(many, LIST, FRESH, run);

    assert.equal(lost.ending.kind, "network");
    fetchStandIn((path, init) => instance.request(path, init));

    const resumed = await runBatches(many, LIST, lost, run);

    assert.equal(resumed.ending.kind, "finished");
    assert.deepEqual([resumed.counts.added, resumed.uncounted], [1, LINKS_AT_ONCE]);
  });
});

describe("the links in a pasted text or a file", () => {
  it("reads a Reddit saved_posts.csv with relative and absolute permalinks", () => {
    const links = linksOf(
      [
        "id,permalink",
        "abc,/r/selfhosted/comments/abc/backing_up_sqlite/",
        "def,https://www.reddit.com/r/homelab/comments/def/rack/",
        "ghi,/r/selfhosted/comments/jkl/note/mno/",
      ].join("\n"),
    );

    assert.deepEqual(links, [
      "https://www.reddit.com/r/selfhosted/comments/abc/backing_up_sqlite/",
      "https://www.reddit.com/r/homelab/comments/def/rack/",
      "https://www.reddit.com/r/selfhosted/comments/jkl/note/mno/",
    ]);
  });

  it("reads a url column by its header without case, quoted commas, CRLF line ends and a byte order mark", () => {
    const links = linksOf(
      '\uFEFFTitle,URL,Note\r\n"Hello, world","https://example.com/a?x=1,2","said ""hi"""\r\n"two\nlines",https://example.com/b,\r\n',
    );

    assert.deepEqual(links, ["https://example.com/a?x=1,2", "https://example.com/b"]);
  });

  it("reads every http or https address of a text with no header", () => {
    const links = linksOf(
      [
        "https://example.com/one",
        "",
        "  see (https://example.com/two), https://example.com/three,https://example.com/a,b  ",
        "ftp://example.com/five",
        "/r/selfhosted/comments/abc/x/",
        "no link here",
        "http://example.com/four",
      ].join("\r\n"),
    );

    assert.deepEqual(links, [
      "https://example.com/one",
      "https://example.com/two",
      "https://example.com/three",
      "https://example.com/a,b",
      "http://example.com/four",
    ]);
  });

  it("names a link once that the text holds more than once", () => {
    const links = linksOf(
      ["https://example.com/a", "https://example.com/b", "https://example.com/a"].join("\n"),
    );

    assert.deepEqual(links, ["https://example.com/a", "https://example.com/b"]);
  });

  it("reads the bookmarks file that a browser exports", () => {
    const links = linksOf(
      [
        "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
        "<DL><p>",
        '<DT><H3 ADD_DATE="1">Read</H3>',
        '<DT><A HREF="https://example.com/a?x=1&amp;y=2" ADD_DATE="1" ICON="data:image/png;base64,aa">https://example.com/title</A>',
        '<DT><A HREF="javascript:void(0)">A script</A>',
        "</DL><p>",
      ].join("\n"),
    );

    assert.deepEqual(links, ["https://example.com/a?x=1&y=2"]);
  });

  it("cuts the links so that the serialized request, escapes and envelope included, fits the body limit", () => {
    const name = LIST;
    const escaped = `?x=${"\\".repeat(1900)}a`;

    const wide = Array.from(
      { length: 100 },
      (_, index) => `https://example.com/${index}${escaped}`,
    );

    const links = linksOf(wide.join("\n"));

    assert.equal(links.length, 100);

    const sizes: Array<number> = [];

    for (let from = 0; from < links.length;) {
      const request = nextBatch(links, from, name, null, BATCH_LINKS_MAX);
      const bytes = new TextEncoder().encode(JSON.stringify(request)).length;
      const next = links[from + request.links.length];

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
