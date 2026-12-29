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
  path: "/api/items/{id}",
  ...gated(READER),
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      ItemDetailResponseSchema,
      "The Item, with its status, reason, last fetch result, post text and posted date. `comments` holds the comments the Reader shows and the Context stubs they need, in thread order, and its `view` says which: `kept` (a Digest covers the thread and kept some), `nothing-kept` (a Digest covers it and kept none), `unfiltered` (no Digest covers it, so every comment that passes the script's first step shows; `cause` gives precedence to `pending`, then `failed`, then `older`, and finally `not-run` or `no-provider`. Optional `action` is `digest` when a saved Provider can run a Digest over this ready Item, or `provider` when it needs a Provider. It is absent when neither action applies), `removed` (no comment passes the script's first step and no Digest covers the thread, so `nodes` is empty) or `absent` (nothing to show). `received` counts the comments in the stored thread. `commentCount` holds the comments shown out of the total, and null for the views `removed` and `absent`. `link` is the address a Reddit link post points at, an `http` or `https` address other than the post itself, and null for any other Item. `archive` (null for a thread the Extension or a `.json` paste sent; for a thread filled from the Arctic Shift archive, the fill time `at` in milliseconds and `withPost`, true when the post text is the archive's too and false when newer post text replaced it while the archive's comments stay readable until the next Digest publishes) says where the thread came from. `images` holds the file-route path, width and height of each stored image whose size was read, for the Reader to reserve its space. `highlights` holds the owner's Highlights, attached and unattached, with the text revisions a new Highlight must name (`POST /api/items/{id}/highlights`). `note` holds the owner's Note and its revision, which `PUT /api/items/{id}/note` must name; revision 0 and a null `body` mean no Note was saved or it was cleared. `relatedPending` is true while a Related Items pick for the Item is queued or running; `GET /api/items/{id}/related-pick` answers that fact alone.",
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
      "`pending` is true while a Related Items pick for the Item is queued or running, the same fact as `relatedPending` in `GET /api/items/{id}`. Poll this until it is false, then read the Item again for its Related Items.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
  },
});

export function registerItemDetailRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(getItemRoute, async (c) => {
    const item = await getItem(ports, c.req.valid("param").id);

    return item === undefined ? notFound(c) : c.json({ item: itemView(item, audienceOf(c)) }, 200);
  });

  app.openapi(getRelatedPickRoute, async (c) => {
    const pending = await relatedPickPending(ports.db, c.req.valid("param").id);

    return pending === undefined ? notFound(c) : c.json({ pending }, 200);
  });
}
