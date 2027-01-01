import { z } from "zod";

import { ITEM_CHANGED_CODE } from "./access-contract.ts";
import { FilterCountsSchema } from "./filter-counts-contract.ts";
import { ItemDetailSchema } from "./item-detail-wire.ts";
import { ItemSchema } from "./item-wire.ts";
import type { Item } from "./item-wire.ts";
import { SearchReportSchema } from "./search-contract.ts";

export const SavedItemResponseSchema = z.object({
  item: ItemSchema,
  url: z
    .string()
    .describe(
      "The path of the Item in the Reader, such as `/items/42`. Its link is `item.originalUrl`.",
    ),
  unchanged: z
    .literal(true)
    .optional()
    .describe(
      "Present when the library already held this page under another way to write its address. That Item is the answer. Nothing is fetched, and nothing that it shows changes. A short link can raise its `revision`.",
    ),
});

export const ItemResponseSchema = z.object({ item: ItemSchema });

export const ItemChangedSchema = ItemResponseSchema.extend({
  error: z.string(),
  code: z.literal(ITEM_CHANGED_CODE),
});

const LibraryField = {
  library: z
    .string()
    .describe(
      "Names the library. Send it with a correction; a Restore gives the Instance another one.",
    ),
};

export const ItemDetailResponseSchema = z.object({ ...LibraryField, item: ItemDetailSchema });

export const RelatedPickResponseSchema = z.object({ pending: z.boolean() });

export const ItemPageResponseSchema = z.object({
  items: z.array(ItemSchema),
  next: z.string().nullable(),
});

const FoundPageSchema = ItemPageResponseSchema.extend({ search: SearchReportSchema.optional() });

export const ItemListResponseSchema = FoundPageSchema.extend({ counts: FilterCountsSchema });

export const ItemReadResponseSchema = FoundPageSchema.extend({
  ...LibraryField,
  counts: FilterCountsSchema.optional(),
});

export type ItemPage = Readonly<Omit<z.infer<typeof ItemPageResponseSchema>, "items">> & {
  readonly items: ReadonlyArray<Item>;
};

export type ItemList = ItemPage &
  Readonly<Pick<z.infer<typeof ItemListResponseSchema>, "counts" | "search">>;
