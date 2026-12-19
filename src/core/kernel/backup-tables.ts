import { OPEN_WORK_FIELDS } from "../contract/open-work.ts";
import type { BackupTable, Singleton } from "./backup-table-types.ts";
import { GITHUB_REPO_CELLS, HIGHLIGHT_CELLS, NOTE_CELLS } from "./restore-cell-schemas.ts";
import { DIGEST_CELLS, SUPPLIED_DIGEST_CELLS } from "./restore-digest-cells.ts";
import { ITEM_CELLS, X_AUTHOR_CELLS } from "./restore-item-cells.ts";
import { ITEM_REWRITES } from "./restore-rewrites.ts";
import { ITEM_RULE, THREAD_RULE, X_POST_RULE } from "./restore-rules.ts";

function ofItem(...columns: ReadonlyArray<string>): BackupTable {
  return { scope: "per-item", columns, leftOut: [] };
}

function subjectOfProposal(...columns: ReadonlyArray<string>): BackupTable {
  return { scope: "whole-table", columns: ["proposal_id", "kind", ...columns], leftOut: [] };
}

const DECLINED_PAIRS: BackupTable = {
  scope: "whole-table",
  columns: ["low_id", "high_id"],
  leftOut: [],
};

function oneRow(singleton: Singleton, ...columns: ReadonlyArray<string>): BackupTable {
  return { scope: "whole-table", columns, leftOut: [], singleton };
}

