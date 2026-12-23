import assert from "node:assert/strict";
import { it } from "node:test";

import { eq, sql } from "drizzle-orm";

import { TodayListResponseSchema } from "../src/core/contract/today-contract.ts";
import { databaseIdentity, items } from "../src/core/kernel/schema.ts";
import { clockOf } from "./database-clock.ts";
import { inOrder } from "./library-fixtures.ts";
import { TARGETS } from "./reading-fixtures.ts";
import {
  TODAY,
  beforeOlderWrite,
  dayFromToday,
  emptyDay,
  filled,
  older,
  shelf,
  shelfAnswer,
  storedDays,
  swap,
} from "./shelf-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

for (const target of TARGETS) {
  it(`${target.name} keeps one older Item for a day, picks again when it is gone, and shows the higher id when two hold the day`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [x = 0, y = 0] = await filled(db, TODAY, [{}, {}]);
    const text = (id: number, postText: string | null) =>
      db.update(items).set({ postText }).where(eq(items.id, id));

    assert.deepEqual(await Promise.all([older(instance), older(instance)]), [x, x]);
    await db.update(items).set({ readToEnd: true }).where(eq(items.id, x));
    assert.equal(await older(instance), x, "it was read");
    await db.update(items).set({ readToEnd: false }).where(eq(items.id, x));
    await db.update(items).set({ resurfacedOn: TODAY }).where(eq(items.id, y));
    assert.equal(await older(instance), y);
    await text(y, null);
    assert.equal(await older(instance), x);
    await text(y, "Text.");
    assert.equal(await older(instance), y, "its content is back");
    await db.delete(items).where(eq(items.id, y));
    assert.equal(await older(instance), x);
  });

  it(`${target.name} keeps a stored empty day empty for the shelf, the Today page and Another`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const today = async () =>
      (await instance.read("GET", "/api/today", TodayListResponseSchema)).first.older?.id ?? null;
    const [x = 0] = await filled(db, TODAY, [{}]);
    const text = (postText: string | null) => db.update(items).set({ postText });

    assert.equal(await older(instance), x);
    await text(null);
    assert.equal(await older(instance), null);
    assert.equal(await emptyDay(db), TODAY);
    await text("Text.");
    assert.deepEqual([await older(instance), await today()], [null, null]);
    assert.equal(await swap(instance, { replaces: x, day: TODAY }), "older-changed");
    assert.deepEqual(await storedDays(db, TODAY), { [x]: 0 });

    await inOrder([() => older(instance), today], async (slow) => {
      const [late = 0] = await filled(db, TODAY, [{ readToEnd: true }]);
      const first = async () => {
        assert.equal(await older(instance), null);
        await db.update(items).set({ readToEnd: false });
      };

      assert.equal(await beforeOlderWrite(t, db, first, slow), null);
      assert.deepEqual(await storedDays(db, TODAY), { [late]: null });
      assert.equal(await older(instance), null);
    });
  });

  it(`${target.name} stores a first pick only on the day, in the library and outside the Restore that its read saw`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const setClock = await clockOf(t, db, TODAY + 5);
    const [x = 0, y = 0, fresh = 0] = await filled(db, TODAY, [{}, {}, { savedAt: TODAY + 1 }]);
    const untouched = { [x]: null, [y]: null, [fresh]: null };

    await db.run(sql.raw(HOLD_LIBRARY));
    assert.partialDeepStrictEqual(await shelf(instance), { restoring: true, older: null });
    await db.run(sql.raw(RELEASE_LIBRARY));

    const held = await beforeOlderWrite(
      t,
      db,
      async () => {
        await db.run(sql.raw(HOLD_LIBRARY));
      },
      () => shelf(instance),
    );

    await db.run(sql.raw(RELEASE_LIBRARY));
    assert.partialDeepStrictEqual(held, {
      restoring: true,
      older: null,
      newToday: [{ id: fresh }],
    });
    assert.deepEqual(await storedDays(db, TODAY), untouched);
    assert.equal(await emptyDay(db), null);

    const own = instance.database.libraryName();
    const renamed = await beforeOlderWrite(
      t,
      db,
      async () => {
        await db.update(databaseIdentity).set({ value: "second" });
      },
      () => shelfAnswer(instance),
    );

    assert.equal(renamed.status, 412);
    assert.deepEqual(await storedDays(db, TODAY), untouched);
    await db.update(databaseIdentity).set({ value: own });

    const next = await beforeOlderWrite(
      t,
      db,
      () => setClock(dayFromToday(1) + 5),
      () => shelf(instance),
    );

    assert.partialDeepStrictEqual(next, { day: dayFromToday(1), newToday: [], older: { id: x } });
    assert.deepEqual(await storedDays(db, TODAY), { ...untouched, [x]: 1 });
  });

  it(`${target.name} answers 503 and stores nothing when the day changes at each of the 3 reads of one request`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const setClock = await clockOf(t, db, TODAY + 5);
    const [x = 0] = await filled(db, TODAY, [{}]);

    await db.run(sql`update test_clock set now = ${dayFromToday(1) + 5}`);

    const answer = await beforeOlderWrite(
      t,
      db,
      async () => {
        await db.run(sql`update test_clock set now = ${dayFromToday(2) + 5}`);
      },
      () => shelfAnswer(instance),
    );

    assert.equal(answer.status, 503);
    assert.deepEqual(await storedDays(db, TODAY), { [x]: null });
    await setClock(dayFromToday(2) + 5);
    assert.equal(await older(instance), x);
  });
}
