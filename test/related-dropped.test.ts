import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { commit } from "../src/core/library-hold/change.ts";
import { jobs, relatedItems } from "../src/core/schema/schema.ts";
import { vaultSettings } from "../src/core/schema/vault-tables.ts";
import {
  relatedAroundItemsDropped,
  relatedOfItemsDropped,
  relatedWithdrawn,
} from "../src/features/related/core/related-links-dropped.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const LinkSchema = z.object({ link: z.string() });

describe("the Related Items that go when an Item changes", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(async () => {
    stored = instanceDatabase();

    const { db } = stored;

    await db.insert(vaultSettings).values({ id: 1, mode: "folder", folder: "/vault" });

    for (const id of [1, 2, 3, 4]) {
      await storedItem(db, { id });
      await db.insert(jobs).values({
        kind: "related_pick",
        itemId: id,
        state: "queued",
        attempts: 0,
        staleRequeues: 0,
        nextAttemptAt: 0,
      });
    }

    await db.insert(relatedItems).values(
      [
        [1, 2],
        [2, 1],
        [2, 3],
        [3, 1],
        [4, 3],
      ].map(([itemId = 0, relatedId = 0], position) => ({
        itemId,
        relatedId,
        position: position % 5,
        reason: "Both are about stars.",
      })),
    );
    databaseOf(stored.file).exec("delete from mirror_notes");
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const listed = (query: string) =>
    databaseOf(stored.file)
      .rows(LinkSchema, query)
      .map(({ link }) => link);

  const state = () => ({
    links: listed("select item_id || ' to ' || related_id as link from related_items order by 1"),
    picks: listed("select item_id || '' as link from jobs where state <> 'done' order by 1"),
    notes: listed("select subject_key || '' as link from mirror_notes order by 1"),
  });

  it("are its own when only its picks are outdated", async () => {
    await commit(stored.db, { related: relatedOfItemsDropped(stored.db, sql`select 1`) });

    assert.deepEqual(state(), {
      links: ["2 to 1", "2 to 3", "3 to 1", "4 to 3"],
      picks: ["2", "3", "4"],
      notes: ["1"],
    });
  });

  it("are its own and the links to it when it moves, and the Items that lost one get no pick of before", async () => {
    await commit(stored.db, { related: relatedAroundItemsDropped(stored.db, sql`select 1`) });

    assert.deepEqual(state(), {
      links: ["2 to 3", "4 to 3"],
      picks: ["4"],
      notes: ["1", "2", "3"],
    });
  });

  it("are its own and the links to it when its post is withdrawn", async () => {
    await commit(stored.db, { related: relatedWithdrawn(stored.db, 1) });

    const { links, picks } = state();

    assert.deepEqual(links, ["2 to 3", "4 to 3"]);
    assert.deepEqual(picks, ["2", "3", "4"]);
  });
});
