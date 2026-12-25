import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { BatchRequestSchema } from "../src/core/contract/batch-wire.ts";
import { BATCH_LINKS_MAX } from "../src/core/contract/import-contract.ts";
import { nextBatch, parseImportList } from "../src/core/contract/import-list.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { IMPORT_BATCH_LINKS } from "../web/src/base/write-deadlines.ts";
import { runImport } from "../web/src/import/import-run.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";

describe("an Import that the web app runs against the Instance", () => {
  it("saves every link when the list needs more than one batch", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    fetchStandIn((path, init) => instance.request(path, init));

    const many = Array.from(
      { length: IMPORT_BATCH_LINKS + 1 },
      (_, index) => `https://held.test/${String(index)}`,
    );
    const outcome = await runImport(
      many,
      "list-0123456789abcdef",
      { seen: { kind: "fresh" }, counts: { added: 0, known: 0, refused: 0 }, uncounted: 0 },
      { report: () => {}, waiting: () => {}, signal: new AbortController().signal },
    );

    assert.equal(outcome.ending.kind, "finished");
    assert.equal(instance.database.rowCount("items"), many.length);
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

  it("cuts the links so that the serialized request, escapes and envelope included, fits the body limit", () => {
    const name = "list-0123456789abcdef";
    const escaped = `?x=${"\\".repeat(1900)}a`;

    const wide = Array.from(
      { length: 100 },
      (_, index) => `https://example.com/${index}${escaped}`,
    );

    const list = parseImportList(wide.join("\n"));

    assert.equal(list.links.length, 100);

    const sizes: Array<number> = [];

    for (let from = 0; from < list.links.length;) {
      const request = nextBatch(list.links, from, name, null, BATCH_LINKS_MAX);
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
