import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { readArticle, readTitle } from "../src/core/kernel/article.ts";
import { PageUnreadable } from "../src/core/kernel/page-unreadable.ts";
import { parseArchiveThread } from "../src/features/reddit/core/archive-thread.ts";

const PARAGRAPH =
  "A tear in the middle of a page is what a plain file copy risks when a writer is busy, so the safe route is the online backup command followed by a check that the copy opens.";

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>Backing up SQLite safely</title>
    <meta name="author" content="Ada Example">
    <meta property="article:published_time" content="2026-03-04T10:00:00Z">
  </head>
  <body>
    <nav><a href="/">Home</a><a href="/pricing">Pricing and plans</a></nav>
    <article>
      <h1>Backing up SQLite safely</h1>
      ${Array.from({ length: 5 }, () => `<p>${PARAGRAPH}</p>`).join("\n")}
    </article>
    <footer>Subscribe to our newsletter for weekly offers</footer>
  </body>
</html>`;

interface ArchiveListing {
  readonly kind: "Listing";
  readonly data: { readonly dist: number; readonly children: ReadonlyArray<ArchiveComment> };
}

interface ArchiveComment {
  readonly kind: "t1";
  readonly data: {
    readonly id: string;
    readonly author: string;
    readonly body: string;
    readonly parent_id: string;
    readonly score: number;
    readonly created_utc: number;
    readonly _meta: Readonly<{ was_deleted_later?: boolean; retrieved_2nd_on?: number }>;
    readonly replies: "" | ArchiveListing;
  };
}

function archiveComment(
  id: string,
  parent: string,
  body: string,
  replies: "" | ArchiveListing,
  meta: ArchiveComment["data"]["_meta"] = {},
): ArchiveComment {
  return {
    kind: "t1",
    data: {
      id,
      author: `user_${id}`,
      body,
      parent_id: parent,
      score: 4,
      created_utc: 1_700_000_100,
      _meta: meta,
      replies,
    },
  };
}

function archiveListing(...children: ReadonlyArray<ArchiveComment>): ArchiveListing {
  return { kind: "Listing", data: { dist: 0, children } };
}

describe("the parsers turn literal input into the values the library stores", () => {
  it("reads the title, author, date and body text of an article from its HTML", async () => {
    const reading = await readArticle(HTML, "https://example.com/backing-up-sqlite");

    assert.equal(reading.title, "Backing up SQLite safely");
    assert.equal(reading.author, "Ada Example");
    assert.equal(reading.postedAt, Date.parse("2026-03-04T10:00:00Z"));
    assert.ok(reading.words >= 100);
    assert.ok(reading.postText.includes(PARAGRAPH));
    assert.equal(reading.postText.includes("Pricing and plans"), false);
    assert.equal(reading.postText.includes("Subscribe to our newsletter"), false);
  });

  it("reads the complete article at a total element depth of 150,000 and refuses more", async () => {
    const url = "https://example.com/backup";
    const page = `<html><body>
      <nav>${"<div>".repeat(96)}${"<span></span>".repeat(1450)}${"</div>".repeat(96)}</nav>
      <article>${`<p>${PARAGRAPH}</p>`.repeat(10)}<p>Last paragraph.</p></article>
      <footer></footer>
    </body></html>`;

    const { postText } = await readArticle(page, url);
    assert.equal(postText.split(PARAGRAPH).length - 1, 10);
    assert.ok(postText.endsWith("Last paragraph."));
    await assert.rejects(
      readArticle(page.replace("</footer>", "<br></footer>"), url),
      PageUnreadable,
    );
  });

  it("keeps the video of an article as a link in its text", async () => {
    const video = "https://example.com/tour.mp4";
    const page = HTML.replace(
      "</article>",
      `<video src="${video}"></video><p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes(video));
  });

  it("gives Topics and Tags that differ only in case, spacing or accent encoding one key", () => {
    const key = catalogKey("Machine Learning");

    assert.equal(catalogKey("  machine   LEARNING "), key);
    assert.equal(catalogKey("Café"), catalogKey("Café"));
    assert.notEqual(catalogKey("Machine Learning"), catalogKey("Machine Learnings"));
  });

  it("turns an Arctic Shift comment tree into the stored rows, with every id and parent id in lower case, and drops what the archive saw deleted later", () => {
    const post = {
      data: [
        {
          id: "abc123",
          title: "How do you back up SQLite?",
          author: "asker",
          subreddit: "selfhosted",
          selftext: "I copy the file nightly.",
          created_utc: 1_700_000_000,
          num_comments: 4,
        },
      ],
    };

    const tree = {
      data: [
        archiveComment(
          "c1",
          "t3_abc123",
          "Use the online backup command instead of copying the file.",
          archiveListing(
            archiveComment(
              "c2",
              "t1_c1",
              "A plain copy can tear a page while a writer is busy.",
              archiveListing(
                archiveComment("c3", "t1_c2", "It worked for me after a restart.", ""),
                archiveComment("c4", "t1_c2", "[removed]", ""),
              ),
              { was_deleted_later: true },
            ),
          ),
          { retrieved_2nd_on: 1_700_000_900 },
        ),
        archiveComment("c5", "t1_c0", "I keep two copies.", ""),
        archiveComment(
          "C7",
          "t3_abc123",
          "Check the restore.",
          archiveListing(archiveComment("c8", "t1_C7", "Restore it to a scratch copy first.", "")),
        ),
        archiveComment("c6", "t1_C0", "I check both copies.", ""),
      ],
    };

    const ref = {
      postId: "abc123",
      commentId: undefined,
      community: undefined,
    };

    const thread = parseArchiveThread(JSON.stringify(post), JSON.stringify(tree), ref);

    assert.ok(thread !== null);
    assert.equal(thread.title, "How do you back up SQLite?");
    assert.equal(thread.reported, 4);
    assert.deepEqual(
      thread.nodes.map(({ id, parentId, depth, eligible, body }) => [
        id,
        parentId,
        depth,
        eligible,
        body,
      ]),
      [
        ["c1", null, 0, true, "Use the online backup command instead of copying the file."],
        ["c2", "c1", 1, false, null],
        ["c3", "c2", 2, true, "It worked for me after a restart."],
        ["c4", "c2", 2, false, null],
        ["c5", "c0", 1, true, "I keep two copies."],
        ["c6", "c0", 1, true, "I check both copies."],
        ["c7", null, 0, true, "Check the restore."],
        ["c8", "c7", 1, true, "Restore it to a scratch copy first."],
      ],
    );
  });
});

it("bounds extracted titles without splitting a character", async () => {
  const title = "🌿".repeat(3000);
  const html = HTML.replace("Backing up SQLite safely", title);
  const expected = "🌿".repeat(1024) + "…";
  assert.equal(readTitle(html), expected);
  assert.equal((await readArticle(html, "https://example.com/long")).title, expected);
});
