import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { nextRequest } from "../src/features/x/core/x-api-plan.ts";
import type { PlanFacts } from "../src/features/x/core/x-api-plan.ts";

const ROOT = "1900000000000000100";

const CONVERSATION = ROOT;

const POSTED_AT = Date.parse("2024-03-05T06:07:08.900Z");

const SEARCH_START = "2024-03-05T06:07:08Z";

const ENOUGH = 10_000_000;

const AUTHOR_READ = { step: "author", minLikes: null, nextToken: null, cut: false } as const;

const AUTHOR_PAGE = { ...AUTHOR_READ, nextToken: "more" } as const;

const started: PlanFacts = {
  statusId: ROOT,
  root: null,
  quoteToExpand: null,
  quoteLookups: 0,
  searches: [],
  repliesByOthers: 0,
};

function withRoot(replyCount: number | null, facts: Partial<PlanFacts> = {}): PlanFacts {
  return {
    ...started,
    root: { conversationId: CONVERSATION, author: "reader_one", replyCount, postedAt: POSTED_AT },
    ...facts,
  };
}

const held = (searches: PlanFacts["searches"], repliesByOthers: number) =>
  nextRequest(withRoot(465, { searches, repliesByOthers }), 100_000);

const small = (searches: PlanFacts["searches"], repliesByOthers = 0) =>
  nextRequest(withRoot(100, { searches, repliesByOthers }), ENOUGH);

const rung = (minLikes: number, cut: boolean) =>
  ({ step: "replies", minLikes, nextToken: cut ? "more" : null, cut }) as const;

function requestOf(facts: PlanFacts, left = ENOUGH) {
  const next = nextRequest(facts, left);

  assert.equal(next.kind, "request");

  return next.request;
}

function queryOf(path: string): URLSearchParams {
  return new URL(path, "https://api.test").searchParams;
}

const quoting = (quoteLookups: number) =>
  requestOf(withRoot(30, { quoteToExpand: "1900000000000000001", quoteLookups }));