export const BACKUP_TABLES = {
  items: {
    scope: "per-item",
    columns: [
      "id",
      "source",
      "kind",
      "normalized_url",
      "original_url",
      "saved_at",
      "title",
      "author",
      "community",
      "fetched_at",
      "reason",
      "fetch_result",
      "post_text",
      "posted_at",
      "generation",
      "digest_marker",
      "topic_id",
      "reading_progress",
      "read_to_end",
      "resurfaced_on",
      "post_text_key",
      "article_words",
      "x_note",
    ],
    leftOut: ["added_by_token"],
    optional: OPEN_WORK_FIELDS,
    mustBeEmpty: true,
    rewrites: ITEM_REWRITES,
    cells: ITEM_CELLS,
    rule: ITEM_RULE,
    rebuiltInto: ["search_parts"],
  },
  item_aliases: ofItem("normalized_url", "address", "item_id"),
  github_repos: {
    scope: "per-item",
    columns: ["item_id", "description", "stars", "language", "license", "topics", "pushed_at"],
    leftOut: [],
    cells: GITHUB_REPO_CELLS,
  },
  threads: {
    ...ofItem(
      "item_id",
      "source",
      "generation",
      "reported",
      "archived_at",
      "linked_url",
      "post_link",
      "x_api_read",
    ),
    rule: THREAD_RULE,
  },
  thread_comments: {
    scope: "per-item",
    columns: [
      "item_id",
      "source",
      "generation",
      "position",
      "id",
      "parent_id",
      "depth",
      "kind",
      "author",
      "body",
      "score",
      "posted_at",
      "eligible",
      "by_author",
      "kept",
    ],
    leftOut: [],
  },
  x_posts: {
    ...ofItem("item_id", "id", "role", "position", "author", "posted_at", "start", "length"),
    rule: X_POST_RULE,
  },
  x_authors: {
    ...ofItem("item_id", "handle", "display_name", "picture_media_id"),
    cells: X_AUTHOR_CELLS,
  },
  media: ofItem(
    "id",
    "item_id",
    "kind",
    "role",
    "source_url",
    "final_url",
    "position",
    "outcome",
    "reason",
    "file_key",
    "content_type",
    "size",
    "alt",
    "width",
    "height",
  ),
  digests: {
    scope: "per-item",
    columns: [
      "id",
      "item_id",
      "title",
      "summary",
      "key_points",
      "comments_read",
      "task_id",
      "provider",
      "model",
      "generation",
      "created_at",
    ],
    leftOut: [],
    cells: DIGEST_CELLS,
  },
  supplied_digests: {
    scope: "per-item",
    columns: ["id", "item_id", "title", "topic", "tags", "summary", "key_points", "kept_comments"],
    leftOut: [],
    cells: SUPPLIED_DIGEST_CELLS,
  },
  item_tags: ofItem("item_id", "tag_id"),
  highlights: {
    scope: "per-item",
    columns: [
      "id",
      "item_id",
      "comment_id",
      "exact",
      "prefix",
      "suffix",
      "hint",
      "created_at",
      "status",
      "start",
    ],
    leftOut: [],
    cells: HIGHLIGHT_CELLS,
  },
  notes: {
    scope: "per-item",
    columns: ["item_id", "body", "revision", "created_at", "updated_at"],
    leftOut: [],
    cells: NOTE_CELLS,
  },
  related_items: ofItem("item_id", "related_id", "position", "reason"),
  ai_tasks: {
    scope: { carriedBy: "digests", column: "task_id" },
    columns: [
      "id",
      "kind",
      "inputs",
      "input_revision",
      "executor",
      "attempts",
      "deadline",
      "state",
      "result",
      "refusal",
      "status",
      "provider",
      "model",
      "item_id",
    ],
    leftOut: [
      "callback_hash",
      "job_id",
      "context",
      "sent_at",
      "answered_at",
      "answer_refusals",
      "purpose",
      "release",
    ],
  },
  topics: { scope: "whole-table", columns: ["id", "key", "name"], leftOut: [], mustBeEmpty: true },
  tags: { scope: "whole-table", columns: ["id", "key", "name"], leftOut: [], mustBeEmpty: true },
  topic_pages: {
    scope: "whole-table",
    columns: ["topic_id", "overview", "revision", "built_from", "failure", "updated_at"],
    leftOut: [],
  },
  topic_checks: {
    scope: "whole-table",
    columns: ["topic_id", "members", "checked_at"],
    leftOut: [],
  },
  log_entries: {
    scope: "whole-table",
    columns: [
      "id",
      "at",
      "action",
      "title",
      "path",
      "topic",
      "tags",
      "added",
      "removed",
      "picks",
      "item_id",
      "topic_id",
      "merged_from",
      "merged_into",
      "moved",
    ],
    leftOut: [],
    mustBeEmpty: true,
  },
  log_start: oneRow("keep", "id", "started_at"),
  proposals: {
    scope: "whole-table",
    columns: ["id", "kind", "reason", "state", "created_at"],
    leftOut: [],
    mustBeEmpty: true,
  },
  tag_merge_proposals: subjectOfProposal("from_tag_id", "into_tag_id"),
  topic_merge_proposals: subjectOfProposal("from_topic_id", "into_topic_id"),
  highlight_lost_proposals: subjectOfProposal("highlight_id"),
  overview_gap_proposals: subjectOfProposal("topic_id"),
  items_disagree_proposals: subjectOfProposal(
    "from_item_id",
    "into_item_id",
    "from_digest",
    "into_digest",
  ),
  declined_tag_pairs: DECLINED_PAIRS,
  declined_topic_pairs: DECLINED_PAIRS,
  pins: {
    scope: "whole-table",
    columns: ["id", "kind", "from_key", "from_name", "into_tag_id", "into_topic_id", "created_at"],
    leftOut: [],
    mustBeEmpty: true,
  },
  disagreement_pins: {
    scope: "whole-table",
    columns: [
      "id",
      "low_item_id",
      "high_item_id",
      "low_digest",
      "high_digest",
      "reason",
      "created_at",
    ],
    leftOut: [],
    mustBeEmpty: true,
  },
  imports: {
    scope: "whole-table",
    columns: ["name", "cursor", "created_at", "updated_at"],
    leftOut: [],
    mustBeEmpty: true,
  },
  reddit_settings: oneRow("reset", "id", "archive_fill"),
  catalog_version: oneRow("keep", "id", "version"),
} as const satisfies Readonly<Record<string, BackupTable>>;

export function backupTable(name: string): BackupTable {
  const listed = Object.entries(BACKUP_TABLES).find(([table]) => table === name)?.[1];

  if (listed === undefined) throw new Error(`${name} is not in the backup list`);

  return listed;
}
