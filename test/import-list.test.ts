import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BatchRequestSchema } from "../src/core/contract/batch-wire.ts";
import { BATCH_LINKS_MAX } from "../src/core/contract/import-contract.ts";
import {
  importNameOf,
  nextBatch,
  parseImportList,
  resumeOf,
} from "../src/core/contract/import-list.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { runImport } from "../web/src/import-run.ts";
import { skippedNotices } from "../web/src/import-skipped.ts";
import { IMPORT_BATCH_LINKS } from "../web/src/write-deadlines.ts";
import { Instance } from "./instance.ts";

describe("an Import that the web app runs against the Instance", () => {
  it("saves every link when the list needs more than one batch", async (t) => {
    const instance = await Instance.start();

    t.after(() => instance.close());
    await instance.setUp();
    t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) =>
      instance.request(path, init),
    );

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

  it("skips a CSV row with no link and counts it, and sends exact repeats once", () => {
    const list = parseImportList(
      "id,permalink\nabc,/r/a/comments/abc/x/\ndef,\nghi,not a link\nabc,/r/a/comments/abc/x/\n\n",
    );

    assert.deepEqual(list.links, ["https://www.reddit.com/r/a/comments/abc/x/"]);
    assert.deepEqual(list.rows, [
      [
        { first: 2, last: 2 },
        { first: 5, last: 5 },
      ],
    ]);
    assert.deepEqual(list.skipped.noLink, [
      { lines: { first: 3, last: 3 }, text: "def," },
      { lines: { first: 4, last: 4 }, text: "ghi,not a link" },
    ]);
  });

  it("keeps the first five skipped lines and counts the rest", () => {
    const list = parseImportList(Array.from({ length: 7 }, () => "words").join("\n"));

    assert.deepEqual(list.links, []);
    const [notice] = skippedNotices(list.skipped, null);

    assert.equal(notice?.count, 7);
    assert.equal(notice.first.length, 5);
  });

  it("keeps a long address and skips, with its own reason, only one that cannot fit in a request", () => {
    const long = `https://example.com/${"a".repeat(5000)}`;
    const huge = `https://example.com/${"a".repeat(BODY_LIMIT_BYTES)}`;
    const list = parseImportList([long, huge, "words"].join("\n"));

    assert.deepEqual(list.links, [long]);
    assert.deepEqual(list.skipped.tooLong, [
      { lines: { first: 2, last: 2 }, text: huge.slice(0, 120) },
    ]);
    assert.equal(list.skipped.noLink.length, 1);
  });

  it("keeps every character of a URL that stands alone in a line or a url field", () => {
    const wiki = "https://en.wikipedia.org/wiki/SQLite_(database)";

    assert.deepEqual(parseImportList(`${wiki}\n`).links, [wiki]);
    assert.deepEqual(parseImportList(`title,url\nSQLite,${wiki}\n`).links, [wiki]);
    assert.deepEqual(parseImportList(`title,url\nSQLite,"${wiki}."\n`).links, [`${wiki}.`]);
  });

  it("reads the header from the first CSV record even when a quoted title spans lines", () => {
    const list = parseImportList(
      '"title\ncontinued",url\nhttps://wrong.example/,https://right.example/\nx,nothing\n',
    );

    assert.deepEqual(list.links, ["https://right.example/"]);
    assert.deepEqual(list.skipped.noLink, [{ lines: { first: 4, last: 4 }, text: "x,nothing" }]);
    assert.deepEqual(list.rows, [[{ first: 3, last: 3 }]]);

    const spanning = parseImportList(
      'id,url\n1,"https://a.example/\nx"\n2,"https://a.example/\ny"\n',
    );

    assert.deepEqual(spanning.links, ["https://a.example/"]);
    assert.deepEqual(spanning.rows, [
      [
        { first: 2, last: 3 },
        { first: 4, last: 5 },
      ],
    ]);
  });

  it("names a list by the SHA-256 of its links, so an edited list is another Import", async () => {
    const name = await importNameOf(["https://example.com/a", "https://example.com/b"]);

    assert.match(name, /^list-[\da-f]{16}$/u);
    assert.equal(name, await importNameOf(["https://example.com/a", "https://example.com/b"]));
    assert.notEqual(name, await importNameOf(["https://example.com/b", "https://example.com/a"]));
    assert.equal(await importNameOf(["a"]), "list-ca978112ca1bbdca");
  });

  it("reads a saved cursor as fresh, partial or complete against the list length", () => {
    assert.deepEqual(resumeOf(null, 250), { kind: "fresh" });
    assert.deepEqual(resumeOf("0", 250), { kind: "fresh" });
    assert.deepEqual(resumeOf("junk", 250), { kind: "fresh" });
    assert.deepEqual(resumeOf("100", 250), { kind: "partial", done: 100 });
    assert.deepEqual(resumeOf("250", 250), { kind: "complete" });
  });

  it("cuts the links into batches of at most 100 links", () => {
    const short = Array.from({ length: 250 }, (_, index) => `https://example.com/${index}`);

    assert.deepEqual(
      [0, 100, 200].map(
        (from) =>
          nextBatch(short, from, "list-0123456789abcdef", null, BATCH_LINKS_MAX).links.length,
      ),
      [100, 100, 50],
    );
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
