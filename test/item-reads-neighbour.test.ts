import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { RESTORE_ANCHOR_BYTES } from "../src/core/contract/restore-contract.ts";
import { restoredHighlightsAnchored } from "../src/features/item/core/highlight-restored.ts";
import { shelfItemsRead } from "../src/features/item/core/shelf-item.ts";
import { shownComments, shownPostText } from "../src/features/item/core/shown-text.ts";
import {
  passageWithdrawalRead,
  repliesStored,
  replyWithdrawalRead,
} from "../src/features/item/core/withdrawal-read.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { fullXItem, sameIds } from "./x-withdraw-item.ts";
import type { FullXItem } from "./x-withdraw-item.ts";

const POST = 1_000_000_000_000_070_000n;
const NOBODY = 999;
const TEXT_KEY = "items/1/post-1-1.md";
const PICTURE = "items/1/a.png";
const FILED = "The filed words.";
const LARGE = "x".repeat(RESTORE_ANCHOR_BYTES + 1);
const BESIDE = `
  update thread_comments set body = 'Beside.' where item_id = 3;
  insert into threads (item_id, source, generation) values (1, 'x', -1);
  insert into thread_comments (item_id, source, generation, position, id, depth, kind, author, body, eligible)
    select item_id, source, -1, position, id, depth, kind, author, 'Older.', eligible from thread_comments where item_id = 1;
  insert into media (id, item_id, kind, role, source_url, position, outcome, file_key, content_type, size)
    select id * 100, id, 'image', 'author-picture', 'https://pbs.twimg.com/a', 0, 'stored', 'items/' || id || '/a.png', 'image/png', 1 from items where id in (1, 3);
  insert into x_authors (item_id, handle, picture_media_id) select id, 'bob', id * 100 from items where id in (1, 3);
  delete from digest_x_posts;
  insert into digest_x_posts (item_id, id) select id, 'post-of-' || id from items where id in (1, 3);
  insert into restores (id, state, phase, restored, bytes, parts, part_bytes, created_at, updated_at, finished_at) values (1, 'done', 'finish', '{}', 1, 1, 1, 1, 1, 1);
  insert into item_file_objects (id, restore_id, key, published, absent) select printf('%032d', id), 1, 'items/' || id || '/a.png', 1, 0 from items where id in (1, 3);
`;

const byId = (rows: Awaited<ReturnType<typeof shownComments>>) =>
  new Map(rows.map(({ id, body }) => [id, body]));

