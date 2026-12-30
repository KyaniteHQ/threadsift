import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { TidyingsSchema, UndoneSchema } from "../../../core/contract/tidying-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  isLibraryChanged,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  libraryChangedResponse,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { IdParamSchema, shownLibrary } from "../../../http/route-input.ts";
import { readTidyings, undoTidying } from "../core/tidyings.ts";

const OWNER = access("owner");

const listRoute = createRoute({
  method: "get",
  path: "/api/tidyings",
  middleware: OWNER,
  description: `Read the newest Tidying the owner can still undo, for 7 days. \`items\` is the number of Items it changed. ${accessNote(OWNER)}`,
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(TidyingsSchema, "One Tidying, or none."),
  },
});

const undoRoute = createRoute({
  method: "post",
  path: "/api/tidyings/{id}/undo",
  middleware: OWNER,
  description: `Give the Items of one Tidying the Topic and Tags they had before it. ${accessNote(OWNER)}`,
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      UndoneSchema,
      "The Tidying is undone, also when it was undone before. `kept` is the number of Items that stay as they are, because a new Digest or a newer Tidying changed them since.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Tidying of the last 7 days has this id."),
    412: libraryChangedResponse("nothing is undone."),
    503: restoringResponse("nothing is undone."),
  },
});

export function registerTidyingRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(listRoute, async (c) => c.json({ tidyings: await readTidyings(ports.db) }, 200));

  app.openapi(undoRoute, async (c) => {
    const { id } = c.req.valid("param");
    const shown = shownLibrary(c);
    const undone = await unlessChangedWhileHeld(
      ports.db,
      shown,
      await whileOpen(() => undoTidying(ports, id, shown)),
    );

    if (isLibraryChanged(undone)) return libraryChanged(c);

    switch (undone.kind) {
      case "undone":
        return c.json({ kept: undone.kept }, 200);
      case "missing":
        return notFound(c);
      case "restoring":
        return restoring(c);
      default:
        return undone satisfies never;
    }
  });
}
