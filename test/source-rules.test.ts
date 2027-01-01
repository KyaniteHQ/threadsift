import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { MIN_ARTICLE_WORDS } from "../src/core/contract/limits.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { PageReadTimeout } from "../src/core/kernel/page-read-timeout.ts";
import { PageUnreadable } from "../src/core/kernel/page-unreadable.ts";
import { detailsOfPage, readOrTimeOut } from "../src/features/source/core/details.ts";
import { isByAuthor, threadNodesOf } from "../src/features/source/core/thread-parse.ts";
import type { ReplyEntry } from "../src/features/source/core/thread-parse.ts";

const ADDRESS = "https://example.com/story";

const LONG = new AbortController().signal;

const comment = (id: string, author: string, authorId?: string): ReplyEntry => ({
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
      true,
    );

    assert.deepEqual(
      nodes.map(({ position, id, byAuthor }) => [position, id, byAuthor]),
      [
        [0, "a", true],
        [1, "b", false],
        [2, "c", true],
        [3, "more_3", false],
      ],
    );
  });

  it("are told apart by name only when an account id is missing", () => {
    assert.equal(isByAuthor({ author: "Ada", authorId: "1" }, { author: "ada" }), true);
    assert.equal(isByAuthor({ author: "Ada" }, { author: "ada", authorId: "1" }), true);
  });
});

const readerOf = (title: string, words: number, deadlines: Array<AbortSignal> = []) => {
  const reading = (_page: unknown, _url: unknown, deadline?: AbortSignal) => {
    if (deadline !== undefined) deadlines.push(deadline);

    return Promise.resolve({
      title,
      author: null,
      words,
      postText: "Many words.",
      postedAt: null,
      images: [],
    });
  };

  return {
    maxHtmlBytes: 1,
    readablePart: (html: string) => html,
    title: () => Promise.resolve(title),
    article: reading,
    page: (page: unknown) => reading(page, null),
    words: () => Promise.resolve(words),
  };
};

const pageRead = (cut: boolean, pages = readerOf("A story", 1000), deadline = LONG) =>
  detailsOfPage(
    pages,
    { kind: "page", url: ADDRESS, text: "<p>Many words.</p>", html: true, cut },
    parseLink(ADDRESS),
    deadline,
  );

describe("a fetched page", () => {
  it("is an article when it was read to its end, and gives only its title when it was cut or has too many tags", async () => {
    const limited = { ...readerOf("A story", 1000), readablePart: () => "<p>" };
    const [whole, cut, dense] = [
      await pageRead(false),
      await pageRead(true),
      await pageRead(false, limited),
    ];

    assert.ok(whole.status === "ok" && cut.status === "ok" && dense.status === "ok");
    assert.equal(whole.found.content?.kind, "article");
    assert.deepEqual([cut.found.title, cut.found.content?.kind], ["A story", "unread"]);
    assert.equal(dense.found.content?.kind, "unread");
  });

  it("is only a link when it has few words, and nothing when it has no title", async () => {
    const few = await pageRead(false, readerOf("A story", MIN_ARTICLE_WORDS - 1));

    assert.ok(few.status === "ok");
    assert.equal(few.found.content?.kind, "link");
    assert.deepEqual(await pageRead(false, readerOf("", 20)), { status: "no-title" });
  });

  it("is read for as long as the whole fetch may take", async () => {
    const deadlines: Array<AbortSignal> = [];

    await pageRead(false, readerOf("A story", 1000, deadlines), LONG);
    assert.deepEqual(
      deadlines.map((deadline) => deadline === LONG),
      [true],
    );
  });
});

const titleOf = async (title: string, address: string) => {
  const read = await detailsOfPage(
    readerOf(title, 1000),
    { kind: "page", url: address, text: "<p>Many words.</p>", html: true, cut: false },
    parseLink(address),
    LONG,
  );

  return read.status === "ok" ? [read.found.title, read.found.content?.kind] : read.status;
};

it("a video page that names no video has no title", async () => {
  const video = "https://www.youtube.com/watch?v=aaaaaaaaaaa";

  assert.equal(await titleOf("- YouTube", video), "no-title");
  assert.equal(await titleOf("undefined - YouTube", video), "no-title");
  assert.deepEqual(await titleOf("A talk - YouTube", video), ["A talk - YouTube", "link"]);
});

it("a discussion on GitHub is an article, also at the address of its organization", async () => {
  for (const [path, kind] of [
    ["honojs/hono/discussions/2000", "article"],
    ["orgs/honojs/discussions/2000", "article"],
    ["orgs/honojs/discussions", "link"],
    ["orgs/honojs/repositories", "link"],
  ] as const) {
    assert.deepEqual(await titleOf("A page", `https://github.com/${path}`), ["A page", kind]);
  }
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
  await assert.rejects(resultOf(new Error("Another failure")), /Another failure/u);
});