describe("the X API request plan reads the post, its quote chain to 5, the author's thread and the replies in a few pages of at most 100 from the post's time on, within the money left", () => {
  it("sends no lookup whose worst case passes the money left", () => {
    assert.deepEqual(nextRequest(started, 139_999), { kind: "over-limit" });
    assert.equal(nextRequest(started, 140_000).kind, "request");
  });

  it("asks for media only where a picture is kept: with the post, its quotes and the author's posts", () => {
    const asked = [
      requestOf(started),
      quoting(0),
      requestOf(withRoot(30)),
      requestOf(withRoot(30, { searches: [AUTHOR_READ] })),
    ].map(({ path, worst }) => {
      const query = queryOf(path);

      return [
        query.get("expansions")?.split(",").includes("attachments.media_keys"),
        query.get("media.fields"),
        worst.media > 0,
      ];
    });

    assert.deepEqual(asked, [
      [true, "type,url", true],
      [true, "type,url", true],
      [true, "type,url", true],
      [false, null, false],
    ]);
  });

  it("makes no search for a link to a reply, because a search of its conversation returns the whole conversation", () => {
    const reply = withRoot(30, {
      root: {
        conversationId: "1900000000000000050",
        author: "reader_one",
        replyCount: 30,
        postedAt: POSTED_AT,
      },
    });

    assert.deepEqual(nextRequest(reply, ENOUGH), { kind: "done" });
  });

  it("fits the page to the money left, stops when fewer than 10 posts fit, and does not finish on a cut page while fewer than 40 replies of other people are held", () => {
    const replies = withRoot(30, { searches: [AUTHOR_READ] });

    assert.equal(queryOf(requestOf(replies, 300_000).path).get("max_results"), "20");
    assert.deepEqual(nextRequest(replies, 149_999), { kind: "over-limit" });
    assert.equal(queryOf(requestOf(withRoot(30), 300_000).path).get("max_results"), "12");
    assert.deepEqual(nextRequest(withRoot(30), 249_999), { kind: "over-limit" });

    const everyRung = [AUTHOR_READ, rung(100, false), rung(10, false)];

    assert.deepEqual(held([...everyRung, rung(1, true)], 39), { kind: "over-limit" });
    assert.deepEqual(held([...everyRung, rung(1, true)], 40), { kind: "done" });
    assert.deepEqual(held([...everyRung, rung(1, false)], 39), { kind: "done" });
  });

  it("reads a large conversation as the author's thread, then the replies with at least 100, 10 and 1 likes, until 40 replies are held", () => {
    const author = requestOf(withRoot(465));

    assert.deepEqual(
      [
        author.step,
        queryOf(author.path).get("query"),
        queryOf(author.path).get("start_time"),
        author.worst,
      ],
      [
        "author",
        `conversation_id:${CONVERSATION} from:reader_one`,
        SEARCH_START,
        { posts: 100, users: 0, media: 400 },
      ],
    );

    const ladder = [0, 1, 2].map((done) =>
      queryOf(
        requestOf(
          withRoot(465, {
            searches: [
              AUTHOR_READ,
              ...[100, 10, 1]
                .slice(0, done)
                .map(
                  (likes) =>
                    ({ step: "replies", minLikes: likes, nextToken: null, cut: false }) as const,
                ),
            ],
            repliesByOthers: 5 * done,
          }),
        ).path,
      ).get("query"),
    );

    assert.deepEqual(
      ladder,
      [100, 10, 1].map(
        (likes) => `conversation_id:${CONVERSATION} -from:reader_one min_likes:${String(likes)}`,
      ),
    );
    assert.deepEqual(
      nextRequest(
        withRoot(465, {
          searches: [
            AUTHOR_READ,
            { step: "replies", minLikes: 100, nextToken: "more", cut: false },
          ],
          repliesByOthers: 40,
        }),
        ENOUGH,
      ),
      { kind: "done" },
    );
  });

  it("reads at most two pages of a conversation of up to 100 replies, and the second only while fewer than 40 replies of other people are held", () => {
    const page = { step: "replies", minLikes: null, nextToken: "more", cut: false } as const;

    const [first, second] = [[], [page]].map((searches) =>
      requestOf(withRoot(100, { searches: [AUTHOR_READ, ...searches], repliesByOthers: 39 })),
    );

    assert.ok(first !== undefined && second !== undefined);

    for (const { path } of [first, second]) {
      assert.equal(queryOf(path).get("query"), `conversation_id:${CONVERSATION} -from:reader_one`);
    }

    assert.deepEqual(
      [first, second].map(({ path }) => queryOf(path).get("pagination_token")),
      [null, "more"],
    );
    assert.deepEqual(small([AUTHOR_READ, page], 40), { kind: "done" });
    assert.deepEqual(small([AUTHOR_READ, { ...page, nextToken: null }]), { kind: "done" });
    assert.deepEqual(small([AUTHOR_READ, page, page]), { kind: "done" });
  });

  it("asks for the author's posts first in every conversation, page after page until X names no next one, and never goes round", () => {
    for (const replyCount of [1, 100, 101, null]) {
      const next = (searches: PlanFacts["searches"]) =>
        requestOf(withRoot(replyCount, { searches }));

      assert.equal(next([]).step, "author");

      const second = next([AUTHOR_PAGE]);

      assert.equal(second.step, "author");
      assert.equal(queryOf(second.path).get("pagination_token"), "more");
      assert.equal(next([AUTHOR_PAGE, AUTHOR_READ]).step, "replies");
    }

    const other = { ...AUTHOR_PAGE, nextToken: "other" };
    const pages = Array.from({ length: 40 }, (_, at) => ({
      ...AUTHOR_PAGE,
      nextToken: String(at),
    }));

    assert.deepEqual(small([AUTHOR_PAGE, other, AUTHOR_PAGE]), { kind: "no-way-on" });
    assert.equal(small(pages.slice(1)).kind, "request");
    assert.deepEqual(small(pages), { kind: "no-way-on" });
  });

  it("follows the quoted posts before it searches, for four posts below the first", () => {
    const third = quoting(3);

    assert.ok(third.step === "quote");
    assert.equal(third.postId, "1900000000000000001");
    assert.equal(quoting(4).step, "author");
  });
});
