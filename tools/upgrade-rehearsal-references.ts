import { count, normalizedId, readOnly } from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { rowsHash } from "./upgrade-rehearsal-compare.ts";

const REFERENCES = [
  {
    name: "thread comment ids and parents",
    changed: "SELECT count(*) AS n FROM reddit_comments WHERE id GLOB '[tT]1_*'",
    was: `SELECT item_id, generation, position, ${normalizedId("id")}, ${normalizedId("parent_id")} FROM reddit_comments ORDER BY 1, 2, 3`,
    now: "SELECT item_id, generation, position, id, parent_id FROM thread_comments ORDER BY 1, 2, 3",
  },
  {
    name: "Highlight comment ids",
    changed: "SELECT count(*) AS n FROM highlights WHERE comment_id GLOB '[tT]1_*'",
    was: `SELECT id, item_id, ${normalizedId("comment_id")} FROM highlights ORDER BY id`,
    now: "SELECT id, item_id, comment_id FROM highlights ORDER BY id",
  },
  {
    name: "Kept comment ids of Digests",
    changed:
      "SELECT count(*) AS n FROM digests, json_each(digests.digest, '$.keptComments') WHERE value GLOB '[tT]1_*'",
    was: `SELECT item_id, (SELECT json_group_array(${normalizedId("value")}) FROM json_each(digests.digest, '$.keptComments')) FROM digests ORDER BY item_id`,
    now: "SELECT item_id, (SELECT json_group_array(value) FROM json_each(digests.digest, '$.keptComments')) FROM digests ORDER BY item_id",
  },
];

export function referenceFindings(before: string, after: string): ReadonlyArray<Finding> {
  const found: Array<Finding> = [];

  for (const { name, changed, was, now } of REFERENCES) {
    if (readOnly(before, (sqlite) => count(sqlite, changed)) === 0) {
      found.push({ code: "empty-proof", detail: `the seed holds no ${name} that 0013 rewrites` });
    }

    if (
      readOnly(before, (sqlite) => rowsHash(sqlite, was)) !==
      readOnly(after, (sqlite) => rowsHash(sqlite, now))
    ) {
      found.push({
        code: "references",
        detail: `${name} are not the normalized ones, by Item and position`,
      });
    }
  }

  return found;
}
