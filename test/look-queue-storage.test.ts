import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { DATABASE_WRITE_DEADLINE_MS } from "../web/src/write-deadlines.ts";
import { controlDeadlines, installBrowser, settled, startWorld } from "./look-queue-browser.ts";
import { close, opened, pick, picks, queueOf, shown, valuesSent } from "./look-queue-tabs.ts";
import { entriesFor } from "./look-queue-world.ts";

describe("a Look choice that storage refuses", () => {
  let restoreBrowser: () => void;

  before(() => {
    restoreBrowser = installBrowser();
  });

  after(() => {
    restoreBrowser();
  });

  it("is accepted with full storage, and the older choice that waited is never sent", async () => {
    const world = startWorld(6);
    let tab = await opened(world);
    world.online = false;
    await picks(world, tab, { theme: "dark" });
    world.storage = "full";
    world.online = true;
    await picks(world, tab, { theme: "sepia" });
    assert.equal(world.rows.get("theme"), "sepia");
    assert.deepEqual(queueOf(tab).unsaved(), []);
    world.storage = "works";
    close(world, tab);
    tab = await opened(world);
    assert.deepEqual(valuesSent(world, "theme"), ["sepia"]);
    assert.equal(shown(tab).theme, "sepia");
  });

  it("is said to be not saved with full storage and no network, and is never sent later by itself", async () => {
    const world = startWorld(7);
    world.rows.set("theme", "light");
    let tab = await opened(world);
    world.storage = "full";
    world.online = false;
    await picks(world, tab, { theme: "sepia" });
    assert.deepEqual(queueOf(tab).unsaved(), ["theme"]);
    assert.equal(shown(tab).theme, "sepia");
    world.online = true;
    world.storage = "works";
    await picks(world, tab, { width: "wide" });
    assert.deepEqual(valuesSent(world, "theme"), []);
    assert.deepEqual(queueOf(tab).unsaved(), ["theme"]);
    close(world, tab);
    tab = await opened(world);
    assert.equal(shown(tab).theme, "light");
  });

  for (const storage of ["works", "full"] as const) {
    it(`of one tab gives way to a later one of another tab, when the storage of the first ${storage === "full" ? "is full" : "works"}`, async () => {
      const world = startWorld(8);
      const [one, other] = [await opened(world), await opened(world)];
      world.online = false;
      world.storage = storage;
      await picks(world, one, { theme: "dark" });
      world.storage = "works";
      world.online = true;
      await picks(world, other, { theme: "sepia" });
      await picks(world, one, { width: "wide" });
      assert.equal(world.rows.get("theme"), "sepia");
      assert.equal(shown(one).theme, "sepia");
      assert.deepEqual(queueOf(one).unsaved(), []);
    });
  }

  it("is shown, said to be not saved and never sent while storage is denied, and an older one that waited is never sent", async () => {
    const world = startWorld(12);
    const tab = await opened(world);
    world.online = false;
    await picks(world, tab, { theme: "dark" });
    world.online = true;
    world.storage = "denied";
    await picks(world, tab, { theme: "sepia" });
    assert.equal(shown(tab).theme, "sepia");
    assert.deepEqual(queueOf(tab).unsaved(), ["theme"]);
    assert.deepEqual(world.commits, []);
    world.storage = "works";
    assert.equal(shown(tab).theme, "sepia");
    await picks(world, tab, { width: "wide" });
    assert.deepEqual(valuesSent(world, "theme"), []);
    await picks(world, tab, { theme: "sepia" });
    assert.deepEqual(valuesSent(world, "theme"), ["sepia"]);
    assert.deepEqual(queueOf(tab).unsaved(), []);
  });

  it("does not keep a browser that always denies its storage from the look of the Instance", async () => {
    const world = startWorld(20);
    world.rows.set("theme", "sepia");
    world.storage = "denied";
    await opened(world);
    assert.ok(world.trace.includes('1 adopts {"theme":"sepia"}'));
  });

  it("is said to be not saved when storage and the previous Instance both refuse it", async () => {
    const world = startWorld(13);
    world.server = "previous";
    const tab = await opened(world);
    world.storage = "full";
    await picks(world, tab, { style: "desk" });
    assert.deepEqual(queueOf(tab).unsaved(), ["style"]);
    await picks(world, tab, { style: "marker" });
    world.server = "current";
    await picks(world, tab, { style: "field" });
    assert.deepEqual(queueOf(tab).unsaved(), []);
    assert.equal(world.rows.get("style"), "field");
  });

  it("replaces an older one that storage refuses to remove, and neither is sent until the older one is gone", async () => {
    const world = startWorld(18);
    let tab = await opened(world);
    world.online = false;
    await picks(world, tab, { theme: "dark" });
    world.stuck.add(entriesFor("theme")[0] ?? "");
    world.online = true;
    await picks(world, tab, { theme: "sepia" });
    assert.deepEqual(queueOf(tab).unsaved(), ["theme"]);
    close(world, tab);
    tab = await opened(world);
    assert.equal(shown(tab).theme, "sepia");
    assert.deepEqual(queueOf(tab).unsaved(), ["theme"]);
    assert.deepEqual(world.commits, []);
    world.stuck.clear();
    await picks(world, tab, { width: "wide" });
    assert.deepEqual(valuesSent(world, "theme"), ["sepia"]);
    assert.deepEqual(queueOf(tab).unsaved(), []);
    assert.deepEqual(entriesFor("theme"), []);
  });

  it("is not sent while storage refuses to read an older one, which never returns", async () => {
    const world = startWorld(18);
    const tab = await opened(world);
    world.online = false;
    await picks(world, tab, { theme: "dark" });
    const [older = ""] = entriesFor("theme");
    world.stuck.add(older);
    world.online = true;
    await picks(world, tab, { theme: "sepia" });
    pick(world, tab, { width: "wide" });
    const refusals = [false];
    world.refusesRead = (name) => name === older && (refusals.shift() ?? true);
    await settled();
    assert.deepEqual(valuesSent(world, "theme"), []);
    world.refusesRead = () => false;
    world.stuck.clear();
    await picks(world, tab, { width: "narrow" });
    assert.deepEqual(valuesSent(world, "theme"), ["sepia"]);
    assert.deepEqual(queueOf(tab).unsaved(), []);
    assert.deepEqual(entriesFor("theme"), []);
  });

  it("is said to be not saved when storage refuses to read it at its turn, and is sent at the next one", async () => {
    const world = startWorld(19);
    const held = Promise.withResolvers<void>();
    const tab = await opened(world);
    const holder = navigator.locks.request("threadsift.look", {}, () => held.promise);
    await picks(world, tab, { theme: "dark" });
    world.refusesRead = () => true;
    held.resolve();
    await holder;
    await settled();
    assert.deepEqual(world.commits, []);
    assert.deepEqual(queueOf(tab).unsaved(), ["theme"]);
    world.refusesRead = () => false;
    await picks(world, tab, { width: "wide" });
    assert.deepEqual(valuesSent(world, "theme"), ["dark"]);
    assert.deepEqual(queueOf(tab).unsaved(), []);
  });

  for (const storage of ["works", "full"] as const) {
    it(`is said to be not saved when the lock does not come within the write deadline and the storage ${storage === "full" ? "is full" : "works"}`, async () => {
      const world = startWorld(17);
      const deadlines = controlDeadlines();
      const held = Promise.withResolvers<void>();
      try {
        const tab = await opened(world);
        const holder = navigator.locks.request("threadsift.look", {}, () => held.promise);
        world.storage = storage;
        await picks(world, tab, { theme: "dark" });
        deadlines.advance(DATABASE_WRITE_DEADLINE_MS - 1);
        await settled();
        assert.deepEqual(queueOf(tab).unsaved(), []);
        deadlines.advance(1);
        await settled();
        assert.deepEqual(queueOf(tab).unsaved(), ["theme"]);
        held.resolve();
        await holder;
        await settled();
        assert.deepEqual(world.commits, []);

        const waited = storage === "works";

        await (waited ? opened(world) : picks(world, tab, { width: "wide" }));
        assert.deepEqual(valuesSent(world, "theme"), waited ? ["dark"] : []);
        assert.deepEqual(queueOf(tab).unsaved(), waited ? [] : ["theme"]);
      } finally {
        held.resolve();
        deadlines.restore();
      }
    });
  }
});
