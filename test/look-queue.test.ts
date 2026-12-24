import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { DATABASE_WRITE_DEADLINE_MS } from "../web/src/write-deadlines.ts";
import { controlDeadlines, installBrowser, settled, startWorld } from "./look-queue-browser.ts";
import {
  CACHE,
  cached,
  close,
  inTurn,
  open,
  opened,
  pick,
  picks,
  queueOf,
  shown,
  valuesSent,
} from "./look-queue-tabs.ts";
import { ENTRY_PREFIX, runIn, turns } from "./look-queue-world.ts";

describe("a Look choice of this browser", () => {
  let restoreBrowser: () => void;

  before(() => {
    restoreBrowser = installBrowser();
  });

  after(() => {
    restoreBrowser();
  });

  for (const picksThere of [false, true]) {
    it(`waits through a rollback and is sent after the upgrade, when the previous release ${picksThere ? "saved a choice of its own" : "only read the Instance"}`, async () => {
      const world = startWorld(1);
      world.rows.set("theme", "light");
      let tab = await opened(world);
      world.online = false;
      await picks(world, tab, { theme: "dark" });
      close(world, tab);
      world.server = "previous";
      world.online = true;
      tab = await opened(world, "previous");
      assert.equal(runIn(tab, cached).theme, "light");
      if (picksThere) await picks(world, tab, { theme: "sepia" });
      close(world, tab);
      world.server = "current";
      tab = open(world);
      assert.equal(shown(tab).theme, "dark");
      await settled();
      assert.equal(world.rows.get("theme"), "dark");
    });
  }

  for (const rows of [{}, { width: "wide" }]) {
    it(`fills an Instance with ${String(Object.keys(rows).length)} rows from the cache one setting at a time, although Theme fails`, async () => {
      const world = startWorld(3);
      world.server = "previous";
      world.store.set(
        CACHE,
        JSON.stringify({ style: "desk", theme: "dark", width: "narrow", images: "off" }),
      );
      for (const [key, value] of Object.entries(rows)) world.rows.set(key, value);
      world.fails.add("theme");
      const tab = await opened(world);
      assert.deepEqual(Object.fromEntries(world.rows), {
        width: "narrow",
        images: "off",
        ...rows,
      });
      assert.equal(shown(tab).width, world.rows.get("width"));
      assert.equal(shown(tab).style, "desk");
    });
  }

  it("waits when the previous Instance refuses the new Style, saves the Theme beside it, and is sent after the upgrade", async () => {
    const world = startWorld(4);
    world.server = "previous";
    const tab = await opened(world);
    await picks(world, tab, { style: "desk", theme: "dark" });
    assert.deepEqual(Object.fromEntries(world.rows), { theme: "dark" });
    assert.deepEqual(queueOf(tab).unsaved(), []);
    close(world, tab);
    world.server = "current";
    await opened(world);
    assert.equal(world.rows.get("style"), "desk");
  });

  it("removes the entries of the previous release unread and shows what the Instance holds", async () => {
    const world = startWorld(5);
    world.rows.set("theme", "light");
    let tab = await opened(world, "previous");
    world.online = false;
    await picks(world, tab, { theme: "dark" });
    close(world, tab);
    world.online = true;
    tab = await opened(world);
    assert.deepEqual([...world.store.keys()], [CACHE]);
    assert.equal(shown(tab).theme, "light");
    assert.equal(world.rows.get("theme"), "light");
  });

  for (const [first, second] of [
    ["5-1", "5-2"],
    ["5-2", "5-1"],
  ] as const) {
    it(`made at the same time as another is ordered by its random part, stored as ${first} then ${second}`, async () => {
      const world = startWorld(9);
      const values = { "5-1": "dark", "5-2": "sepia" };
      for (const operation of [first, second]) {
        const entry = `${ENTRY_PREFIX}theme.${operation}`;
        world.store.set(entry, values[operation]);
      }
      const tab = open(world);
      const entry = `${ENTRY_PREFIX}theme.5-2`;
      world.choices.push({ at: 0, tab, key: "theme", value: "sepia", entry });
      assert.equal(shown(tab).theme, "sepia");
      await settled();
      assert.deepEqual(valuesSent(world, "theme"), ["sepia"]);
      assert.deepEqual([...world.store.keys()], [CACHE]);
    });
  }

  it("reaches the Instance although another setting always fails, and the failing one is sent later", async () => {
    const world = startWorld(10);
    world.fails.add("theme");
    const tab = await opened(world);
    await picks(world, tab, { theme: "dark", width: "wide", images: "off", style: "field" });
    assert.deepEqual([...world.rows.keys()].toSorted(), ["images", "style", "width"]);
    assert.equal(shown(tab).theme, "dark");
    world.rows.set("theme", "light");
    close(world, tab);
    const next = await opened(world);
    assert.equal(runIn(next, cached).theme, "dark");
    world.fails.clear();
    await picks(world, next, { width: "narrow" });
    assert.equal(world.rows.get("theme"), "dark");
  });

  it("is saved after a request of another setting that hangs has reached its deadline", async () => {
    const world = startWorld(11);
    const deadlines = controlDeadlines();
    try {
      const [tab, other] = [await opened(world), await opened(world)];
      world.hangs.add("theme");
      await picks(world, tab, { theme: "dark" });
      deadlines.advance(1);
      await picks(world, other, { width: "wide" });
      assert.equal(world.rows.has("width"), false, "the hanging request still holds the lock");
      deadlines.advance(DATABASE_WRITE_DEADLINE_MS - 2);
      await settled();
      assert.equal(world.rows.has("width"), false, "the deadline has not passed");
      deadlines.advance(1);
      await settled();
      assert.equal(world.rows.get("width"), "wide");
      assert.equal(world.rows.has("theme"), false);
      world.hangs.clear();
      await picks(world, tab, { images: "off" });
      assert.equal(world.rows.get("theme"), "dark");
    } finally {
      deadlines.restore();
    }
  });

  it("stays in the cache when an older one is accepted after it was made", async () => {
    const world = startWorld(15);
    const tab = await opened(world);
    world.hangs.add("theme");
    await picks(world, tab, { theme: "dark" });
    await picks(world, tab, { theme: "sepia" });
    world.hangs.clear();
    await inTurn(Array.from({ length: 20 }), async () => {
      await turns(1, null);
      assert.equal(runIn(tab, cached).theme, "sepia");
    });
    await settled();
    assert.deepEqual(valuesSent(world, "theme"), ["dark", "sepia"]);
  });

  it("is sent although an earlier one with a time in the future is accepted after it was made", async () => {
    const world = startWorld(16);
    const entry = `${ENTRY_PREFIX}theme.8000000000000000-1`;
    world.store.set(entry, "dark");
    world.hangs.add("theme");
    const tab = open(world);
    world.choices.push({ at: 0, tab, key: "theme", value: "dark", entry });
    await settled();
    await picks(world, tab, { theme: "sepia" });
    world.hangs.clear();
    await settled();
    assert.deepEqual(valuesSent(world, "theme"), ["dark", "sepia"]);
    assert.equal(shown(tab).theme, "sepia");
  });

  for (const release of ["previous", "current"] as const) {
    it(`saved by a tab of the ${release} release while the first read of another tab is on its way is not replaced by that read`, async () => {
      const world = startWorld(18, release === "previous");
      world.rows.set("theme", "light");
      const other = await opened(world, release);
      world.hangs.add("read");
      const tab = await opened(world);
      await picks(world, other, { theme: "dark" });
      assert.equal(world.rows.get("theme"), "dark");
      world.hangs.clear();
      await settled();
      assert.equal(shown(tab).theme, "dark");
    });
  }

  it("without Web Locks is sent in the order of this tab", async () => {
    const world = startWorld(14, false);
    const tab = await opened(world);
    pick(world, tab, { theme: "dark" });
    await picks(world, tab, { theme: "sepia" });
    assert.equal(world.rows.get("theme"), "sepia");
  });

  it("made in this tab or another one during the first read is kept over the answer", async () => {
    const cases = [true, false].flatMap((locks) =>
      [true, false].flatMap((elsewhere) =>
        Array.from({ length: 12 }, (_, wait) => ({ locks, elsewhere, wait })),
      ),
    );
    await inTurn(cases, async ({ locks, elsewhere, wait }) => {
      const world = startWorld(wait, locks);
      world.rows.set("theme", "light");
      const other = await opened(world);
      const tab = open(world);
      await turns(wait, null);
      await picks(world, elsewhere ? other : tab, { theme: "dark" });
      assert.equal(shown(tab).theme, "dark");
      assert.equal(runIn(tab, cached).theme, "dark");
    });
  });
});
