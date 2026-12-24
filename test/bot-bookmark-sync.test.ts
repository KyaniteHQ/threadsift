import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  bookmarkSync,
  descending,
  descendingId,
  pagesOf,
  post,
  postUrl,
} from "./bot-bookmark-sync-harness.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { makeToken } from "./token-budget-fixtures.ts";

describe("the Threadsift bot syncs synthetic bookmark pages into a real Instance", () => {
  let world: ScriptWorld;
  beforeEach(async () => {
    world = await ScriptWorld.start();
  });
  afterEach(() => world.close());
  const { run, ids, marker, idOf, beginBookmarks, bookmarkPages, removeItem, unlimited } =
    bookmarkSync(() => world);

  it("saves Q1 and Q2 behind a re-added bookmark", async () => {
    const old = [5, 4, 3, 2, 1].map((n) => post(n));
    await bookmarkPages([old], "all");
    const moved = [5, 7, 6, 4, 3].map((n) => post(n));
    assert.deepEqual(await bookmarkPages([moved]), ["ok 2 0 0 stop"]);
    assert.notEqual(await idOf(postUrl(post(6))), undefined);
    assert.notEqual(await idOf(postUrl(post(7))), undefined);
  });

  for (const added of [true]) {
    it(`keeps a deleted Item out after a page-one removal${added ? " following an addition" : ""}`, async () => {
      const env = await unlimited();
      const old = descending(500, 250);
      await bookmarkPages(pagesOf(old), "all", env);
      const current = added ? [post(600), ...old] : old;
      assert.deepEqual(await bookmarkPages(pagesOf(current), "page", env), [
        added ? "ok 1 0 0 stop" : "ok 0 0 0 stop",
      ]);
      await removeItem(descendingId(350));
      const reduced = current.filter((value) => value !== current[49]);
      assert.deepEqual(await bookmarkPages(pagesOf(reduced), "page", env), ["ok 0 0 0 stop"]);
      assert.equal(await idOf(postUrl(descendingId(350))), undefined);
    });
  }

  it("keeps the clean revision after the Instance refuses a page for lack of budget", async () => {
    await bookmarkPages([[post(0)]], "all");
    const before = await marker();
    const token = await makeToken(world.instance, 1, "limited");
    const env = world.env(world.address, token.value);
    const hex = await beginBookmarks(env);
    assert.equal(
      await run(["bookmarks-send", await ids([post(1)]), "page", hex], env),
      "ok 1 0 0 more",
    );
    assert.equal(
      await run(["bookmarks-send", await ids([post(2)]), "page", hex], env),
      "budget-spent",
    );
    assert.deepEqual(await marker(), before);
    assert.deepEqual(await bookmarkPages([[post(1)], [post(2)]]), [
      "ok 0 1 0 more",
      "ok 1 0 0 more",
    ]);
  });
});
