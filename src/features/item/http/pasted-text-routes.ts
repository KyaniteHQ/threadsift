import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  PastedTextSchema,
  RemovedTextSchema,
} from "../../../core/contract/pasted-text-contract.ts";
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
import type { TextChange } from "../core/pasted-text.ts";

const OWNER = access("owner", { body: ITEM_CAP });

const PATH = "/api/items/{id}/text";

const NOT_REDDIT = "Only a Reddit Item takes a text by hand";

const CHANGED = "The Item changed after it was read. Read it again";

const responses = {
  ...accessRefusals(OWNER),
  400: jsonBody(ErrorResponseSchema, "The body is refused, or the Item is not from Reddit."),
  404: jsonBody(ErrorResponseSchema, "No Item has this id."),
  409: jsonBody(
    ErrorResponseSchema,
    "`revision` is not the Item's revision any more. Nothing is stored.",
  ),
  412: libraryChangedResponse("the text is not stored."),
  503: restoringResponse("the text is not stored."),
};

const saveTextRoute = createRoute({
  method: "put",
  path: PATH,
  ...gated(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(PastedTextSchema) },
  responses: {
    ...responses,
    200: jsonBody(
      RevisedItemSchema,
      "The Reddit Item holds this text. A new text drops the old Digest and queues a new one. The text the Item already held changes nothing, whatever `revision` says.",
    ),
  },
});

const removeTextRoute = createRoute({
  method: "delete",
  path: PATH,
  ...gated(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(RemovedTextSchema) },
  responses: {
    ...responses,
    200: jsonBody(
      RevisedItemSchema,
      "The Reddit Item holds no text, Digest or Highlights. Its link, title and Note stay. An Item without a text stays as it is, whatever `revision` says.",
    ),
  },
});

export function registerPastedTextRoutes(app: OpenAPIHono, ports: Ports): void {
  const stored = async (c: Context, itemId: number, change: Readonly<TextChange>) => {
    const answer = await storePastedText(ports, itemId, change, shownLibrary(c));

    switch (answer.kind) {
      case "stored":
        return c.json({ itemRevision: answer.itemRevision }, 200);
      case "no-item":
        return notFound(c);
      case "not-reddit":
        return c.json({ error: NOT_REDDIT }, 400);
      case "changed":
        return c.json({ error: CHANGED }, 409);
      case "library-changed":
        return libraryChanged(c);
      case "restoring":
        return restoring(c);
      default:
        return answer satisfies never;
    }
  };

  app.openapi(saveTextRoute, (c) => stored(c, c.req.valid("param").id, c.req.valid("json")));

  app.openapi(removeTextRoute, (c) =>
    stored(c, c.req.valid("param").id, { ...c.req.valid("json"), text: null }),
  );
}
