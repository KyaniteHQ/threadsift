import { count, normalizedId, readOnly } from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { rowsHash } from "./upgrade-rehearsal-compare.ts";

interface Reference {
  readonly name: string;
  readonly changed: string;
  readonly was: string;
  readonly now: string;
}

interface Proof {
  readonly files: string;
  readonly expected: string;
  readonly references: ReadonlyArray<Reference>;
}

const NORMALIZED_IDS: Proof = {
  files: "0013 rewrites",
  expected: "the normalized ones, by Item and position",
  references: [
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
  ],
};

const DIGEST_COLUMNS: Proof = {
  files: "0010 and 0011 move into columns",
  expected: "the AI task id and the stored JSON values, by Item",
  references: [
    {
      name: "Digest ids, Summaries, Key points and comment counts",
      changed:
        "SELECT count(*) AS n FROM digests WHERE json_type(digest, '$.commentsRead') = 'integer'",
      was: "SELECT item_id, task_id, json_extract(digest, '$.summary'), json_extract(digest, '$.keyPoints'), json_extract(digest, '$.commentsRead') FROM digests ORDER BY item_id",
      now: "SELECT item_id, id, summary, key_points, comments_read FROM digests ORDER BY item_id",
    },
  ],
};

const SENT_DIGESTS: Proof = {
  files: "0015 moves into supplied_digests",
  expected: "the stored JSON values, by Item",
  references: [
    {
      name: "Digests sent with a Paste",
      changed: "SELECT count(*) AS n FROM items WHERE pending_digest IS NOT NULL",
      was: "SELECT id, json_extract(pending_digest, '$.title'), json_extract(pending_digest, '$.topic'), json_extract(pending_digest, '$.tags'), json_extract(pending_digest, '$.summary'), json_extract(pending_digest, '$.keyPoints'), json_extract(pending_digest, '$.keptComments') FROM items WHERE pending_digest IS NOT NULL ORDER BY id",
      now: "SELECT item_id, title, topic, tags, summary, key_points, kept_comments FROM supplied_digests ORDER BY item_id",
    },
  ],
};

function proofFindings(
  { files, expected, references }: Proof,
  before: string,
  after: string,
): ReadonlyArray<Finding> {
  const found: Array<Finding> = [];

  for (const { name, changed, was, now } of references) {
    if (readOnly(before, (sqlite) => count(sqlite, changed)) === 0) {
      found.push({ code: "empty-proof", detail: `the seed holds no ${name} that ${files}` });
    }

    if (
      readOnly(before, (sqlite) => rowsHash(sqlite, was)) !==
      readOnly(after, (sqlite) => rowsHash(sqlite, now))
    ) {
      found.push({ code: "references", detail: `${name} are not ${expected}` });
    }
  }

  return found;
}

export function referenceFindings(before: string, after: string): ReadonlyArray<Finding> {
  return proofFindings(NORMALIZED_IDS, before, after);
}

export function digestFindings(before: string, after: string): ReadonlyArray<Finding> {
  return [DIGEST_COLUMNS, SENT_DIGESTS].flatMap((proof) => proofFindings(proof, before, after));
}
