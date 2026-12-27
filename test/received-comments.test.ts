import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it, vi } from "vitest";

import type { ThreadSource } from "../src/core/contract/item-contract.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

interface Received {
  readonly id: number;
  readonly parent: number | null;
  readonly byAuthor?: boolean;
}

const ANSWERED: ReadonlyArray<Received> = [
  { id: 11, parent: null },
  { id: 12, parent: 11 },
  { id: 14, parent: 13 },
  { id: 15, parent: 14 },
];

const X_POST = "1000000000000000200";

const wordsOf = (id: number) =>
  `Remark ${String(id)}: copy the database file with the online backup command while writers are busy.`;

const xId = (id: number) => BigInt(X_POST) + BigInt(id);

const AUTHOR = "someone";

const xThread = (received: ReadonlyArray<Received>, reported: number): Json => {
  const { post, replies } = thread(
    received.map(({ id, parent, byAuthor }) =>
      reply(xId(id), parent === null ? X_POST : xId(parent), {
        text: wordsOf(id),
        ...(byAuthor === true && { author: AUTHOR }),
      }),
    ),
    { id: X_POST, author: AUTHOR },
  );

  return { post: { ...post, replies: reported }, replies };
};

const archivedPost = (reported: number) => ({
  id: "q200",
  title: "A thread",
  author: AUTHOR,
  subreddit: "science",
  selftext: "What the post says.",
  created_utc: 1_700_000_000,
  num_comments: reported,
});

function archivedUnder(received: ReadonlyArray<Received>, parent: number | null): Json {
  return received.flatMap(({ id, parent: under, byAuthor }) =>
    under === parent
      ? [
          {
            kind: "t1",
            data: {
              id: `c${String(id)}`,
              author: byAuthor === true ? AUTHOR : "carol",
              body: wordsOf(id),
              parent_id: parent === null ? "t3_q200" : `t1_c${String(parent)}`,
              link_id: "t3_q200",
              score: 5,
              created_utc: 1_700_000_100,
              replies: { kind: "Listing", data: { children: archivedUnder(received, id) } },
            },
          },
        ]
      : [],
  );
}

function archivedTree(received: ReadonlyArray<Received>): Json {
  const ids = new Set(received.map(({ id }) => id));
  const missing = new Set(
    received.flatMap(({ parent }) => (parent === null || ids.has(parent) ? [] : [parent])),
  );

  return [null, ...missing].flatMap((parent) => archivedUnder(received, parent));
}

describe("the comments that a source answers with", () => {
  let instance: Instance;
  let site: Awaited<ReturnType<typeof outsideServer>>;
  let archive: { readonly received: ReadonlyArray<Received>; readonly reported: number };

  beforeAll(async () => {
    site = await outsideServer((url) => {
      const { pathname } = new URL(url);

      if (pathname === "/api/posts/ids") {
        return Response.json({ data: [archivedPost(archive.reported)] });
      }

      if (pathname === "/api/comments/tree") {
        return Response.json({ data: archivedTree(archive.received) });
      }

      return pathname.startsWith("/oembed")
        ? Response.json({ title: "A thread", author_name: "asker" })
        : new Response("no", { status: 403 });
    });
  });

  beforeEach(async () => {
    instance = await Instance.start();
    vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);
    await instance.setUp();
  });

  afterEach(() => instance.close());

  afterAll(() => site.stop());

  const SAVES: Readonly<
    Record<ThreadSource, (received: ReadonlyArray<Received>, reported: number) => Json>
  > = {
    x: (received, reported) => ({
      url: `https://x.com/someone/status/${X_POST}`,
      content: JSON.stringify(xThread(received, reported)),
    }),
    reddit: (received, reported) => {
      archive = { received, reported };

      return { url: "https://www.reddit.com/r/science/comments/q200/a/" };
    },
  };

  const savedItem = async (save: Json) => {
    const { status, body } = await instance.send("POST", "/api/items", save);

    assert.ok(status === 200 || status === 201, body);

    const { item } = SavedItemResponseSchema.parse(JSON.parse(body));

    await instance.settledItem(item.id);

    return item;
  };

  const commentsOf = async (save: Json) =>
    (await instance.detail((await savedItem(save)).id)).comments;

  it.each(Object.entries(SAVES))(
    "are all kept, also below a comment that %s left out",
    async (_, save) => {
      const shown = JSON.stringify(await commentsOf(save(ANSWERED, ANSWERED.length)));

      assert.deepEqual(
        ANSWERED.filter(({ id }) => !shown.includes(wordsOf(id))),
        [],
        shown,
      );
    },
  );

  it.each(Object.entries(SAVES))(
    "are counted as %s counts them, also when the author goes on in some",
    async (_, save) => {
      const { reported } = await commentsOf(
        save(
          [
            { id: 11, parent: null, byAuthor: true },
            { id: 12, parent: null },
          ],
          9,
        ),
      );

      assert.equal(reported, 9);
    },
  );

  it.each(Object.entries(SAVES))(
    "all stay when a later answer of %s holds fewer",
    async (_, save) => {
      const all = ANSWERED.slice(0, 2);
      const item = await savedItem(save(all, all.length));
      const { status } = await instance.send(
        "POST",
        "/api/items",
        save(all.slice(0, 1), all.length),
      );

      assert.ok(status < 500, String(status));
      await instance.settledItem(item.id);

      assert.equal((await instance.detail(item.id)).comments.received, all.length);
    },
  );

  it("say when X counts more than it sent", async () => {
    const { nodes } = await commentsOf(SAVES.x(ANSWERED.slice(0, 2), 9));

    assert.ok(
      nodes.some(({ kind }) => kind === "more"),
      JSON.stringify(nodes),
    );
  });
});
