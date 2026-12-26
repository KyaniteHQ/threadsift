import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";

import { itemPlanner, sizedItemPlanner } from "../src/features/item-note/core/plan-source.ts";
import { Instance } from "./instance.ts";

const SAVED = Array.from({ length: 30 }, (_, at) => at + 1);
const DELETED = 31;

describe("the planner finds every saved Item, so an Export or the Vault leaves none out", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    instance.database.script(
      SAVED.map(
        (id) =>
          `insert into items (id, source, kind, normalized_url, original_url, saved_at) values (${String(id)}, 'other', 'link', 'https://example.com/${String(id)}', 'https://example.com/${String(id)}', 1);`,
      ).join("\n"),
    );
  });

  afterAll(() => instance.close());

  const planner = () => itemPlanner(instance.core, [...SAVED, DELETED]);

  const isFound = async (planOf: ReturnType<typeof planner>, id: number) =>
    (await planOf(id)) !== null;

  it("asked backwards, and again for the same Item", async () => {
    const planOf = planner();
    const missing: Array<number> = [];

    for (const id of [...SAVED.toReversed(), ...SAVED]) {
      if (!(await isFound(planOf, id))) missing.push(id);
    }

    assert.deepEqual(missing, []);
    assert.equal(await isFound(planOf, DELETED), false);
  });

  it("reads an Item anew when asked for it a second time", async () => {
    const planOf = planner();
    const [id = 0] = SAVED;
    const before = await planOf(id);

    instance.database.script(
      `insert into topics (id, key, name) values (1, 'later', 'Later'); update items set topic_id = 1 where id = ${String(id)};`,
    );

    assert.deepEqual([before?.links.topicId, (await planOf(id))?.links.topicId], [null, 1]);
  });

  it("asked for all at once", async () => {
    const planOf = planner();
    const found = await Promise.all(SAVED.map((id) => isFound(planOf, id)));

    assert.deepEqual(
      SAVED.filter((_, at) => found[at] !== true),
      [],
    );
  });

  it("given sizes, asked for Items larger than one read, small ones and a deleted one", async () => {
    const planOf = sizedItemPlanner(
      instance.core,
      [...SAVED, DELETED].map((id) => ({ id, bytes: id % 3 === 0 ? 2_000_000 : 1000 })),
    );
    const found = await Promise.all([...SAVED, DELETED].map((id) => isFound(planOf, id)));

    assert.deepEqual(found, [...SAVED.map(() => true), false]);
  });

  it("reads a group again for its next Item after one failed read", async () => {
    const planOf = planner();
    const [first = 0, second = 0] = SAVED;

    vi.spyOn(instance.core.db, "batch").mockRejectedValueOnce(new Error("The database stopped"));
    await assert.rejects(planOf(first), /The database stopped/u);
    assert.equal(await isFound(planOf, second), true);
    assert.equal(await isFound(planOf, first), true);
  });
});
