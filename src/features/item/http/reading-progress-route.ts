import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { ItemResponseSchema } from "../../../core/contract/item-route-wire.ts";
import { ReadingProgressRequestSchema } from "../../../core/contract/reading-progress.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { itemView } from "../../../http/item-view.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  jsonRequest,
  restoringResponse,
} from "../../../http/openapi.ts";
import { notFound, restoring } from "../../../http/refusals.ts";
import { IdParamSchema, audienceOf } from "../../../http/route-input.ts";
import { setReadingProgress } from "../core/reading-progress-write.ts";

const OWNER = access("owner");

const STALE =
  "The Reader measured other text than the Item holds now, or measured it on another Instance, or the Item stores no text to measure. Read GET /api/items/{id} again and measure again";

const setReadingProgressRoute = createRoute({
  method: "put",
  path: "/api/items/{id}/reading-progress",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(ReadingProgressRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      ItemResponseSchema,
      "The Item with the reading progress it holds now, from 1 to 100 percent, or null for none. `database` is the Instance's identity from GET /api/session and `revision` is `highlights.revisions.post` of GET /api/items/{id}, the two the Reader measured against. A percent of 100, or `readToEnd: true`, which the Reader adds to a later measurement when it replaces a pending 100, marks the Item as read to the end, and a smaller percent or null does not undo that mark. A write also marks an Item that already stored 100 without the mark, which an earlier release leaves. Setting the value an Item already has changes nothing, unless the request completes an Item that is not marked yet.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
    409: jsonBody(
      ErrorResponseSchema,
      "`revision` is not the revision of the Item's text any more, because a refresh or a withdrawal of its X content changed it, or `database` is not this Instance's identity, because a Restore replaced the library, or a percent was sent for an Item that stores no text. Nothing is saved.",
    ),
    503: restoringResponse("the reading progress is not saved."),
  },
});

export function registerReadingProgressRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(setReadingProgressRoute, async (c) => {
    const written = await setReadingProgress(
      ports.db,
      c.req.valid("param").id,
      c.req.valid("json"),
    );

    switch (written.kind) {
      case "no-item":
        return notFound(c);
      case "stale":
        return c.json({ error: STALE }, 409);
      case "restoring":
        return restoring(c);
      case "saved":
        return c.json({ item: itemView(written.item, audienceOf(c)) }, 200);
      default: {
        const exhaustive: never = written;

        return exhaustive;
      }
    }
  });
}
