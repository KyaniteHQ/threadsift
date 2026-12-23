import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ReadingProgressRequestSchema } from "../../../core/contract/reading-progress.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { accessNote, accessRefusals, jsonRequest } from "../../../http/openapi.ts";
import { IdParamSchema } from "../../../http/route-input.ts";
import { setReadingProgress } from "../core/reading-progress-write.ts";
import { answeredRevisionWrite, revisionWriteResponses } from "./revision-write-answer.ts";

const OWNER = access("owner");

const setReadingProgressRoute = createRoute({
  method: "put",
  path: "/api/items/{id}/reading-progress",
  middleware: OWNER,
  description: `${accessNote(OWNER)} The request names the library in \`database\` of its body, not in a header.`,
  request: { params: IdParamSchema, body: jsonRequest(ReadingProgressRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    ...revisionWriteResponses({
      saved:
        "The Item with the reading progress it holds now, from 1 to 100 percent, or null for none. `database` is the Instance's identity from GET /api/session, `revision` is `highlights.revisions.post` of GET /api/items/{id} and `itemRevision` is the Item's own `revision`, the three the Reader measured against. A percent of 100, or `readToEnd: true`, which the Reader adds to a later measurement when it replaces a pending 100, makes the Item Read, and a smaller percent or null does not undo that. A write also marks an Item that already stored 100 without the mark, which an earlier release leaves. Setting the value an Item already has changes nothing, unless the request completes an Item that is not marked yet. A Reading progress does not raise the Item's `revision`.",
      changed:
        "`itemRevision` is missing or is not the `revision` of the Item any more, because its content changed or the owner marked it as read or unread after the measurement, or `revision` is not the revision of its text any more, or a percent or `readToEnd` was sent for an Item that stores no text.",
      unsaved: "the reading progress is not saved.",
      libraryIn: "body",
    }),
  },
});

export function registerReadingProgressRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(setReadingProgressRoute, async (c) =>
    answeredRevisionWrite(
      c,
      await setReadingProgress(ports.db, c.req.valid("param").id, c.req.valid("json")),
    ),
  );
}
