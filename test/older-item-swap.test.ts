import assert from "node:assert/strict";
import { it } from "node:test";

import { eq, sql } from "drizzle-orm";

import { DAY_MS } from "../src/core/contract/time-units.ts";
import { items } from "../src/core/kernel/schema.ts";
import { clockOf } from "./database-clock.ts";
import { inOrder } from "./library-fixtures.ts";
import { TARGETS } from "./reading-fixtures.ts";
import {
  TODAY,
  atOlderWrite,
  beforeOlderWrite,
  filled,
  older,
  storedDays,
  swap,
} from "./shelf-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

for (const target of TARGETS) {
  it(`${target.name} moves one step for two presses at once, goes round every Item, and keeps the Item when no other is eligible`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [x = 0, y = 0, z = 0, read = 0] = await filled(db, TODAY, [
      {},
      {},
      {},
      { readToEnd: true },
    ]);
    const press = (replaces: number) => swap(instance, { replaces, day: TODAY });

    assert.equal(await older(instance), x);
    assert.deepEqual((await Promise.all([press(x), press(x)])).map(String).toSorted(), [
      String(y),
      "older-changed",
    ]);
    assert.equal(await older(instance), y);

    const seen: Array<number | string> = [];

    await inOrder([y, z, x, y], async (shown) => {
      seen.push(await press(shown));
    });
    assert.deepEqual(seen, [z, x, y, z]);
    assert.deepEqual(await storedDays(db, TODAY), { [x]: -1, [y]: -1, [z]: 0, [read]: null });

    const [only = 0] = await filled(db, TODAY, [{}, { postText: null }, { savedAt: TODAY }]);

    assert.equal(await older(instance), only);
    assert.equal(await press(only), only);
    assert.equal(await older(instance), only);
  });

  it(`${target.name} leaves one holder of the day after a press on the Item shown, and changes nothing for a press on another holder`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [x = 0, y = 0, z = 0] = await filled(db, TODAY, [
      { resurfacedOn: TODAY },
      { resurfacedOn: TODAY },
      {},
    ]);

    assert.equal(await swap(instance, { replaces: x, day: TODAY }), "older-changed");
    assert.deepEqual(await storedDays(db, TODAY), { [x]: 0, [y]: 0, [z]: null });
    assert.equal(await swap(instance, { replaces: y, day: TODAY }), z);
    assert.deepEqual(await storedDays(db, TODAY), { [x]: -1, [y]: -1, [z]: 0 });
  });

  it(`${target.name} swaps only on the day, in the library and outside the Restore of the shelf it was pressed on`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const setClock = await clockOf(t, db, TODAY + 5);
    const [x = 0, y = 0] = await filled(db, TODAY, [{}, {}]);
    const press = (other: Readonly<{ day?: number; library?: string }> = {}) =>
      swap(instance, { replaces: x, day: TODAY, ...other });
    const unchanged = async (want: string, act: () => Promise<number | string>) => {
      assert.equal(await act(), want);
      assert.deepEqual(await storedDays(db, TODAY), { [x]: 0, [y]: null });
    };

    assert.equal(await older(instance), x);
    await unchanged("older-changed", () => press({ day: TODAY - DAY_MS }));
    await unchanged("older-changed", () => press({ day: TODAY + DAY_MS }));
    await unchanged("library-changed", () => press({ library: "another" }));
    await unchanged("restoring", () =>
      beforeOlderWrite(
        t,
        db,
        async () => {
          await db.run(sql.raw(HOLD_LIBRARY));
        },
        press,
      ),
    );
    await unchanged("library-changed", () => press({ library: "another" }));
    await db.run(sql.raw(RELEASE_LIBRARY));
    await unchanged("older-changed", () =>
      beforeOlderWrite(t, db, () => setClock(TODAY + DAY_MS + 5), press),
    );
    await setClock(TODAY + 5);
    assert.equal(await press(), y);
  });

  it(`${target.name} rolls the whole swap back when any of its statements fails`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [x = 0, y = 0, z = 0] = await filled(db, TODAY, [
      { resurfacedOn: TODAY },
      { resurfacedOn: TODAY },
      {},
    ]);
    const before = { [x]: 0, [y]: 0, [z]: null };
    let statements = 0;
    const press = () => swap(instance, { replaces: y, day: TODAY });

    await inOrder([2, 3, 4, 5, 6], async (at) => {
      const answer = await atOlderWrite(
        t,
        db,
        (queries) => {
          const [first, ...rest] = queries;

          statements = queries.length;
          rest.splice(at - 1, 0, db.run(sql`insert into items (source) values (null)`));

          return Promise.resolve([first, ...rest]);
        },
        press,
      );

      assert.equal(answer, "500");
      assert.deepEqual(await storedDays(db, TODAY), before);
    });
    assert.equal(statements, 7);
    assert.equal(await press(), z);
  });

  it(`${target.name} never offers an Item dated after the day, and shows it when that day comes`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const setClock = await clockOf(t, db, TODAY + 5);
    const [x = 0, y = 0] = await filled(db, TODAY, [{}, { resurfacedOn: TODAY + 2 * DAY_MS }]);

    assert.equal(await older(instance), x);
    assert.equal(await swap(instance, { replaces: x, day: TODAY }), x);
    await db.update(items).set({ readToEnd: true }).where(eq(items.id, y));
    await setClock(TODAY + 2 * DAY_MS + 5);
    assert.equal(await older(instance), y);
    assert.equal(await swap(instance, { replaces: y, day: TODAY + 2 * DAY_MS }), x);
  });
}
