import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { utf8Length } from "../src/core/contract/encoding.ts";
import { INLINE_TEXT_BYTES } from "../src/core/contract/limits.ts";
import type { Judged } from "../src/core/contract/x-verdict.ts";
import type { XReply, XThreadValue } from "../src/core/contract/x-wire.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { progressOf, sliceOf, startingJudged } from "../src/features/x/core/x-verify-state.ts";
import { askedSlice } from "../src/features/x/core/x-verify.ts";

const ROOT = "3100000000000000011";
const FIRST = "3100000000000000101";
const SECOND = "3100000000000000102";
const THIRD = "3100000000000000103";

const reply = (id: string, parentId: string, text = "a reply"): XReply => ({
  id,
  parentId,
  author: "someone",
  text,
  postedAt: null,
  likes: null,
  images: [],
});

const thread = (replies: ReadonlyArray<XReply>, reported: number | null = replies.length) =>
  ({
    post: {
      id: ROOT,
      author: "fieldnotes_ana",
      text: "the post",
      postedAt: null,
      replies: reported,
      images: [],
      quoted: [],
    },
    replies,
  }) satisfies XThreadValue;

const CHAIN = thread([reply(FIRST, ROOT), reply(SECOND, FIRST), reply(THIRD, SECOND)]);

const idsOf = (value: XThreadValue) => value.replies.map(({ id }) => id);

describe("a post that X cannot answer for yet", () => {
  it("is left unjudged, not stored as rejected, when X answers with a rate limit or a server error", async () => {
    for (const status of [429, 503]) {
      const answer = () =>
        Promise.resolve(networkResponseOf(wireResponseOf(new Response(null, { status }))));
      // oxlint-disable-next-line eslint/no-await-in-loop -- one status at a time keeps a failure readable.
      const slice = await askedSlice(
        { get: answer, post: answer },
        thread([]),
        {},
        AbortSignal.timeout(5000),
      );

      assert.deepEqual([slice.added, slice.unavailable], [{}, true], String(status));
    }
  });
});

describe("a thread is shown only as far as every post of it was judged", () => {
  it("asks for the posts not judged yet, root first, and shows nothing while one is pending", () => {
    const judged: Judged = { [ROOT]: "verified", [FIRST]: "verified" };
    const progress = progressOf(CHAIN, judged);

    assert.equal(progress.kind, "asking");
    assert.deepEqual(progress.kind === "asking" ? progress.pending.map(({ id }) => id) : null, [
      SECOND,
      THIRD,
    ]);
    assert.equal(progressOf(CHAIN, {}).kind, "asking");
  });

  it("keeps every post judged verified or with an unverified tail, and counts the tails", () => {
    const progress = progressOf(CHAIN, {
      [ROOT]: "tail-unverified",
      [FIRST]: "verified",
      [SECOND]: "tail-unverified",
      [THIRD]: "verified",
    });

    assert.deepEqual(
      progress.kind === "ready"
        ? [idsOf(progress.thread), progress.dropped, progress.unverifiedTails]
        : null,
      [[FIRST, SECOND, THIRD], 0, 2],
    );
  });

  it("drops a rejected reply, counts it, moves its replies to the nearest reply that stays and records it as left out", () => {
    const progress = progressOf(CHAIN, {
      [ROOT]: "verified",
      [FIRST]: "verified",
      [SECOND]: "rejected",
      [THIRD]: "verified",
    });

    assert.equal(progress.kind, "ready");

    if (progress.kind !== "ready") return;

    assert.deepEqual(idsOf(progress.thread), [FIRST, THIRD]);
    assert.deepEqual(
      progress.thread.replies.map(({ parentId }) => parentId),
      [ROOT, FIRST],
    );
    assert.equal(progress.dropped, 1);
    assert.deepEqual([progress.thread.post.replies, progress.thread.leftOut], [3, 1]);
  });

  it("keeps the reply count X reports when it is below the replies held, and records every reply left out beside it", () => {
    const reported = thread(CHAIN.replies, 2);
    const progress = progressOf(reported, {
      [ROOT]: "verified",
      [FIRST]: "verified",
      [SECOND]: "rejected",
      [THIRD]: "rejected",
    });

    assert.equal(progress.kind, "ready");

    if (progress.kind !== "ready") return;

    assert.deepEqual(
      [progress.thread.post.replies, progress.thread.leftOut, progress.authorParts],
      [2, 2, 0],
    );
  });

  it("adds the replies it drops to those that the ranking already left out", () => {
    const progress = progressOf(
      { ...CHAIN, leftOut: 5 },
      { [ROOT]: "verified", [FIRST]: "verified", [SECOND]: "rejected", [THIRD]: "verified" },
    );

    assert.equal(progress.kind === "ready" ? progress.thread.leftOut : null, 6);
  });

  it("moves a reply to the post when every reply above it was dropped, and does not count a tail of a dropped reply", () => {
    const progress = progressOf(CHAIN, {
      [ROOT]: "verified",
      [FIRST]: "rejected",
      [SECOND]: "rejected",
      [THIRD]: "tail-unverified",
    });

    assert.deepEqual(
      progress.kind === "ready"
        ? [progress.thread.replies.map(({ parentId }) => parentId), progress.unverifiedTails]
        : null,
      [[ROOT], 1],
    );
  });

  it("cuts a post of 999,999 bytes whose follow-up hangs under a rejected follow-up with a moved parent, and ends its text with the line that says so", () => {
    const author = "fieldnotes_ana";
    const first = { ...reply(FIRST, ROOT), author };
    const second = { ...reply(SECOND, FIRST), author };
    const long = { ...thread([first, second]).post, text: "a".repeat(999_999) };

    const progress = progressOf(
      { post: long, replies: [first, second] },
      { [ROOT]: "verified", [FIRST]: "rejected", [SECOND]: "verified" },
    );

    assert.ok(progress.kind === "ready");
    assert.ok(utf8Length(progress.thread.post.text) <= INLINE_TEXT_BYTES);
    assert.ok(progress.thread.post.text.endsWith("were not saved."));
    assert.deepEqual(
      progress.posts.filter(({ role }) => role === "follow-up"),
      [],
    );
  });

  it("refuses the thread once the post is rejected, without waiting for the replies", () => {
    assert.equal(progressOf(CHAIN, { [ROOT]: "rejected" }).kind, "refused");
  });

  it("rejects a reply unless its parent is at least as recent as the post and older than the reply", () => {
    const older = reply("3100000000000000010", ROOT);
    const sideways = reply(THIRD, THIRD);
    const forward = reply(FIRST, SECOND);

    const parentBeforeRoot = reply("3100000000000000104", "3100000000000000009");

    assert.deepEqual(
      startingJudged(thread([older, sideways, forward, parentBeforeRoot, reply(SECOND, ROOT)])),
      {
        [parentBeforeRoot.id]: "rejected",
        "3100000000000000010": "rejected",
        [THIRD]: "rejected",
        [FIRST]: "rejected",
      },
    );
  });
});

