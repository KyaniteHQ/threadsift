import assert from "node:assert/strict";

import { describe, it } from "vitest";
import type { TestContext } from "vitest";

import { BatchRequestSchema } from "../src/core/contract/batch-wire.ts";
import { BATCH_LINKS_MAX } from "../src/core/contract/import-contract.ts";
import { batchOf, linksOf, nextBatch } from "../src/core/contract/import-list.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { sharedContentOf } from "../src/core/contract/shared-link.ts";
import { LINKS_AT_ONCE, runBatches, unsent } from "../web/src/paste/batch-run.ts";
import { endedTitle } from "../web/src/paste/many-text.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { openWeb } from "./outside-server.ts";

const run = { report: () => {}, signal: new AbortController().signal };

const bytesOf = (batch: ReadonlyArray<string>) =>
  new TextEncoder().encode(JSON.stringify(BatchRequestSchema.parse(batchOf(batch)))).length;

function heldLinks(length: number): ReadonlyArray<string> {
  return Array.from({ length }, (_, index) => `https://held.test/${String(index)}`);
}

async function openInstance(t: TestContext): Promise<Instance> {
  const web = await openWeb("held.test");
  const instance = await Instance.start({ network: web.network });

  t.onTestFinished(async () => {
    await instance.close();
    await web.stop();
  });
  await instance.setUp();

  return instance;
}

describe("many links that the web app saves in batches", () => {
  it("saves every link when the list needs more than one batch, and names the one that is too long", async (t) => {
    const instance = await openInstance(t);
    fetchStandIn((path, init) => instance.request(path, init));

    const many = heldLinks(LINKS_AT_ONCE + 1);
    const long = `https://held.test/${"a".repeat(BODY_LIMIT_BYTES)}`;
    const { ending, sent } = await runBatches(unsent([long, ...many]), run);

    assert.equal(ending.kind, "finished");
    assert.deepEqual(sent, [
      { url: long, as: "too-long" },
      ...many.map((url) => ({ url, as: "added" })),
    ]);
    assert.equal(instance.database.rowCount("items"), many.length);
  });

  it("sends a batch whose answer was lost once more, and goes on from it after Try again", async (t) => {
    const instance = await openInstance(t);
    const many = heldLinks(LINKS_AT_ONCE + 1);
    let lost = 1;

    fetchStandIn(async (path, init) => {
      const answer = await instance.request(path, init);

      lost -= 1;

      if (lost >= 0) throw new TypeError("the connection was lost");

      return answer;
    });

    const goneOn = await runBatches(unsent(many), run);

    assert.equal(goneOn.ending.kind, "finished");
    assert.equal(
      endedTitle(goneOn, goneOn.ending, many.length),
      `1 saved, ${String(LINKS_AT_ONCE)} in the library`,
    );
    lost = 2;

    const stopped = await runBatches(unsent(many), run);

    assert.deepEqual([stopped.ending.kind, stopped.left], ["network", many]);

    const finished = await runBatches(stopped, run);

    assert.equal(finished.ending.kind, "finished");
    assert.equal(
      endedTitle(finished, finished.ending, many.length),
      `1 already here, ${String(LINKS_AT_ONCE)} in the library`,
    );
    assert.equal(instance.database.rowCount("items"), many.length);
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

  it("reads a url column of a file that parts its columns with semicolons", () => {
    const links = linksOf(
      'Title;URL;Note\r\nOne;https://example.com/a;My note\r\n"Two; too";"https://example.com/b?x=1;2";\r\n',
    );

    assert.deepEqual(links, ["https://example.com/a", "https://example.com/b?x=1;2"]);
  });

  it("reads every http or https address of a text with no header", () => {
    const links = linksOf(
      [
        "https://example.com/one",
        "",
        "  see (https://example.com/two), https://example.com/three,https://example.com/a,b  ",
        "https://example.com/c;https://example.com/d;e",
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
      "https://example.com/c",
      "https://example.com/d;e",
      "http://example.com/four",
    ]);
  });

  it("keeps a closing bracket that the address opened, and cuts one that the text opened", () => {
    const wiki = "https://en.wikipedia.org/wiki/Mercury_(planet)";
    const written: ReadonlyArray<readonly [string, string]> = [
      [wiki, wiki],
      [`(see ${wiki}).`, wiki],
      [`[planet](${wiki})`, wiki],
      [`${wiki}, and more`, wiki],
      ["(https://example.com/a), and more", "https://example.com/a"],
      ["https://example.com/a?b[]=1&c[]", "https://example.com/a?b[]=1&c[]"],
      ["{https://example.com/a_(b)_[c]}", "https://example.com/a_(b)_[c]"],
      ["https://example.com/a(b))!?", "https://example.com/a(b)"],
      ["https://example.com/a)(", "https://example.com/a)("],
      ["read “https://example.com/a”", "https://example.com/a"],
      ["«https://example.com/a».", "https://example.com/a"],
      ["`https://example.com/a`", "https://example.com/a"],
      ["（https://example.com/a）。", "https://example.com/a"],
      ["https://example.com/a（b）", "https://example.com/a（b）"],
      ["[https://example.com/a](https://example.com/a)", "https://example.com/a"],
    ];

    for (const [text, link] of written) {
      assert.deepEqual(sharedContentOf({ title: "", text, url: "" }), { kind: "link", url: link });
      assert.deepEqual(linksOf(`${text} https://example.com/z`), [
        new URL(link).href,
        "https://example.com/z",
      ]);
    }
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

  it("reads the addresses of an HTML page without its escapes", () => {
    assert.deepEqual(
      linksOf(
        '<!DOCTYPE html>\n<html><body>\n<a href="https://example.com/a?x=1&amp;y=2">A</a>\n</body></html>',
      ),
      ["https://example.com/a?x=1&y=2"],
    );
  });

  it("reads every address of a text with a link in HTML that is no bookmarks file", () => {
    assert.deepEqual(
      linksOf('https://a.test/1 https://b.test/2 <a href="https://c.test/3">c</a>'),
      ["https://a.test/1", "https://b.test/2", "https://c.test/3"],
    );
  });

  it("cuts the links so that the serialized request, escapes and envelope included, fits the body limit", () => {
    const escaped = `?x=${"\\".repeat(1900)}a`;
    const wide = Array.from(
      { length: 100 },
      (_, index) => `https://example.com/${index}${escaped}`,
    );
    const links = linksOf(wide.join("\n"));
    const batch = nextBatch(links, BATCH_LINKS_MAX);

    assert.equal(links.length, 100);
    assert.ok(batch.length > 0 && batch.length < links.length);
    assert.ok(bytesOf(batch) <= BODY_LIMIT_BYTES);
    assert.ok(bytesOf(links.slice(0, batch.length + 1)) > BODY_LIMIT_BYTES);
  });
});
