import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import type { Database } from "../src/core/kernel/database.ts";
import { commit, written } from "../src/core/library-hold/change.ts";
import type { Change } from "../src/core/library-hold/change.ts";
import { highlights } from "../src/core/schema/schema.ts";
import {
  authorsShownReads,
  contentWithdrawn,
  itemRedigested,
  lostHighlightsWithdrawn,
  passageWithdrawn,
  repliesWithdrawn,
} from "../src/features/item/core/content-withdraw.ts";
import { withdrawnFetch } from "../src/features/item/core/fetch-result.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { itemRows } from "./x-withdraw-fixtures.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const POST = 1_000_000_000_000_030_000n;

const pictures = (itemId: number) => `
  insert into media (id, item_id, kind, role, source_url, position, outcome, file_key, content_type, size) values
    (${String(itemId)}01, ${String(itemId)}, 'image', 'photo', 'https://pbs.twimg.com/a', 0, 'stored', 'items/${String(itemId)}/a.png', 'image/png', 1),
    (${String(itemId)}02, ${String(itemId)}, 'image', 'author-picture', 'https://pbs.twimg.com/b', 1, 'stored', 'items/${String(itemId)}/b.png', 'image/png', 1),
    (${String(itemId)}03, ${String(itemId)}, 'image', 'author-picture', 'https://pbs.twimg.com/c', 2, 'stored', 'items/${String(itemId)}/c.png', 'image/png', 1);
  insert into x_authors (item_id, handle, picture_media_id) values
    (${String(itemId)}, 'someone', null), (${String(itemId)}, 'carol', ${String(itemId)}02), (${String(itemId)}, 'bob', ${String(itemId)}03);
  insert into threads (item_id, source, generation) values (${String(itemId)}, 'x', -1);
  insert into thread_comments (item_id, source, generation, position, id, depth, kind, author, body, eligible)
    select item_id, source, -1, position, id, depth, kind, author, body, eligible from thread_comments where item_id = ${String(itemId)};
  update thread_comments set kept = 1 where item_id = ${String(itemId)} and author = 'bob';
`;

type Item = Awaited<ReturnType<typeof fullXItem>>;

const sameIds = (item: Item, beside: Item) =>
  (["id", "quoted", "followUp", "kept", "plain"] as const)
    .map(
      (part) => `
  update x_posts set id = '${item[part]}' where item_id = ${String(beside.itemId)} and id = '${beside[part]}';
  update thread_comments set id = '${item[part]}' where item_id = ${String(beside.itemId)} and id = '${beside[part]}';
  update highlights set comment_id = '${item[part]}' where item_id = ${String(beside.itemId)} and comment_id = '${beside[part]}';`,
    )
    .join("\n");

async function shownBy(db: Database, itemId: number) {
  const [authors, posts, replies] = await db.batch(authorsShownReads(db, itemId));

  return { authors, posts, replies, held: await db.select().from(highlights) };
}

type Shown = Awaited<ReturnType<typeof shownBy>>;

interface Case {
  readonly change: (db: Database, item: Item, shown: Shown) => Change;
  readonly left: Readonly<Record<string, number>>;
  readonly placed?: string;
}

const FULL = { highlights: 5, media: 3, thread_comments: 4, threads: 2, x_authors: 3, x_posts: 3 };

