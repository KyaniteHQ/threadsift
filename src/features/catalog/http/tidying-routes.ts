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
  description: `Read the Tidyings the owner can undo: the newest one of the app's own AI (\`caller\` is null) and the newest one of an agent, each at most 7 days old and not dismissed. \`items\` is the number of Items it changed, \`topics\`, \`moves\` and \`tags\` say what the app's own AI did, with \`to\` null for a Tag that it dropped, and \`corrected\` lists the Items an agent changed. \`POST /api/library-notices/dismiss\` with the \`id\` as \`at\` dismisses one, as \`tidied\` when \`caller\` is null and as \`corrected\` otherwise; an older one does not come back. ${accessNote(OWNER)}`,
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(TidyingsSchema, "At most two Tidyings, the newest first."),
  },
});

const undoRoute = createRoute({
  method: "post",
  path: "/api/tidyings/{id}/undo",
  middleware: OWNER,
  description: `Give the Items of one Tidying the title, Topic and Tags they had before it. ${accessNote(OWNER)}`,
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
