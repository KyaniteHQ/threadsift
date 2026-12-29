import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";

import { itemPlanner } from "../src/features/item-note/core/plan-source.ts";
import { Instance } from "./instance.ts";

const SAVED = Array.from({ length: 30 }, (_, at) => at + 1);
const DELETED = 31;

describe("the planner finds every saved Item, so an Export leaves none out", () => {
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

  const planner = () =>
    itemPlanner(
      instance.core,
      [...SAVED, DELETED].map((id) => ({ id, bytes: id % 3 === 0 ? 2_000_000 : 1000 })),
    );

  const isFound = async (planOf: ReturnType<typeof planner>, id: number) =>
    (await planOf(id)) !== null;

  it("reads an Item anew when asked for it a second time", async () => {
    const planOf = planner();
    const [id = 0] = SAVED;
    const titleNow = async () => {
      const read = await planOf(id);

      return read?.kind === "planned" ? read.plan.note.title : undefined;
    };
    const before = await titleNow();

    instance.database.exec("update items set title = 'Later' where id = ?", id);

    assert.deepEqual([before, await titleNow()], [null, "Later"]);
  });

  it("asked at once for Items larger than one read, small ones and a deleted one", async () => {
    const planOf = planner();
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
