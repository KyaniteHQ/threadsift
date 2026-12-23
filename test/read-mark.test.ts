import assert from "node:assert/strict";
import { it } from "node:test";

import { eq, sql } from "drizzle-orm";

import { logEntries } from "../src/core/kernel/schema.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import {
  TARGETS,
  marked,
  measured,
  queuedNote,
  readingState,
  storedItem,
  storedReading,
  vaultOn,
} from "./reading-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

const START = {
  unread: {},
  started: { readingProgress: 40 },
  read: { readingProgress: 70, readToEnd: true },
  "read without a percent": { readToEnd: true },
  "a stored 100 without the mark": { readingProgress: 100 },
  "link-only": { postText: null },
  "a started link-only Item": { postText: null, readingProgress: 40 },
} as const;

const MEASURED = {
  "40%": { percent: 40 },
  "60%": { percent: 60 },
  "100%": { percent: 100 },
  "60% after the end": { percent: 60, readToEnd: true },
  "the top": { percent: null },
  "the top after the end": { percent: null, readToEnd: true },
} as const;

const MEASUREMENTS: ReadonlyArray<
  readonly [keyof typeof START, keyof typeof MEASURED, string | null]
> = [
  ["unread", "40%", "Started 40"],
  ["started", "60%", "Started 60"],
  ["unread", "100%", "Read 100"],
  ["started", "100%", "Read 100"],
  ["unread", "60% after the end", "Read 60"],
  ["started", "the top after the end", "Read"],
  ["started", "the top", "Unread"],
  ["read", "40%", "Read 40"],
  ["read", "100%", "Read 100"],
  ["read", "the top", "Read"],
  ["a stored 100 without the mark", "40%", "Read 40"],
  ["a stored 100 without the mark", "the top", "Read"],
  ["link-only", "40%", null],
  ["link-only", "100%", null],
  ["link-only", "the top after the end", null],
  ["link-only", "the top", "Unread"],
  ["a started link-only Item", "the top", "Unread"],
];

const MARKS: ReadonlyArray<readonly [keyof typeof START, boolean, string]> = [
  ["unread", true, "Read"],
  ["started", true, "Read 40"],
  ["read", true, "Read 70"],
  ["a stored 100 without the mark", true, "Read 100"],
  ["link-only", true, "Read"],
  ["read", false, "Unread"],
  ["read without a percent", false, "Unread"],
  ["a stored 100 without the mark", false, "Unread"],
  ["unread", false, "Unread"],
  ["started", false, "Started 40"],
  ["link-only", false, "Unread"],
];

async function refuses(
  instance: Instance,
  id: number,
  what: string,
  send: () => Promise<{ status: number; code?: string | undefined; item?: object | undefined }>,
  want: Readonly<{ status: number; code: string }>,
) {
  const before = await storedReading(instance.core.db, id);
  const { item, ...answer } = await send();

  assert.partialDeepStrictEqual(answer, want, what);
  assert.deepEqual(await storedReading(instance.core.db, id), before, what);

  if (want.code === "item-changed") {
    assert.partialDeepStrictEqual(item, { id, revision: before.revision }, what);
  } else {
    assert.equal(item, undefined, what);
  }
}

