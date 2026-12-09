import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { bookmarkSync, descending, pagesOf } from "./bot-bookmark-sync-harness.ts";
import { ScriptWorld } from "./bot-script-world.ts";

describe("the Threadsift bot keeps a twenty-page bookmark window on a real Instance", () => {
  let world: ScriptWorld;
  beforeEach(async () => {
    world = await ScriptWorld.start();
  });
  afterEach(() => world.close());
  const { marker, bookmarkPages, unlimited } = bookmarkSync(() => world);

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
});
