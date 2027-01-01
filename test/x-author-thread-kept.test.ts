import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { ROOT_ID } from "./x-api-fixtures.ts";
import {
  ROOT_POST,
  followUps,
  idAfter,
  laterAnswers,
  repliesByOthers,
  xConversation,
} from "./x-conversation-fixtures.ts";
import { marked } from "./x-withdraw-item.ts";

const SPEND_OF_ONE_ITEM_MAX = 1_000_000;

describe("the Author thread of an X post read through the X API", () => {
  let x: Awaited<ReturnType<typeof xConversation>>;
  let beforeBatch: ((sql: string) => void) | undefined;

  const joined = () => x.instance.database.rowCount("x_posts", "role = 'follow-up'");

  const attached = () => x.instance.database.rowCount("highlights", "status = 'attached'");

  beforeEach(async () => {
    beforeBatch = undefined;
    x = await xConversation((sql) => beforeBatch?.(sql));
  });

  afterEach(async () => {
    await x.close();
  });

  it.each([
    { name: "80 newer replies", parts: 12, others: 80, answers: 0, replyCount: 81 },
    {
      name: "60 newer replies of which X counts one",
      parts: 12,
      others: 60,
      answers: 0,
      replyCount: 1,
    },
    {
      name: "120 newer answers by the author",
      parts: 3,
      others: 130,
      answers: 120,
      replyCount: 131,
    },
  ])("is whole under $name, within the limit", async ({ parts, others, answers, replyCount }) => {
    await x.saved(
      [...followUps(parts), ...repliesByOthers(others), ...laterAnswers(answers, idAfter(1000))],
      { ...ROOT_POST, replyCount },
    );

    assert.equal(joined(), parts);
    assert.ok(
      x.instance.database.count("select micros as n from x_api_item_spend") <=
        SPEND_OF_ONE_ITEM_MAX,
    );
  });

  it("stays as saved, with its Highlight, when a later read ends before the author's first posts", async () => {
    const { id, postText } = await x.saved(followUps(12));

    await marked(x.instance, id, postText ?? "", "Part 7");

    const again = await x.saved([
      ...followUps(12),
      ...laterAnswers(200, idAfter(12)),
      ...followUps(20, 6000),
    ]);

    assert.deepEqual(
      [joined(), attached(), again.postText, again.xNote],
      [12, 1, postText, "api-replies-over-limit"],
    );
  });

  it("stays as saved when its text no longer fits beside a longer post", async () => {
    const part = { id: idAfter(1), repliedTo: ROOT_ID, text: "part ".repeat(12_000) };
    const before = await x.saved([part], { ...ROOT_POST, text: "word ".repeat(180_000) });
    const again = await x.saved([part, ...repliesByOthers(2)], {
      ...ROOT_POST,
      text: "word ".repeat(198_000),
    });

    assert.deepEqual(
      [joined(), again.postText, again.xNote],
      [1, before.postText, "x-fewer-replies"],
    );
  });

  it("loses a post that a whole read no longer finds", async () => {
    await x.saved(followUps(12));

    const again = await x.saved([...followUps(11), ...repliesByOthers(3)]);

    assert.deepEqual([joined(), again.xNote], [11, null]);
  });

  it("is not replaced when it lands while a cut read is being saved, and nothing is asked again", async () => {
    const { id, postText } = await x.saved([]);

    beforeBatch = (sql) => {
      if (!sql.includes('insert into "x_posts"')) return;

      beforeBatch = undefined;
      x.instance.database.exec(
        "insert into x_posts (item_id, id, role, position, author, posted_at, start, length) values (?, ?, 'follow-up', 1, 'reader_one', null, 0, 1)",
        id,
        idAfter(1),
      );
    };
    x.asked.length = 0;

    const again = await x.saved([...followUps(1), ...laterAnswers(300, ROOT_ID)]);

    assert.equal(beforeBatch, undefined);
    assert.deepEqual(
      [joined(), again.postText, again.xNote, x.asked.length],
      [1, postText, "api-replies-over-limit", 3],
    );
  });
});
