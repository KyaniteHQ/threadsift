import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { workerPageReader } from "../src/targets/worker/page-reader.ts";

const TAGS_READ = 60_000;

const URL_READ = "https://example.com/dense";

const HEAD = "<title>A dense page</title><article><h1>A dense page</h1><p>";

const TAGS_IN_HEAD = HEAD.split("<").length - 1;

const pageWith = (tags: number) => HEAD + "word<br>".repeat(tags - TAGS_IN_HEAD);

const read = (html: string) =>
  workerPageReader.article(html, URL_READ, AbortSignal.timeout(60_000));

const titleBehind = (tags: number) =>
  workerPageReader.title(`${"<br>".repeat(tags)}<title>Late</title>`, AbortSignal.timeout(60_000));

describe("a page of very many tags on a Worker, where it could use up the memory", () => {
  it("gives only its title when it holds one tag more than 60,000", async () => {
    const reading = await read(pageWith(TAGS_READ + 1));

    assert.deepEqual([reading.title, reading.words, reading.postText], ["A dense page", 0, ""]);
  });

  it("is read as an article up to 60,000 tags", async () => {
    const reading = await read(pageWith(TAGS_READ));

    assert.equal(reading.title, "A dense page");
    assert.ok(reading.words > TAGS_READ / 2, String(reading.words));
  });

  it("is not searched for a title behind the tag limit", async () => {
    const titles = await Promise.all([titleBehind(TAGS_READ - 2), titleBehind(TAGS_READ)]);

    assert.deepEqual(titles, ["Late", ""]);
  });
});
