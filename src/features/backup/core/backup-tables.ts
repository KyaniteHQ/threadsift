import { DIGEST_TAGS_MAX } from "../../../core/contract/digest-text.ts";
import { LIBRARY_LOG_ENTRY } from "../../../core/log/log-writes.ts";
import { ITEMS_TABLE } from "./backup-item-table.ts";
import { PROPOSAL_TABLES } from "./backup-proposal-tables.ts";
import type { BackupTable, Singleton } from "./backup-table-types.ts";
import {
  BOOKMARK_WINDOW_CELLS,
  GITHUB_REPO_CELLS,
  HIGHLIGHT_CELLS,
  LOG_ENTRY_CELLS,
  NOTE_CELLS,
  RELATED_CELLS,
  TOPIC_PAGE_CELLS,
} from "./restore-cell-schemas.ts";
import { DIGEST_CELLS, SUPPLIED_DIGEST_CELLS } from "./restore-digest-cells.ts";
import { DIGEST_X_POST_CELLS, X_AUTHOR_CELLS } from "./restore-item-cells.ts";
import { AI_TASK_REWRITES } from "./restore-rewrites.ts";
import {
  ALIAS_RULE,
  CATALOG_ENTRY_RULE,
  HIGHLIGHT_RULE,
  LOG_ENTRY_RULE,
  MEDIA_RULE,
  RELATED_RULE,
  THREAD_RULE,
  X_POST_RULE,
} from "./restore-rules.ts";

function ofItem(...columns: ReadonlyArray<string>): BackupTable {
  return { scope: "per-item", columns, leftOut: [] };
}

function oneRow(singleton: Singleton, ...columns: ReadonlyArray<string>): BackupTable {
  return { scope: "whole-table", columns, leftOut: [], singleton };
}

export const BACKUP_TABLES = {
  items: ITEMS_TABLE,
  item_aliases: { ...ofItem("normalized_url", "address", "item_id"), rule: ALIAS_RULE },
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
  media: {
    ...ofItem(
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
    rule: MEDIA_RULE,
  },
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
  digest_x_posts: { ...ofItem("item_id", "id"), cells: DIGEST_X_POST_CELLS },
  supplied_digests: {
    scope: "per-item",
    columns: ["id", "item_id", "title", "topic", "tags", "summary", "key_points", "kept_comments"],
    leftOut: [],
    cells: SUPPLIED_DIGEST_CELLS,
  },
  item_tags: { ...ofItem("item_id", "tag_id"), perItemMax: DIGEST_TAGS_MAX, orderedPerItem: true },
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
    rule: HIGHLIGHT_RULE,
  },
  notes: {
    scope: "per-item",
    columns: ["item_id", "body", "revision", "created_at", "updated_at"],
    leftOut: [],
    cells: NOTE_CELLS,
  },
  related_items: {
    ...ofItem("item_id", "related_id", "position", "reason"),
    cells: RELATED_CELLS,
    rule: RELATED_RULE,
  },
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
    rewrites: AI_TASK_REWRITES,
  },
  topics: {
    scope: "whole-table",
    columns: ["id", "key", "name"],
    leftOut: [],
    mustBeEmpty: true,
    rule: CATALOG_ENTRY_RULE,
  },
  tags: {
    scope: "whole-table",
    columns: ["id", "key", "name"],
    leftOut: [],
    mustBeEmpty: true,
    rule: CATALOG_ENTRY_RULE,
  },
  topic_pages: {
    scope: "whole-table",
    columns: ["topic_id", "overview", "revision", "built_from", "failure", "updated_at"],
    leftOut: [],
    cells: TOPIC_PAGE_CELLS,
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
    mustBeEmpty: LIBRARY_LOG_ENTRY,
    cells: LOG_ENTRY_CELLS,
    rule: LOG_ENTRY_RULE,
  },
  log_start: oneRow("keep", "id", "started_at"),
  ...PROPOSAL_TABLES,
  imports: {
    scope: "whole-table",
    columns: ["name", "cursor", "created_at", "updated_at"],
    leftOut: [],
    mustBeEmpty: true,
  },
  bookmark_window: {
    scope: "whole-table",
    columns: ["id", "pages", "created_at", "updated_at"],
    leftOut: [],
    mustBeEmpty: true,
    cells: BOOKMARK_WINDOW_CELLS,
  },
  reddit_settings: oneRow("reset", "id", "archive_fill"),
  catalog_version: oneRow("keep", "id", "version"),
} as const satisfies Readonly<Record<string, BackupTable>>;

export const CARRIED_TABLES = Object.entries(BACKUP_TABLES).flatMap(([table, spec]) =>
  spec.scope !== "per-item" && spec.scope !== "whole-table"
    ? [{ table, parent: spec.scope.carriedBy, column: spec.scope.column, columns: spec.columns }]
    : [],
);

export function backupTable(name: string): BackupTable {
  const listed = Object.entries(BACKUP_TABLES).find(([table]) => table === name)?.[1];

  if (listed === undefined) throw new Error(`${name} is not in the backup list`);

  return listed;
}
