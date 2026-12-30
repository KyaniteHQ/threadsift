import { OPEN_WORK_FIELDS } from "../../../core/contract/open-work.ts";
import type { BackupTable } from "./backup-table-types.ts";
import { ITEM_CELLS } from "./restore-item-cells.ts";
import { ITEM_REWRITES } from "./restore-rewrites.ts";
import { ITEM_RULE } from "./restore-rules.ts";

export const ITEMS_TABLE = {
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
    "opened",
    "post_text_key",
    "x_note",
  ],
  leftOut: ["added_by_token", "reading_progress"],
  optional: OPEN_WORK_FIELDS,
  mustBeEmpty: true,
  rewrites: ITEM_REWRITES,
  cells: ITEM_CELLS,
  rule: ITEM_RULE,
  rebuiltInto: ["search_parts"],
} as const satisfies BackupTable;
