import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { botInstance } from "./bot-task-fixtures.ts";
import { contentOf } from "./x-intake-bodies.ts";
import { intakeTo, waitingIntake } from "./x-intake-fixtures.ts";
import { refusalsIn } from "./x-intake-rows.ts";

const SECRET_KEY_NAME = "tst_secret_key_name";

const SECRET_VALUE = "an answer text that must not be logged";

const OTHER_POST = "987654321987654321";

const SECRET_NESTED = "tst_secret_nested_key";

function warned(
  calls: ReadonlyArray<Readonly<{ arguments: ReadonlyArray<unknown> }>>,
): ReadonlyArray<string> {
  return calls.map(({ arguments: args }) => String(args[0]));
}

describe("refusing an X link answer records its reason and wakes the job after two refusals", () => {
  let instance: Awaited<ReturnType<typeof botInstance>>;

  beforeEach(async () => {
    instance = await botInstance();
  });

  afterEach(() => instance.close());

  it("logs each refusal with the task, the Item, the count and issue codes, and no text the bot chose", async (t) => {
    const logged = t.mock.method(console, "warn");
    const task = await waitingIntake(instance);
    const keyed = await waitingIntake(instance);
    const nested = await waitingIntake(instance);

    await intakeTo(instance, task, { content: SECRET_VALUE });
    await intakeTo(instance, task, { content: SECRET_VALUE });
    await intakeTo(instance, keyed, { content: SECRET_VALUE, [SECRET_KEY_NAME]: 1 });

    await intakeTo(instance, nested, {
      content: JSON.stringify({
        post: {
          id: nested.statusId,
          author: "a",
          text: "t",
          postedAt: null,
          replies: null,
          [SECRET_NESTED]: SECRET_VALUE,
        },
        replies: [],
      }),
    });

    const other = await waitingIntake(instance);

    await intakeTo(instance, other, { content: contentOf(OTHER_POST) });

    const lines = warned(logged.mock.calls);

    logged.mock.restore();

    const refusals = refusalsIn(lines);

    assert.deepEqual(
      refusals
        .slice(0, 2)
        .map(({ event, taskId, itemId, refusals: count, issues }) => [
          event,
          taskId,
          itemId,
          count,
          issues,
        ]),
      [
        ["grok-bot-answer-refused", task.id, task.itemId, 1, "not-json"],
        ["grok-bot-answer-refused", task.id, task.itemId, 2, "not-json"],
      ],
    );
    assert.match(refusals[2]?.issues ?? "", /unrecognized_keys@/u);
    assert.match(refusals[3]?.issues ?? "", /unrecognized_keys@post/u);

    assert.match(refusals[4]?.issues ?? "", /^thread-rule the post id # is not the status id/u);

    const secrets = [SECRET_KEY_NAME, SECRET_VALUE, SECRET_NESTED, OTHER_POST, task.token];

    assert.ok(lines.every((line) => secrets.every((secret) => !line.includes(secret))));
  });
});