const WITHDRAWALS: Readonly<Record<string, Case>> = {
  "all content": {
    change: (db, { itemId }) => contentWithdrawn(db, itemId, "absent"),
    left: { highlights: 0, media: 0, thread_comments: 0, threads: 0, x_authors: 0, x_posts: 0 },
  },
  "all content before it is fetched again": {
    change: (db, { itemId }) => contentWithdrawn(db, itemId, "refetch"),
    left: { highlights: 0, media: 0, thread_comments: 0, threads: 0, x_authors: 0, x_posts: 0 },
  },
  "nothing but the state of the fetch": {
    change: (db, { itemId }) => written(withdrawnFetch(db, itemId, "status", "bot-unavailable")),
    left: {},
  },
  "a reply": {
    change: (db, { itemId, kept }, shown) =>
      written(
        repliesWithdrawn(db, itemId, {
          gone: [kept],
          keptBodies: ["Another kept comment."],
          olderThreads: false,
          shown,
        }).writes,
      ),
    left: { highlights: 4, media: 2, thread_comments: 2, x_authors: 2 },
  },
  "a passage": {
    change: (db, { itemId, id, quoted }, shown) =>
      written(
        passageWithdrawn(
          db,
          itemId,
          {
            postText: "Shorter.",
            title: "Shorter.",
            projection: "Shorter.",
            posts: { removed: [quoted], kept: [{ id, start: 0, length: 8 }] },
            highlights: {
              lost: [2],
              kept: shown.held.flatMap((row) =>
                row.id === 2 || row.commentId !== null ? [] : [{ ...row, start: 0 }],
              ),
            },
            photos: [{ id: 101, key: "items/1/a.png" }],
          },
          shown,
        ).writes,
      ),
    left: { highlights: 4, media: 1, x_authors: 2, x_posts: 2 },
    placed: "comment_id is null and start = 0",
  },
  "a lost Highlight": {
    change: (db, { itemId }) => written(lostHighlightsWithdrawn(db, itemId, [2])),
    left: { highlights: 4 },
  },
  "the text of its Digest": {
    change: (db, { itemId }, { held }) =>
      itemRedigested(db, itemId, {
        generation: 8,
        comments: { held: held.filter(({ commentId }) => commentId !== null), staying: [] },
      }),
    left: { thread_comments: 2, threads: 1 },
    placed: "comment_id is not null and status = 'gone'",
  },
};

const Generations = z.object({ generation: z.number(), kept: z.number().optional() });

it.each(Object.entries(WITHDRAWALS))(
  "removes %s from one Item and changes nothing in another with the same posts, replies and authors",
  async (what, { change, left, placed }) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();

      const item = await fullXItem(instance, POST);
      const beside = await fullXItem(instance, POST + 50n);
      const { database } = instance;
      const { db } = instance.core;

      assert.deepEqual([item.itemId, beside.itemId], [1, 3]);
      database.script(pictures(1) + pictures(3) + sameIds(item, beside));

      const counts = () =>
        Object.fromEntries(
          Object.keys(FULL).map((table) => [table, database.rowCount(table, "item_id = 1")]),
        );
      const untouched = itemRows(instance, beside.itemId);

      const shown = await shownBy(db, 1);

      assert.equal(
        database.count(
          "select count(*) as n from (select id from x_posts where item_id = 1 intersect select id from x_posts where item_id = 3 union all select * from (select id from thread_comments where item_id = 1 intersect select id from thread_comments where item_id = 3))",
        ),
        5,
      );

      assert.deepEqual(counts(), FULL);
      assert.deepEqual(
        new Set(shown.authors.map(({ key }) => key)),
        new Set(["items/1/b.png", "items/1/c.png", null]),
      );
      assert.ok((await commit(db, { change: change(db, item, shown) })) !== null);
      assert.deepEqual(counts(), { ...FULL, ...left });
      assert.deepEqual(itemRows(instance, beside.itemId), untouched);
      assert.equal(
        database.rowCount("highlights", `item_id = 1 and ${placed ?? "0"}`),
        placed === undefined ? 0 : 2,
      );

      if (what === "a reply") {
        assert.equal(
          database.rowCount("search_parts", "item_id = 1 and body = 'Another kept comment.'"),
          1,
        );
      }

      if (what === "the text of its Digest") {
        assert.deepEqual(
          database.rows(
            Generations,
            "select generation, kept from thread_comments where item_id = 1 union all select generation, 0 from threads where item_id = 1",
          ),
          Array.from({ length: 3 }, () => ({ generation: 9, kept: 0 })),
        );
      }
    } finally {
      await instance.close();
    }
  },
);
