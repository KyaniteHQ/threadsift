import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import {
  leftoverTextsCleared,
  sentRepliesCleared,
  sentTextCleared,
} from "../src/core/ai-tasks/ai-task-text.ts";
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
    await sentRepliesCleared(stored.db, id, [GONE]);

    assert.deepEqual(inputs(), ["", "", holding(STAYS), "", holding(GONE), holding(GONE)]);
  });
});
