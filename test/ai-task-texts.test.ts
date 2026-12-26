import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import {
  leftoverTextsCleared,
  sentRepliesCleared,
  sentTextCleared,
} from "../src/core/ai-tasks/ai-task-text.ts";
import { WEEKLY_TASK } from "../src/core/contract/proposal-contract.ts";
import { aiTasks, digests } from "../src/core/schema/schema.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const TextSchema = z.object({ inputs: z.string(), context: z.string().nullable() });

const ENDED = { state: "done", answeredAt: 1 } as const;

const GONE = "1000000000000000001";

const STAYS = "1000000000000000002";

const holding = (reply: string) => JSON.stringify({ comments: [{ id: reply }] });

describe("the texts that AI tasks were sent", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const task = async (given: Partial<typeof aiTasks.$inferInsert>) => {
    const [row] = await stored.db
      .insert(aiTasks)
      .values({
        kind: "digest",
        inputs: "text",
        inputRevision: 0,
        executor: "grok-bot",
        attempts: 1,
        deadline: 1,
        state: "running",
        ...given,
      })
      .returning({ id: aiTasks.id });

    assert.ok(row !== undefined);

    return row.id;
  };

  const texts = () =>
    databaseOf(stored.file).rows(TextSchema, "select inputs, context from ai_tasks order by id");

  const inputs = () => texts().map((row) => row.inputs);

  it("are cleared oldest first and no more than asked, but stay with the Grok Bot until it answered", async () => {
    await task({});
    await task(ENDED);
    await task({ answeredAt: 1 });
    await task({ executor: "http" });
    await task(ENDED);

    await leftoverTextsCleared(stored.db, 2);
    assert.deepEqual(inputs(), ["text", "", "", "text", "text"]);
    await leftoverTextsCleared(stored.db, 2);
    assert.deepEqual(inputs(), ["text", "", "", "", ""]);
  });

  it("are cleared from the context and the result of tasks that ended before, whose inputs are empty", async () => {
    const overview = JSON.stringify({ current: "Old overview.", items: [] });
    const cleared = JSON.stringify({ current: null, items: [] });
    const answer = '{"overview":"Of many Items."}';
    const old = [
      { kind: "topic_overview", context: overview, ...ENDED, result: answer },
      { kind: "topic_overview", context: overview, state: "failed" },
      { kind: "topic_overview", context: overview, state: "reported" },
      { kind: "topic_overview", context: overview, state: "running", result: answer },
      { kind: WEEKLY_TASK["items-disagree"], context: "[1]", ...ENDED, result: answer },
      { kind: WEEKLY_TASK["tag-merge"], context: "[1]", ...ENDED, result: answer },
      { kind: "related_pick", context: "[1]", ...ENDED, result: answer },
      { kind: "digest", context: "[1]", ...ENDED, result: answer },
    ] as const;

    for (const given of old) await task({ ...given, inputs: "" });

    await leftoverTextsCleared(stored.db, 20);

    const rows = await stored.db
      .select({ context: aiTasks.context, result: aiTasks.result })
      .from(aiTasks);

    assert.deepEqual(
      rows.map(({ context, result }) => [context, result]),
      [
        [cleared, null],
        [cleared, null],
        [overview, null],
        [overview, answer],
        [null, null],
        [null, answer],
        ["[1]", null],
        ["[1]", answer],
      ],
    );

    const left = await leftoverTextsCleared(stored.db, 20).returning({ id: aiTasks.id });

    assert.deepEqual(left, []);
  });

  it("lose the title and the Summary of a withdrawn Item, and stay whole for others and where they are no JSON", async () => {
    const id = await storedItem(stored.db);
    const beside = { id: id + 1, title: "Beside", summary: "Stays." };
    const untitled = JSON.stringify([{ id, reason: "No text of the Item." }]);
    const sent = JSON.stringify({ items: [{ id, title: "Gone", summary: "Gone." }, beside] });

    await task({ inputs: sent, context: sent });
    await task({ inputs: "No JSON {", context: "No JSON {" });
    await task({ inputs: JSON.stringify([beside]) });
    await task({ inputs: untitled });
    await stored.db.batch(sentTextCleared(stored.db, id));

    const cleared = JSON.stringify({ items: [{ id }, beside] });

    assert.deepEqual(texts(), [
      { inputs: cleared, context: cleared },
      { inputs: "No JSON {", context: "No JSON {" },
      { inputs: JSON.stringify([beside]), context: null },
      { inputs: untitled, context: null },
    ]);
  });

  it("are dropped with a withdrawn reply, unless the Grok Bot still needs one that never held it", async () => {
    const id = await storedItem(stored.db);
    const other = await storedItem(stored.db);

    const unlinked = await task({ ...ENDED, inputs: holding(STAYS) });
    await task({ itemId: id, inputs: holding(GONE) });
    await task({ itemId: id, inputs: holding(STAYS) });
    await task({ itemId: id, inputs: holding(STAYS), inputRevision: 7 });
    await task({ itemId: id, inputs: holding(GONE), kind: "related_pick" });
    await task({ itemId: other, inputs: holding(GONE) });
    await stored.db.insert(digests).values({
      itemId: id,
      title: "Its Digest",
      summary: "Short.",
      keyPoints: [],
      generation: 0,
      createdAt: 1,
      taskId: unlinked,
    });
    await stored.db.update(aiTasks).set({ result: "words" }).where(eq(aiTasks.state, "done"));
    await task({ ...ENDED, itemId: id, inputs: "", result: "words of an older answer" });
    await task({ ...ENDED, itemId: other, inputs: "", result: "words" });
    await sentRepliesCleared(stored.db, id, [GONE]);

    const results = await stored.db.select({ result: aiTasks.result }).from(aiTasks);

    assert.deepEqual(
      results.map(({ result }) => result),
      ["words", null, null, null, null, null, null, "words"],
    );

    await stored.db.update(digests).set({ taskId: null });
    await stored.db.update(aiTasks).set({ result: "again" }).where(eq(aiTasks.state, "done"));
    await sentRepliesCleared(stored.db, id, [GONE]);
    assert.deepEqual(
      databaseOf(stored.file).rows(
        z.object({ item: z.number().nullable() }),
        "select item_id as item from ai_tasks where result is not null order by id",
      ),
      [{ item: null }, { item: other }],
    );
    assert.deepEqual(inputs(), ["", "", holding(STAYS), "", holding(GONE), holding(GONE), "", ""]);
  });
});
