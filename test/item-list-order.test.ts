import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";

import { ItemReadResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { items } from "../src/core/schema/schema.ts";
import { Instance } from "./instance.ts";
import { inOrder, pasteInOrder } from "./library-fixtures.ts";
import { storedItem } from "./reading-fixtures.ts";
import { filled, older, onOneDay, swap } from "./shelf-fixtures.ts";

describe("the Items the library shows", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  beforeEach(() => instance.core.db.delete(items));

  const page = (query: Readonly<Record<string, string>>) =>
    instance.read(
      "GET",
      `/api/items?${new URLSearchParams(query).toString()}`,
      ItemReadResponseSchema,
    );

  it("hold every word of a search, and a word found in two places of an Item counts once", async () => {
    const [, both] = await pasteInOrder(instance, [
      ["twice", { title: "Quokka", summary: "A quokka again.", topic: "Quokka" }],
      ["both", { title: "Quokka", summary: "A wombat too.", topic: "Animals" }],
    ]);

    const found = await page({ q: "quokka wombat" });

    assert.deepEqual(
      found.items.map(({ id }) => id),
      [both],
    );
  });

  it("come newest posted first, then those without a posted date, each on one page only", async () => {
    const { db } = instance.core;
    const dated: Array<number> = [];
    const undated: Array<number> = [];

    await inOrder([2, 3, 1], async (postedAt) => {
      dated.push(await storedItem(db, { postedAt }));
    });
    await inOrder(Array.from({ length: PAGE_SIZE + 10 }), async () => {
      undated.push(await storedItem(db));
    });

    const [second, newest, oldest] = dated;
    const first = await page({ sort: "posted-newest" });

    assert.ok(first.next !== null && first.next !== undefined);

    const rest = await page({ sort: "posted-newest", cursor: first.next });

    assert.deepEqual(
      [...first.items, ...rest.items].map(({ id }) => id),
      [newest, second, oldest, ...undated.toReversed()],
    );
    assert.deepEqual(
      [first.counts?.total, rest.counts, rest.next],
      [PAGE_SIZE + 13, undefined, null],
    );
  });

  it("go on with those without a posted date on the page where the posted dates end", async () => {
    const { db } = instance.core;
    const saved: Array<number> = [];

    await inOrder(Array.from({ length: 4 }), async () => {
      saved.unshift(await storedItem(db));
    });
    await inOrder(
      Array.from({ length: PAGE_SIZE + 2 }, (_, at) => at + 1),
      async (postedAt) => {
        saved.unshift(await storedItem(db, { postedAt }));
      },
    );

    const first = await page({ sort: "posted-newest" });

    assert.ok(first.next !== null && first.next !== undefined);

    const rest = await page({ sort: "posted-newest", cursor: first.next });

    assert.deepEqual(
      [...first.items, ...rest.items].map(({ id }) => id),
      saved,
    );
  });

  it("are not continued in another order than the one of the first page", async () => {
    const { db } = instance.core;

    await inOrder(Array.from({ length: PAGE_SIZE + 1 }), async () => {
      await storedItem(db);
    });

    const { next } = await page({ sort: "saved-oldest" });

    assert.ok(next !== null && next !== undefined);

    const asked = async (sort: string) =>
      (await instance.send("GET", `/api/items?${new URLSearchParams({ sort, cursor: next })}`))
        .status;

    assert.deepEqual(
      [await asked("saved-oldest"), await asked("saved-newest"), await asked("posted-newest")],
      [200, 400, 400],
    );
  });

  it("hold the next Item that an address names when the first is deleted while the list is read", async () => {
    const { db } = instance.core;
    const mobile = "https://m.youtube.com/watch?v=abc123";
    const first = await storedItem(db, { normalizedUrl: `${mobile}&z=1` });
    const second = await storedItem(db, { normalizedUrl: mobile });
    const listed = async () => (await page({ url: mobile })).items.map(({ id }) => id);

    assert.deepEqual(await listed(), [first]);

    const batch = db.batch.bind(db);
    const reads = vi
      .spyOn(db, "batch")
      .mockImplementationOnce(async (...args: Parameters<typeof batch>) => {
        await db.delete(items).where(eq(items.id, first));

        return batch(...args);
      });

    assert.deepEqual(await listed(), [second]);
    assert.equal(reads.mock.calls.length, 1);
  });

  it("have an older Item of the day that was not the one of the day before", async () => {
    const { db } = instance.core;

    await onOneDay(async (today) => {
      const [yesterday, before] = [today - DAY_MS, today - 2 * DAY_MS];

      await filled(db, today, [{ resurfacedOn: yesterday }]);
      assert.equal(await older(instance), null);

      const [last, rested] = await filled(db, today, [
        { resurfacedOn: yesterday },
        { resurfacedOn: before },
      ]);

      assert.ok(last !== undefined && rested !== undefined);
      assert.equal(await older(instance), rested);
      assert.equal(await swap(instance, { replaces: rested, day: today }), last);
    });
  });
});
