import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { Instance } from "./instance.ts";
import { holdLibrary } from "./restore-fixtures.ts";

describe("the file cleanup keeps the reserved files of a Restore that holds the library", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start();
    holdLibrary(instance, "running", null);
    instance.database.exec(
      "insert into item_file_objects (id, restore_id, key, published, absent) values (?, 1, 'items/7/a.png', 0, 0)",
      "a".repeat(32),
    );
  });

  afterEach(() => instance.close());

  const reserved = () => instance.database.rowCount("item_file_objects");
  const cancelled = () => {
    instance.database.exec("update restores set state = 'cancelled', finished_at = 2 where id = 1");
  };

  const runningAgain = () => {
    instance.database.exec(
      "update restores set state = 'running', finished_at = null where id = 1",
    );
  };

  async function deletesOfCleanup(onDelete = () => {}): Promise<number> {
    const { db, files } = instance.core;
    let deletes = 0;

    await cleanFiles({
      db,
      files: {
        ...files,
        delete: async (keys) => {
          await files.delete(keys);
          deletes += 1;
          onDelete();
        },
      },
    });

    return deletes;
  }

  it("keeps a file reserved before its bytes arrive, and drops it once the Restore is over", async () => {
    assert.equal(await deletesOfCleanup(), 0);
    assert.equal(reserved(), 1);

    cancelled();
    assert.equal(await deletesOfCleanup(), 1);
    assert.equal(reserved(), 0);
  });

  it("keeps the reservation when a Restore takes the library during the cleanup", async () => {
    cancelled();

    assert.equal(await deletesOfCleanup(runningAgain), 1);
    assert.equal(reserved(), 1);
  });
});
