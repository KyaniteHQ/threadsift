import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { deleteItem } from "../../../core/compose/delete-item.ts";
import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { isLibraryChanged } from "../../../core/library-hold/library-identity.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  libraryChangedResponse,
  noContent,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound } from "../../../http/refusals.ts";
import { IdParamSchema, shownLibrary } from "../../../http/route-input.ts";

const DELETE_ITEM = access("delete");

const deleteItemRoute = createRoute({
  method: "delete",
  path: "/api/v1/items/{id}",
  middleware: DELETE_ITEM,
  description: `Delete an Item. ${accessNote(DELETE_ITEM)}`,
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(DELETE_ITEM),
    204: noContent(
      "The Item is deleted with its Digest, Tag links, search entries, jobs and AI tasks. Its files are left to the file cleanup, which deletes them later. A Topic or Tag that no other Item has is no longer listed.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
    412: libraryChangedResponse("the Item is not deleted."),
  },
});

export function registerDeleteItemRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(deleteItemRoute, async (c) => {
    const deleted = await deleteItem(ports, c.req.valid("param").id, shownLibrary(c));

    if (isLibraryChanged(deleted)) return libraryChanged(c);

    return deleted ? c.body(null, 204) : notFound(c);
  });
}
