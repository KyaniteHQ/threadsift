import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { until } from "./library-fixtures.ts";
import { AUTHOR_ID, ROOT_ID } from "./x-api-fixtures.ts";
import {
  ROOT_POST,
  followUps,
  idAfter,
  laterAnswers,
  repliesByOthers,
  withVideos,
  xConversation,
} from "./x-conversation-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { reportedGone } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { marked } from "./x-withdraw-item.ts";

const SPEND_OF_ONE_ITEM_MAX = 1_000_000;

const NOT_SAVED = "Author follow-up posts that X did not confirm were not saved.";

const withoutParts = (...gone: ReadonlyArray<number>) =>
  followUps(9).filter(({ id }) => !gone.some((part) => id === idAfter(part - 1)));

const textOfParts = (...parts: ReadonlyArray<number>) =>
  [ROOT_POST.text, ...parts.map((part) => `Part ${String(part)} of the thread.`), NOT_SAVED].join(
    "\n\n",
  );

const answeredAt = (offset: number, to: number, text = "One more remark.") => ({
  id: idAfter(offset),
  repliedTo: idAfter(to),
  repliedToUser: AUTHOR_ID,
  text,
});

const sideAnswer = { ...answeredAt(6000, 1000, "Thanks."), repliedToUser: "1000" };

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
      name: "60 newer answers by the author",
      parts: 3,
      others: 130,
      answers: 60,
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
      ...withVideos(laterAnswers(200, idAfter(12))),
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

  const [first, second, third, fourth] = [
    { id: idAfter(1), repliedTo: ROOT_ID, text: "Part 2." },
    { id: idAfter(2), repliedTo: idAfter(1), text: "Part 3." },
    { id: idAfter(6001), repliedTo: idAfter(2), text: "Part 4." },
    { id: idAfter(6002), repliedTo: idAfter(6001), text: "Part 5." },
  ] as const;

  it.each([
    { lost: "the newest page of the author", position: 1, parts: [first, second, third, fourth] },
    { lost: "only the replies of others", position: 3, parts: [first, second, third] },
  ])(
    "keeps what X still shows of 4 follow-ups when a retry finds $lost lost",
    async ({ position, parts }) => {
      const { id } = await x.saved([first, second, third, fourth]);
      const { database } = x.instance;
      const job = () =>
        database.count("select attempts * 10 + (state = 'done') as n from jobs order by id desc");

      x.shows([...parts, ...laterAnswers(45, first.id), ...repliesByOthers(20)]);
      database.exec(
        "create trigger refuse_save before update of fetched_at on items when new.fetched_at is not null begin select raise(abort, 'refused'); end",
      );
      await x.instance.send("POST", "/api/v1/items", { url: xAddressOf(ROOT_ID) });
      await until("the first attempt failed", job, (state) => state === 10);
      database.exec("drop trigger refuse_save");
      database.exec("update x_api_answers set answer = null where position = ?", position);
      x.asked.length = 0;
      database.exec("update jobs set next_attempt_at = 0 where state = 'queued'");
      await x.instance.tick();
      await x.instance.settledItem(id);

      assert.deepEqual(
        [joined(), (await x.instance.detail(id)).xNote, x.asked],
        [parts.length, "api-replies-unanswered", []],
      );
    },
  );

  it.each([
    { gone: [4], left: [2, 3, 5, 6, 7, 8, 9, 10] },
    { gone: [2, 5, 6, 9], left: [3, 4, 7, 8, 10] },
  ])("goes on after its deleted parts $gone and says so", async ({ gone, left }) => {
    const { postText, xNote } = await x.saved([...withoutParts(...gone), ...repliesByOthers(5)]);

    assert.deepEqual([postText, xNote], [textOfParts(...left), null]);
  });

  it.each([
    {
      what: "under a deleted answer to a reader",
      text: "@reader1000 And one more.",
      to: AUTHOR_ID,
    },
    { what: "under a deleted reply of a reader", text: "And one more.", to: "1000" },
  ])("does not take in a post of the author $what", async ({ text, to }) => {
    const answer = { id: idAfter(6001), repliedTo: idAfter(6000), repliedToUser: to, text };
    const { postText } = await x.saved([...followUps(2), answer]);

    assert.equal(
      postText,
      [ROOT_POST.text, "Part 2 of the thread.", "Part 3 of the thread."].join("\n\n"),
    );
  });

  it("leaves a post that the Digest keeps as a comment among the comments", async () => {
    const further = answeredAt(6001, 6000);

    x.shows([...followUps(2), ...repliesByOthers(3), further]);

    const { id } = await xClient(x.instance).saved({
      url: xAddressOf(ROOT_ID),
      digest: { ...DIGEST, keptComments: [further.id] },
    });

    await x.instance.settledItem(id);
    assert.deepEqual(
      [
        joined(),
        x.instance.database.rowCount("thread_comments", "id = ? and kept = 1", further.id),
      ],
      [2, 1],
    );
  });

  it.each([
    {
      what: "a comment stays out when the answer above it is deleted",
      before: [...followUps(2), ...repliesByOthers(3), sideAnswer, answeredAt(6001, 6000)],
      after: [...followUps(2), ...repliesByOthers(6), answeredAt(6001, 6000)],
      follow: [idAfter(1), idAfter(2)],
    },
    {
      what: "a saved part comes before a new post after a gap",
      before: [...followUps(2), answeredAt(7000, 2)],
      after: [...followUps(2), ...repliesByOthers(3), answeredAt(6001, 6000), answeredAt(7000, 2)],
      follow: [idAfter(1), idAfter(2), idAfter(7000)],
    },
    {
      what: "a saved part that starts with a name stays when the part above it is deleted",
      before: [...followUps(2), answeredAt(3, 2), answeredAt(4, 3, "@researcher has the data.")],
      after: [
        ...followUps(2),
        ...repliesByOthers(3),
        answeredAt(4, 3, "@researcher has the data."),
      ],
      follow: [idAfter(1), idAfter(2), idAfter(4)],
    },
    {
      what: "a saved part comes before a later answer to the part above the gap",
      before: [...followUps(5), answeredAt(6000, 1)],
      after: [...withoutParts(3, 7, 8, 9, 10), ...repliesByOthers(3), answeredAt(6000, 1)],
      follow: [idAfter(1), idAfter(3), idAfter(4), idAfter(5)],
    },
  ])("on a refresh, $what", async ({ before, after, follow }) => {
    await x.saved(before);

    const { xNote } = await x.saved(after);

    assert.deepEqual(
      [
        x.instance.database
          .rows(
            z.object({ id: z.string() }),
            "select id from x_posts where role = 'follow-up' order by position",
          )
          .map(({ id }) => id),
        xNote,
      ],
      [follow, null],
    );
  });

  it("goes on after the gap when the author also answered the part above it later", async () => {
    const { postText } = await x.saved([...withoutParts(3), answeredAt(6000, 1)]);

    assert.equal(postText, textOfParts(2, 4, 5, 6, 7, 8, 9, 10));
  });

  it("does not take a post that was not read for a deleted one", async () => {
    const { postText, xNote } = await x.saved(withVideos(followUps(400)));

    assert.deepEqual([postText, xNote], [ROOT_POST.text, "api-replies-over-limit"]);
  });

  it("reads the same after a refresh as after X reported a part gone, and keeps the Highlight", async () => {
    const { id, postText } = await x.saved(followUps(9));

    await marked(x.instance, id, postText ?? "", "Part 7");
    await reportedGone(x.instance, idAfter(3));

    const cut = await x.instance.detail(id);
    const again = await x.saved([...withoutParts(4), ...repliesByOthers(3)]);

    assert.deepEqual(
      [cut.postText, again.postText, again.xNote, attached()],
      [textOfParts(2, 3, 5, 6, 7, 8, 9, 10), cut.postText, null, 1],
    );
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

    const again = await x.saved([...followUps(1), ...withVideos(laterAnswers(300, ROOT_ID))]);

    assert.equal(beforeBatch, undefined);
    assert.deepEqual(
      [joined(), again.postText, again.xNote, x.asked.length],
      [1, postText, "api-replies-over-limit", 2],
    );
  });
});
