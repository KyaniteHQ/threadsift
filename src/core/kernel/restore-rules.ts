import { z } from "zod";

import { ARTICLE_KIND, KINDS, SOURCE_OF_KIND } from "../contract/item-contract.ts";
import { PENDING_PAGE_ADDRESS_FIELD, PENDING_PAGE_FIELD } from "../contract/open-work.ts";
import { WholeCount } from "../contract/whole-count.ts";
import { X_POST_ROLES } from "../contract/x-post-contract.ts";
import { capturesItem } from "./captured-page.ts";

const RuleRowSchema = z.record(z.string(), z.unknown()).readonly();

export type RuleRow = z.infer<typeof RuleRowSchema>;

export type RowRule = (row: RuleRow) => boolean;

const ItemKind = z.enum(KINDS);

export function isAbsent(cell: unknown): cell is null | undefined {
  return cell === undefined || cell === null;
}

function validPage(row: RuleRow): boolean {
  const address = z.string().safeParse(row[PENDING_PAGE_ADDRESS_FIELD]);
  const key = z.string().safeParse(row["normalized_url"]);
  const original = z.string().safeParse(row["original_url"]);

  if (!address.success || !key.success || !original.success) {
    return isAbsent(row[PENDING_PAGE_FIELD]) && isAbsent(row[PENDING_PAGE_ADDRESS_FIELD]);
  }

  return !isAbsent(row[PENDING_PAGE_FIELD]) && capturesItem(address.data, key.data, original.data);
}

export const THREAD_RULE: RowRule = (row) =>
  (row["source"] === "reddit" ||
    (isAbsent(row["linked_url"]) && isAbsent(row["post_link"]) && isAbsent(row["archived_at"]))) &&
  (row["source"] === "x" || row["x_api_read"] === 0);

const XPostSpan = z.object({
  role: z.enum(X_POST_ROLES),
  start: WholeCount.nullable(),
  length: WholeCount.nullable(),
});

export const X_POST_RULE: RowRule = (row) => {
  const span = XPostSpan.safeParse(row);

  return span.success && (span.data.length === null || span.data.start !== null);
};

export const ITEM_RULE: RowRule = (row) => {
  const kind = ItemKind.safeParse(row["kind"]);

  return (
    validPage(row) &&
    kind.success &&
    SOURCE_OF_KIND[kind.data] === row["source"] &&
    (row["article_words"] === null || kind.data === ARTICLE_KIND) &&
    (row["post_text"] === null || row["post_text_key"] === null)
  );
};
