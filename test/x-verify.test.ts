import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Judged } from "../src/core/contract/x-verdict.ts";
import type { XReply, XThreadValue } from "../src/core/contract/x-wire.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { progressOf, startingJudged } from "../src/features/x/core/x-verify-state.ts";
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
