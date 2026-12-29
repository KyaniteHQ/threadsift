import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { it, vi } from "vitest";

import { topicPages } from "../src/core/schema/schema.ts";
import { SOON_MS, deletePress, everyRow, isStored, signInOf } from "./guarded-delete-fixtures.ts";
import type { Press } from "./guarded-delete-fixtures.ts";
import { inOrder } from "./library-fixtures.ts";
import { container, storedItem } from "./reading-fixtures.ts";
import { TARGETS } from "./reading-targets.ts";

const BOUND_MS = 60_000;

for (const target of TARGETS) {
  it(`${target.name} deletes one Item at the revision the owner saw and answers a repeat as gone`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;

    const [id, other] = [await storedItem(db), await storedItem(db)];

    assert.deepEqual(await deletePress(instance, id), { status: 200, outcome: "deleted" });
    assert.deepEqual([await isStored(db, id), await isStored(db, other)], [false, true]);
    assert.deepEqual(await deletePress(instance, id), { status: 200, outcome: "gone" });
    assert.equal(await isStored(db, other), true);
  });
}

it("deletes the Topic overviews made from the Item along with it, also the one of a Topic that it left, and no other", async (t) => {
  const { instance } = await container(t);
  const { db } = instance.core;
  const [id, other] = [await storedItem(db), await storedItem(db)];

  await db.run(
    sql`insert into topics (id, key, name) values (1, 'left', 'Left'), (2, 'other', 'Other')`,
  );
  await db.run(sql`insert into topic_pages (topic_id, overview, revision, built_from) values
    (1, 'Made from both.', 1, json_array(json_object('item', ${other}, 'digest', 1), json_object('item', ${id}, 'digest', 2))),
    (2, 'Made from the other.', 1, json_array(json_object('item', ${other}, 'digest', 1)))`);

  assert.deepEqual(await deletePress(instance, id), { status: 200, outcome: "deleted" });
  assert.deepEqual(await db.select({ topicId: topicPages.topicId }).from(topicPages), [
    { topicId: 2 },
  ]);
});

it("refuses a delete with the first reason that holds, changes no table and starts no cleanup", async (t) => {
  const { instance } = await container(t);
  const { db, jobs } = instance.core;

  const id = await storedItem(db);

  await db.run(sql`update item_revisions set revision = 5 where item_id = ${id}`);

  const now = Date.now();
  const signIn = await signInOf(instance);
  const shown = { itemRevision: 5, signIn, notAfter: now + SOON_MS };
  const late = { notAfter: now - 1000 };
  const early = { notAfter: now + 2 * BOUND_MS };
  const item = { id, revision: 5 };
  const changed = { status: 409, code: "item-changed", item };
  const otherSignIn = { status: 409, code: "signed-in-again" };
  const otherLibrary = { status: 412, code: "library-changed" };
  const REFUSED: ReadonlyArray<readonly [string, number, Press, object]> = [
    ["an older revision", id, { itemRevision: 4 }, changed],
    ["an older revision after the deadline", id, { itemRevision: 4, ...late }, changed],
    ["a deadline too far ahead", id, early, { status: 409, code: "too-early", item }],
    ["a passed deadline", id, late, { status: 409, code: "too-late", item }],
    ["another library", id, { library: "other" }, otherLibrary],
    ["another sign-in", id, { signIn: "another" }, otherSignIn],
  ];
  const before = await everyRow(db);
  const started = vi.spyOn(jobs, "enqueue");
  const woken = vi.spyOn(jobs, "wake");

  await inOrder(REFUSED, async ([what, asked, press, want]) => {
    assert.deepEqual(await deletePress(instance, asked, { ...shown, ...press }), want, what);
  });
  assert.deepEqual(await everyRow(db), before);
  assert.deepEqual([started.mock.calls.length, woken.mock.calls.length], [0, 0]);
  assert.deepEqual(await deletePress(instance, id, shown), { status: 200, outcome: "deleted" });
});
