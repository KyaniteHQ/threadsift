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

  it("upgrades at the v15 stop position", async () => {
    const old = descending(5, 5);
    assert.equal(await run(["bookmarks-send", await ids(old), "cursor"]), "ok 5 0 0");
    await removeItem(descendingId(4));
    const first = [post(8), ...old];
    assert.deepEqual(await bookmarkPages([first, [post(0)]]), ["ok 1 0 0 stop"]);
    assert.equal((await marker()).cursor, first.join(","));
    assert.equal(await idOf(postUrl(descendingId(4))), undefined);
  });

  it("saves Q1 and Q2 behind a re-added bookmark", async () => {
    const old = [5, 4, 3, 2, 1].map((n) => post(n));
    await bookmarkPages([old], "all");
    const moved = [5, 7, 6, 4, 3].map((n) => post(n));
    assert.deepEqual(await bookmarkPages([moved]), ["ok 2 0 0 stop"]);
    assert.notEqual(await idOf(postUrl(post(6))), undefined);
    assert.notEqual(await idOf(postUrl(post(7))), undefined);
  });

  for (const added of [false, true]) {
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

  it("recognizes a single removal from a one-page upgrade window", async () => {
    const old = descending(100, 4);
    await bookmarkPages([old], "all");
    const next = [descendingId(100), ...descending(98, 2), post(7)];
    assert.deepEqual(await bookmarkPages([next, [post(6)]]), ["ok 1 0 0 stop"]);
  });

  it("sends a repeated id only once within a page", async () => {
    assert.deepEqual(await bookmarkPages([[post(1), post(1)]]), ["ok 1 0 0 more"]);
  });

  it("sends a repeated id only once across pages", async () => {
    assert.deepEqual(await bookmarkPages([[post(1)], [post(1), post(2)]]), [
      "ok 1 0 0 more",
      "ok 1 0 0 more",
    ]);
  });

  it("reads beyond two re-added bookmarks ahead of 99 new ones and stops on a known last id at the post-id page boundary", async () => {
    const token = await makeToken(world.instance, null, "bookmark import");
    const scan = (pages: ReadonlyArray<ReadonlyArray<string>>, mode = "page") =>
      bookmarkPages(pages, mode, world.env(world.address, token.value));
    const old = descending(500, 100);
    const added = descending(900, 99);
    assert.deepEqual(await scan([old], "all"), ["ok 100 0 0 more"]);
    const first = [...old.slice(1, 3), ...added.slice(0, 98)];
    const second = [...added.slice(98), ...old.slice(0, 1), ...old.slice(3)];
    assert.deepEqual(await scan([first, second, descending(400, 1)]), [
      "ok 98 0 0 more",
      "ok 1 0 0 stop",
    ]);
    assert.notEqual(await idOf("https://x.com/i/status/4000000802"), undefined);
    const short = descending(901, 1);
    assert.deepEqual(await scan([short, second]), ["ok 1 0 0 more", "ok 0 0 0 stop"]);
    assert.deepEqual(await scan([short, second]), ["ok 0 0 0 stop"]);
    assert.deepEqual(await scan([old], "all"), ["ok 0 100 0 more"]);
    const byId = [...descending(1100, 99), ...old.slice(0, 1)];
    assert.deepEqual(await scan([byId, old.slice(1)]), ["ok 99 0 0 stop"]);
    const older = descending(1, 1);
    assert.deepEqual(await scan([byId, older]), ["ok 0 0 0 stop"]);
    assert.deepEqual(await scan([byId, older], "all"), ["ok 0 100 0 more", "ok 1 0 0 more"]);
  });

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

  it("keeps the clean revision on an empty first read in either mode", async () => {
    await bookmarkPages([[post(0)]], "all");
    const before = await marker();
    assert.deepEqual(await bookmarkPages([], "page"), []);
    assert.deepEqual(await marker(), before);
    assert.deepEqual(await bookmarkPages([], "all"), []);
    assert.deepEqual(await marker(), before);
  });

  it("rejects a late finish with a stale revision", async () => {
    const early = await beginBookmarks();
    const late = await beginBookmarks();
    assert.equal(
      await run(["bookmarks-send", await ids([post(1)]), "page", early]),
      "ok 1 0 0 more",
    );
    assert.equal(
      await run(["bookmarks-send", await ids([post(2)]), "page", late]),
      "ok 1 0 0 more",
    );
    assert.equal(await run(["bookmarks-finish", early]), "ok");
    assert.equal(await run(["bookmarks-finish", late]), "closed");
    assert.equal((await marker()).cursor, post(1));
  });

  it("reserves the marker name and refuses a window that is no window", async () => {
    const name = "x-bookmarks-marker";
    const response = await world.instance.send("POST", "/api/items/batch", {
      links: [{ url: postUrl(post(0)) }],
      import: { name, cursor: "invalid" },
    });
    assert.equal(response.status, 400);
    assert.match(response.body, /import\.name/u);
    assert.equal(await idOf(postUrl(post(0))), undefined);
    const insert = (id: number, pages: string) => {
      world.instance.database.exec(
        "insert into bookmark_window (id, pages, created_at, updated_at) values (?, ?, 1, 2)",
        id,
        pages,
      );
    };
    for (const pages of [
      "invalid",
      "-",
      "",
      "1,,2",
      ";1",
      "1,",
      "1;;2",
      Array.from({ length: 21 }, () => "1").join(";"),
    ]) {
      assert.throws(() => {
        insert(1, pages);
      }, /CHECK constraint failed: bookmark_window_pages/u);
    }
    assert.throws(() => {
      insert(2, "1");
    }, /CHECK constraint failed: bookmark_window_is_one_row/u);
    assert.equal((await world.instance.send("GET", "/api/imports/x-bookmarks-marker")).status, 404);
    assert.deepEqual(await bookmarkPages([[post(1)]]), ["ok 1 0 0 more"]);
    assert.equal((await marker()).cursor, post(1));
  });
});
