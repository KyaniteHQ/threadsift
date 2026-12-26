import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";
import { PageReadTimeout } from "../src/core/kernel/page-read-timeout.ts";
import { PageUnreadable } from "../src/core/kernel/page-unreadable.ts";
import { detailsOfPage, readOrTimeOut } from "../src/features/source/core/details.ts";
import { isByAuthor, threadNodesOf } from "../src/features/source/core/thread-parse.ts";
import type { NodeEntry } from "../src/features/source/core/thread-parse.ts";

const ADDRESS = "https://example.com/story";

const comment = (id: string, author: string, authorId?: string): NodeEntry => ({
  kind: "comment",
  id,
  parentId: null,
  depth: 0,
  author,
  authorId,
  body: `The words of ${id}.`,
  score: null,
  postedAt: null,
});

describe("the replies of a thread", () => {
  it("are counted from 0, and name those of the author of the post", () => {
    const nodes = threadNodesOf(
      [comment("a", "Ada", "1"), comment("b", "Ada", "2"), comment("c", "Renamed", "1")],
      { author: "Ada", authorId: "1" },
      (id) => id,
    );

    assert.deepEqual(
      nodes.map(({ position, id, byAuthor }) => [position, id, byAuthor]),
      [
        [0, "a", true],
        [1, "b", false],
        [2, "c", true],
      ],
    );
  });

  it("are told apart by name only when an account id is missing", () => {
    assert.equal(isByAuthor({ author: "Ada", authorId: "1" }, { author: "ada" }), true);
    assert.equal(isByAuthor({ author: "Ada" }, { author: "ada", authorId: "1" }), true);
    assert.equal(isByAuthor({ author: null }, { author: null }), false);
  });
});

const pageRead = (cut: boolean) =>
  detailsOfPage(
    {
      maxHtmlBytes: 1,
      title: () => Promise.resolve("A story"),
      article: () =>
        Promise.resolve({
          title: "A story",
          author: null,
          words: 1000,
          postText: "Many words.",
          postedAt: null,
          videos: [],
          images: [],
        }),
      page: () => Promise.reject(new Error("No page was sent")),
      words: () => Promise.resolve(1000),
    },
    { kind: "page", url: ADDRESS, text: "<p>Many words.</p>", html: true, cut },
    parseLink(ADDRESS),
    AbortSignal.timeout(1000),
  );

describe("a fetched page", () => {
  it("is an article when it was read to its end, and only a link when it was cut", async () => {
    const [whole, cut] = [await pageRead(false), await pageRead(true)];

    assert.ok(whole.status === "ok" && cut.status === "ok");
    assert.equal(whole.found.content?.kind, "article");
    assert.equal(cut.found.content?.kind, "link");
  });
});

async function resultOf(error: Error): Promise<string> {
  const read = await readOrTimeOut(() => {
    throw error;
  });

  return read.status;
}

it("a page that takes too long, or that the reader cannot open, is a result and not an error", async () => {
  assert.equal(await resultOf(new PageReadTimeout()), "timeout");
  assert.equal(await resultOf(new PageUnreadable()), "unreadable");
  await assert.rejects(resultOf(new Error("Another failure")));
});
