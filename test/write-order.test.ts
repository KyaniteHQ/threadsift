import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { publishFetched } from "../src/features/item/core/item-publish.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { pairsOf, seedPair } from "./related-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { namedItem, picturesOf, quoting } from "./x-picture-fixtures.ts";

const POST = "1900000000000000301";
const QUOTED = "1900000000000000302";
const PICTURE = "https://pbs.twimg.com/profile_images/someone/face_normal.png";

describe("writes of one batch that depend on the write before them", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("deletes the AI task of a Digest when X reports the post gone", async () => {
    const itemId = await namedItem(instance, POST, quoting(POST, QUOTED), true);

    instance.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, attempts, deadline, state, result, item_id) values ('digest', 'the post', 0, 'provider', 1, 1, 'done', 'its summary', ?)",
      itemId,
    );
    instance.database.exec(
      "update digests set task_id = (select max(id) from ai_tasks) where item_id = ?",
      itemId,
    );
    assert.equal(instance.database.rowCount("digests", "task_id is not null"), 1);
    await appliedUnderLease(instance, [{ id: POST, action: "delete" }], Date.now());
    assert.equal(instance.database.rowCount("digests", "item_id = ?", itemId), 0);
    assert.equal(instance.database.rowCount("ai_tasks", "item_id = ?", itemId), 0);
  });

  it("links an X author to the picture that the same fetch stores", async () => {
    const itemId = await namedItem(instance, QUOTED, quoting(QUOTED, POST));
    const outcome = await publishFetched(
      instance.core,
      { itemId },
      {
        concluded: {
          status: "ok",
          found: {
            title: null,
            author: "someone",
            community: null,
            content: {
              kind: "thread",
              thread: {
                source: "x",
                title: null,
                author: "someone",
                community: null,
                postedAt: null,
                postText: "The words.",
                nodes: [],
                reported: null,
                posts: [],
                xApiRead: false,
                authors: [{ handle: "someone", displayName: null, pictureSource: PICTURE }],
              },
            },
          },
        },
        columns: { postText: "The words.", postTextKey: null },
        images: [
          {
            kind: "image",
            role: "author-picture",
            sourceUrl: PICTURE,
            finalUrl: PICTURE,
            position: 0,
            alt: "",
            width: null,
            height: null,
            outcome: "failed",
            reason: "timeout",
            fileKey: null,
            contentType: null,
            size: null,
          },
        ],
        files: { written: [], superseded: [] },
        supplied: null,
      },
    );
    const [first, ...rest] = outcome.writes;

    assert.ok(first !== undefined);
    await instance.core.db.batch([first, ...rest]);
    assert.deepEqual((await picturesOf(instance, itemId)).rows, [["someone", null, "timeout"]]);
  });

  it("drops the Related Items that were picked from a Digest that a new one replaces", async () => {
    const source = await paste(instance, "source", { title: "Before" });
    const other = await paste(instance, "other", { title: "Other" });

    seedPair(instance, source, other, 0, "Picked from the old Digest.");
    seedPair(instance, other, source, 0, "Picked from the old Digest.");
    assert.equal(await paste(instance, "source", { title: "After" }), source);
    assert.deepEqual([...pairsOf(instance, source), ...pairsOf(instance, other)], []);
    assert.deepEqual(
      instance.database.rows(
        z.object({ title: z.string() }),
        "select title from digests where item_id = ?",
        source,
      ),
      [{ title: "After" }],
    );
  });
});
