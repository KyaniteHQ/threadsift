import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { ItemResponseSchema } from "../../../core/contract/item-route-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { itemView } from "../../../http/item-view.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  libraryChangedResponse,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { IdParamSchema, audienceOf, shownLibrary } from "../../../http/route-input.ts";
import { retryDigest } from "../core/digest-retry.ts";

const RETRY_DIGEST = access("change", { also: "read" });

const retryDigestRoute = createRoute({
  method: "post",
  path: "/api/v1/items/{id}/digest",
  middleware: RETRY_DIGEST,
  description: `Queue a Digest again. ${accessNote(RETRY_DIGEST)}`,
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(RETRY_DIGEST),
    200: jsonBody(
      ItemResponseSchema,
      "Queue a Digest over stored text, or return the unchanged Item when a Digest is already open, no text exists, or the Item holds a Digest that has not failed.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
    412: libraryChangedResponse("no Digest is queued."),
    503: restoringResponse("no Digest is queued."),
  },
});

export function registerDigestRetryRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(retryDigestRoute, async (c) => {
    const retried = await retryDigest(ports, c.req.valid("param").id, shownLibrary(c));

    if (retried === undefined) return notFound(c);

    if (retried.kind === "library-changed") return libraryChanged(c);

    return retried.kind === "restoring"
      ? restoring(c)
      : c.json({ item: itemView(retried.item, audienceOf(c)) }, 200);
  });
}
