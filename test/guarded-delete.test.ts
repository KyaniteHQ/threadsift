import assert from "node:assert/strict";
import { it } from "node:test";

import { sql } from "drizzle-orm";

import { clockOf } from "./database-clock.ts";
import {
  SOON_MS,
  beforeItemDelete,
  deleteAnswer,
  deletePress,
  everyRow,
  isStored,
  signInOf,
} from "./guarded-delete-fixtures.ts";
import type { Press } from "./guarded-delete-fixtures.ts";
import type { Json } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import {
  TARGETS,
  queuedNote,
  storePercent,
  storedItem,
  storedReading,
  vaultOn,
} from "./reading-fixtures.ts";
import { HOLD_LIBRARY } from "./x-withdraw-fixtures.ts";

const BOUND_MS = 60_000;

const ABSENT = 1000;

for (const target of TARGETS) {
  it(`${target.name} deletes one Item at the revision the owner saw, queues its Vault note, and answers a repeat as gone`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;

    await vaultOn(db);

    const [id, other] = [await storedItem(db), await storedItem(db)];

    assert.deepEqual(await deletePress(instance, id), { status: 200, outcome: "deleted" });
    assert.deepEqual([await isStored(db, id), await isStored(db, other)], [false, true]);
    assert.equal(await queuedNote(db, id), 1);
    assert.deepEqual(await deletePress(instance, id), { status: 200, outcome: "gone" });
    assert.equal(await isStored(db, other), true);
  });

  it(`${target.name} deletes an Item whose Reading progress alone moved since the owner saw it`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);

    await storePercent(db, id, 50);
    assert.equal(await deleteAnswer(instance, id), "deleted");
    assert.equal(await isStored(db, id), false);
  });

  it(`${target.name} refuses a delete with the first reason that holds, changes no table and starts no cleanup`, async (t) => {
    const { instance } = await target(t);
    const { db, jobs } = instance.core;

    await vaultOn(db);

    const id = await storedItem(db);

    await db.run(sql`update item_revisions set revision = 5 where item_id = ${id}`);

    const now = Date.now();
    const signIn = await signInOf(instance);
    const shown = { itemRevision: 5, signIn, notAfter: now + SOON_MS };
    const [late, early] = [{ notAfter: now - 1000 }, { notAfter: now + 24 * 60 * BOUND_MS }];
    const item = { id, revision: 5 };
    const changed = { status: 409, code: "item-changed", item };
    const otherSignIn = { status: 409, code: "signed-in-again" };
    const otherLibrary = { status: 412, code: "library-changed" };
    const REFUSED: ReadonlyArray<readonly [string, number, Press, object]> = [
      ["an older revision", id, { itemRevision: 4 }, changed],
      ["a newer revision", id, { itemRevision: 6 }, changed],
      ["a passed deadline", id, late, { status: 409, code: "too-late", item }],
      ["a deadline too far ahead", id, early, { status: 409, code: "too-early", item }],
      ["another library", id, { library: "other" }, otherLibrary],
      ["no library", id, { library: "" }, otherLibrary],
      ["another sign-in", id, { signIn: "another" }, otherSignIn],
      ["no such Item", id + ABSENT, {}, { status: 200, outcome: "gone" }],
      [
        "every reason",
        id,
        { signIn: "another", library: "other", itemRevision: 4, ...late },
        otherSignIn,
      ],
      [
        "every reason but the sign-in",
        id,
        { library: "other", itemRevision: 4, ...late },
        otherLibrary,
      ],
      ["no such Item in another library", id + ABSENT, { library: "other" }, otherLibrary],
      ["no such Item after the deadline", id + ABSENT, late, { status: 200, outcome: "gone" }],
      ["another revision after the deadline", id, { itemRevision: 4, ...late }, changed],
      ["another revision too early", id, { itemRevision: 4, ...early }, changed],
    ];
    const before = await everyRow(db);
    const started = t.mock.method(jobs, "enqueue");
    const woken = t.mock.method(jobs, "wake");

    await inOrder(REFUSED, async ([what, asked, press, want]) => {
      assert.deepEqual(await deletePress(instance, asked, { ...shown, ...press }), want, what);
    });
    assert.deepEqual(await everyRow(db), before);
    assert.deepEqual([started.mock.callCount(), woken.mock.callCount()], [0, 0]);
    assert.deepEqual(await deletePress(instance, id, shown), { status: 200, outcome: "deleted" });
  });

  it(`${target.name} refuses a delete that lacks a part or holds one out of range`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);
    const whole = {
      itemRevision: 0,
      signIn: await signInOf(instance),
      notAfter: Date.now() + SOON_MS,
    };
    const WRONG: ReadonlyArray<Readonly<Record<string, Json>>> = [
      { itemRevision: whole.itemRevision, signIn: whole.signIn },
      { itemRevision: whole.itemRevision, notAfter: whole.notAfter },
      { signIn: whole.signIn, notAfter: whole.notAfter },
      { ...whole, itemRevision: -1 },
      { ...whole, notAfter: whole.notAfter + 0.5 },
      { ...whole, notAfter: null },
      { ...whole, signIn: "" },
    ];

    await inOrder(WRONG, async (body) => {
      const { status } = await instance.send("POST", `/api/items/${String(id)}/delete`, {
        ...body,
      });

      assert.equal(status, 400, JSON.stringify(body));
    });
    assert.equal(await isStored(db, id), true);
  });

  it(`${target.name} deletes until the deadline by the clock of the database, and never for a deadline more than 60 seconds ahead`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const sent = Date.now();
    const end = sent + SOON_MS;
    const setClock = await clockOf(t, db, sent);
    const at = async (now: number, notAfter = end) => {
      const id = await storedItem(db);

      await setClock(now);

      return [await deleteAnswer(instance, id, { notAfter }), await isStored(db, id)];
    };

    assert.deepEqual(await at(sent), ["deleted", false], "at once");
    assert.deepEqual(await at(end), ["deleted", false], "at the last millisecond");
    assert.deepEqual(await at(end + 1), ["too-late", true], "1 ms later");
    assert.deepEqual(await at(end - BOUND_MS), ["deleted", false], "60 s ahead");
    assert.deepEqual(await at(end - BOUND_MS - 1), ["too-early", true], "1 ms more");
    assert.deepEqual(await at(sent, sent + 24 * 60 * BOUND_MS), ["too-early", true], "a day ahead");

    const waited = await storedItem(db);
    const answer = await beforeItemDelete(
      t,
      db,
      () => setClock(end + 1),
      () => deleteAnswer(instance, waited, { notAfter: end }),
    );

    assert.equal(answer, "too-late", "the deadline passes while the request waits");
    assert.equal(await isStored(db, waited), true);
  });

  it(`${target.name} answers the question after the deadline by what became of the Item, and deletes nothing then`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const sent = Date.now();
    const notAfter = sent + SOON_MS;
    const setClock = await clockOf(t, db, sent);
    const [lost, landed, changed] = [
      await storedItem(db),
      await storedItem(db),
      await storedItem(db),
    ];

    assert.equal(await deleteAnswer(instance, landed, { notAfter }), "deleted");
    await db.run(sql`update item_revisions set revision = 1 where item_id = ${changed}`);
    await setClock(notAfter + 1);

    const before = await everyRow(db);

    assert.equal(await deleteAnswer(instance, lost, { notAfter }), "too-late");
    assert.equal(await deleteAnswer(instance, landed, { notAfter }), "gone");
    assert.equal(await deleteAnswer(instance, changed, { notAfter }), "item-changed");
    assert.equal(
      await deleteAnswer(instance, lost, { notAfter }),
      "too-late",
      "a copy that lands late",
    );
    assert.deepEqual(await everyRow(db), before);
    assert.equal((await storedReading(db, lost)).revision, 0);
  });

  it(`${target.name} deletes while a Restore holds the library`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);

    await db.run(sql.raw(HOLD_LIBRARY));
    assert.equal(await deleteAnswer(instance, id), "deleted");
    assert.equal(await isStored(db, id), false);
    await db.run(sql`delete from restores`);
  });
}
