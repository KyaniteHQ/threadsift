import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { BookmarkWindowStateSchema } from "../src/core/contract/import-contract.ts";
import { Instance } from "./instance.ts";

const PATH = "/api/imports/x-bookmarks-marker";

describe("the window of bookmarks that a run has read", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("is saved only over the one that the run started from", async () => {
    const save = async (cursor: string, previousUpdatedAt: number | null) =>
      (await instance.send("PUT", PATH, { cursor, previousUpdatedAt })).status;
    const saved = () => instance.read("GET", PATH, BookmarkWindowStateSchema);

    assert.equal((await instance.send("GET", PATH)).status, 404);
    assert.equal(await save("3,2;1", null), 204);

    const first = await saved();

    assert.equal(first.cursor, "3,2;1");
    assert.equal(await save("9", null), 409);
    assert.equal(await save("4,3;2", first.updatedAt), 204);
    assert.equal(await save("9", first.updatedAt), 409);

    const second = await saved();

    assert.equal(second.cursor, "4,3;2");
    assert.ok(second.updatedAt > first.updatedAt);
  });
});