describe("a read of one Item beside another with the same posts and replies", () => {
  let instance: Instance;
  let item: FullXItem;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    item = await fullXItem(instance, POST);

    const beside = await fullXItem(instance, POST + 50n);

    assert.deepEqual([item.itemId, beside.itemId], [1, 3]);
    instance.database.script(sameIds(item, beside) + BESIDE);
  });

  afterAll(() => instance.close());

  it("gives the newest text of the asked replies", async () => {
    const { db } = instance.core;
    const { kept, plain } = item;
    assert.deepEqual(
      byId(await shownComments(db, 1, [kept, plain])),
      new Map([
        [kept, "The kept words of bob."],
        [plain, "The plain words of dave."],
      ]),
    );
    assert.equal((await shownComments(db, 1, [kept, plain])).length, 2);
    assert.deepEqual(await shownComments(db, NOBODY, [kept]), []);
  });

  it("reads all that a withdrawal of replies or passages depends on, of that Item alone", async () => {
    const { db } = instance.core;
    const { id, quoted, followUp, kept, plain } = item;
    const [replies, passages] = [
      await replyWithdrawalRead(db, 1),
      await passageWithdrawalRead(db, 1),
    ];
    const marks = [kept, plain];

    for (const read of [replies, passages]) {
      assert.equal(read.restoring, false);
      assert.deepEqual(
        read.copies.map(({ key }) => key),
        [PICTURE],
      );
      assert.equal(read.item?.normalizedUrl, `https://x.com/i/status/${id}`);
      assert.deepEqual(
        read.comments.held.map(({ itemId, commentId }) => [itemId, commentId]),
        marks.map((commentId) => [1, commentId]),
      );
      assert.deepEqual(
        new Set(read.comments.staying.map(({ body }) => body)),
        new Set(["The kept words of bob.", "The plain words of dave."]),
      );
    }

    const { posts, held, shown } = passages.stored;

    assert.deepEqual(new Set(posts.map((post) => post.id)), new Set([id, quoted, followUp]));
    assert.ok(posts.every(({ itemId }) => itemId === 1));
    assert.deepEqual(
      held.map(({ itemId, commentId }) => [itemId, commentId]),
      [1, 2, 3].map(() => [1, null]),
    );
    assert.deepEqual(passages.stored.files, [{ id: 100, key: PICTURE }]);
    assert.deepEqual(passages.digested, [{ id: "post-of-1", older: false }]);
    assert.deepEqual(shown.authors, [{ handle: "bob", pictureMediaId: 100, key: PICTURE }]);
    assert.deepEqual(shown, replies.shown);
    assert.equal(shown.posts.length, 3);
    assert.equal(shown.replies.length, 4);
    assert.equal(shown.replies.filter(({ latest }) => latest === 1).length, 2);
    assert.deepEqual(await repliesStored(db, 1, [kept]), 1);
    assert.deepEqual(await repliesStored(db, NOBODY, [kept]), 0);
  });

  it("says that a Restore holds the library", async () => {
    const { db } = instance.core;

    instance.database.exec("update restores set state = 'running', finished_at = null");

    try {
      assert.equal((await replyWithdrawalRead(db, 1)).restoring, true);
      assert.equal((await passageWithdrawalRead(db, 1)).restoring, true);
    } finally {
      instance.database.exec("update restores set state = 'done', finished_at = 1");
    }
  });

  it("reads the Shelf row of each asked Item and of no other", async () => {
    const { db } = instance.core;
    const { rows, itemsOf } = shelfItemsRead(db, sql`(select 3)`);

    assert.deepEqual(
      itemsOf(await rows).map(({ id }) => id),
      [3],
    );
  });

  it("gives the text of the post up to the limit, whether it is in the row or in a file", async () => {
    const { db, files } = instance.core;
    const ports = { db, files };
    const { postText } = await instance.detail(1);

    assert.ok(postText !== null);
    assert.deepEqual(await shownPostText(ports, 1, 1024), { kind: "text", text: postText });
    assert.deepEqual(await shownPostText(ports, 1, 8), { kind: "withheld" });
    assert.deepEqual(await shownPostText(ports, NOBODY, 1024), { kind: "no-item" });

    instance.database.exec(
      "update items set post_text = null, post_text_key = ? where id = 1",
      TEXT_KEY,
    );
    assert.deepEqual(await shownPostText(ports, 1, 1024), { kind: "withheld" });
    await files.put(TEXT_KEY, new TextEncoder().encode(FILED));
    assert.deepEqual(await shownPostText(ports, 1, 1024), { kind: "text", text: FILED });
    assert.deepEqual(await shownPostText(ports, 1, 8), { kind: "withheld" });
    instance.database.exec(
      "update items set post_text = ?, post_text_key = null where id = 1",
      postText,
    );
  });

  it("counts the Highlights of a post whose text is too large for a Restore to read", async () => {
    const { db, files } = instance.core;
    const anchored = () => restoredHighlightsAnchored({ db, files }, 1, LARGE.length - 1);
    const ofPost = () =>
      instance.database.rows(
        z.object({ id: z.number(), status: z.string(), start: z.number().nullable() }),
        "select id, status, start from highlights where item_id = 1 and comment_id is null",
      );
    const before = ofPost();

    instance.database.exec("update items set post_text = 'Short.' where id = 1");

    const short = await anchored();

    instance.database.exec("update items set post_text = ? where id = 1", LARGE);

    const large = await anchored();

    assert.deepEqual([short.kept, large.kept], [0, before.length]);
    assert.equal(short.bytes - large.bytes, "Short.".length);

    for (const write of large.writes) await db.batch([write]);
    assert.deepEqual(ofPost(), before);
    for (const write of short.writes) await db.batch([write]);
    assert.notDeepEqual(ofPost(), before);
  });

  it("loses the Highlights of a reply whose words changed, and keeps those of a reply too large to read", async () => {
    const { db, files } = instance.core;
    const { kept, plain } = item;
    const statuses = () =>
      instance.database.rows(
        z.object({ item_id: z.number(), status: z.string() }),
        "select item_id, status from highlights where comment_id is not null order by item_id, id",
      );
    const anchored = async () => {
      const { writes, kept: heldBack } = await restoredHighlightsAnchored(
        { db, files },
        1,
        LARGE.length - 1,
      );

      for (const write of writes) await db.batch([write]);

      return heldBack;
    };
    const before = statuses();
    const body = "update thread_comments set body = ? where item_id = 1 and id = ?";

    instance.database.exec("update items set post_text = ? where id = 1", LARGE);
    instance.database.exec(body, LARGE, kept);
    assert.equal(await anchored(), 2 + 3);
    assert.deepEqual(statuses(), before);

    instance.database.exec(body, "Other.", kept);
    instance.database.exec(body, "Other.", plain);
    await anchored();
    assert.deepEqual(
      statuses(),
      before.map(({ item_id, status }) => ({ item_id, status: item_id === 1 ? "gone" : status })),
    );
  });

  it("gives no text of a reply once nothing shows it", async () => {
    const { db } = instance.core;
    const { plain } = item;

    instance.database.exec(
      "update highlights set status = 'gone', start = null where item_id = 1 and comment_id = ?",
      plain,
    );
    assert.deepEqual(byId(await shownComments(db, 1, [plain])), new Map([[plain, null]]));
  });
});
