import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { AUTHOR_ID, ROOT_ID } from "./x-api-fixtures.ts";
import { followUps, idAfter, repliesByOthers, xConversation } from "./x-conversation-fixtures.ts";
import type { XPost } from "./x-conversation-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { marked } from "./x-withdraw-item.ts";

const WORDS = "The words that the owner marked.";

const LOW: XPost = {
  id: idAfter(900),
  authorId: "900",
  repliedTo: ROOT_ID,
  text: WORDS,
  likes: 0,
};

const LIKED = repliesByOthers(70).filter(({ likes }) => likes !== 0);

const byAuthor = (offset: number, to: number, text: string, repliedToUser = AUTHOR_ID): XPost => ({
  id: idAfter(offset),
  repliedTo: idAfter(to),
  repliedToUser,
  text,
});

const attachedTo = (id: string) => [{ comment_id: id, status: "attached" }];

describe("a comment that the owner marked, when an X post is read again through the X API", () => {
  let x: Awaited<ReturnType<typeof xConversation>>;
  let beforeBatch: ((sql: string) => void) | undefined;

  beforeEach(async () => {
    beforeBatch = undefined;
    x = await xConversation((sql) => beforeBatch?.(sql));
  });

  afterEach(async () => {
    await x.close();
  });

  const comments = (id: string) =>
    x.instance.database.rowCount("thread_comments", "id = ? and kind = 'comment'", id);

  const highlight = () =>
    x.instance.database.rows(
      z.object({ comment_id: z.string(), status: z.string() }),
      "select comment_id, status from highlights",
    );

  const savedAndMarked = async (shown: ReadonlyArray<XPost>, comment: XPost) => {
    const { id } = await x.saved(shown);

    await marked(x.instance, id, comment.text ?? "", comment.text ?? "", comment.id);

    return id;
  };

  it("stays with its Highlight when other replies are liked more, also after the next Digest", async () => {
    await savedAndMarked([LOW, ...repliesByOthers(5)], LOW);

    const { xNote } = await x.saved([LOW, ...LIKED]);

    assert.deepEqual([comments(LOW.id), highlight(), xNote], [1, attachedTo(LOW.id), null]);
    x.shows([LOW, ...LIKED]);

    const { id } = await xClient(x.instance).saved({ url: xAddressOf(ROOT_ID), digest: DIGEST });

    await x.instance.settledItem(id);
    assert.deepEqual([comments(LOW.id), highlight()], [1, attachedTo(LOW.id)]);
  });

  it("goes when X no longer returns it, and has its Highlight again when X does", async () => {
    await savedAndMarked([LOW, ...repliesByOthers(5)], LOW);
    await x.saved(LIKED);
    assert.deepEqual([comments(LOW.id), highlight()[0]?.status === "attached"], [0, false]);
    await x.saved([LOW, ...LIKED]);
    assert.deepEqual([comments(LOW.id), highlight()], [1, attachedTo(LOW.id)]);
  });

  it.each([
    { moment: "before its place is looked for", part: 'from "highlights"' },
    { moment: "before the thread is written", part: 'insert into "thread_comments"' },
  ])(
    "stays when it is marked after the choice, $moment, and nothing is asked again",
    async ({ part }) => {
      const { id } = await x.saved([LOW, ...repliesByOthers(5)]);

      x.asked.length = 0;
      beforeBatch = (sql) => {
        if (x.asked.length < 3 || !sql.includes(part)) return;

        beforeBatch = undefined;
        x.instance.database.exec(
          "insert into highlights (item_id, comment_id, exact, prefix, suffix, hint, created_at, status, start) values (?, ?, ?, '', '', 0, 1, 'attached', 0)",
          id,
          LOW.id,
          WORDS,
        );
      };
      await x.saved([LOW, ...LIKED]);

      assert.equal(beforeBatch, undefined);
      assert.deepEqual([comments(LOW.id), highlight(), x.asked.length], [1, attachedTo(LOW.id), 3]);
    },
  );

  it("stays a comment when the author's answer before it is deleted", async () => {
    const second = byAuthor(6000, 1, WORDS);

    await savedAndMarked([...followUps(2), second, ...repliesByOthers(3)], second);

    const { postText } = await x.saved([...followUps(1), second, ...repliesByOthers(9)]);

    assert.deepEqual([comments(second.id), highlight()], [1, attachedTo(second.id)]);
    assert.ok(postText?.includes(WORDS) === false);
  });

  it("is no part of the thread when it returns below a deleted answer", async () => {
    const answer = byAuthor(6000, 1000, "Thanks.", "1000");
    const further = byAuthor(6001, 6000, WORDS);

    await savedAndMarked([...followUps(1), ...repliesByOthers(3), answer, further], further);

    const { postText } = await x.saved([...followUps(1), ...repliesByOthers(9)]);

    assert.equal(comments(further.id), 0);

    const again = await x.saved([...followUps(1), ...repliesByOthers(9), further]);

    assert.deepEqual(
      [comments(further.id), highlight(), again.postText],
      [1, attachedTo(further.id), postText],
    );
  });

  it("stays without a Highlight when it is the author's and the answer above it is deleted", async () => {
    const answer = byAuthor(6000, 1000, "Thanks.", "1000");
    const further = byAuthor(6001, 6000, "One more remark.");

    await x.saved([...followUps(1), ...repliesByOthers(3), answer, further]);
    await x.saved([...followUps(1), ...repliesByOthers(9), further]);

    assert.deepEqual([comments(answer.id), comments(further.id)], [0, 1]);
  });
});
