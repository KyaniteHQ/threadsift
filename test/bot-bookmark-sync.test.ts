import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { z } from "zod";

import { imports } from "../src/core/kernel/schema.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { makeToken } from "./token-budget-fixtures.ts";

const post = (n: number) => String(3_000_000_000 + n);
const descendingId = (n: number) => String(4_000_000_000 + n);
const descending = (start: number, length: number) =>
  Array.from({ length }, (_, index) => descendingId(start - index));

const Cursor = z.object({ cursor: z.string(), updatedAt: z.number() });
const Items = z.object({ items: z.array(z.object({ id: z.number(), originalUrl: z.string() })) });

const pagesOf = (list: readonly string[]) =>
  Array.from({ length: Math.ceil(list.length / 100) }, (_, n) =>
    list.slice(n * 100, n * 100 + 100),
  );
const postUrl = (id: string) => `https://x.com/i/status/${id}`;

describe("the Threadsift bot syncs synthetic bookmark pages into a real Instance", () => {
  let world: ScriptWorld;
  beforeEach(async () => {
    world = await ScriptWorld.start();
  });
  afterEach(() => world.close());
  const run = async (args: readonly string[], env = world.env()) =>
    (await world.folder.run(args, env)).word;
  const ids = (list: readonly string[]) =>
    world.folder.made("bookmarks", JSON.stringify({ ids: list }));
  const marker = () => world.instance.read("GET", "/api/imports/x-bookmarks-marker", Cursor);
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

  async function removeItem(id: string) {
    const item = await idOf(postUrl(id));
    assert.notEqual(item, undefined);
    assert.equal((await world.instance.send("DELETE", `/api/items/${String(item)}`)).status, 204);
  }
  async function unlimited() {
    const token = await makeToken(world.instance, null, "bookmark import");
    return world.env(world.address, token.value);
  }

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

  it("limits an ordinary sync to twenty pages", async () => {
    const env = await unlimited();
    const pages = pagesOf(descending(3000, 2100));
    const states = await bookmarkPages(pages, "page", env);
    assert.deepEqual(states, [
      ...Array.from({ length: 19 }, () => "ok 100 0 0 more"),
      "ok 100 0 0 limit",
    ]);
    assert.equal(
      (await marker()).cursor,
      pages
        .slice(0, 20)
        .map((p) => p.join(","))
        .join(";"),
    );
    assert.deepEqual(await bookmarkPages(pages, "page", env), ["ok 0 0 0 stop"]);
  });

  it("caps the stored window when Import all reads twenty-one pages", async () => {
    const env = await unlimited();
    const pages = pagesOf(descending(3000, 2100));
    assert.equal((await bookmarkPages(pages, "all", env)).length, 21);
    assert.equal(
      (await marker()).cursor,
      pages
        .slice(0, 20)
        .map((p) => p.join(","))
        .join(";"),
    );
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

  it("reserves the marker name and repairs a malformed historical cursor", async () => {
    const name = "x-bookmarks-marker";
    const response = await world.instance.send("POST", "/api/items/batch", {
      links: [{ url: postUrl(post(0)) }],
      import: { name, cursor: "invalid" },
    });
    assert.equal(response.status, 400);
    assert.match(response.body, /import\.name/u);
    assert.equal(await idOf(postUrl(post(0))), undefined);
    await world.instance.core.db
      .insert(imports)
      .values({ name, cursor: "invalid", createdAt: 1, updatedAt: 2 });
    assert.deepEqual(await bookmarkPages([[post(1)]]), ["ok 1 0 0 more"]);
    const stored = await marker();
    assert.equal(stored.cursor, post(1));
    assert.ok(stored.updatedAt > 2);
  });
});
