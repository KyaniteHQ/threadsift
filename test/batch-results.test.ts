import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, it } from "vitest";

import { resultsOf } from "../src/core/kernel/batch-results.ts";
import { heldBatch } from "../src/core/library-hold/restore-hold.ts";
import { items } from "../src/core/schema/schema.ts";
import { Instance } from "./instance.ts";

describe("a batch answers for the statement it is asked about", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    instance.database.script(
      [1, 2, 3]
        .map(
          (id) =>
            `insert into items (id, source, kind, normalized_url, original_url, saved_at) values (${String(id)}, 'other', 'link', 'https://example.com/${String(id)}', 'https://example.com/${String(id)}', 1);`,
        )
        .join("\n"),
    );
  });

  afterAll(() => instance.close());

  const reading = (id: number) =>
    instance.core.db.select({ id: items.id }).from(items).where(eq(items.id, id));

  it("finds each result wherever its statement stands, with and without a guard", async () => {
    const [first, second, third] = [reading(1), reading(2), reading(3)];
    const writes = [third, first, second];

    for (const guard of [undefined, sql`1`]) {
      const results = await heldBatch(instance.core.db, writes, guard);
      assert.ok(results !== null);
      const resultOf = resultsOf(writes, results);

      assert.deepEqual(
        [first, second, third].map((read) => resultOf(read)),
        [[{ id: 1 }], [{ id: 2 }], [{ id: 3 }]],
      );
    }
  });

  it("refuses a statement of another batch and too few results", async () => {
    const writes = [reading(1), reading(2)];
    const results = await instance.core.db.batch([reading(1), reading(2)]);

    assert.throws(() => resultsOf(writes, results)(reading(2)), /not in the batch/u);
    assert.throws(() => resultsOf(writes, results.slice(1)), /2 statements gave only 1 results/u);
  });
});
