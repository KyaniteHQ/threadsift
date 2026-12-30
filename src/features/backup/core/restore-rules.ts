import { z } from "zod";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import { KINDS, SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import { isRedditShareLink } from "../../../core/contract/links.ts";
import {
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import { QuotedPostSchema, X_POST_ROLES } from "../../../core/contract/x-post-contract.ts";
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

const NUL = "\u0000";

function hasLength(row: RuleRow, field: string): boolean {
  const text = z.string().safeParse(row[field]);

  return text.success && text.data !== "" && !text.data.startsWith(NUL);
}

export const RELATED_RULE: RowRule = (row) =>
  row["item_id"] !== row["related_id"] && hasLength(row, "reason");

export const HIGHLIGHT_RULE: RowRule = (row) =>
  (row["status"] === "attached") !== isAbsent(row["start"]);

export const MEDIA_RULE: RowRule = (row) =>
  (row["outcome"] === "stored") ===
  (!isAbsent(row["file_key"]) && !isAbsent(row["content_type"]) && !isAbsent(row["size"]));

export const ALIAS_RULE: RowRule = (row) => {
  const address = z.string().safeParse(row["address"]);

  return address.success && !(URL.canParse(address.data) && isRedditShareLink(address.data));
};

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
    (row["post_text"] === null || row["post_text_key"] === null)
  );
};
