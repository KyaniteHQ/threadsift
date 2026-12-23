import assert from "node:assert/strict";
import { it } from "node:test";
import type { TestContext } from "node:test";

import { eq } from "drizzle-orm";
import { asyncProperty, assert as checkProperty } from "fast-check";

import { databaseIdentity, items } from "../src/core/kernel/schema.ts";
import { clockOf } from "./database-clock.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { OlderItems, steps, stored } from "./older-item-rules.ts";
import type { Drawn, Event, Held } from "./older-item-rules.ts";
import { TARGETS, storedItem } from "./reading-fixtures.ts";
import {
  TODAY,
  beforeOlderWrite,
  emptyDay,
  filled,
  older,
  storedDays,
  swap,
} from "./shelf-fixtures.ts";

const SEED = 20_261_223;

interface Drawing {
  readonly picked: Held | undefined;
  readonly ahead: boolean;
  readonly added: Drawn;
}

const onPicked =
  (act: (picked: Held) => Promise<void>) =>
  async ({ picked }: Drawing) => {
    if (picked !== undefined) await act(picked);
  };

function player(
  t: TestContext,
  instance: Instance,
  setClock: (at: number) => Promise<void>,
): {
  readonly rules: OlderItems;
  readonly add: (drawn: Drawn) => Promise<void>;
  readonly play: Readonly<Record<Event, (drawing: Drawing) => Promise<void>>>;
} {
  const { db } = instance.core;
  const rules = new OlderItems(TODAY);
  const press = (replaces: number, other: Readonly<{ day?: number; library?: string }> = {}) =>
    swap(instance, { replaces, day: rules.day, ...other });
  const nextDay = async () => {
    rules.day = rules.dayBeside(true);
    await setClock(rules.day + 5);
  };
  const store = (id: number, columns: Readonly<Partial<typeof items.$inferInsert>>) =>
    db.update(items).set(columns).where(eq(items.id, id));
  const read = async () => {
    assert.equal(await older(instance), rules.read());
  };
  const refusedAfter = async (event: () => Promise<void>, want: string) => {
    const shown = rules.shown();

    if (shown === null) return;

    assert.equal(await beforeOlderWrite(t, db, event, () => press(shown.id)), want);
  };
  const swapped = async () => {
    const shown = rules.shown();

    if (shown === null) return null;

    const others = rules.eligible(shown).length;
    const got = await press(shown.id);

    assert.equal(got, rules.swap(shown.id));
    assert.equal(got === shown.id, others === 0);
    assert.equal(rules.held.filter(({ on }) => on === rules.day).length, 1);

    return got;
  };

  const add = async (drawn: Drawn) => {
    const columns = rules.columnsOf(drawn);
    const id = await storedItem(db, columns);
    const { savedAt, resurfacedOn: on } = columns;
    const { text, percent, marked } = drawn;

    rules.held = [...rules.held, { id, savedAt, text, percent, marked, on }];
  };

  const play = {
    read,
    "read twice at once": async () => {
      const want = rules.read();

      assert.deepEqual(await Promise.all([older(instance), older(instance)]), [want, want]);
    },
    swap: async () => {
      await swapped();
    },
    "swap twice at once": async () => {
      const shown = rules.shown();

      if (shown === null) return;

      const got = await Promise.all([press(shown.id), press(shown.id)]);
      const want = [rules.swap(shown.id), rules.swap(shown.id)];

      assert.deepEqual(got.map(String).toSorted(), want.map(String).toSorted());
    },
    "swap all around": async () => {
      const eligible = rules.eligible(rules.shown()).map(({ id }) => id);
      const seen = new Set<number | string | null>();

      if (rules.shown() === null) return;

      await inOrder(rules.held.concat(rules.held), async () => {
        seen.add(await swapped());
      });
      assert.deepEqual(
        eligible.filter((id) => !seen.has(id)),
        [],
      );
    },
    "swap an Item that is not shown": async ({ picked }: Drawing) => {
      if (picked === undefined || picked === rules.shown()) return;

      assert.equal(await press(picked.id), "older-changed");
    },
    "swap on another day": async ({ ahead }: Drawing) => {
      const shown = rules.shown();
      const day = rules.dayBeside(ahead);

      if (shown !== null) assert.equal(await press(shown.id, { day }), "older-changed");
    },
    "swap in another library": async () => {
      const shown = rules.shown();

      if (shown !== null) {
        assert.equal(await press(shown.id, { library: "another" }), "library-changed");
      }
    },
    "midnight before the swap is written": () => refusedAfter(nextDay, "older-changed"),
    "midnight and a first read before the swap is written": () =>
      refusedAfter(async () => {
        await nextDay();
        await read();
      }, "older-changed"),
    "another library before the swap is written": () =>
      refusedAfter(async () => {
        const value = `${instance.database.libraryName()}+`;

        await db.update(databaseIdentity).set({ value, noOlderOn: null });
        rules.empty = null;
        instance.database.libraryName = () => value;
      }, "library-changed"),
    "next day": async () => {
      const last = rules.shown();

      await nextDay();

      const first = rules.read();

      assert.equal(await older(instance), first);
      assert.ok(first === null || first !== last?.id);
    },
    mark: onPicked(async (picked) => {
      picked.marked = true;
      await store(picked.id, { readToEnd: true });
    }),
    "mark as unread": onPicked(async (picked) => {
      picked.marked = false;
      picked.percent = null;
      await store(picked.id, { readToEnd: false, readingProgress: null });
    }),
    delete: onPicked(async (picked) => {
      rules.held = rules.held.filter((item) => item !== picked);
      await db.delete(items).where(eq(items.id, picked.id));
    }),
    withdraw: onPicked(async (picked) => {
      picked.text = false;
      await store(picked.id, { postText: null });
    }),
    regain: onPicked(async (picked) => {
      picked.text = true;
      await store(picked.id, { postText: "Text." });
    }),
    add: async ({ added }: Drawing) => {
      if (rules.held.length < 8) await add(added);
    },
  };

  return { rules, add, play };
}

for (const target of TARGETS) {
  it(`${target.name} moves the older Item by the written rules through generated orders of reads, swaps, days and changes (seed ${String(SEED)})`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const setClock = await clockOf(t, db, TODAY + 5);

    await checkProperty(
      asyncProperty(stored, steps, async (first, orders) => {
        const { rules, add, play } = player(t, instance, setClock);

        await filled(db, TODAY, []);
        await setClock(TODAY + 5);
        await inOrder(first, add);
        await inOrder(orders, async ({ event, at, ahead, added }) => {
          await play[event]({
            picked: rules.held[at % Math.max(1, rules.held.length)],
            ahead,
            added,
          });
          assert.deepEqual(await storedDays(db, rules.day), rules.days(), event);
          assert.equal(await emptyDay(db), rules.empty, event);
        });
      }),
      { seed: SEED, numRuns: target.name === "worker" ? 15 : 60 },
    );
  });
}