for (const target of TARGETS) {
  it(`${target.name} stores a measurement from each reading state, without a new Item revision`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;

    await inOrder(MEASUREMENTS, async ([start, event, want]) => {
      const what = `${start}, then ${event}`;
      const id = await storedItem(db, START[start]);
      const send = () => measured(instance, id, { ...MEASURED[event], itemRevision: 0 });

      if (want === null) {
        await refuses(instance, id, what, send, { status: 409, code: "item-changed" });
        return;
      }

      const { status, item } = await send();

      assert.equal(status, 200, what);
      assert.equal(await readingState(db, id), want, what);
      assert.partialDeepStrictEqual(item, { revision: 0, readToEnd: want.startsWith("Read") });

      const { read, revision } = await storedReading(db, id);

      assert.deepEqual([read, revision], [want.startsWith("Read"), 0], what);
    });
  });

  it(`${target.name} stores a mark from each reading state and raises the Item revision once`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;

    await vaultOn(db);

    await inOrder(MARKS, async ([start, read, want]) => {
      const what = `${start}, marked ${read ? "read" : "unread"}`;
      const id = await storedItem(db, START[start]);
      const { status, item } = await marked(instance, id, { read, itemRevision: 0 });

      assert.equal(status, 200, what);
      assert.equal(await readingState(db, id), want, what);
      assert.partialDeepStrictEqual(item, { id, revision: 1, readToEnd: read }, what);
      assert.equal((await storedReading(db, id)).revision, 1, what);
      assert.equal(await queuedNote(db, id), 0, `${what} queues no Vault note`);
      assert.equal(await db.$count(logEntries, eq(logEntries.itemId, id)), 0, what);
    });
  });

  it(`${target.name} refuses a mark and a measurement of another library, text or Item revision, and during a Restore`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db, { readingProgress: 40, generation: 3 });

    await db.run(sql`update item_revisions set revision = 5 where item_id = ${id}`);

    const changed = { status: 409, code: "item-changed" };
    const gone = { status: 404, code: "no-item" };
    const other = { status: 412, code: "library-changed" };
    const now = { revision: 3, itemRevision: 5 };

    await inOrder(Object.entries(MEASURED), async ([event, measurement]) => {
      const send = (more: object) => () =>
        measured(instance, id, { ...measurement, ...now, ...more });
      await refuses(instance, id, `${event}, other library`, send({ library: "other" }), other);
      await refuses(instance, id, `${event}, other text`, send({ revision: 2 }), changed);
      await refuses(instance, id, `${event}, older revision`, send({ itemRevision: 4 }), changed);
      await refuses(instance, id, `${event}, newer revision`, send({ itemRevision: 6 }), changed);
      await refuses(
        instance,
        id,
        `${event}, no Item revision`,
        send({ itemRevision: undefined }),
        changed,
      );
    });
    await inOrder([true, false], async (read) => {
      const send = (more: object) => () => marked(instance, id, { read, itemRevision: 5, ...more });

      await refuses(instance, id, "a mark, other library", send({ library: "other" }), other);
      await refuses(instance, id, "a mark, older revision", send({ itemRevision: 4 }), changed);
      await refuses(instance, id, "a mark, newer revision", send({ itemRevision: 6 }), changed);
    });

    const absent = id + 1000;

    assert.partialDeepStrictEqual(
      await marked(instance, absent, { read: true, itemRevision: 0 }),
      gone,
    );
    assert.partialDeepStrictEqual(
      await measured(instance, absent, { percent: 40, itemRevision: 0 }),
      gone,
    );
    assert.partialDeepStrictEqual(
      await marked(instance, absent, { read: true, itemRevision: 0, library: "other" }),
      other,
    );

    await db.run(sql.raw(HOLD_LIBRARY));
    const held = { status: 503, code: "restoring" };

    await refuses(
      instance,
      id,
      "a mark while a Restore holds the library",
      () => marked(instance, id, { read: true, itemRevision: 5 }),
      held,
    );
    await refuses(
      instance,
      id,
      "a measurement while a Restore holds the library",
      () => measured(instance, id, { percent: 60, ...now }),
      held,
    );
    await db.run(sql.raw(RELEASE_LIBRARY));
    assert.equal((await marked(instance, id, { read: true, itemRevision: 5 })).status, 200);
  });

  it(`${target.name} keeps a mark against every measurement made before it, and takes the next one`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);
    const states = async (sends: ReadonlyArray<() => Promise<{ status: number }>>) => {
      const seen: Array<readonly [number, string]> = [];

      await inOrder(sends, async (send) => {
        seen.push([(await send()).status, await readingState(db, id)]);
      });

      return seen;
    };

    assert.deepEqual(
      await states([
        () => measured(instance, id, { percent: 100, itemRevision: 0 }),
        () => marked(instance, id, { read: false, itemRevision: 0 }),
        () => measured(instance, id, { percent: 100, itemRevision: 0 }),
        () => measured(instance, id, { percent: 40, itemRevision: 0 }),
        () => measured(instance, id, { percent: 60, readToEnd: true, itemRevision: 0 }),
        () => measured(instance, id, { percent: null, readToEnd: true, itemRevision: 0 }),
        () => measured(instance, id, { percent: 30, itemRevision: 1 }),
        () => measured(instance, id, { percent: 40, itemRevision: 1 }),
      ]),
      [
        [200, "Read 100"],
        [200, "Unread"],
        [409, "Unread"],
        [409, "Unread"],
        [409, "Unread"],
        [409, "Unread"],
        [200, "Started 30"],
        [200, "Started 40"],
      ],
    );
  });

  it(`${target.name} stores one of two opposing marks made on one Item revision, and refuses a late repeat of the other`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);
    const answers = await Promise.all(
      [true, false].map((read) => marked(instance, id, { read, itemRevision: 0 })),
    );

    assert.deepEqual(
      answers.map(({ status }) => status).toSorted((a, b) => a - b),
      [200, 409],
    );

    const readWon = answers[0]?.status === 200;

    assert.equal(await readingState(db, id), readWon ? "Read" : "Unread");
    assert.equal((await storedReading(db, id)).revision, 1);
    assert.equal((await marked(instance, id, { read: !readWon, itemRevision: 0 })).status, 409);
    assert.equal(await readingState(db, id), readWon ? "Read" : "Unread");

    assert.equal((await storedReading(db, id)).generation, 0);
  });
}
