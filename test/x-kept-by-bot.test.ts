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
import { outsideServer } from "./outside-server.ts";
import { highlightPath } from "./passage-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { verificationRow } from "./x-intake-rows.ts";
import { xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";
import { allJudged, storedForVerification } from "./x-verify-stored-fixtures.ts";
import { marked } from "./x-withdraw-item.ts";

const WORDS = "The words that the owner marked.";
const ANSWERING = `@reader ${WORDS}`;

const others = (post: bigint, count: number, likes: number) =>
  Array.from({ length: count }, (_, at) =>
    reply(post + BigInt(1000 + at), post, { text: `Comment ${String(at)}.`, likes }),
  );

const oembedOf = ({ id, author, text }: Readonly<Record<"id" | "author" | "text", string>>) =>
  [
    id,
    JSON.stringify({
      url: `https://x.com/${author}/status/${id}`,
      author_url: `https://x.com/${author}`,
      html: `<blockquote><p>${text.replace("@reader ", "").replaceAll("\n", "<br>")}</p></blockquote>`,
    }),
  ] as const;

const nothing = () => Promise.resolve();

describe("a comment that the owner marked, when the Grok Bot reads an X post again", () => {
  let instance: Instance;
  let publisher: Awaited<ReturnType<typeof outsideServer>>;
  let post = 2_100_000_000_000_000_000n;
  let shownByX: ReadonlyMap<string, string> = new Map();
  let whenAsked: ReadonlyMap<string, Array<() => Promise<void>>> = new Map();

  async function oembedAnswer(address: string) {
    const url = new URL(address).searchParams.get("url") ?? "";
    const id = url.slice(url.lastIndexOf("/") + 1);

    await whenAsked.get(id)?.shift()?.();

    const answer = shownByX.get(id);

    return new Response(answer ?? null, { status: answer === undefined ? 404 : 200 });
  }

  beforeAll(async () => {
    publisher = await outsideServer(oembedAnswer, ["publish.x.com"]);
    instance = await Instance.start({ secretKey: SECRET_KEY });
    Object.assign(instance.core, { network: publisher.network });
    await instance.setUp();
  });

  afterAll(async () => {
    await instance.close();
    await publisher.stop();
  });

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

  const markSibling = (itemId: number) =>
    marked(instance, itemId, ANSWERING, WORDS, String(post + 50n));

  async function unmark(itemId: number) {
    const [highlight] = (await instance.detail(itemId)).highlights.items;
    const path = highlightPath(itemId, highlight?.id ?? 0);

    assert.equal((await instance.send("DELETE", path, { noteRevision: 0 })).status, 200);
  }

  const verdictOn = (itemId: number, id: string) =>
    JSON.stringify(
      z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(verificationRow(instance, itemId)?.judged ?? "{}"))[id],
    );

  async function checkedByX(
    isMarked: boolean,
    duringTheRoot: (itemId: number) => Promise<void>,
    duringTheLast: ReadonlyArray<(itemId: number) => Promise<void>>,
  ) {
    post += 10_000n;

    const sibling = reply(post + 50n, post + 1n, { author: "someone", text: ANSWERING });
    const [second, third] = siblings();

    assert.ok(second !== undefined && third !== undefined);

    const itemId = await saved([second, third, sibling, ...others(post, 5, 1)]);

    if (isMarked) await markSibling(itemId);

    const refreshed = [second, sibling, ...others(post, 30, 30)];
    const value = await choiceOf(itemId, refreshed);
    const verdicts: Array<string | undefined> = [];

    shownByX = new Map([threadOf(refreshed).post, ...refreshed].map((shown) => oembedOf(shown)));
    whenAsked = new Map([
      [String(post), [() => duringTheRoot(itemId)]],
      [
        value.replies.at(-1)?.id ?? "",
        [
          () => {
            verdicts.push(verdictOn(itemId, sibling.id));

            return duringTheLast[0]?.(itemId) ?? nothing();
          },
          ...duringTheLast.slice(1).map((step) => () => step(itemId)),
        ],
      ],
    ]);

    await storedForVerification(instance, itemId, String(post), value, {
      judged: {},
      waiting: true,
    });
    await verified(itemId);

    return [...verdicts, ...(await shownOf(itemId, post + 50n))];
  }

  it.for([
    {
      when: "it is marked all the time",
      isMarked: true,
      duringTheRoot: nothing,
      duringTheLast: [],
      verdict: '"verified-without-recipients"',
      shown: [1, "attached", null],
    },
    {
      when: "its only Highlight is removed and made again",
      isMarked: true,
      duringTheRoot: unmark,
      duringTheLast: [markSibling],
      verdict: '"verified-without-recipients"',
      shown: [1, "attached", null],
    },
    {
      when: "it is marked after X did not confirm it as a part, and keeps the saved thread",
      isMarked: false,
      duringTheRoot: nothing,
      duringTheLast: [markSibling],
      verdict: '"rejected"',
      shown: [1, "attached", "x-fewer-replies"],
    },
  ])(
    "stays through a check of several slices, when X leaves out whom it answers and $when",
    async ({ isMarked, duringTheRoot, duringTheLast, verdict, shown }) => {
      assert.deepEqual(await checkedByX(isMarked, duringTheRoot, duringTheLast), [
        verdict,
        ...shown,
      ]);
    },
  );

  it("does not stop a refresh when a late Highlight is removed before the end", async () => {
    assert.deepEqual(await checkedByX(false, nothing, [markSibling, unmark]), [
      '"rejected"',
      0,
      null,
    ]);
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
