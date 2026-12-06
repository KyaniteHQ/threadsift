import { PROPOSAL_REWRITES, type Rewrite } from "./restore-rewrites.ts";

type BackupScope =
  | "per-item"
  | "whole-table"
  | { readonly carriedBy: string; readonly column: string };

export type Singleton = "keep" | "reset";

export interface BackupTable {
  readonly scope: BackupScope;
  readonly columns: readonly string[];
  readonly leftOut: readonly string[];
  readonly singleton?: Singleton;
  readonly mustBeEmpty?: true;
  readonly rewrites?: Readonly<Record<string, Rewrite>>;
  readonly rebuiltInto?: readonly string[];
}

function subjectOfProposal(...columns: readonly string[]): BackupTable {
  return { scope: "whole-table", columns: ["proposal_id", "kind", ...columns], leftOut: [] };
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
      "digest_failure",
      "topic_id",
      "read_state",
      "reading_progress",
      "post_text_key",
      "article_words",
      "x_note",
    ],
    leftOut: ["pending_digest", "added_by_token", "digest_failed"],
    mustBeEmpty: true,
    rebuiltInto: ["search_parts"],
  },
  item_aliases: {
    scope: "per-item",
    columns: ["normalized_url", "address", "item_id"],
    leftOut: [],
  },
  github_repos: {
    scope: "per-item",
    columns: ["item_id", "description", "stars", "language", "license", "topics", "pushed_at"],
    leftOut: [],
  },
  threads: {
    scope: "per-item",
    columns: [
      "item_id",
      "source",
      "generation",
      "reported",
      "archived_at",
      "linked_url",
      "post_link",
      "follow_ups",
      "follow_up_ids",
      "x_api_read",
      "x_attribution",
    ],
    leftOut: [],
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
      "kept",
    ],
    leftOut: [],
  },
  media: {
    scope: "per-item",
    columns: [
      "id",
      "item_id",
      "kind",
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
    ],
    leftOut: [],
  },
  digests: {
    scope: "per-item",
    columns: [
      "item_id",
      "digest",
      "title",
      "topic",
      "task_id",
      "provider",
      "model",
      "generation",
      "created_at",
    ],
    leftOut: [],
  },
  item_tags: { scope: "per-item", columns: ["item_id", "tag_id"], leftOut: [] },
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
  },
  notes: {
    scope: "per-item",
    columns: ["item_id", "body", "revision", "created_at", "updated_at"],
    leftOut: [],
  },
  related_items: {
    scope: "per-item",
    columns: ["item_id", "related_id", "position", "reason"],
    leftOut: [],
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
    leftOut: ["callback_hash", "job_id", "context", "sent_at", "answered_at", "answer_refusals"],
  },
  topics: {
    scope: "whole-table",
    columns: ["id", "key", "name"],
    leftOut: [],
    mustBeEmpty: true,
  },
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
  log_start: {
    scope: "whole-table",
    columns: ["id", "started_at"],
    leftOut: [],
    singleton: "keep",
  },
  proposals: {
    scope: "whole-table",
    columns: [
      "id",
      "kind",
      "reason",
      "state",
      "created_at",
      "cursor",
      "moved",
      "unit_revision",
      "failed_runs",
    ],
    leftOut: [],
    mustBeEmpty: true,
    rewrites: PROPOSAL_REWRITES,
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
  pins: {
    scope: "whole-table",
    columns: [
      "id",
      "kind",
      "from_key",
      "from_name",
      "into_tag_id",
      "into_topic_id",
      "created_at",
      "from_item_id",
      "into_item_id",
      "from_digest",
      "into_digest",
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
  reddit_settings: {
    scope: "whole-table",
    columns: ["id", "archive_fill"],
    leftOut: [],
    singleton: "reset",
  },
  catalog_version: {
    scope: "whole-table",
    columns: ["id", "version"],
    leftOut: [],
    singleton: "keep",
  },
} as const satisfies Readonly<Record<string, BackupTable>>;

export function backupTable(name: string): BackupTable {
  const listed = Object.entries(BACKUP_TABLES).find(([table]) => table === name)?.[1];

  if (listed === undefined) throw new Error(`${name} is not in the backup list`);

  return listed;
}
