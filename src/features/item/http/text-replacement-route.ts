import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { ItemResponseSchema } from "../../../core/contract/item-route-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { itemView } from "../../../http/item-view.ts";
import {
  accessRefusals,
  gated,
  jsonBody,
  libraryChangedResponse,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { IdParamSchema, audienceOf, shownLibrary } from "../../../http/route-input.ts";
import { replaceText } from "../core/text-replacement.ts";

const OWNER = access("owner");

const replaceTextRoute = createRoute({
  method: "post",
  path: "/api/items/{id}/replace-text",
  ...gated(OWNER),
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      ItemResponseSchema,
      "The Item. When its `fetch` was `shorter` and no read was open, its page is read once more and the new text replaces the saved one, also when it is much shorter. A robot check or a sign-in page still never replaces it. Otherwise nothing changes.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
    412: libraryChangedResponse("the Item stays as it is."),
    503: restoringResponse("the Item stays as it is."),
  },
});

export function registerTextReplacementRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(replaceTextRoute, async (c) => {
    const answer = await replaceText(ports, c.req.valid("param").id, shownLibrary(c));

    switch (answer.kind) {
      case "item":
        return c.json({ item: itemView(answer.item, audienceOf(c)) }, 200);
      case "no-item":
        return notFound(c);
      case "library-changed":
        return libraryChanged(c);
      case "restoring":
        return restoring(c);
      default:
        return answer satisfies never;
    }
  });
}
