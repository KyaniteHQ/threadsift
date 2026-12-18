import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { Instance } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { lines } from "./log-fixtures.ts";
import { topicId } from "./topic-accept-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const TARGET = "Machine Learning";

const linkedTopic = (instance: Instance, itemId: number): string | undefined =>
  instance.database.rows(
    z.object({ name: z.string() }),
    "select topics.name as name from items join topics on topics.id = items.topic_id where items.id = ?",
    itemId,
  )[0]?.name;

const seedPin = (instance: Instance): number => {
  const target = topicId(instance, TARGET);
  instance.database.exec(
    "insert into pins (kind, from_key, from_name, into_topic_id, created_at) values ('topic-merge', 'ml', 'ML', ?, 1)",
    target,
  );

  return target;
};

describe("a Topic Pin steers every path that turns a Digest's names into links", () => {
  let instance: Instance;
  let target: number;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    await paste(instance, "target", { title: "Target", topic: TARGET, tags: ["ai"] });
    target = seedPin(instance);
  });

  after(() => instance.close());

  it("links a caller-sent Digest that names the merged-away Topic in another spelling to the target and logs it", async () => {
    const id = await paste(instance, "caller", { title: "Caller", topic: "ML", tags: ["ai"] });

    assert.equal(linkedTopic(instance, id), TARGET);
    assert.equal(instance.database.count("select count(*) as n from topics where key = 'ml'"), 0);
    assert.equal(instance.database.count("select count(*) as n from topics"), 1);
    assert.ok((await lines(instance)).includes(`ingest | Caller | topic: ${TARGET} | tags: ai`));
    assert.equal(
      instance.database.count(
        "select count(*) as n from log_entries where topic_id = ? and action = 'ingest' and item_id = ?",
        target,
        id,
      ),
      1,
    );
  });

  it("links the Digest that items.pending_digest holds to the target", async () => {
    const id = await paste(instance, "pending", { title: "Pending", noDigest: true });

    instance.database.exec(
      "update items set pending_digest = ? where id = ?",
      JSON.stringify({
        title: "Pending",
        topic: "ml",
        tags: [],
        summary: "S",
        keyPoints: ["K"],
      }),
      id,
    );
    instance.database.exec(
      "insert into jobs (kind, item_id, state, attempts, stale_requeues, next_attempt_at) select 'digest', id, 'queued', 0, 0, 0 from items where id = ?",
      id,
    );
    await nextSweep(instance);
    await until(
      `Item ${String(id)} has a Digest`,
      () => instance.database.rowCount("digests", "item_id = ?", id),
      (rows) => rows === 1,
    );

    assert.equal(linkedTopic(instance, id), TARGET);
    assert.equal(instance.database.count("select count(*) as n from topics where key = 'ml'"), 0);
  });
});
