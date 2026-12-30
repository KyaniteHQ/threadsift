import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  ItemDetailResponseSchema,
  RelatedPickResponseSchema,
} from "../../../core/contract/item-route-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { itemView } from "../../../http/item-view.ts";
import { gated, jsonBody, accessRefusals } from "../../../http/openapi.ts";
import { notFound } from "../../../http/refusals.ts";
import { IdParamSchema, audienceOf } from "../../../http/route-input.ts";
import { relatedPickPending } from "../core/digest-reads.ts";
import { getItem } from "../core/item-detail.ts";

const READER = access("read", { demoRead: true });

const getItemRoute = createRoute({
  method: "get",
  path: "/api/v1/items/{id}",
  ...gated(
    READER,
    "Read one Item with its full text, comments, Note, Highlights and Related Items.",
  ),
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      ItemDetailResponseSchema,
      "The Item. `comments.view` says which comments `nodes` holds: `kept` (the ones its Digest kept), `nothing-kept`, `unfiltered` (no Digest covers the thread), `removed` (none is worth showing) or `absent`. `note` and `highlights`, each with the `note` on it, are the owner's. `relatedPending` is true while its Related Items are being picked.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
  },
});

const getRelatedPickRoute = createRoute({
  method: "get",
  path: "/api/items/{id}/related-pick",
  ...gated(READER),
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      RelatedPickResponseSchema,
      "`pending` is true while a Related Items pick for the Item is queued or running, the same fact as `relatedPending` in `GET /api/v1/items/{id}`. Poll this until it is false, then read the Item again for its Related Items.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
  },
});

export function registerItemDetailRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(getItemRoute, async (c) => {
    const read = await getItem(ports, c.req.valid("param").id);

    return read === undefined
      ? notFound(c)
      : c.json({ library: read.library, item: itemView(read.item, audienceOf(c)) }, 200);
  });

  app.openapi(getRelatedPickRoute, async (c) => {
    const pending = await relatedPickPending(ports.db, c.req.valid("param").id);

    return pending === undefined ? notFound(c) : c.json({ pending }, 200);
  });
}
