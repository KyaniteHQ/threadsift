import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteDeleteBase } from "drizzle-orm/sqlite-core";
import { it } from "vitest";
import { z } from "zod";

import { together } from "../src/core/library-hold/change.ts";
import { postDataWithdrawn } from "../src/features/x/core/x-check-withdraw.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";

const REMOVED = [
  "ai_tasks",
  "digests",
  "disagreement_pins",
  "highlights",
  "item_tags",
  "items_disagree_proposals",
  "log_entries",
  "media",
  "pending_pages",
  "related_items",
  "search_parts",
  "supplied_digests",
  "thread_comments",
  "threads",
  "x_authors",
  "x_posts",
  "x_verifications",
];

const REMOVED_WITH_PARENT = [
  { child: "digest_x_posts", parent: "digests" },
  { child: "highlight_lost_proposals", parent: "highlights" },
];

const KEPT = {
  github_repos: "holds facts of a GitHub address, never of an X post",
  item_aliases: "holds addresses the owner saved",
  item_revisions: "holds counters",
  jobs: "closed in place",
  notes: "written by the owner",
  x_api_item_spend: "holds what the X API cost",
};

const ReferenceSchema = z.object({
  child: z.string(),
  parent: z.string(),
  onDelete: z.string(),
});

type Reference = z.infer<typeof ReferenceSchema>;

function tablesUnderItems(references: ReadonlyArray<Reference>): ReadonlySet<string> {
  const found = new Set(["items"]);

  for (const parent of found) {
    for (const { child } of references.filter((reference) => reference.parent === parent)) {
      found.add(child);
    }
  }

  found.delete("items");

  return found;
}

it("removes or names every table with rows of an Item when its X post is withdrawn", () => {
  using instance = instanceDatabase();
  const references = databaseOf(instance.file).rows(
    ReferenceSchema,
    `select child.name as child, reference."table" as parent, reference.on_delete as onDelete
     from sqlite_master child, pragma_foreign_key_list(child.name) reference
     where child.type = 'table'`,
  );
  const { before, writes } = together(postDataWithdrawn(instance.db, 1, "absent", 0));
  const deletes = [...before, ...writes].flatMap((write) =>
    is(write, SQLiteDeleteBase) ? [write.toSQL().sql] : [],
  );

  assert.deepEqual(
    [...tablesUnderItems(references)].toSorted(),
    [...REMOVED, ...REMOVED_WITH_PARENT.map(({ child }) => child), ...Object.keys(KEPT)].toSorted(),
  );

  for (const table of REMOVED) {
    assert.ok(
      deletes.some((statement) => statement.startsWith(`delete from "${table}" where`)),
      `No statement deletes from ${table}`,
    );
  }

  for (const { child, parent } of REMOVED_WITH_PARENT) {
    assert.ok(REMOVED.includes(parent));
    assert.ok(
      references.some(
        (reference) =>
          reference.child === child &&
          reference.parent === parent &&
          reference.onDelete === "CASCADE",
      ),
      `${child} does not go with ${parent}`,
    );
  }
});
