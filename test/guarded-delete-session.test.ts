import assert from "node:assert/strict";

import { it } from "vitest";

import { deleteItemAt } from "../src/core/compose/guarded-delete.ts";
import { SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { sessions } from "../src/core/schema/schema.ts";
import {
  SOON_MS,
  deleteAnswer,
  deletePress,
  isStored,
  signInOf,
} from "./guarded-delete-fixtures.ts";
import { ownerSessionCookie } from "./instance-session.ts";
import { container, storedItem } from "./reading-fixtures.ts";
import { TARGETS } from "./reading-targets.ts";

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
}

it("keeps an Item when the sign-in ends between the check of the page and the delete, and answers 404 to a delete of an Item that is not there", async (t) => {
  const { instance } = await container(t);
  const { core } = instance;
  const id = await storedItem(core.db);
  const library = instance.database.libraryName();
  const press = { itemRevision: 0, notAfter: Date.now() + SOON_MS };

  assert.deepEqual(await deleteItemAt(core, id, { ...press, sessionId: "ended" }, library), {
    kind: "signed-out",
  });
  assert.equal(await isStored(core.db, id), true);

  const missing = await instance.send("DELETE", `/api/items/${String(id + 1)}`);

  assert.equal(missing.status, 404);
  assert.equal(await isStored(core.db, id), true);
});
