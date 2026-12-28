import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { answerOf, botInstance, pickedFor, picksFor, relatedLibrary } from "./bot-task-fixtures.ts";
import type { BotLibrary } from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { applied, sentRelatedTask, step } from "./bot-task-lifecycle.ts";
import { jobRow, taskRow } from "./bot-task-rows.ts";
import type { Instance } from "./instance.ts";

describe("a Related pick that the Grok Bot answered", () => {
  let instance: Instance;
  let library: BotLibrary;

  beforeAll(async () => {
    instance = await botInstance();
    library = await relatedLibrary(instance);
  });

  afterAll(() => instance.close());

  const answeredPick = async () => {
    const task = await sentRelatedTask(instance, library.source);
    const response = await answered(instance, task, answerOf(picksFor(library.candidates[0])));

    assert.equal(response.status, 204, response.text);

    return task;
  };

  it("is not applied when its source got another Tag after it was sent, and is applied when its Items stayed as they were sent", async () => {
    const retagged = await answeredPick();

    instance.database.script(`
      insert into tags (id, key, name) values (900, 'decoder', 'decoder');
      insert into item_tags (item_id, tag_id) values (${String(library.source)}, 900);`);
    await applied(instance, retagged.job, await step(instance, retagged.job));

    assert.deepEqual(pickedFor(instance, library), []);
    assert.deepEqual(
      [taskRow(instance, retagged.id).state, taskRow(instance, retagged.id).refusal],
      ["failed", "stale"],
    );

    const unchanged = await answeredPick();

    await applied(instance, unchanged.job, await step(instance, unchanged.job));

    assert.deepEqual(pickedFor(instance, library), [library.candidates[0]]);
    assert.equal(taskRow(instance, unchanged.id).state, "done");
    assert.equal(jobRow(instance, unchanged.job.id).state, "done");
  });
});
