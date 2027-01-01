import { DIGEST_TAGS_MAX } from "../../../core/contract/digest-text.ts";
import { ITEMS_TABLE } from "./backup-item-table.ts";
import type { BackupTable } from "./backup-table-types.ts";
import {
  BOOKMARK_WINDOW_CELLS,
  GITHUB_REPO_CELLS,
  HIGHLIGHT_CELLS,
  NOTE_CELLS,
  RELATED_CELLS,
  WAITING_LINK_CELLS,
} from "./restore-cell-schemas.ts";
import { DIGEST_CELLS, SUPPLIED_DIGEST_CELLS } from "./restore-digest-cells.ts";
import { DIGEST_X_POST_CELLS, X_AUTHOR_CELLS } from "./restore-item-cells.ts";
import {
  ALIAS_RULE,
  CATALOG_ENTRY_RULE,
  HIGHLIGHT_RULE,
  MEDIA_RULE,
  RELATED_RULE,
  X_POST_RULE,
} from "./restore-rules.ts";

function ofItem(...columns: ReadonlyArray<string>): BackupTable {
  return { scope: "per-item", columns, leftOut: [] };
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
  threads: ofItem("item_id", "source", "generation", "reported"),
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
      "role",
      "source_url",
      "position",
      "outcome",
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
      "key_points",
      "from_comments",
      "comments_read",
      "generation",
      "created_at",
      "language",
      "post_language",
    ],
    leftOut: [],
    cells: DIGEST_CELLS,
  },
  digest_x_posts: { ...ofItem("item_id", "id"), cells: DIGEST_X_POST_CELLS },
  supplied_digests: {
    scope: "per-item",
    columns: ["id", "item_id", "title", "topic", "tags", "key_points", "kept_comments"],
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
      "note",
      "note_revision",
    ],
    leftOut: [],
    cells: HIGHLIGHT_CELLS,
    rule: HIGHLIGHT_RULE,
  },
  notes: {
    scope: "per-item",
    columns: ["item_id", "body", "revision", "updated_at"],
    leftOut: [],
    cells: NOTE_CELLS,
  },
  related_items: {
    ...ofItem("item_id", "related_id", "position", "reason", "reason_outdated"),
    cells: RELATED_CELLS,
    rule: RELATED_RULE,
  },
  topics: {
    scope: "whole-table",
    columns: ["id", "key", "name"],
    leftOut: [],
    clearedAtStart: true,
    rule: CATALOG_ENTRY_RULE,
  },
  tags: {
    scope: "whole-table",
    columns: ["id", "key", "name"],
    leftOut: [],
    clearedAtStart: true,
    rule: CATALOG_ENTRY_RULE,
  },
  imports: {
    scope: "whole-table",
    columns: ["name", "cursor", "updated_at"],
    leftOut: [],
    clearedAtStart: true,
  },
  bookmark_window: {
    scope: "whole-table",
    columns: ["id", "pages", "updated_at"],
    leftOut: [],
    clearedAtStart: true,
    cells: BOOKMARK_WINDOW_CELLS,
  },
  waiting_links: {
    scope: "whole-table",
    columns: [
      "normalized_url",
      "typed_url",
      "state",
      "day_started_at",
      "last_tried_at",
      "leads_to",
    ],
    leftOut: ["next_try_at", "claim", "added_by_token"],
    mustBeEmpty: true,
    cells: WAITING_LINK_CELLS,
  },
} as const satisfies Readonly<Record<string, BackupTable>>;

export function backupTable(name: string): BackupTable {
  const listed = Object.entries(BACKUP_TABLES).find(([table]) => table === name)?.[1];

  if (listed === undefined) throw new Error(`${name} is not in the backup list`);

  return listed;
}
