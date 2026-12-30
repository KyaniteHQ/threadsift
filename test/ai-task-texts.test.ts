import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { sentRepliesCleared } from "../src/core/ai-tasks/ai-task-text.ts";
import { aiTasks } from "../src/core/schema/schema.ts";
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
        deadline: 1,
        state: "running",
        purpose: "work",
        ...given,
      })
      .returning({ id: aiTasks.id });

    assert.ok(row !== undefined);

    return row.id;
  };

  const texts = () =>
    databaseOf(stored.file).rows(TextSchema, "select inputs, context from ai_tasks order by id");

  const inputs = () => texts().map((row) => row.inputs);

  it("are dropped with a withdrawn reply, unless the Grok Bot still needs one that never held it", async () => {
    const id = await storedItem(stored.db);
    const other = await storedItem(stored.db);

    await task({ itemId: id, inputs: holding(GONE) });
    await task({ itemId: id, inputs: holding(STAYS) });
    await task({ itemId: id, inputs: holding(STAYS), inputRevision: 7 });
    await task({ itemId: id, inputs: holding(GONE), kind: "related_pick" });
    await task({ itemId: other, inputs: holding(GONE) });
    await task({ ...ENDED, itemId: id, inputs: "", result: "words" });
    await task({ ...ENDED, itemId: other, inputs: "", result: "words" });
    await sentRepliesCleared(stored.db, id, [GONE]);

    const results = await stored.db.select({ result: aiTasks.result }).from(aiTasks);

    assert.deepEqual(
      results.map(({ result }) => result),
      [null, null, null, null, null, null, "words"],
    );
    assert.deepEqual(inputs(), ["", holding(STAYS), "", holding(GONE), holding(GONE), "", ""]);
  });
});
