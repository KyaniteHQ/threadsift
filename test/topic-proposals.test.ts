import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { seedDeclined } from "./proposal-seed.ts";
import { saveRecordingProvider, sentAs } from "./sent-prompts.ts";
import type { PromptRecorder } from "./sent-prompts.ts";
import { proposeTopics, topicId } from "./topic-accept-fixtures.ts";

describe("the Topic job's input", () => {
  let instance: Instance;
  let provider: PromptRecorder;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await paste(instance, "a", { title: "A", topic: "Machine learning" });
    await paste(instance, "b", { title: "B", topic: "machine-learning" });
    await paste(instance, "c", { title: "C", topic: "ML" });
    await paste(instance, "d", { title: "D", topic: "Games" });
    await paste(instance, "e", { title: "E", topic: "Puzzle" });
    await paste(instance, "f", { title: "F", topic: "Puzzle" });
    await paste(instance, "g", { title: "G", topic: "Puzzles" });
    await paste(instance, "h", { title: "H", topic: "Puzzles" });
    provider = await saveRecordingProvider(instance);
  });

  after(async () => {
    try {
      await instance.close();
    } finally {
      await provider.stop();
    }
  });

  it("sends the undecided pairs, most used first, leaves out a Topic with no Item and both decided pairs, and names no Item on its task", async () => {
    instance.database.exec("insert into topics (key, name) values ('game', 'Game')");

    proposeTopics(instance, ["ML", "Machine learning"], "rejected", "The same subject.");
    seedDeclined(instance, "topic-merge", [
      topicId(instance, "machine-learning"),
      topicId(instance, "Machine learning"),
    ]);
    await instance.tick();

    const { pairs } = await sentAs(
      provider,
      z.object({
        pairs: z.array(
          z.tuple([
            z.object({ id: z.number(), items: z.number(), tags: z.array(z.string()) }),
            z.object({ id: z.number(), items: z.number(), tags: z.array(z.string()) }),
          ]),
        ),
      }),
    );
    const tasks = instance.database.rows(
      z.object({ item_id: z.number().nullable() }),
      "select item_id from ai_tasks where kind = 'topic_proposals'",
    );

    assert.deepEqual(tasks, [{ item_id: null }]);
    assert.deepEqual(
      pairs.map((pair) => pair.map(({ id }) => id)),
      [
        [topicId(instance, "Puzzle"), topicId(instance, "Puzzles")],
        [topicId(instance, "machine-learning"), topicId(instance, "ML")],
      ],
    );
    assert.deepEqual(
      pairs.map((pair) => pair.map(({ items }) => items)),
      [
        [2, 2],
        [1, 1],
      ],
    );
  });
});
