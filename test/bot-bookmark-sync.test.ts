import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { ScriptWorld } from "./bot-script-world.ts";
import { makeToken } from "./token-budget-fixtures.ts";

const post = (n: number) => String(3_000_000_000 + n);
const descending = (start: number, length: number) =>
  Array.from({ length }, (_, index) => String(4_000_000_000 + start - index));

const Cursor = z.object({ cursor: z.string() });
const Items = z.object({ items: z.array(z.object({ id: z.number(), originalUrl: z.string() })) });

describe("the Threadsift bot syncs synthetic bookmark pages into a real Instance", () => {
  let world: ScriptWorld;
  before(async () => {
    world = await ScriptWorld.start();
  });
  after(() => world.close());
  const run = async (args: readonly string[], env = world.env()) =>
    (await world.folder.run(args, env)).word;
  const ids = (list: readonly string[]) =>
    world.folder.made("bookmarks", JSON.stringify({ ids: list }));
  const marker = async () =>
    (await world.instance.read("GET", "/api/imports/x-bookmarks-marker", Cursor)).cursor;
  const idOf = async (url: string) =>
    (
      await world.instance.read("GET", `/api/items?url=${encodeURIComponent(url)}`, Items)
    ).items.find((item) => item.originalUrl === url)?.id;
  async function beginBookmarks(env = world.env()) {
    const hex = (await run(["mark"])).slice("TS_".length);
    assert.equal(await run(["bookmarks-cursor", hex], env), "ok");
    return hex;
  }

  async function bookmarkPages(
    pages: readonly (readonly string[])[],
    mode = "page",
    env = world.env(),
  ) {
    const hex = await beginBookmarks(env);
    const results: string[] = [];
    async function visit(index: number): Promise<void> {
      const page = pages[index];
      if (!page) return;
      const result = await run(["bookmarks-send", await ids(page), mode, hex], env);
      assert.match(result, /^ok /u);
      results.push(result);
      if (result.endsWith(" more")) await visit(index + 1);
    }
    await visit(0);
    assert.equal(await run(["bookmarks-finish", hex], env), "ok");
    return results;
  }

  it("upgrades at the v15 stop position, saves Q1 and Q2 behind a re-added bookmark, and keeps a deleted Item out of every send", async () => {
    const old = [5, 4, 3, 2, 1].map((n) => post(n));
    const moved = [5, 7, 6, 4, 3].map((n) => post(n));
    const url = (n: number) => `https://x.com/i/status/${post(n)}`;
    assert.equal(await run(["bookmarks-send", await ids(old), "cursor"]), "ok 5 0 0");
    const deleted = await idOf(url(4));
    assert.notEqual(deleted, undefined);
    assert.equal(
      (await world.instance.send("DELETE", `/api/items/${String(deleted)}`)).status,
      204,
    );
    const interrupted = await beginBookmarks();
    assert.equal(
      await run(["bookmarks-send", await ids([post(8), ...old]), "page", interrupted]),
      "ok 1 0 0 stop",
    );
    assert.notEqual(await idOf(url(8)), undefined);
    assert.equal(await idOf(url(4)), undefined);
    assert.deepEqual(await bookmarkPages([old, [post(0)]]), ["ok 0 0 0 stop"]);
    assert.equal(await marker(), old.join(","));
    assert.deepEqual(await bookmarkPages([moved, [post(2)]]), ["ok 2 0 0 stop"]);
    assert.notEqual(await idOf(url(6)), undefined);
    assert.notEqual(await idOf(url(7)), undefined);
    assert.equal(await idOf(url(4)), undefined);
    assert.deepEqual(await bookmarkPages([moved, [post(2)]]), ["ok 0 0 0 stop"]);
    assert.deepEqual(await bookmarkPages([[7, 6, 4, 3, 2].map((n) => post(n)), [post(1)]]), [
      "ok 0 1 0 stop",
    ]);
    assert.equal(await idOf(url(4)), undefined);
    const newestFirst = [10, 9, 7, 6, 4].map((n) => post(n));
    assert.deepEqual(await bookmarkPages([newestFirst, [post(3)]]), ["ok 2 0 0 stop"]);
    assert.notEqual(await idOf(url(9)), undefined);
    assert.notEqual(await idOf(url(10)), undefined);
  });

  it("reads beyond two re-added bookmarks ahead of 99 new ones and stops on a known last id at the post-id page boundary", async () => {
    const token = await makeToken(world.instance, null, "bookmark import");
    const scan = (pages: readonly (readonly string[])[], mode = "page") =>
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

  it("keeps the clean window after a refused page, an unfinished run or a late marker write", async () => {
    await bookmarkPages([["4999999998"]], "all");
    const previous = await marker();
    const early = await beginBookmarks();
    const late = await beginBookmarks();
    assert.equal(await run(["bookmarks-send", await ids(["invalid"]), "page", early]), "bad-input");
    assert.equal(await marker(), previous);
    const fresh = ["4999999999"];
    assert.equal(await run(["bookmarks-send", await ids(fresh), "page", early]), "ok 1 0 0 more");
    assert.equal(await marker(), previous);
    assert.equal(await run(["bookmarks-finish", early]), "ok");
    assert.equal(await run(["bookmarks-finish", late]), "closed");
    assert.equal(await marker(), fresh[0]);
  });
});
