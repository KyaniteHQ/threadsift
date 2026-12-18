import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { openStorage } from "./proposal-storage-fixtures.ts";
import type { Storage } from "./proposal-storage-fixtures.ts";

describe("a Digest row holds its Key points as a JSON list", () => {
  let storage: Storage;

  before(async () => {
    storage = await openStorage();
    storage.database.exec(`
      insert into items (id, source, kind, normalized_url, original_url, saved_at) values (1, 'article', 'article', 'u1', 'u1', 1);
      insert into digests (item_id, title, summary, key_points, generation, created_at) values (1, 'T', 'S', '["K"]', 0, 0);
    `);
  });

  after(() => storage?.close());

  ["not json", '{"point":"K"}', '"K"'].forEach((cell) => {
    it(`refuses ${cell} on insert and on update`, () => {
      const insert = storage.database.prepare(
        "insert into digests (item_id, title, summary, key_points, generation, created_at) values (1, 'T', 'S', ?, 0, 0)",
      );
      const update = storage.database.prepare(
        "update digests set key_points = ? where item_id = 1",
      );

      assert.throws(() => insert.run(cell), /digests_key_points_check/u);
      assert.throws(() => update.run(cell), /digests_key_points_check/u);
    });
  });
});
