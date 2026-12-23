import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ReadMarkRequestSchema } from "../../../core/contract/reading-progress.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { accessNote, accessRefusals, jsonRequest } from "../../../http/openapi.ts";
import { IdParamSchema, shownLibrary } from "../../../http/route-input.ts";
import { markItem } from "../core/read-mark.ts";
import { answeredRevisionWrite, revisionWriteResponses } from "./revision-write-answer.ts";

const OWNER = access("owner");

const markItemRoute = createRoute({
  method: "put",
  path: "/api/items/{id}/read",
  middleware: OWNER,
  description: `Mark an Item as read or unread. ${accessNote(OWNER)}`,
  request: { params: IdParamSchema, body: jsonRequest(ReadMarkRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    ...revisionWriteResponses({
      saved:
        "The Item as the mark left it. `read: true` makes it Read and keeps its `readingProgress`. `read: false` makes a Read Item Unread, with no `readingProgress`, and leaves a Started or Unread Item as it is. Every mark raises the Item's `revision`, also one that changes nothing else, so a Reading progress measured before the mark is refused.",
      changed: "`itemRevision` is not the `revision` of the Item any more.",
      unsaved: "the mark is not saved.",
    }),
  },
});

export function registerReadMarkRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(markItemRoute, async (c) =>
    answeredRevisionWrite(
      c,
      await markItem(ports.db, c.req.valid("param").id, c.req.valid("json"), shownLibrary(c)),
    ),
  );
}
