import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { sql } from "drizzle-orm";

import { guardedBatch } from "../src/core/kernel/guards.ts";
import { readRewrite } from "../src/features/wiki/core/tag-rewrite.ts";
import { topicLinked, topicMoves } from "../src/features/wiki/core/topic-moves.ts";
import { openMigrated } from "./instance-database.ts";
import { Instance } from "./instance.ts";
import { dump, item } from "./pin-fixtures.ts";

describe("a Tag rewrite that read its Items before a Topic rewrite moved one of them", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    instance.database.script(`
      insert into tags (id, key, name) values (1, 'machine learning', 'machine learning'), (2, 'ml', 'ml');
      insert into topics (id, key, name) values (1, 'reading', 'Reading'), (2, 'old', 'Old');
      ${item(1, [2], 2)}`);
  });

  after(() => instance.close());

  it("keeps the Topic the Topic rewrite linked and still moves the Tag", async () => {
    const database = openMigrated(instance.databaseFile);

    try {
      const unit = await readRewrite(database.db, {
        from: { id: 2, key: "ml", name: "ml" },
        into: { id: 1, key: "machine learning", name: "machine learning" },
        after: 0,
      });

      const moves = await topicLinked(database.db, 2);

      await guardedBatch(database.db, sql`1`, topicMoves(database.db, 2, 1, moves));
      await guardedBatch(database.db, sql`1`, unit.writes);
    } finally {
      database.close();
    }

    assert.equal(
      dump(
        instance,
        "select items.topic_id, item_tags.tag_id from items join item_tags on item_tags.item_id = items.id where items.id = 1",
      ),
      JSON.stringify([{ topic_id: 1, tag_id: 1 }]),
    );
  });
});

describe("a Topic rewrite that read its Items before a publication linked one of them to another Topic", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    instance.database.script(`
      insert into topics (id, key, name) values (1, 'reading', 'Reading'), (2, 'old', 'Old'), (3, 'third', 'Third');
      ${item(1, [], 2)}
      ${item(2, [], 2)}`);
  });

  after(() => instance.close());

  it("leaves the link of that Item on the other Topic and moves the rest", async () => {
    const database = openMigrated(instance.databaseFile);

    try {
      const moves = await topicLinked(database.db, 2);

      instance.database.exec("update items set topic_id = 3 where id = 2");

      await guardedBatch(database.db, sql`1`, topicMoves(database.db, 2, 1, moves));
    } finally {
      database.close();
    }

    assert.equal(
      dump(instance, "select id, topic_id from items order by id"),
      JSON.stringify([
        { id: 1, topic_id: 1 },
        { id: 2, topic_id: 3 },
      ]),
    );
  });
});
