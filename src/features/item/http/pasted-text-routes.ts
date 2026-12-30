import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { PastedTextSchema } from "../../../core/contract/pasted-text-contract.ts";
import { RevisedItemSchema } from "../../../core/contract/revised-item.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { ITEM_CAP, access } from "../../../http/access.ts";
import {
  accessRefusals,
  gated,
  jsonBody,
  jsonRequest,
  libraryChangedResponse,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { IdParamSchema, shownLibrary } from "../../../http/route-input.ts";
import { storePastedText } from "../core/pasted-text.ts";

const OWNER = access("owner", { body: ITEM_CAP });

const textRoute = createRoute({
  method: "put",
  path: "/api/items/{id}/text",
  ...gated(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(PastedTextSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      RevisedItemSchema,
      "The Reddit Item holds this `text`. A new text drops the old Digest and queues a new one. Null drops the text, its Digest and the Highlights in it; the link, the title and the Note stay. The text the Item already held changes nothing, whatever `revision` says.",
    ),
    400: jsonBody(ErrorResponseSchema, "The body is refused, or the Item is not from Reddit."),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
    409: jsonBody(
      ErrorResponseSchema,
      "`revision` is not the Item's revision any more. Nothing is stored.",
    ),
    412: libraryChangedResponse("the text is not stored."),
    503: restoringResponse("the text is not stored."),
  },
});

export function registerPastedTextRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(textRoute, async (c) => {
    const answer = await storePastedText(
      ports,
      c.req.valid("param").id,
      c.req.valid("json"),
      shownLibrary(c),
    );

    switch (answer.kind) {
      case "stored":
        return c.json({ itemRevision: answer.itemRevision }, 200);
      case "no-item":
        return notFound(c);
      case "not-reddit":
        return c.json({ error: "Only a Reddit Item takes a text by hand" }, 400);
      case "changed":
        return c.json({ error: "The Item changed after it was read. Read it again" }, 409);
      case "library-changed":
        return libraryChanged(c);
      case "restoring":
        return restoring(c);
      default:
        return answer satisfies never;
    }
  });
}
