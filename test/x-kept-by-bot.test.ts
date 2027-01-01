import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import type { Judged } from "../src/core/contract/x-verdict.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import { enqueueItemJobs } from "../src/core/jobs/job-rows.ts";
import { readFetchedThread } from "../src/features/x/core/x-replies-ranked.ts";
import { sliceOf } from "../src/features/x/core/x-verify-state.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { verificationRow } from "./x-intake-rows.ts";
import { xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";
import { allJudged, storedForVerification } from "./x-verify-stored-fixtures.ts";
import { marked } from "./x-withdraw-item.ts";

const WORDS = "The words that the owner marked.";

const others = (post: bigint, count: number, likes: number) =>
  Array.from({ length: count }, (_, at) =>
    reply(post + BigInt(1000 + at), post, { text: `Comment ${String(at)}.`, likes }),
  );

describe("a comment that the owner marked, when the Grok Bot reads an X post again", () => {
  let instance: Instance;
  let post = 2_100_000_000_000_000_000n;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const threadOf = (replies: Parameters<typeof thread>[0]) => thread(replies, { id: String(post) });

  async function saved(replies: Parameters<typeof thread>[0]) {
    const { id } = await xClient(instance).saved({
      url: xAddressOf(String(post)),
      content: JSON.stringify(threadOf(replies)),
    });

    await instance.settledItem(id);

    return id;
  }

  async function choiceOf(itemId: number, replies: Parameters<typeof thread>[0]) {
    const value = XThreadSchema.parse(threadOf(replies));
    const choice = await readFetchedThread(instance.core.db, itemId, String(post), value, []);

    assert.ok(choice.kind === "thread");

    return choice.thread;
  }

  async function chosen(
    itemId: number,
    replies: Parameters<typeof thread>[0],
    judged: Judged = {},
  ) {
    const choice = await choiceOf(itemId, replies);

    await storedForVerification(instance, itemId, String(post), choice, {
      judged: allJudged(choice, judged),
      waiting: true,
    });

    return choice;
  }

  async function verified(itemId: number) {
    await enqueueItemJobs(instance.core, itemId);
    await until(
      "the verification ended",
      () => verificationRow(instance, itemId),
      (row) => row === undefined,
    );
    await instance.settledItem(itemId);
  }

  const shownOf = async (itemId: number, commentId: bigint) => [
    instance.database.rowCount(
      "thread_comments",
      "item_id = ? and id = ? and kind = 'comment'",
      itemId,
      String(commentId),
    ),
    ...instance.database
      .rows(
        z.object({ status: z.string() }),
        "select status from highlights where item_id = ? and comment_id = ?",
        itemId,
        String(commentId),
      )
      .map(({ status }) => status),
    (await instance.detail(itemId)).xNote,
  ];

  const lowOf = () => reply(post + 900n, post, { text: WORDS, likes: 0 });

  const markedIn = (itemId: number, commentId: bigint) =>
    marked(instance, itemId, WORDS, WORDS, String(commentId));

  it("stays with its Highlight when other replies are liked more", async () => {
    post += 10_000n;

    const itemId = await saved([lowOf(), ...others(post, 5, 1)]);

    await markedIn(itemId, post + 900n);
    await chosen(itemId, [lowOf(), ...others(post, 60, 30)]);
    await verified(itemId);

    assert.deepEqual(await shownOf(itemId, post + 900n), [1, "attached", null]);
  });

  it("stays when it is marked after the choice that left it out, and the next read takes it", async () => {
    post += 10_000n;

    const itemId = await saved([lowOf(), ...others(post, 5, 1)]);
    const first = await chosen(itemId, [lowOf(), ...others(post, 60, 30)]);

    assert.ok(first.replies.every(({ id }) => id !== String(post + 900n)));
    await markedIn(itemId, post + 900n);
    await verified(itemId);
    assert.deepEqual(await shownOf(itemId, post + 900n), [1, "attached", "x-fewer-replies"]);

    await chosen(itemId, [lowOf(), ...others(post, 60, 30)]);
    await verified(itemId);
    assert.deepEqual(await shownOf(itemId, post + 900n), [1, "attached", null]);
  });

  it("goes with a read that no longer holds it, when it was marked before the choice", async () => {
    post += 10_000n;

    const itemId = await saved([lowOf(), ...others(post, 5, 1)]);

    await markedIn(itemId, post + 900n);
    await chosen(itemId, others(post, 60, 30));
    await verified(itemId);

    const [stored, status, note] = await shownOf(itemId, post + 900n);

    assert.deepEqual([stored, status === "attached", note], [0, false, null]);
  });

  const siblings = () => [
    reply(post + 1n, post, { author: "someone", text: "Part 2." }),
    reply(post + 2n, post + 1n, { author: "someone", text: "Part 3." }),
    reply(post + 50n, post + 1n, { author: "someone", text: WORDS }),
  ];

  it("stays when it is marked after it was judged as a part of the Author thread and rejected", async () => {
    post += 10_000n;

    const [second, third, sibling] = siblings();

    assert.ok(second !== undefined && third !== undefined && sibling !== undefined);

    const itemId = await saved([second, third, sibling, ...others(post, 5, 1)]);

    await chosen(itemId, [second, sibling, ...others(post, 30, 30)], { [sibling.id]: "rejected" });
    await markedIn(itemId, post + 50n);
    await verified(itemId);

    assert.deepEqual(await shownOf(itemId, post + 50n), [1, "attached", "x-fewer-replies"]);
  });

  it("is checked as a reply, not as a part, when the author's answer before it is deleted", async () => {
    post += 10_000n;

    const [second, third, sibling] = siblings();

    assert.ok(second !== undefined && third !== undefined && sibling !== undefined);

    const itemId = await saved([second, third, sibling, ...others(post, 5, 1)]);
    const roleIn = (value: Parameters<typeof sliceOf>[0]) =>
      sliceOf(value, { [String(post)]: "verified" }).find(({ id }) => id === sibling.id)?.role;

    const unmarked = await choiceOf(itemId, [second, sibling, ...others(post, 9, 1)]);

    assert.deepEqual(roleIn(unmarked), { kind: "reply", recipientsMayBeOmitted: false });
    await markedIn(itemId, post + 50n);

    const again = await chosen(itemId, [second, sibling, ...others(post, 9, 1)]);

    assert.deepEqual(roleIn(again), { kind: "reply", recipientsMayBeOmitted: true });
    await verified(itemId);
    assert.deepEqual(await shownOf(itemId, post + 50n), [1, "attached", null]);
  });
});
