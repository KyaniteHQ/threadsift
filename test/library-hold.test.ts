import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { libraryChanged, libraryRenamed } from "../src/core/library-hold/library-identity.ts";
import {
  heldBatch,
  isClosed,
  restoreHoldsLibrary,
  whileOpen,
} from "../src/core/library-hold/restore-hold.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { stagedRestore } from "./restore-fixtures.ts";

describe("the hold and the name of the library", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const restore = (id: number, state: "done" | "failed", wrote = false) => {
    stagedRestore(databaseOf(stored.file), {
      id,
      state,
      wrote,
      failure: state === "failed" ? "other-release" : null,
    });
  };

  it("counts only the newest Restore: one that failed after it wrote holds the library until a newer one ended", async () => {
    restore(1, "failed", true);
    assert.equal(await restoreHoldsLibrary(stored.db), true);
    assert.ok(isClosed(await whileOpen(() => heldBatch(stored.db, [libraryRenamed(stored.db)]))));

    restore(2, "done", true);
    assert.equal(await restoreHoldsLibrary(stored.db), false);

    restore(3, "failed");
    assert.equal(await restoreHoldsLibrary(stored.db), false, "a Restore that wrote nothing");
  });

  it("gives a restored library a new name", async () => {
    const rows = databaseOf(stored.file);
    const name = rows.libraryName();

    await libraryRenamed(stored.db);
    assert.equal(await libraryChanged(stored.db, name), true);
    assert.equal(await libraryChanged(stored.db, rows.libraryName()), false);
  });
});
