import { z } from "zod";

import { CATALOG_KEY_MAX } from "../../../core/contract/catalog-key-limit.ts";
import { catalogKey } from "../../../core/contract/catalog-key.ts";
import { keptInName } from "../../../core/contract/digest-text.ts";
import { KINDS, SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import { isRedditShareLink } from "../../../core/contract/links.ts";
import {
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { isReadableText } from "../../../core/contract/plain-text.ts";
import { MERGE_KINDS } from "../../../core/contract/proposal-contract.ts";
import type { ProposalKind } from "../../../core/contract/proposal-contract.ts";
import { READING_PROGRESS_MAX } from "../../../core/contract/reading-progress.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import { QuotedPostSchema, X_POST_ROLES } from "../../../core/contract/x-post-contract.ts";
import { PATH_ACTIONS } from "../../../core/schema/log-tables.ts";
import { capturesItem } from "../../item/core/captured-page.ts";
import { CatalogNameCell } from "./restore-digest-cells.ts";

const RuleRowSchema = z.record(z.string(), z.unknown()).readonly();

type RuleRow = z.infer<typeof RuleRowSchema>;

export type RowRule = (row: RuleRow) => boolean;

const ItemKind = z.enum(KINDS);

export function isAbsent(cell: unknown): cell is null | undefined {
  return cell === undefined || cell === null;
}

export function capturesItsItem(row: RuleRow): boolean {
  const address = z.string().safeParse(row[PENDING_PAGE_ADDRESS_FIELD]);
  const key = z.string().safeParse(row["normalized_url"]);
  const original = z.string().safeParse(row["original_url"]);

  return (
    address.success &&
    key.success &&
    original.success &&
    capturesItem(address.data, key.data, original.data)
  );
}

function validPage(row: RuleRow): boolean {
  return isAbsent(row[PENDING_PAGE_FIELD])
    ? isAbsent(row[PENDING_PAGE_ADDRESS_FIELD])
    : capturesItsItem(row);
}

export const CATALOG_ENTRY_RULE: RowRule = (row) => {
  const name = CatalogNameCell.safeParse(row["name"]);

  return name.success && catalogKey(name.data) === row["key"];
};

const PIN_SUBJECT = { "tag-merge": "into_tag_id", "topic-merge": "into_topic_id" } as const;

const CanonicalKey = z
  .string()
  .min(1)
  .max(CATALOG_KEY_MAX)
  .refine((key) => isReadableText(key) && catalogKey(keptInName(key)) === key);

export const MERGE_PIN_RULE: RowRule = (row) =>
  CanonicalKey.safeParse(row["from_key"]).success &&
  Object.entries(PIN_SUBJECT).every(
    ([kind, subject]) => (row["kind"] === kind) !== isAbsent(row[subject]),
  );

function ascending(lowField: string, highField: string): RowRule {
  return (row) => {
    const low = z.number().safeParse(row[lowField]);
    const high = z.number().safeParse(row[highField]);

    return low.success && high.success && low.data < high.data;
  };
}

const inItemOrder = ascending("low_item_id", "high_item_id");

export const DISAGREEMENT_PIN_RULE: RowRule = (row) => inItemOrder(row) && row["reason"] !== "";

const MergeKind = z.enum(MERGE_KINDS);

const NUL = "\u0000";

function hasLength(row: RuleRow, field: string): boolean {
  const text = z.string().safeParse(row[field]);

  return text.success && text.data !== "" && !text.data.startsWith(NUL);
}

export const PROPOSAL_RULE: RowRule = (row) => {
  const reasoned =
    MergeKind.safeParse(row["kind"]).success ||
    (row["kind"] === "items-disagree" && row["state"] !== "accepted");

  return reasoned ? hasLength(row, "reason") : isAbsent(row["reason"]);
};

export function subjectRule(kind: ProposalKind): RowRule {
  return (row) => row["kind"] === kind;
}

export function pairRule(kind: ProposalKind, from: string, into: string): RowRule {
  return (row) => row["kind"] === kind && row[from] !== row[into];
}

export const RELATED_RULE: RowRule = (row) =>
  row["item_id"] !== row["related_id"] && hasLength(row, "reason");

export const HIGHLIGHT_RULE: RowRule = (row) =>
  (row["status"] === "attached") !== isAbsent(row["start"]);

export const LOG_ENTRY_RULE: RowRule = (row) =>
  isAbsent(row["path"]) !== PATH_ACTIONS.some((action) => action === row["action"]);

export const MEDIA_RULE: RowRule = (row) =>
  (row["outcome"] === "stored") ===
  (!isAbsent(row["file_key"]) && !isAbsent(row["content_type"]) && !isAbsent(row["size"]));

export const ALIAS_RULE: RowRule = (row) => {
  const address = z.string().safeParse(row["address"]);

  return address.success && !(URL.canParse(address.data) && isRedditShareLink(address.data));
};

export const THREAD_RULE: RowRule = (row) =>
  row["source"] === "reddit" ||
  (isAbsent(row["linked_url"]) && isAbsent(row["post_link"]) && isAbsent(row["archived_at"]));

const XPostSpan = z.object({
  role: z.enum(X_POST_ROLES),
  start: WholeCount,
  length: WholeCount,
});

export const X_POST_RULE: RowRule = (row) => {
  const span = XPostSpan.safeParse(row);

  return (
    span.success &&
    (span.data.role !== "quoted" ||
      QuotedPostSchema.safeParse({ ...row, postedAt: row["posted_at"] }).success)
  );
};

export const ITEM_RULE: RowRule = (row) => {
  const kind = ItemKind.safeParse(row["kind"]);

  return (
    validPage(row) &&
    kind.success &&
    SOURCE_OF_KIND[kind.data] === row["source"] &&
    (row["post_text"] === null || row["post_text_key"] === null) &&
    (row["reading_progress"] !== READING_PROGRESS_MAX || row["read_to_end"] === 1)
  );
};
