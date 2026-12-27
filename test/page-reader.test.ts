import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { threadPageReader } from "../src/targets/node/page-reader.ts";

const ADDRESS = "https://example.com/article";

const PARAGRAPH = "<p>What the site itself says about <b>its own</b> <a href='/a'>subject</a>.</p>";

const articleOf = (paragraphs: number) =>
  `<!doctype html><title>The article</title><article>${PARAGRAPH.repeat(paragraphs)}</article>`;

const SHORT = articleOf(10);

const LONG = articleOf(20_000);

const never = () => new AbortController().signal;

describe("a page that is read while another is read", () => {
  let reader: ReturnType<typeof threadPageReader>;

  beforeEach(() => {
    reader = threadPageReader();
  });

  afterEach(() => {
    reader.stop();
  });

  const read = (html: string, deadline: AbortSignal) => reader.article(html, ADDRESS, deadline);

  it("is read as if it were alone while a long page takes its time", async () => {
    const alone = await read(SHORT, never());
    const end = new AbortController();
    let isLongRead = false;

    const long = read(LONG, end.signal).finally(() => {
      isLongRead = true;
    });

    assert.deepEqual(await read(SHORT, never()), alone);
    assert.equal(isLongRead, false, "the short page waits for the long one");
    end.abort();
    await assert.rejects(long);
  });

  it("is read as if it were alone while the deadline of another passes", async () => {
    const alone = await read(SHORT, never());
    const end = new AbortController();
    const long = read(LONG, end.signal);
    const short = read(SHORT, never());

    end.abort();
    await assert.rejects(long);
    assert.deepEqual(await short, alone);
  });
});
