import assert from "node:assert/strict";
import { it } from "node:test";

import { SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { sessions } from "../src/core/kernel/schema.ts";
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
import { ownerSessionCookie } from "./instance-session.ts";
import type { Instance } from "./instance.ts";
import { TARGETS, storedItem } from "./reading-fixtures.ts";

const endsSessions = (db: Instance["core"]["db"]) => async () => {
  await db.delete(sessions);
};

for (const target of TARGETS) {
  it(`${target.name} refuses a delete pressed under another sign-in, and gives each sign-in a name that signs nobody in`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);
    const cookie = await ownerSessionCookie(instance.core);
    const answer = await instance.fetch("/api/session", { headers: { cookie } });
    const session = SessionStateSchema.parse(await answer.json());

    assert.ok(session.state === "signed-in" && session.signIn !== undefined);

    const other = session.signIn;
    const own = await signInOf(instance);

    assert.notEqual(own, other);
    assert.equal(own, await signInOf(instance));
    assert.deepEqual(await deletePress(instance, id, { signIn: other }), {
      status: 409,
      code: "signed-in-again",
    });
    assert.equal(await isStored(db, id), true);

    const [name = ""] = cookie.split("=");
    const held = new Set(
      (await db.select({ digest: sessions.digest }).from(sessions)).map(({ digest }) => digest),
    );

    assert.equal(held.has(own) || held.has(other), false);
    assert.equal(
      (await instance.fetch("/api/items", { headers: { cookie: `${name}=${own}` } })).status,
      401,
    );
    assert.equal(await deleteAnswer(instance, id), "deleted");
  });

  it(`${target.name} answers 401 and keeps the Item when the session ends or expires between the admission and the delete`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const sent = Date.now();
    const expiresAt = sent + 1000;
    const id = await storedItem(db);
    const signIn = await signInOf(instance);
    const setClock = await clockOf(t, db, sent);
    const WRONG_TOO: Press = { itemRevision: 4, signIn, notAfter: sent - 1 };

    await db.update(sessions).set({ expiresAt });

    const before = await everyRow(db);
    const press = (more: Press = {}) =>
      deletePress(instance, id, { signIn, notAfter: sent + SOON_MS, ...more });
    const expires = () => setClock(expiresAt);

    assert.equal((await beforeItemDelete(t, db, expires, press)).status, 401);
    await setClock(sent);
    assert.deepEqual(await everyRow(db), before);
    assert.equal((await beforeItemDelete(t, db, expires, () => press(WRONG_TOO))).status, 401);
    assert.equal((await press()).status, 401);
    await setClock(expiresAt - 1);

    assert.equal((await beforeItemDelete(t, db, endsSessions(db), press)).status, 401);
    assert.equal(await isStored(db, id), true);
  });

  it(`${target.name} names the other library before the ended session, and the ended session before a missing Item`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);
    const held = await db.select().from(sessions);
    const answered = (asked: number, press: Press) =>
      beforeItemDelete(t, db, endsSessions(db), () => deletePress(instance, asked, press));

    assert.deepEqual(await answered(id, { library: "other" }), {
      status: 412,
      code: "library-changed",
    });
    assert.equal(await isStored(db, id), true);
    await db.insert(sessions).values(held);
    assert.equal((await answered(id + 1, {})).status, 401);
  });
}
