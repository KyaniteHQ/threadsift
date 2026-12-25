import type { Context } from "hono";
import { z } from "zod";

import { DATABASE_HEADER } from "../core/contract/access-contract.ts";
import { CanonicalNumberTextSchema } from "../core/contract/canonical-number.ts";
import { parseCursor as parseHighlightsCursor } from "../core/contract/highlights-page-contract.ts";
import {
  DEFAULT_SORT,
  ITEM_SORTS,
  ITEM_VIEWS,
  SEARCH_MAX,
  SOURCES,
} from "../core/contract/item-contract.ts";
import { parseCursor as parseItemCursor } from "../core/contract/item-cursor.ts";
import { HttpUrlSchema } from "../core/contract/item-wire.ts";
import type { Audience } from "../core/contract/link-place.ts";
import type { ShownLibrary } from "../core/library-hold/library-identity.ts";

export function shownLibrary(c: Context): ShownLibrary {
  return c.get("principal").kind === "token" ? null : (c.req.header(DATABASE_HEADER) ?? "");
}

export function audienceOf(c: Context): Audience {
  return c.get("principal").kind === "visitor" ? "public" : "owner";
}

export const IdParamSchema = z.object({ id: CanonicalNumberTextSchema });

export const HighlightParamsSchema = IdParamSchema.extend({
  highlightId: CanonicalNumberTextSchema,
});

export function cursorParam<Cursor>(parse: (text: string) => Cursor | null) {
  return z
    .string()
    .transform((text, context) => {
      const cursor = parse(text);

      if (cursor === null) {
        context.addIssue({ code: "custom", message: "not a well-formed cursor" });

        return z.NEVER;
      }

      return cursor;
    })
    .optional();
}

const FILTER_FIELDS = {
  q: z.string().max(SEARCH_MAX).optional(),
  topic: z.string().optional(),
  tag: z.string().optional(),
  source: z.enum(SOURCES).optional(),
};

export const ItemQuerySchema = z
  .object({
    ...FILTER_FIELDS,
    q: FILTER_FIELDS.q.meta({
      description:
        "Matches Items that hold every word it contains, as the start of a word (a word of one letter matches only a whole word), in the title, the Digest's title, post text, Kept comments, Summary, Tags, a GitHub repository's description and topics, Highlights or Note.",
    }),
    view: z.enum(ITEM_VIEWS).optional().meta({
      description:
        "The Items to list by how far the owner read them: `to-read` for those that are Unread or Started, `started` for those that are Started, and `all` (the default) for every Item. An Item is Read when its `readToEnd` is true, else Started when it holds a `readingProgress`, else Unread.",
    }),
    url: HttpUrlSchema.optional(),
    sort: z.enum(ITEM_SORTS).optional().meta({
      description: `The order of the list: \`saved-newest\` (the default), \`saved-oldest\` or \`posted-newest\`, which puts Items with no posted date last.`,
    }),
    cursor: cursorParam(parseItemCursor),
  })
  .refine(({ sort = DEFAULT_SORT, cursor }) => cursor === undefined || cursor.sort === sort, {
    error: "cursor was issued for another sort; send it with the sort that returned it",
    path: ["cursor"],
  });

export const HighlightsQuerySchema = z.object({
  ...FILTER_FIELDS,
  cursor: cursorParam(parseHighlightsCursor),
});
