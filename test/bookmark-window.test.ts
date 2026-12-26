import assert from "node:assert/strict";

import { it } from "vitest";

import { BookmarkWindowWrite } from "../src/core/contract/import-contract.ts";
import {
  readBookmarkWindow,
  saveBookmarkWindow,
} from "../src/features/paste/core/bookmark-window.ts";
import { instanceDatabase } from "./instance-database.ts";

it("the window of read bookmarks is saved only over the one that the run has read", async () => {
  using stored = instanceDatabase();
  const { db } = stored;
  const save = (cursor: string, previousUpdatedAt: number | null) =>
    saveBookmarkWindow(
      db,
      BookmarkWindowWrite.parse({ cursor, previousUpdatedAt }).cursor,
      previousUpdatedAt,
    );
  const saved = async () => {
    const window = await readBookmarkWindow(db);

    assert.ok(window !== undefined);

    return window;
  };

  assert.equal(await readBookmarkWindow(db), undefined);
  assert.equal(await save("3,2;1", null), "saved");

  const first = await saved();

  assert.equal(first.cursor, "3,2;1");
  assert.equal(await save("9", null), "stale");
  assert.equal(await save("4,3;2", first.updatedAt), "saved");
  assert.equal(await save("9", first.updatedAt), "stale");

  const second = await saved();

  assert.equal(second.cursor, "4,3;2");
  assert.ok(second.updatedAt > first.updatedAt);
});
