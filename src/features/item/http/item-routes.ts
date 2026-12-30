import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { DEFAULT_SORT } from "../../../core/contract/item-contract.ts";
import {
  ItemReadResponseSchema,
  ItemResponseSchema,
} from "../../../core/contract/item-route-wire.ts";
import { COVER_CHARACTERS, HIGHLIGHT_LINE_DESCRIPTION } from "../../../core/contract/item-wire.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { itemView } from "../../../http/item-view.ts";
import { accessRefusals, gated, jsonBody } from "../../../http/openapi.ts";
import { notFound } from "../../../http/refusals.ts";
import { IdParamSchema, ItemQuerySchema, audienceOf } from "../../../http/route-input.ts";
import { itemFilters } from "../core/item-filters.ts";
import { searchItems } from "../core/item-search.ts";
import { getListedItem, listItems } from "../core/item-selection.ts";
import { withCounts } from "./with-counts.ts";

const READER = access("read", { demoRead: true });

const listItemsRoute = createRoute({
  method: "get",
  path: "/api/items",
  ...gated(READER),
  request: { query: ItemQuerySchema },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      ItemReadResponseSchema,
      `One page of at most ${String(PAGE_SIZE)} Items that match every filter given, in the order of \`sort\`, with nullable cover fields. \`saved-newest\` (the default) puts the newest saved first and \`saved-oldest\` the oldest saved first; \`posted-newest\` puts the newest posted date first and every Item with no posted date after the dated ones. Items with equal dates come highest \`id\` first, and with \`saved-oldest\` lowest \`id\` first; under \`posted-newest\` the Items with no posted date also come highest \`id\` first. \`postedAt\` is the posted date in milliseconds since 1970, or null; a date before 1970 is negative. \`excerpt\` has at most ${String(COVER_CHARACTERS)} Unicode code points. ${HIGHLIGHT_LINE_DESCRIPTION} A repository supplies \`language\` and \`description\`. Read \`GET /api/items/{id}\` for the full text. \`image\` is the Item's first stored image, as its file-route path and alt text, or null. \`topic\` and \`tag\` match a Topic or Tag name with case and spacing ignored. \`url\` keeps only the Item the link names. For a short link or a Reddit share link, that is the Item its stored alias names, or the Item saved under the link when it has no alias; for any other link, the Item whose normalized URL is the one of the link given, so another form of the same link finds it. The filter resolves no link. \`next\` is the \`cursor\` of the following page, or null on the last page; send it unchanged, with the same filters and the same \`sort\`. The cursor names a position, not a record: an Item deleted between two page reads moves no later page, and with \`saved-newest\` a new Item is newer than every cursor. \`counts\` is present only when the request has no \`cursor\`; it holds the library totals, and for each Source, Topic and Tag the number of Items a choice leaves given the other filters and \`view\`, over the whole library and not the page. For the whole library, \`counts.providerSaved\` is true when Provider settings are saved or Grok Bot is selected as the Provider. Search and filters do not affect it. When \`q\` holds a word, \`items\` holds the ${String(PAGE_SIZE)} best matches at most, the best one first, \`next\` is null, and \`search\` says which words were looked for and which text of each Item holds them. When no Item holds every word, \`search.close\` is true, \`items\` holds the Items with the most of the words, and \`counts\` counts every Item that holds at least half of them.`,
    ),
    400: jsonBody(
      ErrorResponseSchema,
      `\`cursor\` is malformed: not \`<saved date>.<id>\` for \`saved-newest\`, \`oldest.<saved date>.<id>\` for \`saved-oldest\` or \`posted.<posted date, or none>.<id>\` for \`posted-newest\`, or a number in it is not a whole number in decimal digits with no leading zero: an \`id\` runs from 1 to ${String(Number.MAX_SAFE_INTEGER)}, and a saved date or a posted date from -${String(Number.MAX_SAFE_INTEGER)} to ${String(Number.MAX_SAFE_INTEGER)}, where only a date takes a leading minus sign. A cursor that another \`sort\` gave answers 400 too, and so does any cursor with a search. A well-formed cursor that no page gave is accepted and answers the Items after that position.`,
    ),
  },
});

const getItemStatusRoute = createRoute({
  method: "get",
  path: "/api/items/{id}/status",
  ...gated(READER),
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      ItemResponseSchema,
      "The Item as `GET /api/items` lists it, without post text. Poll this until `status` leaves `processing`.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
  },
});

export function registerItemRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(getItemStatusRoute, async (c) => {
    const item = await getListedItem(ports.db, c.req.valid("param").id);

    return item === undefined ? notFound(c) : c.json({ item: itemView(item, audienceOf(c)) }, 200);
  });

  app.openapi(listItemsRoute, async (c) => {
    const { cursor, sort = DEFAULT_SORT, ...typed } = c.req.valid("query");
    const filters = await itemFilters(ports.db, typed);
    const audience = audienceOf(c);

    if (filters.terms.length > 0) {
      const { items, ...found } = await searchItems(ports.db, filters);

      return c.json({ ...found, items: items.map((row) => itemView(row, audience)) }, 200);
    }

    const { items, next, counts } = await listItems(ports.db, filters, cursor ?? { sort });
    const shown = { items: items.map((row) => itemView(row, audience)), next };

    return c.json(withCounts(shown, counts), 200);
  });
}