const many = (count: number, text = "a reply") =>
  thread(
    Array.from({ length: count }, (_, index) =>
      reply(String(2_200_000_000_000_000_000n + BigInt(index)), ROOT, text),
    ),
  );

describe("a verification job plans as many posts as 40 requests allow", () => {
  it("asks for the post alone first, so a rejected post costs one request", () => {
    assert.deepEqual(
      sliceOf(many(100), {}).map(({ id }) => id),
      [ROOT],
    );
  });

  it("requires full text for the post, quotes and author thread, and can keep a separate reply by the author", () => {
    const value = thread([
      { ...reply(FIRST, ROOT, "First part"), author: "FIELDNOTES_ANA" },
      { ...reply(SECOND, ROOT, "Separate reply"), author: "fieldnotes_ana" },
      reply(THIRD, ROOT),
    ]);
    const quote = { ...value.post, id: "3100000000000000009" };
    const quoted = { ...value, post: { ...value.post, quoted: [quote] } };
    const roles = [...sliceOf(quoted, {}), ...sliceOf(quoted, { [ROOT]: "verified" })];
    assert.deepEqual(
      roles.map(({ role }) => (role.kind === "reply" ? role.recipientsMayBeOmitted : role.kind)),
      ["root", "quote", false, true, true],
    );

    const progress = progressOf(quoted, {
      [ROOT]: "verified",
      [quote.id]: "verified",
      [FIRST]: "rejected",
      [SECOND]: "verified-without-recipients",
      [THIRD]: "verified",
    });
    assert.ok(progress.kind === "ready");
    assert.deepEqual(
      progress.posts.filter(({ role }) => role === "follow-up"),
      [],
    );
    assert.deepEqual(idsOf(progress.thread), [SECOND, THIRD]);
  });

  it("takes at most the replies that fit the request budget of a slice, two requests for each reply without links", () => {
    const slice = sliceOf(many(100), { [ROOT]: "verified" });

    assert.equal(slice.length, 20);
  });

  it("counts a request for every link of a reply that may need its address resolved and one for a quote link, and takes at least one reply", () => {
    const links = Array.from({ length: 5 }, (_, index) => `https://t.co/link${String(index)}`).join(
      " ",
    );

    const slice = sliceOf(many(100, links), { [ROOT]: "verified" });

    assert.equal(slice.length, 5);
    assert.equal(sliceOf(many(3, links), { [ROOT]: "verified" }).length, 3);
  });

  it("leaves nothing to ask once every post is judged", () => {
    assert.deepEqual(
      sliceOf(CHAIN, {
        [ROOT]: "verified",
        [FIRST]: "verified",
        [SECOND]: "verified",
        [THIRD]: "verified",
      }),
      [],
    );
  });
});
