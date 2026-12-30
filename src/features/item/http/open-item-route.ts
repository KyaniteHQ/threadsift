import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  libraryChangedResponse,
  noContent,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { IdParamSchema, shownLibrary } from "../../../http/route-input.ts";
import { openItem } from "../core/item-opened.ts";

const OWNER = access("owner");

const openItemRoute = createRoute({
  method: "put",
  path: "/api/items/{id}/opened",
  middleware: OWNER,
  description: `Record that the owner opened an Item. ${accessNote(OWNER)}`,
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent(
      "The Item's `opened` is true, also when it already was. Its `revision` stays as it is.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
    412: libraryChangedResponse("the Item stays as it is."),
    503: restoringResponse("the Item stays as it is."),
  },
});

export function registerOpenItemRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(openItemRoute, async (c) => {
    const opened = await openItem(ports.db, c.req.valid("param").id, shownLibrary(c));

    switch (opened.kind) {
      case "opened":
        return c.body(null, 204);
      case "no-item":
        return notFound(c);
      case "library-changed":
        return libraryChanged(c);
      case "restoring":
        return restoring(c);
      default:
        return opened satisfies never;
    }
  });
}
