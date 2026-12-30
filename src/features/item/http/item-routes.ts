import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { DEFAULT_SORT } from "../../../core/contract/item-contract.ts";
import {
  ItemReadResponseSchema,
  ItemResponseSchema,
} from "../../../core/contract/item-route-wire.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { itemView } from "../../../http/item-view.ts";
import { accessRefusals, gated, jsonBody } from "../../../http/openapi.ts";
import { notFound } from "../../../http/refusals.ts";
import { IdParamSchema, ItemQuerySchema, audienceOf } from "../../../http/route-input.ts";
import { itemFilters } from "../core/item-filters.ts";
import { foundItems } from "../core/item-search.ts";
import { getListedItem } from "../core/item-selection.ts";
import { withCounts } from "./with-counts.ts";

const READER = access("read", { demoRead: true });

const listItemsRoute = createRoute({
  method: "get",
  path: "/api/v1/items",
  ...gated(READER, "List the Items, or search them with `q`."),
  request: { query: ItemQuerySchema },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      ItemReadResponseSchema,
      `At most ${String(PAGE_SIZE)} Items. \`next\` is the \`cursor\` of the next page, or null on the last one; send it with the same filters and \`sort\`. \`counts\` stands on the first page only and holds the number of Items in all and for each source, Topic and Tag. With \`q\` the answer is one page with the best matches first: \`match\` says which text of the Item holds the words, and \`search.close\` is true when no Item holds every word. \`topic\` and \`tag\` take a name, and case does not count. \`url\` finds the Item that a link is saved as.`,
    ),
    400: jsonBody(
      ErrorResponseSchema,
      "A filter is not valid, a search came with a `cursor`, or the `cursor` is not one that this list gave for the same `sort`.",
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
      "The Item as `GET /api/v1/items` lists it, without post text. Poll this until `status` leaves `processing`.",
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

    const { items, counts, ...page } = await foundItems(ports.db, filters, cursor ?? { sort });
    const shown = { ...page, items: items.map((row) => itemView(row, audience)) };

    return c.json(withCounts(shown, counts), 200);
  });
}
