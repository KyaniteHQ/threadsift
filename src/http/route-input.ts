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
import { SEARCH_WORDS_MAX } from "../core/contract/search-contract.ts";
import { searchTerms } from "../core/contract/search-terms.ts";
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

export const WaitingQuerySchema = z.object({ cursor: CanonicalNumberTextSchema.optional() });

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
      description: `Searches the Items. An Item matches when it holds every word, each as the start of a word and each in any of these texts: the title, the Digest's title, post text, comments, key points, the lines from the comments, Topic, Tags, author, community, site, a GitHub repository's description and topics, Highlights with the notes on them, and Note. A word of one letter matches only a whole word. Case and the accents of Latin letters do not count. Only the first ${String(SEARCH_WORDS_MAX)} different words count. When no Item holds every word, the answer holds close matches, and \`search.close\` says so.`,
    }),
    view: z.enum(ITEM_VIEWS).optional().meta({
      description:
        "The Items to list: `to-read` for those whose `opened` is false, and `all` (the default) for every Item.",
    }),
    url: HttpUrlSchema.optional(),
    sort: z.enum(ITEM_SORTS).optional().meta({
      description: `The order of the list: \`saved-newest\` (the default), \`saved-oldest\` or \`posted-newest\`, which puts Items with no posted date last. A search ignores it and puts the best match first.`,
    }),
    cursor: cursorParam(parseItemCursor),
  })
  .refine(({ q = "", cursor }) => cursor === undefined || searchTerms(q).length === 0, {
    error: "a search has one page; send it without a cursor",
    path: ["cursor"],
  })
  .refine(({ sort = DEFAULT_SORT, cursor }) => cursor === undefined || cursor.sort === sort, {
    error: "cursor was issued for another sort; send it with the sort that returned it",
    path: ["cursor"],
  });

export const HighlightsQuerySchema = z.object({
  ...FILTER_FIELDS,
  cursor: cursorParam(parseHighlightsCursor),
});
