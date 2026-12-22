import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import {
  checksOf,
  membersText,
  pasteItems,
  promptsOf,
  proposeDisagreement,
  runWeek,
  sentOf,
  tasksOf,
} from "./disagreement-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveRecordingProvider } from "./sent-prompts.ts";
import type { PromptRecorder } from "./sent-prompts.ts";
import { topicId } from "./topic-accept-fixtures.ts";

describe("the Topics the weekly disagreement check reads", () => {
  let instance: Instance;
  let provider: PromptRecorder;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await pasteItems(instance, [
      ...Array.from({ length: 2 }, () => ({ topic: "Older" })),
      ...Array.from({ length: 3 }, () => ({ topic: "Newer" })),
      { topic: "Alone" },
      ...Array.from({ length: 2 }, () => ({ topic: "Checked" })),
      ...Array.from({ length: 2 }, () => ({ topic: "Half digested" })),
      ...Array.from({ length: 14 }, () => ({ topic: "Long" })),
    ]);
    instance.database.exec("delete from digests where item_id = 10");
    instance.database.exec("update digests set created_at = 5 where item_id in (1, 2)");
    instance.database.exec("update digests set created_at = 90 where item_id in (3, 4, 5)");
    instance.database.exec("update digests set created_at = 999 where item_id between 11 and 24");
    instance.database.exec(
      "insert into topic_checks (topic_id, members, checked_at) values (?, ?, 1)",
      topicId(instance, "Checked"),
      membersText(instance, [7, 8]),
    );
    proposeDisagreement(instance, [3, 4], "rejected");
    provider = await saveRecordingProvider(instance);
    await runWeek(instance);
  });

  after(async () => {
    try {
      await instance.close();
    } finally {
      await provider.stop();
    }
  });

  it("sends the touched Topics newest Digest first, at most 12 Items each newest saved first, and leaves out a Topic with one Item, a Topic whose membership is stored and a Topic with one Digest", () => {
    const [sent] = sentOf(provider);

    assert.deepEqual(
      sent?.topics.map(({ name, items }) => [name, items.map(({ id }) => id)]),
      [
        ["Long", [24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13]],
        ["Newer", [5, 4, 3]],
        ["Older", [2, 1]],
      ],
    );
  });

  it("lists the decided pairs of the sent Items and nothing but an Item id, a title and a Summary of each Item", () => {
    const [sent] = sentOf(provider);
    const [prompt = ""] = promptsOf(provider);

    assert.deepEqual(sent?.decided, [[3, 4]]);
    assert.deepEqual(Object.keys(z.record(z.string(), z.unknown()).parse(JSON.parse(prompt))), [
      "topics",
      "decided",
    ]);
    assert.equal(tasksOf(instance)[0]?.item_id, null);
    assert.ok(Buffer.byteLength(prompt) <= 14_000);
    assert.deepEqual(checksOf(instance), [
      { topic_id: topicId(instance, "Checked"), members: membersText(instance, [7, 8]) },
    ]);
  });
});
