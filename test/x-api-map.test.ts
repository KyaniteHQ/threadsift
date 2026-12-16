import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { factsOf, threadOf } from "../src/features/x/core/x-api-map.ts";
import type { XApiReads } from "../src/features/x/core/x-api-map.ts";
import { rootState } from "../src/features/x/core/x-api-posts.ts";
import type { Json } from "./instance.ts";
import {
  pageOf,
  parsedOrFail,
  lookupOf,
  reads,
  AUTHOR,
  AUTHOR_ID,
  ROOT_ID,
  absent,
  lookup,
  photo,
  post,
  searchPage,
  user,
} from "./x-api-fixtures.ts";

const PHOTO = "https://pbs.twimg.com/media/SyntheticPhoto1.jpg";

function quoting(id: string, quotes?: string): Json {
  return post({ id, authorId: "72", conversationId: id, quotes });
}

function threadOrFail(read: XApiReads) {
  const thread = threadOf(read);

  if (thread === null) throw new Error("the answers gave no thread");

  return thread;
}

describe("the X API answers map to the thread the other X readers produce", () => {
  it("takes a long post's full text, writes its links out, drops its photo and quote links, and decodes X's escapes", () => {
    const quotedId = "1800000000000000001";
    const root = lookup(
      post({
        id: ROOT_ID,
        text: "Short cut https://t.co/aaa",
        noteText: "Tools &amp; tips: https://t.co/link1 more https://t.co/pic1 https://t.co/quo1",
        quotes: quotedId,
        mediaKeys: ["3_1"],
        urls: [
          { url: "https://t.co/link1", expanded_url: "https://example.com/guide" },
          {
            url: "https://t.co/pic1",
            expanded_url: `https://x.com/${AUTHOR}/status/${ROOT_ID}/photo/1`,
            media_key: "3_1",
          },
          {
            url: "https://t.co/quo1",
            expanded_url: `https://twitter.com/other_one/status/${quotedId}`,
          },
        ],
      }),
      {
        users: [user(AUTHOR_ID, AUTHOR), user("72", "other_one")],
        tweets: [
          post({
            id: quotedId,
            authorId: "72",
            text: "Quoted &lt;b&gt;",
            conversationId: quotedId,
          }),
        ],
        media: [photo("3_1", PHOTO)],
      },
    );

    const thread = threadOrFail(reads(root));

    assert.equal(thread.post.text, "Tools & tips: https://example.com/guide more");
    assert.deepEqual(thread.post.images, [PHOTO]);
    assert.equal(thread.post.postedAt, Date.parse("2026-11-20T10:00:00.000Z"));
    assert.deepEqual(
      thread.post.quoted.map(({ id, author, text }) => [id, author, text]),
      [[quotedId, "other_one", "Quoted <b>"]],
    );
  });

  it("maps the returned user identity for the root, a quoted post and a reply", () => {
    const quotedId = "1800000000000000001";
    const replyId = "1900000000000000101";
    const rootUser = {
      id: AUTHOR_ID,
      username: AUTHOR,
      name: "Nora Reed",
      profile_image_url: "https://pbs.twimg.com/profile_images/123/a.png",
    };
    const quote = {
      id: "72",
      username: "press",
      name: "Lin",
      profile_image_url: "https://pbs.twimg.com/profile_images/72/a.png",
    };
    const reply = {
      id: "73",
      username: "ink",
      name: "Kai",
      profile_image_url: "https://pbs.twimg.com/profile_images/73/b.png",
    };
    const found = threadOrFail(
      reads(
        lookup(post({ id: ROOT_ID, quotes: quotedId }), {
          users: [rootUser, quote],
          tweets: [quoting(quotedId)],
        }),
        {
          searches: [
            {
              step: "replies",
              page: searchPage(
                [post({ id: replyId, authorId: "73", repliedTo: ROOT_ID })],
                [reply],
              ),
            },
          ],
        },
      ),
    );
    assert.deepEqual(
      [found.post, ...found.post.quoted, ...found.replies].map(
        ({ author, displayName, profileImageUrl }) => [author, displayName, profileImageUrl],
      ),
      [
        [AUTHOR, "Nora Reed", "https://pbs.twimg.com/profile_images/123/a.png"],
        ["press", "Lin", "https://pbs.twimg.com/profile_images/72/a.png"],
        ["ink", "Kai", "https://pbs.twimg.com/profile_images/73/b.png"],
      ],
    );
  });

  it("follows the quote chain through the lookups of the quoted posts, and asks for the next level only while the chain holds fewer than 5", () => {
    const chain = ["1800000000000000005", "1800000000000000004", "1800000000000000003"];
    const others = [user("72", "other_one")];

    const first = reads(
      lookup(post({ id: ROOT_ID, quotes: chain[0] }), {
        users: [user(AUTHOR_ID, AUTHOR), ...others],
        tweets: [quoting(chain[0] ?? "", chain[1])],
      }),
    );

    assert.equal(factsOf(first).quoteToExpand, chain[0]);

    const second: XApiReads = {
      ...first,
      quotesAsked: [chain[0] ?? ""],
      quoteLookups: [
        parsedOrFail(
          lookupOf(
            lookup(quoting(chain[0] ?? "", chain[1]), {
              users: others,
              tweets: [quoting(chain[1] ?? "")],
            }),
          ),
        ),
      ],
    };

    assert.deepEqual(
      threadOrFail(second).post.quoted.map(({ id }) => id),
      [chain[0], chain[1]],
    );
    assert.equal(factsOf(second).quoteToExpand, null);
    assert.equal(factsOf(second).quoteLookups, 1);

    const unanswered: XApiReads = {
      ...first,
      quotesAsked: [chain[0] ?? ""],
      quoteLookups: [
        parsedOrFail(
          lookupOf(lookup(quoting(chain[0] ?? "", chain[1]), { users: others, tweets: [] })),
        ),
      ],
    };

    assert.equal(factsOf(unanswered).quoteToExpand, null);
  });

  it("stops the chain at a quoted post X did not return, without a lookup of it, and keeps the post's link to it", () => {
    const missing = "1800000000000000002";
    const link = `https://x.com/other_one/status/${missing}`;
    const read = reads({
      ...absent(missing, "resource-not-found"),
      data: post({
        id: ROOT_ID,
        text: "Read this https://t.co/quo2",
        quotes: missing,
        urls: [{ url: "https://t.co/quo2", expanded_url: link }],
      }),
      includes: { users: [user(AUTHOR_ID, AUTHOR)] },
    });
    const thread = threadOrFail(read);

    assert.deepEqual([thread.post.quoted, thread.post.text], [[], `Read this ${link}`]);
    assert.equal(factsOf(read).quoteToExpand, null);
  });

  it("keeps 5 posts of a quote chain of 6 and asks for no further level", () => {
    const chain = [1, 2, 3, 4, 5, 6].map((level) => `180000000000000001${String(level)}`);
    const read = reads(
      lookup(post({ id: ROOT_ID, quotes: chain[0] }), {
        users: [user(AUTHOR_ID, AUTHOR), user("72", "other_one")],
        tweets: chain.slice(0, 5).map((id, at) => quoting(id, chain[at + 1])),
      }),
    );

    assert.deepEqual(
      threadOrFail(read).post.quoted.map(({ id }) => id),
      chain.slice(0, 5),
    );
    assert.equal(factsOf(read).quoteToExpand, null);
  });

  it("builds the replies from the search pages: parents from replied_to, likes and reply counts, authors from the users, the root author for the author's search, and the root left out", () => {
    const followUp = "1900000000000000101";
    const answer = "1900000000000000102";
    const nested = "1900000000000000103";
    const read = reads(lookup(post({ id: ROOT_ID, replyCount: 3 })), {
      searches: [
        {
          step: "author",
          page: searchPage([
            post({ id: followUp, repliedTo: ROOT_ID, mediaKeys: ["3_2"] }),
            post({ id: ROOT_ID }),
          ]),
        },
        {
          step: "replies",
          minLikes: 10,
          page: searchPage(
            [
              post({ id: answer, authorId: "73", repliedTo: ROOT_ID, likes: 12, replyCount: 1 }),
              post({ id: nested, authorId: "74", repliedTo: answer, likes: 11 }),
              post({ id: followUp, repliedTo: ROOT_ID }),
            ],
            [user("73", "first_reader"), user("74", "second_reader")],
          ),
        },
      ],
    });

    const thread = threadOrFail(read);

    assert.equal(thread.post.replies, 3);
    assert.deepEqual(
      thread.replies.map(({ id, parentId, author, likes, replies }) => [
        id,
        parentId,
        author,
        likes,
        replies,
      ]),
      [
        [followUp, ROOT_ID, AUTHOR, 0, 0],
        [answer, ROOT_ID, "first_reader", 12, 1],
        [nested, answer, "second_reader", 11, 0],
      ],
    );
    assert.deepEqual(factsOf(read), {
      statusId: ROOT_ID,
      root: {
        conversationId: ROOT_ID,
        author: AUTHOR,
        replyCount: 3,
        postedAt: Date.parse("2026-11-20T10:00:00.000Z"),
      },
      quoteToExpand: null,
      quoteLookups: 0,
      searches: [
        { step: "author", minLikes: null, nextToken: null, cut: false },
        { step: "replies", minLikes: 10, nextToken: null, cut: false },
      ],
      repliesByOthers: 2,
    });
  });

  it("reads a deleted post and a protected or suspended post as absent, and refuses an answer that is not a lookup", () => {
    assert.equal(
      rootState(parsedOrFail(lookupOf(absent(ROOT_ID, "resource-not-found"))), ROOT_ID),
      "absent",
    );
    assert.equal(
      rootState(parsedOrFail(lookupOf(absent(ROOT_ID, "not-authorized-for-resource"))), ROOT_ID),
      "absent",
    );
    assert.equal(rootState(parsedOrFail(lookupOf(lookup(post({ id: ROOT_ID })))), ROOT_ID), "post");
    assert.equal(lookupOf({ data: { id: "01", text: "x", author_id: AUTHOR_ID } }), null);
    assert.equal(pageOf({ data: [] }), null);
  });
});
