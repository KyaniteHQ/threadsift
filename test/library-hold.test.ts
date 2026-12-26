import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";

import { DAY_MS } from "../src/core/contract/time-units.ts";
import {
  libraryChanged,
  libraryRenamed,
  markedNoOlder,
} from "../src/core/library-hold/library-identity.ts";
import {
  heldBatch,
  isClosed,
  restoreHoldsLibrary,
  whileOpen,
} from "../src/core/library-hold/restore-hold.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

describe("the hold and the name of the library", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const restore = (id: number, state: string, wrote = 0) => {
    databaseOf(stored.file).exec(
      "insert into restores (id, state, phase, wrote, failure, bytes, parts, part_bytes, created_at, updated_at, finished_at) values (?, ?, 'tables', ?, ?, 1, 1, 1, 1, 1, ?)",
      id,
      state,
      wrote,
      state === "failed" ? "other-release" : null,
      state === "done" ? 1 : null,
    );
  };

  it("counts only the newest Restore: one that failed after it wrote holds the library until a newer one ended", async () => {
    restore(1, "failed", 1);
    assert.equal(await restoreHoldsLibrary(stored.db), true);
    assert.ok(isClosed(await whileOpen(() => heldBatch(stored.db, [libraryRenamed(stored.db)]))));

    restore(2, "done", 1);
    assert.equal(await restoreHoldsLibrary(stored.db), false);

    restore(3, "failed");
    assert.equal(await restoreHoldsLibrary(stored.db), false, "a Restore that wrote nothing");
  });

  it("gives a restored library a new name and looks for an older Item again on the same day", async () => {
    const rows = databaseOf(stored.file);
    const marked = () =>
      rows.count("select coalesce(no_older_on, 0) as n from database_identity where id = 1");
    const name = rows.libraryName();

    await markedNoOlder(stored.db, 2 * DAY_MS, sql`1`);
    await markedNoOlder(stored.db, DAY_MS, sql`1`);
    assert.equal(marked(), 2 * DAY_MS, "an earlier day");

    await storedItem(stored.db);
    await libraryRenamed(stored.db);
    assert.equal(marked(), 0);
    assert.equal(await libraryChanged(stored.db, name), true);
    assert.equal(await libraryChanged(stored.db, rows.libraryName()), false);
  });
});
